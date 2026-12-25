/**
 * 联机版 1999 幸福里大沙盘：纯第一人称相机引擎（纯 TS，零 React / 零 Three.js）
 * --------------------------------------------------------------------------
 * - 开局 1.2s 简短睁眼微俯抬头入场（fp_intro），随后即刻进入自由操控（fp_active）
 * - 眼高 1.65m，支持 360° 偏航 yaw 与 [-1.38, 1.38] rad（约 ±79°）俯仰 pitch
 * - 走路/疾跑真实呼吸步伐起伏（headBob）、受惊/技能微震动衰减
 * - 提供 localInputToWorldXZ 将 WASD 本地输入按当前 yaw 精确转换为世界坐标移动向量
 */

export type MpCameraMode = 'fp_intro' | 'fp_active';

export const MP_CAMERA_CONSTANTS = {
  /** 第一人称眼高 (m) */
  FP_EYE_Y: 1.65,
  /** 第一人称标准垂直 FOV (°) */
  FP_FOV: 68,
  /** 睁眼入场初始 FOV (°) */
  INTRO_START_FOV: 75,
  /** 睁眼入场持续时长 (s) */
  INTRO_DURATION_SEC: 1.2,
  /** 兼容旧引用的常量别名 */
  ASCEND_DURATION_SEC: 1.2,
  /** 最小/最大俯仰角 (rad, 约 ±79°) */
  MIN_PITCH_RAD: -1.38,
  MAX_PITCH_RAD: 1.38,
  /** 前视目标距离 (m) */
  FP_LOOK_DISTANCE: 10.0,
  /** 位置跟随平滑系数 (1/s) */
  FOLLOW_DAMPING: 18.0,
  /** 震动自然衰减速度 (1/s) */
  SHAKE_DECAY: 3.6,
  /** 最大单次屏幕震动强度 */
  MAX_SHAKE_INTENSITY: 1.2,
} as const;

export interface MpCameraState {
  mode: MpCameraMode;
  introElapsedSec: number;
  introProgress: number;
  hasStartedIntro: boolean;
  followX: number;
  followZ: number;
  yaw: number;
  pitch: number;
  bobPhase: number;
  bobAmplitude: number;
  shakeIntensity: number;
  clockSec: number;
}

export interface MpCameraStepInput {
  dt: number;
  targetX: number;
  targetZ: number;
  targetYaw?: number;
  targetPitch?: number;
  /** 水平移动速度归一化 0..1+（用于驱动 headBob 步态起伏） */
  moveSpeedRatio?: number;
  sprinting?: boolean;
  skipIntro?: boolean;
}

export interface MpCameraPose {
  mode: MpCameraMode;
  introProgress: number;
  posX: number;
  posY: number;
  posZ: number;
  lookAtX: number;
  lookAtY: number;
  lookAtZ: number;
  yaw: number;
  pitch: number;
  pitchDeg: number;
  fov: number;
  bobOffsetX: number;
  bobOffsetY: number;
  shakeOffsetX: number;
  shakeOffsetY: number;
  shakeOffsetZ: number;
}

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return v < min ? min : v > max ? max : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function smoothstep01(t: number): number {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}

