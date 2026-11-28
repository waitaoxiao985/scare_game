import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_COLLIDERS,
  computeDynamicVoidFogDensity,
  computeRelativeMoveDelta,
  computeVoidProximity,
  detectFloorZone,
  findNearestMeterBox,
  FLOOR_METER_BOXES,
  PLAYER_RADIUS,
  PLAYER_SPAWN,
  resolveCircleWallCollision,
  VOID_FOG_CONFIG,
} from './floorLayout';
import { INITIAL_BATTERY_PICKUPS } from './batteryEngine';
import { pickNextHorrorEvent } from './horrorTriggers';
import { pickRandomFootstep } from './footstepEngine';

test('detectFloorZone accurately classifies all six expanded 1F zones and staggered branches', () => {
  assert.equal(detectFloorZone(PLAYER_SPAWN.x, PLAYER_SPAWN.z), 'foyer');
  assert.equal(detectFloorZone(0, -10.5), 'main_corridor');
  assert.equal(detectFloorZone(-5.5, -1.0), 'west_wing');
  assert.equal(detectFloorZone(-8.0, -4.4), 'west_wing');
  assert.equal(detectFloorZone(6.2, -1.0), 'east_stairwell');
  assert.equal(detectFloorZone(-6.0, -10.5), 'nw_laundry_wing');
  assert.equal(detectFloorZone(-8.4, -14.2), 'nw_laundry_wing');
  assert.equal(detectFloorZone(6.0, -13.9), 'ne_meter_wing');
  assert.equal(detectFloorZone(8.4, -10.3), 'ne_meter_wing');
});

test('computeRelativeMoveDelta rotates WASD vectors according to yaw', () => {
  const northFwd = computeRelativeMoveDelta(1, 0, 0, 2, 1);
  assert.ok(Math.abs(northFwd.dx) < 1e-6);
  assert.ok(Math.abs(northFwd.dz - -2) < 1e-6);

  const westFwd = computeRelativeMoveDelta(1, 0, Math.PI / 2, 2, 1);
  assert.ok(Math.abs(westFwd.dx - -2) < 1e-6);
  assert.ok(Math.abs(westFwd.dz) < 1e-6);

  const eastFwd = computeRelativeMoveDelta(1, 0, -Math.PI / 2, 2, 1);
  assert.ok(Math.abs(eastFwd.dx - 2) < 1e-6);
  assert.ok(Math.abs(eastFwd.dz) < 1e-6);
});

test('resolveCircleWallCollision prevents clipping while allowing entry into all four staggered wings and L-turns', () => {
  // Push hard into south foyer wall while strafing east
  const res = resolveCircleWallCollision(0, 6.0, 0.4, 1.5, PLAYER_RADIUS, ALL_COLLIDERS);
  assert.equal(res.collided, true);
  assert.ok(res.z < 6.6 - PLAYER_RADIUS + 0.01);
  assert.ok(res.x > 0.25);

  // Entry into SW wing & its North L-turn
  const toSw = resolveCircleWallCollision(-2.0, -1.0, -1.2, 0, PLAYER_RADIUS, ALL_COLLIDERS);
  assert.equal(toSw.collided, false);
  const intoSwTurn = resolveCircleWallCollision(-8.0, -2.2, 0, -1.6, PLAYER_RADIUS, ALL_COLLIDERS);
  assert.equal(intoSwTurn.collided, false);
  assert.ok(intoSwTurn.z < -3.5);

  // Entry into NW wing & its North L-turn
  const toNw = resolveCircleWallCollision(-2.0, -10.5, -1.4, 0, PLAYER_RADIUS, ALL_COLLIDERS);
  assert.equal(toNw.collided, false);
  const intoNwTurn = resolveCircleWallCollision(-8.4, -11.5, 0, -2.0, PLAYER_RADIUS, ALL_COLLIDERS);
  assert.equal(intoNwTurn.collided, false);
  assert.ok(intoNwTurn.z < -13.0);

  // Entry into NE wing & its South L-turn
  const toNe = resolveCircleWallCollision(2.0, -13.9, 1.4, 0, PLAYER_RADIUS, ALL_COLLIDERS);
  assert.equal(toNe.collided, false);
  const intoNeTurn = resolveCircleWallCollision(8.4, -12.8, 0, 2.0, PLAYER_RADIUS, ALL_COLLIDERS);
  assert.equal(intoNeTurn.collided, false);
  assert.ok(intoNeTurn.z > -11.2);

  // Void edge colliders stop walking off into endless void
  const intoSwVoid = resolveCircleWallCollision(-8.5, -1.0, -1.8, 0, PLAYER_RADIUS, ALL_COLLIDERS);
  assert.equal(intoSwVoid.collided, true);
  assert.ok(intoSwVoid.x >= -9.25 + PLAYER_RADIUS - 0.01);

  const intoNeVoid = resolveCircleWallCollision(9.0, -13.9, 1.8, 0, PLAYER_RADIUS, ALL_COLLIDERS);
  assert.equal(intoNeVoid.collided, true);
  assert.ok(intoNeVoid.x <= 9.75 - PLAYER_RADIUS + 0.01);

  // Stairwell barricade stops walking straight through stairs
  const intoStairs = resolveCircleWallCollision(7.5, -1.4, 0, -1.5, PLAYER_RADIUS, ALL_COLLIDERS);
  assert.equal(intoStairs.collided, true);
  assert.ok(intoStairs.z > -2.05);
});

