import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { ambientAudio } from '../audio/ambientAudio';
import {
  advanceIntroStep,
  createIntroStep,
  INTRO_STORY_ACTS,
} from '../utils/introSequenceEngine';

interface OpeningIntroOverlayProps {
  onComplete: () => void;
}

/** Per-page gentle entrance (backdrop drift + text rise). Never auto-advances. */
const STEP_ENTRY_ANIM_MS = 760;
/** Ignores the Enter/Space that clicked 「开始巡楼」 so page 1 is not skipped instantly. */
const INPUT_GUARD_MS = 320;

/**
 * 1999 archival story opening, played when the player starts patrol.
 *
 * Reader-paced: each 幕 is one page and stays on screen until the player clicks 「下一步」
 * (or presses Enter / Space / →). Nothing advances on a timer, so nobody is rushed past the
 * story while the 3D floor pre-warms behind the overlay.
 *
 * Acts: 封楼（中元节的火与写歪的结论）→ 失联（老周进楼，夹板自己回来了）
 * → 顶班（何所长递来一张已经填好你名字的销户单）→ 午夜巡楼（铁律）。
 */
export const OpeningIntroOverlay: React.FC<OpeningIntroOverlayProps> = ({ onComplete }) => {
  const [stepIndex, setStepIndex] = useState(0);
  const [closing, setClosing] = useState(false);

  const finishedRef = useRef(false);
  const mountedAtRef = useRef(0);
  /** Debounces keydown + click double-firing on the same physical press. */
  const lastAdvanceAtRef = useRef(0);

  const backdropImgRef = useRef<HTMLImageElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const bloomRef = useRef<HTMLDivElement | null>(null);
  const progressBarRef = useRef<HTMLDivElement | null>(null);

  const step = createIntroStep(stepIndex);
  const act = step.act;

  const finishIntro = useCallback(() => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    setClosing(true);
    window.setTimeout(() => {
      delete document.body.dataset.introAct;
      delete document.body.dataset.introStep;
      delete document.body.dataset.introTotalSteps;
      delete document.body.dataset.introProgress;
      onComplete();
    }, 260);
  }, [onComplete]);

  /** Advances one page; the final page hands control to the 3D corridor. */
  const goNext = useCallback(() => {
    const now = performance.now();
    if (finishedRef.current) return;
    if (now - mountedAtRef.current < INPUT_GUARD_MS) return;
    if (now - lastAdvanceAtRef.current < 180) return;
    lastAdvanceAtRef.current = now;
    if (step.isLast) {
      finishIntro();
      return;
    }
    setStepIndex((current) => advanceIntroStep(current));
  }, [step.isLast, finishIntro]);

  // Preload every archival backdrop so page turns are instant.
  useEffect(() => {
    mountedAtRef.current = performance.now();
    const seenUrls = new Set<string>();
    for (const storyAct of INTRO_STORY_ACTS) {
      if (!seenUrls.has(storyAct.imageUrl)) {
        seenUrls.add(storyAct.imageUrl);
        const preload = new Image();
        preload.src = storyAct.imageUrl;
      }
    }
  }, []);

  // Audio cue for the page that just appeared.
  useEffect(() => {
    const storyAct = INTRO_STORY_ACTS[stepIndex];
    if (!storyAct) return;
    if (storyAct.cue === 'paper_flip') {
      ambientAudio.playPaperFlip();
    } else if (storyAct.cue === 'gate_lock') {
      ambientAudio.playStomp();
    } else if (storyAct.cue === 'flashlight_click') {
      ambientAudio.playFlashlightClick(true);
    }
  }, [stepIndex]);

  // Gentle entrance for each page (fade + slow push-in). Stops after ~0.8s so it never
  // competes with the 3D floor warm-up running behind the overlay.
  useEffect(() => {
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion) {
      if (backdropImgRef.current) {
        backdropImgRef.current.style.opacity = '0.36';
        backdropImgRef.current.style.transform = 'scale(1.03)';
      }
      if (stageRef.current) {
        stageRef.current.style.opacity = '1';
        stageRef.current.style.transform = 'none';
      }
      if (bloomRef.current) {
        bloomRef.current.style.opacity = step.isLast ? '0.36' : '0';
      }
      if (progressBarRef.current) {
        progressBarRef.current.style.transform = `scaleX(${step.progress.toFixed(4)})`;
      }
      return;
    }

    let rafId = 0;
    const startMs = performance.now();
    const animate = (now: number) => {
      const t = Math.min(1, (now - startMs) / STEP_ENTRY_ANIM_MS);
      const eased = 1 - Math.pow(1 - t, 3);
      if (backdropImgRef.current) {
        backdropImgRef.current.style.opacity = (0.36 * eased).toFixed(3);
        backdropImgRef.current.style.transform = `scale(${(1.015 + eased * 0.05).toFixed(4)})`;
      }
      if (stageRef.current) {
        stageRef.current.style.opacity = eased.toFixed(3);
        stageRef.current.style.transform = `translateY(${((1 - eased) * 12).toFixed(2)}px)`;
      }
      if (bloomRef.current) {
        bloomRef.current.style.opacity = step.isLast ? (eased * 0.4).toFixed(3) : '0';
      }
      if (progressBarRef.current) {
        progressBarRef.current.style.transform = `scaleX(${step.progress.toFixed(4)})`;
      }
      if (t < 1) rafId = window.requestAnimationFrame(animate);
    };
    rafId = window.requestAnimationFrame(animate);
    return () => window.cancelAnimationFrame(rafId);
  }, [stepIndex, step.isLast, step.progress]);

  // Reader controls: Enter / Space / → turn the page, Esc skips the whole opening.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (performance.now() - mountedAtRef.current < INPUT_GUARD_MS) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        finishIntro();
        return;
      }
      if (
        e.key === ' ' ||
        e.key === 'Enter' ||
        e.key === 'ArrowRight' ||
        e.key === 'ArrowDown'
      ) {
        e.preventDefault();
        goNext();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [goNext, finishIntro]);

  // Deterministic probes for the verification scripts.
  useEffect(() => {
    document.body.dataset.introAct = String(step.index + 1);
    document.body.dataset.introStep = String(step.index + 1);
    document.body.dataset.introTotalSteps = String(step.total);
    document.body.dataset.introProgress = step.progress.toFixed(2);
    return () => {
      delete document.body.dataset.introAct;
      delete document.body.dataset.introStep;
      delete document.body.dataset.introTotalSteps;
      delete document.body.dataset.introProgress;
    };
  }, [step.index, step.total, step.progress]);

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
      {/* Full-bleed Archival Key-Art Backdrop with Slow Push-In */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        <img
          ref={backdropImgRef}
          src={act.imageUrl}
          alt=""
          referrerPolicy="no-referrer"
          className="h-full w-full object-cover will-change-transform"
          style={{
            opacity: 0,
            transform: 'scale(1.015)',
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
        {/* Final-page tungsten flashlight iris bloom as the player steps into 1F */}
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
        <div className="flex items-center gap-4">
          <span className="font-mono-meter hidden text-[11px] tracking-[0.18em] text-[#6f8172] sm:inline">
            阅读模式 · 手动翻页
          </span>
          <div className="font-mono-meter text-xs tabular-nums tracking-[0.2em] text-[#899a84]">
            第 {step.index + 1} / {step.total} 幕
          </div>
        </div>
      </div>

      {/* Center Narrative Story Stage */}
      <div className="relative z-10 flex flex-1 flex-col items-center justify-center px-6 text-center sm:px-14">
        <div
          key={step.index}
          ref={stageRef}
          className="max-w-2xl will-change-transform"
          style={{ opacity: 0 }}
        >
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

        {/* Page dots — shows how much story is left without a countdown */}
        <div className="mt-8 flex items-center gap-2" aria-hidden="true">
          {Array.from({ length: step.total }).map((_, idx) => (
            <span
              key={idx}
              className="h-1.5 w-1.5 transition-colors duration-300"
              style={{
                backgroundColor: idx === step.index ? accentColor : 'rgba(122, 148, 126, 0.32)',
                boxShadow: idx === step.index ? `0 0 8px ${accentColor}66` : 'none',
              }}
            />
          ))}
        </div>
      </div>

      {/* Bottom Cinematic Letterbox Footer + Page Hairline + Reader Controls */}
      <div className="relative z-10 border-t border-[#588060]/20 bg-[#020403]/82 px-6 py-4 sm:px-12">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="font-mono-meter text-[11px] tracking-[0.16em] text-[#7f917a]">
            幸福里四号楼 · 夜间抄表前情提要
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              data-testid="skip-intro-button"
              onClick={() => {
                ambientAudio.playFlashlightClick(true);
                finishIntro();
              }}
              className="cursor-pointer whitespace-nowrap border border-[#588060]/40 bg-transparent px-3.5 py-2 font-mono-meter text-[11px] tracking-[0.16em] text-[#8fa08a] transition-colors hover:border-[#588060]/70 hover:text-[#cbd4c0] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#e2b857]"
            >
              跳过开场 (Esc)
            </button>

            <button
              type="button"
              data-testid="intro-next-button"
              onClick={(e) => {
                e.currentTarget.blur();
                if (step.isLast) ambientAudio.playFlashlightClick(true);
                goNext();
              }}
              className="flex cursor-pointer items-center gap-2 whitespace-nowrap border border-[#e2b857]/70 bg-[#16261c]/90 px-5 py-2 font-mono-meter text-xs tracking-[0.18em] text-[#f4ecd2] transition-colors hover:border-[#e2b857] hover:bg-[#20382a] hover:text-[#fff7df] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#e2b857]"
            >
              <span>{step.isLast ? '推门进入 1F' : '下一步'}</span>
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Page progress hairline (0% on page 1 → 100% on the last page) */}
        <div className="mt-3 h-[2px] w-full overflow-hidden bg-[#17231b]" aria-hidden="true">
          <div
            ref={progressBarRef}
            className="h-full w-full origin-left will-change-transform"
            style={{
              transform: `scaleX(${step.progress.toFixed(4)})`,
              backgroundColor: accentColor,
              transition: 'transform 420ms cubic-bezier(0.4, 0, 0.2, 1)',
            }}
          />
        </div>

        <div className="mt-2 flex items-center justify-between font-mono-meter text-[10px] tracking-[0.16em] text-[#5f7566]">
          <span>Enter / 空格 / → 翻页 · 不会自动播放</span>
          <span>读完后按「下一步」继续</span>
        </div>
      </div>
    </div>
  );
};
