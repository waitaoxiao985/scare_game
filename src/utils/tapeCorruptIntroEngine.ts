/**
 * @module tapeCorruptIntroEngine
 * Pure TypeScript state machine & camera-pose curves for the Stage-A / Stage-B
 * damaged-VHS floor-entry cutscene ("坏磁带过场动画 → 倒地中央马赛克等待加载 → 真实 3D 缓慢站起").
 *
 * Zero DOM / Zero React / Zero Three.js dependencies so `npm test -- src/utils/tapeCorruptIntroEngine.test.ts`
 * executes deterministically in milliseconds under `tsx --test`.
 */

import { TAPE_FLOOR_MAX, TAPE_FLOOR_MIN } from './tapeDeskEngine';

/** Stage A Phase 1: VHS tracking-in -> dizzy stumble -> heavy side-fall onto wet floor. */
export const TAPE_INTRO_FALL_MS = 2400;
/** Stage A Phase 2: Minimum hold time on the immobilized floor + central corrupt mosaic frame. */
export const TAPE_INTRO_MIN_MOSAIC_HOLD_MS = 900;
/** Stage A Phase 3: Signal-lock tracking flash handing off seamlessly to real 3D stand-up. */
export const TAPE_INTRO_HANDOFF_MS = 220;
/** Stage B: Real 3D camera stand-up duration from lying on corridor floor to full standing eye height. */
export const FLOOR_STAND_UP_DURATION_MS = 1850;

export const FLOOR_LYING_EYE_Y = 0.24;
export const FLOOR_STANDING_EYE_Y = 1.56;
export const FLOOR_LYING_ROLL_RAD = 0.56;
export const FLOOR_LYING_PITCH_OFFSET_RAD = 0.08;

export type TapeCorruptIntroPhase = 'falling' | 'frozen_mosaic' | 'handoff_flash' | 'done';

export interface TapeCorruptIntroState {
  floor: number;
  phase: TapeCorruptIntroPhase;
  /** Total elapsed milliseconds since Stage A started. */
  elapsedMs: number;
  /** Milliseconds elapsed within the current phase. */
  phaseElapsedMs: number;
  /** 0..1 progress through `falling` (clamped to 1 once on the floor). */
  fallProgress: number;
  /** 0..1 progress through `handoff_flash` (0 before handoff, 1 when done). */
  handoffProgress: number;
  /** True when the protagonist is lying immobilized on the floor staring ahead with eyes open. */
  immobilizedOnFloor: boolean;
  /** True when the central stuttering corrupt-tape mosaic block is active. */
  mosaicActive: boolean;
  /** True once minimum mosaic hold elapsed while still waiting for background 3D `sceneReady`. */
  waitingForScene: boolean;
}

export interface FloorStandUpPose {
  eyeY: number;
  rollRad: number;
  pitchOffsetRad: number;
  swayX: number;
  armLiftRatio: number;
}

export interface FallingCameraSample {
  /** Simulated eye height in meters (1.56 standing -> 0.24 lying on floor). */
  eyeY: number;
  /** Camera roll in radians (0 upright -> 0.56 lying sideways). */
  rollRad: number;
  /** Vertical pitch offset in radians (0 level -> 0.08 gazing down corridor from floor). */
  pitchOffsetRad: number;
  /** Lateral stumble offset in meters. */
  swayX: number;
  /** Forward hallway progression (0..1) during initial stumble. */
  forwardWalk: number;
  /** 0..1 transient impact jolt right when body hits the wet floor (~t=0.76). */
  impactShock: number;
  /** 0..1 VHS tracking tear intensity during initial signal lock & impact. */
  trackingTear: number;
}

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function clampFloor(floor: number): number {
  if (!Number.isFinite(floor)) return TAPE_FLOOR_MIN;
  const rounded = Math.round(floor);
  if (rounded < TAPE_FLOOR_MIN) return TAPE_FLOOR_MIN;
  if (rounded > TAPE_FLOOR_MAX) return TAPE_FLOOR_MAX;
  return rounded;
}

