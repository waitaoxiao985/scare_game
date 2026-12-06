/**
 * @module HudWalkieTalkie
 * Cinema-style borderless walkie-talkie subtitles for Director He.
 * Subscribes only to discrete `walkieView` updates (zero 20Hz re-renders).
 */

import React, { useEffect, useState } from 'react';
import { Radio } from 'lucide-react';
import { useGameSelector } from '../../hooks/useGameStore';
import { selectWalkieView } from '../../utils/gameStore';
import { computeWalkieTextLength } from '../../utils/walkieTalkieEngine';

export interface HudWalkieTalkieProps {
  /** 躲柜 / 犯禁忌 / 弹窗 / 结算期间隐藏 */
  hidden: boolean;
  onChoose: (key: string) => void;
}

const TYPE_TICK_MS = 55;

export const HudWalkieTalkie = React.memo(function HudWalkieTalkie({
  hidden,
  onChoose,
}: HudWalkieTalkieProps) {
  const view = useGameSelector(selectWalkieView);
  const total = view ? computeWalkieTextLength(view.text) : 0;
  const [revealed, setRevealed] = useState(0);

  useEffect(() => {
    if (!view || !view.animate) return;
    setRevealed(0);
    const id = window.setInterval(() => {
      setRevealed((n) => {
        if (n >= total) {
          window.clearInterval(id);
          return n;
        }
        return n + 1;
      });
    }, TYPE_TICK_MS);
    return () => window.clearInterval(id);
  }, [view, total]);

  if (hidden || !view) return null;

  const chars = Array.from(view.text);
  const typing = view.animate && revealed < chars.length;
  const shown = typing ? chars.slice(0, revealed).join('') : view.text;

  return (
    <div
      className="pointer-events-none fixed bottom-9 left-1/2 z-[21] w-[min(680px,90vw)] -translate-x-1/2 text-center"
      data-testid="walkie-talkie"
      role="status"
      aria-live="polite"
    >
      <div className="inline-block max-w-full rounded-sm bg-black/50 px-4 py-2 shadow-[0_8px_28px_rgba(0,0,0,0.8)]">
        <p
          className="font-serif-cn text-[15px] leading-relaxed tracking-[0.06em] text-[#f2f0e4] [text-shadow:0_2px_8px_rgba(0,0,0,0.98)]"
          data-testid="walkie-talkie-text"
        >
          <span className="mr-2 inline-flex items-center gap-1 align-baseline font-mono-meter text-[11px] tracking-[0.16em] text-[#9fd9b0]">
            <Radio className="inline h-3 w-3 shrink-0" aria-hidden="true" />
            <span>何所长</span>
          </span>
          {shown}
          {typing && <span className="animate-pulse text-[#9fd9b0]">▌</span>}
        </p>

        {view.choices && (
          <div
            className="pointer-events-auto mt-2 flex flex-wrap items-center justify-center gap-2"
            data-testid="walkie-talkie-choices"
          >
            {view.choices.map((c) => (
              <button
                key={c.key}
                type="button"
                data-testid={`walkie-choice-${c.key}`}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onChoose(c.key);
                }}
                className="cursor-pointer border border-[#e2b857]/40 bg-black/65 px-3 py-1 text-xs tracking-wider text-[#efeae0] transition-colors hover:border-[#e2b857] hover:bg-[#1a1609]/85 hover:text-[#fff6d6]"
              >
                <span className="font-mono-meter mr-1 text-[#e2b857]">[{c.key}]</span>
                {c.label}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
});
