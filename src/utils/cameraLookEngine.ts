export interface CameraLookConfig {
  pointerLockSensitivityYaw: number;
  pointerLockSensitivityPitch: number;
  dragSensitivityYaw: number;
  dragSensitivityPitch: number;
  minPitch: number;
  maxPitch: number;
  /** Single-event raw pixel threshold in pointer lock above which Chromium cursor-warp spikes are rejected. */
  maxRawPixelJumpPointerLock: number;
  /** Single-event raw pixel threshold in drag mode above which iframe re-entry teleports are rejected. */
  maxRawPixelJumpDrag: number;
  /** Relative sudden-jump threshold to catch mid-size Chromium warp spikes (~100-180px) during slow sweeps. */
  relativeSpikeMinPx: number;
  relativeSpikeMultiplier: number;
  /** Hard safety cap per single pointer event so no mouse packet can ever snap 90-180 degrees. */
  maxStepYawRad: number;
  maxStepPitchRad: number;
  /** Grace window right after acquiring pointer lock to ignore Chromium's initial center-warp event. */
  pointerLockSettleMs: number;
  pointerLockIgnoreInitialEvents: number;
}

export const CAMERA_LOOK_CONFIG: CameraLookConfig = {
  pointerLockSensitivityYaw: 0.0024,
  pointerLockSensitivityPitch: 0.002,
  dragSensitivityYaw: 0.0044,
  dragSensitivityPitch: 0.0034,
  // Full first-person vertical range (±89°, ~±1.553 rad) so the player can look
  // straight down at their feet / floor clues or straight up at the ceiling without
  // crossing ±90° and inverting horizontal look.
  minPitch: -1.553,
  maxPitch: 1.553,
  maxRawPixelJumpPointerLock: 240,
  maxRawPixelJumpDrag: 260,
  relativeSpikeMinPx: 115,
  relativeSpikeMultiplier: 5.5,
  maxStepYawRad: 0.65,
  maxStepPitchRad: 0.48,
  pointerLockSettleMs: 85,
  pointerLockIgnoreInitialEvents: 2,
};

export interface PointerLockFilterState {
  lockAcquiredAtMs: number;
  remainingIgnoredEvents: number;
  recentAvgAbsX: number;
  recentAvgAbsY: number;
  lastEventMs: number;
}

export interface SanitizedLookDelta {
  deltaYaw: number;
  deltaPitch: number;
  rejectedSpike: boolean;
}

export interface SanitizedDragResult extends SanitizedLookDelta {
  shouldCancelDrag: boolean;
  ignorePointer: boolean;
  nextLastX: number;
  nextLastY: number;
}

/**
 * Optional mouse-feel shaping applied to raw relative movement before it is
 * converted into a camera rotation. All values default to "off" (linear response)
 * so the historical feel is preserved unless the player opts in.
 */
export interface LookDynamicsOptions {
  /** Radial dead zone in raw mouse pixels (0..4); movement below it is ignored. */
  deadzonePx: number;
  /** Exponential smoothing factor (0..0.9); 0 = raw, higher = more damped. */
  smoothing: number;
  /** Speed-dependent gain (0..1); 0 = linear, 1 = up to 2x on fast flicks. */
  acceleration: number;
}

export interface LookDynamicsState {
  smoothX: number;
  smoothY: number;
}

export const DEFAULT_LOOK_DYNAMICS_OPTIONS: LookDynamicsOptions = {
  deadzonePx: 0,
  smoothing: 0,
  acceleration: 0,
};

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.max(min, Math.min(max, v));
}

export function createLookDynamicsState(): LookDynamicsState {
  return { smoothX: 0, smoothY: 0 };
}

/**
 * Shapes raw relative mouse movement with an optional radial dead zone,
 * exponential smoothing and speed-dependent acceleration gain.
 * Pure function: keep the caller's filter state in plain variables (never React state).
 */
