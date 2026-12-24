/**
 * @module globalAssetPreloader
 * App-wide singleton asset preloader executed during the mandatory startup splash screen.
 *
 * Priority order:
 * 1. Immediately unlock Web Audio & kick off `title_bgm_404.mp3` playback (frame-1 BGM on Electron;
 *    instant decode + first-gesture resume on browsers).
 * 2. Warm all 16 core Flow Music SFX samples, all 58 shared building GLB prop/furniture templates,
 *    Chen Mo's lightweight 5-finger first-person arms GLB (with AnimationMixer pre-sampling),
 *    cover carousel artwork, and webfonts into memory caches.
 *    (First-person legs rig preloading is intentionally omitted to reduce memory footprint & boot time.)
 * 3. Expose `isGlobalAssetsPreloaded()` and cached 3D asset accessors so entering patrol can
 *    reuse pre-warmed memory assets without showing the redundant secondary loading curtain.
 */

import * as THREE from 'three';
import { ambientAudio } from '../audio/ambientAudio';
import { CORE_PRELOAD_SFX_IDS, SFX_ASSET_PATHS } from '../utils/sfxManifest';
import { loadChenMoFpArmsRig, type ChenMoFpArmsRig } from './chenMoFpArms';
import {
  PROP_MODEL_TOTAL_COUNT,
  loadPropModelTemplates,
  type PropModelTemplates,
} from './propModelsLoader';

const TITLE_BGM_URL = new URL('../assets/audio/title_bgm_404.mp3', import.meta.url).href;

/** Default safe texture anisotropy during startup preload (upgraded if WebGL supports higher). */
const DEFAULT_PRELOAD_ANISOTROPY = 4;

/** Maximum time to give BGM exclusive network priority before starting heavy GLB downloads. */
const BGM_HEADSTART_CAP_MS = 1400;

/** Hard upper ceiling so offline / degraded environments still converge to 100%. */
const PRELOAD_SAFETY_TIMEOUT_MS = 16000;

/** 58 shared prop/furniture GLBs + Chen Mo 5-finger FP arms (FP legs rig intentionally excluded). */
const TOTAL_TRACKED_GLBS = PROP_MODEL_TOTAL_COUNT + 1;

export interface GlobalPreloadProgress {
  bgmReady: boolean;
  sfxReady: boolean;
  coverReady: boolean;
  fontsReady: boolean;
  glbRatio: number;
  done: boolean;
}

let preloadPromise: Promise<void> | null = null;
let preloadedDone = false;

let progressState: GlobalPreloadProgress = {
  bgmReady: false,
  sfxReady: false,
  coverReady: false,
  fontsReady: false,
  glbRatio: 0,
  done: false,
};

const progressListeners = new Set<(p: GlobalPreloadProgress) => void>();

// Shared memory caches populated during startup preload.
let cachedPropModels: PropModelTemplates | null = null;
let cachedFpArmsRig: ChenMoFpArmsRig | null = null;

function emitProgress(): void {
  const snapshot: GlobalPreloadProgress = { ...progressState };
  progressListeners.forEach((listener) => {
    try {
      listener(snapshot);
    } catch {
      // Keep preload resilient against listener errors
    }
  });
}

function updateProgress(patch: Partial<GlobalPreloadProgress>): void {
  let changed = false;
  if (patch.bgmReady !== undefined && patch.bgmReady !== progressState.bgmReady) {
    progressState.bgmReady = patch.bgmReady;
    changed = true;
  }
  if (patch.sfxReady !== undefined && patch.sfxReady !== progressState.sfxReady) {
    progressState.sfxReady = patch.sfxReady;
    changed = true;
  }
  if (patch.coverReady !== undefined && patch.coverReady !== progressState.coverReady) {
    progressState.coverReady = patch.coverReady;
    changed = true;
  }
  if (patch.fontsReady !== undefined && patch.fontsReady !== progressState.fontsReady) {
    progressState.fontsReady = patch.fontsReady;
    changed = true;
  }
  if (patch.glbRatio !== undefined) {
    const clamped = Number.isFinite(patch.glbRatio)
      ? Math.max(progressState.glbRatio, Math.min(1, patch.glbRatio))
      : progressState.glbRatio;
    if (clamped !== progressState.glbRatio) {
      progressState.glbRatio = clamped;
      changed = true;
    }
  }
  if (patch.done !== undefined && patch.done !== progressState.done) {
    progressState.done = patch.done;
    changed = true;
  }
  if (changed) {
    emitProgress();
  }
}

