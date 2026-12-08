import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeFlashlightBeamHit,
  computeGhostGazeIntensity,
  createForcedAheadGhostState,
  createInitialGhostState,
  findGhostGridPath,
  getInitialGhostCooldownForFloor,
  GHOST_CONFIG,
  GHOST_CORNER_ANCHORS,
  hasLineOfSight2D,
  pickCornerPeekAnchor,
  stepGhostBehavior,
  type GhostRuntimeState,
} from './ghostEngine';
import { ALL_COLLIDERS, resolveCircleWallCollision } from './floorLayout';
import { buildActiveFloorColliders, compileFloorLayout } from './buildingLayouts';

test('hasLineOfSight2D detects unobstructed corridor sightlines and blocks gaze through walls', () => {
  // Straight north down the elongated main corridor: unobstructed
  assert.equal(hasLineOfSight2D(0, 2.0, 0, -14.0), true);
  // Across solid main spine wall into NW wing turn: occluded
  assert.equal(hasLineOfSight2D(0, 0, -8.4, -14.5), false);
  // Across solid wall between SW wing and NW wing: occluded
  assert.equal(hasLineOfSight2D(-5.0, -1.0, -5.0, -10.5), false);
});

test('computeGhostGazeIntensity spikes when directly staring at visible ghost and stays 0 when occluded or looking away', () => {
  // Player at (0, 0) facing north (yaw = 0); ghost at (0, -4.5) visible
  const direct = computeGhostGazeIntensity(0, 0, 0, 0, -4.5, 0.95, true);
  assert.equal(direct.hasLos, true);
  assert.ok(direct.gazeIntensity > 0.75, `Expected strong direct gaze, got ${direct.gazeIntensity}`);

  // Player turns 180 degrees away (yaw = PI, facing south)
  const away = computeGhostGazeIntensity(0, 0, Math.PI, 0, -4.5, 0.95, true);
  assert.equal(away.gazeIntensity, 0);

  // Ghost hidden (opacity = 0)
  const hidden = computeGhostGazeIntensity(0, 0, 0, 0, -4.5, 0, true);
  assert.equal(hidden.gazeIntensity, 0);

  // Ghost behind solid wall in NW turn
  const walled = computeGhostGazeIntensity(0, -1.0, Math.PI / 4, -8.4, -14.5, 0.95, true);
  assert.equal(walled.gazeIntensity, 0);
  assert.equal(walled.hasLos, false);
});

test('computeFlashlightBeamHit detects cone illumination, ignores walls, and shuts off when dark', () => {
  const lit = computeFlashlightBeamHit(0, 1.0, 0, 0, -3.5, 0.95, true);
  assert.equal(lit.inBeam, true);
  assert.ok(lit.beamHitIntensity > 0.7);

  const off = computeFlashlightBeamHit(0, 1.0, 0, 0, -3.5, 0.95, false);
  assert.equal(off.inBeam, false);
  assert.equal(off.beamHitIntensity, 0);

  const behindWall = computeFlashlightBeamHit(0, -1.0, Math.PI / 4, -8.4, -14.5, 0.95, true);
  assert.equal(behindWall.inBeam, false);
  assert.equal(behindWall.beamHitIntensity, 0);
});

test('pickCornerPeekAnchor selects reachable blind-corner anchors ahead of the player', () => {
  const anchor = pickCornerPeekAnchor(0, 2.0, 0, null, () => 0.1);
  assert.ok(anchor !== null, 'Expected a valid corner peek anchor ahead of player');
  assert.ok(GHOST_CORNER_ANCHORS.some((a) => a.id === anchor.id));
});

