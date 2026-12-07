/**
 * Lin Suqiu ghost secondary physics & procedural horror pose engine.
 * Pure TS: zero React / zero Three.js; zero heap allocation per step.
 * Convention: ghost local +Z forward, +Y up, +X left.
 * Euler deltas: rx>0 pitches forward(down), ry>0 yaws toward +X(left), rz rolls.
 */
import type { ExtendedGhostBehaviorMode } from './ghostPresentation';

export const SECONDARY_HAIR_BONES = [
  'hair_L_1', 'hair_L_2', 'hair_R_1', 'hair_R_2', 'hair_B_1', 'hair_B_2',
] as const;
export const SECONDARY_ROBE_BONES = [
  'robe_F_1', 'robe_F_2', 'robe_B_1', 'robe_B_2',
  'robe_L_1', 'robe_L_2', 'robe_R_1', 'robe_R_2',
] as const;
export const HUMANOID_BONES = [
  'root', 'hips', 'spine', 'chest', 'upperchest', 'neck', 'head',
  'shoulder.L', 'upperarm.L', 'forearm.L', 'hand.L',
  'shoulder.R', 'upperarm.R', 'forearm.R', 'hand.R',
  'thigh.L', 'shin.L', 'foot.L', 'thigh.R', 'shin.R', 'foot.R',
] as const;
export const GHOST_PHYSICS_BONE_NAMES: readonly string[] = [
  ...HUMANOID_BONES, ...SECONDARY_HAIR_BONES, ...SECONDARY_ROBE_BONES,
];

export interface BoneOffset { rx: number; ry: number; rz: number }

export interface GhostPhysicsOutput {
  boneOffsets: Record<string, BoneOffset>;
  hipsOffsetY: number;
  clipTimeScale: number;
  twitchIntensity: number;
  speedMps: number;
}

export interface GhostPhysicsStepInput {
  dt: number;
  elapsed: number;
  worldX: number;
  worldZ: number;
  worldYaw: number;
  playerX: number;
  playerZ: number;
  playerEyeY: number;
  mode: ExtendedGhostBehaviorMode;
  gazeIntensity: number;
  beamHitIntensity: number;
  beamSnapPulse: number;
  leanSign: 1 | -1;
  reducedMotion?: boolean;
}

/** Chain oscillator indices: each chain = 2 segments x 2 axes (rx, rz). */
const CHAINS = ['hair_L', 'hair_R', 'hair_B', 'robe_F', 'robe_B', 'robe_L', 'robe_R'] as const;
const NC = CHAINS.length;
// side sign for lateral flare: +1 left(+X), -1 right, 0 center
const CHAIN_SIDE = [1, -1, 0, 0, 0, 1, -1];
const CHAIN_IS_HAIR = [1, 1, 1, 0, 0, 0, 0];
// body springs: spine lag, head flinch, arm swing L/R(rx), arm roll
const BODY_N = 6; // 0 spineRx,1 spineRz,2 armRx,3 armRz,4 flinchRx,5 flinchRy

export interface GhostPhysicsState {
  initialized: boolean;
  prevX: number;
  prevZ: number;
  prevYaw: number;
  localVx: number;
  localVz: number;
  accelX: number;
  accelZ: number;
  yawRate: number;
  speed: number;
  /** chain springs: [chain*4 + seg*2 + axis] */
  chainX: Float64Array;
  chainV: Float64Array;
  bodyX: Float64Array;
  bodyV: Float64Array;
  gazeYaw: number;
  gazePitch: number;
  twitch: number;
  twitchTimer: number;
  twitchSign: number;
  rng: number;
  output: GhostPhysicsOutput;
  /** cached refs to avoid string lookups per step */
  bones: BoneOffset[];
  chainBones: BoneOffset[];
}

