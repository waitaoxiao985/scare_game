export interface BatteryPickupSpec {
  id: string;
  label: string;
  x: number;
  z: number;
}

export interface FlashlightOutputState {
  effectiveOn: boolean;
  intensityMultiplier: number;
  /** 0 = normal crisp warm tungsten, 1 = deep dying orange-red filament glow */
  warmthShift: number;
  /** Beam range multiplier [0.45..1.0] as power fades */
  rangeMultiplier: number;
  /** Beam cone angle multiplier [0.78..1.0] that subtly contracts during <15% sputter dips */
  coneMultiplier: number;
  /** 0..1 erratic dying-filament sputter dip intensity (active strictly below 15%) */
  flickerDip: number;
  isLow: boolean;
  isCritical: boolean;
  isDead: boolean;
}

export interface LowBatteryWarningState {
  /** True strictly when flashlight is on and 0 < batteryPercent < criticalThreshold (15%) */
  isWarningActive: boolean;
  /** Normalized urgency [0..1] climbing from 0 at 15% to 1 near 0% */
  severity: number;
  /** Live erratic flicker intensity [0..1] for synchronized spotlight & screen-edge dips */
  flickerDip: number;
  /** Milliseconds between recurring low-battery audio/visual warning pulses */
  warningIntervalMs: number;
}

export const BATTERY_CONFIG = {
  maxPercent: 100,
  /** Percentage points drained per second while flashlight is on during 'playing' */
  drainPerSec: 1.85,
  /** Percentage points restored per corridor battery pickup */
  pickupRestorePercent: 35,
  /** Below or at this percent, beam fades and warms */
  lowThreshold: 30,
  /** Strictly below this percent (< 15%), low-battery visual flicker & audio warning trigger */
  criticalThreshold: 15,
  /** Warning audio pulse cadence bounds when battery < 15% */
  warningMaxIntervalMs: 2550,
  warningMinIntervalMs: 1150,
  /** Maximum horizontal reach (meters) to pick up a floor battery via [E] */
  pickupRadius: 1.75,
  /** Maximum 3D raycast click/hover reach (meters) for direct battery interaction */
  raycastInteractDistance: 3.4,
} as const;

/**
 * Ten reachable 1999 vintage D-cell battery pickups distributed across the expanded 1F floor
 * (Foyer, Elongated Main Spine, SW 101-102 Turn, East Stairwell, NW 104-105 Turn, NE 106-107 Turn).
 */
export const INITIAL_BATTERY_PICKUPS: readonly BatteryPickupSpec[] = [
  {
    id: 'bat-foyer-mailbox',
    label: '门厅信报箱旁一号电池',
    x: -1.62,
    z: 3.65,
  },
  {
    id: 'bat-foyer-bulletin',
    label: '门厅公告栏下方电池',
    x: 1.85,
    z: 3.95,
  },
  {
    id: 'bat-near-right',
    label: '主廊南段东侧踢脚线电池',
    x: 1.48,
    z: 1.35,
  },
  {
    id: 'bat-main-mid',
    label: '主廊中段暗影干电池',
    x: -1.52,
    z: -6.4,
  },
  {
    id: 'bat-door-404',
    label: '404 门前散落干电池',
    x: 1.38,
    z: -17.6,
  },
  {
    id: 'bat-west-clutter',
    label: '西南杂物堆旁干电池',
    x: -4.45,
    z: -0.05,
  },
  {
    id: 'bat-west-102',
    label: '102 户北折暗角电池',
    x: -8.35,
    z: -4.95,
  },
  {
    id: 'bat-east-stair',
    label: '东翼楼梯口月光下电池',
    x: 7.45,
    z: -0.95,
  },
  {
    id: 'bat-nw-105',
    label: '西北 105 杂物角电池',
    x: -8.35,
    z: -14.8,
  },
  {
    id: 'bat-ne-106',
    label: '东北 106 盲角备用电池',
    x: 8.15,
    z: -9.85,
  },
];

/**
 * Drains flashlight battery while switched on; holds steady while off.
 */
