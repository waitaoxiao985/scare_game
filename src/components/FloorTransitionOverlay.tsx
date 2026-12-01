import React, { useEffect, useRef, useState } from 'react';
import type { FloorTheme } from '../scene/floorTheme';

interface FloorTransitionOverlayProps {
  visible: boolean;
  targetFloor: number;
  maxFloor: number;
  clockString: string;
  theme: FloorTheme;
  /** Live build progress [0..100] streamed from the 3D engine while the floor is constructed */
  progressPercent: number;
  /** Human-readable stage label (e.g. 合批构筑当前楼层墙体…) */
  progressLabel: string;
}

const TOTAL_SEGMENTS = 24;

/**
 * Smoothly drives the displayed progress toward the live engine percentage.
 * Mirrors SceneWarmupOverlay's behaviour: eases toward the real value, and a slow
 * "creep" floor keeps the phosphor bar visibly alive during long silent stages
 * (architecture batching, async shader compile) without ever overshooting the truth
 * past 95% until the engine itself reports completion.
 */
function useSmoothProgress(target: number, active: boolean) {
  const targetRef = useRef(target);
  const lastTargetChangeRef = useRef(performance.now());
  const displayRef = useRef(target);
  const [display, setDisplay] = useState(target);

  if (target !== targetRef.current) {
    targetRef.current = target;
    lastTargetChangeRef.current = performance.now();
  }

  useEffect(() => {
    if (!active) return;
    // Rising edge = a brand-new curtain session. The overlay stays mounted between
    // ascents (so it can fade out), so without this reset the second ascent would start
    // at the previous 100% and look like the floor was already built.
    displayRef.current = targetRef.current;
    lastTargetChangeRef.current = performance.now();
    setDisplay(Math.round(Math.max(0, Math.min(100, targetRef.current))));

    let rafId = 0;
    let lastTime = performance.now();

    const step = (now: number) => {
      const dt = Math.min(0.1, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const tgt = targetRef.current;
      let cur = displayRef.current;

      if (cur < tgt) {
        const diff = tgt - cur;
        const speed = tgt >= 99 ? Math.max(52, diff * 16) : Math.max(20, diff * 7.5);
        cur = Math.min(tgt, cur + speed * dt);
      }

      const silentMs = now - lastTargetChangeRef.current;
      if (active && cur < 95 && silentMs > 220) {
        const creepCap = Math.min(95, tgt + 10);
        cur = Math.min(creepCap, cur + 1.15 * dt);
      }

      displayRef.current = cur;
      const rounded = Math.max(0, Math.min(100, Math.round(cur)));
      setDisplay((prev) => (prev === rounded ? prev : rounded));

      if (active || cur < tgt) {
        rafId = window.requestAnimationFrame(step);
      }
    };

    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [active]);

  return display;
}

/**
 * 1999 stairwell floor-stamp curtain when ascending between floors (1F -> 7F).
 * The curtain stays up while the 3D engine constructs the next floor behind it; the
 * segmented phosphor bar reports the real build stage so the wait never looks frozen.
 */
export const FloorTransitionOverlay: React.FC<FloorTransitionOverlayProps> = ({
  visible,
  targetFloor,
  maxFloor,
  clockString,
  theme,
  progressPercent,
  progressLabel,
}) => {
  const clampedTarget = Math.max(0, Math.min(100, progressPercent));
  const percent = useSmoothProgress(clampedTarget, visible);

  // Keep the curtain mounted for the fade-out so lifting it is a dissolve, not a hard cut
  // to the 3D frame (matches SceneWarmupOverlay's behaviour).
  const [rendered, setRendered] = useState(visible);
  useEffect(() => {
    if (visible) {
      setRendered(true);
      return;
    }
    const timer = window.setTimeout(() => setRendered(false), 300);
    return () => window.clearTimeout(timer);
  }, [visible]);

  if (!rendered) return null;

  const activeSegments = Math.round((percent / 100) * TOTAL_SEGMENTS);

  return (
    <div
      className={`pointer-events-none fixed inset-0 z-40 flex flex-col items-center justify-center bg-[#020403] px-6 text-center transition-opacity duration-300 ${
        visible ? 'opacity-100' : 'opacity-0'
      }`}
      data-testid="floor-transition-overlay"
      aria-live="polite"
      aria-label={`前往 ${targetFloor}F，楼层构筑中 ${percent}%`}
    >
      {/* Subtle CRT phosphor vignette & scanlines, matching the boot warm-up curtain */}
      <div
        className="pointer-events-none absolute inset-0"
        aria-hidden="true"
        style={{
          background:
            'radial-gradient(ellipse at 50% 44%, rgba(62, 118, 76, 0.12) 0%, rgba(7, 14, 10, 0.72) 56%, rgba(2, 4, 3, 0.99) 100%)',
        }}
      />
      <div
        className="pointer-events-none absolute inset-0 opacity-28"
        aria-hidden="true"
        style={{
          backgroundImage:
            'repeating-linear-gradient(0deg, rgba(123, 181, 126, 0.12) 0px, rgba(123, 181, 126, 0.12) 1px, transparent 1px, transparent 3px)',
        }}
      />

      <div className="relative z-10 flex w-full max-w-[400px] flex-col items-center">
        <div className="font-mono-meter text-xs tracking-[0.34em] text-[#8fa08a]">
          {clockString} · 折返楼梯间
        </div>
        <div className="font-display-horror mt-3 text-4xl font-bold tracking-[0.35em] text-[#f2ebd3] sm:text-5xl">
          {targetFloor}F / {maxFloor}F
        </div>
        <div
          className="mt-2 font-serif-cn text-lg tracking-[0.28em]"
          style={{ color: `#${theme.lampColor.toString(16).padStart(6, '0')}` }}
        >
          「{theme.name}」
        </div>
        <p className="mt-4 max-w-md font-serif-cn text-sm leading-relaxed tracking-[0.14em] text-[#c7d1be]/90">
          {theme.tagline}
        </p>

        {/* Segmented Phosphor Progress Bar */}
        <div className="mt-8 w-full">
          <div className="mb-2 flex items-baseline justify-between gap-4">
            <span
              data-testid="floor-transition-stage"
              className="font-mono-meter truncate text-left text-xs tracking-[0.1em] text-[#9ed2a1]"
            >
              {progressLabel}
            </span>
            <span
              data-testid="floor-transition-percent"
              className="font-mono-meter shrink-0 text-sm font-semibold tabular-nums tracking-[0.1em] text-[#b8edb9]"
            >
              {percent}%
            </span>
          </div>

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

          <div className="mt-2 flex items-center justify-between font-mono-meter text-[10px] tracking-[0.16em] text-[#6d8a71]">
            <span>楼层构筑 · 光影着色器预热</span>
            <span>首帧就绪后自动推门</span>
          </div>
        </div>
      </div>
    </div>
  );
};
