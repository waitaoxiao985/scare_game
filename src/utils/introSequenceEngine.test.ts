import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CRT_BOOT_MIN_DURATION_MS,
  evaluateBootProgress,
  evaluateIntroTimeline,
  INTRO_STORY_ACTS,
  INTRO_TOTAL_DURATION_MS,
} from './introSequenceEngine';

test('evaluateBootProgress smoothly advances from 0% to 100% and waits for real asset readiness', () => {
  const start = evaluateBootProgress(0, 0);
  assert.equal(start.percent, 0);
  assert.equal(start.complete, false);

  // Even if time elapsed, incomplete assets never falsely report 100% complete
  const waitingAssets = evaluateBootProgress(0.5, CRT_BOOT_MIN_DURATION_MS + 500);
  assert.equal(waitingAssets.complete, false);
  assert.ok(waitingAssets.percent < 100);

  // Once assets are ready and minimum readable cadence completes, reaches 100% complete
  const done = evaluateBootProgress(1, CRT_BOOT_MIN_DURATION_MS);
  assert.equal(done.percent, 100);
  assert.equal(done.complete, true);
});

test('evaluateIntroTimeline spans >5s (10.5s) across all 4 story acts cleanly', () => {
  assert.ok(INTRO_TOTAL_DURATION_MS >= 10000, 'opening story animation must exceed 5 seconds');
  assert.equal(INTRO_STORY_ACTS.length, 4);

  const act1 = evaluateIntroTimeline(900);
  assert.equal(act1.actIndex, 0);
  assert.equal(act1.finished, false);
  assert.ok(act1.actOpacity > 0.9);

  const act2 = evaluateIntroTimeline(3800);
  assert.equal(act2.actIndex, 1);
  assert.ok(act2.act.lines.join('').includes('老周'));

  const act3 = evaluateIntroTimeline(6800);
  assert.equal(act3.actIndex, 2);
  assert.ok(act3.act.lines.join('').includes('销户单'), '第三幕交代何所长递来的销户单');

  const act4 = evaluateIntroTimeline(9300);
  assert.equal(act4.actIndex, 3);
  assert.equal(act4.finished, false);

  const end = evaluateIntroTimeline(INTRO_TOTAL_DURATION_MS + 50);
  assert.equal(end.finished, true);
  assert.equal(end.totalProgress, 1);
});
