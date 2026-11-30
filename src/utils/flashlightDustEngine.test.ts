import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeDustBeamIllumination,
  computeFlashlightTransition,
  createInitialFlashlightState,
  DUST_PARTICLE_COUNT,
  FLASHLIGHT_COOLDOWN_SEC,
  generateDustParticleAttributes,
  stepFlashlightKinematics,
} from './flashlightDustEngine';

test('generateDustParticleAttributes seeds deterministic motes within expanded 1F bounds', () => {
  const a = generateDustParticleAttributes(DUST_PARTICLE_COUNT);
  const b = generateDustParticleAttributes(DUST_PARTICLE_COUNT);

  assert.equal(a.count, DUST_PARTICLE_COUNT);
  assert.equal(a.positions.length, DUST_PARTICLE_COUNT * 3);
  assert.equal(a.scales.length, DUST_PARTICLE_COUNT);
  assert.deepEqual(a.positions, b.positions);

  let hasDeepNorth = false;
  let hasWestWing = false;
  let hasEastWing = false;

  for (let i = 0; i < a.count; i++) {
    const x = a.positions[i * 3];
    const y = a.positions[i * 3 + 1];
    const z = a.positions[i * 3 + 2];

    assert.ok(y >= 0.2 && y <= 2.8, `dust y=${y} out of ceiling range`);
    assert.ok(x >= -10.0 && x <= 10.0, `dust x=${x} out of wing bounds`);
    assert.ok(z >= -19.2 && z <= 6.5, `dust z=${z} out of spine bounds`);
    assert.ok(a.scales[i] > 0.5 && a.scales[i] < 2.2);

    if (z < -12) hasDeepNorth = true;
    if (x < -4) hasWestWing = true;
    if (x > 4) hasEastWing = true;
  }

  assert.equal(hasDeepNorth, true);
  assert.equal(hasWestWing, true);
  assert.equal(hasEastWing, true);
});

test('stepFlashlightKinematics applies handheld inertia lag, sweep velocity, and tungsten warm-up', () => {
  const init = createInitialFlashlightState(0, 0, false);
  assert.equal(init.warmupFactor, 0);

  // Sudden turn left while switching flashlight on
  const step1 = stepFlashlightKinematics(init, {
    targetYaw: 1.0,
    targetPitch: 0.15,
    walkPhase: 0,
    isMoving: false,
    elapsedSec: 0.05,
    dt: 0.05,
    effectiveOn: true,
    heartbeatTension: 0.1,
    reducedMotion: false,
  });

  // Barrel should lag behind camera target yaw (not snap instantaneously to 1.0)
  assert.ok(step1.state.aimYaw > 0.1 && step1.state.aimYaw < 0.75);
  assert.ok(step1.sweepIntensity > 0.1, 'turning should produce sweep intensity');
  assert.ok(step1.warmupFactor > 0.3 && step1.warmupFactor < 0.8, 'filament should ramp smoothly');

  // After settling for ~0.5s with no further turning, inertia converges and warmup completes
  let st = step1.state;
  let lastOut = step1;
  for (let i = 0; i < 20; i++) {
    lastOut = stepFlashlightKinematics(st, {
      targetYaw: 1.0,
      targetPitch: 0.15,
      walkPhase: 0,
      isMoving: false,
      elapsedSec: 0.1 + i * 0.04,
      dt: 0.04,
      effectiveOn: true,
      heartbeatTension: 0.1,
      reducedMotion: false,
    });
    st = lastOut.state;
  }

  assert.ok(Math.abs(st.aimYaw - 1.0) < 0.02);
  assert.equal(lastOut.warmupFactor, 1);
  assert.ok(lastOut.sweepIntensity < 0.15);
});

test('computeDustBeamIllumination lights motes inside the cone and stays dark outside or when off', () => {
  const origin = { x: 0, y: 1.4, z: 0 };
  const dir = { x: 0, y: 0, z: -1 };
  const cosOuter = Math.cos(Math.PI / 4);
  const cosInner = Math.cos(Math.PI / 10);

  const centerLit = computeDustBeamIllumination(
    { x: 0, y: 1.4, z: -3.2 },
    origin,
    dir,
    cosOuter,
    cosInner,
    13,
    1.0
  );
  const edgeLit = computeDustBeamIllumination(
    { x: 1.8, y: 1.4, z: -3.2 },
    origin,
    dir,
    cosOuter,
    cosInner,
    13,
    1.0
  );
  const behindDark = computeDustBeamIllumination(
    { x: 0, y: 1.4, z: 3.0 },
    origin,
    dir,
    cosOuter,
    cosInner,
    13,
    1.0
  );
  const offDark = computeDustBeamIllumination(
    { x: 0, y: 1.4, z: -3.2 },
    origin,
    dir,
    cosOuter,
    cosInner,
    13,
    0.0
  );

  assert.ok(centerLit > 0.7, `expected bright center mote, got ${centerLit}`);
  assert.ok(edgeLit > 0 && edgeLit < centerLit, 'outer cone edge should be dimmer than center');
  assert.equal(behindDark, 0);
  assert.equal(offDark, 0);
});

test('computeFlashlightTransition fades beam smoothly on switch-off without black-trough dip and synchronizes dark adaptation', () => {
  let state = createInitialFlashlightState(0, 0, true);
  let lastInt = 1;
  let lastRange = 1;
  let lastWarmth = 0.05;

  const beams: number[] = [];
  const adapts: number[] = [];
  const dt = 0.04;
  const steps = Math.ceil(FLASHLIGHT_COOLDOWN_SEC / dt) + 2;

  for (let i = 0; i < steps; i++) {
    const kin = stepFlashlightKinematics(state, {
      targetYaw: 0,
      targetPitch: 0,
      walkPhase: 0,
      isMoving: false,
      elapsedSec: i * dt,
      dt,
      effectiveOn: false,
      heartbeatTension: 0,
      reducedMotion: false,
    });
    state = kin.state;

    // Even though batteryEngine returns liveIntensityMultiplier = 0 when switched off,
    // transition must preserve lastLitIntensity until warmupFactor reaches 0.
    const trans = computeFlashlightTransition({
      effectiveOn: false,
      warmupFactor: kin.warmupFactor,
      liveIntensityMultiplier: 0,
      liveRangeMultiplier: 0,
      liveWarmthShift: 1,
      lastLitIntensityMultiplier: lastInt,
      lastLitRangeMultiplier: lastRange,
      lastLitWarmthShift: lastWarmth,
      flickerScale: 1,
    });
    lastInt = trans.nextLastLitIntensity;
    lastRange = trans.nextLastLitRange;
    lastWarmth = trans.nextLastLitWarmth;
    beams.push(trans.beamIntensityScale);
    adapts.push(trans.targetDarkAdapt);
  }

  // First frame after pressing F must NOT snap to 0 (no instant blackout flash)
  assert.ok(beams[0] > 0.7, `expected smooth afterglow on first off frame, got ${beams[0]}`);
  // Final settled frame must reach 0 beam and full dark adaptation
  assert.equal(beams[beams.length - 1], 0);
  assert.equal(adapts[adapts.length - 1], 1);

  // Beam must decrease monotonically while dark adaptation increases monotonically in lockstep
  for (let i = 1; i < beams.length; i++) {
    assert.ok(beams[i] <= beams[i - 1] + 1e-6, 'beam intensity must decrease monotonically');
    assert.ok(adapts[i] >= adapts[i - 1] - 1e-6, 'dark adaptation must increase monotonically');
  }
});
