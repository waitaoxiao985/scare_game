/**
 * HUD · 新手教程卡
 * ------------------------------------------------------------------
 * 只在教程步骤推进时变化（move → inspect → ascend → done），
 * 属于事件级低频组件，用 props + React.memo。
 */

import React from 'react';
import { FileText } from 'lucide-react';

export interface HudTutorialHint {
  title: string;
  body: string;
  stepIndex: number;
  totalSteps: number;
}

export interface HudTutorialCardProps {
  frozen: boolean;
  /** null 表示教程已完成，不显示 */
  hint: HudTutorialHint | null;
  /** 有更高优先级的横幅时让位 */
  suppressed: boolean;
  textScale?: number;
  replayLabel?: string;
  onReplay?: () => void;
}

export const HudTutorialCard = React.memo(function HudTutorialCard({
  frozen,
  hint,
  suppressed,
  textScale = 1.06,
  replayLabel,
  onReplay,
}: HudTutorialCardProps) {
  if (frozen || !hint || suppressed) return null;

  return (
    <div
      role="status"
      data-testid="tutorial-guidance-card"
      className="pointer-events-none fixed left-1/2 top-[76px] w-[min(620px,92vw)] -translate-x-1/2 border border-[#e2b857]/70 bg-[#12160c]/94 px-5 py-3.5 text-center shadow-[0_14px_40px_rgba(0,0,0,0.9),0_0_22px_rgba(226,184,87,0.22)]"
      style={{ fontSize: `${14 * textScale}px` }}
    >
      <div className="font-mono-meter flex items-center justify-center gap-2 text-[1.12em] font-semibold tracking-[0.18em] text-[#fce9b8]">
        <FileText className="h-4 w-4 shrink-0 text-[#e2b857]" />
        <span>{hint.title}</span>
        <span className="font-mono-meter border border-[#e2b857]/50 px-1.5 py-0.5 text-[0.78em] tracking-[0.1em] text-[#d8c98f]">
          {hint.stepIndex}/{hint.totalSteps}
        </span>
      </div>
      <div className="mt-1.5 text-[1.05em] leading-relaxed tracking-wider text-[#f0e8cd]">
        {hint.body}
      </div>
      {onReplay && (
        <button
          type="button"
          onClick={onReplay}
          className="pointer-events-auto mt-2 cursor-pointer border border-[#588060]/55 bg-[#101c15] px-3 py-1 text-[0.82em] tracking-widest text-[#dce8d2] transition-colors hover:border-[#e2b857] hover:text-[#f5eac8]"
        >
          {replayLabel ?? '重播教学提示'}
        </button>
      )}
      <div className="mx-auto mt-2 h-[3px] w-3/5 overflow-hidden bg-[#242a18]">
        <div
          className="h-full bg-[#e2b857] transition-[width] duration-500"
          style={{ width: `${Math.round((hint.stepIndex / hint.totalSteps) * 100)}%` }}
        />
      </div>
    </div>
  );
});
