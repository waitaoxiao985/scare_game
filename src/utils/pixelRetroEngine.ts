/**
 * 1999 VHS 录像带《恶魔轮盘》级粗像素风底层纯函数引擎（零 DOM / 零 React / 零 Three.js）
 * ------------------------------------------------------------------------------------
 * 统一服务于 1F–7F 楼道与暗室录像带桌：
 *   - 垂直分辨率锁定 270p（16:9 精确 480×270），片元着色开销大幅削减，粗像素块一眼立住
 *   - 10–14 级粗色阶断层 + 0.95–1.15 强 4×4 Bayer 棋盘抖动，还原《Buckshot Roulette》质感
 *   - 统一导出共享默认常量，保证楼道与暗室桌面处于同一套粗像素复古宇宙
 */

/** 《恶魔轮盘》级粗像素目标垂直分辨率（16:9 下为 480×270） */
export const TAPE_PIXEL_TARGET_HEIGHT = 270;

const MIN_BUFFER_WIDTH = 320;
const MAX_BUFFER_WIDTH = 640;
const MIN_BUFFER_HEIGHT = 200;
const MAX_BUFFER_HEIGHT = 300;
const DEFAULT_VIEWPORT_WIDTH = 1280;
const DEFAULT_VIEWPORT_HEIGHT = 720;

/** 楼道与暗室桌共享的《恶魔轮盘》粗像素默认基线参数 */
export const BUCKSHOT_PIXEL_DEFAULTS = {
  targetHeight: TAPE_PIXEL_TARGET_HEIGHT,
  width: 480,
  height: 270,
  colorLevels: 12.0,
  ditherStrength: 1.02,
  vhsTracking: 0.12,
  scanlineStrength: 0.13,
  crtCurvature: 0.048,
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
 * 按视口宽高比锁定 270p 粗像素垂直高度，输出低分辨率离屏缓冲尺寸与等效 DPR。
 * - height 钳制在 [200, 300]（默认 270）
 * - width  钳制在 [320, 640]（16:9 下精确 480）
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
 * 将恐惧/受惊信号映射为《恶魔轮盘》级粗像素 + VHS 磁带后处理 uniform 参数：
 * - colorLevels：13.5（平静）→ 10.0（高压受惊），始终处于 10–14 级硬朗色阶断层
 * - ditherStrength：0.96（平静）→ 1.15（高压受惊），强 4×4 Bayer 棋盘点阵过渡
 * - vhsTracking：常态克制 0.11，受惊/鬼注视/过载时激增至 0.88
 * - scanlineStrength：270p 像素行对齐隔行扫描线 [0.125..0.18]
 * - crtCurvature：微弧 CRT 管角 [0.048..0.064]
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

  // Buckshot-style coarse color banding: 13.5 at calm resting -> 10.0 under acute terror
  const colorLevels = Number(clamp(13.5 - dread * 3.5, 10.0, 14.0).toFixed(2));

  // Bold 4x4 Bayer checkerboard dithering [0.95..1.15]
  const ditherStrength = Number(
    clamp(
      0.96 + tension * 0.08 + gaze * 0.05 + trigger * 0.04 + overload * 0.05,
      0.95,
      1.15
    ).toFixed(4)
  );

  // VHS tracking wobble & tape interference: restrained baseline, dramatic spike during scares
  const vhsTracking = Number(
    clamp(
      0.11 + trigger * 0.38 + gaze * 0.25 + overload * 0.32 + tension * 0.12,
      0.11,
      0.88
    ).toFixed(4)
  );

  // Pixel-aligned CRT scanlines tuned for 270p vertical resolution
  const scanlineStrength = Number(
    clamp(0.125 + tension * 0.025 + trigger * 0.015 + overload * 0.02, 0.12, 0.18).toFixed(4)
  );

  // Restrained CRT glass curvature with slight dread breathing
  const crtCurvature = Number(
    clamp(0.048 + trigger * 0.008 + overload * 0.008, 0.048, 0.064).toFixed(4)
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
 * 供暗室录像带桌（`tapeDeskScene.ts`）直接复用的同规格《恶魔轮盘》粗像素 uniform 预设。
 * 保持 480×270 / 12 级色阶 / 强 4×4 Bayer 抖动与楼道 100% 同源，同时把 VHS 撕裂与曲率收得更稳重。
 */
export function createDeskVhsRetroUniforms(
  width: number = BUCKSHOT_PIXEL_DEFAULTS.width,
  height: number = BUCKSHOT_PIXEL_DEFAULTS.height
): VhsRetroUniformState {
  const base = computeVhsRetroUniforms({
    width,
    height,
    tension: 0.12,
    triggerIntensity: 0,
    ghostGazeIntensity: 0,
    overloadRatio: 0,
  });
  return {
    ...base,
    colorLevels: BUCKSHOT_PIXEL_DEFAULTS.colorLevels,
    ditherStrength: BUCKSHOT_PIXEL_DEFAULTS.ditherStrength,
    vhsTracking: 0.04,
    scanlineStrength: 0.11,
    crtCurvature: 0.026,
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