test('stepGhostBehavior triggers justLitSnap once when the flashlight beam sweeps onto the ghost', () => {
  const forced = createForcedAheadGhostState(0, 1.0, 0);
  // Start looking away (yaw = PI) so ghost is not lit
  const lookingAway = stepGhostBehavior(
    { ...forced, wasLitByBeam: false, beamSnapPulse: 0, beamSnapCooldownSec: 0 },
    {
      playerX: 0,
      playerZ: 1.0,
      playerYaw: Math.PI,
      playerPitch: 0,
      flashlightOn: true,
      batteryPercent: 80,
      corridorElapsedSec: 12,
      dt: 0.1,
    }
  );
  assert.equal(lookingAway.justLitSnap, false);
  assert.equal(lookingAway.beamHitIntensity, 0);

  // Sweep flashlight beam straight onto the ghost (yaw = 0) -> triggers sudden snap reaction!
  const swept = stepGhostBehavior(lookingAway.state, {
    playerX: 0,
    playerZ: 1.0,
    playerYaw: 0,
    playerPitch: 0,
    flashlightOn: true,
    batteryPercent: 80,
    corridorElapsedSec: 12.1,
    dt: 0.1,
  });
  assert.equal(swept.justLitSnap, true);
  assert.ok(swept.beamHitIntensity > 0.7);
  assert.equal(swept.state.beamSnapPulse, 1.0);

  // Next frame holding beam does NOT spam snap while cooldown active
  const holding = stepGhostBehavior(swept.state, {
    playerX: 0,
    playerZ: 1.0,
    playerYaw: 0,
    playerPitch: 0,
    flashlightOn: true,
    batteryPercent: 80,
    corridorElapsedSec: 12.2,
    dt: 0.1,
  });
  assert.equal(holding.justLitSnap, false);
});

test('stepGhostBehavior manifests at a blind corner or corridor and retreats smoothly when approached', () => {
  let state = createInitialGhostState(0.2);

  // Advance past initial cooldown -> manifests
  const manifested = stepGhostBehavior(state, {
    playerX: 0,
    playerZ: 2.0,
    playerYaw: 0,
    playerPitch: 0,
    flashlightOn: true,
    batteryPercent: 80,
    corridorElapsedSec: 10,
    dt: 0.25,
    rng: () => 0.1,
  });
  state = manifested.state;
  assert.equal(manifested.justManifested, true);
  assert.ok(state.mode === 'corner_peek' || state.mode === 'flicker_approach');
  assert.ok(state.opacity > 0.5);

  // Walk right up next to ghost -> triggers retreat
  const spooked = stepGhostBehavior(state, {
    playerX: state.x,
    playerZ: state.z + 1.0,
    playerYaw: 0,
    playerPitch: 0,
    flashlightOn: true,
    batteryPercent: 80,
    corridorElapsedSec: 12,
    dt: 0.1,
    rng: () => 0.2,
  });
  assert.equal(spooked.state.mode, 'retreating');
});

test('createForcedAheadGhostState places visible ghost cleanly ahead without wall overlap', () => {
  const forced = createForcedAheadGhostState(0, 1.0, 0);
  assert.equal(forced.mode, 'flicker_approach');
  assert.ok(forced.opacity > 0.9);
  const check = resolveCircleWallCollision(forced.x, forced.z, 0, 0, 0.42, ALL_COLLIDERS);
  assert.equal(check.collided, false);
});

test('stepGhostBehavior forces active ghost to retreat and suppresses gaze when player hides in wardrobe', () => {
  const forced = createForcedAheadGhostState(0, 1.0, 0);
  const hiddenStep = stepGhostBehavior(forced, {
    playerX: 0,
    playerZ: 1.0,
    playerYaw: 0,
    playerPitch: 0,
    flashlightOn: false,
    batteryPercent: 80,
    corridorElapsedSec: 15,
    dt: 0.1,
    isPlayerHidden: true,
  });
  assert.equal(hiddenStep.state.mode, 'retreating');
  assert.equal(hiddenStep.gazeIntensity, 0);
  assert.equal(hiddenStep.beamHitIntensity, 0);
  assert.equal(hiddenStep.justLitSnap, false);
});

