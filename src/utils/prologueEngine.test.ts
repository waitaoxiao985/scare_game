import test from 'node:test';
import assert from 'node:assert/strict';
import {
  advancePrologueState,
  createInitialPrologueState,
  getPrologueGuidance,
  loadPrologueCompleted,
  PROLOGUE_GHOST_PURSUIT_SPAWN,
  PROLOGUE_INITIAL_OPEN_DOORS,
  PROLOGUE_LOCKED_DISTRACTION_DOORS,
  PROLOGUE_SPAWN,
  PROLOGUE_STORAGE_KEY,
  projectWorldTargetToViewport,
  savePrologueCompleted,
  shouldTriggerPrologueFakeDeath,
  shouldAutoStartPrologue,
  validatePrologueMeterDecision,
} from './prologueEngine';
import { buildActiveFloorColliders, compileFloorLayout, worldToCell } from './buildingLayouts';
import {
  createInitialGhostState,
  createWardrobeStalkGhostState,
  findGhostGridPath,
  stepGhostBehavior,
} from './ghostEngine';
import { resolveCircleWallCollision } from './floorLayout';

test('prologue persistence round-trips cleanly via injected storage', () => {
  assert.equal(PROLOGUE_STORAGE_KEY, 'xingfuli404.prologue.v2');
  const map = new Map<string, string>();
  const storage = {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
  } as unknown as Storage;

  assert.equal(loadPrologueCompleted(storage), false);
  savePrologueCompleted(storage);
  assert.equal(loadPrologueCompleted(storage), true);
});

test('shouldAutoStartPrologue routes new players, completed veterans, automation flags, and ?prologue=1 override', () => {
  assert.equal(shouldAutoStartPrologue('', false), true);
  assert.equal(shouldAutoStartPrologue('', true), false);

  // ?prologue=1 forces prologue even when completed or automation flags present
  assert.equal(shouldAutoStartPrologue('?prologue=1', true), true);
  assert.equal(shouldAutoStartPrologue('?prologue=1&autostart=1&floor=3', true), true);

  // Any automation flag suppresses auto-start for fresh runs
  for (const param of ['autostart=1', 'skipboot=1', 'notriggers=1', 'noghost=1', 'intro=1', 'floor=2']) {
    assert.equal(
      shouldAutoStartPrologue(`?${param}`, false),
      false,
      `Expected ?${param} to suppress auto prologue`
    );
  }
});

test('6F prologue constants align with compiled 6F floor topology and IDs', () => {
  const floor6 = compileFloorLayout(6);
  const spawnCell = worldToCell(PROLOGUE_SPAWN.x, PROLOGUE_SPAWN.z);
  assert.deepEqual(spawnCell, { col: 3, row: 6 });
  assert.equal(floor6.grid[spawnCell.row][spawnCell.col], 'A');
  assert.equal(PROLOGUE_SPAWN.yaw, Math.PI);

  const ghostCell = worldToCell(PROLOGUE_GHOST_PURSUIT_SPAWN.x, PROLOGUE_GHOST_PURSUIT_SPAWN.z);
  assert.deepEqual(ghostCell, { col: 3, row: 3 });
  assert.equal(floor6.grid[ghostCell.row][ghostCell.col], '.');

  for (const id of [...PROLOGUE_INITIAL_OPEN_DOORS, ...PROLOGUE_LOCKED_DISTRACTION_DOORS]) {
    assert.ok(
      floor6.doors.some((d) => d.id === id),
      `Expected 6F door ${id} to exist in compiled floor`
    );
  }
});

