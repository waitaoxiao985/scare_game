export type HeartbeatTensionLevel = 'calm' | 'uneasy' | 'tense' | 'panic' | 'critical';

export interface HeartbeatInputs {
  /** Active unobstructed dwell time in the corridor (seconds) */
  corridorElapsedSec: number;
  /** Epoch timestamps (ms) of horror triggers fired during this patrol */
  triggerTimestampsMs: readonly number[];
  /** Current epoch timestamp (ms) */
  nowMs: number;
  /** Optional acute surge [0..1] while a horror trigger is actively playing */
  activeTriggerBoost?: number;
  /** Whether the player's flashlight is currently switched off or depleted */
  flashlightOff?: boolean;
  /** Accumulated acute panic/ghost-stare stress [0..1] (pushes BPM up to 196) */
  acuteStress?: number;
  /** Live direct-gaze intensity [0..1] when staring at the 3D pale female ghost */
  ghostGazeIntensity?: number;
  /** Whether the player is currently standing still & looking away to catch breath */
  isCalmingBreath?: boolean;
}

export interface HeartbeatState {
  /** Normalized dread/tension intensity [0..1] */
  tension: number;
  /** Beats per minute (integer, 58..196) */
  bpm: number;
  /** Full beat-to-beat cycle period in milliseconds */
  intervalMs: number;
  /** Systolic S1 ("lub") to S2 ("dub") delay in milliseconds */
  lubDubGapMs: number;
  /** Dynamic audio gain scalar [0.14..0.98] */
  volume: number;
  /** Discrete clinical/horror state band */
  level: HeartbeatTensionLevel;
  /** Localized short status label */
  label: string;
  /** True whenever bpm >= HEARTBEAT_CONFIG.lethalBpmThreshold (180 BPM) */
  isCriticalOverload: boolean;
}

export interface AcuteStressStepInput {
  /** Live direct-gaze intensity [0..1] on the 3D female ghost */
  ghostGazeIntensity: number;
  /** Distance (m) to visible ghost (Infinity if hidden) */
  ghostDistance: number;
  /** Whether a sudden horror trigger is currently active */
  activeTrigger: boolean;
  /** Whether the player is standing still (zero WASD movement) */
  isStationary: boolean;
  /** Whether player is currently in pitch darkness */
  inDarkness: boolean;
  /** Frame or tick delta in seconds */
  dtSec: number;
  /** True when player is concealed inside a wardrobe (exempts darkness penalty, 1.35x calm recovery) */
  isHiding?: boolean;
}

export interface CardiacOverloadStepResult {
  overloadSec: number;
  remainingSec: number;
  progress: number;
  isCardiacArrest: boolean;
}

export const HEARTBEAT_CONFIG = {
  minBpm: 58,
  maxBpm: 196,
  /** Heart rate threshold at/above which the 5-second sudden cardiac death countdown runs */
  lethalBpmThreshold: 180,
  /** Continuous seconds at >= 180 BPM before sudden cardiac death (Game Over) */
  lethalHoldSeconds: 6.5,
  /** Rate (sec/sec) at which cardiac overload drains once BPM falls safely below 180 */
  overloadDecayRatePerSec: 1.9,
  /** Standstill + looking-away breathing calm recovery rate (stress units/sec) */
  standstillCalmRatePerSec: 0.26,
  /** Natural mild decay while moving away and not looking at the ghost */
  movingCalmRatePerSec: 0.055,
  /** Recovery rate multiplier while concealed inside a wardrobe */
  hidingCalmMultiplier: 1.35,
  /** Instant acute-stress reduction granted upon picking up a corridor battery */
  batteryCalmDrop: 0.28,
  /** Calm resting heartbeat stays ultra-subtle; escalates aggressively with rising heart rate */
  minVolume: 0.04,
  maxVolume: 1.0,
  /** Rolling window for recent horror trigger frequency (ms) */
  eventWindowMs: 45_000,
  /** Exponential recency half-life for recent triggers (ms) */
  eventHalfLifeMs: 22_000,
  /** Time constant for corridor dwell tension buildup (seconds) */
  dwellTimeConstantSec: 52,
} as const;