test('ghost escalates into pursuing on 2F+ via 1.25s continuous beam, sustained stare, close sprint, and 4F+ hunt', () => {
  // 1. Flashlight snap fires on frame 1 WITHOUT immediate pursuit; requires >= 1.25s continuous hold on 2F+
  const forced = createForcedAheadGhostState(0, 1.0, 0);
  let beamState: GhostRuntimeState = { ...forced, wasLitByBeam: false, beamSnapCooldownSec: 0, beamLitAccumSec: 0 };
  const firstHit = stepGhostBehavior(beamState, {
    playerX: 0,
    playerZ: 1.0,
    playerYaw: 0,
    playerPitch: 0,
    flashlightOn: true,
    batteryPercent: 80,
    corridorElapsedSec: 12,
    dt: 0.1,
    floorNumber: 2,
  });
  assert.equal(firstHit.justLitSnap, true);
  assert.equal(firstHit.state.mode, 'flicker_approach', 'Single-frame sweep should snap head without instant pursuit');
  assert.equal(firstHit.state.beamLitAccumSec, 0.1);

  // Brief turn-away decays beamLitAccumSec at 2.0 * dt
  const cooled = stepGhostBehavior(firstHit.state, {
    playerX: 0,
    playerZ: 1.0,
    playerYaw: Math.PI,
    playerPitch: 0,
    flashlightOn: true,
    batteryPercent: 80,
    corridorElapsedSec: 12.05,
    dt: 0.05,
    floorNumber: 2,
  });
  assert.equal(cooled.state.beamLitAccumSec, 0);

  // Continuous illumination >= 1.25s on 2F+ escalates to pursuing
  beamState = { ...forced, wasLitByBeam: true, beamLitAccumSec: 0 };
  for (let i = 0; i < 13 && beamState.mode !== 'pursuing'; i++) {
    const out = stepGhostBehavior(beamState, {
      playerX: 0,
      playerZ: 1.0,
      playerYaw: 0,
      playerPitch: 0,
      flashlightOn: true,
      batteryPercent: 80,
      corridorElapsedSec: 13 + i * 0.1,
      dt: 0.1,
      floorNumber: 2,
    });
    beamState = out.state;
  }
  assert.equal(beamState.mode, 'pursuing');

  // 2. Sustained stare escalation (2F+)
  const staredRes = stepGhostBehavior(
    { ...forced, staredAtSec: GHOST_CONFIG.starePursuitThresholdSec, wasLitByBeam: true },
    {
      playerX: 0,
      playerZ: 1.0,
      playerYaw: 0,
      playerPitch: 0,
      flashlightOn: false,
      batteryPercent: 80,
      corridorElapsedSec: 15,
      dt: 0.1,
      floorNumber: 2,
    }
  );
  assert.equal(staredRes.state.mode, 'pursuing');

  // 3. Close-range sprint provocation (2F+)
  const sprintRes = stepGhostBehavior(
    { ...forced, wasLitByBeam: true },
    {
      playerX: 0,
      playerZ: 1.0,
      playerYaw: Math.PI,
      playerPitch: 0,
      flashlightOn: false,
      batteryPercent: 80,
      corridorElapsedSec: 15,
      dt: 0.1,
      floorNumber: 2,
      isPlayerSprinting: true,
    }
  );
  assert.equal(sprintRes.state.mode, 'pursuing');

  // 4. 4F+ roaming hunt spawns directly into pursuing
  const huntRes = stepGhostBehavior(createInitialGhostState(0.05), {
    playerX: 0,
    playerZ: 2.0,
    playerYaw: 0,
    playerPitch: 0,
    flashlightOn: true,
    batteryPercent: 80,
    corridorElapsedSec: 30,
    dt: 0.1,
    floorNumber: 4,
    rng: () => 0.1,
  });
  assert.equal(huntRes.justManifested, true);
  assert.equal(huntRes.state.mode, 'pursuing');
});

