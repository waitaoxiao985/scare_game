import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Volume2 } from 'lucide-react';
import { ambientAudio } from '../audio/ambientAudio';
import { INTRO_STORY_ACTS } from '../utils/introSequenceEngine';
import {
  DEFAULT_OPENING_CINEMA_TIMELINE,
  OPENING_CINEMA_ACTS,
  OPENING_CINEMA_DEFAULT_DURATION_SEC,
  OPENING_CINEMA_ENDFRAME_URL,
  OPENING_CINEMA_SKIP_TRANSITION_MS,
  OPENING_CINEMA_TRANSITION_MS,
  OPENING_CINEMA_VIDEO_URL,
  computeCinemaVideoVolume,
  evaluateOpeningCinemaPlayback,
  saveOpeningCinemaSeen,
  type OpeningCinemaAct,
  type OpeningCinemaSubtitleCue,
} from '../utils/openingCinemaEngine';

export interface OpeningIntroOverlayProps {
  /** Master audio volume (0..1) from `gameSettings.masterVolume`. */
  masterVolume?: number;
  /** Mute toggle mirrored from `ambientAudio.isMuted()`. */
  muted?: boolean;
  /** Invoked after the 0.45s pixel-dither handoff finishes so App mounts seated lit TapeDeskOverlay. */
  onComplete: () => void;
}

type OverlayVisualPhase = 'playing' | 'fallback' | 'dither_handoff';

interface DiscreteUiState {
  phase: OverlayVisualPhase;
  actIndex: number;
  act: OpeningCinemaAct;
  subtitle: OpeningCinemaSubtitleCue | null;
  canSkip: boolean;
  /** True only if browser autoplay policy forced initial muted playback before user gesture. */
  autoplayMutedHint: boolean;
  /** True when handoff was triggered by natural endframe (displays exact `opening_cinema_endframe.webp`). */
  useEndframeBridge: boolean;
}

/**
 * Full-bleed 1080p 1999 cinema opening player (`public/video/opening_cinema_1999.webm`)
 * synchronized with `storyboard.json` 4-act chapter markers & Chinese cinema subtitles.
 *
 * - Syncs `<video>` audio directly to `gameSettings.masterVolume` and `ambientAudio.isMuted()`.
 * - Stops title BGM / corridor audio immediately on mount so the cinema master mix owns the room.
 * - Unlocks clean `Esc` / `跳过开场 (Esc)` skip after 1.0s.
 * - Gracefully falls back to archival timed stills if a headless environment cannot decode WebM.
 * - Ends with a crisp 0.45s 540p Bayer pixel-dither bridge from `opening_cinema_endframe.webp`
 *   straight into the already-seated, lamp-ON `TapeDeskOverlay` (`skipRoomIntro: true`).
 * - Zero high-frequency React `useState` inside rAF (progress bar & dataset probes update via DOM refs).
 */
