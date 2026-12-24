import assert from 'node:assert/strict';
import test from 'node:test';

import {
  FLOOR_LYING_EYE_Y,
  FLOOR_LYING_PITCH_OFFSET_RAD,
  FLOOR_LYING_ROLL_RAD,
  FLOOR_STANDING_EYE_Y,
  FLOOR_STAND_UP_DURATION_MS,
  TAPE_INTRO_FALL_MS,
  TAPE_INTRO_HANDOFF_MS,
  TAPE_INTRO_MIN_MOSAIC_HOLD_MS,
  advanceTapeCorruptIntro,
  computeFallingCameraSample,
  computeFloorStandUpPose,
  createTapeCorruptIntroState,
} from './tapeCorruptIntroEngine';

test('导出常量精确符合 Wave 3 契约', () => {
  assert.equal(TAPE_INTRO_FALL_MS, 2400);
  assert.equal(TAPE_INTRO_MIN_MOSAIC_HOLD_MS, 900);
  assert.equal(TAPE_INTRO_HANDOFF_MS, 220);
  assert.equal(FLOOR_STAND_UP_DURATION_MS, 1850);
});

test('状态机：falling(2400ms) -> frozen_mosaic(>=900ms 且无限等待 sceneReady) -> handoff_flash(220ms) -> done', () => {
  let state = createTapeCorruptIntroState(2);
  assert.equal(state.floor, 2);
  assert.equal(state.phase, 'falling');
  assert.equal(state.fallProgress, 0);
  assert.equal(state.mosaicActive, false);
  assert.equal(state.immobilizedOnFloor, false);

  // Mid-fall
  state = advanceTapeCorruptIntro(state, 1200, false);
  assert.equal(state.phase, 'falling');
  assert.equal(state.fallProgress, 0.5);
  assert.equal(state.mosaicActive, false);

  // Finish falling -> enters frozen_mosaic
  state = advanceTapeCorruptIntro(state, 1200, false);
  assert.equal(state.phase, 'frozen_mosaic');
  assert.equal(state.fallProgress, 1);
  assert.equal(state.immobilizedOnFloor, true);
  assert.equal(state.mosaicActive, true);
  assert.equal(state.waitingForScene, false);

  // Hold past minimum 900ms while sceneReady === false: must stay frozen_mosaic indefinitely!
  state = advanceTapeCorruptIntro(state, 900, false);
  assert.equal(state.phase, 'frozen_mosaic');
  assert.equal(state.waitingForScene, true);

  state = advanceTapeCorruptIntro(state, 15000, false);
  assert.equal(state.phase, 'frozen_mosaic');
  assert.equal(state.mosaicActive, true);
  assert.equal(state.immobilizedOnFloor, true);
  assert.equal(state.waitingForScene, true);

  // Once sceneReady flips true, enters handoff_flash for the full 220ms (not swallowed by prior wait!)
  state = advanceTapeCorruptIntro(state, 16, true);
  assert.equal(state.phase, 'handoff_flash');
  assert.equal(state.phaseElapsedMs, 0);
  assert.equal(state.handoffProgress, 0);

  state = advanceTapeCorruptIntro(state, 110, true);
  assert.equal(state.phase, 'handoff_flash');
  assert.ok(Math.abs(state.handoffProgress - 0.5) < 1e-6);

  state = advanceTapeCorruptIntro(state, 110, true);
  assert.equal(state.phase, 'done');
  assert.equal(state.handoffProgress, 1);
  assert.equal(state.mosaicActive, false);

  // Idempotent after done
  const afterDone = advanceTapeCorruptIntro(state, 500, true);
  assert.equal(afterDone, state);
});