function easeInOutCubic(t: number): number {
  const c = clamp01(t);
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

function easeInCubic(t: number): number {
  const c = clamp01(t);
  return c * c * c;
}

function easeOutCubic(t: number): number {
  const c = clamp01(t);
  return 1 - Math.pow(1 - c, 3);
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / Math.max(1e-6, edge1 - edge0));
  return t * t * (3 - 2 * t);
}

export function createTapeCorruptIntroState(floor: number): TapeCorruptIntroState {
  return {
    floor: clampFloor(floor),
    phase: 'falling',
    elapsedMs: 0,
    phaseElapsedMs: 0,
    fallProgress: 0,
    handoffProgress: 0,
    immobilizedOnFloor: false,
    mosaicActive: false,
    waitingForScene: false,
  };
}

/**
 * Pure deterministic state-machine stepper for Stage A:
 * - `falling` (0..2400ms): first-person dizzy stumble & side-fall onto the wet corridor floor.
 * - `frozen_mosaic` (>=900ms, waits indefinitely until `sceneReady === true`): protagonist lies
 *   immobilized on the floor staring ahead with eyes open while a central mosaic block stutters.
 * - `handoff_flash` (220ms): VHS tracking signal locks in, then transitions to `done`.
 */
export function advanceTapeCorruptIntro(
  state: TapeCorruptIntroState,
  dtMs: number,
  sceneReady: boolean
): TapeCorruptIntroState {
  if (state.phase === 'done') {
    return state;
  }

  const dt = Number.isFinite(dtMs) && dtMs > 0 ? dtMs : 0;
  let phase: TapeCorruptIntroPhase = state.phase;
  let elapsedMs = state.elapsedMs + dt;
  let phaseElapsedMs = state.phaseElapsedMs;
  let remainingDt = dt;

  // Phase 1: falling (0..2400ms)
  if (phase === 'falling') {
    phaseElapsedMs += remainingDt;
    if (phaseElapsedMs < TAPE_INTRO_FALL_MS) {
      const fallProgress = clamp01(phaseElapsedMs / TAPE_INTRO_FALL_MS);
      return {
        floor: state.floor,
        phase: 'falling',
        elapsedMs,
        phaseElapsedMs,
        fallProgress,
        handoffProgress: 0,
        immobilizedOnFloor: fallProgress >= 0.8,
        mosaicActive: false,
        waitingForScene: false,
      };
    }
    remainingDt = phaseElapsedMs - TAPE_INTRO_FALL_MS;
    phase = 'frozen_mosaic';
    phaseElapsedMs = 0;
  }

  // Phase 2: frozen_mosaic (>= 900ms AND waits indefinitely until sceneReady === true)
  if (phase === 'frozen_mosaic') {
    const prevElapsed = phaseElapsedMs;
    phaseElapsedMs += remainingDt;

    if (!sceneReady || phaseElapsedMs < TAPE_INTRO_MIN_MOSAIC_HOLD_MS) {
      return {
        floor: state.floor,
        phase: 'frozen_mosaic',
        elapsedMs,
        phaseElapsedMs,
        fallProgress: 1,
        handoffProgress: 0,
        immobilizedOnFloor: true,
        mosaicActive: true,
        waitingForScene: !sceneReady && phaseElapsedMs >= TAPE_INTRO_MIN_MOSAIC_HOLD_MS,
      };
    }

    // Never let long waiting time swallow the 220ms handoff_flash when sceneReady finally arrives:
    // carry at most the portion of `remainingDt` that crossed the threshold.
    const carryFromTick =
      prevElapsed >= TAPE_INTRO_MIN_MOSAIC_HOLD_MS
        ? 0
        : Math.min(remainingDt, phaseElapsedMs - TAPE_INTRO_MIN_MOSAIC_HOLD_MS);
    remainingDt = carryFromTick;
    phase = 'handoff_flash';
    phaseElapsedMs = 0;
  }

  // Phase 3: handoff_flash (220ms)
  if (phase === 'handoff_flash') {
    phaseElapsedMs += remainingDt;
    if (phaseElapsedMs < TAPE_INTRO_HANDOFF_MS) {
      return {
        floor: state.floor,
        phase: 'handoff_flash',
        elapsedMs,
        phaseElapsedMs,
        fallProgress: 1,
        handoffProgress: clamp01(phaseElapsedMs / TAPE_INTRO_HANDOFF_MS),
        immobilizedOnFloor: true,
        mosaicActive: true,
        waitingForScene: false,
      };
    }

    return {
      floor: state.floor,
      phase: 'done',
      elapsedMs,
      phaseElapsedMs: TAPE_INTRO_HANDOFF_MS,
      fallProgress: 1,
      handoffProgress: 1,
      immobilizedOnFloor: false,
      mosaicActive: false,
      waitingForScene: false,
    };
  }

  return state;
}

