export type HallucinationEffectId =
  | 'sickly_hue_shift'
  | 'crimson_negative'
  | 'sepia_static_bleed'
  | 'bleached_spectral_burn';

export interface HallucinationGrade {
  /** Hue rotation in radians (matches the old CSS `hue-rotate`). */
  hue: number;
  saturation: number;
  contrast: number;
  brightness: number;
  /** 0..1 inverse (negative) mix, matches CSS `invert(x)`. */
  invert: number;
  /** Normalized RGB tint [0..1]. */
  tint: readonly [number, number, number];
  /** 0..1 tint wash strength. */
  tintAmount: number;
}

export interface HallucinationEffect {
  id: HallucinationEffectId;
  label: string;
  caption: string;
  /** CSS filter expression toggled onto the corridor viewport container */
  cssFilter: string;
  /**
   * GPU-friendly color grade baked into the analog-film shader pass.
   * Replaces the old full-screen CSS `filter` on the WebGL canvas, which forced the
   * browser to rebuild a full-screen compositing layer on first use (0.5–2s freeze).
   */
  grade: HallucinationGrade;
  /** Temporary visual noise grain opacity [0..1] */
  noiseOpacity: number;
  /** Subtle tint wash paired with the visual noise layer */
  tintColor: string;
  /** Duration the temporary distortion remains active (ms) */
  durationMs: number;
}

export const HALLUCINATION_CONFIG = {
  /** Seconds spent in darkness before hallucinations begin triggering */
  darknessThresholdSec: 5,
  /** Darkness duration (seconds) at which hallucination frequency reaches maximum */
  maxDarknessSec: 30,
  /** Recovery rate multiplier when the player turns the flashlight back on */
  lightRecoveryMultiplier: 2.5,
  /**
   * Continuous seconds the flashlight must stay ON before a previous dark-session
   * hallucination cadence is reset. Prevents brief flashlight flickers from
   * super-charging the next hallucination's initial delay down to 550–1200ms.
   */
  lightRecoverySec: 2.5,
  /** Minimum delay between hallucination episodes at peak darkness (ms) */
  minDelayMs: 2200,
  /** Maximum delay between hallucination episodes right after threshold (ms) */
  maxDelayMs: 6200,
} as const;

export const HALLUCINATION_EFFECTS: readonly HallucinationEffect[] = [
  {
    id: 'sickly_hue_shift',
    label: '幽绿色偏',
    caption: '黑暗漫过视线，墙面泛起病态幽绿的扭曲重影。',
    cssFilter: 'hue-rotate(92deg) saturate(1.85) contrast(1.24) brightness(0.92)',
    grade: {
      hue: 1.605,
      saturation: 1.85,
      contrast: 1.24,
      brightness: 0.92,
      invert: 0,
      tint: [0.141, 0.502, 0.322],
      tintAmount: 0.16,
    },
    noiseOpacity: 0.28,
    tintColor: 'rgba(36, 128, 82, 0.16)',
    durationMs: 2100,
  },
  {
    id: 'crimson_negative',
    label: '负片反相',
    caption: '眼底一瞬反相——无光走廊的轮廓正在褪色倒错。',
    cssFilter: 'invert(0.84) hue-rotate(155deg) contrast(1.36) saturate(1.45)',
    grade: {
      hue: 2.705,
      saturation: 1.45,
      contrast: 1.36,
      brightness: 1,
      invert: 0.84,
      tint: [0.686, 0.11, 0.086],
      tintAmount: 0.18,
    },
    noiseOpacity: 0.36,
    tintColor: 'rgba(175, 28, 22, 0.18)',
    durationMs: 1450,
  },
  {
    id: 'sepia_static_bleed',
    label: '雪花噪点',
    caption: '久处无光之处，视网膜浮起阵阵雪花般的陈年噪点。',
    cssFilter: 'sepia(0.88) contrast(1.42) brightness(0.84) saturate(1.6)',
    grade: {
      hue: 0.28,
      saturation: 0.62,
      contrast: 1.42,
      brightness: 0.84,
      invert: 0,
      tint: [0.69, 0.525, 0.227],
      tintAmount: 0.3,
    },
    noiseOpacity: 0.46,
    tintColor: 'rgba(176, 134, 58, 0.14)',
    durationMs: 2300,
  },
  {
    id: 'bleached_spectral_burn',
    label: '过曝视幻',
    caption: '失光过久引发视幻，走廊色彩在余光中剧烈偏移。',
    cssFilter: 'hue-rotate(-58deg) contrast(1.48) saturate(2.05) brightness(1.12)',
    grade: {
      hue: -1.012,
      saturation: 2.05,
      contrast: 1.48,
      brightness: 1.12,
      invert: 0,
      tint: [0.455, 0.18, 0.659],
      tintAmount: 0.16,
    },
    noiseOpacity: 0.38,
    tintColor: 'rgba(116, 46, 168, 0.16)',
    durationMs: 1750,
  },
];

