import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyCameraLookStep,
  applyLookDynamics,
  CAMERA_LOOK_CONFIG,
  computeDragLookDelta,
  computePointerLookDelta,
  createLookDynamicsState,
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
  const step1 = applyCameraLookStep(0, 0.3, 0.15, 2.5);
  assert.ok(Math.abs(step1.targetYaw - 0.15) < 1e-9);
  assert.equal(step1.targetPitch, CAMERA_LOOK_CONFIG.maxPitch);

  const step2 = applyCameraLookStep(Number.NaN, Number.NaN, Number.POSITIVE_INFINITY, -10);
  assert.equal(step2.targetYaw, 0);
  assert.equal(step2.targetPitch, CAMERA_LOOK_CONFIG.minPitch);
});

test('pitch range allows full ±89° look (straight down at feet and straight up at ceiling)', () => {
  const eyeHeight = 1.56;
  const floorFootPitch = Math.atan2(0.02 - eyeHeight, 0.05); // ~ -88.1°
  const ceilingPitch = Math.atan2(3.0 - eyeHeight, 0.05); // ~ +88.0°

  assert.ok(floorFootPitch >= CAMERA_LOOK_CONFIG.minPitch);
  assert.ok(ceilingPitch <= CAMERA_LOOK_CONFIG.maxPitch);
  // Strictly inside ±90° so camera never flips upside down
  assert.ok(CAMERA_LOOK_CONFIG.minPitch > -Math.PI / 2);
  assert.ok(CAMERA_LOOK_CONFIG.maxPitch < Math.PI / 2);
});

test('applyLookDynamics enforces a radial dead zone and rescales residual movement', () => {
  const options = { deadzonePx: 2, smoothing: 0, acceleration: 0 };

  const inside = applyLookDynamics(1.2, 0.8, createLookDynamicsState(), options);
  assert.equal(inside.dx, 0);
  assert.equal(inside.dy, 0);

  const horizontal = applyLookDynamics(4, 0, createLookDynamicsState(), options);
  assert.ok(Math.abs(horizontal.dx - 2) < 1e-9);
  assert.equal(horizontal.dy, 0);

  const vertical = applyLookDynamics(0, 3, createLookDynamicsState(), options);
  assert.equal(vertical.dx, 0);
  assert.ok(Math.abs(vertical.dy - 1) < 1e-9);

  // Defaults are fully linear: raw pixels pass straight through.
  const passthrough = applyLookDynamics(7.5, -3, createLookDynamicsState());
  assert.equal(passthrough.dx, 7.5);
  assert.equal(passthrough.dy, -3);
});

test('applyLookDynamics smoothing damps toward raw movement and carries state across events', () => {
  const options = { deadzonePx: 0, smoothing: 0.5, acceleration: 0 };

  const first = applyLookDynamics(10, 0, createLookDynamicsState(), options);
  assert.ok(Math.abs(first.dx - 5) < 1e-9);

  const second = applyLookDynamics(10, 0, first.state, options);
  assert.ok(Math.abs(second.dx - 7.5) < 1e-9);

  const third = applyLookDynamics(0, 0, second.state, options);
  assert.ok(Math.abs(third.dx - 3.75) < 1e-9);
});

test('applyLookDynamics acceleration adds speed-dependent gain capped at 2x', () => {
  const options = { deadzonePx: 0, smoothing: 0, acceleration: 1 };

  // Slow precise movement is untouched (gain ~1 at very low speed)
  const slow = applyLookDynamics(1, 0, createLookDynamicsState(), options);
  assert.ok(Math.abs(slow.dx - (1 + 1 / 36)) < 1e-9);

  // Medium flick gets a partial boost
  const medium = applyLookDynamics(18, 0, createLookDynamicsState(), options);
  assert.ok(Math.abs(medium.dx - 27) < 1e-9);

  // Fast flick saturates at exactly 2x
  const fast = applyLookDynamics(72, 0, createLookDynamicsState(), options);
  assert.ok(Math.abs(fast.dx - 144) < 1e-9);
});

test('computePointerLookDelta / computeDragLookDelta match the sanitized rotation math', () => {
  const pointer = computePointerLookDelta(18, -6);
  assert.ok(
    Math.abs(pointer.deltaYaw - -18 * CAMERA_LOOK_CONFIG.pointerLockSensitivityYaw) < 1e-12
  );
  assert.ok(
    Math.abs(pointer.deltaPitch - 6 * CAMERA_LOOK_CONFIG.pointerLockSensitivityPitch) < 1e-12
  );

  const huge = computePointerLookDelta(10_000, 0);
  assert.equal(huge.deltaYaw, -CAMERA_LOOK_CONFIG.maxStepYawRad);

  const drag = computeDragLookDelta(30, 12);
  assert.ok(Math.abs(drag.deltaYaw - -30 * CAMERA_LOOK_CONFIG.dragSensitivityYaw) < 1e-12);
  assert.ok(Math.abs(drag.deltaPitch - -12 * CAMERA_LOOK_CONFIG.dragSensitivityPitch) < 1e-12);

  // With dynamics off the refactored sanitizer must return exactly the same delta.
  // (Skip Chromium's two settle-warp events so the packet is actually processed.)
  const filter = { ...createPointerLockFilterState(0), remainingIgnoredEvents: 0 };
  const sanitized = sanitizePointerLockMove(filter, 20, -8, 200);
  const direct = computePointerLookDelta(20, -8);
  assert.equal(sanitized.result.deltaYaw, direct.deltaYaw);
  assert.equal(sanitized.result.deltaPitch, direct.deltaPitch);
});

