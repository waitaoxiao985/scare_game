/**
 * @module fpArmsEngine
 * Pure TypeScript state & kinematics helpers for Chen Mo's first-person arms viewmodel
 * (`public/models/char_chenmo_fp_arms.glb`). Zero React / Three.js dependencies so unit
 * tests run directly under `tsx --test`.
 */

export type FpArmsLocomotionClip = 'idle' | 'walk' | 'run';
export type FpArmsOneShotAction = 'sign' | 'knock' | 'pull_breaker' | 'flashlight_on';
export type FpArmsClipName = FpArmsLocomotionClip | FpArmsOneShotAction;

export interface FpArmsActionEvent {
  seq: number;
  action: FpArmsOneShotAction;
}

export interface FpArmsVisibilityInput {
  hidingWardrobe: boolean;
  doorFxActive: boolean;
  isPrologueJumpScare: boolean;
  isDeathScare: boolean;
}

export interface FpArmsCameraOffsetInput {
  swayRight: number;
  swayUp: number;
  flashEffectivelyOn: boolean;
  reducedMotion: boolean;
}

export interface FpArmsActionQueueState {
  activeOneShot: FpArmsOneShotAction | null;
  lastHandledSeq: number;
}

export const FP_ARMS_REQUIRED_CLIPS: readonly FpArmsClipName[] = [
  'idle',
  'walk',
  'run',
  'sign',
  'knock',
  'pull_breaker',
  'flashlight_on',
] as const;

export interface SprintStaminaState {
  stamina: number;
  exhausted: boolean;
  /**
   * True after hitting 0 stamina while still holding Shift: player must release Shift once
   * (or let stamina recover cleanly after releasing) before sprint can re-engage, completely
   * preventing rapid walk<->run oscillation and violent FP-arms jitter!
   */
  mustReleaseShift: boolean;
}

export interface SprintStaminaStepInput {
  wantsMove: boolean;
  holdingShift: boolean;
  dt: number;
}

export const SPRINT_STAMINA_CONFIG = {
  max: 100,
  drainPerSec: 28,
  recoverMovePerSec: 14,
  recoverIdlePerSec: 22,
  /** Minimum stamina required after exhaustion (once Shift is released) before sprinting again. */
  recoverThreshold: 28,
} as const;

export function createInitialSprintStaminaState(): SprintStaminaState {
  return {
    stamina: SPRINT_STAMINA_CONFIG.max,
    exhausted: false,
    mustReleaseShift: false,
  };
}

/**
 * Pure deterministic sprint stamina & exhaustion latch stepper.
 * Eliminates the old 0.5..1.0 dead-zone oscillation that rapidly flipped `isSprinting`
 * every 2 frames when holding Shift at 0 stamina.
 */
export function stepSprintStamina(
  state: SprintStaminaState,
  input: SprintStaminaStepInput
): { state: SprintStaminaState; isSprinting: boolean } {
  const dt = Number.isFinite(input.dt) && input.dt > 0 ? Math.min(0.2, input.dt) : 0;
  let stamina = Number.isFinite(state.stamina)
    ? Math.max(0, Math.min(SPRINT_STAMINA_CONFIG.max, state.stamina))
    : SPRINT_STAMINA_CONFIG.max;
  let exhausted = Boolean(state.exhausted);
  let mustReleaseShift = Boolean(state.mustReleaseShift);

  if (!input.holdingShift) {
    mustReleaseShift = false;
  }

  if (exhausted && !mustReleaseShift && stamina >= SPRINT_STAMINA_CONFIG.recoverThreshold) {
    exhausted = false;
  }

  const canSprint =
    input.wantsMove &&
    input.holdingShift &&
    !exhausted &&
    !mustReleaseShift &&
    stamina > 0;

  if (canSprint) {
    stamina = Math.max(0, stamina - SPRINT_STAMINA_CONFIG.drainPerSec * dt);
    if (stamina <= 0.5) {
      stamina = 0;
      exhausted = true;
      mustReleaseShift = true;
    }
    return {
      state: { stamina, exhausted, mustReleaseShift },
      isSprinting: !exhausted,
    };
  }

  const recoverRate = input.wantsMove
    ? SPRINT_STAMINA_CONFIG.recoverMovePerSec
    : SPRINT_STAMINA_CONFIG.recoverIdlePerSec;
  stamina = Math.min(SPRINT_STAMINA_CONFIG.max, stamina + recoverRate * dt);
  if (exhausted && !mustReleaseShift && stamina >= SPRINT_STAMINA_CONFIG.recoverThreshold) {
    exhausted = false;
  }

  return {
    state: { stamina, exhausted, mustReleaseShift },
    isSprinting: false,
  };
}

export function createInitialFpArmsQueueState(): FpArmsActionQueueState {
  return {
    activeOneShot: null,
    lastHandledSeq: 0,
  };
}

/** Selects the base locomotion loop clip from movement and sprint state. */
export function resolveFpLocomotionClip(input: {
  isStationary: boolean;
  isSprinting: boolean;
}): FpArmsLocomotionClip {
  if (input.isStationary) return 'idle';
  return input.isSprinting ? 'run' : 'walk';
}

/** Hides FP arms during wardrobe hide, fire-door cutscenes, and lethal/prologue scares. */
export function computeFpArmsVisibility(input: FpArmsVisibilityInput): boolean {
  return !(
    input.hidingWardrobe ||
    input.doorFxActive ||
    input.isPrologueJumpScare ||
    input.isDeathScare
  );
}

/**
 * Computes subtle camera-space viewmodel offset layered cleanly on top of the baked
 * skeletal animation (stays well within camera near-plane 0.08m and PLAYER_RADIUS 0.34m).
 */
export function computeFpArmsCameraOffset(input: FpArmsCameraOffsetInput): {
  x: number;
  y: number;
  z: number;
} {
  const swayScale = input.reducedMotion ? 0 : 0.35;
  const offRelaxDrop = input.flashEffectivelyOn ? 0 : -0.014;
  return {
    x: Number((input.swayRight * swayScale).toFixed(4)),
    y: Number((input.swayUp * swayScale + offRelaxDrop).toFixed(4)),
    z: 0,
  };
}

/**
 * Resolves whether a new discrete one-shot FP action should fire on this frame.
 * Supports both React-layer discrete events (`sign`/`knock`/`pull_breaker`) and
 * engine-local flashlight rising-edge triggers (`flashlight_on`).
 */
export function stepFpArmsActionQueue(
  state: FpArmsActionQueueState,
  input: {
    incomingEvent: FpArmsActionEvent | null;
    justTurnedFlashlightOn: boolean;
    oneShotFinished: boolean;
  }
): {
  state: FpArmsActionQueueState;
  triggerAction: FpArmsOneShotAction | null;
} {
  let activeOneShot = input.oneShotFinished ? null : state.activeOneShot;
  let lastHandledSeq = state.lastHandledSeq;
  let triggerAction: FpArmsOneShotAction | null = null;

  if (input.incomingEvent && input.incomingEvent.seq > lastHandledSeq) {
    lastHandledSeq = input.incomingEvent.seq;
    activeOneShot = input.incomingEvent.action;
    triggerAction = input.incomingEvent.action;
  } else if (input.justTurnedFlashlightOn && activeOneShot === null) {
    activeOneShot = 'flashlight_on';
    triggerAction = 'flashlight_on';
  }

  return {
    state: { activeOneShot, lastHandledSeq },
    triggerAction,
  };
}
