import type { CoverPreset, LightingMood, LightingMoodId } from '../data/gameData';

/** Classic 4x4 Bayer ordered dithering matrix matching PixelRenderer.js aesthetic */
export const BAYER_4X4: readonly (readonly number[])[] = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

/** Title background carousel cadence (ms per slide) */
export const COVER_CAROUSEL_INTERVAL_MS = 10_000;

/** Total duration of the voltage-drop blackout cut transition (ms) */
export const COVER_VOLTAGE_CUT_MS = 350;

/** Midpoint within the voltage-drop cut when the background slide swaps invisibly under darkness */
export const COVER_VOLTAGE_SWAP_MS = 175;

export interface CoverConfig {
  presetId: CoverPreset['id'];
  moodId: LightingMoodId;
  pixelStrength: number; // 0..100
  crtStrength: number; // 0..100
  flashlightEnabled: boolean;
}

export interface ComputedLighting {
  brightness: number;
  contrast: number;
  saturate: number;
  hueRotate: number;
  lampOpacity: number;
  cssFilter: string;
}

export interface VoltageCutSample {
  /** Darkness veil opacity in [0, 1] */
  darkness: number;
  /** True once elapsed time crosses the dark trough where the next image should swap in */
  pastMidpoint: boolean;
  /** True once the cut transition has fully recovered */
  complete: boolean;
}

/**
 * Pure lighting calculator for the corridor bulb, blackout, crimson, and rainstorm states.
 * Deterministic and unit-tested.
 */
export function computeLightingState(
  mood: LightingMood,
  flickerPulse: number,
  stompBoost: number,
  flashlightOn: boolean
): ComputedLighting {
  const clampedPulse = Math.max(-0.35, Math.min(0.25, flickerPulse));
  const clampedBoost = Math.max(0, Math.min(1, stompBoost));

  const baseBrightness =
    mood.id === 'blackout'
      ? mood.brightness + (flashlightOn ? 0.14 : -0.1) + clampedBoost * 0.12
      : mood.brightness + clampedPulse * 0.22 + clampedBoost * 0.24;

  const brightness = Number(Math.max(0.32, Math.min(1.45, baseBrightness)).toFixed(3));
  const contrast = Number((mood.contrast + clampedBoost * 0.05).toFixed(3));
  const saturate = Number(mood.saturate.toFixed(3));
  const hueRotate = mood.hueRotate;
  const lampOpacity = Number(
    Math.max(
      0.08,
      Math.min(
        1,
        (mood.id === 'blackout' ? 0.28 : 0.78) + clampedPulse * 0.6 + clampedBoost * 0.35
      )
    ).toFixed(3)
  );

  const cssFilter = `brightness(${brightness}) contrast(${contrast}) saturate(${saturate}) hue-rotate(${hueRotate}deg)`;
  return { brightness, contrast, saturate, hueRotate, lampOpacity, cssFilter };
}

/**
 * Normalizes a Bayer 4x4 matrix threshold at pixel coordinate (x, y) into [-0.5, 0.5).
 */
export function getBayerThreshold(x: number, y: number): number {
  const bx = ((Math.floor(x) % 4) + 4) % 4;
  const by = ((Math.floor(y) % 4) + 4) % 4;
  return BAYER_4X4[by][bx] / 16 - 0.5;
}

/**
 * Computes the next carousel slide index with safe cyclic wrapping.
 */
export function nextCoverSlideIndex(currentIndex: number, total: number, step = 1): number {
  if (total <= 0) return 0;
  const normalized = ((Math.trunc(currentIndex) + Math.trunc(step)) % total + total) % total;
  return normalized;
}

/**
 * Deterministic voltage-drop blackout envelope for a 350ms CCTV / sound-activated-lamp cut:
 * - 0..45%: sharp voltage sag into near-total blackness (0.97)
 * - 45..55%: dark trough where the next background image & mood swap invisibly
 * - 55..100%: quick tungsten/fluorescent reignition recovery back to 0
 */
export function evaluateVoltageCutVeil(
  elapsedMs: number,
  durationMs: number = COVER_VOLTAGE_CUT_MS
): VoltageCutSample {
  if (durationMs <= 0 || elapsedMs >= durationMs) {
    return { darkness: 0, pastMidpoint: true, complete: true };
  }
  if (elapsedMs <= 0) {
    return { darkness: 0, pastMidpoint: false, complete: false };
  }

  const p = elapsedMs / durationMs;
  const pastMidpoint = p >= 0.5;
  let darkness = 0;

  if (p < 0.16) {
    // Initial brief voltage stutter dip
    darkness = (p / 0.16) * 0.55;
  } else if (p < 0.24) {
    // Brief filament rebound
    darkness = 0.55 - ((p - 0.16) / 0.08) * 0.25;
  } else if (p < 0.45) {
    // Steep plunge into blackout
    darkness = 0.3 + ((p - 0.24) / 0.21) * 0.67;
  } else if (p <= 0.58) {
    // Dark trough — clean cut happens here
    darkness = 0.97;
  } else {
    // Reignition recovery
    const r = (p - 0.58) / 0.42;
    darkness = 0.97 * (1 - r) * (1 - r);
  }

  return {
    darkness: Number(Math.max(0, Math.min(0.97, darkness)).toFixed(3)),
    pastMidpoint,
    complete: false,
  };
}
