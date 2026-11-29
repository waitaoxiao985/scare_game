import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyCameraLookStep,
  CAMERA_LOOK_CONFIG,
  createPointerLockFilterState,
  sanitizePointerDragMove,
  sanitizePointerLockMove,
} from './cameraLookEngine';

test('sanitizePointerLockMove ignores Chromium initial settle warp and large ~180deg cursor spikes', () => {
  let filter = createPointerLockFilterState(1000);

  // Immediately after acquiring pointer lock, Chromium emits a center-warp jump
  const settle1 = sanitizePointerLockMove(filter, 720, 0, 1016);
  filter = settle1.state;
  assert.equal(settle1.result.deltaYaw, 0);
  assert.equal(settle1.result.rejectedSpike, true);

  // Still inside settle window
  const settle2 = sanitizePointerLockMove(filter, -40, 10, 1050);
  filter = settle2.state;
  assert.equal(settle2.result.deltaYaw, 0);
  assert.equal(settle2.result.rejectedSpike, true);

  // After settle window, normal mouse movement rotates smoothly
  const normal1 = sanitizePointerLockMove(filter, 18, -6, 1120);
  filter = normal1.state;
  assert.equal(normal1.result.rejectedSpike, false);
  assert.ok(normal1.result.deltaYaw < 0 && Math.abs(normal1.result.deltaYaw) < 0.1);
  assert.ok(normal1.result.deltaPitch > 0);

  // Sudden Chromium ~180-degree OS cursor warp (+1200px) is completely rejected
  const warpSpike = sanitizePointerLockMove(filter, 1200, -15, 1136);
  filter = warpSpike.state;
  assert.equal(warpSpike.result.rejectedSpike, true);
  assert.equal(warpSpike.result.deltaYaw, 0);
  assert.equal(warpSpike.result.deltaPitch, 0);

  // Mid-size sudden opposite warp spike (+140px after slow 10px motion) is also rejected
  const midSpike = sanitizePointerLockMove(filter, -140, 0, 1152);
  filter = midSpike.state;
  assert.equal(midSpike.result.rejectedSpike, true);
  assert.equal(midSpike.result.deltaYaw, 0);

  // Normal movement immediately resumes cleanly without drifting
  const normal2 = sanitizePointerLockMove(filter, 14, 0, 1168);
  assert.equal(normal2.result.rejectedSpike, false);
  assert.ok(normal2.result.deltaYaw < 0);
});

test('sanitizePointerDragMove cancels stuck drag when primary button is released outside iframe', () => {
  // User released mouse outside iframe, then moved cursor 780px across screen with buttons === 0
  const stuckDrag = sanitizePointerDragMove(820, 420, 40, 400, 0, 1, 1);
  assert.equal(stuckDrag.shouldCancelDrag, true);
  assert.equal(stuckDrag.deltaYaw, 0);
  assert.equal(stuckDrag.deltaPitch, 0);
  assert.equal(stuckDrag.nextLastX, 820);
});

test('sanitizePointerDragMove rejects large coordinate teleports and ignores stray pointers', () => {
  // Stray second pointer ID ignored
  const stray = sanitizePointerDragMove(500, 300, 100, 300, 1, 2, 1);
  assert.equal(stray.ignorePointer, true);
  assert.equal(stray.deltaYaw, 0);
  assert.equal(stray.nextLastX, 100);

  // Huge single-event jump (700px -> would have been ~184deg!) rejected & anchor resynced
  const teleport = sanitizePointerDragMove(800, 300, 100, 300, 1, 1, 1);
  assert.equal(teleport.rejectedSpike, true);
  assert.equal(teleport.deltaYaw, 0);
  assert.equal(teleport.nextLastX, 800);

  // Normal drag rotates smoothly and respects hard per-step cap
  const normalDrag = sanitizePointerDragMove(130, 310, 100, 300, 1, 1, 1);
  assert.equal(normalDrag.rejectedSpike, false);
  assert.equal(normalDrag.shouldCancelDrag, false);
  assert.ok(Math.abs(normalDrag.deltaYaw) > 0.05);
  assert.ok(Math.abs(normalDrag.deltaYaw) <= CAMERA_LOOK_CONFIG.maxStepYawRad);
});

test('applyCameraLookStep clamps pitch and stays finite under invalid input', () => {
  const step1 = applyCameraLookStep(0, 0.3, 0.15, 0.25);
  assert.ok(Math.abs(step1.targetYaw - 0.15) < 1e-9);
  assert.equal(step1.targetPitch, CAMERA_LOOK_CONFIG.maxPitch);

  const step2 = applyCameraLookStep(Number.NaN, Number.NaN, Number.POSITIVE_INFINITY, -10);
  assert.equal(step2.targetYaw, 0);
  assert.equal(step2.targetPitch, CAMERA_LOOK_CONFIG.minPitch);
});
