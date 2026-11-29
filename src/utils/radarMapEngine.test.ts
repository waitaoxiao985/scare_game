import assert from 'node:assert/strict';
import test from 'node:test';
import { PLAYER_SPAWN } from './floorLayout';
import {
  computeSweepPingBoost,
  createRadarExplorationState,
  evaluateGhostRadarSignal,
  isPointInsideFloorSlabs,
  RADAR_CONFIG,
  stampExploredArea,
  worldToRadarOffset,
} from './radarMapEngine';

test('worldToRadarOffset projects heading-up coordinates accurately for north and rotated yaw', () => {
  const radiusPx = 72;
  const range = 12;

  // Player facing North (yaw = 0): target straight North (0, -6) maps directly UP (rx=0, ry=-36)
  const north = worldToRadarOffset(0, -6, 0, 0, 0, radiusPx, range);
  assert.ok(Math.abs(north.rx) < 1e-6);
  assert.ok(Math.abs(north.ry + 36) < 1e-6);

  // Target East (+6, 0) maps directly RIGHT (rx=+36, ry=0)
  const east = worldToRadarOffset(6, 0, 0, 0, 0, radiusPx, range);
  assert.ok(Math.abs(east.rx - 36) < 1e-6);
  assert.ok(Math.abs(east.ry) < 1e-6);

  // Player turned 90deg right (yaw = -PI/2, facing East +X): East target (+6, 0) now maps straight UP!
  const facingEast = worldToRadarOffset(6, 0, 0, 0, -Math.PI / 2, radiusPx, range);
  assert.ok(Math.abs(facingEast.rx) < 1e-6);
  assert.ok(Math.abs(facingEast.ry + 36) < 1e-6);
});

test('stampExploredArea records walkable floor cells only and remembers visited trails', () => {
  const state = createRadarExplorationState();
  const added1 = stampExploredArea(state, PLAYER_SPAWN.x, PLAYER_SPAWN.z);
  assert.ok(added1 > 10, 'spawning in foyer should mark walkable foyer floor cells');

  // Re-stamping exact same spot adds zero duplicate cells
  const addedDup = stampExploredArea(state, PLAYER_SPAWN.x, PLAYER_SPAWN.z);
  assert.equal(addedDup, 0);

  // Walking north down main corridor expands explored memory without erasing foyer trail
  const prevTotal = state.cells.size;
  const addedNorth = stampExploredArea(state, 0, -4.5);
  assert.ok(addedNorth > 10);
  assert.equal(state.cells.size, prevTotal + addedNorth);

  // Far exterior void coordinate is never considered inside floor slabs
  assert.equal(isPointInsideFloorSlabs(25, 25), false);
});

test('evaluateGhostRadarSignal detects manifested ghost within range and stays silent when hidden or far', () => {
  const hidden = evaluateGhostRadarSignal(false, 0, -2, 0.9, 0.5, 0, 0);
  assert.equal(hidden.detected, false);
  assert.equal(hidden.interferenceStrength, 0);

  const tooFar = evaluateGhostRadarSignal(true, 0, -18, 0.9, 0, 0, 0);
  assert.equal(tooFar.detected, false);

  const nearby = evaluateGhostRadarSignal(true, 0, -3.5, 0.9, 0.6, 0, 0);
  assert.equal(nearby.detected, true);
  assert.ok(nearby.distance < RADAR_CONFIG.ghostDetectRadiusMeters);
  assert.ok(nearby.interferenceStrength > 0.5);
  assert.ok(nearby.blipAlpha > 0.5);
});

test('computeSweepPingBoost peaks right behind the clockwise radar sweep arm', () => {
  const fresh = computeSweepPingBoost(10, 0, 0.08);
  const stale = computeSweepPingBoost(10, 0, Math.PI);
  assert.ok(fresh > 0.8);
  assert.equal(stale, 0);
});
