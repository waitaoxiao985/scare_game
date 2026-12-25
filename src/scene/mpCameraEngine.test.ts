import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addMpCameraShake,
  clampFpPitch,
  computeAimYawFromWorldPoint,
  createMpCameraPose,
  createMpCameraState,
  localInputToWorldXZ,
  MP_CAMERA_CONSTANTS,
  resetMpCameraState,
  startMpCameraIntro,
  updateMpCamera,
} from './mpCameraEngine';

test('mpCameraEngine starts in fp_intro and settles to fp_active within 1.2s at eyeHeight=1.65', () => {
  const state = createMpCameraState(3, -4, 0);
  startMpCameraIntro(state, 0);
  const pose = createMpCameraPose();

  // First frame wakes up slightly tilted down
  updateMpCamera(state, { dt: 0.016, targetX: 3, targetZ: -4 }, pose);
  assert.equal(pose.mode, 'fp_intro');
  assert.ok(pose.pitch < -0.1);
  assert.ok(Math.abs(pose.posY - MP_CAMERA_CONSTANTS.FP_EYE_Y) < 0.08);

  // Advance through 1.2s
  for (let i = 0; i < 80; i++) {
    updateMpCamera(state, { dt: 0.02, targetX: 3, targetZ: -4, targetYaw: 0, targetPitch: 0 }, pose);
  }
  assert.equal(pose.mode, 'fp_active');
  assert.equal(pose.introProgress, 1);
  assert.ok(Math.abs(pose.pitch) < 1e-3);
  assert.ok(Math.abs(pose.fov - MP_CAMERA_CONSTANTS.FP_FOV) < 1e-3);
  assert.ok(pose.lookAtZ < pose.posZ);
});

test('mpCameraEngine clamps pitch to [-1.38, 1.38] and computes walking headBob', () => {
  assert.equal(clampFpPitch(-5), MP_CAMERA_CONSTANTS.MIN_PITCH_RAD);
  assert.equal(clampFpPitch(5), MP_CAMERA_CONSTANTS.MAX_PITCH_RAD);

  const state = createMpCameraState(0, 0, 0);
  const pose = createMpCameraPose();
  let minY = 999;
  let maxY = -999;
  for (let i = 0; i < 60; i++) {
    updateMpCamera(
      state,
      {
        dt: 0.025,
        targetX: 0,
        targetZ: 0,
        targetPitch: 3.0,
        moveSpeedRatio: 1.0,
        sprinting: true,
        skipIntro: true,
      },
      pose
    );
    minY = Math.min(minY, pose.posY);
    maxY = Math.max(maxY, pose.posY);
  }
  assert.equal(pose.pitch, MP_CAMERA_CONSTANTS.MAX_PITCH_RAD);
  assert.ok(maxY - minY > 0.04, 'expected noticeable head-bob while sprinting');
});

test('mpCameraEngine applies decaying camera shake and resets cleanly', () => {
  const state = createMpCameraState(0, 0, 0);
  const pose = createMpCameraPose();
  addMpCameraShake(state, 0.85);
  updateMpCamera(state, { dt: 0.016, targetX: 0, targetZ: 0, skipIntro: true }, pose);
  const peak = Math.hypot(pose.shakeOffsetX, pose.shakeOffsetY, pose.shakeOffsetZ);
  assert.ok(peak > 0.005);

  for (let i = 0; i < 80; i++) {
    updateMpCamera(state, { dt: 0.05, targetX: 0, targetZ: 0, skipIntro: true }, pose);
  }
  assert.equal(state.shakeIntensity, 0);

  resetMpCameraState(state, 5, -2, Math.PI / 4);
  assert.equal(state.mode, 'fp_intro');
  assert.equal(state.followX, 5);
  assert.equal(state.followZ, -2);
  assert.equal(state.yaw, Math.PI / 4);
});

test('localInputToWorldXZ rotates WASD relative to first-person yaw', () => {
  // yaw = 0 faces -Z (north), right is +X (east)
  const north = localInputToWorldXZ(1, 0, 0);
  assert.ok(Math.abs(north.moveX) < 1e-6);
  assert.ok(Math.abs(north.moveZ + 1) < 1e-6);

  const east = localInputToWorldXZ(0, 1, 0);
  assert.ok(Math.abs(east.moveX - 1) < 1e-6);
  assert.ok(Math.abs(east.moveZ) < 1e-6);

  // yaw = +PI/2 faces -X (west), right is -Z (north)
  const west = localInputToWorldXZ(1, 0, Math.PI / 2);
  assert.ok(Math.abs(west.moveX + 1) < 1e-6);
  assert.ok(Math.abs(west.moveZ) < 1e-6);

  const rightAtWest = localInputToWorldXZ(0, 1, Math.PI / 2);
  assert.ok(Math.abs(rightAtWest.moveX) < 1e-6);
  assert.ok(Math.abs(rightAtWest.moveZ + 1) < 1e-6);

  // Normalized diagonal
  const diag = localInputToWorldXZ(1, 1, 0.4);
  assert.ok(Math.abs(Math.hypot(diag.moveX, diag.moveZ) - 1) < 1e-6);
});

test('computeAimYawFromWorldPoint stays consistent with -Z forward convention', () => {
  assert.ok(Math.abs(computeAimYawFromWorldPoint(0, 0, 0, -5) - 0) < 1e-6);
  assert.ok(Math.abs(computeAimYawFromWorldPoint(0, 0, -5, 0) - Math.PI / 2) < 1e-6);
});