export function applyLookDynamics(
  rawX: number,
  rawY: number,
  state: LookDynamicsState,
  options: LookDynamicsOptions = DEFAULT_LOOK_DYNAMICS_OPTIONS
): { state: LookDynamicsState; dx: number; dy: number } {
  const deadzone = clamp(options.deadzonePx, 0, 6);
  const smoothing = clamp(options.smoothing, 0, 0.9);
  const acceleration = clamp(options.acceleration, 0, 1);

  let x = Number.isFinite(rawX) ? rawX : 0;
  let y = Number.isFinite(rawY) ? rawY : 0;

  const magnitude = Math.hypot(x, y);
  if (magnitude <= deadzone) {
    x = 0;
    y = 0;
  } else {
    const scale = (magnitude - deadzone) / magnitude;
    x *= scale;
    y *= scale;
  }

  const alpha = 1 - smoothing;
  const prevX = Number.isFinite(state.smoothX) ? state.smoothX : 0;
  const prevY = Number.isFinite(state.smoothY) ? state.smoothY : 0;
  const smoothX = prevX + (x - prevX) * alpha;
  const smoothY = prevY + (y - prevY) * alpha;

  // Speed-dependent gain: stays 1x for slow precise aiming, grows up to 2x on fast flicks.
  const speed = Math.hypot(smoothX, smoothY);
  const gain = 1 + acceleration * Math.min(speed / 36, 1);

  return { state: { smoothX, smoothY }, dx: smoothX * gain, dy: smoothY * gain };
}

/** Converts raw pointer-lock pixels into a clamped look delta (before user sensitivity). */
export function computePointerLookDelta(
  movementX: number,
  movementY: number,
  config: CameraLookConfig = CAMERA_LOOK_CONFIG
): { deltaYaw: number; deltaPitch: number } {
  return {
    deltaYaw: clamp(
      -movementX * config.pointerLockSensitivityYaw,
      -config.maxStepYawRad,
      config.maxStepYawRad
    ),
    deltaPitch: clamp(
      -movementY * config.pointerLockSensitivityPitch,
      -config.maxStepPitchRad,
      config.maxStepPitchRad
    ),
  };
}

/** Converts raw drag pixels into a clamped look delta (before user sensitivity). */
export function computeDragLookDelta(
  dx: number,
  dy: number,
  config: CameraLookConfig = CAMERA_LOOK_CONFIG
): { deltaYaw: number; deltaPitch: number } {
  return {
    deltaYaw: clamp(-dx * config.dragSensitivityYaw, -config.maxStepYawRad, config.maxStepYawRad),
    deltaPitch: clamp(-dy * config.dragSensitivityPitch, -config.maxStepPitchRad, config.maxStepPitchRad),
  };
}



export function createPointerLockFilterState(nowMs = 0): PointerLockFilterState {
  return {
    lockAcquiredAtMs: nowMs,
    remainingIgnoredEvents: CAMERA_LOOK_CONFIG.pointerLockIgnoreInitialEvents,
    recentAvgAbsX: 0,
    recentAvgAbsY: 0,
    lastEventMs: nowMs,
  };
}

/**
 * Filters raw Pointer Lock `movementX/movementY` events to eliminate the notorious Chromium / iframe
 * OS-cursor-recenter warp spike that causes spontaneous ~180° camera flips on mouse movement.
 */
export function sanitizePointerLockMove(
  state: PointerLockFilterState,
  movementX: number,
  movementY: number,
  nowMs: number,
  config: CameraLookConfig = CAMERA_LOOK_CONFIG
): { state: PointerLockFilterState; result: SanitizedLookDelta } {
  const next: PointerLockFilterState = { ...state };

  if (!Number.isFinite(movementX) || !Number.isFinite(movementY)) {
    return { state: next, result: { deltaYaw: 0, deltaPitch: 0, rejectedSpike: true } };
  }

  // Discard Chromium's initial center-warp events right after pointerlockchange
  if (next.remainingIgnoredEvents > 0 || nowMs - next.lockAcquiredAtMs < config.pointerLockSettleMs) {
    next.remainingIgnoredEvents = Math.max(0, next.remainingIgnoredEvents - 1);
    next.lastEventMs = nowMs;
    return { state: next, result: { deltaYaw: 0, deltaPitch: 0, rejectedSpike: true } };
  }

  const absX = Math.abs(movementX);
  const absY = Math.abs(movementY);

  // Decay running average after pauses (>180ms without movement)
  if (nowMs - next.lastEventMs > 180) {
    next.recentAvgAbsX = 0;
    next.recentAvgAbsY = 0;
  }
  next.lastEventMs = nowMs;

  // Reject impossible single-packet cursor teleports (e.g. ±600..1400px Chromium re-center warp)
  const exceedsAbsoluteCap =
    absX > config.maxRawPixelJumpPointerLock || absY > config.maxRawPixelJumpPointerLock;
  // Also catch sudden mid-size OS cursor warps during steady/slow mouse movement
  const exceedsRelativeSpikeX =
    absX > config.relativeSpikeMinPx &&
    absX > next.recentAvgAbsX * config.relativeSpikeMultiplier + 70;
  const exceedsRelativeSpikeY =
    absY > config.relativeSpikeMinPx &&
    absY > next.recentAvgAbsY * config.relativeSpikeMultiplier + 70;

  if (exceedsAbsoluteCap || exceedsRelativeSpikeX || exceedsRelativeSpikeY) {
    return { state: next, result: { deltaYaw: 0, deltaPitch: 0, rejectedSpike: true } };
  }

  // Update smooth baseline velocity with valid human mouse packets
  next.recentAvgAbsX = next.recentAvgAbsX * 0.65 + absX * 0.35;
  next.recentAvgAbsY = next.recentAvgAbsY * 0.65 + absY * 0.35;

  const { deltaYaw, deltaPitch } = computePointerLookDelta(movementX, movementY, config);

  return { state: next, result: { deltaYaw, deltaPitch, rejectedSpike: false } };
}