const LEVEL_LABELS: Record<HeartbeatTensionLevel, string> = {
  calm: '平稳',
  uneasy: '加快',
  tense: '急促',
  panic: '心悸',
  critical: '过载·濒危',
};

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Advances acute panic/ghost-stare stress [0..1] over dtSec.
 * - Staring directly at the pale female ghost sharply spikes acute stress toward 1.0 (>= 180 BPM).
 * - Standing still while looking away activates steady deep-breath calming recovery.
 */
export function advanceAcuteStress(
  currentStress: number,
  input: AcuteStressStepInput
): number {
  const dt = Math.max(0, Math.min(1, input.dtSec));
  let stress = clamp(currentStress, 0, 1);
  const gaze = clamp(input.ghostGazeIntensity, 0, 1);

  if (gaze > 0.12) {
    // Staring directly at the female ghost spikes heart rate quickly — the core horror
    // pressure. Freezing in place (not moving) halves the climb, so a player who panics
    // and stands still does not die instantly; deliberately walking toward her does.
    const proximityBoost = input.ghostDistance < 4.5 ? 1.3 : 1.05;
    const freezeDamp = input.isStationary ? 0.45 : 1.0;
    stress += (0.24 + gaze * 0.34) * proximityBoost * freezeDamp * dt;
  } else if (input.activeTrigger) {
    stress += 0.1 * dt;
  } else if (input.isStationary) {
    // Standing still & avoiding eye contact lets player catch breath and calm down cleanly;
    // hiding in a wardrobe exempts darkness discount and boosts recovery by 1.35x.
    const darkPenalty = input.isHiding ? 1.0 : input.inDarkness ? 0.72 : 1.0;
    const hideBoost = input.isHiding ? HEARTBEAT_CONFIG.hidingCalmMultiplier : 1.0;
    stress -= HEARTBEAT_CONFIG.standstillCalmRatePerSec * darkPenalty * hideBoost * dt;
  } else {
    // Moving away without staring slowly relieves panic
    const darkPenalty = input.isHiding ? 1.0 : input.inDarkness ? 0.55 : 1.0;
    const hideBoost = input.isHiding ? HEARTBEAT_CONFIG.hidingCalmMultiplier : 1.0;
    stress -= HEARTBEAT_CONFIG.movingCalmRatePerSec * darkPenalty * hideBoost * dt;
  }

  return Number(clamp(stress, 0, 1).toFixed(4));
}

/**
 * Immediate calming relief when picking up a spare flashlight battery.
 */
export function applyBatteryCalmRelief(
  currentStress: number,
  dropAmount: number = HEARTBEAT_CONFIG.batteryCalmDrop
): number {
  return Number(clamp(currentStress - Math.max(0, dropAmount), 0, 1).toFixed(4));
}

/**
 * Tracks continuous exposure at >= 180 BPM.
 * Reaching lethalHoldSeconds (5.0s) triggers sudden cardiac death (Game Over).
 */
export function advanceCardiacOverload(
  currentOverloadSec: number,
  bpm: number,
  dtSec: number
): CardiacOverloadStepResult {
  const dt = Math.max(0, Math.min(1, dtSec));
  const safeCurrent = Math.max(0, currentOverloadSec);
  let nextSec = safeCurrent;

  if (bpm >= HEARTBEAT_CONFIG.lethalBpmThreshold) {
    nextSec = Math.min(HEARTBEAT_CONFIG.lethalHoldSeconds, safeCurrent + dt);
  } else {
    nextSec = Math.max(0, safeCurrent - HEARTBEAT_CONFIG.overloadDecayRatePerSec * dt);
  }

  const rounded = Number(nextSec.toFixed(3));
  const remainingSec = Number(Math.max(0, HEARTBEAT_CONFIG.lethalHoldSeconds - rounded).toFixed(2));
  const progress = Number(
    clamp(rounded / HEARTBEAT_CONFIG.lethalHoldSeconds, 0, 1).toFixed(4)
  );

  return {
    overloadSec: rounded,
    remainingSec,
    progress,
    isCardiacArrest: rounded >= HEARTBEAT_CONFIG.lethalHoldSeconds,
  };
}

/**
 * Pure tension & heartbeat dynamics calculator.
 * Combines corridor dwell duration + rolling random-event frequency + acute ghost-gaze panic
 * into realistic BPM (58..196), beat interval, lub-dub spacing, audio volume, and lethal status.
 */
