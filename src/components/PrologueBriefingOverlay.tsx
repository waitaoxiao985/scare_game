import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { ambientAudio } from '../audio/ambientAudio';
import {
  advancePrologueIntroStep,
  createPrologueIntroStep,
  PROLOGUE_INTRO_ACTS,
} from '../utils/introSequenceEngine';

interface PrologueBriefingOverlayProps {
  onComplete: () => void;
}

/** Prevents the Enter/Space/click that started the prologue from skipping Act 1. */
const INPUT_GUARD_MS = 300;
/** Debounces rapid double-triggers (e.g. keydown + click). */
const ADVANCE_DEBOUNCE_MS = 180;
/** Gentle per-card entrance duration; skipped when prefers-reduced-motion is active. */
const ENTRY_ANIM_MS = 520;

/**
 * 2-act bold-typography background briefing shown before entering 6F Prologue (老周 · 失联之夜).
 * Concise, ultra-high-contrast horror film title card layout while 6F pre-warms behind it.
 */
export const PrologueBriefingOverlay: React.FC<PrologueBriefingOverlayProps> = ({
  onComplete,
}) => {
  const [stepIndex, setStepIndex] = useState(0);
  const [closing, setClosing] = useState(false);

  const finishedRef = useRef(false);
  const mountedAtRef = useRef(0);
  const lastAdvanceAtRef = useRef(0);
  const closeTimerRef = useRef<number | null>(null);

  const backdropImgRef = useRef<HTMLImageElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);

  const step = createPrologueIntroStep(stepIndex);
  const act = step.act;
  const isCrimson = act.accentTone === 'crimson';

  const finishBriefing = useCallback(() => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    ambientAudio.unlock();
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const cleanupAndComplete = () => {
      delete document.body.dataset.introAct;
      delete document.body.dataset.introStep;
      delete document.body.dataset.introTotalSteps;
      onComplete();
    };

    if (prefersReducedMotion) {
      cleanupAndComplete();
      return;
    }

    setClosing(true);
    closeTimerRef.current = window.setTimeout(cleanupAndComplete, 220);
  }, [onComplete]);

  const goNext = useCallback(() => {
    const now = performance.now();
    if (finishedRef.current) return;
    if (now - mountedAtRef.current < INPUT_GUARD_MS) return;
    if (now - lastAdvanceAtRef.current < ADVANCE_DEBOUNCE_MS) return;
    lastAdvanceAtRef.current = now;
    ambientAudio.unlock();
    if (step.isLast) {
      finishBriefing();
      return;
    }
    setStepIndex((current) => advancePrologueIntroStep(current));
  }, [step.isLast, finishBriefing]);

  // Record mount time, preload backdrops, and cancel any pending close timer on unmount.
  useEffect(() => {
    mountedAtRef.current = performance.now();
    const seenUrls = new Set<string>();
    for (const briefingAct of PROLOGUE_INTRO_ACTS) {
      if (!seenUrls.has(briefingAct.imageUrl)) {
        seenUrls.add(briefingAct.imageUrl);
        const preload = new Image();
        preload.src = briefingAct.imageUrl;
      }
    }
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
      }
    };
  }, []);

  // Audio cue for each briefing act.
  useEffect(() => {
    const briefingAct = PROLOGUE_INTRO_ACTS[stepIndex];
    if (!briefingAct) return;
    if (briefingAct.cue === 'paper_flip') {
      ambientAudio.playPaperFlip();
    } else if (briefingAct.cue === 'flashlight_click') {
      ambientAudio.playFlashlightClick(true);
    }
  }, [stepIndex]);

  // Subtle title-card fade & rise entrance (respects prefers-reduced-motion).
  useEffect(() => {
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion) {
      if (backdropImgRef.current) {
        backdropImgRef.current.style.opacity = '0.22';
        backdropImgRef.current.style.transform = 'scale(1.02)';
      }
      if (stageRef.current) {
        stageRef.current.style.opacity = '1';
        stageRef.current.style.transform = 'none';
      }
      return;
    }

    let rafId = 0;
    const startMs = performance.now();
    const animate = (now: number) => {
      const t = Math.min(1, (now - startMs) / ENTRY_ANIM_MS);
      const eased = 1 - Math.pow(1 - t, 3);
      if (backdropImgRef.current) {
        backdropImgRef.current.style.opacity = (0.22 * eased).toFixed(3);
        backdropImgRef.current.style.transform = `scale(${(1.01 + eased * 0.035).toFixed(4)})`;
      }
      if (stageRef.current) {
        stageRef.current.style.opacity = eased.toFixed(3);
        stageRef.current.style.transform = `translateY(${((1 - eased) * 10).toFixed(2)}px)`;
      }
      if (t < 1) {
        rafId = window.requestAnimationFrame(animate);
      }
    };
    rafId = window.requestAnimationFrame(animate);
    return () => window.cancelAnimationFrame(rafId);
  }, [stepIndex]);

  // Keyboard navigation: Enter / Space / ArrowRight advance, Escape skips.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (performance.now() - mountedAtRef.current < INPUT_GUARD_MS) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        finishBriefing();
        return;
      }
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowRight') {
        const target = e.target as HTMLElement | null;
        if (
          (e.key === 'Enter' || e.key === ' ') &&
          target?.closest('[data-testid="prologue-briefing-skip"]')
        ) {
          return;
        }
        e.preventDefault();
        goNext();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [goNext, finishBriefing]);

  // Mirror briefing step on body dataset for consistent telemetry & cleanup.
  useEffect(() => {
    document.body.dataset.introAct = String(step.index + 1);
    document.body.dataset.introStep = String(step.index + 1);
    document.body.dataset.introTotalSteps = String(step.total);
    return () => {
      delete document.body.dataset.introAct;
      delete document.body.dataset.introStep;
      delete document.body.dataset.introTotalSteps;
    };
  }, [step.index, step.total]);

  return (
    <div
      data-testid="prologue-briefing-overlay"
      data-step={step.index + 1}
      role="dialog"
      aria-modal="true"
      aria-label="序章背景简报"
      onClick={goNext}
      className={`fixed inset-0 z-50 flex cursor-pointer flex-col justify-between overflow-hidden bg-[#040605] select-none transition-opacity duration-200 motion-reduce:transition-none ${
        closing ? 'opacity-0' : 'opacity-100'
      }`}
    >
      {/* Low-opacity atmospheric corridor backdrop + deep vignette for ultra-high text contrast */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        <img
          ref={backdropImgRef}
          src={act.imageUrl}
          alt=""
          referrerPolicy="no-referrer"
          className="h-full w-full object-cover will-change-transform"
          style={{
            opacity: 0,
            transform: 'scale(1.01)',
            filter: isCrimson
              ? 'contrast(1.18) saturate(0.62) sepia(0.18)'
              : 'contrast(1.12) saturate(0.58) sepia(0.12)',
          }}
        />
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse at 50% 48%, rgba(4, 6, 5, 0.56) 0%, rgba(4, 6, 5, 0.88) 60%, rgba(2, 4, 3, 0.98) 100%)',
          }}
        />
        <div
          className="absolute inset-0"
          style={{
            background: isCrimson
              ? 'radial-gradient(circle at 50% 50%, rgba(217, 65, 54, 0.14) 0%, transparent 52%)'
              : 'radial-gradient(circle at 50% 50%, rgba(226, 184, 87, 0.12) 0%, transparent 52%)',
          }}
        />
        <div
          className="absolute inset-0 opacity-20"
          style={{
            backgroundImage:
              'repeating-linear-gradient(0deg, rgba(196, 212, 190, 0.08) 0px, rgba(196, 212, 190, 0.08) 1px, transparent 1px, transparent 3px)',
          }}
        />
      </div>

      {/* Minimal Top Bar: 2-Dot Progress + Subtle Skip */}
      <header className="relative z-10 flex items-center justify-between px-6 py-5 sm:px-12">
        <div className="flex items-center gap-3" aria-label={`第 ${step.index + 1} 幕，共 ${step.total} 幕`}>
          <div className="flex items-center gap-2">
            {PROLOGUE_INTRO_ACTS.map((item, idx) => {
              const active = idx === step.index;
              return (
                <span
                  key={item.id}
                  className={`h-2 rounded-full transition-all duration-200 motion-reduce:transition-none ${
                    active
                      ? isCrimson
                        ? 'w-7 bg-[#e86b5e] shadow-[0_0_12px_rgba(232,107,94,0.65)]'
                        : 'w-7 bg-[#e2b857] shadow-[0_0_12px_rgba(226,184,87,0.6)]'
                      : 'w-2 bg-[#6d7c6a]/45'
                  }`}
                />
              );
            })}
          </div>
          <span className="font-mono-meter text-xs tracking-[0.22em] text-[#98a692]">
            {step.index + 1} / {step.total}
          </span>
        </div>

        <button
          type="button"
          data-testid="prologue-briefing-skip"
          onClick={(e) => {
            e.stopPropagation();
            finishBriefing();
          }}
          className="font-mono-meter cursor-pointer border border-[#5f7261]/35 bg-[#090e0b]/70 px-3.5 py-1.5 text-xs tracking-[0.24em] text-[#9ea996] transition-colors hover:border-[#e2b857]/60 hover:text-[#f5efe0] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#e2b857]"
        >
          跳过
        </button>
      </header>

      {/* Center Film-Card Typography Stage */}
      <section className="relative z-10 flex flex-1 items-center justify-center px-6 py-8 sm:px-12">
        <div
          ref={stageRef}
          className="flex w-full max-w-6xl flex-col items-center text-center will-change-transform"
          style={{ opacity: 0 }}
        >
          {/* Warm Amber Mono Stamp */}
          <p className="font-mono-meter flex items-center gap-3.5 text-sm font-medium tracking-[0.28em] text-[#e2b857] sm:text-base">
            <span aria-hidden="true" className="hidden h-px w-8 bg-[#e2b857]/55 sm:inline-block" />
            <span>{act.stamp}</span>
            <span aria-hidden="true" className="hidden h-px w-8 bg-[#e2b857]/55 sm:inline-block" />
          </p>

          {/* Huge Bold Prominent Headline */}
          <h1
            className="font-display-horror mt-6 text-3xl font-bold leading-tight tracking-[0.12em] text-[#f5efe0] [text-wrap:balance] sm:text-5xl md:text-[54px] lg:text-[56px]"
            style={{
              textShadow: isCrimson
                ? '0 8px 34px rgba(0, 0, 0, 0.94), 0 0 28px rgba(217, 65, 54, 0.24)'
                : '0 8px 34px rgba(0, 0, 0, 0.94), 0 0 28px rgba(226, 184, 87, 0.22)',
            }}
          >
            {act.headline}
          </h1>

          {/* Crisp Accent Divider */}
          <div
            aria-hidden="true"
            className={`my-7 h-[2px] w-20 ${
              isCrimson
                ? 'bg-gradient-to-r from-transparent via-[#e86b5e] to-transparent'
                : 'bg-gradient-to-r from-transparent via-[#e2b857] to-transparent'
            }`}
          />

          {/* Large Crisp Subline (Act 2 iron rule highlighted in warning coral-amber) */}
          <p
            className={`font-serif-cn text-xl font-semibold tracking-[0.14em] sm:text-2xl md:text-[28px] ${
              isCrimson ? 'text-[#f28878]' : 'text-[#f0c975]'
            }`}
            style={{
              textShadow: '0 4px 20px rgba(0, 0, 0, 0.9)',
            }}
          >
            {act.subline}
          </p>

          {/* Single-Line Concise Detail */}
          <p className="font-serif-cn mt-5 text-sm tracking-[0.12em] text-[#c7d3be]/85 sm:text-base md:text-lg">
            {act.detail}
          </p>
        </div>
      </section>

      {/* Bottom Primary Action */}
      <footer className="relative z-10 flex flex-col items-center gap-3 px-6 pb-9 pt-2 sm:pb-12">
        <button
          type="button"
          data-testid="prologue-briefing-next"
          onClick={(e) => {
            e.stopPropagation();
            goNext();
          }}
          className={`group flex cursor-pointer items-center gap-2.5 border-2 px-8 py-3.5 text-base font-bold tracking-[0.26em] shadow-[0_14px_38px_rgba(0,0,0,0.82)] transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#e2b857] sm:px-10 sm:text-lg ${
            step.isLast
              ? 'border-[#e86b5e]/85 bg-[#8f231d]/90 text-[#fff6ee] hover:border-[#ff8b7d] hover:bg-[#ad2c25]'
              : 'border-[#e2b857]/75 bg-[#1b170e]/90 text-[#f7eed4] hover:border-[#f4cf74] hover:bg-[#2c2414]'
          }`}
        >
          <span>{step.isLast ? '推门进六楼' : '下一步'}</span>
          <ChevronRight
            className="h-5 w-5 shrink-0 transition-transform duration-150 group-hover:translate-x-1 motion-reduce:transition-none"
            aria-hidden="true"
          />
        </button>

        <span className="font-mono-meter text-[11px] tracking-[0.18em] text-[#7f8f7c]/80">
          点击画面或按 ENTER / SPACE 继续 · ESC 跳过
        </span>
      </footer>
    </div>
  );
};