test('floor-tiered safe cooldown, pauseAmbientSpawn during walkie calls, and 1F newbie protection hold strictly', () => {
  // Floor-tiered initial cooldowns
  assert.equal(getInitialGhostCooldownForFloor(1), 52);
  assert.equal(getInitialGhostCooldownForFloor(2), 32);
  assert.equal(getInitialGhostCooldownForFloor(3), 32);
  assert.equal(getInitialGhostCooldownForFloor(4), 28);
  assert.equal(getInitialGhostCooldownForFloor(7), 28);
  assert.equal(createInitialGhostState().timerSec, 52);

  // pauseAmbientSpawn freezes hidden countdown and blocks ambient manifestation
  const nearReady = createInitialGhostState(0.05);
  const paused = stepGhostBehavior(nearReady, {
    playerX: 0,
    playerZ: 2.0,
    playerYaw: 0,
    playerPitch: 0,
    flashlightOn: false,
    batteryPercent: 80,
    corridorElapsedSec: 60,
    dt: 0.25,
    floorNumber: 4,
    pauseAmbientSpawn: true,
    rng: () => 0.1,
  });
  assert.equal(paused.state.mode, 'hidden');
  assert.equal(paused.justManifested, false);
  assert.equal(paused.state.timerSec, 0.05);

  // 1F newbie protection: staring full, close sprint, and sustained beam NEVER auto-escalate to pursuing
  const forced = createForcedAheadGhostState(0, 1.0, 0);
  const f1Stare = stepGhostBehavior(
    { ...forced, staredAtSec: GHOST_CONFIG.starePursuitThresholdSec, wasLitByBeam: true },
    {
      playerX: 0,
      playerZ: 1.0,
      playerYaw: 0,
      playerPitch: 0,
      flashlightOn: false,
      batteryPercent: 80,
      corridorElapsedSec: 15,
      dt: 0.1,
      floorNumber: 1,
    }
  );
  assert.equal(f1Stare.state.mode, 'retreating');

  let f1Beam: GhostRuntimeState = { ...forced, wasLitByBeam: true, beamLitAccumSec: 1.2 };
  const f1BeamOut = stepGhostBehavior(f1Beam, {
    playerX: 0,
    playerZ: 1.0,
    playerYaw: 0,
    playerPitch: 0,
    flashlightOn: true,
    batteryPercent: 80,
    corridorElapsedSec: 15,
    dt: 0.1,
    floorNumber: 1,
    isPlayerSprinting: true,
  });
  assert.notEqual(f1BeamOut.state.mode, 'pursuing');
});

test('pursuing ghost pathfinds via floor grid through opened doors and catches player within 1.15m', () => {
  const f1 = compileFloorLayout(1);
  const dutyDoor = f1.doors.find((d) => d.id === 'door-1f-duty')!;
  const dutyWardrobe = f1.wardrobes.find((w) => w.id === 'wardrobe-1f-duty')!;
  const startX = dutyDoor.x + 2.6;
  const startZ = dutyDoor.z;

  // Closed door blocks BFS path into duty room
  const closedPath = findGhostGridPath(
    startX,
    startZ,
    dutyWardrobe.interactX,
    dutyWardrobe.interactZ,
    f1,
    new Set()
  );
  assert.equal(closedPath.reachedTarget, false);

  // Opening dutyDoor allows BFS path straight into duty room
  const openDoors = new Set([dutyDoor.id]);
  const openPath = findGhostGridPath(
    startX,
    startZ,
    dutyWardrobe.interactX,
    dutyWardrobe.interactZ,
    f1,
    openDoors
  );
  assert.equal(openPath.reachedTarget, true);
  assert.ok(openPath.waypoints.length >= 2);

  // Simulate active pursuit through the opened doorway until catch (< 1.15m)
  const liveColliders = buildActiveFloorColliders(f1, openDoors, null);
  let state: GhostRuntimeState = {
    ...createInitialGhostState(0),
    mode: 'pursuing',
    x: startX,
    z: startZ,
    opacity: 0.98,
    peekAmount: 1,
    timerSec: 12,
  };

  let caught = false;
  for (let i = 0; i < 60; i++) {
    const out = stepGhostBehavior(state, {
      playerX: dutyWardrobe.interactX,
      playerZ: dutyWardrobe.interactZ,
      playerYaw: 0,
      playerPitch: 0,
      flashlightOn: false,
      batteryPercent: 80,
      corridorElapsedSec: 20 + i * 0.1,
      dt: 0.1,
      wallColliders: f1.staticWallColliders,
      allColliders: liveColliders,
      cornerAnchors: f1.ghostAnchors,
      navFloor: f1,
      openDoorIds: openDoors,
    });
    state = out.state;
    if (out.justCaughtPlayer) {
      caught = true;
      assert.equal(state.mode, 'retreating');
      break;
    }
  }
  assert.equal(caught, true, 'Pursuing ghost should pathfind through opened door and catch player');
});

