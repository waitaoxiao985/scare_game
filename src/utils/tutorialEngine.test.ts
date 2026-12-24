import test from 'node:test';
import assert from 'node:assert/strict';
import {
  advanceTutorial,
  clearTutorialState,
  createInitialTutorialState,
  evaluateTutorialZone,
  getFirstFloorWaypoint,
  getTutorialHint,
  getTutorialWaypoint,
  isTutorialComplete,
  loadTutorialCompleted,
  loadTutorialState,
  saveTutorialState,
  saveTutorialCompleted,
  TUTORIAL_TOTAL_STEPS,
  type TutorialContext,
  type TutorialState,
} from './tutorialEngine';
import { compileFloorLayout } from './buildingLayouts';

const ctx: TutorialContext = { floorNumber: 1, checkedMeters: 0, totalMeters: 4 };

test('first-time players start at the basics step, veterans skip the tutorial', () => {
  assert.equal(createInitialTutorialState(false).step, 'basics');
  assert.equal(createInitialTutorialState(true).step, 'done');
  assert.equal(isTutorialComplete(createInitialTutorialState(true)), true);
});

test('advanceTutorial walks the five stair-free steps and completes cleanly without stairwell dependency', () => {
  let state = createInitialTutorialState(false);
  assert.equal(TUTORIAL_TOTAL_STEPS, 5);
  assert.equal(getTutorialHint(state)?.step, 'basics');

  state = advanceTutorial(state, ctx);
  assert.equal(state.step, 'basics');

  state = advanceTutorial(state, { ...ctx, openedMeterId: 'meter-1f-foyer' });
  assert.equal(state.step, 'inspect_meter');
  state = advanceTutorial(state, { ...ctx, openedMeterId: 'meter-1f-foyer' });
  assert.equal(state.step, 'inspect_meter');

  state = advanceTutorial(state, { ...ctx, checkedMeters: 1, checkedMeterIds: ['meter-1f-foyer'] });
  assert.equal(state.step, 'judge_meter');

  state = advanceTutorial(state, { ...ctx, checkedMeters: 1, checkedMeterIds: ['meter-1f-foyer'] });
  assert.equal(state.step, 'breaker');

  state = advanceTutorial(state, { ...ctx, checkedMeters: 4, powerRestored: true });
  assert.equal(state.step, 'ghost_rules');

  state = advanceTutorial(state, { ...ctx, checkedMeters: 4, ghostEncountered: true });
  assert.equal(state.step, 'done');
  assert.equal(getTutorialHint(state), null);
  // Done state is terminal
  state = advanceTutorial(state, { ...ctx, checkedMeters: 4, floorNumber: 3 });
  assert.equal(state.step, 'done');

  // Entering 2F tape also marks tutorial complete immediately
  const swappedEarly = advanceTutorial(createInitialTutorialState(false), {
    ...ctx,
    floorNumber: 2,
  });
  assert.equal(swappedEarly.step, 'done');
});

test('breaker step still guards zero-meter floors via explicit power state', () => {
  const zeroFloor: TutorialContext = { floorNumber: 1, checkedMeters: 0, totalMeters: 0 };
  let state = createInitialTutorialState(false);
  state = advanceTutorial(state, { ...zeroFloor, openedMeterId: 'meter-1f-foyer' });
  assert.equal(state.step, 'inspect_meter');
  state = advanceTutorial(state, { ...zeroFloor, checkedMeterIds: ['meter-1f-foyer'] });
  assert.equal(state.step, 'judge_meter');
  state = advanceTutorial(state, { ...zeroFloor, checkedMeterIds: ['meter-1f-foyer'] });
  assert.equal(state.step, 'breaker');
  state = advanceTutorial(state, { ...zeroFloor, powerRestored: false });
  assert.equal(state.step, 'ghost_rules');
  state = advanceTutorial(state, { ...zeroFloor, powerRestored: true });
  assert.equal(state.step, 'ghost_rules');
});

test('judge_meter requires a real sign/flag decision, not just a practiced action', () => {
  let state: TutorialState = { ...createInitialTutorialState(false), step: 'judge_meter' };
  state = advanceTutorial(state, { ...ctx, usedFlashlight: true, usedSprint: true });
  assert.equal(state.step, 'judge_meter');
  assert.deepEqual(state.practicedActions.sort(), ['flashlight', 'sprint']);

  state = advanceTutorial(state, { ...ctx, flaggedMeterIds: ['meter-1f-foyer'] });
  assert.equal(state.step, 'breaker');
  assert.deepEqual(state.flaggedMeterIds, ['meter-1f-foyer']);
});

test('breaker step skips immediately on floors without a breaker', () => {
  let state: TutorialState = { ...createInitialTutorialState(false), step: 'breaker' };
  state = advanceTutorial(state, { ...ctx, hasBreaker: false });
  assert.equal(state.step, 'ghost_rules');
});