/**
 * Pure two-beat 3D camera stand-up curve (Stage B, `FLOOR_STAND_UP_DURATION_MS = 1850ms`):
 * - `progress01 === 0`: exact alignment with lying floor pose (`eyeY: 0.24`, `rollRad: 0.56`,
 *   `pitchOffsetRad: 0.08`, `swayX: 0`, `armLiftRatio: 0`).
 * - Beat 1 (`0.00 -> 0.38`): push off the wet floor, level tilted head (`rollRad: 0.56 -> 0.10`)
 *   and brace weight slightly sideways (`eyeY: 0.24 -> 0.48`).
 * - Beat 2 (`0.38 -> 1.00`): push steadily up to standing height (`eyeY: 1.56`, `rollRad: 0`,
 *   `pitchOffsetRad: 0`, `swayX: 0`, `armLiftRatio: 1`).
 */
export function computeFloorStandUpPose(progress01: number): FloorStandUpPose {
  const p = clamp01(progress01);
  if (p <= 0) {
    return {
      eyeY: FLOOR_LYING_EYE_Y,
      rollRad: FLOOR_LYING_ROLL_RAD,
      pitchOffsetRad: FLOOR_LYING_PITCH_OFFSET_RAD,
      swayX: 0,
      armLiftRatio: 0,
    };
  }
  if (p >= 1) {
    return {
      eyeY: FLOOR_STANDING_EYE_Y,
      rollRad: 0,
      pitchOffsetRad: 0,
      swayX: 0,
      armLiftRatio: 1,
    };
  }

  const BEAT1_END = 0.38;
  const BEAT1_EYE_Y = 0.48;
  const BEAT1_ROLL = 0.1;
  const BEAT1_PITCH = -0.05;
  const BEAT1_ARM = 0.14;

  if (p <= BEAT1_END) {
    const u = easeInOutCubic(p / BEAT1_END);
    const eyeY = FLOOR_LYING_EYE_Y + (BEAT1_EYE_Y - FLOOR_LYING_EYE_Y) * u;
    const rollRad = FLOOR_LYING_ROLL_RAD + (BEAT1_ROLL - FLOOR_LYING_ROLL_RAD) * u;
    // Brief downward brace look as palm pushes off terrazzo floor
    const pitchOffsetRad =
      FLOOR_LYING_PITCH_OFFSET_RAD +
      (BEAT1_PITCH - FLOOR_LYING_PITCH_OFFSET_RAD) * u -
      Math.sin(u * Math.PI) * 0.045;
    const swayX = -Math.sin(u * Math.PI) * 0.068;
    const armLiftRatio = BEAT1_ARM * u;
    return { eyeY, rollRad, pitchOffsetRad, swayX, armLiftRatio };
  }

  const rawU2 = (p - BEAT1_END) / (1 - BEAT1_END);
  const u2 = easeInOutCubic(rawU2);
  // Subtle organic knee-to-hip weight shift during push-up
  const riseDip = Math.sin(u2 * Math.PI * 2) * -0.014 * (1 - u2);
  const eyeY = Math.min(
    FLOOR_STANDING_EYE_Y,
    Math.max(FLOOR_LYING_EYE_Y, BEAT1_EYE_Y + (FLOOR_STANDING_EYE_Y - BEAT1_EYE_Y) * u2 + riseDip)
  );
  const rollRad = BEAT1_ROLL * (1 - u2);
  const pitchOffsetRad = BEAT1_PITCH * (1 - u2);
  const swayX = Math.sin(u2 * Math.PI) * 0.042 * (1 - u2 * 0.45);
  const armLiftRatio = BEAT1_ARM + (1 - BEAT1_ARM) * smoothstep(0.08, 0.96, u2);
  return { eyeY, rollRad, pitchOffsetRad, swayX, armLiftRatio };
}