test('closed room door is planned as openable, ghost requests it, then crosses once passable', () => {
  const f1 = compileFloorLayout(1);
  const dutyDoor = f1.doors.find((d) => d.id === 'door-1f-duty')!;
  const dutyWardrobe = f1.wardrobes.find((w) => w.id === 'wardrobe-1f-duty')!;
  const openDoorIds = new Set<string>();
  const openableDoorIds = new Set([dutyDoor.id]);
  const passableDoorIds = new Set<string>();
  const doorAngles: Record<string, number> = { [dutyDoor.id]: 0 };

  let state: GhostRuntimeState = {
    ...createInitialGhostState(0),
    mode: 'pursuing',
    x: dutyDoor.x + 2.6,
    z: dutyDoor.z,
    opacity: 0.98,
    peekAmount: 1,
    timerSec: 12,
  };

  let requestedAt = -1;
  let caughtAt = -1;
  for (let i = 0; i < 70; i++) {
    const colliders = buildActiveFloorColliders(
      f1,
      openDoorIds,
      null,
      false,
      doorAngles
    );
    const out = stepGhostBehavior(state, {
      playerX: dutyWardrobe.interactX,
      playerZ: dutyWardrobe.interactZ,
      playerYaw: 0,
      playerPitch: 0,
      flashlightOn: false,
      batteryPercent: 80,
      corridorElapsedSec: 20 + i * 0.1,
      dt: 0.1,
      wallColliders: f1.staticWallColliders,
      allColliders: colliders,
      cornerAnchors: f1.ghostAnchors,
      navFloor: f1,
      openDoorIds,
      openableDoorIds,
      doorAngles,
      passableDoorIds,
    });
    state = out.state;

    if (out.requestDoorOpenId === dutyDoor.id && requestedAt < 0) {
      requestedAt = i;
    }
    if (out.requestDoorOpenId === dutyDoor.id || out.ghostDoorHoldId === dutyDoor.id) {
      openDoorIds.add(dutyDoor.id);
    }
    if (openDoorIds.has(dutyDoor.id)) {
      doorAngles[dutyDoor.id] = Math.min(dutyDoor.openAngle, doorAngles[dutyDoor.id] + 0.32);
      if (doorAngles[dutyDoor.id] >= 1.61) passableDoorIds.add(dutyDoor.id);
    }

    if (out.justCaughtPlayer) {
      caughtAt = i;
      break;
    }
  }

  assert.ok(requestedAt >= 0 && requestedAt <= 20, 'Ghost should request the door within 2s');
  assert.ok(caughtAt >= 0 && caughtAt <= 60, `Ghost should cross and reach the player, caughtAt=${caughtAt}`);
});

