/**
 * HUD · 楼层 / 时钟 / 区域栏
 * ------------------------------------------------------------------
 * 低频组件：楼层、主题色、查表进度、档案进度。
 * 只有「当前区域名」来自 store（玩家走动时才变），其余通过 props 传入，
 * 配合 React.memo 保证父组件因其它原因重渲染时本组件不会跟着重建。
 */

import React from 'react';

export interface HudFloorClockProps {
  floorNumber: number;
  maxFloor: number;
  clockString: string;
  zoneLabel: string;
  topologyTitle: string;
  /** `#rrggbb`，来自楼层的 lampColor */
  themeColorHex: string;
  checkedMeters: number;
  totalMeters: number;
  allMetersChecked: boolean;
  notesCollected: number;
  totalNotes: number;
  anomaliesUnlocked: number;
  breakerLabel: string | null;
  powerRestored: boolean;
  heldKeyLabels: readonly string[];
}

export const HudFloorClock = React.memo(function HudFloorClock({
  floorNumber,
  maxFloor,
  clockString,
  zoneLabel,
  topologyTitle,
  themeColorHex,
  checkedMeters,
  totalMeters,
  allMetersChecked,
  notesCollected,
  totalNotes,
  anomaliesUnlocked,
  breakerLabel,
  powerRestored,
  heldKeyLabels,
}: HudFloorClockProps) {
  return (
    <>
      <div className="flex items-baseline justify-between gap-3">
        <div
          className="font-mono-meter text-lg font-semibold tracking-[0.2em] text-[#efe8d0]"
          data-testid="hud-floor-value"
        >
          {floorNumber}F / {maxFloor}F
        </div>
        <div className="font-mono-meter text-[11px] tracking-[0.12em] text-[#e2b857]/90">
          {clockString}
        </div>
      </div>

      <div
        className="mt-1 flex items-center gap-1.5 text-xs font-medium tracking-wider text-[#d9e5d0]"
        data-testid="hud-zone-label"
      >
        <span
          className="inline-block h-1.5 w-1.5 shrink-0"
          style={{ backgroundColor: themeColorHex }}
          aria-hidden="true"
        />
        <span>{zoneLabel}</span>
        <span className="text-[10px] font-normal text-[#8fa08a]">· {topologyTitle}</span>
      </div>

      <div className="mt-1.5 flex items-center justify-between gap-2 text-xs tabular-nums text-[#9aa894]">
        <span>
          本层查表：
          <strong
            className={
              allMetersChecked ? 'font-semibold text-[#84c490]' : 'font-semibold text-[#e2b857]'
            }
          >
            {checkedMeters}/{totalMeters}
            {allMetersChecked ? ' · 完结' : ' 处'}
          </strong>
        </span>
        <span className="font-mono-meter text-[10px] text-[#b4c4ac]">
          线索 {notesCollected}/{totalNotes} · 档案 {anomaliesUnlocked}/12
        </span>
      </div>

      {(breakerLabel || heldKeyLabels.length > 0) && (
        <div className="font-mono-meter mt-1.5 space-y-0.5 border-t border-[#588060]/25 pt-1.5 text-[10px] tracking-wider">
          {breakerLabel && (
            <div className={powerRestored ? 'text-[#84c490]' : 'text-[#e2b857]'}>
              配电总闸：{powerRestored ? '已拉合（出口解锁）' : '断电闭锁 · 待拉闸'}
            </div>
          )}
          {heldKeyLabels.length > 0 && (
            <div className="text-[#f0d98c]">持有钥匙：{heldKeyLabels.join('、')}</div>
          )}
        </div>
      )}
    </>
  );
});