test('即使 sceneReady 全程为 true，也必须完整播完 2400ms 倒地 + 至少 900ms 中央马赛克冻结', () => {
  let state = createTapeCorruptIntroState(1);

  state = advanceTapeCorruptIntro(state, 2399, true);
  assert.equal(state.phase, 'falling');

  state = advanceTapeCorruptIntro(state, 1, true);
  assert.equal(state.phase, 'frozen_mosaic');

  state = advanceTapeCorruptIntro(state, 899, true);
  assert.equal(state.phase, 'frozen_mosaic');
  assert.equal(state.mosaicActive, true);

  state = advanceTapeCorruptIntro(state, 1, true);
  assert.equal(state.phase, 'handoff_flash');

  state = advanceTapeCorruptIntro(state, 220, true);
  assert.equal(state.phase, 'done');
});

test('computeFloorStandUpPose：精确对齐倒地起止姿态与两拍连续撑地站起曲线', () => {
  const start = computeFloorStandUpPose(0);
  assert.equal(start.eyeY, 0.24);
  assert.equal(start.rollRad, 0.56);
  assert.equal(start.pitchOffsetRad, 0.08);
  assert.equal(start.swayX, 0);
  assert.equal(start.armLiftRatio, 0);

  const end = computeFloorStandUpPose(1);
  assert.equal(end.eyeY, 1.56);
  assert.equal(end.rollRad, 0);
  assert.equal(end.pitchOffsetRad, 0);
  assert.equal(end.swayX, 0);
  assert.equal(end.armLiftRatio, 1);

  // Beat 1 boundary (p = 0.38): head mostly leveled, body low bracing floor
  const beat1 = computeFloorStandUpPose(0.38);
  assert.ok(beat1.eyeY > 0.35 && beat1.eyeY < 0.65, `beat1 eyeY=${beat1.eyeY}`);
  assert.ok(beat1.rollRad >= 0 && beat1.rollRad < 0.15, `beat1 roll=${beat1.rollRad}`);
  assert.ok(beat1.armLiftRatio > 0 && beat1.armLiftRatio < 0.25);

  // Beat 1 -> Beat 2 C0 continuity check around 0.38
  const beforeBeat = computeFloorStandUpPose(0.379);
  const afterBeat = computeFloorStandUpPose(0.381);
  assert.ok(Math.abs(afterBeat.eyeY - beforeBeat.eyeY) < 0.02);
  assert.ok(Math.abs(afterBeat.rollRad - beforeBeat.rollRad) < 0.02);
  assert.ok(Math.abs(afterBeat.pitchOffsetRad - beforeBeat.pitchOffsetRad) < 0.02);

  // Mid Beat 2 (p = 0.7): well on the way to standing
  const mid2 = computeFloorStandUpPose(0.7);
  assert.ok(mid2.eyeY > 0.9 && mid2.eyeY < 1.45);
  assert.ok(mid2.armLiftRatio > 0.45 && mid2.armLiftRatio < 0.95);

  // Out-of-bounds clamping
  assert.deepEqual(computeFloorStandUpPose(-0.5), start);
  assert.deepEqual(computeFloorStandUpPose(1.5), end);
  assert.deepEqual(computeFloorStandUpPose(Number.NaN), start);
});

test('Stage A 倒地终点姿态与 Stage B 3D 站起起点姿态无缝对齐', () => {
  const fallEnd = computeFallingCameraSample(1);
  const standStart = computeFloorStandUpPose(0);
  assert.ok(Math.abs(fallEnd.eyeY - FLOOR_LYING_EYE_Y) < 0.01);
  assert.ok(Math.abs(fallEnd.rollRad - FLOOR_LYING_ROLL_RAD) < 0.01);
  assert.ok(Math.abs(fallEnd.pitchOffsetRad - FLOOR_LYING_PITCH_OFFSET_RAD) < 0.01);
  assert.ok(Math.abs(fallEnd.eyeY - standStart.eyeY) < 0.01);
  assert.ok(Math.abs(fallEnd.rollRad - standStart.rollRad) < 0.01);

  const fallStart = computeFallingCameraSample(0);
  assert.equal(fallStart.eyeY, FLOOR_STANDING_EYE_Y);
});