test('every non-terminal step exposes a stair-free hint with consistent ordinals', () => {
  const stepIds = [
    'basics',
    'inspect_meter',
    'judge_meter',
    'breaker',
    'ghost_rules',
  ] as const;
  for (let i = 0; i < stepIds.length; i++) {
    const hint = getTutorialHint({ ...createInitialTutorialState(false), step: stepIds[i] });
    assert.ok(hint);
    assert.equal(hint!.stepIndex, i + 1);
    assert.equal(hint!.totalSteps, TUTORIAL_TOTAL_STEPS);
    assert.ok(hint!.title.length > 0);
    assert.ok(hint!.body.length > 0);
    assert.doesNotMatch(`${hint!.title} ${hint!.body} ${hint!.waypointLabel}`, /楼梯|防火门/);
  }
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

test('expanded tutorial state persists steps and replay clears all progress', () => {
  const store = new Map<string, string>();
  const fakeStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  } as unknown as Storage;
  let state = createInitialTutorialState(false);
  state = advanceTutorial(state, { ...ctx, openedMeterId: 'meter-1f-foyer' });
  saveTutorialState(state, fakeStorage);
  assert.equal(loadTutorialState(fakeStorage).step, 'inspect_meter');
  clearTutorialState(fakeStorage);
  assert.equal(loadTutorialState(fakeStorage).step, 'basics');
});

test('legacy v1 completion does not suppress the expanded v2 tutorial', () => {
  const store = new Map<string, string>([['xingfuli404.tutorial.v1', 'done']]);
  const fakeStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  } as unknown as Storage;
  assert.equal(loadTutorialState(fakeStorage).step, 'basics');
});

test('legacy persisted stairwell steps (fire_door / ascend) migrate cleanly to done', () => {
  const store = new Map<string, string>([
    [
      'xingfuli404.tutorial.state.v2',
      JSON.stringify({ version: 2, step: 'fire_door', checkedMeterIds: ['meter-1f-foyer'] }),
    ],
  ]);
  const fakeStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  } as unknown as Storage;
  assert.equal(loadTutorialState(fakeStorage).step, 'done');
});

test('every expanded step exposes a trigger zone, hint and 3D waypoint', () => {
  const floor1 = compileFloorLayout(1);
  const stepIds = [
    'basics',
    'inspect_meter',
    'judge_meter',
    'breaker',
    'ghost_rules',
  ] as const;
  for (const step of stepIds) {
    const state = { ...createInitialTutorialState(false), step };
    const hint = getTutorialHint(state);
    assert.ok(hint, `missing hint for ${step}`);
    assert.ok(hint!.zoneId.startsWith('zone-'));
    const zone = evaluateTutorialZone(state, floor1, { ...ctx, x: floor1.spawn.x, z: floor1.spawn.z });
    assert.ok(zone, `missing zone for ${step}`);
    const waypoint = getTutorialWaypoint(state, floor1, false);
    assert.ok(waypoint, `missing waypoint for ${step}`);
    assert.equal(waypoint!.label, hint!.waypointLabel);
  }
});

test('getFirstFloorWaypoint points to meter-1f-foyer on basics, breaker or remaining meter on breaker, and null when done', () => {
  const floor1 = compileFloorLayout(1);
  const foyer = floor1.meters.find((m) => m.id === 'meter-1f-foyer')!;

  const moveWp = getFirstFloorWaypoint('basics', floor1, [], false);
  assert.ok(moveWp);
  assert.equal(moveWp!.x, foyer.interactX);
  assert.equal(moveWp!.z, foyer.interactZ);

  assert.equal(getFirstFloorWaypoint('basics', floor1, ['meter-1f-foyer'], false), null);
  assert.equal(getFirstFloorWaypoint('inspect_meter', floor1, ['meter-1f-foyer'], false), null);
  assert.equal(getFirstFloorWaypoint('ghost_rules', floor1, [], false), null);
  assert.equal(getFirstFloorWaypoint('done', floor1, [], true), null);

  // 1F has no breaker -> breaker step points to next unchecked meter, or null once all checked
  const nextMeterWp = getFirstFloorWaypoint('breaker', floor1, ['meter-1f-foyer'], false);
  assert.ok(nextMeterWp);
  assert.notEqual(nextMeterWp!.label, foyer.label);
  assert.equal(
    getFirstFloorWaypoint(
      'breaker',
      floor1,
      floor1.meters.map((m) => m.id),
      false
    ),
    null
  );

  // Floor with breaker unpulled -> breaker step points to breaker until powerRestored
  const floor2 = compileFloorLayout(2);
  const breakerWp = getFirstFloorWaypoint('breaker', floor2, [], false);
  assert.ok(breakerWp);
  assert.equal(breakerWp!.x, floor2.breaker!.interactX);
  assert.equal(breakerWp!.z, floor2.breaker!.interactZ);
});
