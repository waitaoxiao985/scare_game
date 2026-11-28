import type { FloorZoneId } from './floorLayout';

export type FootstepVariant = 'concrete floor' | 'damp floor' | 'distant creak';

export interface FootstepVariantSpec {
  id: FootstepVariant;
  label: string;
  weight: number;
}

export const FOOTSTEP_VARIANTS: readonly FootstepVariantSpec[] = [
  { id: 'concrete floor', label: '水泥地', weight: 0.48 },
  { id: 'damp floor', label: '潮湿地砖', weight: 0.32 },
  { id: 'distant creak', label: '远处吱呀声', weight: 0.2 },
];

const ZONE_FOOTSTEP_WEIGHTS: Record<FloorZoneId, Record<FootstepVariant, number>> = {
  foyer: { 'concrete floor': 0.6, 'damp floor': 0.25, 'distant creak': 0.15 },
  main_corridor: { 'concrete floor': 0.48, 'damp floor': 0.34, 'distant creak': 0.18 },
  west_wing: { 'concrete floor': 0.24, 'damp floor': 0.5, 'distant creak': 0.26 },
  east_stairwell: { 'concrete floor': 0.36, 'damp floor': 0.2, 'distant creak': 0.44 },
  nw_laundry_wing: { 'concrete floor': 0.18, 'damp floor': 0.58, 'distant creak': 0.24 },
  ne_meter_wing: { 'concrete floor': 0.32, 'damp floor': 0.36, 'distant creak': 0.32 },
};

export const FOOTSTEP_CADENCE_RAD = 2.4;

/**
 * Randomly selects a footstep sound variant between 'concrete floor', 'damp floor',
 * and 'distant creak' using weighted distribution while preventing back-to-back distant creaks.
 */
export function pickRandomFootstep(
  lastVariant: FootstepVariant | null,
  rng: () => number = Math.random,
  zone?: FloorZoneId
): FootstepVariant {
  const candidates =
    lastVariant === 'distant creak'
      ? FOOTSTEP_VARIANTS.filter((v) => v.id !== 'distant creak')
      : FOOTSTEP_VARIANTS;

  const weightFor = (item: FootstepVariantSpec) =>
    zone ? ZONE_FOOTSTEP_WEIGHTS[zone][item.id] : item.weight;

  const totalWeight = candidates.reduce((sum, item) => sum + weightFor(item), 0);
  const r = Math.max(0, Math.min(0.999999, rng())) * totalWeight;

  let cursor = 0;
  for (let i = 0; i < candidates.length; i++) {
    cursor += weightFor(candidates[i]);
    if (r < cursor) {
      return candidates[i].id;
    }
  }
  return candidates[candidates.length - 1]?.id ?? 'concrete floor';
}

/**
 * Returns subtle organic ±8% pitch variation [0.92..1.08] for each footstep.
 */
export function computeFootstepPitchScale(rng: () => number = Math.random): number {
  const r = Math.max(0, Math.min(1, rng()));
  return Number((0.92 + r * 0.16).toFixed(4));
}

/**
 * Advances gait phase accumulator and signals when a footfall contact occurs.
 */
export function advanceStepCadence(
  accumulatedPhase: number,
  deltaPhase: number,
  stepThreshold: number = FOOTSTEP_CADENCE_RAD
): { nextPhase: number; didStep: boolean } {
  const safeDelta = Math.max(0, deltaPhase);
  const safeThreshold = Math.max(0.1, stepThreshold);
  const combined = Math.max(0, accumulatedPhase) + safeDelta;
  if (combined >= safeThreshold) {
    return {
      nextPhase: combined % safeThreshold,
      didStep: true,
    };
  }
  return {
    nextPhase: combined,
    didStep: false,
  };
}
