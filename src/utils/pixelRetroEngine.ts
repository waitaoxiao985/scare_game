/**
 * 1999 VHS 录像带 540p 清晰像素风底层纯函数引擎（零 DOM / 零 React / 零 Three.js）
 * -------------------------------------------------------------------------------
 * 统一服务于 1F–7F 楼道与暗室录像带桌：
 *   - 垂直分辨率锁定 540p（16:9 精确 960×540），兼顾粗粝复古像素颗粒与中远距中文字清晰可读
 *   - 12–18 级克制复古色阶断层 + 0.74–0.94 4×4 Bayer 有序抖动，暗部有味、字画不糊
 *   - 统一导出共享默认常量，保证楼道与暗室桌面处于同一套清晰像素复古宇宙
 */

/** 540p 清晰像素目标垂直分辨率（16:9 下精确 960×540：保留像素颗粒同时保证中文字清晰可读） */
export const TAPE_PIXEL_TARGET_HEIGHT = 540;

const MIN_BUFFER_WIDTH = 640;
const MAX_BUFFER_WIDTH = 1024;
const MIN_BUFFER_HEIGHT = 450;
const MAX_BUFFER_HEIGHT = 560;
const DEFAULT_VIEWPORT_WIDTH = 1280;
const DEFAULT_VIEWPORT_HEIGHT = 720;

/** 楼道与暗室桌共享的 540p 清晰像素默认基线参数 */
export const BUCKSHOT_PIXEL_DEFAULTS = {
  targetHeight: TAPE_PIXEL_TARGET_HEIGHT,
  width: 960,
  height: 540,
  colorLevels: 16.0,
  ditherStrength: 0.78,
  vhsTracking: 0.12,
  scanlineStrength: 0.085,
  crtCurvature: 0.038,
  minRoughness: 0.78,
} as const;

export interface PixelBufferSize {
  width: number;
  height: number;
  dprScale: number;
}

export interface VhsRetroUniformInput {
  width: number;
  height: number;
  tension: number;
  triggerIntensity: number;
  ghostGazeIntensity: number;
  overloadRatio: number;
}

export interface VhsRetroUniformState {
  pixelResolutionX: number;
  pixelResolutionY: number;
  colorLevels: number;
  ditherStrength: number;
  vhsTracking: number;
  scanlineStrength: number;
  crtCurvature: number;
}

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.max(min, Math.min(max, v));
}

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(1, v));
}

/**
 * 按视口宽高比锁定 540p 清晰像素垂直高度，输出低分辨率离屏缓冲尺寸与等效 DPR。
 * - height 钳制在 [450, 560]（默认 540）
 * - width  钳制在 [640, 1024]（16:9 下精确 960）
 * - dprScale 钳制在 [0.1, 1.0]
 */
export function computeTapePixelBufferSize(
  viewportWidth: number,
  viewportHeight: number,
  targetHeight: number = TAPE_PIXEL_TARGET_HEIGHT
): PixelBufferSize {
  const safeViewportW =
    Number.isFinite(viewportWidth) && viewportWidth > 0 ? viewportWidth : DEFAULT_VIEWPORT_WIDTH;
  const safeViewportH =
    Number.isFinite(viewportHeight) && viewportHeight > 0 ? viewportHeight : DEFAULT_VIEWPORT_HEIGHT;
  const safeTargetH =
    Number.isFinite(targetHeight) && targetHeight > 0 ? targetHeight : TAPE_PIXEL_TARGET_HEIGHT;

  const height = Math.round(clamp(safeTargetH, MIN_BUFFER_HEIGHT, MAX_BUFFER_HEIGHT));
  const aspect = safeViewportW / safeViewportH;
  const width = Math.round(clamp(height * aspect, MIN_BUFFER_WIDTH, MAX_BUFFER_WIDTH));
  const dprScale = Number(clamp(height / safeViewportH, 0.1, 1.0).toFixed(4));

  return { width, height, dprScale };
}

/**
 * 将恐惧/受惊信号映射为 540p 清晰像素 + VHS 磁带后处理 uniform 参数：
 * - colorLevels：17.0（平静）→ 12.0（极度受惊），钳制 [12.0, 18.0]
 * - ditherStrength：0.74（平静）→ 0.94（极度受惊），钳制 [0.72, 0.96]
 * - vhsTracking：常态克制 0.10，受惊/鬼注视/过载时激增至 0.84
 * - scanlineStrength：0.075 → 0.125（克制柔和，避免横扫线切碎中文字小笔画）
 * - crtCurvature：微弧 CRT 管角 [0.038..0.054]
 */
