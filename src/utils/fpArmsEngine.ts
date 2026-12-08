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
