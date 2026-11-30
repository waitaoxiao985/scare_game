import test from 'node:test';
import assert from 'node:assert/strict';
import {
  advanceTutorial,
  createInitialTutorialState,
  getTutorialHint,
  isTutorialComplete,
  loadTutorialCompleted,
  saveTutorialCompleted,
  TUTORIAL_TOTAL_STEPS,
  type TutorialContext,
} from './tutorialEngine';

const ctx: TutorialContext = { floorNumber: 1, checkedMeters: 0, totalMeters: 4 };

test('first-time players start at the move step, veterans skip the tutorial', () => {
  assert.equal(createInitialTutorialState(false).step, 'move');
  assert.equal(createInitialTutorialState(true).step, 'done');
  assert.equal(isTutorialComplete(createInitialTutorialState(true)), true);
});

test('advanceTutorial walks move -> inspect -> ascend -> done and is idempotent', () => {
  let state = createInitialTutorialState(false);
  assert.equal(getTutorialHint(state)?.step, 'move');

  // Still at step 1 with zero meters checked
  state = advanceTutorial(state, ctx);
  assert.equal(state.step, 'move');

  state = advanceTutorial(state, { ...ctx, checkedMeters: 1 });
  assert.equal(state.step, 'inspect');
  // Idempotent: same inputs don't regress or double-advance
  state = advanceTutorial(state, { ...ctx, checkedMeters: 1 });
  assert.equal(state.step, 'inspect');

  state = advanceTutorial(state, { ...ctx, checkedMeters: 4 });
  assert.equal(state.step, 'ascend');

  state = advanceTutorial(state, { ...ctx, checkedMeters: 4, floorNumber: 2 });
  assert.equal(state.step, 'done');
  assert.equal(getTutorialHint(state), null);
  // Done state is terminal
  state = advanceTutorial(state, { ...ctx, checkedMeters: 4, floorNumber: 3 });
  assert.equal(state.step, 'done');
});

test('inspect step requires ALL floor meters, guarding zero-meter floors', () => {
  const zeroFloor: TutorialContext = { floorNumber: 1, checkedMeters: 3, totalMeters: 0 };
  let state = createInitialTutorialState(false);
  state = advanceTutorial(state, { ...zeroFloor, checkedMeters: 1 });
  assert.equal(state.step, 'inspect');
  // totalMeters === 0 must never satisfy the >= comparison
  state = advanceTutorial(state, zeroFloor);
  assert.equal(state.step, 'inspect');
});

test('every non-terminal step exposes a hint with consistent ordinals', () => {
  let state = createInitialTutorialState(false);
  for (let i = 1; i <= TUTORIAL_TOTAL_STEPS; i++) {
    const hint = getTutorialHint(state);
    assert.ok(hint);
    assert.equal(hint!.stepIndex, i);
    assert.equal(hint!.totalSteps, TUTORIAL_TOTAL_STEPS);
    assert.ok(hint!.title.length > 0);
    assert.ok(hint!.body.length > 0);
    state = advanceTutorial(state, {
      floorNumber: i === TUTORIAL_TOTAL_STEPS ? 2 : 1,
      checkedMeters: i === 1 ? 1 : 4,
      totalMeters: 4,
    });
  }
  assert.equal(state.step, 'done');
});

test('loadTutorialCompleted / saveTutorialCompleted round-trips via injected storage', () => {
  const store = new Map<string, string>();
  const fakeStorage = {
    getItem: (k: string) => (store.has(k) ? (store.get(k) as string) : null),
    setItem: (k: string, v: string) => void store.set(k, v),
  } as unknown as Storage;
  assert.equal(loadTutorialCompleted(fakeStorage), false);
  saveTutorialCompleted(fakeStorage);
  assert.equal(loadTutorialCompleted(fakeStorage), true);
});
