import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GHOST_PHYSICS_BONE_NAMES,
  createGhostPhysicsState,
  stepGhostPhysics,
  type GhostPhysicsStepInput,
} from './ghostPhysicsEngine';

function base(over: Partial<GhostPhysicsStepInput> = {}): GhostPhysicsStepInput {
  return {
    dt: 1 / 60, elapsed: 0, worldX: 0, worldZ: 0, worldYaw: 0,
    playerX: 0, playerZ: 5, playerEyeY: 1.6, mode: 'flicker_approach',
    gazeIntensity: 0, beamHitIntensity: 0, beamSnapPulse: 0, leanSign: 1, ...over,
  };
}

/** Run along +Z (local forward when yaw=0) at given speed. */
function run(frames: number, speed: number, over: Partial<GhostPhysicsStepInput> = {}, st = createGhostPhysicsState(), z0 = { z: 0, t: 0 }) {
  let out = stepGhostPhysics(st, base({ worldZ: z0.z, elapsed: z0.t, ...over }));
  for (let i = 0; i < frames; i++) {
    z0.z += speed / 60; z0.t += 1 / 60;
    out = stepGhostPhysics(st, base({ worldZ: z0.z, elapsed: z0.t, ...over }));
  }
  return { st, out, z0 };
}

test('1000-frame stability with dt spikes and teleports', () => {
  const st = createGhostPhysicsState();
  let t = 0;
  for (let i = 0; i < 1000; i++) {
    const dt = i % 97 === 0 ? 0.5 : i % 53 === 0 ? 0 : 1 / 60;
    t += dt;
    const tele = i % 211 === 0 ? 20 : 0;
    const out = stepGhostPhysics(st, base({
      dt, elapsed: t, worldX: Math.sin(t * 3) * 2 + tele, worldZ: Math.cos(t * 5) * 2,
      worldYaw: t * 4, beamSnapPulse: i % 37 === 0 ? 1 : 0, gazeIntensity: 1,
      mode: i % 300 < 150 ? 'pursuing' : 'wardrobe_stalk', playerX: Math.sin(t) * 3,
    }));
    for (const n of GHOST_PHYSICS_BONE_NAMES) {
      const b = out.boneOffsets[n];
      for (const v of [b.rx, b.ry, b.rz]) {
        assert.ok(Number.isFinite(v), `${n} NaN at ${i}`);
        assert.ok(Math.abs(v) < 2.5, `${n} unbounded ${v}`);
      }
    }
    assert.ok(Number.isFinite(out.hipsOffsetY) && Number.isFinite(out.clipTimeScale));
  }
});

test('forward motion trails hair/robe back; sudden stop overshoots forward', () => {
  const r = run(90, 2);
  assert.ok(r.out.boneOffsets.hair_B_1.rx < -0.2, 'hair trails back');
  assert.ok(r.out.boneOffsets.robe_B_2.rx < -0.1, 'robe trails back');
  let maxFwd = -Infinity;
  for (let i = 0; i < 40; i++) {
    r.z0.t += 1 / 60;
    const o = stepGhostPhysics(r.st, base({ worldZ: r.z0.z, elapsed: r.z0.t }));
    maxFwd = Math.max(maxFwd, o.boneOffsets.hair_B_2.rx);
  }
  assert.ok(maxFwd > 0.02, `forward overshoot ${maxFwd}`);
});

test('yaw turn produces centrifugal lateral sway', () => {
  const st = createGhostPhysicsState();
  let out = stepGhostPhysics(st, base());
  for (let i = 1; i < 30; i++) out = stepGhostPhysics(st, base({ worldYaw: i * 0.05, elapsed: i / 60 }));
  assert.ok(out.boneOffsets.hair_B_1.rz < -0.1, `rz ${out.boneOffsets.hair_B_1.rz}`);
});

test('gaze tracking turns head/neck toward player within limits', () => {
  for (const sx of [1, -1]) {
    const st = createGhostPhysicsState();
    let out = stepGhostPhysics(st, base());
    for (let i = 0; i < 120; i++) out = stepGhostPhysics(st, base({ playerX: sx * 5, playerZ: 0.5, gazeIntensity: 1, elapsed: i / 60 }));
    assert.equal(Math.sign(out.boneOffsets.head.ry), sx);
    assert.equal(Math.sign(out.boneOffsets.neck.ry), sx);
    assert.ok(Math.abs(out.boneOffsets.head.ry) <= 0.8 && Math.abs(out.boneOffsets.neck.ry) <= 0.6);
  }
});

test('beamSnapPulse spikes twitch and flinch; reducedMotion damps', () => {
  const measure = (reducedMotion: boolean) => {
    const st = createGhostPhysicsState();
    stepGhostPhysics(st, base({ reducedMotion }));
    const o = stepGhostPhysics(st, base({ beamSnapPulse: 1, reducedMotion, elapsed: 1 / 60 }));
    const tw = o.twitchIntensity;
    let flinch = 0;
    for (let i = 0; i < 10; i++) {
      const p = stepGhostPhysics(st, base({ reducedMotion, elapsed: (i + 2) / 60 }));
      flinch = Math.max(flinch, Math.abs(p.boneOffsets.head.rx) + Math.abs(p.boneOffsets.neck.ry));
    }
    return { tw, flinch };
  };
  const full = measure(false), red = measure(true);
  assert.ok(full.tw > 0.8);
  assert.ok(full.flinch > 0.05);
  assert.ok(red.tw < full.tw * 0.5);
  assert.ok(red.flinch < full.flinch);
});

test('mode behavior: pursuing speed scaling vs stalk vs peek', () => {
  const slow = run(60, 0.5, { mode: 'pursuing' }).out.clipTimeScale;
  const fastR = run(60, 3, { mode: 'pursuing' });
  assert.ok(fastR.out.clipTimeScale > slow);
  assert.ok(fastR.out.boneOffsets.spine.rx > 0.05, 'forward lean');
  const stalk = run(30, 0, { mode: 'wardrobe_stalk' }).out;
  assert.ok(stalk.boneOffsets['hand.L'].rx < 0 && stalk.hipsOffsetY < 0);
  const peek = run(30, 0, { mode: 'corner_peek' }).out;
  assert.ok(Math.abs(peek.boneOffsets.head.rz) > Math.abs(stalk.boneOffsets.head.rz) - 0.5);
  assert.notEqual(peek.clipTimeScale, stalk.clipTimeScale);
});
