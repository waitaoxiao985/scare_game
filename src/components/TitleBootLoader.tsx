import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ambientAudio } from '../audio/ambientAudio';
import { GAME_META } from '../data/gameData';
import {
  getGlobalPreloadProgress,
  startGlobalAssetPreload,
  type GlobalPreloadProgress,
} from '../scene/globalAssetPreloader';
import {
  STARTUP_MIN_DURATION_MS,
  STARTUP_REDUCED_MOTION_DURATION_MS,
  STARTUP_SPLASH_CARDS,
  computeStartupPreloadSnapshot,
  type StartupPreloadSnapshot,
} from '../utils/startupPreloadEngine';

interface TitleBootLoaderProps {
  coverImageUrl: string;
  coverImageUrls?: readonly string[];
  onComplete: () => void;
}

/**
 * 1999 archival film darkroom mandatory startup preloader shown BEFORE the minimal title screen
 * and 3D VHS desk hub.
 *
 * Opens with a prominent slow-fade《幸福里 404》title reveal (with「夜间抄表守则 · 1999 磁带档案」),
 * followed by the headphones/photosensitivity advisory and VCR preload screen, anchored by a
 * real-driven mandatory progress bar (0% → 100%). Priority-starts title BGM on frame 1.
 */
export const TitleBootLoader: React.FC<TitleBootLoaderProps> = ({
  coverImageUrl,
  coverImageUrls,
  onComplete,
}) => {
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  const mergedCoverUrls = useMemo(() => {
    const list: string[] = [];
    if (coverImageUrl) list.push(coverImageUrl);
    if (coverImageUrls) {
      for (let i = 0; i < coverImageUrls.length; i++) {
        const u = coverImageUrls[i];
        if (u && !list.includes(u)) list.push(u);
      }
    }
    return list;
  }, [coverImageUrl, coverImageUrls]);

  const coverUrlsKey = mergedCoverUrls.join('\n');

  const [snapshot, setSnapshot] = useState<StartupPreloadSnapshot>(() =>
    computeStartupPreloadSnapshot(
      {
        bgmReady: false,
        sfxReady: false,
        coverReady: false,
        fontsReady: false,
        glbProgress: 0,
      },
      0,
      STARTUP_MIN_DURATION_MS
    )
  );
  const [subsystemFlags, setSubsystemFlags] = useState<{
    bgm: boolean;
    sfx: boolean;
    glbDone: boolean;
  }>({ bgm: false, sfx: false, glbDone: false });
  const [fadingOut, setFadingOut] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);

  const completedRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    let rafId = 0;
    let fadeTimer = 0;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    setReducedMotion(prefersReducedMotion);
    const minDuration = prefersReducedMotion
      ? STARTUP_REDUCED_MOTION_DURATION_MS
      : STARTUP_MIN_DURATION_MS;

    const startMs = performance.now();
    let latestProgress: GlobalPreloadProgress = getGlobalPreloadProgress();

    // Web browser fallback: unlock decoded BGM on any pointer/key interaction during boot
    // without allowing the mandatory preload curtain to be skipped.
    const handleGestureUnlock = () => {
      if (!ambientAudio.isUnlocked()) {
        ambientAudio.unlock();
      }
    };
    window.addEventListener('pointerdown', handleGestureUnlock, { passive: true, capture: true });
    window.addEventListener('keydown', handleGestureUnlock, { passive: true, capture: true });

    void startGlobalAssetPreload(mergedCoverUrls, (next) => {
      if (cancelled) return;
      latestProgress = next;
      const nextGlbDone = next.glbRatio >= 1;
      setSubsystemFlags((prev) =>
        prev.bgm === next.bgmReady &&
        prev.sfx === next.sfxReady &&
        prev.glbDone === nextGlbDone
          ? prev
          : { bgm: next.bgmReady, sfx: next.sfxReady, glbDone: nextGlbDone }
      );
    });

    let lastPercent = -1;
    let lastCardIndex = -1;
    let lastOpacityBucket = -1;
    let lastLabel = '';

    const step = (now: number) => {
      if (cancelled) return;
      const elapsed = now - startMs;
      const nextSnap = computeStartupPreloadSnapshot(
        {
          bgmReady: latestProgress.bgmReady,
          sfxReady: latestProgress.sfxReady,
          coverReady: latestProgress.coverReady,
          fontsReady: latestProgress.fontsReady,
          glbProgress: latestProgress.glbRatio,
        },
        elapsed,
        minDuration
      );

      const opacityBucket = Math.round(nextSnap.cardOpacity * 100);
      if (
        nextSnap.percent !== lastPercent ||
        nextSnap.cardIndex !== lastCardIndex ||
        opacityBucket !== lastOpacityBucket ||
        nextSnap.statusLabel !== lastLabel
      ) {
        if (nextSnap.percent !== lastPercent) {
          document.body.dataset.bootProgress = String(nextSnap.percent);
        }
        lastPercent = nextSnap.percent;
        lastCardIndex = nextSnap.cardIndex;
        lastOpacityBucket = opacityBucket;
        lastLabel = nextSnap.statusLabel;
        setSnapshot(nextSnap);
      }

      if (nextSnap.complete) {
        if (!completedRef.current) {
          completedRef.current = true;
          setFadingOut(true);
          fadeTimer = window.setTimeout(
            () => {
              if (!cancelled) {
                delete document.body.dataset.bootProgress;
                onCompleteRef.current();
              }
            },
            prefersReducedMotion ? 120 : 380
          );
        }
        return;
      }

      rafId = window.requestAnimationFrame(step);
    };

    rafId = window.requestAnimationFrame(step);

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(fadeTimer);
      window.removeEventListener('pointerdown', handleGestureUnlock, true);
      window.removeEventListener('keydown', handleGestureUnlock, true);
      delete document.body.dataset.bootProgress;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coverUrlsKey]);

  const { card, cardIndex, cardOpacity, percent, statusLabel } = snapshot;

  const accentRuleColor =
    card.id === 'archive-label'
      ? 'rgba(194, 58, 48, 0.72)'
      : card.id === 'advisory'
        ? 'rgba(216, 178, 102, 0.56)'
        : 'rgba(132, 184, 138, 0.56)';

  const eyebrowColor =
    card.id === 'archive-label'
      ? 'text-[#cbc4b2]/85'
      : card.id === 'advisory'
        ? 'text-[#d9bd82]/85'
        : 'text-[#8ec293]/85';

  const cardShiftY = reducedMotion ? 0 : (1 - cardOpacity) * 6;
  const isHeroTitleCard = card.id === 'archive-label';

  return (
    <div
      data-testid="title-boot-loader"
      role="status"
      aria-live="polite"
      aria-label={`启动资源预载中 ${percent}%`}
      className={`fixed inset-0 z-50 flex flex-col justify-between overflow-hidden bg-[#050504] px-6 py-9 text-[#e8e3d5] transition-opacity duration-[380ms] select-none sm:px-12 sm:py-11 ${
        fadingOut ? 'pointer-events-none opacity-0' : 'opacity-100'
      }`}
    >
      {/* 1999 Archival Film Darkroom Vignette */}
      <div
        className="pointer-events-none absolute inset-0"
        aria-hidden="true"
        style={{
          background:
            'radial-gradient(ellipse 70% 60% at 50% 45%, rgba(34, 30, 25, 0.34) 0%, rgba(10, 10, 8, 0.82) 56%, rgba(2, 2, 2, 0.99) 100%)',
        }}
      />

      {/* Subtle fine archival scanline haze */}
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.14]"
        aria-hidden="true"
        style={{
          backgroundImage:
            'repeating-linear-gradient(0deg, rgba(226, 218, 198, 0.08) 0px, rgba(226, 218, 198, 0.08) 1px, transparent 1px, transparent 3px)',
        }}
      />

      {/* Subtle vintage frame registration corners */}
      <div className="pointer-events-none absolute inset-5 sm:inset-7" aria-hidden="true">
        <span className="absolute top-0 left-0 h-3 w-3 border-t border-l border-[#a39c88]/22" />
        <span className="absolute top-0 right-0 h-3 w-3 border-t border-r border-[#a39c88]/22" />
        <span className="absolute bottom-0 left-0 h-3 w-3 border-b border-l border-[#a39c88]/22" />
        <span className="absolute right-0 bottom-0 h-3 w-3 border-r border-b border-[#a39c88]/22" />
      </div>

      {/* Top archival film leader header */}
      <header className="relative z-10 flex items-center justify-between font-mono-meter text-[10px] tracking-[0.26em] text-[#8d8878]/70 sm:text-[11px]">
        <span className="flex items-center gap-2">
          <span
            className="inline-block h-1.5 w-1.5 rounded-full bg-[#b83f35]/85"
            aria-hidden="true"
          />
          <span>{GAME_META.docNo}</span>
        </span>
        <span className="hidden sm:inline">{GAME_META.stampDate}</span>
        <span>
          REEL 0{cardIndex + 1} / 0{STARTUP_SPLASH_CARDS.length}
        </span>
      </header>

      {/* Center slow-paced 3-act cinema card */}
      <section
        data-boot-card={card.id}
        className="relative z-10 mx-auto flex w-full max-w-[680px] flex-1 flex-col items-center justify-center px-2 text-center"
      >
        <div
          className="flex flex-col items-center will-change-[opacity,transform]"
          style={{
            opacity: cardOpacity,
            transform: `translate3d(0, ${cardShiftY.toFixed(2)}px, 0)`,
          }}
        >
          {isHeroTitleCard ? (
            <>
              <h1 className="font-serif-cn flex items-baseline justify-center gap-3 text-5xl font-bold tracking-[0.22em] text-[#f3ede0] drop-shadow-[0_10px_28px_rgba(0,0,0,0.85)] sm:gap-4 sm:text-6xl">
                <span>幸福里</span>
                <span className="font-mono-meter tracking-[0.12em] text-[#c93c32]">404</span>
              </h1>
              <p
                className={`font-serif-cn mt-4 text-sm tracking-[0.34em] sm:text-base ${eyebrowColor}`}
              >
                {card.eyebrow}
              </p>
            </>
          ) : (
            <>
              <p
                className={`font-mono-meter text-[11px] tracking-[0.28em] uppercase ${eyebrowColor}`}
              >
                {card.eyebrow}
              </p>
              <h1 className="font-serif-cn mt-4 text-2xl font-semibold tracking-[0.18em] text-[#f1ebdc] sm:text-[32px] sm:leading-[1.35]">
                {card.title}
              </h1>
            </>
          )}

          <div
            className="my-5 h-px w-24"
            aria-hidden="true"
            style={{ backgroundColor: accentRuleColor }}
          />

          <p className="font-serif-cn max-w-[540px] text-sm leading-[1.95] tracking-[0.14em] text-[#b4aea0] sm:text-[15px]">
            {card.body}
          </p>

          {/* Subtle real subsystem readiness chips on Card 2 (VCR Preload Screen) */}
          {card.id === 'tape-preload' && (
            <div className="mt-7 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 font-mono-meter text-[11px] tracking-[0.18em]">
              <span className={subsystemFlags.bgm ? 'text-[#9cc99f]' : 'text-[#757063]'}>
                {subsystemFlags.bgm ? '●' : '○'} 档案配乐
              </span>
              <span className={subsystemFlags.sfx ? 'text-[#9cc99f]' : 'text-[#757063]'}>
                {subsystemFlags.sfx ? '●' : '○'} 核心音库
              </span>
              <span className={subsystemFlags.glbDone ? 'text-[#9cc99f]' : 'text-[#757063]'}>
                {subsystemFlags.glbDone ? '●' : '○'} 七层模型缓存
              </span>
            </div>
          )}
        </div>

        {/* Minimal 3-reel progress hairlines */}
        <div className="mt-10 flex items-center gap-2.5" aria-hidden="true">
          {STARTUP_SPLASH_CARDS.map((item, idx) => {
            const active = idx === cardIndex;
            const past = idx < cardIndex;
            return (
              <span
                key={item.id}
                className="h-[2px] transition-all duration-500"
                style={{
                  width: active ? '28px' : '12px',
                  backgroundColor: active
                    ? 'rgba(232, 224, 204, 0.78)'
                    : past
                      ? 'rgba(150, 145, 130, 0.48)'
                      : 'rgba(150, 145, 130, 0.18)',
                }}
              />
            );
          })}
        </div>
      </section>

      {/* Bottom restrained, real-driven mandatory preload progress bar */}
      <footer className="relative z-10 mx-auto w-full max-w-[520px]">
        <div className="mb-2 flex items-baseline justify-between gap-4">
          <span className="font-mono-meter truncate text-[11px] tracking-[0.12em] text-[#b4b0a0] sm:text-xs">
            {statusLabel}
          </span>
          <span
            data-testid="boot-progress-percent"
            className="font-mono-meter shrink-0 text-xs font-semibold tabular-nums tracking-[0.14em] text-[#e6e0ce] sm:text-sm"
          >
            {percent}%
          </span>
        </div>

        <div
          className="relative h-[5px] w-full overflow-hidden border border-[#8e8876]/30 bg-[#12120f]"
          aria-hidden="true"
        >
          <div
            className="h-full will-change-[width]"
            style={{
              width: `${percent}%`,
              background:
                'linear-gradient(90deg, rgba(162, 54, 46, 0.86) 0%, rgba(196, 184, 158, 0.94) 84%, rgba(242, 236, 218, 0.98) 100%)',
              boxShadow: '0 0 10px rgba(214, 188, 162, 0.3)',
            }}
          />
        </div>

        <div className="mt-2.5 flex items-center justify-between font-mono-meter text-[10px] tracking-[0.18em] text-[#736f62]">
          <span>幸福里四号楼 · 1F—7F 资产预载</span>
          <span>完成后自动进入主菜单</span>
        </div>
      </footer>
    </div>
  );
};
