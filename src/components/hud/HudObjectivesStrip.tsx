/**
 * HUD · 目标条（左下角「本层巡楼要点」）
 * ------------------------------------------------------------------
 * 低频组件：只在查表 / 钥匙 / 闸刀 / 笔记 / 上楼条件变化时更新。
 */

import React from 'react';
import { AlertTriangle } from 'lucide-react';

export interface HudObjectivesStripProps {
  floorNumber: number;
  maxFloor: number;
  hidden: boolean;
  allMetersChecked: boolean;
  checkedMeters: number;
  totalMeters: number;
  flaggedCount: number;
  keysTotal: number;
  keysCollected: number;
  breakerLabel: string | null;
  powerRestored: boolean;
  noteLine: { collected: boolean; roomLabel: string } | null;
  blackoutLine: { verified: boolean; doorLabel: string } | null;
  ascendAllowed: boolean;
  stairExitLabel: string;
  hasForgedNotice: boolean;
}

export const HudObjectivesStrip = React.memo(function HudObjectivesStrip({
  floorNumber,
  maxFloor,
  hidden,
  allMetersChecked,
  checkedMeters,
  totalMeters,
  flaggedCount,
  keysTotal,
  keysCollected,
  breakerLabel,
  powerRestored,
  noteLine,
  blackoutLine,
  ascendAllowed,
  stairExitLabel,
  hasForgedNotice,
}: HudObjectivesStripProps) {
  if (hidden) return null;

  return (
    <div
      className="xfl-hud-text pointer-events-none absolute bottom-[84px] left-5 block max-w-[min(320px,42vw)] border border-[#588060]/28 bg-[#050906]/82 px-3.5 py-2.5 shadow-[0_10px_24px_rgba(0,0,0,0.75)]"
      data-testid="floor-objectives-strip"
    >
      <div className="font-mono-meter text-[0.8em] tracking-[0.18em] text-[#8fa08a]">
        {floorNumber}F 巡楼要点 · 凭门牌与路牌寻路
      </div>
      <ul className="mt-1.5 space-y-1 text-[0.88em] text-[#c7d3be]">
        <li className={allMetersChecked ? 'text-[#84c490]' : 'text-[#e8dfc4]'}>
          {allMetersChecked ? '✓' : '·'} 查验并甄别电表：{checkedMeters}/{totalMeters}
          {flaggedCount > 0 && `（识破异常 ${flaggedCount}）`}
        </li>
        {keysTotal > 0 && (
          <li className={keysCollected >= keysTotal ? 'text-[#84c490]' : 'text-[#e2b857]'}>
            {keysCollected >= keysTotal ? '✓' : '·'} 搜寻本层钥匙：{keysCollected}/{keysTotal}
          </li>
        )}
        {breakerLabel && (
          <li className={powerRestored ? 'text-[#84c490]' : 'text-[#f0a570]'}>
            {powerRestored ? '✓' : '·'} {breakerLabel}：
            {powerRestored ? '已合闸通电' : '断电闭锁 · 进房拉闸'}
          </li>
        )}
        {noteLine && (
          <li className={noteLine.collected ? 'text-[#84c490]' : 'text-[#e2b857]'}>
            {noteLine.collected ? '✓' : '·'} 老周笔记：
            {noteLine.collected ? '已收录' : `未拾取（${noteLine.roomLabel}）`}
          </li>
        )}
        {blackoutLine && (
          <li className={blackoutLine.verified ? 'text-[#84c490]' : 'text-[#f0a570]'}>
            {blackoutLine.verified ? '✓' : '·'} 第五条核验：
            {blackoutLine.verified
              ? `${blackoutLine.doorLabel} 已应声`
              : '查表寻红灯户，敲门 [R]'}
          </li>
        )}
        {ascendAllowed && (
          <li className="font-medium text-[#84d195]">
            → 循绿牌前往「{stairExitLabel}」
            {floorNumber >= maxFloor ? '完成巡楼' : `登 ${floorNumber + 1}F`}
          </li>
        )}
        {hasForgedNotice && (
          <li className="flex items-start gap-1 text-[#ef7b70]">
            <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
            <span>本层疑有黑章伪造通知，切勿轻信！</span>
          </li>
        )}
      </ul>
    </div>
  );
});
