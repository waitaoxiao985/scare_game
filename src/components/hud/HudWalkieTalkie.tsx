/**
 * HUD · 所长对讲机
 * ------------------------------------------------------------------
 * 订阅 store 的 walkieView 切片：只在「开始一句 / 弹出选项 / 收线」这类
 * 离散事件时重渲染，20Hz 的引擎步进不会打扰它。
 *
 * 逐字效果用组件内部的 60ms 计时器实现——中文字幕会折行，
 * CSS 宽度动画会在折行处露馅。
 *
 * 不阻塞操作：玩家照常走动、查表；选项按 1/2/3 回应，不应声也算一种回应。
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

const TYPE_TICK_MS = 60;

export const HudWalkieTalkie = React.memo(function HudWalkieTalkie({
  hidden,
  onChoose,
}: HudWalkieTalkieProps) {
  const view = useGameSelector(selectWalkieView);
  const total = view ? computeWalkieTextLength(view.text) : 0;
  const [revealed, setRevealed] = useState(0);

  // 每换一句（新的 view 对象）从头打字；等待回应与答复整句直接显示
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
      className="pointer-events-auto fixed bottom-[116px] left-1/2 z-20 w-[min(640px,92vw)] -translate-x-1/2 lg:left-[calc(50%+140px)]"
      data-testid="walkie-talkie"
      role="status"
      aria-live="polite"
    >
      <div
        className={`border px-4 py-3 shadow-[0_12px_36px_rgba(0,0,0,0.92)] ${
          view.isResponse
            ? 'border-[#e2b857]/45 bg-[#0d0b05]/92'
            : 'border-[#7ea386]/35 bg-[#040705]/92'
        }`}
      >
        <div className="font-mono-meter flex items-center gap-2 text-[11px] tracking-[0.2em] text-[#9fd9b0]">
          <Radio className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>对讲 · 何所长</span>
          <span className="text-[#6f8f7a]">CH-04</span>
          <span
            className="ml-auto inline-block h-1.5 w-1.5 animate-pulse bg-[#84c490]"
            aria-hidden="true"
          />
        </div>
        <p
          className="mt-1.5 font-serif-cn text-[15px] leading-relaxed tracking-[0.06em] text-[#eef2e4] [text-shadow:0_1px_3px_rgba(0,0,0,0.95)]"
          data-testid="walkie-talkie-text"
        >
          {shown}
          {typing && <span className="animate-pulse text-[#9fd9b0]">▌</span>}
        </p>
        {view.choices && (
          <div
            className="mt-2.5 flex flex-wrap items-center gap-1.5"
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
                className="cursor-pointer border border-[#7ea386]/45 bg-[#0a140e]/85 px-3 py-1.5 text-xs tracking-wider text-[#e5eee0] transition-colors hover:border-[#e2b857] hover:bg-[#182a1e] hover:text-[#fcf0cb]"
              >
                <span className="font-mono-meter text-[#e2b857]">[{c.key}]</span> {c.label}
              </button>
            ))}
            <span className="font-mono-meter text-[10px] tracking-wider text-[#7f8f7a]">
              按数字键回应 · 不应声也行
            </span>
          </div>
        )}
      </div>
    </div>
  );
});