export function createGhostPhysicsState(): GhostPhysicsState {
  const boneOffsets: Record<string, BoneOffset> = {};
  const bones: BoneOffset[] = [];
  for (const n of GHOST_PHYSICS_BONE_NAMES) {
    const o = { rx: 0, ry: 0, rz: 0 };
    boneOffsets[n] = o;
    bones.push(o);
  }
  const chainBones: BoneOffset[] = [];
  for (const c of CHAINS) chainBones.push(boneOffsets[`${c}_1`], boneOffsets[`${c}_2`]);
  return {
    initialized: false, prevX: 0, prevZ: 0, prevYaw: 0,
    localVx: 0, localVz: 0, accelX: 0, accelZ: 0, yawRate: 0, speed: 0,
    chainX: new Float64Array(NC * 4), chainV: new Float64Array(NC * 4),
    bodyX: new Float64Array(BODY_N), bodyV: new Float64Array(BODY_N),
    gazeYaw: 0, gazePitch: 0, twitch: 0, twitchTimer: 1.5, twitchSign: 1, rng: 0x9e3779b9,
    output: { boneOffsets, hipsOffsetY: 0, clipTimeScale: 1, twitchIntensity: 0, speedMps: 0 },
    bones, chainBones,
  };
}

export function resetGhostPhysicsState(s: GhostPhysicsState, worldX: number, worldZ: number, worldYaw: number): void {
  s.initialized = true;
  s.prevX = worldX; s.prevZ = worldZ; s.prevYaw = worldYaw;
  s.localVx = s.localVz = s.accelX = s.accelZ = s.yawRate = s.speed = 0;
  s.chainX.fill(0); s.chainV.fill(0); s.bodyX.fill(0); s.bodyV.fill(0);
  s.gazeYaw = s.gazePitch = 0; s.twitch = 0; s.twitchTimer = 1.5;
  for (const b of s.bones) { b.rx = 0; b.ry = 0; b.rz = 0; }
  const o = s.output;
  o.hipsOffsetY = 0; o.clipTimeScale = 1; o.twitchIntensity = 0; o.speedMps = 0;
}

const TAU = Math.PI * 2;
function wrap(a: number): number {
  a = (a + Math.PI) % TAU;
  if (a < 0) a += TAU;
  return a - Math.PI;
}
function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}
function fin(v: number): number { return Number.isFinite(v) ? v : 0; }
function rand(s: GhostPhysicsState): number {
  s.rng = (Math.imul(s.rng, 1664525) + 1013904223) >>> 0;
  return s.rng / 4294967296;
}

const BODY_TG = new Float64Array(BODY_N);
const BODY_K = [40, 40, 18, 18, 90, 90];
const BODY_C = [9, 9, 3.2, 3.2, 10, 10];
const HAIR_LIMIT = 1.1;
const ROBE_LIMIT = 0.7;
const HEAD_Y = 1.55;

// bone index constants (positions in GHOST_PHYSICS_BONE_NAMES)
const I = (n: string) => GHOST_PHYSICS_BONE_NAMES.indexOf(n);
const B_HIPS = I('hips'), B_SPINE = I('spine'), B_CHEST = I('chest'), B_UCHEST = I('upperchest');
const B_NECK = I('neck'), B_HEAD = I('head');
const B_SHL = I('shoulder.L'), B_UAL = I('upperarm.L'), B_FAL = I('forearm.L'), B_HL = I('hand.L');
const B_SHR = I('shoulder.R'), B_UAR = I('upperarm.R'), B_FAR = I('forearm.R'), B_HR = I('hand.R');
const B_THL = I('thigh.L'), B_THR = I('thigh.R');