test('5-step prologue state machine advances sequentially with one-shot pursuit ghost trigger and wardrobe stalk survival', () => {
  const floor6 = compileFloorLayout(6);
  let state = createInitialPrologueState();
  assert.equal(state.step, 'wake_briefing');
  const g1 = getPrologueGuidance(state, floor6, PROLOGUE_INITIAL_OPEN_DOORS);
  assert.equal(g1.stepIndex, 1);
  assert.equal(g1.totalSteps, 8);
  assert.ok(g1.body.length > 0 && g1.body.length <= 36);
  assert.doesNotMatch(g1.body, /请玩家多注意UI提示/);

  // Step 1 -> 2: needs movedOrToggledFlashlight AND clipboardSeen
  state = advancePrologueState(state, { movedOrToggledFlashlight: true, clipboardSeen: false });
  assert.equal(state.step, 'wake_briefing');
  state = advancePrologueState(state, { clipboardSeen: true });
  assert.equal(state.step, 'water_normal');

  // Step 2 guidance: before opening door-6f-water points to door; after opening points to meter, then breaker
  const g2Door = getPrologueGuidance(state, floor6, ['door-6f-zhou']);
  assert.equal(g2Door.stepIndex, 2);
  assert.equal(g2Door.speaker, '老周 · 11月24日夜');
  assert.equal(g2Door.waypoint?.label, '水表控制室铁门');

  const g2Meter = getPrologueGuidance(state, floor6, ['door-6f-zhou', 'door-6f-water']);
  assert.equal(g2Meter.waypoint?.label, '水表控制室总分表');

  state = advancePrologueState(state, {
    openDoorIds: ['door-6f-zhou', 'door-6f-water'],
    checkedMeterIds: ['meter-6f-water'],
    powerRestored: false,
  });
  assert.equal(state.step, 'water_normal');
  const g2Breaker = getPrologueGuidance(state, floor6, ['door-6f-zhou', 'door-6f-water']);
  assert.equal(g2Breaker.waypoint?.label, '6F 水表控制室总闸');

  state = advancePrologueState(state, {
    openDoorIds: ['door-6f-zhou', 'door-6f-water'],
    checkedMeterIds: ['meter-6f-water'],
    powerRestored: true,
  });
  assert.equal(state.step, 'fire_anomaly_key');

  // Step 3 guidance & transition: door-6f-603 -> meter-6f-603 -> key-6f-404
  const g3Door = getPrologueGuidance(state, floor6, ['door-6f-zhou', 'door-6f-water']);
  assert.equal(g3Door.waypoint?.label, '603 焦黑厨房门');

  state = advancePrologueState(state, {
    openDoorIds: ['door-6f-zhou', 'door-6f-water', 'door-6f-603'],
    checkedMeterIds: ['meter-6f-water', 'meter-6f-603'],
    collectedKeyIds: [],
  });
  assert.equal(state.step, 'fire_anomaly_key');
  const g3Key = getPrologueGuidance(state, floor6, ['door-6f-zhou', 'door-6f-water', 'door-6f-603']);
  assert.equal(g3Key.waypoint?.label, '焦黑 404 铜钥匙');

  state = advancePrologueState(state, {
    openDoorIds: ['door-6f-zhou', 'door-6f-water', 'door-6f-603'],
    checkedMeterIds: ['meter-6f-water', 'meter-6f-603'],
    collectedKeyIds: ['key-6f-404'],
  });
  assert.equal(state.step, 'unlock_404_hide');

  // Step 4: opening door-6f-404 triggers one-shot shouldSpawnPursuitGhost and urgent wardrobe waypoint
  const openWith404 = ['door-6f-zhou', 'door-6f-water', 'door-6f-603', 'door-6f-404'];
  state = advancePrologueState(state, { openDoorIds: openWith404 });
  assert.equal(state.shouldSpawnPursuitGhost, true);
  assert.equal(state.pursuitGhostSpawned, true);
  const g4Urgent = getPrologueGuidance(state, floor6, openWith404);
  assert.equal(g4Urgent.waypoint?.urgent, true);
  assert.equal(g4Urgent.waypoint?.label, '6F 404 廊储物铁柜');

  // Subsequent tick must not re-fire shouldSpawnPursuitGhost
  state = advancePrologueState(state, {
    openDoorIds: openWith404,
    hidingWardrobeId: 'wardrobe-6f-corridor',
    ghostMode: 'pursuing',
  });
  assert.equal(state.shouldSpawnPursuitGhost, false);
  assert.equal(state.step, 'unlock_404_hide');

  // Ghost stalks wardrobe -> retreats -> player exits wardrobe -> Step 5
  state = advancePrologueState(state, {
    openDoorIds: openWith404,
    hidingWardrobeId: 'wardrobe-6f-corridor',
    ghostMode: 'wardrobe_stalk',
  });
  assert.equal(state.witnessedWardrobeStalk, true);
  state = advancePrologueState(state, {
    openDoorIds: openWith404,
    hidingWardrobeId: 'wardrobe-6f-corridor',
    ghostMode: 'retreating',
  });
  assert.equal(state.survivedWardrobeStalk, true);
  assert.equal(state.step, 'unlock_404_hide');

  state = advancePrologueState(state, {
    openDoorIds: openWith404,
    hidingWardrobeId: null,
    ghostMode: 'hidden',
  });
  assert.equal(state.step, 'inspect_404_climax');

  // Step 5 -> climax -> completed
  const g5 = getPrologueGuidance(state, floor6, openWith404);
  assert.equal(g5.stepIndex, 8);
  assert.equal(g5.totalSteps, 8);
  assert.equal(g5.waypoint?.label, '404 室内部总电表箱');

  state = advancePrologueState(state, { inspectingMeterId: 'meter-6f-404' });
  assert.equal(state.step, 'climax');
  assert.equal(getPrologueGuidance(state, floor6, openWith404).waypoint, null);

  state = advancePrologueState(state, { climaxFinished: true });
  assert.equal(state.step, 'completed');
});

