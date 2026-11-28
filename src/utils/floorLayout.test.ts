import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_COLLIDERS,
  computeRelativeMoveDelta,
  detectFloorZone,
  findNearestMeterBox,
  FLOOR_METER_BOXES,
  PLAYER_RADIUS,
  PLAYER_SPAWN,
  resolveCircleWallCollision,
} from './floorLayout';
import { INITIAL_BATTERY_PICKUPS } from './batteryEngine';
import { pickNextHorrorEvent } from './horrorTriggers';
import { pickRandomFootstep } from './footstepEngine';

test('detectFloorZone accurately classifies foyer, main corridor, west wing, and east stairwell', () => {
  assert.equal(detectFloorZone(PLAYER_SPAWN.x, PLAYER_SPAWN.z), 'foyer');
  assert.equal(detectFloorZone(0, -1.5), 'main_corridor');
  assert.equal(detectFloorZone(-5.5, -1.0), 'west_wing');
  assert.equal(detectFloorZone(6.2, -1.0), 'east_stairwell');
});

test('computeRelativeMoveDelta rotates WASD vectors according to yaw', () => {
  // Facing north (yaw = 0): forward moves -Z, strafe right moves +X
  const northFwd = computeRelativeMoveDelta(1, 0, 0, 2, 1);
  assert.ok(Math.abs(northFwd.dx) < 1e-6);
  assert.ok(Math.abs(northFwd.dz - -2) < 1e-6);

  // Turned 90 deg left (yaw = +PI/2): facing west (-X)
  const westFwd = computeRelativeMoveDelta(1, 0, Math.PI / 2, 2, 1);
  assert.ok(Math.abs(westFwd.dx - -2) < 1e-6);
  assert.ok(Math.abs(westFwd.dz) < 1e-6);

  // Turned 90 deg right (yaw = -PI/2): facing east (+X)
  const eastFwd = computeRelativeMoveDelta(1, 0, -Math.PI / 2, 2, 1);
  assert.ok(Math.abs(eastFwd.dx - 2) < 1e-6);
  assert.ok(Math.abs(eastFwd.dz) < 1e-6);
});

test('resolveCircleWallCollision prevents clipping through walls while allowing smooth sliding', () => {
  // Push hard into the south foyer wall (z = 6.6) while also strafing east
  const res = resolveCircleWallCollision(0, 6.0, 0.4, 1.5, PLAYER_RADIUS, ALL_COLLIDERS);
  assert.equal(res.collided, true);
  assert.ok(res.z < 6.6 - PLAYER_RADIUS + 0.01, `expected z clamped inside south wall, got ${res.z}`);
  assert.ok(res.x > 0.25, `expected smooth X sliding along wall, got ${res.x}`);

  // Player can pass unimpeded from main corridor into west wing and east stairwell
  const toWest = resolveCircleWallCollision(-2.0, -1.0, -1.0, 0, PLAYER_RADIUS, ALL_COLLIDERS);
  assert.equal(toWest.collided, false);
  assert.ok(toWest.x < -2.9);

  const toEast = resolveCircleWallCollision(2.0, -1.0, 1.0, 0, PLAYER_RADIUS, ALL_COLLIDERS);
  assert.equal(toEast.collided, false);
  assert.ok(toEast.x > 2.9);

  // Stairwell barricade stops walking straight through stairs
  const intoStairs = resolveCircleWallCollision(7.5, -1.4, 0, -1.5, PLAYER_RADIUS, ALL_COLLIDERS);
  assert.equal(intoStairs.collided, true);
  assert.ok(intoStairs.z > -2.05);
});

test('all 8 battery pickups and 3 meter box interaction points sit in valid non-colliding zones', () => {
  assert.equal(INITIAL_BATTERY_PICKUPS.length, 8);
  assert.equal(FLOOR_METER_BOXES.length, 3);

  for (const bat of INITIAL_BATTERY_PICKUPS) {
    const check = resolveCircleWallCollision(bat.x, bat.z, 0, 0, 0.16, ALL_COLLIDERS);
    assert.equal(check.collided, false, `Battery ${bat.id} should not overlap any collider`);
  }

  for (const m of FLOOR_METER_BOXES) {
    const found = findNearestMeterBox(m.interactX, m.interactZ);
    assert.ok(found && found.meter.id === m.id);
    assert.equal(detectFloorZone(m.interactX, m.interactZ), m.zone);
  }
});

test('zone-weighted horror triggers and footsteps respect zone tendencies without breaking exclusions', () => {
  // West wing strongly favors meter_arc_jolt; east stairwell favors opera_whisper_flicker & distant creak
  let westArcCount = 0;
  let eastOperaCount = 0;
  let eastCreakCount = 0;
  const steps = 100;
  for (let i = 0; i < steps; i++) {
    const r = i / steps;
    if (pickNextHorrorEvent(null, () => r, 'west_wing').id === 'meter_arc_jolt') {
      westArcCount += 1;
    }
    if (pickNextHorrorEvent(null, () => r, 'east_stairwell').id === 'opera_whisper_flicker') {
      eastOperaCount += 1;
    }
    if (pickRandomFootstep(null, () => r, 'east_stairwell') === 'distant creak') {
      eastCreakCount += 1;
    }
  }
  assert.ok(westArcCount >= 40, `Expected west_wing meter_arc_jolt >= 40%, got ${westArcCount}`);
  assert.ok(eastOperaCount >= 44, `Expected east_stairwell opera_whisper_flicker >= 44%, got ${eastOperaCount}`);
  assert.ok(eastCreakCount >= 40, `Expected east_stairwell distant creak >= 40%, got ${eastCreakCount}`);
});
