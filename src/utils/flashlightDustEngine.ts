import * as THREE from 'three';

export const DUST_PARTICLE_COUNT = 420;

export interface DustParticleAttributes {
  count: number;
  positions: Float32Array;
  scales: Float32Array;
  phases: Float32Array;
  speeds: Float32Array;
  brightness: Float32Array;
}

export interface FlashlightKinematicState {
  aimYaw: number;
  aimPitch: number;
  sweepVelocity: number;
  warmupFactor: number;
  swayX: number;
  swayY: number;
}

export interface FlashlightKinematicInput {
  targetYaw: number;
  targetPitch: number;
  walkPhase: number;
  isMoving: boolean;
  elapsedSec: number;
  dt: number;
  effectiveOn: boolean;
  heartbeatTension: number;
  reducedMotion: boolean;
}

export interface FlashlightKinematicOutput {
  state: FlashlightKinematicState;
  aimYaw: number;
  aimPitch: number;
  dirX: number;
  dirY: number;
  dirZ: number;
  originOffsetRight: number;
  originOffsetUp: number;
  sweepIntensity: number;
  warmupFactor: number;
}

export interface CorridorDustPointCloud {
  points: THREE.Points;
  geometry: THREE.BufferGeometry;
  material: THREE.ShaderMaterial;
  count: number;
}

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.max(min, Math.min(max, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / Math.max(1e-5, edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export const FLASHLIGHT_COOLDOWN_SEC = 0.36;

export interface FlashlightTransitionInput {
  effectiveOn: boolean;
  warmupFactor: number;
  liveIntensityMultiplier: number;
  liveRangeMultiplier: number;
  liveWarmthShift: number;
  lastLitIntensityMultiplier: number;
  lastLitRangeMultiplier: number;
  lastLitWarmthShift: number;
  flickerScale: number;
}

export interface FlashlightTransitionOutput {
  /** Smooth tungsten beam intensity scale [0..1] (never snaps to 0 on switch-off) */
  beamIntensityScale: number;
  /** Preserved beam range multiplier [0.35..1] during cool-down fade */
  beamRangeScale: number;
  /** Warm tungsten orange-shift [0..1] deepening organically as filament cools */
  warmthShift: number;
  /** Synchronized dark-adaptation target [0..1] coupled 1:1 with beam fade (eliminates black-flash rebound) */
  targetDarkAdapt: number;
  nextLastLitIntensity: number;
  nextLastLitRange: number;
  nextLastLitWarmth: number;
}

/**
 * Pure deterministic flashlight switch-off/on luminance & dark-adaptation coupling.
 * Preserves the pre-switch-off intensity & range multipliers while the filament cools down,
 * and lifts dark-adaptation in lockstep with beam decay so turning the light off never drops
 * to a sudden black frame before brightening back up.
 */
export function computeFlashlightTransition(
  input: FlashlightTransitionInput
): FlashlightTransitionOutput {
  const warmup = clamp(input.warmupFactor, 0, 1);
  const flicker = clamp(input.flickerScale, 0, 1.5);

  const nextLastLitIntensity = input.effectiveOn
    ? clamp(input.liveIntensityMultiplier, 0.05, 1)
    : clamp(input.lastLitIntensityMultiplier, 0.05, 1);
  const nextLastLitRange = input.effectiveOn
    ? clamp(input.liveRangeMultiplier, 0.35, 1)
    : clamp(input.lastLitRangeMultiplier, 0.35, 1);
  const nextLastLitWarmth = input.effectiveOn
    ? clamp(input.liveWarmthShift, 0, 1)
    : clamp(input.lastLitWarmthShift, 0, 1);

  // Smoothstepped incandescent curve: crisp initial response with gentle amber tail
  const smoothWarmup = warmup * warmup * (3 - 2 * warmup);
  const beamIntensityScale = clamp(smoothWarmup * nextLastLitIntensity * flicker, 0, 1.25);
  const beamRangeScale = warmup > 0.002 ? nextLastLitRange : 0.35;
  const warmthShift = clamp(nextLastLitWarmth + (1 - smoothWarmup) * 0.55, 0, 1);
  const targetDarkAdapt = clamp(1 - smoothWarmup, 0, 1);

  return {
    beamIntensityScale,
    beamRangeScale,
    warmthShift,
    targetDarkAdapt,
    nextLastLitIntensity,
    nextLastLitRange,
    nextLastLitWarmth,
  };
}

function shortestAngleDiff(current: number, target: number): number {
  let diff = (target - current) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

/**
 * Deterministically seeds moderate-density airborne dust motes across all six expanded
 * 1999 1F corridor zones (foyer, 26m spine, SW/East/NW/NE wings).
 */
export function generateDustParticleAttributes(
  count: number = DUST_PARTICLE_COUNT
): DustParticleAttributes {
  const safeCount = Math.max(1, Math.floor(count));
  const positions = new Float32Array(safeCount * 3);
  const scales = new Float32Array(safeCount);
  const phases = new Float32Array(safeCount);
  const speeds = new Float32Array(safeCount);
  const brightness = new Float32Array(safeCount);

  let seed = 19990404;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };

  for (let i = 0; i < safeCount; i++) {
    // Weighted zone sampling: richer suspended air around foyer & elongated main spine + all 4 wings
    const roll = rand();
    let x = 0;
    let z = 0;

    if (roll < 0.18) {
      // South Foyer (player spawn zone)
      x = (rand() - 0.5) * 4.8;
      z = 1.6 + rand() * 4.5;
    } else if (roll < 0.56) {
      // Elongated 26m Main Spine
      x = (rand() - 0.5) * 4.0;
      z = -18.8 + rand() * 20.6;
    } else if (roll < 0.69) {
      // SW 101-102 Wing & L-Turn
      if (rand() < 0.65) {
        x = -9.2 + rand() * 6.8;
        z = -2.5 + rand() * 3.1;
      } else {
        x = -9.1 + rand() * 2.4;
        z = -5.6 + rand() * 4.0;
      }
    } else if (roll < 0.80) {
      // East 103 & Stairwell Wing
      x = 2.4 + rand() * 6.8;
      z = -3.4 + rand() * 4.0;
    } else if (roll < 0.90) {
      // NW 104-105 Laundry Wing & L-Turn
      if (rand() < 0.65) {
        x = -9.6 + rand() * 7.0;
        z = -11.9 + rand() * 2.9;
      } else {
        x = -9.5 + rand() * 2.4;
        z = -15.8 + rand() * 4.8;
      }
    } else {
      // NE 106-107 Water-Meter Wing & L-Turn
      if (rand() < 0.65) {
        x = 2.6 + rand() * 7.0;
        z = -15.3 + rand() * 2.9;
      } else {
        x = 7.2 + rand() * 2.4;
        z = -13.6 + rand() * 5.0;
      }
    }

    const y = 0.24 + rand() * 2.46;

    positions[i * 3] = x;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = z;

    // Mix of fine ubiquitous dust specks & occasional slightly larger drifting lint/spores
    const sizeRoll = rand();
    scales[i] = sizeRoll > 0.82 ? 1.35 + rand() * 0.7 : 0.62 + rand() * 0.72;
    phases[i] = rand() * Math.PI * 2;
    speeds[i] = 0.14 + rand() * 0.38;
    brightness[i] = 0.62 + rand() * 0.62;
  }

  return {
    count: safeCount,
    positions,
    scales,
    phases,
    speeds,
    brightness,
  };
}

export function createInitialFlashlightState(
  yaw: number,
  pitch: number,
  initiallyOn: boolean
): FlashlightKinematicState {
  return {
    aimYaw: Number.isFinite(yaw) ? yaw : 0,
    aimPitch: Number.isFinite(pitch) ? pitch : 0,
    sweepVelocity: 0,
    warmupFactor: initiallyOn ? 1 : 0,
    swayX: 0,
    swayY: 0,
  };
}

/**
 * Pure frame-rate-independent handheld 1999 iron-shell flashlight kinematics:
 * - Weighted wrist inertia lag behind camera yaw/pitch
 * - Figure-8 walking sway + slow idle breathing + adrenaline micro-tremor
 * - 110ms tungsten filament warm-up ramp on switch-on
 * - Smoothed angular sweep velocity driving airborne dust flicker & swirl
 */
export function stepFlashlightKinematics(
  prev: FlashlightKinematicState,
  input: FlashlightKinematicInput
): FlashlightKinematicOutput {
  const dt = clamp(input.dt, 0.001, 0.2);
  const tension = clamp(input.heartbeatTension, 0, 1);

  // Weighted wrist inertia lag (slightly snappier under reduced motion)
  const lagLambda = input.reducedMotion ? 16.0 : 8.8;
  const lagAlpha = 1 - Math.exp(-lagLambda * dt);

  const yawDiff = shortestAngleDiff(prev.aimYaw, input.targetYaw);
  const pitchDiff = input.targetPitch - prev.aimPitch;

  const nextAimYaw = prev.aimYaw + yawDiff * lagAlpha;
  const nextAimPitch = clamp(prev.aimPitch + pitchDiff * lagAlpha, -1.545, 1.545);

  // Measure actual beam sweep angular speed (rad/s) for dust scintillation & air eddy swirl
  const stepYaw = nextAimYaw - prev.aimYaw;
  const stepPitch = nextAimPitch - prev.aimPitch;
  const instSweep = Math.sqrt(stepYaw * stepYaw + stepPitch * stepPitch) / dt;
  const sweepAlpha = 1 - Math.exp(-7.5 * dt);
  const nextSweepVelocity = clamp(
    prev.sweepVelocity + (Math.min(6.0, instSweep) - prev.sweepVelocity) * sweepAlpha,
    0,
    6.0
  );

  // Tungsten filament warm-up (110ms rise) + natural incandescent cool-down (360ms).
  // Coupled with computeFlashlightTransition() so switching off fades smoothly instead of
  // snapping to black on frame 0 and later rebounding via slow dark adaptation.
  const nextWarmup = input.effectiveOn
    ? Math.min(1, prev.warmupFactor + dt / 0.11)
    : Math.max(0, prev.warmupFactor - dt / FLASHLIGHT_COOLDOWN_SEC);

  // Subtle handheld figure-8 walking bob + slow idle breathing + nervous panic tremor
  const motionScale = input.reducedMotion ? 0.15 : 1.0;
  const walkAmp = input.isMoving ? 1.0 : 0.0;
  const targetSwayX =
    (Math.sin(input.walkPhase * 0.5) * 0.022 * walkAmp +
      Math.sin(input.elapsedSec * 1.15) * 0.0055) *
    motionScale;
  const targetSwayY =
    (Math.abs(Math.cos(input.walkPhase * 0.5)) * 0.018 * walkAmp +
      Math.sin(input.elapsedSec * 1.65 + 0.7) * 0.0065) *
    motionScale;

  const swayAlpha = 1 - Math.exp(-10.0 * dt);
  const nextSwayX = prev.swayX + (targetSwayX - prev.swayX) * swayAlpha;
  const nextSwayY = prev.swayY + (targetSwayY - prev.swayY) * swayAlpha;

  const tremorWeight = input.reducedMotion ? 0 : Math.max(0, (tension - 0.32) / 0.68);
  const tremorYaw =
    tremorWeight *
    (Math.sin(input.elapsedSec * 29.0) * 0.0075 + Math.cos(input.elapsedSec * 47.0) * 0.0045);
  const tremorPitch =
    tremorWeight *
    (Math.cos(input.elapsedSec * 34.0) * 0.006 + Math.sin(input.elapsedSec * 53.0) * 0.0035);

  // Subtle aim offset from handheld sway + panic tremor
  const finalYaw = nextAimYaw + nextSwayX * 0.45 + tremorYaw;
  const finalPitch = clamp(nextAimPitch + nextSwayY * 0.35 + tremorPitch, -1.555, 1.555);

  const cosPitch = Math.cos(finalPitch);
  const dirX = -Math.sin(finalYaw) * cosPitch;
  const dirY = Math.sin(finalPitch);
  const dirZ = -Math.cos(finalYaw) * cosPitch;

  const nextState: FlashlightKinematicState = {
    aimYaw: nextAimYaw,
    aimPitch: nextAimPitch,
    sweepVelocity: nextSweepVelocity,
    warmupFactor: nextWarmup,
    swayX: nextSwayX,
    swayY: nextSwayY,
  };

  return {
    state: nextState,
    aimYaw: finalYaw,
    aimPitch: finalPitch,
    dirX,
    dirY,
    dirZ,
    originOffsetRight: 0.17 + nextSwayX,
    originOffsetUp: -0.14 + nextSwayY,
    sweepIntensity: clamp(nextSweepVelocity / 2.2, 0, 1),
    warmupFactor: nextWarmup,
  };
}

/**
 * Pure reference math matching the GPU dust shader's beam-cone illumination calculation,
 * enabling deterministic unit testing of cone falloff and distance attenuation.
 */
export function computeDustBeamIllumination(
  particle: { x: number; y: number; z: number },
  flashOrigin: { x: number; y: number; z: number },
  flashDir: { x: number; y: number; z: number },
  cosOuter: number,
  cosInner: number,
  maxRange: number,
  flashIntensity: number
): number {
  if (flashIntensity <= 0.001 || maxRange <= 0.01) return 0;

  const dx = particle.x - flashOrigin.x;
  const dy = particle.y - flashOrigin.y;
  const dz = particle.z - flashOrigin.z;
  const distSq = dx * dx + dy * dy + dz * dz;
  if (distSq < 0.0025 || distSq > maxRange * maxRange) return 0;

  const dist = Math.sqrt(distSq);
  const dirLenSq = flashDir.x * flashDir.x + flashDir.y * flashDir.y + flashDir.z * flashDir.z;
  const dirLen = dirLenSq > 0 ? Math.sqrt(dirLenSq) : 1;
  const cosAngle = (dx * flashDir.x + dy * flashDir.y + dz * flashDir.z) / (dist * dirLen);

  const cone = smoothstep(cosOuter, cosInner, cosAngle);
  if (cone <= 0) return 0;

  const distFalloff = 1 - smoothstep(0.65, maxRange, dist);
  const nearFade = smoothstep(0.28, 0.85, dist);
  return clamp(cone * distFalloff * nearFade * clamp(flashIntensity, 0, 1.35), 0, 1);
}

/**
 * Creates a single-draw-call GPU floating dust point cloud for the 1999 analog corridor.
 * Motes remain low-opacity ambient specks in darkness, and brighten, micro-flicker, and
 * gently swirl when the handheld flashlight cone sweeps across them.
 */
export function createCorridorDustPointCloud(
  count: number = DUST_PARTICLE_COUNT
): CorridorDustPointCloud {
  const attrs = generateDustParticleAttributes(count);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(attrs.positions, 3));
  geometry.setAttribute('aScale', new THREE.BufferAttribute(attrs.scales, 1));
  geometry.setAttribute('aPhase', new THREE.BufferAttribute(attrs.phases, 1));
  geometry.setAttribute('aSpeed', new THREE.BufferAttribute(attrs.speeds, 1));
  geometry.setAttribute('aBrightness', new THREE.BufferAttribute(attrs.brightness, 1));

  const material = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: 1 },
      uFlashPos: { value: new THREE.Vector3(0, 1.42, 5.45) },
      uFlashDir: { value: new THREE.Vector3(0, 0, -1) },
      uFlashColor: { value: new THREE.Color(0xffe7b8) },
      uFlashIntensity: { value: 1.0 },
      uFlashCosOuter: { value: Math.cos(Math.PI / 3.9) },
      uFlashCosInner: { value: Math.cos(Math.PI / 9.5) },
      uFlashRange: { value: 13.5 },
      uSweepVelocity: { value: 0.0 },
      uFogDensity: { value: 0.118 },
    },
    vertexShader: /* glsl */ `
      attribute float aScale;
      attribute float aPhase;
      attribute float aSpeed;
      attribute float aBrightness;

      uniform float uTime;
      uniform float uPixelRatio;
      uniform vec3 uFlashPos;
      uniform vec3 uFlashDir;
      uniform float uFlashIntensity;
      uniform float uFlashCosOuter;
      uniform float uFlashCosInner;
      uniform float uFlashRange;
      uniform float uSweepVelocity;
      uniform float uFogDensity;

      varying float vAlpha;
      varying float vBeamLit;
      varying float vFlicker;
      varying float vPhase;

      void main() {
        // Gentle buoyant floating curl drift across corridor height [0.22..2.68]
        vec3 pos = position;
        float driftT = uTime * aSpeed;
        pos.y = mod(position.y - 0.22 + driftT * 0.19, 2.46) + 0.22;
        pos.x += sin(uTime * (0.42 + aSpeed * 0.65) + aPhase) * 0.11 + cos(uTime * 0.23 + aPhase * 1.7) * 0.05;
        pos.z += cos(uTime * (0.38 + aSpeed * 0.55) + aPhase * 1.3) * 0.11;

        // Evaluate live flashlight cone intersection in world space
        vec3 toMote = pos - uFlashPos;
        float distToFlash = length(toMote);
        vec3 toMoteDir = distToFlash > 0.001 ? toMote / distToFlash : vec3(0.0, 0.0, -1.0);
        float cosAngle = dot(toMoteDir, normalize(uFlashDir));

        float coneMask = smoothstep(uFlashCosOuter, uFlashCosInner, cosAngle);
        float coreHotspot = smoothstep(uFlashCosInner, 0.992, cosAngle);
        float rangeFade = 1.0 - smoothstep(0.65, uFlashRange, distToFlash);
        float nearFlashFade = smoothstep(0.28, 0.82, distToFlash);

        float beamLit = clamp(
          coneMask * rangeFade * nearFlashFade * uFlashIntensity * (0.82 + coreHotspot * 0.55),
          0.0,
          1.35
        );

        // Subtle air-swirl eddy displacement when the flashlight beam sweeps across suspended motes
        vec3 beamRight = normalize(cross(uFlashDir, vec3(0.0, 1.0, 0.0)) + vec3(0.0001, 0.0, 0.0));
        float swirlAmp = clamp(uSweepVelocity, 0.0, 1.0) * beamLit * 0.065;
        pos += beamRight * sin(uTime * 5.2 + aPhase * 3.1) * swirlAmp;
        pos.y += cos(uTime * 4.4 + aPhase * 2.3) * swirlAmp * 0.65;

        // Organic micro-flicker & glint when illuminated or swept by the beam
        float baseShimmer = 0.78 + 0.22 * sin(uTime * (2.6 + aSpeed * 5.5) + aPhase * 7.3);
        float sweepGlint = 0.62 + 0.38 * sin(uTime * (9.5 + aSpeed * 14.0) + aPhase * 19.1);
        float flicker = mix(baseShimmer, sweepGlint, clamp(beamLit * (0.55 + uSweepVelocity * 0.65), 0.0, 1.0));

        vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
        float camDist = max(0.05, -mvPosition.z);

        // Smooth near-lens fade (zero popping squares) & exponential void-fog attenuation
        float nearCamFade = smoothstep(0.42, 1.25, camDist);
        float fogFade = exp(-pow(camDist * uFogDensity * 0.85, 2.0));

        // Low ambient 1999 analog alpha in dark areas; crisp glowing glints inside flashlight cone
        float ambientAlpha = 0.085 * aBrightness;
        float litAlpha = beamLit * (0.44 + coreHotspot * 0.24) * aBrightness;
        vAlpha = clamp((ambientAlpha + litAlpha) * flicker * nearCamFade * fogFade, 0.0, 0.78);
        vBeamLit = clamp(beamLit, 0.0, 1.0);
        vFlicker = flicker;
        vPhase = aPhase;

        float baseSize = (18.0 + beamLit * 12.0 + coreHotspot * 5.0) * aScale * uPixelRatio;
        gl_PointSize = clamp(baseSize / camDist, 1.25, 26.0);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uFlashColor;

      varying float vAlpha;
      varying float vBeamLit;
      varying float vFlicker;
      varying float vPhase;

      void main() {
        vec2 p = gl_PointCoord - 0.5;
        // Subtle organic dust-speck asymmetry rather than clinical perfect circles
        float c = cos(vPhase);
        float s = sin(vPhase);
        vec2 rp = vec2(p.x * c - p.y * s, p.x * s + p.y * c);
        rp.x *= 1.18;

        float r = length(rp);
        if (r > 0.5) discard;

        // Soft feathered bokeh halo + warm specular mote core
        float softHalo = smoothstep(0.5, 0.04, r);
        float moteCore = smoothstep(0.24, 0.0, r);
        float shapeAlpha = softHalo * 0.55 + moteCore * 0.65;

        vec3 ambientTint = vec3(0.76, 0.74, 0.63);
        vec3 litTint = mix(uFlashColor * 1.12, vec3(1.0, 0.96, 0.86), moteCore * 0.45);
        vec3 finalColor = mix(ambientTint, litTint, clamp(vBeamLit * 1.15, 0.0, 1.0));
        finalColor *= (0.85 + 0.25 * vFlicker);

        float alpha = vAlpha * shapeAlpha;
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(finalColor, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = 6;

  return {
    points,
    geometry,
    material,
    count: attrs.count,
  };
}