test('validatePrologueMeterDecision blocks wrong decisions with Lao Zhou first-person guidance', () => {
  assert.equal(validatePrologueMeterDecision('water_normal', 'meter-6f-water', 'sign').allowed, true);
  const badWater = validatePrologueMeterDecision('water_normal', 'meter-6f-water', 'flag');
  assert.equal(badWater.allowed, false);
  assert.ok(badWater.blockReason && badWater.blockReason.includes('签字'));

  assert.equal(validatePrologueMeterDecision('fire_anomaly_key', 'meter-6f-603', 'flag').allowed, true);
  const badFire = validatePrologueMeterDecision('fire_anomaly_key', 'meter-6f-603', 'sign');
  assert.equal(badFire.allowed, false);
  assert.ok(badFire.blockReason && badFire.blockReason.includes('异常'));
});

test('prologue fake death triggers only on the first 603 sign decision', () => {
  const base = {
    step: 'fire_anomaly_key' as const,
    meterId: 'meter-6f-603',
    decision: 'sign' as const,
    alreadyPlayed: false,
  };
  assert.equal(shouldTriggerPrologueFakeDeath(base), true);
  assert.equal(shouldTriggerPrologueFakeDeath({ ...base, alreadyPlayed: true }), false);
  assert.equal(shouldTriggerPrologueFakeDeath({ ...base, decision: 'flag' }), false);
  assert.equal(shouldTriggerPrologueFakeDeath({ ...base, meterId: 'meter-6f-water' }), false);
  assert.equal(shouldTriggerPrologueFakeDeath({ ...base, step: 'water_normal' }), false);
  assert.equal(shouldTriggerPrologueFakeDeath({ ...base, meterId: null }), false);
});

