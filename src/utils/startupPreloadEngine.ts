/**
 * @module startupPreloadEngine
 * Pure TypeScript startup mandatory preload & 3-card cinematic splash state engine
 * (zero DOM / zero React / zero Three.js dependencies; directly runnable under `tsx --test`).
 */

export type StartupSplashCardId = 'archive-label' | 'advisory' | 'tape-preload';

export interface StartupSplashCard {
  readonly id: StartupSplashCardId;
  readonly eyebrow: string;
  readonly title: string;
  readonly body: string;
  readonly minStartMs: number;
}

/**
 * 3 slow-paced 1999 archival film darkroom splash cards shown before entering the Minimal Title Screen
 * and 3D VHS Desk Hub:
 * - Card 0 (0ms+): Prominent game title《幸福里 404》+ subtitle「夜间抄表守则 · 1999 磁带档案」
 * - Card 1 (2400ms+): Concise headphones / photosensitivity & Chinese folklore horror advisory
 * - Card 2 (5000ms+): VCR head tracking & 7-floor tape asset preload confirmation
 */
export const STARTUP_SPLASH_CARDS: readonly StartupSplashCard[] = [
  {
    id: 'archive-label',
    eyebrow: '夜间抄表守则 · 1999 磁带档案',
    title: '幸福里 404',
    body: '以下影像整理自 1999 年 11 月 27 日城南供电所封存录像带',
    minStartMs: 0,
  },
  {
    id: 'advisory',
    eyebrow: '观影与巡楼提示',
    title: '建议佩戴耳机并调暗室内灯光',
    body: '包含黑暗幽闭空间、微弱频闪与中式民俗惊悚画面',
    minStartMs: 2400,
  },
  {
    id: 'tape-preload',
    eyebrow: 'VCR 磁头校验 · 七层录像带预载',
    title: '正在载入 1999 封存录像带',
    body: '七层楼道模型与档案音频载入内存后可直接流畅进入',
    minStartMs: 5000,
  },
] as const;

export const STARTUP_PRELOAD_WEIGHTS = {
  bgm: 0.2,
  sfx: 0.15,
  coverAndFonts: 0.15,
  glb: 0.5,
} as const;

/** Default slow-paced cinema splash minimum duration (ms). */
export const STARTUP_MIN_DURATION_MS = 6800;

/** Shortened duration for `prefers-reduced-motion: reduce` (ms). */
export const STARTUP_REDUCED_MOTION_DURATION_MS = 900;

export interface StartupLoadProgress {
  /** Priority #1: Title BGM (`title_bgm_404.mp3`) fetched & primed (weight: 20%). */
  bgmReady: boolean;
  /** Core SFX sample pool warmed (weight: 15%). */
  sfxReady: boolean;
  /**
   * Combined cover artwork & webfonts readiness (weight: 15%).
   * If omitted, derived from `coverReady` (60%) + `fontsReady` (40%).
   */
  coverAndFontsReady?: boolean;
  /** Optional fine-grained cover artwork readiness when `coverAndFontsReady` is omitted. */
  coverReady?: boolean;
  /** Optional fine-grained webfont readiness when `coverAndFontsReady` is omitted. */
  fontsReady?: boolean;
  /** Shared building GLB props + Chen Mo FP arms load progress in [0..1] (weight: 50%). */
  glbProgress: number;
}

