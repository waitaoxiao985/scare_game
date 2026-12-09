export type FpLegsLocomotionClip = 'idle' | 'walk' | 'run';
export type FpLegsOneShotAction = 'stomp';
export type FpLegsClipName = FpLegsLocomotionClip | FpLegsOneShotAction;

export const FP_LEGS_REQUIRED_CLIPS: readonly FpLegsClipName[] = [
  'idle',
  'walk',
  'run',
  'stomp',
] as const;

export const FP_LEGS_TURN_DEADZONE_RAD = 0.663;
export const FP_LEGS_BACK_OFFSET_M = 0.2;
export const FP_LEGS_WALK_BASE_SPEED = 2.65;
export const FP_LEGS_RUN_BASE_SPEED = 4.1;
export const FP_LEGS_FWD_STRAFE_MAX_YAW_RAD = 0.96;
export const FP_LEGS_BACK_STRAFE_MAX_YAW_RAD = 0.65;
export const FP_LEGS_BACKWARD_SPEED_THRESHOLD = -0.25;

const TWO_PI = Math.PI * 2;
const DEADZONE_EPS = 1e-9;
const STATIONARY_SPEED_EPS = 0.05;
const TURN_IN_PLACE_RATE_NORMAL = 10.0;
const TURN_IN_PLACE_RATE_REDUCED = 4.5;
const TURN_IN_PLACE_MIN_SPEED_NORMAL = 0.45;
const TURN_IN_PLACE_MIN_SPEED_REDUCED = 0.2;
const TURN_IN_PLACE_TIME_SCALE_NORMAL = 0.45;
const TURN_IN_PLACE_TIME_SCALE_REDUCED = 0.32;
const MOVE_YAW_RATE_NORMAL = 13.0;
const MOVE_YAW_RATE_REDUCED = 7.5;
const FORWARD_TIME_SCALE_MIN = 0.55;
const FORWARD_TIME_SCALE_MAX = 1.35;
const BACKWARD_TIME_SCALE_MIN = 0.55;
const BACKWARD_TIME_SCALE_MAX = 1.25;

export interface FpLegsVisibilityInput {
  hidingWardrobe: boolean;
  doorFxActive: boolean;
  isPrologueJumpScare: boolean;
  isDeathScare: boolean;
}

export interface FpLegsKinematicsState {
  bodyYaw: number;
  lastStompTimestamp: number;
  isTurningInPlace: boolean;
}

export interface FpLegsStepInput {
  cameraYaw: number;
  vx: number;
  vz: number;
  isStationary: boolean;
  isSprinting: boolean;
  stompTimestamp: number;
  dt: number;
  reducedMotion: boolean;
}

