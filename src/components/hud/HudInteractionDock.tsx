/**
 * HUD · 交互提示 dock（底部 [E]/[R] 提示 + 可折叠指令条）
 * ------------------------------------------------------------------
 * 提示文本只在「走近/离开某个可交互物」时变化，属于事件级低频更新，
 * 因此用 props + React.memo，而不是高频订阅。
 */

import React from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';

export interface HudInteractionDockProps {
  frozen: boolean;
  hidingWardrobe: boolean;
  /** 主交互提示文本；null 表示当前无可交互物 */
  promptText: string | null;
  /** 主交互按钮的 data-testid（随目标类型变化） */
  promptTestId: string;
  /** 敲门提示；null 表示不在门口 */
  knockLabel: string | null;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  onPrimaryInteract: () => void;
  onKnockDoor: () => void;
  onOpenClipboard: () => void;
  /** 折叠条里那颗 [E] 按钮的文案 */
  primaryButtonLabel: string;
}

export const HudInteractionDock = React.memo(function HudInteractionDock({
  frozen,
  hidingWardrobe,
  promptText,
  promptTestId,
  knockLabel,
  collapsed,
  onToggleCollapsed,
  onPrimaryInteract,
  onKnockDoor,
  onOpenClipboard,
  primaryButtonLabel,
}: HudInteractionDockProps) {
  return (
    <div
      className="pointer-events-none fixed bottom-3 left-1/2 flex w-[min(940px,94vw)] -translate-x-1/2 flex-col items-center"
      data-testid="bottom-hint-dock"
    >
      {!frozen && (promptText || knockLabel) && (
        <div className="mb-2 flex flex-wrap items-center justify-center gap-2">
          {promptText && (
            <button
              type="button"
              tabIndex={-1}
              data-testid={promptTestId}
              onClick={(e) => {
                e.currentTarget.blur();
                onPrimaryInteract();
              }}
              className="xfl-hud-text pointer-events-auto cursor-pointer whitespace-nowrap border border-[#e2b857]/75 bg-[#0d1c13]/72 px-4 py-1.5 text-[0.92em] font-medium tracking-[0.16em] text-[#fcf0cb] [text-shadow:0_1px_4px_rgba(0,0,0,0.95)] transition-colors hover:bg-[#193322]/85"
            >
              {promptText}
            </button>
          )}

          {!hidingWardrobe && knockLabel && (
            <button
              type="button"
              tabIndex={-1}
              data-testid="knock-door-prompt"
              onClick={(e) => {
                e.currentTarget.blur();
                onKnockDoor();
              }}
              className="xfl-hud-text pointer-events-auto cursor-pointer whitespace-nowrap border border-[#9cb4a1]/60 bg-[#0b1410]/68 px-3.5 py-1.5 text-[0.92em] font-medium tracking-[0.14em] text-[#e5eee0] [text-shadow:0_1px_4px_rgba(0,0,0,0.95)] transition-colors hover:border-[#e2b857] hover:text-[#fcf0cb]"
            >
              [R] 轻叩三下 · {knockLabel}
            </button>
          )}
        </div>
      )}

      <button
        type="button"
        tabIndex={-1}
        onClick={(e) => {
          e.currentTarget.blur();
          onToggleCollapsed();
        }}
        aria-label={collapsed ? '展开底部提示栏 (H)' : '收起底部提示栏 (H)'}
        className="xfl-hud-text pointer-events-auto mb-1 flex cursor-pointer items-center gap-1 border border-[#7ea386]/18 bg-[#040705]/20 px-2.5 py-0.5 text-[0.88em] tracking-widest text-[#cbd8c2]/72 [text-shadow:0_1px_3px_rgba(0,0,0,0.95)] transition-colors hover:border-[#e2b857]/55 hover:bg-[#08100b]/50 hover:text-[#f3e4b4]"
      >
        {collapsed ? (
          <>
            <ChevronUp className="h-3 w-3" />
            <span>展开提示</span>
          </>
        ) : (
          <>
            <ChevronDown className="h-3 w-3" />
            <span>收起</span>
          </>
        )}
      </button>

      {!collapsed && (
        <div
          data-testid="bottom-hint-bar"
          className="pointer-events-auto flex w-full flex-wrap items-center justify-between gap-2 border border-[#7ea386]/18 bg-[#040705]/24 px-3.5 py-1.5 transition-colors hover:border-[#7ea386]/35 hover:bg-[#060b08]/45"
        >
          <div className="xfl-hud-text font-mono-meter text-[0.88em] tracking-wider text-[#e2ebd9]/80 [text-shadow:0_1px_4px_rgba(0,0,0,0.95)]">
            WASD 移动 · Shift 疾走 · E 推门/拿钥匙/拉闸/藏柜/查表 · R 敲门 · F 手电 · Space 跺脚
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onPrimaryInteract();
              }}
              className={`xfl-hud-text cursor-pointer whitespace-nowrap border px-2.5 py-1 text-[0.88em] tracking-widest [text-shadow:0_1px_3px_rgba(0,0,0,0.95)] transition-colors ${
                promptText
                  ? 'border-[#e2b857]/75 bg-[#203824]/45 text-[#fff4cf] hover:bg-[#2c4f31]/70'
                  : 'border-[#7ea386]/26 bg-[#0a130e]/28 text-[#e2e7d6]/85 hover:border-[#e2b857]/60 hover:bg-[#122219]/50'
              }`}
            >
              {primaryButtonLabel}
            </button>
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onOpenClipboard();
              }}
              className="xfl-hud-text cursor-pointer whitespace-nowrap border border-[#e2b857]/35 bg-[#193023]/32 px-2.5 py-1 text-[0.88em] tracking-widest text-[#f3e8c6]/88 [text-shadow:0_1px_3px_rgba(0,0,0,0.95)] transition-colors hover:border-[#e2b857]/70 hover:bg-[#244532]/58"
            >
              [Tab] 抄表守则
            </button>
          </div>
        </div>
      )}
    </div>
  );
});