/**
 * Advances darkness exposure counter in seconds:
 * builds up while in the dark and recovers faster once the flashlight is turned back on.
 */
export function advanceDarknessExposure(
  currentDarknessSec: number,
  isInDark: boolean,
  dtSec: number
): number {
  const safeDt = Math.max(0, dtSec);
  if (isInDark) {
    return Number(Math.min(60, Math.max(0, currentDarknessSec) + safeDt).toFixed(2));
  }
  const recovered =
    Math.max(0, currentDarknessSec) - safeDt * HALLUCINATION_CONFIG.lightRecoveryMultiplier;
  return Number(Math.max(0, recovered).toFixed(2));
}

/**
 * Hallucinations only trigger when the player is actively playing unobstructed,
 * in the dark (flashlight off), and has lingered beyond the darkness threshold.
 */
export function canTriggerHallucination(
  phase: 'title' | 'playing' | 'paused' | 'gameover',
  clipboardOpen: boolean,
  archiveOpen: boolean,
  isInDark: boolean,
  darknessSec: number
): boolean {
  return (
    phase === 'playing' &&
    !clipboardOpen &&
    !archiveOpen &&
    isInDark &&
    darknessSec >= HALLUCINATION_CONFIG.darknessThresholdSec
  );
}

/**
 * Computes the next random delay (ms) before toggling a hallucination filter.
 * Deeper darkness exposure compresses the interval to heighten psychological dread.
 */
export function computeNextHallucinationDelay(
  darknessSec: number,
  rng: () => number = Math.random
): number {
  const span = Math.max(
    1,
    HALLUCINATION_CONFIG.maxDarknessSec - HALLUCINATION_CONFIG.darknessThresholdSec
  );
  const ratio = Math.max(
    0,
    Math.min(1, (darknessSec - HALLUCINATION_CONFIG.darknessThresholdSec) / span)
  );
  const windowMin = Math.round(
    HALLUCINATION_CONFIG.minDelayMs + (1 - ratio) * 1600
  );
  const windowMax = Math.round(
    HALLUCINATION_CONFIG.maxDelayMs - ratio * 2400
  );
  const safeMin = Math.min(windowMin, windowMax);
  const safeMax = Math.max(windowMin, windowMax);
  const r = Math.max(0, Math.min(0.999999, rng()));
  return Math.round(safeMin + r * (safeMax - safeMin));
}

export interface FloorHorrorArmContext {
  openMeterCount: number;
  checkedMeterCount: number;
  powerRestored: boolean;
  isPrologue?: boolean;
}

/**
 * Each floor grants an exploration grace window before ghosts, darkness hallucinations,
 * and random corridor horror/taboo events start ticking: horror arms the moment the player
 * opens/checks their first electrical meter box or pulls the floor breaker (whichever first).
 */
export function isFloorHorrorArmed(ctx: FloorHorrorArmContext): boolean {
  if (ctx.isPrologue) return false;
  return ctx.openMeterCount > 0 || ctx.checkedMeterCount > 0 || ctx.powerRestored;
}

/**
 * Picks a random hallucination distortion profile without repeating the previous one.
 */
export function pickNextHallucinationEffect(
  lastId: HallucinationEffectId | null,
  rng: () => number = Math.random
): HallucinationEffect {
  const pool =
    lastId && HALLUCINATION_EFFECTS.length > 1
      ? HALLUCINATION_EFFECTS.filter((item) => item.id !== lastId)
      : HALLUCINATION_EFFECTS;
  const r = Math.max(0, Math.min(0.999999, rng()));
  const idx = Math.floor(r * pool.length);
  return pool[idx] ?? HALLUCINATION_EFFECTS[0];
}
