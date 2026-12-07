import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildOrientedDoorBoxFromSegment,
  computeInteractionAim,
  isInteractionTargetFocused,
  isRayOccludedByBlockers,
  normalizeInteractionAngle,
  pickFocusedInteraction,
  rankFocusedInteractions,
  SMALL_PICKUP_HITBOX_PADDING,
  type InteractionFocusTarget,
  type InteractionFocusView,
} from './interactionFocus';

const view: InteractionFocusView = {
  x: 0,
  y: 1.56,
  z: 0,
  yaw: 0,
  pitch: 0,
};

function target(overrides: Partial<InteractionFocusTarget> = {}): InteractionFocusTarget {
  return {
    id: 'target',
    kind: 'meter',
    x: 0,
    y: 1.56,
    z: -2,
    maxDistance: 2.5,
    maxAimAngle: 0.34,
    ...overrides,
  };
}

test('normalizeInteractionAngle wraps across the -PI/PI seam', () => {
  assert.ok(Math.abs(normalizeInteractionAngle(Math.PI + 0.2) + Math.PI - 0.2) < 1e-9);
  assert.ok(Math.abs(normalizeInteractionAngle(-Math.PI - 0.2) - Math.PI + 0.2) < 1e-9);
});

test('a target directly under the crosshair is focused', () => {
  const aim = computeInteractionAim(view, target());
  assert.equal(aim.inFront, true);
  assert.ok(aim.aimError < 1e-9);
  assert.equal(isInteractionTargetFocused(view, target()), true);
});

test('a target behind the player is rejected even when close', () => {
  const behind = target({ z: 1.2 });
  assert.equal(computeInteractionAim(view, behind).inFront, false);
  assert.equal(isInteractionTargetFocused(view, behind), false);
});

test('interaction range remains a hard proximity limit', () => {
  assert.equal(isInteractionTargetFocused(view, target({ z: -2.4 })), true);
  assert.equal(isInteractionTargetFocused(view, target({ z: -2.6 })), false);
});

test('proximity uses the standing point while aim uses the visible object', () => {
  const wallMeter = target({
    x: -0.4,
    z: -1.8,
    distanceX: 0,
    distanceZ: -1.8,
    maxDistance: 2,
  });
  assert.equal(isInteractionTargetFocused(view, wallMeter), true);
  assert.equal(
    isInteractionTargetFocused(view, {
      ...wallMeter,
      distanceX: 0,
      distanceZ: -2.3,
      maxDistance: 2,
    }),
    false
  );
});

test('targets outside the crosshair cone do not expose an E prompt', () => {
  const offToTheSide = target({ x: 0.95, z: -1.8, maxAimAngle: 0.3 });
  assert.equal(isInteractionTargetFocused(view, offToTheSide), false);
  const nearCrosshair = target({ x: 0.18, z: -1.8, maxAimAngle: 0.3 });
  assert.equal(isInteractionTargetFocused(view, nearCrosshair), true);
});

test('vertical aim matters for floor-level pickups', () => {
  const floorPickup = target({ kind: 'pickup', y: 0.9, z: -1.5, maxAimAngle: 0.32 });
  assert.equal(isInteractionTargetFocused(view, floorPickup), false);
  assert.equal(
    isInteractionTargetFocused(
      { ...view, pitch: Math.atan2(0.9 - 1.56, 1.5) },
      floorPickup
    ),
    true
  );
});

test('ranking picks the target closest to the crosshair, then the nearest one', () => {
  const nearCrosshair = target({ id: 'near-crosshair', x: 0.05, z: -2.2 });
  const fartherAway = target({ id: 'farther-away', x: 0.35, z: -1.2 });
  const ranked = rankFocusedInteractions(view, [fartherAway, nearCrosshair]);
  assert.deepEqual(
    ranked.map((entry) => entry.target.id),
    ['near-crosshair', 'farther-away']
  );
  assert.equal(pickFocusedInteraction(view, [fartherAway, nearCrosshair])?.id, 'near-crosshair');
});