test('projectWorldTargetToViewport respects camera yaw/pitch conventions and edge-clamps behind targets', () => {
  // yaw = 0 faces -Z: target dead ahead at eye height (1.56) projects to center (0.5, 0.5)
  const aheadNorth = projectWorldTargetToViewport(
    { x: 0, z: 0, yaw: 0, pitch: 0, fov: 68 },
    { x: 0, y: 1.56, z: -6 },
    16 / 9
  );
  assert.equal(aheadNorth.isBehind, false);
  assert.equal(aheadNorth.distanceM, 6);
  assert.ok(Math.abs(aheadNorth.normX - 0.5) < 1e-3);
  assert.ok(Math.abs(aheadNorth.normY - 0.5) < 1e-3);
  assert.equal(aheadNorth.clampedX, aheadNorth.normX);
  assert.equal(aheadNorth.clampedY, aheadNorth.normY);

  // yaw = -PI/2 faces +X: target at (+5, 1.56, 0) projects to center (0.5, 0.5)
  const aheadEast = projectWorldTargetToViewport(
    { x: 0, z: 0, yaw: -Math.PI / 2, pitch: 0, fov: 68 },
    { x: 5, y: 1.56, z: 0 },
    16 / 9
  );
  assert.equal(aheadEast.isBehind, false);
  assert.ok(Math.abs(aheadEast.normX - 0.5) < 1e-3);
  assert.ok(Math.abs(aheadEast.normY - 0.5) < 1e-3);

  // Target ahead-right & higher than eye: normX > 0.5, normY < 0.5
  const rightHigh = projectWorldTargetToViewport(
    { x: 0, z: 0, yaw: 0, pitch: 0, fov: 68 },
    { x: 2, y: 2.56, z: -6 },
    16 / 9
  );
  assert.equal(rightHigh.isBehind, false);
  assert.ok(rightHigh.normX > 0.5);
  assert.ok(rightHigh.normY < 0.5);

  // Target behind-right (+X, +Z when yaw = 0): isBehind === true, clamped to right border (0.94)
  const behindRight = projectWorldTargetToViewport(
    { x: 0, z: 0, yaw: 0, pitch: 0, fov: 68 },
    { x: 4, y: 1.56, z: 4 },
    16 / 9
  );
  assert.equal(behindRight.isBehind, true);
  assert.ok(behindRight.clampedX >= 0.93);
  assert.ok(Math.abs(behindRight.edgeAngleRad) < 0.3);

  // Target directly behind (0, 1.56, +5 when yaw = 0): clamps to bottom edge
  const deadBehind = projectWorldTargetToViewport(
    { x: 0, z: 0, yaw: 0, pitch: 0, fov: 68 },
    { x: 0, y: 1.56, z: 5 },
    16 / 9
  );
  assert.equal(deadBehind.isBehind, true);
  assert.equal(deadBehind.clampedX, 0.5);
  assert.equal(deadBehind.clampedY, 0.94);
});

