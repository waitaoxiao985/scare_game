/**
 * Dynamic battery respawn engine for《幸福里 404：夜间抄表守则》.
 *
 * Anti-softlock design: when the flashlight battery drops low (≤ REPLENISH_THRESHOLD)
 * and no uncollected pickup is near the player, a spare battery materializes at a
 * walkable spot within arm's reach of the player's current wing — never inside walls
 * or furniture. Pure functions only; the React layer owns timers and state.
 */

import { BATTERY_CONFIG, type BatteryPickupSpec } from './batteryEngine';

export interface BatteryReplenishContext {
  /** Live flashlight charge in percent [0..100]. */
  batteryPercent: number;
  /** Player world position. */
  playerX: number;
  playerZ: number;
  /** The floor's static battery layout. */
  pickups: readonly BatteryPickupSpec[];
  /** IDs already collected (or otherwise removed) on this floor. */
  collectedIds: ReadonlySet<string>;
}

export interface BatteryReplenishInput {
  /** Deterministic randomness source (e.g. mulberry32 seeded per floor+run). */
  rng: () => number;
  /** Walkable anchor candidates (corridor cell centers) to place the spare near. */
  anchors: readonly { x: number; z: number }[];
}

export const BATTERY_REPLENISH_CONFIG = {
  /** Replenish triggers at or below this charge percent. */
  threshold: 30,
  /** Minimum seconds between replenish spawns (reactor owns the clock). */
  cooldownSec: 45,
  /** Maximum anchors to sample per attempt (performance guard). */
  maxAnchorSamples: 12,
  /** Prefer anchors within this horizontal radius of the player (soft preference). */
  preferredRadius: 14,
  /** Placement jitter (meters) around the chosen anchor. */
  jitter: 0.55,
  /** Spawned spare restores the standard pickup amount. */
  restorePercent: BATTERY_CONFIG.pickupRestorePercent,
} as const;

export function shouldReplenishBattery(
  ctx: BatteryReplenishContext,
  cooldownRemainingSec: number
): boolean {
  if (ctx.batteryPercent > BATTERY_REPLENISH_CONFIG.threshold) return false;
  if (cooldownRemainingSec > 0) return false;
  const nearest = findNearestUncollectedPickup(ctx.playerX, ctx.playerZ, ctx.pickups, ctx.collectedIds);
  // Only replenish when no live pickup is reasonably reachable from here.
  return nearest === null || nearest.distance > BATTERY_REPLENISH_CONFIG.preferredRadius;
}

function findNearestUncollectedPickup(
  playerX: number,
  playerZ: number,
  pickups: readonly BatteryPickupSpec[],
  collectedIds: ReadonlySet<string>
): { pickup: BatteryPickupSpec; distance: number } | null {
  let best: { pickup: BatteryPickupSpec; distance: number } | null = null;
  for (let i = 0; i < pickups.length; i++) {
    const p = pickups[i];
    if (collectedIds.has(p.id)) continue;
    const dist = Math.hypot(p.x - playerX, p.z - playerZ);
    if (!best || dist < best.distance) best = { pickup: p, distance: dist };
  }
  return best;
}

export interface ReplenishResult {
  pickup: BatteryPickupSpec;
  /** Anchor that was chosen (for tests / debug telemetry). */
  anchorIndex: number;
}

/**
 * Picks a walkable spot near the player for the emergency spare battery.
 * Anchors close to the player are strongly preferred; jitter keeps placements organic.
 * Returns null when every sampled anchor would overlap an existing pickup.
 */
export function pickReplenishSpot(
  ctx: BatteryReplenishContext,
  input: BatteryReplenishInput
): ReplenishResult | null {
  if (input.anchors.length === 0) return null;

  const existing = ctx.pickups
    .filter((p) => !ctx.collectedIds.has(p.id))
    .map((p) => ({ x: p.x, z: p.z }));

  // Sort anchors by distance to the player; nearest anchors win with high probability.
  const ranked = input.anchors
    .map((a, index) => ({ a, index, d: Math.hypot(a.x - ctx.playerX, a.z - ctx.playerZ) }))
    .sort((l, r) => l.d - r.d);

  const sampleCount = Math.min(
    BATTERY_REPLENISH_CONFIG.maxAnchorSamples,
    ranked.length
  );

  for (let s = 0; s < sampleCount; s++) {
    // Bias toward the nearest anchors: square of rng favors the front of the list.
    const rank = Math.floor(Math.pow(input.rng(), 2) * sampleCount);
    const candidate = ranked[rank];
    if (!candidate) continue;

    const jx = (input.rng() * 2 - 1) * BATTERY_REPLENISH_CONFIG.jitter;
    const jz = (input.rng() * 2 - 1) * BATTERY_REPLENISH_CONFIG.jitter;
    const x = Number((candidate.a.x + jx).toFixed(3));
    const z = Number((candidate.a.z + jz).toFixed(3));

    // Keep a minimum separation from live pickups so the "no battery nearby" invariant holds.
    const tooClose = existing.some((p) => Math.hypot(p.x - x, p.z - z) < 2.4);
    if (tooClose) continue;

    return {
      pickup: {
        id: `bat-respawn-${candidate.index}-${Math.floor(input.rng() * 1e9).toString(36)}`,
        label: '应急一号电池',
        x,
        z,
      },
      anchorIndex: candidate.index,
    };
  }
  return null;
}