test('ghost only requests an openable door when it reaches the approach zone', () => {
  const f1 = compileFloorLayout(1);
  const dutyDoor = f1.doors.find((d) => d.id === 'door-1f-duty')!;
  const dutyWardrobe = f1.wardrobes.find((w) => w.id === 'wardrobe-1f-duty')!;
  const openableDoorIds = new Set([dutyDoor.id]);
  const blockedDoorIds = new Set<string>();
  const passableDoorIds = new Set<string>();
  const doorAngles: Record<string, number> = { [dutyDoor.id]: 0 };
  const colliders = buildActiveFloorColliders(
    f1,
    new Set(),
    null,
    false,
    doorAngles
  );
  const base: GhostRuntimeState = {
    ...createInitialGhostState(0),
    mode: 'pursuing',
    z: dutyDoor.z,
    opacity: 0.98,
    peekAmount: 1,
    timerSec: 12,
  };
  const input = {
    playerX: dutyWardrobe.interactX,
    playerZ: dutyWardrobe.interactZ,
    playerYaw: 0,
    playerPitch: 0,
    flashlightOn: false,
    batteryPercent: 80,
    corridorElapsedSec: 20,
    dt: 0.1,
    wallColliders: f1.staticWallColliders,
    allColliders: colliders,
    cornerAnchors: f1.ghostAnchors,
    navFloor: f1,
    openDoorIds: new Set<string>(),
    openableDoorIds,
    blockedDoorIds,
    passableDoorIds,
    doorAngles,
  };

  const far = stepGhostBehavior(
    { ...base, x: dutyDoor.x + GHOST_CONFIG.doorRequestDist + 1.0 },
    input
  );
  assert.notEqual(far.requestDoorOpenId, dutyDoor.id, 'Must not open a door from far away');
  assert.notEqual(far.ghostDoorHoldId, dutyDoor.id, 'Must not hold a distant door open');

  const near = stepGhostBehavior(
    { ...base, x: dutyDoor.x + GHOST_CONFIG.doorRequestDist - 0.2 },
    input
  );
  assert.equal(near.requestDoorOpenId, dutyDoor.id, 'Must request the door inside 2.35m');
});

test('pursuing ghost switches to wardrobe_stalk when player hides; holding breath survives 2.5s while failing > 0.45s breaches wardrobe', () => {
  const f1 = compileFloorLayout(1);
  const wardrobe = f1.wardrobes.find((w) => w.id === 'wardrobe-1f-corridor')!;
  const openDoors = new Set<string>();
  const colliders = buildActiveFloorColliders(f1, openDoors, wardrobe.id);

  const pursuingStart: GhostRuntimeState = {
    ...createInitialGhostState(0),
    mode: 'pursuing',
    x: wardrobe.interactX + 2.2,
    z: wardrobe.interactZ,
    opacity: 0.98,
    peekAmount: 1,
    timerSec: 10,
  };

  // Scenario A: Hold breath through full 2.5s sniff -> safely retreats
  let safeState: GhostRuntimeState = pursuingStart;
  let enteredStalk = false;
  let breached = false;
  let retreatedSafely = false;
  for (let i = 0; i < 60; i++) {
    const out = stepGhostBehavior(safeState, {
      playerX: wardrobe.insideX,
      playerZ: wardrobe.insideZ,
      playerYaw: wardrobe.peekYaw,
      playerPitch: 0,
      flashlightOn: false,
      batteryPercent: 80,
      corridorElapsedSec: 30 + i * 0.1,
      dt: 0.1,
      wallColliders: f1.staticWallColliders,
      allColliders: colliders,
      navFloor: f1,
      openDoorIds: openDoors,
      isPlayerHidden: true,
      isHoldingBreath: true,
      targetWardrobe: wardrobe,
    });
    safeState = out.state;
    if (safeState.mode === 'wardrobe_stalk') enteredStalk = true;
    if (out.justBreachedWardrobe) breached = true;
    if (enteredStalk && safeState.mode === 'retreating') {
      retreatedSafely = true;
      break;
    }
  }
  assert.equal(enteredStalk, true);
  assert.equal(breached, false);
  assert.equal(retreatedSafely, true);

  // Scenario B: Do not hold breath (> 0.45s) during sniff -> justBreachedWardrobe: true & retreats
  let failState: GhostRuntimeState = {
    ...createInitialGhostState(0),
    mode: 'wardrobe_stalk',
    x: wardrobe.interactX,
    z: wardrobe.interactZ,
    opacity: 0.98,
    peekAmount: 1,
    timerSec: 12,
    stalkWardrobe: wardrobe,
  };
  let didBreach = false;
  for (let i = 0; i < 10; i++) {
    const out = stepGhostBehavior(failState, {
      playerX: wardrobe.insideX,
      playerZ: wardrobe.insideZ,
      playerYaw: wardrobe.peekYaw,
      playerPitch: 0,
      flashlightOn: false,
      batteryPercent: 80,
      corridorElapsedSec: 40 + i * 0.1,
      dt: 0.1,
      wallColliders: f1.staticWallColliders,
      allColliders: colliders,
      navFloor: f1,
      openDoorIds: openDoors,
      isPlayerHidden: true,
      isHoldingBreath: false,
      targetWardrobe: wardrobe,
    });
    failState = out.state;
    if (i < 4) {
      assert.equal(out.justBreachedWardrobe, false, 'Should tolerate up to 0.45s without breath');
    }
    if (out.justBreachedWardrobe) {
      didBreach = true;
      assert.equal(failState.mode, 'retreating');
      break;
    }
  }
  assert.equal(didBreach, true, 'Exceeding 0.45s without holding breath must breach wardrobe');
});