export const OpeningIntroOverlay: React.FC<OpeningIntroOverlayProps> = ({
  masterVolume = 0.75,
  muted = false,
  onComplete,
}) => {
  const initialSnap = evaluateOpeningCinemaPlayback(0, OPENING_CINEMA_DEFAULT_DURATION_SEC);
  const [ui, setUi] = useState<DiscreteUiState>({
    phase: 'playing',
    actIndex: initialSnap.actIndex,
    act: initialSnap.act,
    subtitle: initialSnap.subtitle,
    canSkip: false,
    autoplayMutedHint: false,
    useEndframeBridge: false,
  });

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const progressBarRef = useRef<HTMLDivElement | null>(null);
  const handoffRootRef = useRef<HTMLDivElement | null>(null);

  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  const volumeRef = useRef(masterVolume);
  const mutedRef = useRef(muted);
  volumeRef.current = masterVolume;
  mutedRef.current = muted;

  const finishedRef = useRef(false);
  const canSkipRef = useRef(false);
  const fallbackModeRef = useRef(false);
  const autoplayMutedRef = useRef(false);
  const mountedAtRef = useRef(0);
  const fallbackStartAtRef = useRef(0);
  const handoffTimerRef = useRef<number | null>(null);

  const lastDiscreteRef = useRef<{
    actIndex: number;
    subtitleId: string | null;
    canSkip: boolean;
  }>({
    actIndex: initialSnap.actIndex,
    subtitleId: initialSnap.subtitle?.id ?? null,
    canSkip: false,
  });

  const syncVideoAudio = useCallback((forceMuted = false) => {
    const vid = videoRef.current;
    if (!vid) return;
    const targetVol = computeCinemaVideoVolume(volumeRef.current, mutedRef.current);
    vid.volume = targetVol;
    vid.muted = forceMuted || mutedRef.current || targetVol <= 0.001;
  }, []);

  const beginHandoff = useCallback((naturalEnd: boolean) => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    saveOpeningCinemaSeen();

    const vid = videoRef.current;
    if (vid) {
      try {
        vid.pause();
      } catch {
        // Ignore cleanup pause errors
      }
    }

    if (progressBarRef.current) {
      progressBarRef.current.style.transform = 'scaleX(1)';
    }
    document.body.dataset.introAct = String(OPENING_CINEMA_ACTS.length);
    document.body.dataset.introStep = String(OPENING_CINEMA_ACTS.length);
    document.body.dataset.introTotalSteps = String(OPENING_CINEMA_ACTS.length);
    document.body.dataset.introProgress = '1.00';

    setUi((prev) => ({
      ...prev,
      phase: 'dither_handoff',
      actIndex: OPENING_CINEMA_ACTS.length - 1,
      act: OPENING_CINEMA_ACTS[OPENING_CINEMA_ACTS.length - 1],
      subtitle: null,
      useEndframeBridge: naturalEnd && !fallbackModeRef.current,
    }));

    const durationMs = naturalEnd ? OPENING_CINEMA_TRANSITION_MS : OPENING_CINEMA_SKIP_TRANSITION_MS;
    if (handoffTimerRef.current !== null) {
      window.clearTimeout(handoffTimerRef.current);
    }
    handoffTimerRef.current = window.setTimeout(() => {
      handoffTimerRef.current = null;
      delete document.body.dataset.introAct;
      delete document.body.dataset.introStep;
      delete document.body.dataset.introTotalSteps;
      delete document.body.dataset.introProgress;
      onCompleteRef.current();
    }, durationMs);
  }, []);

  const requestSkip = useCallback(() => {
    if (finishedRef.current) return;
    const elapsedSec = (performance.now() - mountedAtRef.current) / 1000;
    if (!canSkipRef.current && elapsedSec < 1.0) return;
    ambientAudio.unlock();
    ambientAudio.playFlashlightClick(true);
    beginHandoff(false);
  }, [beginHandoff]);

  const unmuteAutoplayOnGesture = useCallback(() => {
    if (!autoplayMutedRef.current) return;
    autoplayMutedRef.current = false;
    ambientAudio.unlock();
    syncVideoAudio(false);
    setUi((prev) => (prev.autoplayMutedHint ? { ...prev, autoplayMutedHint: false } : prev));
  }, [syncVideoAudio]);

  // Keep `<video>` volume & mute live-synced whenever settings change
  useEffect(() => {
    syncVideoAudio(autoplayMutedRef.current);
  }, [masterVolume, muted, syncVideoAudio]);

  // Stop competing audio beds, preload endframe, start 1080p cinema playback, and drive rAF sync
  useEffect(() => {
    mountedAtRef.current = performance.now();
    ambientAudio.stopTitleBgm(0.25);
    ambientAudio.stop();

    // Publish initial verification probes immediately
    document.body.dataset.introAct = '1';
    document.body.dataset.introStep = '1';
    document.body.dataset.introTotalSteps = String(OPENING_CINEMA_ACTS.length);
    document.body.dataset.introProgress = '0.00';

    // Preload exact Act 4 endframe so the 0.45s 540p pixel-dither handoff has zero decode pop
    const preloadEndframe = new Image();
    preloadEndframe.src = OPENING_CINEMA_ENDFRAME_URL;

    const vid = videoRef.current;
    let cancelled = false;
    let rafId = 0;

    const enterFallbackMode = () => {
      if (cancelled || fallbackModeRef.current || finishedRef.current) return;
      fallbackModeRef.current = true;
      fallbackStartAtRef.current = performance.now();
      setUi((prev) =>
        prev.phase === 'fallback'
          ? prev
          : { ...prev, phase: 'fallback', autoplayMutedHint: false }
      );
    };

    if (vid) {
      syncVideoAudio(false);
      vid.currentTime = 0;
      const playPromise = vid.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch((err: unknown) => {
          if (cancelled || finishedRef.current) return;
          const name = err instanceof Error ? err.name : '';
          if (name === 'NotAllowedError') {
            // Browser blocked unmuted autoplay: immediately start muted & unmute on first gesture
            autoplayMutedRef.current = true;
            syncVideoAudio(true);
            setUi((prev) => ({ ...prev, autoplayMutedHint: true }));
            vid.play().catch(() => {
              enterFallbackMode();
            });
          } else {
            enterFallbackMode();
          }
        });
      }
    } else {
      enterFallbackMode();
    }

    // Safety watch: if headless browser neither fires error nor advances video readyState within 3.5s,
    // switch seamlessly into archival fallback cadence so the user/test is never stuck on black.
    const decodeGuardTimer = window.setTimeout(() => {
      if (cancelled || finishedRef.current || fallbackModeRef.current) return;
      const v = videoRef.current;
      if (!v || (v.readyState < 2 && v.currentTime < 0.05)) {
        enterFallbackMode();
      }
    }, 3500);

    const tick = (nowMs: number) => {
      if (cancelled || finishedRef.current) return;

      let currentSec = 0;
      let durationSec = OPENING_CINEMA_DEFAULT_DURATION_SEC;

      if (fallbackModeRef.current) {
        // Accelerated archival fallback (14s total across 4 acts) if video codec unavailable
        const elapsedFallbackSec = (nowMs - fallbackStartAtRef.current) / 1000;
        const fallbackDurationSec = 14;
        currentSec =
          (Math.min(fallbackDurationSec, elapsedFallbackSec) / fallbackDurationSec) *
          OPENING_CINEMA_DEFAULT_DURATION_SEC;
        durationSec = OPENING_CINEMA_DEFAULT_DURATION_SEC;
        if (elapsedFallbackSec >= fallbackDurationSec) {
          beginHandoff(false);
          return;
        }
      } else if (vid) {
        currentSec = Number.isFinite(vid.currentTime) ? vid.currentTime : 0;
        durationSec =
          Number.isFinite(vid.duration) && vid.duration > 1
            ? vid.duration
            : OPENING_CINEMA_DEFAULT_DURATION_SEC;
        if (vid.ended) {
          beginHandoff(true);
          return;
        }
      }

      const snap = evaluateOpeningCinemaPlayback(
        currentSec,
        durationSec,
        DEFAULT_OPENING_CINEMA_TIMELINE
      );
      const wallElapsedSec = (nowMs - mountedAtRef.current) / 1000;
      const effectiveCanSkip = snap.canSkip || wallElapsedSec >= 1.0;
      canSkipRef.current = effectiveCanSkip;

      // Update high-frequency progress bar & dataset probes directly (zero React re-renders!)
      if (progressBarRef.current) {
        progressBarRef.current.style.transform = `scaleX(${snap.progress.toFixed(4)})`;
      }
      const nextActStr = String(snap.actStep);
      const nextProgStr = snap.progress.toFixed(2);
      if (document.body.dataset.introAct !== nextActStr) {
        document.body.dataset.introAct = nextActStr;
        document.body.dataset.introStep = nextActStr;
      }
      if (document.body.dataset.introProgress !== nextProgStr) {
        document.body.dataset.introProgress = nextProgStr;
      }

      // Commit React state ONLY on discrete chapter / subtitle / skip-unlock changes
      const subId = snap.subtitle?.id ?? null;
      const last = lastDiscreteRef.current;
      if (
        last.actIndex !== snap.actIndex ||
        last.subtitleId !== subId ||
        last.canSkip !== effectiveCanSkip
      ) {
        last.actIndex = snap.actIndex;
        last.subtitleId = subId;
        last.canSkip = effectiveCanSkip;
        setUi((prev) => ({
          ...prev,
          actIndex: snap.actIndex,
          act: snap.act,
          subtitle: snap.subtitle,
          canSkip: effectiveCanSkip,
        }));
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(decodeGuardTimer);
      if (handoffTimerRef.current !== null) {
        window.clearTimeout(handoffTimerRef.current);
        handoffTimerRef.current = null;
      }
      if (vid) {
        try {
          vid.pause();
        } catch {
          // Ignore cleanup errors
        }
      }
      delete document.body.dataset.introAct;
      delete document.body.dataset.introStep;
      delete document.body.dataset.introTotalSteps;
      delete document.body.dataset.introProgress;
    };
  }, [beginHandoff, syncVideoAudio]);

  // Keyboard shortcuts: `Esc` skips cleanly after 1.0s; any key/pointer unlocks browser muted autoplay
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (autoplayMutedRef.current) {
        unmuteAutoplayOnGesture();
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        requestSkip();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [requestSkip, unmuteAutoplayOnGesture]);

  const accentColor =
    ui.act.accentTone === 'crimson'
      ? '#e2564b'
      : ui.act.accentTone === 'phosphor'
        ? '#86d494'
        : '#dfb862';

  const fallbackBackdropUrl =
    INTRO_STORY_ACTS[Math.min(INTRO_STORY_ACTS.length - 1, Math.max(0, ui.actIndex))]?.imageUrl ??
    INTRO_STORY_ACTS[0].imageUrl;

  const isHandoff = ui.phase === 'dither_handoff';

  return (
    <div
      ref={handoffRootRef}
      data-testid="opening-intro-overlay"
      data-cinema-phase={ui.phase}
      role="dialog"
      aria-modal="true"
      aria-label="幸福里 404 开场电影"
      onPointerDown={unmuteAutoplayOnGesture}
      className="fixed inset-0 z-50 flex flex-col justify-between overflow-hidden bg-[#020303] select-none"
    >
      {/* Full-Bleed 1080p 1999 Cinema Video Stage */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden bg-black">
        <video
          ref={videoRef}
          src={OPENING_CINEMA_VIDEO_URL}
          playsInline
          preload="auto"
          onEnded={() => beginHandoff(true)}
          onError={() => {
            if (!fallbackModeRef.current && !finishedRef.current) {
              fallbackModeRef.current = true;
              fallbackStartAtRef.current = performance.now();
              setUi((prev) => ({ ...prev, phase: 'fallback', autoplayMutedHint: false }));
            }
          }}
          className={`h-full w-full object-cover transition-opacity duration-300 ${
            ui.phase === 'fallback' ? 'opacity-0' : 'opacity-100'
          }`}
        />

        {/* Graceful Archival Fallback if headless/unsupported env cannot play WebM */}
        {ui.phase === 'fallback' && (
          <div className="absolute inset-0">
            <img
              src={fallbackBackdropUrl}
              alt=""
              referrerPolicy="no-referrer"
              className="h-full w-full scale-[1.04] object-cover opacity-45"
            />
            <div
              className="absolute inset-0"
              style={{
                background:
                  'radial-gradient(ellipse at 50% 48%, rgba(4, 6, 5, 0.35) 0%, rgba(2, 3, 3, 0.92) 85%)',
              }}
            />
          </div>
        )}

        {/* Subtle Top & Bottom Cinema Readability Scrims (preserve 35mm photography!) */}
        <div
          className="absolute inset-x-0 top-0 h-28"
          aria-hidden="true"
          style={{
            background:
              'linear-gradient(180deg, rgba(2, 3, 3, 0.78) 0%, rgba(2, 3, 3, 0.28) 55%, rgba(2, 3, 3, 0) 100%)',
          }}
        />
        <div
          className="absolute inset-x-0 bottom-0 h-40"
          aria-hidden="true"
          style={{
            background:
              'linear-gradient(0deg, rgba(2, 3, 3, 0.86) 0%, rgba(2, 3, 3, 0.38) 55%, rgba(2, 3, 3, 0) 100%)',
          }}
        />
      </div>

      {/* 0.45s 540p Bayer Pixel-Dither Bridge (0 -> 1) from Act 4 Lit Endframe into Seated TapeDeskOverlay,
          or clean 0.32s fade-to-black (0 -> 1) when skipping early so skipped video frames never bleed back! */}
      {isHandoff && (
        <div
          data-testid="opening-cinema-handoff"
          data-handoff-mode={ui.useEndframeBridge ? 'endframe_dither' : 'skip_fade'}
          className="pointer-events-none absolute inset-0 z-30 overflow-hidden bg-[#030305]"
          style={{
            opacity: 0,
            animation: ui.useEndframeBridge
              ? `openingCinemaDitherIn ${OPENING_CINEMA_TRANSITION_MS}ms steps(9, end) forwards`
              : `openingCinemaSkipFadeIn ${OPENING_CINEMA_SKIP_TRANSITION_MS}ms ease-out forwards`,
          }}
          aria-hidden="true"
        >
          {ui.useEndframeBridge && (
            <img
              src={OPENING_CINEMA_ENDFRAME_URL}
              alt=""
              className="pixel-retro-canvas h-full w-full object-cover"
              style={{
                imageRendering: 'pixelated',
                filter: 'contrast(1.08) saturate(0.92)',
              }}
            />
          )}
          {/* Crisp 540p 4x4 Bayer checkerboard dither veil matching TapeDeskOverlay pixel aesthetic */}
          <div
            className={`absolute inset-0 ${ui.useEndframeBridge ? 'opacity-45' : 'opacity-25'}`}
            style={{
              backgroundImage:
                'repeating-conic-gradient(rgba(4, 5, 6, 0.55) 0% 25%, transparent 0% 50%), repeating-linear-gradient(0deg, rgba(190, 212, 198, 0.12) 0px, rgba(190, 212, 198, 0.12) 1px, transparent 1px, transparent 3px)',
              backgroundSize: '4px 4px, 100% 3px',
            }}
          />
        </div>
      )}

      {/* Top Cinema Chapter Header & Restrained Skip Control */}
      <header
        className={`relative z-20 flex items-start justify-between gap-4 px-6 py-5 transition-opacity duration-300 sm:px-10 ${
          isHandoff ? 'opacity-0' : 'opacity-100'
        }`}
      >
        {/* 4-Act Chapter Marker */}
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2.5 font-mono-meter text-[11px] tracking-[0.24em] text-[#d5ccb8]/85">
            <span
              className="inline-block h-1.5 w-1.5 rounded-full"
              style={{
                backgroundColor: accentColor,
                boxShadow: `0 0 8px ${accentColor}`,
              }}
              aria-hidden="true"
            />
            <span>第 {ui.actIndex + 1} / {OPENING_CINEMA_ACTS.length} 幕</span>
            <span className="text-[#8e8676]/60" aria-hidden="true">
              ·
            </span>
            <span className="font-serif-cn font-semibold tracking-[0.22em] text-[#f3ebd8]">
              {ui.act.title}
            </span>
          </div>
          <div className="font-mono-meter pl-4 text-[10px] tracking-[0.2em] text-[#b4ab97]/75">
            {ui.act.dateCode}
          </div>
        </div>

        {/* Right Controls: Autoplay Audio Unlock Hint + 4-Act Dots + Skip Button */}
        <div className="flex items-center gap-3">
          {ui.autoplayMutedHint && (
            <button
              type="button"
              onClick={unmuteAutoplayOnGesture}
              className="flex cursor-pointer items-center gap-1.5 border border-[#dfb862]/45 bg-black/65 px-3 py-1.5 font-mono-meter text-[11px] tracking-[0.14em] text-[#f4e4bd] backdrop-blur-sm transition hover:border-[#dfb862] hover:bg-black/85"
            >
              <Volume2 className="h-3.5 w-3.5 text-[#dfb862]" aria-hidden="true" />
              <span>点击开启电影声轨</span>
            </button>
          )}

          {/* Minimal 4-Act Chapter Markers */}
          <div className="hidden items-center gap-1.5 sm:flex" aria-hidden="true">
            {OPENING_CINEMA_ACTS.map((item) => {
              const active = item.index === ui.actIndex;
              const passed = item.index < ui.actIndex;
              return (
                <span
                  key={item.id}
                  className="h-[3px] transition-all duration-300"
                  style={{
                    width: active ? '22px' : '10px',
                    backgroundColor: active
                      ? accentColor
                      : passed
                        ? 'rgba(218, 208, 186, 0.55)'
                        : 'rgba(148, 144, 132, 0.25)',
                  }}
                />
              );
            })}
          </div>

          <button
            type="button"
            data-testid="skip-intro-button"
            disabled={!ui.canSkip}
            onClick={(e) => {
              e.stopPropagation();
              requestSkip();
            }}
            className={`whitespace-nowrap border px-3.5 py-1.5 font-mono-meter text-[11px] tracking-[0.18em] backdrop-blur-sm transition-all duration-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#e2b857] ${
              ui.canSkip
                ? 'cursor-pointer border-[#d8cfb8]/35 bg-black/55 text-[#ded6c3]/90 opacity-90 hover:border-[#e2b857]/75 hover:bg-black/80 hover:text-white'
                : 'cursor-default border-[#d8cfb8]/12 bg-black/25 text-[#8a8478]/45 opacity-40'
            }`}
          >
            跳过开场 (Esc)
          </button>
        </div>
      </header>

      {/* Bottom 1999 Theatrical Chinese Subtitles & Hairline Timeline Progress */}
      <footer
        className={`relative z-20 flex flex-col items-center px-6 pb-5 transition-opacity duration-300 sm:px-12 sm:pb-6 ${
          isHandoff ? 'opacity-0' : 'opacity-100'
        }`}
      >
        <div
          data-testid="opening-cinema-subtitle"
          aria-live="polite"
          className="mb-4 flex min-h-[58px] max-w-3xl items-center justify-center text-center"
        >
          {ui.subtitle && (
            <p
              key={ui.subtitle.id}
              className={`font-serif-cn px-4 py-1.5 text-base leading-relaxed tracking-[0.14em] [text-shadow:0_2px_6px_rgba(0,0,0,0.98),0_0_16px_rgba(0,0,0,0.9)] sm:text-[21px] ${
                ui.subtitle.tone === 'urgent'
                  ? 'text-[#f8ded6]'
                  : ui.subtitle.tone === 'dialogue'
                    ? 'text-[#f8f0da]'
                    : 'text-[#ece6d6]'
              }`}
            >
              {ui.subtitle.speaker && (
                <span className="mr-2 font-mono-meter text-xs tracking-[0.2em] text-[#e0b868] sm:text-sm">
                  {ui.subtitle.speaker}
                </span>
              )}
              <span>{ui.subtitle.text}</span>
            </p>
          )}
        </div>

        {/* Ultra-thin cinema playback hairline (driven via ref in rAF, zero React re-renders) */}
        <div className="h-[2px] w-full max-w-5xl overflow-hidden bg-[#d8cfb8]/15" aria-hidden="true">
          <div
            ref={progressBarRef}
            className="h-full w-full origin-left will-change-transform"
            style={{
              transform: 'scaleX(0)',
              backgroundColor: accentColor,
            }}
          />
        </div>
      </footer>

      <style>{`
        @keyframes openingCinemaDitherIn {
          0% { opacity: 0; filter: contrast(1.02) brightness(1); }
          55% { opacity: 0.62; filter: contrast(1.1) brightness(0.98); }
          100% { opacity: 1; filter: contrast(1.14) brightness(0.96); }
        }
        @keyframes openingCinemaSkipFadeIn {
          0% { opacity: 0; }
          100% { opacity: 1; }
        }
      `}</style>
    </div>
  );
};