export function computeHeartbeatState(inputs: HeartbeatInputs): HeartbeatState {
  const elapsedSec = Math.max(0, inputs.corridorElapsedSec);
  const nowMs = inputs.nowMs;

  // 1. Corridor dwell dread: creeps upward over time spent in the dark building (0 -> 0.34)
  const dwellTension =
    0.34 * (1 - Math.exp(-elapsedSec / HEARTBEAT_CONFIG.dwellTimeConstantSec));

  // 2. Random event frequency pressure: recency-weighted count within rolling 45s window
  let weightedRecentEvents = 0;
  for (let i = 0; i < inputs.triggerTimestampsMs.length; i++) {
    const ageMs = nowMs - inputs.triggerTimestampsMs[i];
    if (ageMs >= 0 && ageMs <= HEARTBEAT_CONFIG.eventWindowMs) {
      const decay = Math.pow(0.5, ageMs / HEARTBEAT_CONFIG.eventHalfLifeMs);
      weightedRecentEvents += decay;
    }
  }
  const frequencyTension = 0.44 * (1 - Math.exp(-weightedRecentEvents * 0.56));

  // Subtle lasting psychological residue from total encounters (up to +0.10)
  const residueTension = Math.min(0.1, inputs.triggerTimestampsMs.length * 0.02);

  // Acute spike while a horror event is actively firing (up to +0.16)
  const activeBoost = clamp(inputs.activeTriggerBoost ?? 0, 0, 1) * 0.16;

  // Darkness pressure when flashlight is off (+0.07)
  const darknessTension = inputs.flashlightOff ? 0.07 : 0;

  // Baseline ambient tension caps at 0.60 (~140 BPM) so merely exploring the corridor can
  // never push the player near the 180 BPM lethal line; only sustained ghost-gaze panic
  // (acuteStress) can drive the heart rate across the threshold.
  const ambientTension = Math.min(
    0.6,
    dwellTension + frequencyTension + residueTension + activeBoost + darknessTension
  );

  const acuteStress = clamp(inputs.acuteStress ?? 0, 0, 1);
  const directGaze = clamp(inputs.ghostGazeIntensity ?? 0, 0, 1);
  // Calming breath trims a bit of surface tension while resting
  const calmRelief = inputs.isCalmingBreath && directGaze <= 0.1 ? 0.06 : 0;

  const rawTension = Math.max(
    ambientTension - calmRelief,
    ambientTension * 0.52 + acuteStress * 0.58 + directGaze * 0.2
  );
  const tension = Number(clamp(rawTension, 0, 1).toFixed(4));

  const bpm = Math.round(
    HEARTBEAT_CONFIG.minBpm +
      (HEARTBEAT_CONFIG.maxBpm - HEARTBEAT_CONFIG.minBpm) * tension
  );
  const intervalMs = Math.round(60_000 / bpm);
  // Tighter systolic-diastolic spacing at high BPM so rapid heartbeats hit as punchy "通通通通通"
  const lubDubGapMs = Math.round(clamp(intervalMs * (0.27 - tension * 0.05), 76, 235));

  // Convex sub-bass cannon curve: quiet when calm, dramatically louder & heavier as BPM climbs
  const volume = Number(
    clamp(
      HEARTBEAT_CONFIG.minVolume +
        (HEARTBEAT_CONFIG.maxVolume - HEARTBEAT_CONFIG.minVolume) * Math.pow(tension, 1.55),
      HEARTBEAT_CONFIG.minVolume,
      HEARTBEAT_CONFIG.maxVolume
    ).toFixed(3)
  );

  const isCriticalOverload = bpm >= HEARTBEAT_CONFIG.lethalBpmThreshold;

  let level: HeartbeatTensionLevel = 'calm';
  if (isCriticalOverload) {
    level = 'critical';
  } else if (tension >= 0.62) {
    level = 'panic';
  } else if (tension >= 0.36) {
    level = 'tense';
  } else if (tension >= 0.14) {
    level = 'uneasy';
  }

  return {
    tension,
    bpm,
    intervalMs,
    lubDubGapMs,
    volume,
    level,
    label: LEVEL_LABELS[level],
    isCriticalOverload,
  };
}

/**
 * Heartbeat scheduling is active strictly during unobstructed 'playing' phase.
 */
export function canPlayHeartbeat(
  phase: 'title' | 'playing' | 'paused' | 'gameover',
  clipboardOpen: boolean,
  archiveOpen: boolean
): boolean {
  return phase === 'playing' && !clipboardOpen && !archiveOpen;
}
