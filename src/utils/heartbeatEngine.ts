export type HeartbeatTensionLevel = 'calm' | 'uneasy' | 'tense' | 'panic';

export interface HeartbeatInputs {
  /** Active unobstructed dwell time in the corridor (seconds) */
  corridorElapsedSec: number;
  /** Epoch timestamps (ms) of horror triggers fired during this patrol */
  triggerTimestampsMs: readonly number[];
  /** Current epoch timestamp (ms) */
  nowMs: number;
  /** Optional acute surge [0..1] while a horror trigger is actively playing */
  activeTriggerBoost?: number;
  /** Whether the player's flashlight is currently switched off */
  flashlightOff?: boolean;
}

export interface HeartbeatState {
  /** Normalized dread/tension intensity [0..1] */
  tension: number;
  /** Beats per minute (integer, 58..146) */
  bpm: number;
  /** Full beat-to-beat cycle period in milliseconds */
  intervalMs: number;
  /** Systolic S1 ("lub") to S2 ("dub") delay in milliseconds */
  lubDubGapMs: number;
  /** Dynamic audio gain scalar [0.14..0.92] */
  volume: number;
  /** Discrete clinical/horror state band */
  level: HeartbeatTensionLevel;
  /** Localized short status label */
  label: string;
}

export const HEARTBEAT_CONFIG = {
  minBpm: 58,
  maxBpm: 146,
  minVolume: 0.14,
  maxVolume: 0.92,
  /** Rolling window for recent horror trigger frequency (ms) */
  eventWindowMs: 45_000,
  /** Exponential recency half-life for recent triggers (ms) */
  eventHalfLifeMs: 22_000,
  /** Time constant for corridor dwell tension buildup (seconds) */
  dwellTimeConstantSec: 46,
} as const;

const LEVEL_LABELS: Record<HeartbeatTensionLevel, string> = {
  calm: '平稳',
  uneasy: '加快',
  tense: '急促',
  panic: '心悸',
};

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Pure tension & heartbeat dynamics calculator.
 * Combines corridor dwell duration + rolling random-event frequency + acute scare adrenaline
 * into realistic BPM, beat interval, lub-dub spacing, and audio volume.
 */
export function computeHeartbeatState(inputs: HeartbeatInputs): HeartbeatState {
  const elapsedSec = Math.max(0, inputs.corridorElapsedSec);
  const nowMs = inputs.nowMs;

  // 1. Corridor dwell dread: creeps upward over time spent trapped in the corridor (0 -> 0.56)
  const dwellTension =
    0.56 * (1 - Math.exp(-elapsedSec / HEARTBEAT_CONFIG.dwellTimeConstantSec));

  // 2. Random event frequency pressure: recency-weighted count within rolling 45s window
  let weightedRecentEvents = 0;
  for (let i = 0; i < inputs.triggerTimestampsMs.length; i++) {
    const ageMs = nowMs - inputs.triggerTimestampsMs[i];
    if (ageMs >= 0 && ageMs <= HEARTBEAT_CONFIG.eventWindowMs) {
      const decay = Math.pow(0.5, ageMs / HEARTBEAT_CONFIG.eventHalfLifeMs);
      weightedRecentEvents += decay;
    }
  }
  // 1 fresh scare adds ~0.26; 3+ frequent scares saturate frequency component (~0.62)
  const frequencyTension = 0.62 * (1 - Math.exp(-weightedRecentEvents * 0.56));

  // Subtle lasting psychological residue from total encounters in this patrol (up to +0.16)
  const residueTension = Math.min(0.16, inputs.triggerTimestampsMs.length * 0.032);

  // Acute spike while a horror event is actively firing (up to +0.22)
  const activeBoost = clamp(inputs.activeTriggerBoost ?? 0, 0, 1) * 0.22;

  // Darkness pressure when flashlight is switched off (+0.08)
  const darknessTension = inputs.flashlightOff ? 0.08 : 0;

  const rawTension =
    dwellTension + frequencyTension + residueTension + activeBoost + darknessTension;
  const tension = Number(clamp(rawTension, 0, 1).toFixed(4));

  const bpm = Math.round(
    HEARTBEAT_CONFIG.minBpm +
      (HEARTBEAT_CONFIG.maxBpm - HEARTBEAT_CONFIG.minBpm) * tension
  );
  const intervalMs = Math.round(60_000 / bpm);
  const lubDubGapMs = Math.round(clamp(intervalMs * 0.27, 115, 240));

  const volume = Number(
    clamp(
      HEARTBEAT_CONFIG.minVolume +
        (HEARTBEAT_CONFIG.maxVolume - HEARTBEAT_CONFIG.minVolume) * Math.pow(tension, 1.12),
      HEARTBEAT_CONFIG.minVolume,
      HEARTBEAT_CONFIG.maxVolume
    ).toFixed(3)
  );

  let level: HeartbeatTensionLevel = 'calm';
  if (tension >= 0.72) {
    level = 'panic';
  } else if (tension >= 0.44) {
    level = 'tense';
  } else if (tension >= 0.18) {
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
  };
}

/**
 * Heartbeat scheduling is active strictly during unobstructed 'playing' phase.
 */
export function canPlayHeartbeat(
  phase: 'title' | 'playing' | 'paused',
  clipboardOpen: boolean,
  archiveOpen: boolean
): boolean {
  return phase === 'playing' && !clipboardOpen && !archiveOpen;
}