export function stepGhostPhysics(s: GhostPhysicsState, input: GhostPhysicsStepInput): GhostPhysicsOutput {
  const out = s.output;
  const wx = fin(input.worldX), wz = fin(input.worldZ), wyaw = fin(input.worldYaw);
  let dt = fin(input.dt);
  const dx = wx - s.prevX, dz = wz - s.prevZ;
  if (!s.initialized || dt <= 0 || dx * dx + dz * dz > 1.5 * 1.5) {
    if (!s.initialized) resetGhostPhysicsState(s, wx, wz, wyaw);
    s.prevX = wx; s.prevZ = wz; s.prevYaw = wyaw;
    s.localVx *= 0.5; s.localVz *= 0.5; s.accelX = 0; s.accelZ = 0; s.yawRate = 0;
    if (dt <= 0) return out;
    dt = Math.min(dt, 0.05);
  } else {
    dt = Math.min(dt, 0.05);
    const cy = Math.cos(wyaw), sy = Math.sin(wyaw);
    const vx = dx / dt, vz = dz / dt;
    const lvx = vx * cy - vz * sy;
    const lvz = vx * sy + vz * cy;
    const ax = (lvx - s.localVx) / dt, az = (lvz - s.localVz) / dt;
    const k = 1 - Math.exp(-dt * 12);
    s.accelX = clamp(s.accelX + (ax - s.accelX) * k, -30, 30);
    s.accelZ = clamp(s.accelZ + (az - s.accelZ) * k, -30, 30);
    s.localVx = lvx; s.localVz = lvz;
    const yr = wrap(wyaw - s.prevYaw) / dt;
    s.yawRate = clamp(s.yawRate + (yr - s.yawRate) * k, -12, 12);
    s.prevX = wx; s.prevZ = wz; s.prevYaw = wyaw;
  }
  s.speed = Math.sqrt(s.localVx * s.localVx + s.localVz * s.localVz);

  const reduced = !!input.reducedMotion;
  const mode = input.mode;
  const snap = clamp(fin(input.beamSnapPulse), 0, 1);
  const beam = clamp(fin(input.beamHitIntensity), 0, 1);

  // --- twitch bursts ---
  s.twitchTimer -= dt;
  if (s.twitchTimer <= 0 && mode !== 'hidden') {
    s.twitch = Math.max(s.twitch, 0.6 + rand(s) * 0.4);
    s.twitchSign = rand(s) < 0.5 ? -1 : 1;
    s.twitchTimer = (mode === 'pursuing' ? 0.9 : 1.8) + rand(s) * 2.5;
  }
  if (snap > 0) { s.twitch = Math.max(s.twitch, snap); s.twitchSign = -s.twitchSign; }
  s.twitch *= Math.exp(-dt * 7);
  const tw = s.twitch * (reduced ? 0.25 : 1);
  // jagged "咔哒" step signal
  const jag = Math.sign(Math.sin(fin(input.elapsed) * 47)) * tw * s.twitchSign;

  // flinch impulses
  if (snap > 0) {
    const imp = snap * (reduced ? 2 : 8);
    s.bodyV[4] -= imp; // head snaps back
    s.bodyV[5] += imp * 0.6 * s.twitchSign;
    for (let c = 0; c < NC; c++) if (CHAIN_IS_HAIR[c]) {
      s.chainV[c * 4 + 2] += imp * 0.8 * (rand(s) - 0.5) * 2;
      s.chainV[c * 4 + 3] += imp * 0.8 * (rand(s) - 0.5) * 2;
    }
  }

  // --- sub-stepped springs ---
  const steps = Math.max(1, Math.ceil(dt * 60));
  const h = dt / steps;
  const lvz = s.localVz, lvx = s.localVx, az = s.accelZ, ax = s.accelX, yr = s.yawRate;
  const idle = 1 - clamp(s.speed / 1.2, 0, 1);
  const el = fin(input.elapsed);
  for (let st = 0; st < steps; st++) {
    for (let c = 0; c < NC; c++) {
      const hair = CHAIN_IS_HAIR[c] === 1;
      const side = CHAIN_SIDE[c];
      const lim = hair ? HAIR_LIMIT : ROBE_LIMIT;
      // forward motion -> trail back (rx<0); deceleration (az<0) -> whip forward
      let tRx = -lvz * (hair ? 0.35 : 0.22) - az * (hair ? 0.05 : 0.035);
      if (c === 3) tRx *= 0.5; // front hem presses less
      if (c === 4) tRx *= 1.3; // back hem lifts more
      // centrifugal flare: turning left (yr>0) flings outward to right side (-X)
      let tRz = -yr * (hair ? 0.18 : 0.12) - lvx * 0.2 - ax * 0.02 + side * Math.abs(yr) * 0.08;
      // idle draft sway
      tRz += idle * 0.06 * Math.sin(el * 0.9 + c * 1.7);
      tRx += idle * 0.04 * Math.sin(el * 0.7 + c * 2.3);
      tRx += jag * (hair ? 0.25 : 0.08);
      for (let seg = 0; seg < 2; seg++) {
        const kS = hair ? (seg === 0 ? 60 : 28) : (seg === 0 ? 45 : 22);
        const cD = hair ? (seg === 0 ? 7 : 4.2) : (seg === 0 ? 6 : 3.8);
        for (let a = 0; a < 2; a++) {
          const i = c * 4 + seg * 2 + a;
          let target = a === 0 ? tRx : tRz;
          if (seg === 1) target = target * 0.6 + s.chainX[c * 4 + a] * 0.5 - s.chainV[c * 4 + a] * 0.02;
          const acc = -kS * (s.chainX[i] - target) - cD * s.chainV[i];
          s.chainV[i] = clamp(s.chainV[i] + acc * h, -40, 40);
          let x = s.chainX[i] + s.chainV[i] * h;
          if (x > lim) { x = lim; if (s.chainV[i] > 0) s.chainV[i] *= -0.3; }
          else if (x < -lim) { x = -lim; if (s.chainV[i] < 0) s.chainV[i] *= -0.3; }
          s.chainX[i] = x;
        }
      }
    }
    // body springs
    const bt0 = clamp(-az * 0.025, -0.35, 0.35); // spine lag (accel -> lean back)
    const bt1 = clamp(-yr * 0.05 - ax * 0.02, -0.3, 0.3);
    const bt2 = clamp(-lvz * 0.12 - az * 0.03, -0.6, 0.6); // limp arm drag
    const bt3 = clamp(-yr * 0.12, -0.5, 0.5);
    const tg = BODY_TG;
    tg[0] = bt0; tg[1] = bt1; tg[2] = bt2; tg[3] = bt3; tg[4] = 0; tg[5] = 0;
    const kb = BODY_K, cb = BODY_C;
    for (let i = 0; i < BODY_N; i++) {
      const acc = -kb[i] * (s.bodyX[i] - tg[i]) - cb[i] * s.bodyV[i];
      s.bodyV[i] = clamp(s.bodyV[i] + acc * h, -30, 30);
      s.bodyX[i] = clamp(s.bodyX[i] + s.bodyV[i] * h, -1, 1);
    }
  }

  // --- gaze tracking ---
  const cy = Math.cos(wyaw), sy = Math.sin(wyaw);
  const pdx = fin(input.playerX) - wx, pdz = fin(input.playerZ) - wz;
  const plx = pdx * cy - pdz * sy, plz = pdx * sy + pdz * cy;
  const dist = Math.sqrt(plx * plx + plz * plz);
  const gazeW = clamp(fin(input.gazeIntensity), 0, 1);
  const bearing = dist > 1e-4 ? Math.atan2(plx, plz) : 0;
  const elev = Math.atan2(fin(input.playerEyeY) - HEAD_Y, Math.max(dist, 0.3));
  const gy = clamp(bearing, -1.6, 1.6) * gazeW, gp = clamp(-elev, -0.6, 0.6) * gazeW;
  const gk = 1 - Math.exp(-dt * 6);
  s.gazeYaw += (gy - s.gazeYaw) * gk;
  s.gazePitch += (gp - s.gazePitch) * gk;

  // --- write chains ---
  for (let c = 0; c < NC; c++) {
    for (let seg = 0; seg < 2; seg++) {
      const b = s.chainBones[c * 2 + seg];
      b.rx = s.chainX[c * 4 + seg * 2];
      b.ry = 0;
      b.rz = s.chainX[c * 4 + seg * 2 + 1];
    }
  }

  // --- body pose ---
  const bones = s.bones;
  const lean = input.leanSign === -1 ? -1 : 1;
  const pursuing = mode === 'pursuing', stalk = mode === 'wardrobe_stalk', peek = mode === 'corner_peek';
  const fwdLean = pursuing ? 0.12 + clamp(s.speed * 0.05, 0, 0.15) : stalk ? 0.28 : peek ? 0.05 : 0.04;
  const sp = s.bodyX[0], sr = s.bodyX[1];
  bones[B_HIPS].rx = 0; bones[B_HIPS].ry = 0; bones[B_HIPS].rz = sr * 0.3;
  bones[B_SPINE].rx = fwdLean * 0.4 + sp * 0.5; bones[B_SPINE].ry = 0; bones[B_SPINE].rz = sr * 0.5;
  bones[B_CHEST].rx = fwdLean * 0.35 + sp * 0.35; bones[B_CHEST].ry = 0; bones[B_CHEST].rz = sr * 0.3;
  bones[B_UCHEST].rx = fwdLean * 0.25 + s.gazePitch * 0.15;
  bones[B_UCHEST].ry = clamp(s.gazeYaw * 0.2, -0.3, 0.3);
  bones[B_UCHEST].rz = 0;
  const tiltBase = lean * (peek ? 0.45 : 0.28);
  const fx = s.bodyX[4], fy = s.bodyX[5];
  bones[B_NECK].rx = s.gazePitch * 0.35 + fx * 0.5 + jag * 0.15 - sp * 0.4;
  bones[B_NECK].ry = clamp(s.gazeYaw * 0.35, -0.55, 0.55) + fy * 0.4;
  bones[B_NECK].rz = tiltBase * 0.4 + jag * 0.25 - beam * 0.1 * lean;
  bones[B_HEAD].rx = clamp(s.gazePitch * 0.5 + fx * 0.8 + jag * 0.2 - sp * 0.3, -0.9, 0.9);
  bones[B_HEAD].ry = clamp(s.gazeYaw * 0.45, -0.75, 0.75) + fy * 0.5;
  bones[B_HEAD].rz = clamp(tiltBase * 0.6 + jag * 0.4, -1, 1);

  // arms
  const reach = pursuing ? 0.9 : stalk ? 0.6 : 0;
  const aRx = s.bodyX[2], aRz = s.bodyX[3];
  for (let side = 0; side < 2; side++) {
    const sg = side === 0 ? 1 : -1;
    const sh = bones[side === 0 ? B_SHL : B_SHR], ua = bones[side === 0 ? B_UAL : B_UAR];
    const fa = bones[side === 0 ? B_FAL : B_FAR], hd = bones[side === 0 ? B_HL : B_HR];
    const asym = side === 0 ? 1 : 0.8;
    sh.rx = reach * 0.1; sh.ry = 0; sh.rz = jag * 0.1 * sg;
    ua.rx = -reach * asym + aRx * 0.5; ua.ry = 0; ua.rz = aRz * 0.4 * sg + reach * 0.1 * sg;
    fa.rx = aRx * 0.8 - (pursuing ? 0.3 : stalk ? 0.2 : 0); fa.ry = 0; fa.rz = aRz * 0.6;
    hd.rx = aRx * 1.0 + (pursuing ? -0.5 + jag * 0.3 : stalk ? -0.6 : 0.2); hd.ry = 0; hd.rz = aRz * 0.8;
  }
  // legs: subtle limp asymmetry
  const gaitPhase = el * (2 + s.speed * 2.5);
  bones[B_THL].rx = pursuing ? Math.sin(gaitPhase) * 0.05 : 0;
  bones[B_THR].rx = pursuing ? -Math.sin(gaitPhase) * 0.08 : 0;

  out.speedMps = s.speed;
  out.clipTimeScale = pursuing ? clamp(0.6 + s.speed * 0.35, 0.6, 2.2)
    : stalk ? 0.55 : peek ? 0.7 : clamp(0.8 + s.speed * 0.2, 0.5, 1.4);
  const bob = Math.sin(gaitPhase);
  out.hipsOffsetY = pursuing ? (bob > 0 ? bob * 0.03 : bob * 0.015) * clamp(s.speed, 0, 2) : stalk ? -0.08 : 0;
  out.twitchIntensity = tw;
  return out;
}