test('entering retreating hard-cuts opacity to 0 with one-shot justBlinkVanished and enters hidden after 0.14s', () => {
  assert.equal(GHOST_CONFIG.retreatDurationSec, 0.14);

  // Corner peek with anchor: must vanish in place (no translucent fade, no sliding back to hideX/hideZ)
  const anchor = GHOST_CORNER_ANCHORS[0];
  const peeking: GhostRuntimeState = {
    ...createInitialGhostState(0),
    mode: 'corner_peek',
    anchorId: anchor.id,
    x: anchor.peekX,
    z: anchor.peekZ,
    yaw: anchor.faceYaw,
    peekAmount: 1,
    opacity: 0.95,
    timerSec: 0.05,
  };

  // Timer expires -> instant blink-vanish into retreating
  const vanishOut = stepGhostBehavior(peeking, {
    playerX: 0,
    playerZ: 2.0,
    playerYaw: 0,
    playerPitch: 0,
    flashlightOn: true,
    batteryPercent: 80,
    corridorElapsedSec: 20,
    dt: 0.08,
    rng: () => 0.5,
  });
  assert.equal(vanishOut.state.mode, 'retreating');
  assert.equal(vanishOut.state.opacity, 0);
  assert.equal(vanishOut.state.peekAmount, 0);
  assert.equal(vanishOut.state.timerSec, 0.14);
  assert.equal(vanishOut.justBlinkVanished, true);
  assert.equal(vanishOut.gazeIntensity, 0);
  assert.equal(vanishOut.beamHitIntensity, 0);
  const vanishX = vanishOut.state.x;
  const vanishZ = vanishOut.state.z;

  // Mid-retreat frame (0.07s): stays at opacity 0, no slide-back, justBlinkVanished is false
  const midRetreat = stepGhostBehavior(vanishOut.state, {
    playerX: 0,
    playerZ: 2.0,
    playerYaw: 0,
    playerPitch: 0,
    flashlightOn: true,
    batteryPercent: 80,
    corridorElapsedSec: 20.07,
    dt: 0.07,
    rng: () => 0.5,
  });
  assert.equal(midRetreat.state.mode, 'retreating');
  assert.equal(midRetreat.state.opacity, 0);
  assert.equal(midRetreat.justBlinkVanished, false);
  assert.equal(midRetreat.state.x, vanishX);
  assert.equal(midRetreat.state.z, vanishZ);

  // Remaining 0.07s completes the 0.14s window -> enters hidden cooldown cleanly
  const hiddenOut = stepGhostBehavior(midRetreat.state, {
    playerX: 0,
    playerZ: 2.0,
    playerYaw: 0,
    playerPitch: 0,
    flashlightOn: true,
    batteryPercent: 80,
    corridorElapsedSec: 20.14,
    dt: 0.07,
    rng: () => 0.5,
  });
  assert.equal(hiddenOut.state.mode, 'hidden');
  assert.equal(hiddenOut.state.opacity, 0);
  assert.equal(hiddenOut.justBlinkVanished, false);
  assert.ok(hiddenOut.state.timerSec >= GHOST_CONFIG.cooldownMinSec);

  // Close approach during flicker_approach also triggers instant blink-vanish
  const forced = createForcedAheadGhostState(0, 1.0, 0);
  const spooked = stepGhostBehavior(forced, {
    playerX: forced.x,
    playerZ: forced.z + 1.0,
    playerYaw: 0,
    playerPitch: 0,
    flashlightOn: true,
    batteryPercent: 80,
    corridorElapsedSec: 25,
    dt: 0.05,
    rng: () => 0.2,
  });
  assert.equal(spooked.state.mode, 'retreating');
  assert.equal(spooked.state.opacity, 0);
  assert.equal(spooked.justBlinkVanished, true);

  // Lethal catch sets justCaughtPlayer without firing justBlinkVanished
  const catching: GhostRuntimeState = {
    ...createInitialGhostState(0),
    mode: 'pursuing',
    x: 0,
    z: -0.5,
    opacity: 0.98,
    peekAmount: 1,
    timerSec: 8,
  };
  const caughtOut = stepGhostBehavior(catching, {
    playerX: 0,
    playerZ: 0,
    playerYaw: 0,
    playerPitch: 0,
    flashlightOn: false,
    batteryPercent: 80,
    corridorElapsedSec: 30,
    dt: 0.05,
  });
  assert.equal(caughtOut.justCaughtPlayer, true);
  assert.equal(caughtOut.state.mode, 'retreating');
  assert.equal(caughtOut.state.opacity, 0);
  assert.equal(caughtOut.justBlinkVanished, false);
});