/**
 * Pure camera curve for Stage A's 2D pixel cutscene (`fallProgress` in `[0, 1]`):
 * Ends at the exact same floor-lying pose as `computeFloorStandUpPose(0)` so Stage A -> Stage B
 * hands off with zero jump!
 */
export function computeFallingCameraSample(fallProgress01: number): FallingCameraSample {
  const t = clamp01(fallProgress01);

  // 0.00 - 0.19 (0..0.45s): VHS signal lock & standing arrival
  if (t < 0.19) {
    const u = t / 0.19;
    return {
      eyeY: FLOOR_STANDING_EYE_Y,
      rollRad: Math.sin(u * Math.PI) * 0.025,
      pitchOffsetRad: 0,
      swayX: Math.sin(u * Math.PI * 1.5) * 0.03,
      forwardWalk: u * 0.22,
      impactShock: 0,
      trackingTear: 1 - easeOutCubic(u) * 0.72,
    };
  }

  // 0.19 - 0.48 (0.45..1.15s): dizzy stagger forward, knees weakening
  if (t < 0.48) {
    const u = (t - 0.19) / 0.29;
    const stepBob = Math.abs(Math.sin(u * Math.PI * 2)) * 0.045;
    return {
      eyeY: FLOOR_STANDING_EYE_Y - 0.16 * easeInCubic(u) - stepBob,
      rollRad: Math.sin(u * Math.PI * 1.5) * 0.09 + 0.09 * u,
      pitchOffsetRad: -0.04 * Math.sin(u * Math.PI) + 0.02 * u,
      swayX: Math.sin(u * Math.PI * 2.2) * 0.11,
      forwardWalk: 0.22 + u * 0.48,
      impactShock: 0,
      trackingTear: 0.28 + Math.sin(u * Math.PI) * 0.18,
    };
  }

  // 0.48 - 0.78 (1.15..1.87s): violent gravity drop & sideways collapse onto the floor
  if (t < 0.78) {
    const u = (t - 0.48) / 0.3;
    const drop = easeInCubic(u);
    return {
      eyeY: (FLOOR_STANDING_EYE_Y - 0.16) + (FLOOR_LYING_EYE_Y - (FLOOR_STANDING_EYE_Y - 0.16)) * drop,
      rollRad: 0.09 + (FLOOR_LYING_ROLL_RAD - 0.09) * easeInOutCubic(u),
      pitchOffsetRad: 0.02 + (FLOOR_LYING_PITCH_OFFSET_RAD - 0.02) * drop - Math.sin(u * Math.PI) * 0.06,
      swayX: 0.06 * (1 - u) + 0.14 * drop,
      forwardWalk: 0.7 + u * 0.3,
      impactShock: u > 0.88 ? (u - 0.88) / 0.12 : 0,
      trackingTear: 0.25 + drop * 0.55,
    };
  }

  // 0.78 - 1.00 (1.87..2.40s): floor impact recoil -> completely immobilized lying on cold floor, eyes open
  const u = (t - 0.78) / 0.22;
  const bounce = Math.sin(u * Math.PI * 2.2) * Math.exp(-u * 4.5);
  return {
    eyeY: FLOOR_LYING_EYE_Y + Math.max(0, bounce) * 0.045,
    rollRad: FLOOR_LYING_ROLL_RAD + bounce * 0.04,
    pitchOffsetRad: FLOOR_LYING_PITCH_OFFSET_RAD + bounce * 0.025,
    swayX: 0.14 * (1 - easeOutCubic(u)),
    forwardWalk: 1,
    impactShock: Math.max(0, 1 - u * 2.4),
    trackingTear: Math.max(0.18, (1 - u) * 0.82),
  };
}