test('regression: entering 404 without hiding and letting pursuit ghost vanish to hidden NEVER softlocks — hiding in any 6F wardrobe respawns wardrobe_stalk and completes unlock_404_hide', () => {
  const floor6 = compileFloorLayout(6);
  const openWith404 = ['door-6f-zhou', 'door-6f-water', 'door-6f-603', 'door-6f-404'];
  let state = createInitialPrologueState();

  // Reach unlock_404_hide
  state = advancePrologueState(state, { movedOrToggledFlashlight: true, clipboardSeen: true });
  state = advancePrologueState(state, {
    openDoorIds: ['door-6f-zhou', 'door-6f-water'],
    checkedMeterIds: ['meter-6f-water'],
    powerRestored: true,
  });
  state = advancePrologueState(state, {
    openDoorIds: ['door-6f-zhou', 'door-6f-water', 'door-6f-603'],
    checkedMeterIds: ['meter-6f-water', 'meter-6f-603'],
    collectedKeyIds: ['key-6f-404'],
  });
  assert.equal(state.step, 'unlock_404_hide');

  // 1. Player opens door-6f-404 -> initial pursuit ghost spawns
  state = advancePrologueState(state, { openDoorIds: openWith404, ghostMode: 'hidden' });
  assert.equal(state.shouldSpawnPursuitGhost, true);
  assert.equal(state.shouldRespawnWardrobeStalkGhost, false);
  assert.equal(state.pursuitGhostSpawned, true);

  // 2. Player walks directly into 404 (not hiding); ghost chases into 404 then disappears to hidden
  state = advancePrologueState(state, {
    openDoorIds: openWith404,
    hidingWardrobeId: null,
    ghostMode: 'pursuing',
  });
  assert.equal(state.pursuitGhostActiveOnce, true);
  assert.equal(state.shouldSpawnPursuitGhost, false);
  assert.equal(state.shouldRespawnWardrobeStalkGhost, false);

  state = advancePrologueState(state, {
    openDoorIds: openWith404,
    hidingWardrobeId: null,
    ghostMode: 'hidden',
  });
  assert.equal(state.step, 'unlock_404_hide');
  assert.equal(state.pursuitGhostMissed, true);
  const missedGuidance = getPrologueGuidance(state, floor6, openWith404);
  assert.match(missedGuidance.body, /女鬼暂时隐入暗处/);
  assert.equal(missedGuidance.waypoint?.urgent, true);

  // 3. Player walks back out of 404 and hides in corridor wardrobe (or any 6F wardrobe) while ghost is hidden
  state = advancePrologueState(state, {
    openDoorIds: openWith404,
    hidingWardrobeId: 'wardrobe-6f-corridor',
    ghostMode: 'hidden',
  });
  assert.equal(state.shouldRespawnWardrobeStalkGhost, true);
  assert.equal(state.shouldSpawnPursuitGhost, true);
  assert.equal(state.hidingInCorridorWardrobe, true);

  // One-shot debounce while scene processes respawn on next frame
  state = advancePrologueState(state, {
    openDoorIds: openWith404,
    hidingWardrobeId: 'wardrobe-6f-corridor',
    ghostMode: 'hidden',
  });
  assert.equal(state.shouldRespawnWardrobeStalkGhost, false);
  assert.equal(state.shouldSpawnPursuitGhost, false);

  // 4. Scene calls createWardrobeStalkGhostState for that wardrobe -> collision-free wardrobe_stalk!
  const corridorWardrobe = floor6.wardrobes.find((w) => w.id === 'wardrobe-6f-corridor')!;
  const colliders = buildActiveFloorColliders(floor6, new Set(openWith404), corridorWardrobe.id);
  let ghost = createWardrobeStalkGhostState(
    corridorWardrobe,
    createInitialGhostState(0),
    colliders
  );
  assert.equal(ghost.mode, 'wardrobe_stalk');
  assert.equal(ghost.stalkWardrobeId, corridorWardrobe.id);
  const ghostSpawnCheck = resolveCircleWallCollision(ghost.x, ghost.z, 0, 0, 0.34, colliders);
  assert.equal(ghostSpawnCheck.collided, false, 'Respawned wardrobe_stalk ghost must not clip walls');

  // Step ghost while player holds breath until sniff completes -> ghost retreats
  let sawWardrobeStalk = false;
  let ghostRetreated = false;
  for (let tick = 0; tick < 80; tick++) {
    const out = stepGhostBehavior(ghost, {
      playerX: corridorWardrobe.insideX,
      playerZ: corridorWardrobe.insideZ,
      playerYaw: 0,
      playerPitch: 0,
      flashlightOn: false,
      batteryPercent: 80,
      corridorElapsedSec: 30 + tick * 0.1,
      dt: 0.1,
      wallColliders: floor6.staticWallColliders,
      allColliders: colliders,
      cornerAnchors: floor6.ghostAnchors,
      isPlayerHidden: true,
      isHoldingBreath: true,
      floorNumber: 6,
      hidingWardrobeId: corridorWardrobe.id,
      targetWardrobe: corridorWardrobe,
      navFloor: floor6,
      openDoorIds: new Set(openWith404),
    });
    ghost = out.state;
    if (ghost.mode === 'wardrobe_stalk') sawWardrobeStalk = true;
    state = advancePrologueState(state, {
      openDoorIds: openWith404,
      hidingWardrobeId: corridorWardrobe.id,
      ghostMode: ghost.mode,
    });
    if (ghost.mode === 'retreating' || ghost.mode === 'hidden') {
      ghostRetreated = true;
      break;
    }
  }
  assert.equal(sawWardrobeStalk, true);
  assert.equal(ghostRetreated, true);
  assert.equal(state.witnessedWardrobeStalk, true);
  assert.equal(state.survivedWardrobeStalk, true);

  // 5. Player exits wardrobe -> cleanly advances to inspect_404_climax -> climax -> completed!
  state = advancePrologueState(state, {
    openDoorIds: openWith404,
    hidingWardrobeId: null,
    ghostMode: 'hidden',
  });
  assert.equal(state.step, 'inspect_404_climax');

  state = advancePrologueState(state, {
    openDoorIds: openWith404,
    inspectingMeterId: 'meter-6f-404',
  });
  assert.equal(state.step, 'climax');
  state = advancePrologueState(state, { climaxFinished: true });
  assert.equal(state.step, 'completed');
});