export function drainBattery(
  currentPercent: number,
  flashlightOn: boolean,
  dtSec: number
): number {
  const clamped = Math.max(0, Math.min(BATTERY_CONFIG.maxPercent, currentPercent));
  if (!flashlightOn || dtSec <= 0 || clamped <= 0) {
    return Number(clamped.toFixed(2));
  }
  const next = Math.max(0, clamped - BATTERY_CONFIG.drainPerSec * dtSec);
  return Number(next.toFixed(2));
}

/**
 * Restores flashlight battery charge from a picked-up corridor D-cell battery.
 */
export function applyBatteryPickup(
  currentPercent: number,
  restoreAmount: number = BATTERY_CONFIG.pickupRestorePercent
): number {
  const safeCurrent = Math.max(0, Math.min(BATTERY_CONFIG.maxPercent, currentPercent));
  const safeRestore = Math.max(0, restoreAmount);
  return Number(Math.min(BATTERY_CONFIG.maxPercent, safeCurrent + safeRestore).toFixed(2));
}

/**
 * Estimates remaining continuous flashlight runtime in whole seconds at the current drain rate.
 */
export function estimateBatteryRemainingSec(
  batteryPercent: number,
  drainPerSec: number = BATTERY_CONFIG.drainPerSec
): number {
  const clamped = Math.max(0, Math.min(BATTERY_CONFIG.maxPercent, batteryPercent));
  if (clamped <= 0 || drainPerSec <= 0) return 0;
  return Math.ceil(clamped / drainPerSec);
}

/**
 * Computes low-battery visual flicker & audio warning cadence strictly below 15% while lit.
 */
export function computeLowBatteryWarningState(
  batteryPercent: number,
  flashlightOn: boolean,
  elapsedSec: number
): LowBatteryWarningState {
  const charge = Math.max(0, Math.min(BATTERY_CONFIG.maxPercent, batteryPercent));
  const isWarningActive = flashlightOn && charge > 0 && charge < BATTERY_CONFIG.criticalThreshold;

  if (!isWarningActive) {
    return {
      isWarningActive: false,
      severity: 0,
      flickerDip: 0,
      warningIntervalMs: BATTERY_CONFIG.warningMaxIntervalMs,
    };
  }

  const severity = Number(
    Math.max(0, Math.min(1, (BATTERY_CONFIG.criticalThreshold - charge) / BATTERY_CONFIG.criticalThreshold)).toFixed(4)
  );

  // Irregular multi-harmonic dying-filament sputter waveform (sharp micro-dropouts + tremors)
  const waveA = Math.sin(elapsedSec * 21.7) * Math.cos(elapsedSec * 8.9);
  const waveB = Math.sin(elapsedSec * 37.3 + 1.4);
  const hardCutoutThreshold = 0.56 - severity * 0.24;
  let flickerDip = 0;
  if (waveA > hardCutoutThreshold) {
    // Sharp near-blackout sputter dip
    flickerDip = 0.72 + severity * 0.24;
  } else if (waveA > hardCutoutThreshold - 0.18 && waveB > 0.3) {
    // Secondary filament tremor dip
    flickerDip = 0.34 + severity * 0.28;
  } else if (waveB > 0.84) {
    flickerDip = 0.18 + severity * 0.16;
  }

  const warningIntervalMs = Math.round(
    BATTERY_CONFIG.warningMaxIntervalMs -
      severity * (BATTERY_CONFIG.warningMaxIntervalMs - BATTERY_CONFIG.warningMinIntervalMs)
  );

  return {
    isWarningActive: true,
    severity,
    flickerDip: Number(Math.max(0, Math.min(0.96, flickerDip)).toFixed(4)),
    warningIntervalMs,
  };
}

/**
 * Evaluates live flashlight output multiplier [0..1], dying filament warmth shift,
 * beam range scaling, and erratic <15% sputter flicker.
 */