function preloadSingleImage(url: string): Promise<void> {
  return new Promise((resolve) => {
    if (typeof Image === 'undefined' || !url) {
      resolve();
      return;
    }
    const img = new Image();
    img.decoding = 'async';
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    img.onload = () => {
      if (typeof img.decode === 'function') {
        img.decode().then(finish, finish);
      } else {
        finish();
      }
    };
    img.onerror = finish;
    img.src = url;
    if (img.complete) {
      if (typeof img.decode === 'function') {
        img.decode().then(finish, finish);
      } else {
        finish();
      }
    }
  });
}

function warmFetchBinary(url: string, highPriority = false): Promise<void> {
  if (typeof fetch !== 'function' || !url) {
    return Promise.resolve();
  }
  const init: RequestInit = highPriority
    ? ({ priority: 'high' } as RequestInit)
    : {};
  return fetch(url, init)
    .then((res) => (res.ok ? res.arrayBuffer() : null))
    .then(() => undefined)
    .catch(() => undefined);
}

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * Returns true once the mandatory global startup preload has converged to 100%.
 */
export function isGlobalAssetsPreloaded(): boolean {
  return preloadedDone;
}

/**
 * Returns a copy of the latest global preload progress snapshot.
 */
export function getGlobalPreloadProgress(): GlobalPreloadProgress {
  return { ...progressState };
}

/**
 * Returns the process-wide preloaded 58-model GLB prop & furniture templates cache (if ready).
 * The returned handle wraps `dispose()` as a no-op so scene unmounts / retries never destroy
 * the shared cache across runs.
 */
export function getPreloadedPropModelTemplates(
  maxAnisotropy?: number
): PropModelTemplates | null {
  if (!cachedPropModels) return null;
  if (typeof maxAnisotropy === 'number' && Number.isFinite(maxAnisotropy) && maxAnisotropy >= 1) {
    const targetAniso = Math.max(1, Math.round(maxAnisotropy));
    for (let i = 0; i < cachedPropModels.textures.length; i++) {
      const tex = cachedPropModels.textures[i];
      if (tex.anisotropy !== targetAniso) {
        tex.anisotropy = targetAniso;
        tex.needsUpdate = true;
      }
    }
  }
  return {
    ...cachedPropModels,
    dispose: () => {
      // Owned by globalAssetPreloader for the lifetime of the app session.
    },
  };
}

/**
 * Transfers ownership of the preloaded (and clip-warmed) Chen Mo 5-finger first-person arms rig once.
 * Subsequent runs cleanly fall back to `loadChenMoFpArmsRig()` (served from hot HTTP cache).
 */
export function takePreloadedChenMoFpArmsRig(): ChenMoFpArmsRig | null {
  const rig = cachedFpArmsRig;
  cachedFpArmsRig = null;
  return rig;
}

/**
 * @deprecated First-person legs rig preloading has been removed to reduce memory usage
 * and improve startup/multiplayer performance. Always returns `null`.
 */
export function takePreloadedChenMoFpLegsRig(): null {
  return null;
}

/**
 * Singleton, idempotent global startup asset preloader.
 * Safe under React StrictMode double-invocations and concurrent callers.
 */