test('regression: open door-6f-404 stays BFS-traversable even when listed in blockedDoorIds, and inspecting meter-6f-404 after missed chase also advances cleanly', () => {
  const floor6 = compileFloorLayout(6);
  const meter404 = floor6.meters.find((m) => m.id === 'meter-6f-404')!;

  // Closed door-6f-404 in blockedDoorIds must still block ghost BFS
  const closedPath = findGhostGridPath(
    PROLOGUE_GHOST_PURSUIT_SPAWN.x,
    PROLOGUE_GHOST_PURSUIT_SPAWN.z,
    meter404.interactX,
    meter404.interactZ,
    floor6,
    new Set(['door-6f-zhou', 'door-6f-water', 'door-6f-603']),
    new Set(),
    undefined,
    new Set(['door-6f-404'])
  );
  assert.equal(closedPath.reachedTarget, false);

  // Once door-6f-404 is physically OPEN in openDoorIds, ghost BFS must path cleanly into 404
  const openPath = findGhostGridPath(
    PROLOGUE_GHOST_PURSUIT_SPAWN.x,
    PROLOGUE_GHOST_PURSUIT_SPAWN.z,
    meter404.interactX,
    meter404.interactZ,
    floor6,
    new Set(['door-6f-zhou', 'door-6f-water', 'door-6f-603', 'door-6f-404']),
    new Set(),
    undefined,
    new Set(['door-6f-404'])
  );
  assert.equal(openPath.reachedTarget, true, 'Ghost must pathfind through already-opened door-6f-404');

  // Anti-softlock fallback: if player insists on inspecting meter-6f-404 after missed chase, advance to climax
  const openWith404 = ['door-6f-zhou', 'door-6f-water', 'door-6f-603', 'door-6f-404'];
  let state = createInitialPrologueState();
  state = advancePrologueState(state, { movedOrToggledFlashlight: true, clipboardSeen: true });
  state = advancePrologueState(state, {
    openDoorIds: ['door-6f-zhou', 'door-6f-water'],
    checkedMeterIds: ['meter-6f-water'],
    powerRestored: true,
  });
  state = advancePrologueState(state, {
    openDoorIds: ['door-6f-zhou', 'door-6f-water', 'door-6f-603'],
    checkedMeterIds: ['meter-6f-water', 'meter-6f-603'],
    collectedKeyIds: ['key-6f-404'],
  });
  state = advancePrologueState(state, { openDoorIds: openWith404, ghostMode: 'hidden' });
  state = advancePrologueState(state, { openDoorIds: openWith404, ghostMode: 'pursuing' });
  state = advancePrologueState(state, { openDoorIds: openWith404, ghostMode: 'hidden' });
  assert.equal(state.pursuitGhostMissed, true);

  state = advancePrologueState(state, {
    openDoorIds: openWith404,
    inspectingMeterId: 'meter-6f-404',
    ghostMode: 'hidden',
  });
  assert.equal(state.step, 'climax');
});
