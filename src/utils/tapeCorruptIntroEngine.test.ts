import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import {
  FLOOR_EXIT_COLLAPSE_DURATION_MS,
  FLOOR_LYING_EYE_Y,
  FLOOR_LYING_PITCH_OFFSET_RAD,
  FLOOR_LYING_ROLL_RAD,
  FLOOR_STANDING_EYE_Y,
  FLOOR_STAND_UP_DURATION_MS,
  TAPE_INTRO_FALL_MS,
  TAPE_INTRO_HANDOFF_MS,
  TAPE_INTRO_MIN_MOSAIC_HOLD_MS,
  TAPE_INTRO_STORY_CUES,
  advanceTapeCorruptIntro,
  computeFallingCameraSample,
  computeFloorExitCollapsePose,
  computeFloorStandUpPose,
  createTapeCorruptIntroState,
  getActiveTapeIntroCue,
} from './tapeCorruptIntroEngine';

test('导出常量与第一人称受损磁带过场契约对齐', () => {
  assert.equal(TAPE_INTRO_FALL_MS, 10000);
  assert.equal(TAPE_INTRO_MIN_MOSAIC_HOLD_MS, 1100);
  assert.equal(TAPE_INTRO_HANDOFF_MS, 260);
  assert.equal(FLOOR_STAND_UP_DURATION_MS, 2600);
  assert.equal(FLOOR_EXIT_COLLAPSE_DURATION_MS, 2300);
  assert.equal(TAPE_INTRO_STORY_CUES.length, 7);
  assert.equal(getActiveTapeIntroCue(2200)?.speaker, '何所长');
  assert.equal(getActiveTapeIntroCue(5000)?.speaker, '？？？');
  assert.equal(getActiveTapeIntroCue(9500)?.shotLabel, 'POV 07 · IMMOBILIZED');
});

test('预渲染电影级过场视频 public/video/tape_corrupt_intro.webm 存在且体积合理', () => {
  const videoPath = path.resolve(process.cwd(), 'public', 'video', 'tape_corrupt_intro.webm');
  assert.equal(fs.existsSync(videoPath), true, `Missing pre-rendered cutscene video: ${videoPath}`);
  const stat = fs.statSync(videoPath);
  assert.ok(stat.size > 120 * 1024, `Cutscene video suspiciously small (${stat.size} B)`);
  assert.ok(stat.size < 4.5 * 1024 * 1024, `Cutscene video exceeds 4.5 MB budget (${(stat.size / 1024 / 1024).toFixed(2)} MB)`);
});

test('状态机：falling(10000ms) -> frozen_mosaic(>=1100ms 且无限等待 sceneReady) -> handoff_flash(260ms) -> done', () => {
  let state = createTapeCorruptIntroState(2);
  assert.equal(state.floor, 2);
  assert.equal(state.phase, 'falling');
  assert.equal(state.fallProgress, 0);
  assert.equal(state.mosaicActive, false);
  assert.equal(state.immobilizedOnFloor, false);

  // Mid-cutscene
  state = advanceTapeCorruptIntro(state, 5000, false);
  assert.equal(state.phase, 'falling');
  assert.equal(state.fallProgress, 0.5);
  assert.equal(state.mosaicActive, false);

  // Finish 7-shot cutscene -> enters frozen_mosaic
  state = advanceTapeCorruptIntro(state, 5000, false);
  assert.equal(state.phase, 'frozen_mosaic');
  assert.equal(state.fallProgress, 1);
  assert.equal(state.immobilizedOnFloor, true);
  assert.equal(state.mosaicActive, true);
  assert.equal(state.waitingForScene, false);

  // Hold past minimum 1100ms while sceneReady === false: must stay frozen_mosaic indefinitely!
  state = advanceTapeCorruptIntro(state, 1100, false);
  assert.equal(state.phase, 'frozen_mosaic');
  assert.equal(state.waitingForScene, true);

  state = advanceTapeCorruptIntro(state, 15000, false);
  assert.equal(state.phase, 'frozen_mosaic');
  assert.equal(state.mosaicActive, true);
  assert.equal(state.immobilizedOnFloor, true);
  assert.equal(state.waitingForScene, true);

  // Once sceneReady flips true, enters handoff_flash for the full 260ms
  state = advanceTapeCorruptIntro(state, 16, true);
  assert.equal(state.phase, 'handoff_flash');
  assert.equal(state.phaseElapsedMs, 0);
  assert.equal(state.handoffProgress, 0);

  state = advanceTapeCorruptIntro(state, 130, true);
  assert.equal(state.phase, 'handoff_flash');
  assert.ok(Math.abs(state.handoffProgress - 0.5) < 1e-6);

  state = advanceTapeCorruptIntro(state, 130, true);
  assert.equal(state.phase, 'done');
  assert.equal(state.handoffProgress, 1);
  assert.equal(state.mosaicActive, false);

  const afterDone = advanceTapeCorruptIntro(state, 500, true);
  assert.equal(afterDone, state);
});