export interface StartupPreloadSnapshot {
  /** Display integer percentage 0..100. Strictly reaches 100 iff `complete === true`. */
  percent: number;
  /** Weighted real asset readiness in [0..1] before minimum-duration pacing. */
  rawAssetRatio: number;
  /** True only when all weighted asset buckets have completed. */
  assetsComplete: boolean;
  /** Active index into `STARTUP_SPLASH_CARDS` (0 | 1 | 2). */
  cardIndex: number;
  /** Active splash card metadata. */
  card: StartupSplashCard;
  /** Smooth fade-in / hold / fade-out opacity for the active splash card in [0..1]. */
  cardOpacity: number;
  /** Bottom status copy driven by real asset loading stage. */
  statusLabel: string;
  /** Mandatory gate: true ONLY when 100% of assets are ready AND minimum duration elapsed. */
  complete: boolean;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

function smoothstep01(t: number): number {
  const x = clamp01(t);
  return x * x * (3 - 2 * x);
}

function resolveCoverAndFontsRatio(progress: StartupLoadProgress): number {
  if (typeof progress.coverAndFontsReady === 'boolean') {
    return progress.coverAndFontsReady ? 1 : 0;
  }
  const cover = progress.coverReady ? 0.6 : 0;
  const fonts = progress.fontsReady ? 0.4 : 0;
  return cover + fonts;
}

/**
 * Computes raw weighted asset progress [0..1]:
 * - bgmReady: 20%
 * - sfxReady: 15%
 * - coverAndFontsReady: 15%
 * - glbProgress (0..1): 50%
 */
export function computeRawAssetProgress(progress: StartupLoadProgress): number {
  const bgm = progress.bgmReady ? STARTUP_PRELOAD_WEIGHTS.bgm : 0;
  const sfx = progress.sfxReady ? STARTUP_PRELOAD_WEIGHTS.sfx : 0;
  const coverAndFonts =
    resolveCoverAndFontsRatio(progress) * STARTUP_PRELOAD_WEIGHTS.coverAndFonts;
  const glb = clamp01(progress.glbProgress) * STARTUP_PRELOAD_WEIGHTS.glb;
  return clamp01(bgm + sfx + coverAndFonts + glb);
}

function resolveStatusLabel(
  progress: StartupLoadProgress,
  coverAndFontsRatio: number,
  clampedGlb: number,
  complete: boolean
): string {
  if (complete) {
    return '录像带与七层楼道已载入内存 · 准许进入';
  }
  if (!progress.bgmReady) {
    return '优先载入首页档案配乐（title_bgm_404）…';
  }
  if (!progress.sfxReady) {
    return '预热核心环境与惊悚采样音库…';
  }
  if (coverAndFontsRatio < 1) {
    return '校准 1999 封面底片与铅印字库…';
  }
  if (clampedGlb < 1) {
    return `预载七层楼道 3D 道具与装备模型（${Math.round(clampedGlb * 100)}%）…`;
  }
  return '磁头自检通过 · 正在稳定首帧画面…';
}

/**
 * Computes the deterministic startup splash & mandatory preload snapshot for a given
 * real asset progress state and elapsed clock time.
 */
export function computeStartupPreloadSnapshot(
  progress: StartupLoadProgress,
  elapsedMs: number,
  minTotalDurationMs: number = STARTUP_MIN_DURATION_MS
): StartupPreloadSnapshot {
  const safeElapsed = Number.isFinite(elapsedMs) ? Math.max(0, elapsedMs) : 0;
  const safeMinDuration = Number.isFinite(minTotalDurationMs)
    ? Math.max(1, minTotalDurationMs)
    : STARTUP_MIN_DURATION_MS;

  const clampedGlb = clamp01(progress.glbProgress);
  const coverAndFontsRatio = resolveCoverAndFontsRatio(progress);
  const rawAssetRatio = computeRawAssetProgress(progress);
  const assetsComplete =
    Boolean(progress.bgmReady) &&
    Boolean(progress.sfxReady) &&
    coverAndFontsRatio >= 1 &&
    clampedGlb >= 1;

  const timeRatio = clamp01(safeElapsed / safeMinDuration);
  const complete = assetsComplete && timeRatio >= 1;

  // Steady gentle curve paced by whichever is slower: real assets or slow cinema timeline.
  const pacedTimeRatio = Math.pow(timeRatio, 0.9);
  const combined = complete ? 1 : Math.min(pacedTimeRatio, rawAssetRatio);
  const rawPercent = Math.round(combined * 100);
  const percent = complete ? 100 : Math.max(0, Math.min(99, rawPercent));

  // Scale card thresholds proportionally only when running with shortened (reduced-motion) duration.
  const cardScale = Math.min(1, safeMinDuration / STARTUP_MIN_DURATION_MS);
  const scaledStarts = STARTUP_SPLASH_CARDS.map((card) => card.minStartMs * cardScale);

  let cardIndex = 0;
  for (let i = 0; i < scaledStarts.length; i++) {
    if (safeElapsed >= scaledStarts[i]) {
      cardIndex = i;
    }
  }

  const card = STARTUP_SPLASH_CARDS[cardIndex];
  const cardStart = scaledStarts[cardIndex];
  const isLastCard = cardIndex === STARTUP_SPLASH_CARDS.length - 1;
  const cardEnd = isLastCard ? safeMinDuration : scaledStarts[cardIndex + 1];
  const windowLen = Math.max(1, cardEnd - cardStart);
  const localElapsed = Math.max(0, safeElapsed - cardStart);

  const fadeInMs = Math.min(520, windowLen * 0.24);
  const fadeOutMs = Math.min(440, windowLen * 0.2);

  let cardOpacity = 1;
  if (localElapsed < fadeInMs) {
    cardOpacity = smoothstep01(localElapsed / Math.max(1, fadeInMs));
  } else if (!isLastCard && safeElapsed > cardEnd - fadeOutMs) {
    cardOpacity = smoothstep01((cardEnd - safeElapsed) / Math.max(1, fadeOutMs));
  }

  const statusLabel = resolveStatusLabel(progress, coverAndFontsRatio, clampedGlb, complete);

  return {
    percent,
    rawAssetRatio,
    assetsComplete,
    cardIndex,
    card,
    cardOpacity,
    statusLabel,
    complete,
  };
}
