import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeFpLegsVisibility,
  createInitialFpLegsState,
  FP_LEGS_BACK_OFFSET_M,
  FP_LEGS_BACK_STRAFE_MAX_YAW_RAD,
  FP_LEGS_FWD_STRAFE_MAX_YAW_RAD,
  FP_LEGS_REQUIRED_CLIPS,
  FP_LEGS_RUN_BASE_SPEED,
  FP_LEGS_TURN_DEADZONE_RAD,
  FP_LEGS_WALK_BASE_SPEED,
  normalizeAngleDelta,
  stepFpLegsKinematics,
  type FpLegsStepInput,
} from './fpLegsEngine';

function makeInput(overrides: Partial<FpLegsStepInput> = {}): FpLegsStepInput {
  return {
    cameraYaw: 0,
    vx: 0,
    vz: 0,
    isStationary: true,
    isSprinting: false,
    stompTimestamp: 0,
    dt: 0.05,
    reducedMotion: false,
    ...overrides,
  };
}

test('FP_LEGS_REQUIRED_CLIPS and createInitialFpLegsState match contract', () => {
  assert.deepEqual(FP_LEGS_REQUIRED_CLIPS, ['idle', 'walk', 'run', 'stomp']);

  const initial = createInitialFpLegsState(0.5);
  assert.equal(initial.bodyYaw, 0.5);
  assert.equal(initial.lastStompTimestamp, 0);
  assert.equal(initial.isTurningInPlace, false);

  const wrapped = createInitialFpLegsState(Math.PI * 3, 1234);
  assert.ok(Math.abs(wrapped.bodyYaw - Math.PI) < 1e-9);
  assert.equal(wrapped.lastStompTimestamp, 1234);
});

test('computeFpLegsVisibility hides only during wardrobe, door fx, prologue jump scare, or death scare', () => {
  assert.equal(
    computeFpLegsVisibility({
      hidingWardrobe: false,
      doorFxActive: false,
      isPrologueJumpScare: false,
      isDeathScare: false,
    }),
    true,
  );

  const hidingCases = [
    { hidingWardrobe: true, doorFxActive: false, isPrologueJumpScare: false, isDeathScare: false },
    { hidingWardrobe: false, doorFxActive: true, isPrologueJumpScare: false, isDeathScare: false },
    { hidingWardrobe: false, doorFxActive: false, isPrologueJumpScare: true, isDeathScare: false },
    { hidingWardrobe: false, doorFxActive: false, isPrologueJumpScare: false, isDeathScare: true },
  ];
  for (const flags of hidingCases) {
    assert.equal(computeFpLegsVisibility(flags), false);
  }
});

test('normalizeAngleDelta wraps angles into (-PI, PI]', () => {
  assert.equal(normalizeAngleDelta(0), 0);
  assert.ok(Math.abs(normalizeAngleDelta(Math.PI) - Math.PI) < 1e-12);
  assert.ok(Math.abs(normalizeAngleDelta(-Math.PI) - Math.PI) < 1e-12);
  assert.ok(Math.abs(normalizeAngleDelta(Math.PI * 3) - Math.PI) < 1e-12);
  assert.ok(Math.abs(normalizeAngleDelta(-Math.PI * 3) - Math.PI) < 1e-12);
  assert.ok(Math.abs(normalizeAngleDelta(Math.PI * 2)) < 1e-12);
  assert.ok(Math.abs(normalizeAngleDelta(-Math.PI * 2)) < 1e-12);
  assert.ok(Math.abs(normalizeAngleDelta(Math.PI + 0.25) - (-Math.PI + 0.25)) < 1e-12);
  assert.equal(normalizeAngleDelta(Number.NaN), 0);
  assert.equal(normalizeAngleDelta(Number.POSITIVE_INFINITY), 0);
});