/**
 * Sanitizes pointer-drag movement to prevent stuck-drag 180° flips when releasing outside an iframe,
 * stray multi-pointer jumps, or sudden clientX/clientY coordinate teleports.
 */
export function sanitizePointerDragMove(
  clientX: number,
  clientY: number,
  lastX: number,
  lastY: number,
  buttons: number,
  pointerId: number,
  activePointerId: number | null,
  config: CameraLookConfig = CAMERA_LOOK_CONFIG
): SanitizedDragResult {
  // Ignore stray secondary touch/pen pointers while primary drag is active
  if (activePointerId !== null && pointerId !== activePointerId) {
    return {
      shouldCancelDrag: false,
      ignorePointer: true,
      deltaYaw: 0,
      deltaPitch: 0,
      rejectedSpike: false,
      nextLastX: lastX,
      nextLastY: lastY,
    };
  }

  // If primary mouse button is no longer pressed (e.g. released outside iframe), immediately cancel drag!
  if ((buttons & 1) === 0) {
    return {
      shouldCancelDrag: true,
      ignorePointer: false,
      deltaYaw: 0,
      deltaPitch: 0,
      rejectedSpike: false,
      nextLastX: clientX,
      nextLastY: clientY,
    };
  }

  if (!Number.isFinite(clientX) || !Number.isFinite(clientY) || !Number.isFinite(lastX) || !Number.isFinite(lastY)) {
    return {
      shouldCancelDrag: false,
      ignorePointer: false,
      deltaYaw: 0,
      deltaPitch: 0,
      rejectedSpike: true,
      nextLastX: Number.isFinite(clientX) ? clientX : 0,
      nextLastY: Number.isFinite(clientY) ? clientY : 0,
    };
  }

  const dx = clientX - lastX;
  const dy = clientY - lastY;

  if (Math.abs(dx) > config.maxRawPixelJumpDrag || Math.abs(dy) > config.maxRawPixelJumpDrag) {
    return {
      shouldCancelDrag: false,
      ignorePointer: false,
      deltaYaw: 0,
      deltaPitch: 0,
      rejectedSpike: true,
      nextLastX: clientX,
      nextLastY: clientY,
    };
  }

  const { deltaYaw, deltaPitch } = computeDragLookDelta(dx, dy, config);

  return {
    shouldCancelDrag: false,
    ignorePointer: false,
    deltaYaw,
    deltaPitch,
    rejectedSpike: false,
    nextLastX: clientX,
    nextLastY: clientY,
  };
}

export function applyCameraLookStep(
  targetYaw: number,
  targetPitch: number,
  deltaYaw: number,
  deltaPitch: number,
  config: CameraLookConfig = CAMERA_LOOK_CONFIG
): { targetYaw: number; targetPitch: number } {
  const safeYaw = Number.isFinite(targetYaw) ? targetYaw : 0;
  const safePitch = Number.isFinite(targetPitch) ? targetPitch : 0;
  const safeDYaw = Number.isFinite(deltaYaw) ? deltaYaw : 0;
  const safeDPitch = Number.isFinite(deltaPitch) ? deltaPitch : 0;

  return {
    targetYaw: safeYaw + safeDYaw,
    targetPitch: clamp(safePitch + safeDPitch, config.minPitch, config.maxPitch),
  };
}
