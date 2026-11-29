import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ambientAudio } from '../audio/ambientAudio';
import {
  evaluateIntroTimeline,
  INTRO_STORY_ACTS,
  INTRO_TOTAL_DURATION_MS,
} from '../utils/introSequenceEngine';

interface OpeningIntroOverlayProps {
  onComplete: () => void;
}

/**
 * 10.5-second 4-act 1999 cinematic story opening sequence played when starting patrol.
 * Explains why Building 4 was sealed, what happened to Lao Zhou, and what is unfolding tonight,
 * complete with archival key-art parallax, CRT scanlines, procedural audio cues, and skip support.
 */
export const OpeningIntroOverlay: React.FC<OpeningIntroOverlayProps> = ({ onComplete }) => {
  const [actIndex, setActIndex] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState(() => Math.ceil(INTRO_TOTAL_DURATION_MS / 1000));
  const [closing, setClosing] = useState(false);

  const finishedRef = useRef(false);
  const startedAtRef = useRef<number>(0);
  const lastCueActRef = useRef<number>(-1);
  const lastStateActRef = useRef<number>(0);
  const lastSecondsLeftRef = useRef<number>(Math.ceil(INTRO_TOTAL_DURATION_MS / 1000));

  const backdropImgRef = useRef<HTMLImageElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const bloomRef = useRef<HTMLDivElement | null>(null);
  const progressBarRef = useRef<HTMLDivElement | null>(null);

  const finishIntro = useCallback(() => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    setClosing(true);
    window.setTimeout(() => {
      delete document.body.dataset.introAct;
      delete document.body.dataset.introProgress;
      onComplete();
    }, 260);
  }, [onComplete]);

  useEffect(() => {
    // Preload all archival backdrop images so act cuts are instant
    const seenUrls = new Set<string>();
    for (const storyAct of INTRO_STORY_ACTS) {
      if (!seenUrls.has(storyAct.imageUrl)) {
        seenUrls.add(storyAct.imageUrl);
        const preload = new Image();
        preload.src = storyAct.imageUrl;
      }
    }

    let rafId = 0;
    const startMs = performance.now();
    startedAtRef.current = startMs;
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const triggerActAudio = (idx: number) => {
      if (lastCueActRef.current === idx) return;
      lastCueActRef.current = idx;
      const storyAct = INTRO_STORY_ACTS[idx];
      if (!storyAct) return;
      if (storyAct.cue === 'paper_flip') {
        ambientAudio.playPaperFlip();
      } else if (storyAct.cue === 'gate_lock') {
        ambientAudio.playStomp();
      } else if (storyAct.cue === 'flashlight_click') {
        ambientAudio.playFlashlightClick(true);
      }
    };

    triggerActAudio(0);

    const tick = (now: number) => {
      if (finishedRef.current) return;
      const elapsed = now - startMs;
      const next = evaluateIntroTimeline(elapsed);

      // Update React state ONLY when discrete act or whole-second countdown changes
      if (next.actIndex !== lastStateActRef.current) {
        lastStateActRef.current = next.actIndex;
        setActIndex(next.actIndex);
      }
      const nextSecondsLeft = Math.max(
        0,
        Math.ceil(((1 - next.totalProgress) * INTRO_TOTAL_DURATION_MS) / 1000)
      );
      if (nextSecondsLeft !== lastSecondsLeftRef.current) {
        lastSecondsLeftRef.current = nextSecondsLeft;
        setSecondsLeft(nextSecondsLeft);
      }

      // Apply continuous 60fps visual motion directly to DOM refs (zero React reconciliation)
      const kenBurnsScale = prefersReducedMotion ? 1.03 : 1.02 + next.actProgress * 0.065;
      if (backdropImgRef.current) {
        backdropImgRef.current.style.opacity = (0.36 * next.actOpacity).toFixed(3);
        backdropImgRef.current.style.transform = `scale(${kenBurnsScale.toFixed(4)})`;
      }
      if (stageRef.current) {
        stageRef.current.style.opacity = next.actOpacity.toFixed(3);
      }
      if (bloomRef.current) {
        bloomRef.current.style.opacity =
          next.actIndex === 3 ? (next.actProgress * 0.44).toFixed(3) : '0';
      }
      if (progressBarRef.current) {
        progressBarRef.current.style.transform = `scaleX(${next.totalProgress.toFixed(4)})`;
      }

      document.body.dataset.introAct = String(next.actIndex + 1);
      document.body.dataset.introProgress = next.totalProgress.toFixed(2);
      triggerActAudio(next.actIndex);

      if (next.finished) {
        finishIntro();
        return;
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);

    const onKeyDown = (e: KeyboardEvent) => {
      // Short 280ms guard so the Enter/Space press that clicked "开始巡楼" never skips Act 1
      if (performance.now() - startedAtRef.current < 280) return;
      if (e.key === ' ' || e.key === 'Enter' || e.key === 'Escape') {
        e.preventDefault();
        ambientAudio.playFlashlightClick(true);
        finishIntro();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', onKeyDown);
      delete document.body.dataset.introAct;
      delete document.body.dataset.introProgress;
    };
  }, [finishIntro]);

  const act = INTRO_STORY_ACTS[actIndex] ?? INTRO_STORY_ACTS[0];
  const accentColor =
    act.accentTone === 'crimson'
      ? '#e85b50'
      : act.accentTone === 'phosphor'
        ? '#88d490'
        : '#e2b857';

  return (
    <div
      data-testid="opening-intro-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="幸福里 404 开场剧情"
      className={`fixed inset-0 z-50 flex flex-col justify-between overflow-hidden bg-[#020403] transition-opacity duration-300 ${
        closing ? 'opacity-0' : 'opacity-100'
      }`}
    >
      {/* Full-bleed Archival Key-Art Backdrop with Slow Ken Burns Drift */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        <img
          ref={backdropImgRef}
          src={act.imageUrl}
          alt=""
          referrerPolicy="no-referrer"
          className="h-full w-full object-cover will-change-transform"
          style={{
            opacity: 0.36,
            transform: 'scale(1.02)',
            filter:
              act.accentTone === 'crimson'
                ? 'contrast(1.18) saturate(0.75) sepia(0.18)'
                : 'contrast(1.12) saturate(0.68)',
          }}
        />
        {/* Heavy cinematic vignette scrim for >=7:1 Chinese serif contrast */}
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse at 50% 48%, rgba(4, 7, 5, 0.42) 0%, rgba(3, 5, 4, 0.84) 64%, rgba(2, 3, 2, 0.98) 100%)',
          }}
        />
        {/* Act 4 tungsten flashlight iris bloom right before stepping into 1F */}
        <div
          ref={bloomRef}
          className="absolute inset-0"
          style={{
            opacity: 0,
            background:
              'radial-gradient(circle at 50% 50%, rgba(255, 226, 162, 0.38) 0%, rgba(226, 184, 87, 0.12) 28%, transparent 56%)',
          }}
        />
        {/* Subtle 1999 VHS/CRT horizontal scanlines */}
        <div
          className="absolute inset-0 opacity-25"
          style={{
            backgroundImage:
              'repeating-linear-gradient(0deg, rgba(180, 210, 185, 0.08) 0px, rgba(180, 210, 185, 0.08) 1px, transparent 1px, transparent 3px)',
          }}
        />
      </div>

      {/* Top Cinematic Letterbox Header */}
      <div className="relative z-10 flex items-center justify-between border-b border-[#588060]/20 bg-[#020403]/75 px-6 py-4 sm:px-12">
        <div className="font-mono-meter text-xs tracking-[0.22em] text-[#b9c7b2]">
          档案回放 · {act.dateCode}
        </div>
        <div className="font-mono-meter text-xs tabular-nums tracking-[0.2em] text-[#899a84]">
          第 {actIndex + 1} / {INTRO_STORY_ACTS.length} 幕 · {secondsLeft}s
        </div>
      </div>

      {/* Center Narrative Story Stage */}
      <div className="relative z-10 flex flex-1 flex-col items-center justify-center px-6 text-center sm:px-14">
        <div ref={stageRef} className="max-w-2xl" style={{ opacity: 1 }}>
          <div
            className="font-mono-meter text-xs font-medium tracking-[0.34em]"
            style={{ color: accentColor }}
          >
            {act.dateCode}
          </div>

          <h2 className="font-serif-cn mt-3 text-2xl font-bold tracking-[0.28em] text-[#f4efe0] sm:text-4xl">
            {act.chapterTitle}
          </h2>

          <div
            className="mx-auto my-5 h-[1px] w-20"
            style={{ backgroundColor: accentColor, opacity: 0.55 }}
            aria-hidden="true"
          />

          <div className="space-y-3.5">
            {act.lines.map((line, idx) => (
              <p
                key={idx}
                className="font-serif-cn text-base leading-relaxed tracking-[0.14em] text-[#e4e8d8] sm:text-lg"
              >
                {line}
              </p>
            ))}
          </div>
        </div>
      </div>

      {/* Bottom Cinematic Letterbox Footer + Progress Hairline + Skip Control */}
      <div className="relative z-10 border-t border-[#588060]/20 bg-[#020403]/82 px-6 py-4 sm:px-12">
        <div className="flex items-center justify-between gap-4">
          <div className="font-mono-meter text-[11px] tracking-[0.16em] text-[#7f917a]">
            幸福里四号楼 · 夜间抄表前情提要
          </div>

          <button
            type="button"
            data-testid="skip-intro-button"
            onClick={() => {
              ambientAudio.playFlashlightClick(true);
              finishIntro();
            }}
            className="cursor-pointer whitespace-nowrap shrink-0 border border-[#588060]/50 bg-[#0c1610]/85 px-4 py-2 font-mono-meter text-xs tracking-[0.18em] text-[#e5e2cc] transition-colors hover:border-[#e2b857] hover:bg-[#16271d] hover:text-[#fff6dc] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#e2b857]"
          >
            跳过开场 (Space)
          </button>
        </div>

        {/* Continuous 2px bottom timeline hairline */}
        <div className="mt-3 h-[2px] w-full overflow-hidden bg-[#17231b]" aria-hidden="true">
          <div
            ref={progressBarRef}
            className="h-full w-full origin-left will-change-transform"
            style={{
              transform: 'scaleX(0)',
              backgroundColor: accentColor,
            }}
          />
        </div>
      </div>
    </div>
  );
};
