/**
 * @module ClipboardModal
 * Tactile 1999 wooden clipboard holding the live floor patrol register (when in-game)
 * and the authentic lead-printed night meter-reading rules.
 */

import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { GAME_META, RULES } from '../data/gameData';
import { loadArchiveState } from '../utils/archiveStore';

export interface ClipboardPatrolSummary {
  floorNumber: number;
  maxFloor: number;
  clockString: string;
  locationLabel: string;
  topologyTitle: string;
  checkedMeters: number;
  totalMeters: number;
  flaggedAnomalies: number;
  collectedKeys: number;
  totalKeys: number;
  heldKeyLabels: readonly string[];
  breakerLabel: string | null;
  powerRestored: boolean;
  hasFloorNote: boolean;
  floorNoteCollected: boolean;
  floorNoteRoomLabel: string | null;
  blackoutTargetLabel: string | null;
  blackoutVerified: boolean;
  hasForgedNotice: boolean;
  totalNotesCollected: number;
  totalNotes: number;
  unlockedAnomalies: number;
  ascendAllowed: boolean;
}

export interface ClipboardModalProps {
  open: boolean;
  onClose: () => void;
  /** 序章（老周视角）下隐藏红字批注与二周目彩蛋，仅留小蒋蓝字 */
  isPrologue?: boolean;
  /** 游戏内按 Tab 抬起夹板时传入当班本层实时进度，使夹板成为唯一详细任务本 */
  patrolSummary?: ClipboardPatrolSummary | null;
}