test('stationary head turn inside +-38 deg deadzone keeps lower body still', () => {
  const state = createInitialFpLegsState(0);

  const rightEdge = stepFpLegsKinematics(state, makeInput({ cameraYaw: FP_LEGS_TURN_DEADZONE_RAD }));
  assert.equal(rightEdge.bodyYaw, 0);
  assert.equal(rightEdge.state.isTurningInPlace, false);
  assert.equal(rightEdge.locomotionClip, 'idle');
  assert.equal(rightEdge.locomotionTimeScale, 1);

  const leftInside = stepFpLegsKinematics(state, makeInput({ cameraYaw: -0.5 }));
  assert.equal(leftInside.bodyYaw, 0);
  assert.equal(leftInside.state.isTurningInPlace, false);
  assert.equal(leftInside.locomotionClip, 'idle');
});

test('stationary head turn beyond +-38 deg smoothly pulls body to deadzone edge and settles to idle', () => {
  let state = createInitialFpLegsState(0);
  const targetCameraYaw = 1.25;

  const first = stepFpLegsKinematics(state, makeInput({ cameraYaw: targetCameraYaw, dt: 0.016 }));
  assert.equal(first.state.isTurningInPlace, true);
  assert.equal(first.locomotionClip, 'walk');
  assert.equal(first.locomotionTimeScale, 0.45);
  assert.ok(first.bodyYaw > 0 && first.bodyYaw < targetCameraYaw - FP_LEGS_TURN_DEADZONE_RAD);

  state = first.state;
  for (let i = 0; i < 60; i += 1) {
    const out = stepFpLegsKinematics(state, makeInput({ cameraYaw: targetCameraYaw, dt: 0.016 }));
    state = out.state;
  }

  const settled = stepFpLegsKinematics(state, makeInput({ cameraYaw: targetCameraYaw, dt: 0.016 }));
  assert.equal(settled.state.isTurningInPlace, false);
  assert.equal(settled.locomotionClip, 'idle');
  assert.ok(Math.abs(normalizeAngleDelta(targetCameraYaw - settled.bodyYaw)) <= FP_LEGS_TURN_DEADZONE_RAD + 1e-9);
});

test('stationary turn respects +-PI wrap seam and reducedMotion softens turn speed', () => {
  const seamState = createInitialFpLegsState(3.0);
  // 3.0 to -3.0 is only +0.283 rad (within deadzone)
  const insideSeam = stepFpLegsKinematics(seamState, makeInput({ cameraYaw: -3.0 }));
  assert.equal(insideSeam.bodyYaw, 3.0);
  assert.equal(insideSeam.state.isTurningInPlace, false);

  // 3.0 to -2.0 is +1.283 rad (beyond deadzone, rotates across +PI -> -PI)
  const acrossSeam = stepFpLegsKinematics(seamState, makeInput({ cameraYaw: -2.0, dt: 0.05 }));
  assert.equal(acrossSeam.state.isTurningInPlace, true);
  const deltaMoved = normalizeAngleDelta(acrossSeam.bodyYaw - 3.0);
  assert.ok(deltaMoved > 0 && deltaMoved < 0.7);

  // reducedMotion produces smaller single-step angular travel
  const base = createInitialFpLegsState(0);
  const normalStep = stepFpLegsKinematics(base, makeInput({ cameraYaw: 1.5, dt: 0.02, reducedMotion: false }));
  const reducedStep = stepFpLegsKinematics(base, makeInput({ cameraYaw: 1.5, dt: 0.02, reducedMotion: true }));
  assert.ok(reducedStep.bodyYaw < normalStep.bodyYaw);
  assert.ok(reducedStep.locomotionTimeScale < normalStep.locomotionTimeScale);
});

test('forward walk, sprint, and speed timeScale clamping match base speeds', () => {
  const state = createInitialFpLegsState(0);

  const walk = stepFpLegsKinematics(
    state,
    makeInput({
      cameraYaw: 0,
      vx: 0,
      vz: -FP_LEGS_WALK_BASE_SPEED,
      isStationary: false,
      isSprinting: false,
    }),
  );
  assert.equal(walk.locomotionClip, 'walk');
  assert.ok(Math.abs(walk.locomotionTimeScale - 1.0) < 1e-6);
  assert.equal(walk.state.isTurningInPlace, false);

  const run = stepFpLegsKinematics(
    state,
    makeInput({
      cameraYaw: 0,
      vx: 0,
      vz: -FP_LEGS_RUN_BASE_SPEED,
      isStationary: false,
      isSprinting: true,
    }),
  );
  assert.equal(run.locomotionClip, 'run');
  assert.ok(Math.abs(run.locomotionTimeScale - 1.0) < 1e-6);

  const slowWalk = stepFpLegsKinematics(
    state,
    makeInput({ cameraYaw: 0, vx: 0, vz: -0.4, isStationary: false }),
  );
  assert.equal(slowWalk.locomotionTimeScale, 0.55);

  const fastRun = stepFpLegsKinematics(
    state,
    makeInput({ cameraYaw: 0, vx: 0, vz: -9.0, isStationary: false, isSprinting: true }),
  );
  assert.equal(fastRun.locomotionTimeScale, 1.35);
});