export function easeInOutCubic(t: number): number {
  const x = clamp(t, 0, 1);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

export function clampFpPitch(pitch: number): number {
  return clamp(pitch, MP_CAMERA_CONSTANTS.MIN_PITCH_RAD, MP_CAMERA_CONSTANTS.MAX_PITCH_RAD);
}

export function yawToForwardXZ(yaw: number): { x: number; z: number } {
  return {
    x: -Math.sin(yaw),
    z: -Math.cos(yaw),
  };
}

/**
 * 将第一人称本地输入（forwardInput: W=+1/S=-1, rightInput: D=+1/A=-1）
 * 按当前第一人称 yaw（0 = -Z 北向）转换为归一化世界坐标移动向量。
 */
export function localInputToWorldXZ(
  forwardInput: number,
  rightInput: number,
  yaw: number
): { moveX: number; moveZ: number } {
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  const rx = Math.cos(yaw);
  const rz = -Math.sin(yaw);

  let mx = fx * forwardInput + rx * rightInput;
  let mz = fz * forwardInput + rz * rightInput;
  const len = Math.hypot(mx, mz);
  if (len > 1) {
    mx /= len;
    mz /= len;
  }
  return { moveX: mx, moveZ: mz };
}

export function computeAimYawFromWorldPoint(
  playerX: number,
  playerZ: number,
  hitX: number,
  hitZ: number
): number {
  const dx = hitX - playerX;
  const dz = hitZ - playerZ;
  if (dx * dx + dz * dz < 1e-6) return 0;
  return Math.atan2(-dx, -dz);
}

export function createMpCameraState(
  initialX = 0,
  initialZ = 0,
  initialYaw = 0,
  initialPitch = 0
): MpCameraState {
  return {
    mode: 'fp_intro',
    introElapsedSec: 0,
    introProgress: 0,
    hasStartedIntro: false,
    followX: initialX,
    followZ: initialZ,
    yaw: initialYaw,
    pitch: clampFpPitch(initialPitch),
    bobPhase: 0,
    bobAmplitude: 0,
    shakeIntensity: 0,
    clockSec: 0,
  };
}

export function startMpCameraIntro(state: MpCameraState, initialYaw?: number): void {
  if (state.hasStartedIntro) return;
  state.hasStartedIntro = true;
  state.introElapsedSec = 0;
  state.introProgress = 0;
  state.mode = 'fp_intro';
  if (typeof initialYaw === 'number' && Number.isFinite(initialYaw)) {
    state.yaw = initialYaw;
  }
}

export function snapMpCameraToActive(
  state: MpCameraState,
  targetX: number,
  targetZ: number
): void {
  state.hasStartedIntro = true;
  state.introElapsedSec = MP_CAMERA_CONSTANTS.INTRO_DURATION_SEC;
  state.introProgress = 1;
  state.mode = 'fp_active';
  state.followX = targetX;
  state.followZ = targetZ;
}

/** 过渡期兼容别名 */
export const startMpCameraAscend = startMpCameraIntro;
/** 过渡期兼容别名 */
export const snapMpCameraToTopdown = snapMpCameraToActive;

export function resetMpCameraState(
  state: MpCameraState,
  initialX = 0,
  initialZ = 0,
  initialYaw = 0
): void {
  state.mode = 'fp_intro';
  state.introElapsedSec = 0;
  state.introProgress = 0;
  state.hasStartedIntro = false;
  state.followX = initialX;
  state.followZ = initialZ;
  state.yaw = initialYaw;
  state.pitch = 0;
  state.bobPhase = 0;
  state.bobAmplitude = 0;
  state.shakeIntensity = 0;
  state.clockSec = 0;
}

export function addMpCameraShake(state: MpCameraState, intensity: number): void {
  if (!Number.isFinite(intensity) || intensity <= 0) return;
  state.shakeIntensity = Math.min(
    MP_CAMERA_CONSTANTS.MAX_SHAKE_INTENSITY,
    Math.max(state.shakeIntensity, state.shakeIntensity * 0.45 + intensity)
  );
}

export function createMpCameraPose(): MpCameraPose {
  return {
    mode: 'fp_intro',
    introProgress: 0,
    posX: 0,
    posY: MP_CAMERA_CONSTANTS.FP_EYE_Y,
    posZ: 0,
    lookAtX: 0,
    lookAtY: MP_CAMERA_CONSTANTS.FP_EYE_Y,
    lookAtZ: -MP_CAMERA_CONSTANTS.FP_LOOK_DISTANCE,
    yaw: 0,
    pitch: 0,
    pitchDeg: 0,
    fov: MP_CAMERA_CONSTANTS.FP_FOV,
    bobOffsetX: 0,
    bobOffsetY: 0,
    shakeOffsetX: 0,
    shakeOffsetY: 0,
    shakeOffsetZ: 0,
  };
}

export function updateMpCamera(
  state: MpCameraState,
  input: MpCameraStepInput,
  out: MpCameraPose = createMpCameraPose()
): MpCameraPose {
  const dt = clamp(input.dt, 0, 0.1);
  state.clockSec += dt;

  if (input.skipIntro) {
    snapMpCameraToActive(state, input.targetX, input.targetZ);
  } else if (state.hasStartedIntro && state.mode === 'fp_intro') {
    state.introElapsedSec = Math.min(
      MP_CAMERA_CONSTANTS.INTRO_DURATION_SEC,
      state.introElapsedSec + dt
    );
    state.introProgress = clamp(
      state.introElapsedSec / MP_CAMERA_CONSTANTS.INTRO_DURATION_SEC,
      0,
      1
    );
    if (state.introElapsedSec >= MP_CAMERA_CONSTANTS.INTRO_DURATION_SEC) {
      state.mode = 'fp_active';
    }
  }

  if (typeof input.targetYaw === 'number' && Number.isFinite(input.targetYaw)) {
    state.yaw = input.targetYaw;
  }
  if (typeof input.targetPitch === 'number' && Number.isFinite(input.targetPitch)) {
    state.pitch = clampFpPitch(input.targetPitch);
  }

  // Smooth horizontal follow to absorb 20Hz snapshot jitter
  const followAlpha = 1 - Math.exp(-MP_CAMERA_CONSTANTS.FOLLOW_DAMPING * dt);
  state.followX = lerp(state.followX, input.targetX, followAlpha);
  state.followZ = lerp(state.followZ, input.targetZ, followAlpha);

  // Subtle idle breathing + crisp walk/sprint head-bob
  const speedRatio = clamp(input.moveSpeedRatio ?? 0, 0, 1.5);
  const targetBobAmp = speedRatio > 0.08 ? Math.min(1, speedRatio) * (input.sprinting ? 1.28 : 1.0) : 0;
  const ampAlpha = 1 - Math.exp(-10 * dt);
  state.bobAmplitude = lerp(state.bobAmplitude, targetBobAmp, ampAlpha);
  const bobFreq = input.sprinting ? 12.2 : 8.6;
  state.bobPhase += dt * (speedRatio > 0.08 ? bobFreq : 1.8);

  const idleBreathY = Math.sin(state.clockSec * 1.65) * 0.012;
  const bobOffsetY = idleBreathY + Math.sin(state.bobPhase) * 0.048 * state.bobAmplitude;
  const bobOffsetX = Math.cos(state.bobPhase * 0.5) * 0.022 * state.bobAmplitude;

  // Camera shake decay
  let shakeOffsetX = 0;
  let shakeOffsetY = 0;
  let shakeOffsetZ = 0;
  if (state.shakeIntensity > 0.0005) {
    const s = state.shakeIntensity * state.shakeIntensity * 0.14;
    const t = state.clockSec;
    shakeOffsetX = (Math.sin(t * 53.3) * 0.6 + Math.cos(t * 89.1) * 0.4) * s;
    shakeOffsetY = (Math.sin(t * 67.7 + 1.1) * 0.55 + Math.cos(t * 37.9) * 0.45) * s * 0.7;
    shakeOffsetZ = (Math.cos(t * 49.9 + 0.4) * 0.6 + Math.sin(t * 73.2) * 0.4) * s;
    state.shakeIntensity = Math.max(
      0,
      state.shakeIntensity * Math.exp(-MP_CAMERA_CONSTANTS.SHAKE_DECAY * dt)
    );
    if (state.shakeIntensity < 0.001) {
      state.shakeIntensity = 0;
    }
  } else {
    state.shakeIntensity = 0;
  }

  // Brief waking-up tilt during 1.2s fp_intro
  const easedIntro = state.mode === 'fp_active' ? 1 : smoothstep01(state.introProgress);
  const introPitchOffset = (1 - easedIntro) * -0.22;
  const effectivePitch = clampFpPitch(state.pitch + introPitchOffset);
  const fov = lerp(MP_CAMERA_CONSTANTS.INTRO_START_FOV, MP_CAMERA_CONSTANTS.FP_FOV, easedIntro);

  const cosPitch = Math.cos(effectivePitch);
  const dirX = -Math.sin(state.yaw) * cosPitch;
  const dirY = Math.sin(effectivePitch);
  const dirZ = -Math.cos(state.yaw) * cosPitch;

  const rightX = Math.cos(state.yaw);
  const rightZ = -Math.sin(state.yaw);

  const posX = state.followX + rightX * bobOffsetX + shakeOffsetX;
  const posY = MP_CAMERA_CONSTANTS.FP_EYE_Y + bobOffsetY + shakeOffsetY;
  const posZ = state.followZ + rightZ * bobOffsetX + shakeOffsetZ;

  out.mode = state.mode;
  out.introProgress = state.introProgress;
  out.posX = posX;
  out.posY = posY;
  out.posZ = posZ;
  out.lookAtX = posX + dirX * MP_CAMERA_CONSTANTS.FP_LOOK_DISTANCE;
  out.lookAtY = posY + dirY * MP_CAMERA_CONSTANTS.FP_LOOK_DISTANCE;
  out.lookAtZ = posZ + dirZ * MP_CAMERA_CONSTANTS.FP_LOOK_DISTANCE;
  out.yaw = state.yaw;
  out.pitch = effectivePitch;
  out.pitchDeg = (effectivePitch * 180) / Math.PI;
  out.fov = fov;
  out.bobOffsetX = bobOffsetX;
  out.bobOffsetY = bobOffsetY;
  out.shakeOffsetX = shakeOffsetX;
  out.shakeOffsetY = shakeOffsetY;
  out.shakeOffsetZ = shakeOffsetZ;

  return out;
}
