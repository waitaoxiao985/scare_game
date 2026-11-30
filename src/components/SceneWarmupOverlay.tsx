import React, { useEffect, useState } from 'react';
import { GAME_META } from '../data/gameData';

interface SceneWarmupOverlayProps {
  visible: boolean;
  percent: number;
  label: string;
}

const TOTAL_SEGMENTS = 24;

/**
 * Real 1999 CRT green-phosphor 3D scene pre-warm curtain displayed upon entering patrol.
 * Stays mounted until WebGL renderer, procedural PBR textures, static floor batching,
 * pale ghost shaders, and the real first player frame are completely compiled and painted.
 */
export const SceneWarmupOverlay: React.FC<SceneWarmupOverlayProps> = ({
  visible,
  percent,
  label,
}) => {
  const [rendered, setRendered] = useState(visible);

  useEffect(() => {
    if (visible) {
      setRendered(true);
      return;
    }
    const timer = window.setTimeout(() => setRendered(false), 320);
    return () => window.clearTimeout(timer);
  }, [visible]);

  if (!rendered) return null;

  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  const activeSegments = Math.round((clamped / 100) * TOTAL_SEGMENTS);

  return (
    <div
      data-testid="scene-warmup-overlay"
      role="status"
      aria-live="polite"
      aria-label={`楼道场景加载中 ${clamped}%`}
      className={`fixed inset-0 z-40 flex flex-col items-center justify-between bg-[#040806] px-6 py-12 transition-opacity duration-300 ${
        visible ? 'opacity-100' : 'pointer-events-none opacity-0'
      }`}
    >
      {/* Subtle 1999 CRT phosphor radial vignette & scanlines (zero backdrop-filter over WebGL) */}
      <div
        className="pointer-events-none absolute inset-0"
        aria-hidden="true"
        style={{
          background:
            'radial-gradient(ellipse at 50% 44%, rgba(62, 118, 76, 0.14) 0%, rgba(7, 14, 10, 0.72) 56%, rgba(2, 4, 3, 0.99) 100%)',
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

      {/* Quiet archival top header */}
      <div className="relative z-10 font-mono-meter text-[11px] tracking-[0.26em] text-[#7bb57e]/75">
        {GAME_META.edition} · {GAME_META.docNo}
      </div>

      {/* Center focal title */}
      <div className="relative z-10 flex flex-col items-center text-center">
        <div className="font-mono-meter text-xs tracking-[0.32em] text-[#7bb57e]/80">
          1999-11-27 · 零点进楼检录
        </div>
        <h2 className="font-serif-cn mt-3 text-3xl font-bold tracking-[0.26em] text-[#e6eedf] sm:text-4xl">
          {GAME_META.title}
        </h2>
        <div className="mt-2 h-[1px] w-24 bg-[#588060]/55" aria-hidden="true" />
        <p className="font-serif-cn mt-2.5 text-xs tracking-[0.28em] text-[#a7bda2]">
          正在预热 3D 楼道光影与贴图缓存，请稍候
        </p>
      </div>

      {/* Lower-Center Segmented Phosphor Progress Bar */}
      <div className="relative z-10 mb-4 w-full max-w-[400px]">
        <div className="mb-2 flex items-baseline justify-between gap-4">
          <span className="font-mono-meter truncate text-xs tracking-[0.1em] text-[#9ed2a1]">
            {label}
          </span>
          <span
            data-testid="scene-warmup-percent"
            className="font-mono-meter shrink-0 text-sm font-semibold tabular-nums tracking-[0.1em] text-[#b8edb9]"
          >
            {clamped}%
          </span>
        </div>

        <div
          className="grid gap-[3px] border border-[#588060]/55 bg-[#060e09] p-1.5 shadow-[0_0_24px_rgba(92,168,104,0.12)]"
          style={{ gridTemplateColumns: `repeat(${TOTAL_SEGMENTS}, minmax(0, 1fr))` }}
          aria-hidden="true"
        >
          {Array.from({ length: TOTAL_SEGMENTS }).map((_, idx) => {
            const lit = idx < activeSegments;
            const isLead = idx === activeSegments - 1 && clamped < 100;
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
          <span>全楼材质 · 怨灵着色器预热</span>
          <span>首帧就绪后自动切入</span>
        </div>
      </div>
    </div>
  );
};
