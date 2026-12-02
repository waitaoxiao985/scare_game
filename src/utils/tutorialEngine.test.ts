import test from 'node:test';
import assert from 'node:assert/strict';
import {
  advanceTutorial,
  createInitialTutorialState,
  getFirstFloorWaypoint,
  getTutorialHint,
  isTutorialComplete,
  loadTutorialCompleted,
  saveTutorialCompleted,
  TUTORIAL_TOTAL_STEPS,
  type TutorialContext,
} from './tutorialEngine';
import { compileFloorLayout } from './buildingLayouts';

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

test('getFirstFloorWaypoint points to meter-1f-foyer on move, breaker/stairExit on ascend, and null otherwise', () => {
  const floor1 = compileFloorLayout(1);
  const foyer = floor1.meters.find((m) => m.id === 'meter-1f-foyer')!;

  const moveWp = getFirstFloorWaypoint('move', floor1, [], false);
  assert.ok(moveWp);
  assert.equal(moveWp!.x, foyer.interactX);
  assert.equal(moveWp!.z, foyer.interactZ);

  assert.equal(getFirstFloorWaypoint('move', floor1, ['meter-1f-foyer'], false), null);
  assert.equal(getFirstFloorWaypoint('inspect', floor1, ['meter-1f-foyer'], false), null);
  assert.equal(getFirstFloorWaypoint('done', floor1, [], true), null);

  // 1F has no breaker -> ascend points directly to stairExit
  const ascendWp = getFirstFloorWaypoint('ascend', floor1, ['meter-1f-foyer'], false);
  assert.ok(ascendWp);
  assert.equal(ascendWp!.x, floor1.stairExit.x);
  assert.equal(ascendWp!.z, floor1.stairExit.z);

  // Floor with breaker unpulled -> ascend points to breaker until powerRestored
  const floor2 = compileFloorLayout(2);
  const breakerWp = getFirstFloorWaypoint('ascend', floor2, [], false);
  assert.ok(breakerWp);
  assert.equal(breakerWp!.x, floor2.breaker!.interactX);
  assert.equal(breakerWp!.z, floor2.breaker!.interactZ);

  const restoredWp = getFirstFloorWaypoint('ascend', floor2, [], true);
  assert.ok(restoredWp);
  assert.equal(restoredWp!.x, floor2.stairExit.x);
  assert.equal(restoredWp!.z, floor2.stairExit.z);
});