export function computeVhsRetroUniforms(input: VhsRetroUniformInput): VhsRetroUniformState {
  const pixelResolutionX = Math.round(
    clamp(
      Number.isFinite(input.width) && input.width > 0 ? input.width : BUCKSHOT_PIXEL_DEFAULTS.width,
      MIN_BUFFER_WIDTH,
      MAX_BUFFER_WIDTH
    )
  );
  const pixelResolutionY = Math.round(
    clamp(
      Number.isFinite(input.height) && input.height > 0
        ? input.height
        : BUCKSHOT_PIXEL_DEFAULTS.height,
      MIN_BUFFER_HEIGHT,
      MAX_BUFFER_HEIGHT
    )
  );

  const tension = clamp01(input.tension);
  const trigger = clamp01(input.triggerIntensity);
  const gaze = clamp01(input.ghostGazeIntensity);
  const overload = clamp01(input.overloadRatio);

  const dread = clamp01(tension * 0.45 + trigger * 0.85 + gaze * 0.65 + overload * 0.9);

  // Crisp retro color quantization: 17.0 at calm exploration -> 12.0 under extreme terror [12..18]
  const colorLevels = Number(clamp(17.0 - dread * 5.0, 12.0, 18.0).toFixed(2));

  // Ordered 4x4 Bayer dithering [0.72..0.96]: 0.74 calm -> 0.94 extreme terror
  const ditherStrength = Number(clamp(0.74 + dread * 0.2, 0.72, 0.96).toFixed(4));

  // VHS tracking wobble & tape interference: restrained baseline, sharp spike during scares
  const vhsTracking = Number(
    clamp(
      0.1 + trigger * 0.36 + gaze * 0.24 + overload * 0.3 + tension * 0.12,
      0.1,
      0.84
    ).toFixed(4)
  );

  // Restrained CRT scanlines [0.075..0.125] so Chinese strokes stay crisp at 540p
  const scanlineStrength = Number(clamp(0.075 + dread * 0.05, 0.075, 0.125).toFixed(4));

  // Gentle CRT glass curvature with subtle panic pulse
  const crtCurvature = Number(
    clamp(0.038 + trigger * 0.007 + overload * 0.007, 0.038, 0.054).toFixed(4)
  );

  return {
    pixelResolutionX,
    pixelResolutionY,
    colorLevels,
    ditherStrength,
    vhsTracking,
    scanlineStrength,
    crtCurvature,
  };
}

/**
 * 供暗室录像带桌（`tapeDeskScene.ts`）直接复用的同规格 540p 清晰像素 uniform 预设。
 * 保持 960×540 / 16 级色阶 / 0.78 Bayer 抖动与楼道同源，同时收低磁带追踪与曲率确保桌面磁带字清晰。
 */
export function createDeskVhsRetroUniforms(
  width: number = BUCKSHOT_PIXEL_DEFAULTS.width,
  height: number = BUCKSHOT_PIXEL_DEFAULTS.height
): VhsRetroUniformState {
  const base = computeVhsRetroUniforms({
    width,
    height,
    tension: 0.1,
    triggerIntensity: 0,
    ghostGazeIntensity: 0,
    overloadRatio: 0,
  });
  return {
    ...base,
    colorLevels: BUCKSHOT_PIXEL_DEFAULTS.colorLevels,
    ditherStrength: BUCKSHOT_PIXEL_DEFAULTS.ditherStrength,
    vhsTracking: 0.035,
    scanlineStrength: 0.075,
    crtCurvature: 0.024,
  };
}

/**
 * 格式化 1999 VCR OSD 磁带编号字符串。
 * 示例：formatVcrTapeCode(1) -> "TAPE-01 · 1F"，formatVcrTapeCode(6, true) -> "TAPE-00 · 序章"
 */
export function formatVcrTapeCode(floorNumber: number, isPrologue = false): string {
  if (isPrologue || !Number.isFinite(floorNumber) || floorNumber <= 0) {
    return 'TAPE-00 · 序章';
  }
  const normalizedFloor = Math.max(1, Math.floor(floorNumber));
  const padded = String(normalizedFloor).padStart(2, '0');
  return `TAPE-${padded} · ${normalizedFloor}F`;
}