test('diagonal forward and lateral strafe clamp body yaw offset within +-0.96 rad', () => {
  // Pure right strafe at cameraYaw=0 -> right is +X, yaw rotates negative (clockwise) clamped to -0.96
  let state = createInitialFpLegsState(0);
  for (let i = 0; i < 40; i += 1) {
    state = stepFpLegsKinematics(
      state,
      makeInput({ cameraYaw: 0, vx: 2.65, vz: 0, isStationary: false, dt: 0.05 }),
    ).state;
  }
  assert.ok(Math.abs(state.bodyYaw - -FP_LEGS_FWD_STRAFE_MAX_YAW_RAD) < 1e-3);

  // Pure left strafe at cameraYaw=0 -> left is -X, yaw rotates positive (CCW) clamped to +0.96
  let leftState = createInitialFpLegsState(0);
  for (let i = 0; i < 40; i += 1) {
    leftState = stepFpLegsKinematics(
      leftState,
      makeInput({ cameraYaw: 0, vx: -2.65, vz: 0, isStationary: false, dt: 0.05 }),
    ).state;
  }
  assert.ok(Math.abs(leftState.bodyYaw - FP_LEGS_FWD_STRAFE_MAX_YAW_RAD) < 1e-3);

  // Diagonal forward-right (vx=+2, vz=-2) -> target -PI/4 (~-0.7854 rad)
  let diagState = createInitialFpLegsState(0);
  for (let i = 0; i < 40; i += 1) {
    diagState = stepFpLegsKinematics(
      diagState,
      makeInput({ cameraYaw: 0, vx: 2, vz: -2, isStationary: false, dt: 0.05 }),
    ).state;
  }
  assert.ok(Math.abs(diagState.bodyYaw - -Math.PI / 4) < 1e-3);

  // Rotated cameraYaw = PI/2 faces -X; moving -X is straight forward (zero offset)
  const rotatedCam = createInitialFpLegsState(Math.PI / 2);
  const out = stepFpLegsKinematics(
    rotatedCam,
    makeInput({ cameraYaw: Math.PI / 2, vx: -2.65, vz: 0, isStationary: false, dt: 0.05 }),
  );
  assert.ok(Math.abs(out.bodyYaw - Math.PI / 2) < 1e-6);
  assert.ok(out.locomotionTimeScale > 0);
});

test('backward and diagonal-backward emit negative timeScale and counter-angle clamped to +-0.65 rad', () => {
  const initial = createInitialFpLegsState(0);
  const backStraight = stepFpLegsKinematics(
    initial,
    makeInput({ cameraYaw: 0, vx: 0, vz: FP_LEGS_WALK_BASE_SPEED, isStationary: false }),
  );
  assert.equal(backStraight.locomotionClip, 'walk');
  assert.ok(Math.abs(backStraight.locomotionTimeScale - -1.0) < 1e-6);
  assert.ok(Math.abs(backStraight.bodyYaw) < 1e-6);

  // Fast backward clamps to -1.25; slow backward clamps to -0.55
  const fastBack = stepFpLegsKinematics(
    initial,
    makeInput({ cameraYaw: 0, vx: 0, vz: 6.0, isStationary: false }),
  );
  assert.equal(fastBack.locomotionTimeScale, -1.25);

  const slowBack = stepFpLegsKinematics(
    initial,
    makeInput({ cameraYaw: 0, vx: 0, vz: 0.4, isStationary: false }),
  );
  assert.equal(slowBack.locomotionTimeScale, -0.55);

  // Backward-right (vx=+2, vz=+2): toes counter-rotate left (+yaw, clamped to +0.65 rad)
  let backRight = createInitialFpLegsState(0);
  for (let i = 0; i < 40; i += 1) {
    backRight = stepFpLegsKinematics(
      backRight,
      makeInput({ cameraYaw: 0, vx: 2, vz: 2, isStationary: false, dt: 0.05 }),
    ).state;
  }
  assert.ok(Math.abs(backRight.bodyYaw - FP_LEGS_BACK_STRAFE_MAX_YAW_RAD) < 1e-3);

  // Backward-left (vx=-2, vz=+2): toes counter-rotate right (-yaw, clamped to -0.65 rad)
  let backLeft = createInitialFpLegsState(0);
  for (let i = 0; i < 40; i += 1) {
    backLeft = stepFpLegsKinematics(
      backLeft,
      makeInput({ cameraYaw: 0, vx: -2, vz: 2, isStationary: false, dt: 0.05 }),
    ).state;
  }
  assert.ok(Math.abs(backLeft.bodyYaw - -FP_LEGS_BACK_STRAFE_MAX_YAW_RAD) < 1e-3);
});

