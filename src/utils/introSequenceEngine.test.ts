import assert from 'node:assert/strict';
import test from 'node:test';
import {
  advanceIntroStep,
  advancePrologueIntroStep,
  createIntroStep,
  createPrologueIntroStep,
  CRT_BOOT_MIN_DURATION_MS,
  evaluateBootProgress,
  evaluateIntroTimeline,
  INTRO_STORY_ACTS,
  INTRO_TOTAL_DURATION_MS,
  PROLOGUE_INTRO_ACTS,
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

test('createIntroStep exposes one reader-paced page per act and never auto-advances', () => {
  const first = createIntroStep(0);
  assert.equal(first.total, INTRO_STORY_ACTS.length);
  assert.equal(first.index, 0);
  assert.equal(first.isLast, false);
  assert.equal(first.progress, 0);
  assert.equal(first.act.id, INTRO_STORY_ACTS[0].id);

  const middle = createIntroStep(2);
  assert.equal(middle.index, 2);
  assert.equal(middle.isLast, false);
  assert.ok(middle.progress > 0 && middle.progress < 1);
  assert.ok(middle.act.lines.join('').includes('销户单'));

  const last = createIntroStep(INTRO_STORY_ACTS.length - 1);
  assert.equal(last.isLast, true);
  assert.equal(last.progress, 1);
  assert.equal(last.act.id, INTRO_STORY_ACTS[INTRO_STORY_ACTS.length - 1].id);
});

test('advanceIntroStep walks forward one page at a time and clamps on the final page', () => {
  let index = 0;
  const visited = [index];
  while (index < INTRO_STORY_ACTS.length - 1) {
    const next = advanceIntroStep(index);
    assert.equal(next, index + 1, 'must advance exactly one page');
    index = next;
    visited.push(index);
  }
  assert.equal(visited.length, INTRO_STORY_ACTS.length);
  // Repeated presses on the last page stay there (the caller finishes instead).
  assert.equal(advanceIntroStep(index), INTRO_STORY_ACTS.length - 1);
  // Out-of-range / garbage input is clamped, never negative or past the end.
  assert.equal(advanceIntroStep(-5), 0);
  assert.equal(advanceIntroStep(Number.NaN), 0);
  assert.equal(advanceIntroStep(999), INTRO_STORY_ACTS.length - 1);
});

test('PROLOGUE_INTRO_ACTS provides exactly 2 concise bold-typography acts', () => {
  assert.equal(PROLOGUE_INTRO_ACTS.length, 2);

  PROLOGUE_INTRO_ACTS.forEach((act, idx) => {
    assert.equal(act.index, idx);
    assert.ok(act.stamp.trim().length > 0, `act ${idx} stamp must be non-empty`);
    assert.ok(act.detail.trim().length > 0, `act ${idx} detail must be non-empty`);
    assert.ok(
      act.headline.length > 0 && act.headline.length <= 20,
      `act ${idx} headline length (${act.headline.length}) must be <= 20`
    );
    assert.ok(
      act.subline.length > 0 && act.subline.length <= 24,
      `act ${idx} subline length (${act.subline.length}) must be <= 24`
    );
  });

  assert.ok(PROLOGUE_INTRO_ACTS[0].subline.includes('老周'));
  assert.ok(PROLOGUE_INTRO_ACTS[1].headline.includes('404'));
});

test('createPrologueIntroStep and advancePrologueIntroStep step 0 -> 1 cleanly and clamp bounds', () => {
  const first = createPrologueIntroStep(0);
  assert.equal(first.total, 2);
  assert.equal(first.index, 0);
  assert.equal(first.isLast, false);
  assert.equal(first.progress, 0);
  assert.equal(first.act.id, PROLOGUE_INTRO_ACTS[0].id);

  const nextIndex = advancePrologueIntroStep(first.index);
  assert.equal(nextIndex, 1);

  const second = createPrologueIntroStep(nextIndex);
  assert.equal(second.total, 2);
  assert.equal(second.index, 1);
  assert.equal(second.isLast, true);
  assert.equal(second.progress, 1);
  assert.equal(second.act.id, PROLOGUE_INTRO_ACTS[1].id);

  // Clamping on both helpers for out-of-range / non-finite input
  assert.equal(createPrologueIntroStep(-3).index, 0);
  assert.equal(createPrologueIntroStep(Number.NaN).index, 0);
  assert.equal(createPrologueIntroStep(99).index, 1);

  assert.equal(advancePrologueIntroStep(1), 1);
  assert.equal(advancePrologueIntroStep(-5), 0);
  assert.equal(advancePrologueIntroStep(Number.NaN), 0);
  assert.equal(advancePrologueIntroStep(999), 1);
});
