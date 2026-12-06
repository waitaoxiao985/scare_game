import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeInteractionAim,
  isInteractionTargetFocused,
  normalizeInteractionAngle,
  pickFocusedInteraction,
  rankFocusedInteractions,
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