test('backOffset always points 0.20m behind cameraYaw even when bodyYaw diverges', () => {
  assert.equal(FP_LEGS_BACK_OFFSET_M, 0.2);
  const yaws = [0, Math.PI / 2, -Math.PI / 2, Math.PI, 0.73, -2.1];
  for (const yaw of yaws) {
    const out = stepFpLegsKinematics(
      createInitialFpLegsState(yaw),
      makeInput({ cameraYaw: yaw }),
    );
    const fwdX = -Math.sin(yaw);
    const fwdZ = -Math.cos(yaw);
    const len = Math.hypot(out.backOffsetX, out.backOffsetZ);
    const dot = out.backOffsetX * fwdX + out.backOffsetZ * fwdZ;

    assert.ok(Math.abs(len - FP_LEGS_BACK_OFFSET_M) < 1e-12);
    assert.ok(Math.abs(dot - -FP_LEGS_BACK_OFFSET_M) < 1e-12);
  }

  // Strafing rotates bodyYaw to +-0.96 rad, but backOffset stays strictly behind cameraYaw=0 (+Z)
  let strafeState = createInitialFpLegsState(0);
  let lastOut = stepFpLegsKinematics(
    strafeState,
    makeInput({ cameraYaw: 0, vx: -2.65, vz: 0, isStationary: false, dt: 0.05 }),
  );
  for (let i = 0; i < 30; i += 1) {
    lastOut = stepFpLegsKinematics(
      strafeState,
      makeInput({ cameraYaw: 0, vx: -2.65, vz: 0, isStationary: false, dt: 0.05 }),
    );
    strafeState = lastOut.state;
  }
  assert.ok(Math.abs(lastOut.bodyYaw) > 0.8);
  assert.ok(Math.abs(lastOut.backOffsetX) < 1e-12);
  assert.ok(Math.abs(lastOut.backOffsetZ - FP_LEGS_BACK_OFFSET_M) < 1e-12);
});

test('stomp triggers only on rising edge of stompTimestamp and never mutates input state', () => {
  const s0 = createInitialFpLegsState(0, 100);
  const snapshot = { ...s0 };

  const same = stepFpLegsKinematics(s0, makeInput({ stompTimestamp: 100 }));
  assert.equal(same.triggerStomp, false);
  assert.equal(same.state.lastStompTimestamp, 100);

  const rising = stepFpLegsKinematics(same.state, makeInput({ stompTimestamp: 250 }));
  assert.equal(rising.triggerStomp, true);
  assert.equal(rising.state.lastStompTimestamp, 250);

  const held = stepFpLegsKinematics(rising.state, makeInput({ stompTimestamp: 250 }));
  assert.equal(held.triggerStomp, false);
  assert.equal(held.state.lastStompTimestamp, 250);

  const older = stepFpLegsKinematics(held.state, makeInput({ stompTimestamp: 200 }));
  assert.equal(older.triggerStomp, false);
  assert.equal(older.state.lastStompTimestamp, 250);

  // Original state was never mutated
  assert.deepEqual(s0, snapshot);
});