export const ClipboardModal: React.FC<ClipboardModalProps> = ({
  open,
  onClose,
  isPrologue = false,
  patrolSummary = null,
}) => {
  const [hasHiddenEnding, setHasHiddenEnding] = useState(false);

  useEffect(() => {
    if (!open) return;
    setHasHiddenEnding(loadArchiveState().endingsUnlocked.includes('hidden'));
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Tab') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#030504]/86 p-4 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="clipboard-heading"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="relative flex max-h-[90vh] w-full max-w-[820px] flex-col rounded-[3px] border-2 border-[#2a2013] bg-gradient-to-br from-[#523f26] to-[#392b18] p-3.5 shadow-[0_26px_72px_rgba(0,0,0,0.92)] sm:p-5">
        {/* Vintage brushed steel clipboard clip */}
        <div
          className="mx-auto -mt-7 mb-2.5 h-4 w-32 rounded-[2px] border border-[#2d3133] bg-gradient-to-b from-[#a5abac] to-[#5a6062] shadow-[0_4px_10px_rgba(0,0,0,0.75)]"
          aria-hidden="true"
        />

        {/* Aged yellowed lead-print paper */}
        <div className="paper-scroll relative flex-1 overflow-y-auto bg-gradient-to-b from-[#e2d7b4] to-[#c9bc92] px-5 py-6 text-[#272015] shadow-[inset_0_0_48px_rgba(128,104,60,0.42)] sm:px-8 sm:py-7">
          <button
            type="button"
            onClick={onClose}
            aria-label="放下抄表守则夹板"
            className="absolute right-4 top-4 flex h-10 w-10 cursor-pointer items-center justify-center border border-[#6e5c3b]/50 bg-[#d4c69a]/70 text-[#2c2315] transition-colors hover:border-[#a8271f] hover:text-[#a8271f] focus-visible:outline-2 focus-visible:outline-[#a8271f]"
          >
            <X className="h-4 w-4" />
          </button>

          {/* Live in-world patrol register when opened during gameplay */}
          {patrolSummary && (
            <section
              data-testid="clipboard-patrol-sheet"
              className="mb-6 border-2 border-[#3c321e]/55 bg-[#d9cda6]/70 px-4 py-3.5"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#3c321e]/35 pb-2">
                <div className="font-serif-cn text-base font-bold tracking-[0.2em] text-[#221a0f]">
                  当班抄表登记单 · {patrolSummary.floorNumber}F / {patrolSummary.maxFloor}F
                </div>
                <div className="font-mono-meter text-xs tracking-wider text-[#54472e]">
                  {patrolSummary.clockString} · {patrolSummary.locationLabel}
                </div>
              </div>

              <div className="mt-3 grid grid-cols-1 gap-x-6 gap-y-1.5 text-[13px] sm:grid-cols-2">
                <div className="flex items-center justify-between border-b border-dashed border-[#5c4e32]/25 pb-1">
                  <span>
                    {patrolSummary.checkedMeters >= patrolSummary.totalMeters ? '✓' : '□'} 本层电表
                  </span>
                  <strong className="font-mono-meter tabular-nums">
                    {patrolSummary.checkedMeters}/{patrolSummary.totalMeters}
                    {patrolSummary.flaggedAnomalies > 0 && `（异常 ${patrolSummary.flaggedAnomalies}）`}
                  </strong>
                </div>

                {patrolSummary.totalKeys > 0 && (
                  <div className="flex items-center justify-between border-b border-dashed border-[#5c4e32]/25 pb-1">
                    <span>
                      {patrolSummary.collectedKeys >= patrolSummary.totalKeys ? '✓' : '□'} 本层钥匙
                    </span>
                    <strong className="font-mono-meter tabular-nums">
                      {patrolSummary.heldKeyLabels.length > 0
                        ? patrolSummary.heldKeyLabels.join('、')
                        : `${patrolSummary.collectedKeys}/${patrolSummary.totalKeys}`}
                    </strong>
                  </div>
                )}

                {patrolSummary.breakerLabel && (
                  <div className="flex items-center justify-between border-b border-dashed border-[#5c4e32]/25 pb-1">
                    <span>{patrolSummary.powerRestored ? '✓' : '□'} {patrolSummary.breakerLabel}</span>
                    <strong
                      className={
                        patrolSummary.powerRestored ? 'text-[#2b6238]' : 'text-[#a8271f]'
                      }
                    >
                      {patrolSummary.powerRestored ? '已合闸' : '待拉闸'}
                    </strong>
                  </div>
                )}

                {patrolSummary.hasFloorNote && (
                  <div className="flex items-center justify-between border-b border-dashed border-[#5c4e32]/25 pb-1">
                    <span>{patrolSummary.floorNoteCollected ? '✓' : '□'} 老周笔记</span>
                    <span className="text-xs text-[#54472e]">
                      {patrolSummary.floorNoteCollected
                        ? '已收录'
                        : patrolSummary.floorNoteRoomLabel ?? '本层屋内'}
                    </span>
                  </div>
                )}

                {patrolSummary.blackoutTargetLabel && (
                  <div className="flex items-center justify-between border-b border-dashed border-[#5c4e32]/25 pb-1">
                    <span>{patrolSummary.blackoutVerified ? '✓' : '□'} 停电户敲门 [R]</span>
                    <strong
                      className={
                        patrolSummary.blackoutVerified ? 'text-[#2b6238]' : 'text-[#a8271f]'
                      }
                    >
                      {patrolSummary.blackoutVerified
                        ? `${patrolSummary.blackoutTargetLabel} 已应声`
                        : '待核验'}
                    </strong>
                  </div>
                )}

                <div className="flex items-center justify-between border-b border-dashed border-[#5c4e32]/25 pb-1">
                  <span>累计线索 / 异常档案</span>
                  <span className="font-mono-meter tabular-nums text-xs text-[#54472e]">
                    笔记 {patrolSummary.totalNotesCollected}/{patrolSummary.totalNotes} · 档案{' '}
                    {patrolSummary.unlockedAnomalies}/12
                  </span>
                </div>
              </div>

              {patrolSummary.hasForgedNotice && (
                <p className="mt-2 text-xs font-semibold text-[#a8271f]">
                  注：本层疑有黑章伪造通知，切勿轻信。
                </p>
              )}
              {patrolSummary.ascendAllowed && (
                <p className="mt-2 text-xs font-semibold text-[#2b6238]">
                  ✓ 本层已清：循绿色出口灯箱推防火门
                  {patrolSummary.floorNumber >= patrolSummary.maxFloor
                    ? '完成巡楼。'
                    : `登 ${patrolSummary.floorNumber + 1}F。`}
                </p>
              )}
            </section>
          )}

          <div className="border-b-2 border-[#3c321e]/45 pb-4 text-center">
            <h2
              id="clipboard-heading"
              className="font-serif-cn text-xl font-bold tracking-[0.25em] text-[#241c11] sm:text-2xl"
            >
              供电所夜间抄表与巡楼守则
            </h2>
            <p className="font-mono-meter mt-2 text-xs tracking-wider text-[#5c5036]">
              {GAME_META.edition} · {GAME_META.docNo}
            </p>
            <p className="mt-2 text-xs font-semibold tracking-wider text-[#a8271f]">
              {GAME_META.warning}
            </p>
          </div>

          <div className="mt-5 space-y-5 text-[14px] leading-relaxed">
            {RULES.map((rule) => (
              <section key={rule.id} className="border-b border-dashed border-[#5c4e32]/25 pb-4 last:border-b-0">
                <h3 className="font-serif-cn text-[15px] font-bold tracking-wider text-[#221a0f]">
                  {rule.tag}【{rule.title}】
                </h3>
                <p className="mt-1.5 indent-8 text-[#322819]">{rule.body}</p>
                <p className="font-mono-meter mt-1.5 text-xs text-[#695b3c]">操作：{rule.keys}</p>
                {rule.handwrittenNote && !(isPrologue && rule.handwrittenNote.color === 'red') && (
                  <p
                    className={`mt-2 pl-2 text-[13px] italic ${
                      rule.handwrittenNote.color === 'red' ? 'text-[#a8271f]' : 'text-[#284882]'
                    }`}
                  >
                    {rule.handwrittenNote.text}
                  </p>
                )}
                {!isPrologue && rule.id === 6 && hasHiddenEnding && (
                  <p
                    className="mt-2 pl-2 text-[13px] font-semibold italic text-[#a8271f]"
                    data-testid="clipboard-hidden-note"
                  >
                    （你的笔迹）别签。不管是谁让你签。
                  </p>
                )}
              </section>
            ))}
          </div>

          <div className="mt-6 flex flex-col items-center gap-3 border-t border-[#3c321e]/25 pt-5 text-center">
            <p className="text-xs text-[#5d5136]">
              {isPrologue
                ? '1999 年 11 月 24 日深夜 · 老周随身木夹板（边缘留着半月前小蒋的蓝圆珠笔字）。'
                : '夹板是昨天清晨在供电所台阶上捡到的，上面多了老周的红字。何所长说：照着上面写的做，别自己拿主意。'}
            </p>
            <button
              type="button"
              onClick={onClose}
              className="cursor-pointer border border-[#6b5838] bg-[#4a3a24]/15 px-6 py-2.5 text-xs font-bold tracking-[0.25em] text-[#282014] transition-colors hover:border-[#a8271f] hover:bg-[#a8271f]/15 hover:text-[#a8271f]"
            >
              放下夹板（Esc / Tab）
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