test('即使 sceneReady 全程为 true，也必须完整播完 10000ms 电影过场 + 至少 1100ms 中央马赛克冻结', () => {
  let state = createTapeCorruptIntroState(1);

  state = advanceTapeCorruptIntro(state, 9999, true);
  assert.equal(state.phase, 'falling');

  state = advanceTapeCorruptIntro(state, 1, true);
  assert.equal(state.phase, 'frozen_mosaic');

  state = advanceTapeCorruptIntro(state, 1099, true);
  assert.equal(state.phase, 'frozen_mosaic');
  assert.equal(state.mosaicActive, true);

  state = advanceTapeCorruptIntro(state, 1, true);
  assert.equal(state.phase, 'handoff_flash');

  state = advanceTapeCorruptIntro(state, 260, true);
  assert.equal(state.phase, 'done');
});

test('computeFloorStandUpPose：精确对齐倒地起止姿态与三拍惊魂环顾站起曲线', () => {
  const start = computeFloorStandUpPose(0);
  assert.equal(start.eyeY, 0.24);
  assert.equal(start.rollRad, 0.56);
  assert.equal(start.pitchOffsetRad, 0.08);
  assert.equal(start.yawOffsetRad, 0);
  assert.equal(start.swayX, 0);
  assert.equal(start.armLiftRatio, 0);
  assert.equal(start.fovOffsetDeg, -4.0);

  const end = computeFloorStandUpPose(1);
  assert.equal(end.eyeY, 1.56);
  assert.equal(end.rollRad, 0);
  assert.equal(end.pitchOffsetRad, 0);
  assert.equal(end.yawOffsetRad, 0);
  assert.equal(end.swayX, 0);
  assert.equal(end.armLiftRatio, 1);
  assert.equal(end.fovOffsetDeg, 0);

  // Beat 1 -> Beat 2 -> Beat 3 C0 continuity checks
  for (const edge of [0.34, 0.72]) {
    const a = computeFloorStandUpPose(edge - 0.001);
    const b = computeFloorStandUpPose(edge + 0.001);
    assert.ok(Math.abs(b.eyeY - a.eyeY) < 0.03, `eyeY jump at ${edge}`);
    assert.ok(Math.abs(b.rollRad - a.rollRad) < 0.03, `roll jump at ${edge}`);
    assert.ok(Math.abs(b.yawOffsetRad - a.yawOffsetRad) < 0.03, `yaw jump at ${edge}`);
  }

  // Beat 2 mid-rise includes genuine stunned right->left head glance!
  const glanceRight = computeFloorStandUpPose(0.45);
  const glanceLeft = computeFloorStandUpPose(0.64);
  assert.ok(glanceRight.yawOffsetRad > 0.12, `expected right glance, got ${glanceRight.yawOffsetRad}`);
  assert.ok(glanceLeft.yawOffsetRad < -0.12, `expected left glance, got ${glanceLeft.yawOffsetRad}`);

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

test('computeFloorExitCollapsePose：通关后连贯平滑晕倒摔地并黑屏过渡', () => {
  const start = computeFloorExitCollapsePose(0);
  assert.equal(start.eyeY, FLOOR_STANDING_EYE_Y);
  assert.equal(start.rollRad, 0);
  assert.equal(start.armLiftRatio, 1);
  assert.equal(start.blackoutAlpha, 0);
  assert.equal(start.impactPhase, false);

  const mid = computeFloorExitCollapsePose(0.5);
  assert.ok(mid.eyeY < FLOOR_STANDING_EYE_Y && mid.eyeY > FLOOR_LYING_EYE_Y);
  assert.ok(mid.rollRad > 0.15);
  assert.ok(mid.armLiftRatio < 0.7);
  assert.ok(mid.blackoutAlpha > 0.2 && mid.blackoutAlpha < 0.7);

  const end = computeFloorExitCollapsePose(1);
  assert.equal(end.eyeY, FLOOR_LYING_EYE_Y);
  assert.equal(end.armLiftRatio, 0);
  assert.equal(end.blackoutAlpha, 1);
  assert.equal(end.impactPhase, true);

  // Check smooth C0 continuity at beat edges
  for (const edge of [0.3, 0.72]) {
    const a = computeFloorExitCollapsePose(edge - 0.001);
    const b = computeFloorExitCollapsePose(edge + 0.001);
    assert.ok(Math.abs(b.eyeY - a.eyeY) < 0.04, `eyeY jump at ${edge}`);
    assert.ok(Math.abs(b.rollRad - a.rollRad) < 0.04, `rollRad jump at ${edge}`);
    assert.ok(Math.abs(b.blackoutAlpha - a.blackoutAlpha) < 0.04, `alpha jump at ${edge}`);
  }
});