test('computeVoidProximity and computeDynamicVoidFogDensity smoothly thicken fog near all four open void edges', () => {
  assert.equal(computeVoidProximity(PLAYER_SPAWN.x, PLAYER_SPAWN.z), 0);
  assert.equal(computeVoidProximity(0, -10.0), 0);

  const swEdge = computeVoidProximity(-8.85, -1.0);
  const eastEdge = computeVoidProximity(7.5, -1.65);
  const nwEdge = computeVoidProximity(-9.35, -10.5);
  const neEdge = computeVoidProximity(9.35, -13.9);

  assert.ok(swEdge > 0.95);
  assert.ok(eastEdge > 0.9);
  assert.ok(nwEdge > 0.95);
  assert.ok(neEdge > 0.95);

  const baseDensity = computeDynamicVoidFogDensity(VOID_FOG_CONFIG, 0, 0, 0);
  const edgeDensity = computeDynamicVoidFogDensity(VOID_FOG_CONFIG, swEdge, 0, 0);
  assert.equal(baseDensity, VOID_FOG_CONFIG.baseDensity);
  assert.ok(edgeDensity > baseDensity + 0.22);
});

test('all 10 battery pickups and 4 meter box interaction points sit in valid non-colliding zones', () => {
  assert.equal(INITIAL_BATTERY_PICKUPS.length, 10);
  assert.equal(FLOOR_METER_BOXES.length, 4);

  for (const bat of INITIAL_BATTERY_PICKUPS) {
    const check = resolveCircleWallCollision(bat.x, bat.z, 0, 0, 0.16, ALL_COLLIDERS);
    assert.equal(check.collided, false, `Battery ${bat.id} should not overlap any collider`);
  }

  for (const m of FLOOR_METER_BOXES) {
    const check = resolveCircleWallCollision(m.interactX, m.interactZ, 0, 0, PLAYER_RADIUS, ALL_COLLIDERS);
    assert.equal(check.collided, false, `Meter interact point ${m.id} should be unobstructed`);
    const found = findNearestMeterBox(m.interactX, m.interactZ);
    assert.ok(found && found.meter.id === m.id);
    assert.equal(detectFloorZone(m.interactX, m.interactZ), m.zone);
  }
});

test('zone-weighted horror triggers and footsteps work cleanly across all six zones', () => {
  let westArcCount = 0;
  let eastOperaCount = 0;
  let nwDampCount = 0;
  const steps = 100;
  for (let i = 0; i < steps; i++) {
    const r = i / steps;
    if (pickNextHorrorEvent(null, () => r, 'west_wing').id === 'meter_arc_jolt') {
      westArcCount += 1;
    }
    if (pickNextHorrorEvent(null, () => r, 'east_stairwell').id === 'opera_whisper_flicker') {
      eastOperaCount += 1;
    }
    if (pickRandomFootstep(null, () => r, 'nw_laundry_wing') === 'damp floor') {
      nwDampCount += 1;
    }
  }
  assert.ok(westArcCount >= 40);
  assert.ok(eastOperaCount >= 44);
  assert.ok(nwDampCount >= 50);
});