test('3D box raycast requires crosshair to directly hit large props with zero slack', () => {
  const meterBox = target({
    id: 'meter-1f',
    kind: 'meter',
    x: 0,
    y: 1.56,
    z: -1.8,
    maxDistance: 2.5,
    bounds: { minX: -0.25, maxX: 0.25, minY: 1.2, maxY: 1.9, minZ: -1.9, maxZ: -1.7 },
  });

  // Directly on the meter box -> hits
  assert.equal(isInteractionTargetFocused(view, meterBox), true);

  // Aiming just 2cm outside the right edge of the meter box (yaw turns right -> negative yaw)
  const missYaw = -Math.atan2(0.27, 1.7);
  assert.equal(isInteractionTargetFocused({ ...view, yaw: missYaw }, meterBox), false);

  // Aiming just inside the right edge -> hits
  const edgeHitYaw = -Math.atan2(0.23, 1.7);
  assert.equal(isInteractionTargetFocused({ ...view, yaw: edgeHitYaw }, meterBox), true);
});

test('small pickups (key/battery/note) get exact 4cm micro-tolerance and reject empty air beyond it', () => {
  assert.equal(SMALL_PICKUP_HITBOX_PADDING, 0.04);
  const key = target({
    id: 'key-1f',
    kind: 'key',
    x: 0,
    y: 0.85,
    z: -1.2,
    maxDistance: 2.0,
    bounds: { minX: -0.05, maxX: 0.05, minY: 0.82, maxY: 0.88, minZ: -1.25, maxZ: -1.15 },
  });

  // Aim directly at key
  const directPitch = Math.atan2(0.85 - 1.56, 1.2);
  assert.equal(isInteractionTargetFocused({ ...view, pitch: directPitch }, key), true);

  // Aim 2.5cm outside physical edge (inside 4cm micro-tolerance) -> still hits
  const nearYaw = -Math.atan2(0.075, 1.2);
  assert.equal(
    isInteractionTargetFocused({ ...view, yaw: nearYaw, pitch: directPitch }, key),
    true
  );

  // Aim 12cm outside physical edge -> cleanly rejected
  const farYaw = -Math.atan2(0.17, 1.2);
  assert.equal(
    isInteractionTargetFocused({ ...view, yaw: farYaw, pitch: directPitch }, key),
    false
  );
});

test('oriented door leaf tracks swinging door angle so aiming at empty doorway misses', () => {
  // Door hinged at (-0.5, -1.8), swung 75 degrees open into the room (-Z)
  const angle = (75 * Math.PI) / 180;
  const x1 = -0.5;
  const z1 = -1.8;
  const x2 = x1 + Math.cos(angle) * 1.0;
  const z2 = z1 - Math.sin(angle) * 1.0;
  const doorTarget = target({
    id: 'door-101',
    kind: 'door',
    x: (x1 + x2) * 0.5,
    y: 1.2,
    z: (z1 + z2) * 0.5,
    maxDistance: 2.5,
    orientedBounds: buildOrientedDoorBoxFromSegment(x1, z1, x2, z2, 0, 2.3, 0.08),
  });

  // Looking straight through the now-empty doorway center (0, 1.2, -1.8) misses the swung leaf!
  assert.equal(isInteractionTargetFocused(view, doorTarget), false);

  // Aiming directly at the midpoint of the swung leaf hits!
  const midX = (x1 + x2) * 0.5;
  const midZ = (z1 + z2) * 0.5;
  const leafYaw = Math.atan2(-midX, -midZ);
  assert.equal(isInteractionTargetFocused({ ...view, yaw: leafYaw }, doorTarget), true);
});

test('looking straight down at -89 degrees cleanly hits a floor pickup directly beneath player', () => {
  const underFeet = target({
    id: 'bat-floor',
    kind: 'pickup',
    x: 0.02,
    y: 0.04,
    z: -0.02,
    maxDistance: 2.0,
    bounds: { minX: -0.06, maxX: 0.1, minY: 0, maxY: 0.08, minZ: -0.1, maxZ: 0.06 },
  });
  const straightDownPitch = (-89 * Math.PI) / 180;
  assert.equal(isInteractionTargetFocused({ ...view, pitch: straightDownPitch }, underFeet), true);
  // Looking straight ahead misses it
  assert.equal(isInteractionTargetFocused(view, underFeet), false);
});

test('3D ray occlusion blocks targets behind walls or closed doors', () => {
  const occluded = isRayOccludedByBlockers(view, 2.0, [
    { minX: -1.0, maxX: 1.0, minZ: -1.2, maxZ: -1.0 },
  ]);
  assert.equal(occluded, true);

  // Wall behind the target does not occlude it
  const behindTarget = isRayOccludedByBlockers(view, 1.5, [
    { minX: -1.0, maxX: 1.0, minZ: -2.2, maxZ: -2.0 },
  ]);
  assert.equal(behindTarget, false);
});
