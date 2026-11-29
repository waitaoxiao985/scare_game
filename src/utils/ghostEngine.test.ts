import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeFlashlightBeamHit,
  computeGhostGazeIntensity,
  createForcedAheadGhostState,
  createInitialGhostState,
  GHOST_CORNER_ANCHORS,
  hasLineOfSight2D,
  pickCornerPeekAnchor,
  stepGhostBehavior,
} from './ghostEngine';
import { ALL_COLLIDERS, resolveCircleWallCollision } from './floorLayout';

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
  const check = resolveCircleWallCollision(forced.x, forced.z, 0, 0, 0.2, ALL_COLLIDERS);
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