export function startGlobalAssetPreload(
  coverImageUrls: readonly string[],
  onProgress?: (p: GlobalPreloadProgress) => void
): Promise<void> {
  if (onProgress) {
    onProgress({ ...progressState });
  }

  if (preloadedDone) {
    return Promise.resolve();
  }

  if (onProgress) {
    progressListeners.add(onProgress);
  }

  if (preloadPromise) {
    return preloadPromise;
  }

  // Non-browser (Node/SSR) short-circuit
  if (typeof window === 'undefined') {
    preloadedDone = true;
    progressState = {
      bgmReady: true,
      sfxReady: true,
      coverReady: true,
      fontsReady: true,
      glbRatio: 1,
      done: true,
    };
    emitProgress();
    progressListeners.clear();
    return Promise.resolve();
  }

  preloadPromise = (async () => {
    // Priority #1: Immediately unlock AudioContext & start title BGM on frame 1.
    // On Electron (`autoplay-policy=no-user-gesture-required`), BGM plays audibly right away;
    // on web browsers, the buffer is decoded immediately and begins on the first user gesture.
    ambientAudio.unlock();
    ambientAudio.startTitleBgm(1.6);

    const bgmTask = warmFetchBinary(TITLE_BGM_URL, true).finally(() => {
      updateProgress({ bgmReady: true });
    });

    // Cover images & fonts are tiny and safe to decode alongside priority BGM.
    const uniqueCoverUrls = Array.from(
      new Set(coverImageUrls.filter((u): u is string => typeof u === 'string' && u.length > 0))
    );
    const coverTask = Promise.allSettled(
      uniqueCoverUrls.map((url) => preloadSingleImage(url))
    ).finally(() => {
      updateProgress({ coverReady: true });
    });

    const fontsTask = (
      typeof document !== 'undefined' && 'fonts' in document && document.fonts?.ready
        ? document.fonts.ready.catch(() => undefined)
        : Promise.resolve()
    ).finally(() => {
      updateProgress({ fontsReady: true });
    });

    // Give priority BGM a brief uncontended head-start before firing heavy SFX & GLB loads.
    await Promise.race([bgmTask, waitMs(BGM_HEADSTART_CAP_MS)]);

    const sfxTask = Promise.allSettled(
      CORE_PRELOAD_SFX_IDS.map((id) => warmFetchBinary(SFX_ASSET_PATHS[id]))
    ).finally(() => {
      updateProgress({ sfxReady: true });
    });

    const glbTask = (async () => {
      const completedGlbs = new Set<string>();
      const manager = THREE.DefaultLoadingManager;
      const prevOnProgress = manager.onProgress;
      const prevOnError = manager.onError;

      const recordGlbSettled = (url: string) => {
        if (typeof url === 'string' && /\.glb(?:[?#]|$)/i.test(url)) {
          const normalized = url.split(/[?#]/)[0];
          completedGlbs.add(normalized);
          const ratio = Math.min(0.97, completedGlbs.size / TOTAL_TRACKED_GLBS);
          updateProgress({ glbRatio: ratio });
        }
      };

      manager.onProgress = (url, itemsLoaded, itemsTotal) => {
        recordGlbSettled(url);
        prevOnProgress?.(url, itemsLoaded, itemsTotal);
      };
      manager.onError = (url) => {
        recordGlbSettled(url);
        prevOnError?.(url);
      };

      try {
        const [propResult, armsResult] = await Promise.allSettled([
          loadPropModelTemplates(DEFAULT_PRELOAD_ANISOTROPY),
          loadChenMoFpArmsRig(),
        ]);

        if (propResult.status === 'fulfilled' && propResult.value) {
          cachedPropModels = propResult.value;
        }
        if (armsResult.status === 'fulfilled' && armsResult.value) {
          armsResult.value.warmupSampleAllClips();
          cachedFpArmsRig = armsResult.value;
        }
      } finally {
        manager.onProgress = prevOnProgress;
        manager.onError = prevOnError;
        updateProgress({ glbRatio: 1 });
      }
    })();

    let safetyTimerId: ReturnType<typeof setTimeout> | null = null;
    const safetyCeiling = new Promise<void>((resolve) => {
      safetyTimerId = setTimeout(resolve, PRELOAD_SAFETY_TIMEOUT_MS);
    });

    try {
      await Promise.race([
        Promise.allSettled([bgmTask, coverTask, fontsTask, sfxTask, glbTask]).then(
          () => undefined
        ),
        safetyCeiling,
      ]);
    } finally {
      if (safetyTimerId !== null) {
        clearTimeout(safetyTimerId);
      }
      preloadedDone = true;
      progressState = {
        bgmReady: true,
        sfxReady: true,
        coverReady: true,
        fontsReady: true,
        glbRatio: 1,
        done: true,
      };
      if (typeof document !== 'undefined' && document.body) {
        document.body.dataset.globalAssetsPreloaded = '1';
      }
      emitProgress();
      progressListeners.clear();
    }
  })();

  return preloadPromise;
}
