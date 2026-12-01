/**
 * HUD · 暗处滞留 / 视幻提示
 * ------------------------------------------------------------------
 * 暗处秒数每秒增长，旧实现把它放在 CorridorPreview 的 state 里，
 * 于是玩家站在黑暗里时整棵组件树每秒重渲染一次。
 * 现在本组件只订阅 `floor(darknessSec)`（取整才变）与「是否在暗处」布尔值。
 */

import React from 'react';
import { useGameSelector } from '../../hooks/useGameStore';
import { HALLUCINATION_CONFIG } from '../../utils/hallucinationEngine';
import type { HallucinationEffect } from '../../utils/hallucinationEngine';

const selectDarknessFloored = (s: { darknessSec: number }): number =>
  Math.floor(s.darknessSec);

export interface HudDarknessStatusProps {
  inDarkness: boolean;
  /** 当前视幻效果（低频，由父组件直接传入） */
  hallucination: HallucinationEffect | null;
}

export const HudDarknessStatus = React.memo(function HudDarknessStatus({
  inDarkness,
  hallucination,
}: HudDarknessStatusProps) {
  const darknessFloored = useGameSelector(selectDarknessFloored);

  if (!inDarkness && !hallucination) return null;

  return (
    <div
      data-testid="hud-darkness-status"
      className={`font-mono-meter mt-1.5 text-[11px] tabular-nums ${
        hallucination ? 'text-[#c98bf5]' : 'text-[#c9aa5c]'
      }`}
    >
      {hallucination
        ? `视幻扰动：${hallucination.label}`
        : darknessFloored >= HALLUCINATION_CONFIG.darknessThresholdSec
          ? `暗处滞留：${darknessFloored}s · 易发视幻`
          : `暗处滞留：${darknessFloored}s / ${HALLUCINATION_CONFIG.darknessThresholdSec}s`}
    </div>
  );
});
