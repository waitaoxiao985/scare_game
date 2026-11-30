import test from 'node:test';
import assert from 'node:assert/strict';
import { BATTERY_REPLENISH_CONFIG, pickReplenishSpot, shouldReplenishBattery } from './batteryRespawnEngine';
import type { BatteryPickupSpec } from './batteryEngine';

function makePickups(count: number): BatteryPickupSpec[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `bat-${i}`,
    label: `电池${i}`,
    x: 40 + i * 10, // deliberately far from the player
    z: 40 + i * 10,
  }));
}

const ANCHORS = [
  { x: 1, z: 1 },
  { x: 2, z: 2 },
  { x: -3, z: 4 },
  { x: 5, z: -1 },
];

function baseCtx(overrides?: Partial<Parameters<typeof shouldReplenishBattery>[0]>) {
  return {
    batteryPercent: 20,
    playerX: 0,
    playerZ: 0,
    pickups: makePickups(4),
    collectedIds: new Set(['bat-0', 'bat-1', 'bat-2', 'bat-3']),
    ...overrides,
  };
}

test('shouldReplenishBattery fires only when low + cooldown expired + nothing nearby', () => {
  const ctx = baseCtx();
  // All pickups collected & far away -> nothing within any radius, low battery, cooldown 0
  assert.equal(shouldReplenishBattery(ctx, 0), true);

  // Battery healthy -> no
  assert.equal(shouldReplenishBattery({ ...ctx, batteryPercent: 85 }, 0), false);
  // Exactly at threshold -> yes (<=)
  assert.equal(shouldReplenishBattery({ ...ctx, batteryPercent: BATTERY_REPLENISH_CONFIG.threshold }, 0), true);
  // Cooldown active -> no
  assert.equal(shouldReplenishBattery(ctx, 12), false);
  // A live pickup exists but far away -> still yes (nothing within pickup radius)
  const live = makePickups(1);
  assert.equal(
    shouldReplenishBattery({ ...ctx, pickups: live, collectedIds: new Set<string>() }, 0),
    true
  );
});

test('pickReplenishSpot always places near the player and clear of live pickups', () => {
  const ctx = baseCtx();
  // Deterministic RNG
  let seed = 42;
  const rng = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };

  const result = pickReplenishSpot(ctx, { rng, anchors: ANCHORS });
  assert.ok(result, 'expected a spawn spot');
  const dist = Math.hypot(result!.pickup.x - ctx.playerX, result!.pickup.z - ctx.playerZ);
  assert.ok(dist <= 6, `spawn should stay near the player, got ${dist.toFixed(2)}m`);
  // No overlap with the (all-collected => none live) set is trivially true; check ID uniqueness shape
  assert.ok(result!.pickup.id.startsWith('bat-respawn-'));
  assert.equal(result!.pickup.label, '应急一号电池');
});

test('pickReplenishSpot returns null when anchors are exhausted by overlaps', () => {
  // One live pickup sitting right at every anchor
  const livePickups: BatteryPickupSpec[] = ANCHORS.flatMap((a) => [
    { id: `live-${a.x}-${a.z}`, label: '占用', x: a.x, z: a.z },
  ]);
  const ctx = baseCtx({ pickups: livePickups, collectedIds: new Set<string>() });
  const result = pickReplenishSpot(ctx, { rng: () => 0.5, anchors: ANCHORS });
  assert.equal(result, null);
});

test('pickReplenishSpot returns null without anchors', () => {
  const ctx = baseCtx();
  assert.equal(pickReplenishSpot(ctx, { rng: () => 0.5, anchors: [] }), null);
});