test('findGhostGridPath navigates 2F 13x13 variable grid across multi-loop corridors and dual-door rooms', () => {
  const f2 = compileFloorLayout(2);
  assert.equal(f2.gridCols, 13);
  assert.equal(f2.gridRows, 13);

  const roomD = f2.rooms.find((r) => r.key === 'D')!;
  const roomG = f2.rooms.find((r) => r.key === 'G')!;
  const allOpen = new Set(f2.doors.map((d) => d.id));
  const navFloor = {
    gridCols: f2.gridCols,
    gridRows: f2.gridRows,
    grid: f2.grid,
    doors: f2.doors,
  };

  // Corridor-to-corridor across full 13x13 span (spawn -> stairwell)
  const corrPath = findGhostGridPath(
    f2.spawn.x,
    f2.spawn.z,
    f2.stairExit.x,
    f2.stairExit.z,
    navFloor,
    new Set()
  );
  assert.equal(corrPath.reachedTarget, true);
  assert.ok(corrPath.waypoints.length >= 3);

  // Through unlocked rooms (including dual-door E/G and inner locked D when open)
  const roomPath = findGhostGridPath(
    roomG.centerX,
    roomG.centerZ,
    roomD.centerX,
    roomD.centerZ,
    navFloor,
    allOpen
  );
  assert.equal(roomPath.reachedTarget, true);
  assert.ok(roomPath.waypoints.length >= 4);
});