export function computeFlashlightOutput(
  batteryPercent: number,
  flashlightOn: boolean,
  elapsedSec: number
): FlashlightOutputState {
  const charge = Math.max(0, Math.min(BATTERY_CONFIG.maxPercent, batteryPercent));
  const isDead = charge <= 0;
  const isLow = !isDead && charge <= BATTERY_CONFIG.lowThreshold;
  const isCritical = !isDead && charge < BATTERY_CONFIG.criticalThreshold;

  if (!flashlightOn || isDead) {
    return {
      effectiveOn: false,
      intensityMultiplier: 0,
      warmthShift: 1,
      rangeMultiplier: 0,
      coneMultiplier: 0.78,
      flickerDip: 0,
      isLow,
      isCritical,
      isDead,
    };
  }

  let baseScale = 1;
  let warmthShift = 0;
  let rangeMultiplier = 1;
  let coneMultiplier = 1;
  let flickerDip = 0;

  if (charge > BATTERY_CONFIG.lowThreshold) {
    const t = (charge - BATTERY_CONFIG.lowThreshold) / (100 - BATTERY_CONFIG.lowThreshold);
    baseScale = 0.86 + t * 0.14;
    warmthShift = (1 - t) * 0.18;
    rangeMultiplier = 0.88 + t * 0.12;
  } else if (charge >= BATTERY_CONFIG.criticalThreshold) {
    const t =
      (charge - BATTERY_CONFIG.criticalThreshold) /
      (BATTERY_CONFIG.lowThreshold - BATTERY_CONFIG.criticalThreshold);
    const subtleDip = Math.sin(elapsedSec * 13.5) > 0.88 ? 0.76 : 1;
    baseScale = (0.42 + t * 0.44) * subtleDip;
    warmthShift = 0.22 + (1 - t) * 0.42;
    rangeMultiplier = 0.66 + t * 0.22;
  } else {
    const warning = computeLowBatteryWarningState(charge, true, elapsedSec);
    const t = charge / BATTERY_CONFIG.criticalThreshold;
    flickerDip = warning.flickerDip;
    const sputterGain = Math.max(0.06, 1 - flickerDip * 0.92);
    baseScale = (0.18 + t * 0.26) * sputterGain;
    warmthShift = Math.min(1, 0.68 + (1 - t) * 0.32 + flickerDip * 0.15);
    rangeMultiplier = (0.46 + t * 0.2) * (1 - flickerDip * 0.24);
    coneMultiplier = 1 - flickerDip * 0.22;
  }

  return {
    effectiveOn: true,
    intensityMultiplier: Number(Math.max(0, Math.min(1, baseScale)).toFixed(4)),
    warmthShift: Number(Math.max(0, Math.min(1, warmthShift)).toFixed(4)),
    rangeMultiplier: Number(Math.max(0.35, Math.min(1, rangeMultiplier)).toFixed(4)),
    coneMultiplier: Number(Math.max(0.78, Math.min(1, coneMultiplier)).toFixed(4)),
    flickerDip,
    isLow,
    isCritical,
    isDead: false,
  };
}

/**
 * Returns true if the player has no active flashlight illumination (switched off or drained).
 */
export function isPlayerInDarkness(flashlightOn: boolean, batteryPercent: number): boolean {
  return !flashlightOn || batteryPercent <= 0;
}

/**
 * Finds the nearest uncollected corridor battery pickup within horizontal reach.
 */
export function findNearestPickup(
  playerX: number,
  playerZ: number,
  pickups: readonly BatteryPickupSpec[],
  collectedIds: ReadonlySet<string>,
  maxRadius: number = BATTERY_CONFIG.pickupRadius
): { pickup: BatteryPickupSpec; distance: number } | null {
  let best: { pickup: BatteryPickupSpec; distance: number } | null = null;
  for (let i = 0; i < pickups.length; i++) {
    const p = pickups[i];
    if (collectedIds.has(p.id)) continue;
    const dist = Math.hypot(p.x - playerX, p.z - playerZ);
    if (dist <= maxRadius && (!best || dist < best.distance)) {
      best = { pickup: p, distance: Number(dist.toFixed(3)) };
    }
  }
  return best;
}

/**
 * Checks whether a specific battery pickup ID can be interacted with from the player's position
 * (used for both [E] proximity collection and direct 3D raycast click-to-collect).
 */
export function canCollectPickup(
  pickupId: string,
  playerX: number,
  playerZ: number,
  pickups: readonly BatteryPickupSpec[],
  collectedIds: ReadonlySet<string>,
  maxDistance: number = BATTERY_CONFIG.raycastInteractDistance
): BatteryPickupSpec | null {
  if (collectedIds.has(pickupId)) return null;
  const target = pickups.find((p) => p.id === pickupId);
  if (!target) return null;
  const dist = Math.hypot(target.x - playerX, target.z - playerZ);
  return dist <= maxDistance ? target : null;
}
