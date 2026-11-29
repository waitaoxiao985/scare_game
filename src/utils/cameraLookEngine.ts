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
  minPitch: -0.38,
  maxPitch: 0.34,
  maxRawPixelJumpPointerLock: 180,
  maxRawPixelJumpDrag: 220,
  relativeSpikeMinPx: 95,
  relativeSpikeMultiplier: 5.5,
  maxStepYawRad: 0.22,
  maxStepPitchRad: 0.16,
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

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.max(min, Math.min(max, v));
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

  const deltaYaw = clamp(
    -movementX * config.pointerLockSensitivityYaw,
    -config.maxStepYawRad,
    config.maxStepYawRad
  );
  const deltaPitch = clamp(
    -movementY * config.pointerLockSensitivityPitch,
    -config.maxStepPitchRad,
    config.maxStepPitchRad
  );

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

  const deltaYaw = clamp(-dx * config.dragSensitivityYaw, -config.maxStepYawRad, config.maxStepYawRad);
  const deltaPitch = clamp(
    -dy * config.dragSensitivityPitch,
    -config.maxStepPitchRad,
    config.maxStepPitchRad
  );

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
