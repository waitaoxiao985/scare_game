import React, { useEffect, useRef, useState } from 'react';
import { GAME_META } from '../data/gameData';
import {
  CRT_BOOT_MIN_DURATION_MS,
  evaluateBootProgress,
} from '../utils/introSequenceEngine';

interface TitleBootLoaderProps {
  coverImageUrl: string;
  onComplete: () => void;
}

const TOTAL_SEGMENTS = 24;

/**
 * 1999 CRT green-phosphor boot self-check curtain shown once on initial homepage entry.
 * Tracks real cover image decode & document.fonts readiness with a smooth readable cadence,
 * placing the segmented phosphor progress bar cleanly in the lower-center safe band.
 */
export const TitleBootLoader: React.FC<TitleBootLoaderProps> = ({
  coverImageUrl,
  onComplete,
}) => {
  const [percent, setPercent] = useState(0);
  const [label, setLabel] = useState('城南供电所夜间终端启动中');
  const [fadingOut, setFadingOut] = useState(false);
  const completedRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    let rafId = 0;
    let fadeTimer = 0;
    let imageReady = false;
    let fontsReady = false;

    const startMs = performance.now();
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const minDuration = prefersReducedMotion ? 520 : CRT_BOOT_MIN_DURATION_MS;

    // 1. Preload & decode primary homepage cover image
    const img = new Image();
    img.onload = () => {
      imageReady = true;
    };
    img.onerror = () => {
      imageReady = true;
    };
    img.src = coverImageUrl;
    if (img.complete) {
      imageReady = true;
    }

    // 2. Track webfont readiness
    if (typeof document !== 'undefined' && 'fonts' in document && document.fonts?.ready) {
      document.fonts.ready.then(
        () => {
          fontsReady = true;
        },
        () => {
          fontsReady = true;
        }
      );
    } else {
      fontsReady = true;
    }

    // Safety ceiling so slow/offline environments never stall below 100%
    const safetyTimer = window.setTimeout(() => {
      imageReady = true;
      fontsReady = true;
    }, 2600);

    let lastPercent = -1;
    let lastLabel = '';

    const step = (now: number) => {
      if (cancelled) return;
      const elapsed = now - startMs;
      const assetRatio = (imageReady ? 0.65 : 0.15) + (fontsReady ? 0.35 : 0.1);
      const snap = evaluateBootProgress(Math.min(1, assetRatio), elapsed, minDuration);

      if (snap.percent !== lastPercent) {
        lastPercent = snap.percent;
        setPercent(snap.percent);
        document.body.dataset.bootProgress = String(snap.percent);
      }
      if (snap.label !== lastLabel) {
        lastLabel = snap.label;
        setLabel(snap.label);
      }

      if (snap.complete) {
        if (!completedRef.current) {
          completedRef.current = true;
          setFadingOut(true);
          fadeTimer = window.setTimeout(() => {
            if (!cancelled) {
              delete document.body.dataset.bootProgress;
              onComplete();
            }
          }, prefersReducedMotion ? 120 : 320);
        }
        return;
      }

      rafId = window.requestAnimationFrame(step);
    };

    rafId = window.requestAnimationFrame(step);

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(safetyTimer);
      window.clearTimeout(fadeTimer);
      delete document.body.dataset.bootProgress;
    };
  }, [coverImageUrl, onComplete]);

  const activeSegments = Math.round((percent / 100) * TOTAL_SEGMENTS);

  return (
    <div
      data-testid="title-boot-loader"
      role="status"
      aria-live="polite"
      aria-label={`首页资源加载中 ${percent}%`}
      className={`fixed inset-0 z-50 flex flex-col items-center justify-between bg-[#040806] px-6 py-12 transition-opacity duration-300 ${
        fadingOut ? 'pointer-events-none opacity-0' : 'opacity-100'
      }`}
    >
      {/* Subtle 1999 CRT phosphor vignette & horizontal scanlines */}
      <div
        className="pointer-events-none absolute inset-0"
        aria-hidden="true"
        style={{
          background:
            'radial-gradient(ellipse at 50% 44%, rgba(62, 118, 76, 0.14) 0%, rgba(7, 14, 10, 0.65) 56%, rgba(2, 4, 3, 0.98) 100%)',
        }}
      />
      <div
        className="pointer-events-none absolute inset-0 opacity-30"
        aria-hidden="true"
        style={{
          backgroundImage:
            'repeating-linear-gradient(0deg, rgba(123, 181, 126, 0.12) 0px, rgba(123, 181, 126, 0.12) 1px, transparent 1px, transparent 3px)',
        }}
      />

      {/* Top quiet archival header */}
      <div className="relative z-10 font-mono-meter text-[11px] tracking-[0.26em] text-[#7bb57e]/75">
        {GAME_META.edition} · {GAME_META.docNo}
      </div>

      {/* Center focal title mark */}
      <div className="relative z-10 flex flex-col items-center text-center">
        <div className="font-mono-meter text-xs tracking-[0.34em] text-[#7bb57e]/80">
          {GAME_META.stampDate}
        </div>
        <h1 className="font-serif-cn mt-3 text-4xl font-bold tracking-[0.26em] text-[#e6eedf] sm:text-5xl">
          {GAME_META.title}
        </h1>
        <div className="mt-2 h-[1px] w-28 bg-[#588060]/55" aria-hidden="true" />
        <p className="font-serif-cn mt-2.5 text-sm tracking-[0.32em] text-[#a7bda2]">
          {GAME_META.subtitle}
        </p>
      </div>

      {/* Lower-Center 1999 CRT Green-Phosphor Self-Check Progress Bar */}
      <div className="relative z-10 mb-4 w-full max-w-[390px]">
        <div className="mb-2 flex items-baseline justify-between gap-4">
          <span className="font-mono-meter truncate text-xs tracking-[0.12em] text-[#9ed2a1]">
            {label}
          </span>
          <span
            data-testid="boot-progress-percent"
            className="font-mono-meter shrink-0 text-sm font-semibold tabular-nums tracking-[0.1em] text-[#b8edb9]"
          >
            {percent}%
          </span>
        </div>

        {/* Segmented CRT Phosphor Track */}
        <div
          className="grid gap-[3px] border border-[#588060]/55 bg-[#060e09] p-1.5 shadow-[0_0_24px_rgba(92,168,104,0.12)]"
          style={{ gridTemplateColumns: `repeat(${TOTAL_SEGMENTS}, minmax(0, 1fr))` }}
          aria-hidden="true"
        >
          {Array.from({ length: TOTAL_SEGMENTS }).map((_, idx) => {
            const lit = idx < activeSegments;
            const isLead = idx === activeSegments - 1 && percent < 100;
            return (
              <div
                key={idx}
                className="h-3"
                style={{
                  backgroundColor: isLead ? '#c4f7c6' : lit ? '#7bb57e' : '#122017',
                  opacity: lit ? 1 : 0.65,
                  boxShadow: lit ? '0 0 8px rgba(123, 181, 126, 0.45)' : 'none',
                }}
              />
            );
          })}
        </div>

        <div className="mt-2 flex items-center justify-between font-mono-meter text-[10px] tracking-[0.18em] text-[#6d8a71]">
          <span>幸福里四号楼 · 1F—7F 巡检线路</span>
          <span>CRT 绿磷自检</span>
        </div>
      </div>
    </div>
  );
};