export interface FpLegsStepOutput {
  state: FpLegsKinematicsState;
  bodyYaw: number;
  locomotionClip: FpLegsLocomotionClip;
  locomotionTimeScale: number;
  triggerStomp: boolean;
  backOffsetX: number;
  backOffsetZ: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function normalizeAngleDelta(delta: number): number {
  if (!Number.isFinite(delta)) return 0;
  if (delta > -Math.PI && delta <= Math.PI) {
    return delta === 0 ? 0 : delta;
  }
  let wrapped = (delta + Math.PI) % TWO_PI;
  if (wrapped <= 0) {
    wrapped += TWO_PI;
  }
  const normalized = wrapped - Math.PI;
  if (normalized <= -Math.PI) return Math.PI;
  return normalized === 0 ? 0 : normalized;
}

export function createInitialFpLegsState(
  initialYaw: number,
  initialStompTimestamp = 0,
): FpLegsKinematicsState {
  return {
    bodyYaw: normalizeAngleDelta(initialYaw),
    lastStompTimestamp: Number.isFinite(initialStompTimestamp) ? initialStompTimestamp : 0,
    isTurningInPlace: false,
  };
}

export function computeFpLegsVisibility(input: FpLegsVisibilityInput): boolean {
  return !(
    input.hidingWardrobe ||
    input.doorFxActive ||
    input.isPrologueJumpScare ||
    input.isDeathScare
  );
}

export function stepFpLegsKinematics(
  state: FpLegsKinematicsState,
  input: FpLegsStepInput,
): FpLegsStepOutput {
  const safeDt = Number.isFinite(input.dt) && input.dt > 0 ? input.dt : 0;
  const cameraYaw = normalizeAngleDelta(input.cameraYaw);
  const currentBodyYaw = normalizeAngleDelta(state.bodyYaw);
  const vx = Number.isFinite(input.vx) ? input.vx : 0;
  const vz = Number.isFinite(input.vz) ? input.vz : 0;
  const planarSpeed = Math.hypot(vx, vz);

  const triggerStomp =
    Number.isFinite(input.stompTimestamp) && input.stompTimestamp > state.lastStompTimestamp;
  const nextLastStompTimestamp = triggerStomp ? input.stompTimestamp : state.lastStompTimestamp;

  let nextBodyYaw = currentBodyYaw;
  let isTurningInPlace = false;
  let locomotionClip: FpLegsLocomotionClip = 'idle';
  let locomotionTimeScale = 1;

  const effectivelyStationary = input.isStationary || planarSpeed < STATIONARY_SPEED_EPS;

  if (effectivelyStationary) {
    const diff = normalizeAngleDelta(cameraYaw - currentBodyYaw);
    const absDiff = Math.abs(diff);

    if (absDiff > FP_LEGS_TURN_DEADZONE_RAD + DEADZONE_EPS) {
      isTurningInPlace = true;
      locomotionClip = 'walk';
      locomotionTimeScale = input.reducedMotion
        ? TURN_IN_PLACE_TIME_SCALE_REDUCED
        : TURN_IN_PLACE_TIME_SCALE_NORMAL;

      if (safeDt > 0) {
        const excess = absDiff - FP_LEGS_TURN_DEADZONE_RAD;
        const rate = input.reducedMotion
          ? TURN_IN_PLACE_RATE_REDUCED
          : TURN_IN_PLACE_RATE_NORMAL;
        const minSpeed = input.reducedMotion
          ? TURN_IN_PLACE_MIN_SPEED_REDUCED
          : TURN_IN_PLACE_MIN_SPEED_NORMAL;
        const alpha = 1 - Math.exp(-rate * safeDt);
        const stepAngle = Math.min(excess, excess * alpha + minSpeed * safeDt);
        const sign = diff >= 0 ? 1 : -1;
        nextBodyYaw = normalizeAngleDelta(currentBodyYaw + sign * stepAngle);
      }
    }
  } else {
    // Camera basis in Three.js Y-up right-handed coords (yaw=0 faces -Z)
    const fwdX = -Math.sin(cameraYaw);
    const fwdZ = -Math.cos(cameraYaw);
    const rightX = Math.cos(cameraYaw);
    const rightZ = -Math.sin(cameraYaw);

    const fwdSpeed = vx * fwdX + vz * fwdZ;
    const strafeSpeed = vx * rightX + vz * rightZ;

    let yawOffset = 0;
    if (fwdSpeed < FP_LEGS_BACKWARD_SPEED_THRESHOLD) {
      // Backward / diagonal-backward: keep toes roughly facing forward with slight counter-angle
      const rawOffset = Math.atan2(strafeSpeed, -fwdSpeed);
      yawOffset = clamp(rawOffset, -FP_LEGS_BACK_STRAFE_MAX_YAW_RAD, FP_LEGS_BACK_STRAFE_MAX_YAW_RAD);
      locomotionClip = 'walk';
      locomotionTimeScale = -clamp(
        planarSpeed / FP_LEGS_WALK_BASE_SPEED,
        BACKWARD_TIME_SCALE_MIN,
        BACKWARD_TIME_SCALE_MAX,
      );
    } else {
      // Forward / diagonal-forward / lateral strafe
      const rawOffset = Math.atan2(-strafeSpeed, Math.max(fwdSpeed, 0));
      yawOffset = clamp(rawOffset, -FP_LEGS_FWD_STRAFE_MAX_YAW_RAD, FP_LEGS_FWD_STRAFE_MAX_YAW_RAD);
      locomotionClip = input.isSprinting ? 'run' : 'walk';
      const baseSpeed = input.isSprinting ? FP_LEGS_RUN_BASE_SPEED : FP_LEGS_WALK_BASE_SPEED;
      locomotionTimeScale = clamp(
        planarSpeed / baseSpeed,
        FORWARD_TIME_SCALE_MIN,
        FORWARD_TIME_SCALE_MAX,
      );
    }

    const targetYaw = normalizeAngleDelta(cameraYaw + yawOffset);
    if (safeDt > 0) {
      const yawDelta = normalizeAngleDelta(targetYaw - currentBodyYaw);
      const followRate = input.reducedMotion ? MOVE_YAW_RATE_REDUCED : MOVE_YAW_RATE_NORMAL;
      const alpha = 1 - Math.exp(-followRate * safeDt);
      nextBodyYaw = normalizeAngleDelta(currentBodyYaw + yawDelta * alpha);
    }
  }

  // Lower body shifts behind the camera eye line: camera faces (-sin, -cos), so behind is (+sin, +cos)
  const backOffsetX = Math.sin(cameraYaw) * FP_LEGS_BACK_OFFSET_M;
  const backOffsetZ = Math.cos(cameraYaw) * FP_LEGS_BACK_OFFSET_M;

  const nextState: FpLegsKinematicsState = {
    bodyYaw: nextBodyYaw,
    lastStompTimestamp: nextLastStompTimestamp,
    isTurningInPlace,
  };

  return {
    state: nextState,
    bodyYaw: nextBodyYaw,
    locomotionClip,
    locomotionTimeScale,
    triggerStomp,
    backOffsetX,
    backOffsetZ,
  };
}
