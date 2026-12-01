/**
 * HUD · 心率条
 * ------------------------------------------------------------------
 * 只订阅 store 中与心率有关的切片：
 *   bpm（整数）/ level / label / tension（1% 量化）/ 对视告警 / 缓气提示
 * 200ms 逻辑步更新 store 时，只要 BPM 整数没变，本组件就不重渲染。
 */

import React from 'react';
import { useGameSelector } from '../../hooks/useGameStore';
import {
  selectBpm,
  selectHeartbeatLabel,
  selectHeartbeatLevel,
  selectIsCriticalOverload,
  selectGazeWarning,
  selectIsCalmingBreath,
  selectTensionPercent,
} from '../../utils/gameStore';

const LEVEL_TEXT_CLASS: Record<string, string> = {
  critical: 'font-bold text-[#ff4d42]',
  panic: 'font-semibold text-[#ef5a4f]',
  tense: 'font-semibold text-[#e29b4b]',
  uneasy: 'font-semibold text-[#e2b857]',
  calm: 'font-semibold text-[#b9c9b2]',
};

const LEVEL_BADGE_CLASS: Record<string, string> = {
  critical: 'font-semibold text-[#ff5a4f]',
  panic: 'text-[#ef5a4f]',
  tense: 'text-[#e29b4b]',
  calm: 'text-[#899a84]',
  uneasy: 'text-[#899a84]',
};

const LEVEL_BAR_COLOR: Record<string, string> = {
  critical: '#ff2e22',
  panic: '#d9382e',
  tense: '#d98836',
  uneasy: '#c8a64b',
  calm: '#5c8a68',
};

/** 张力条宽度按 1% 取整 —— 与原来的 Math.round(tension * 100) 完全等价。 */
export const HudHeartbeatMeter = React.memo(function HudHeartbeatMeter() {
  const bpm = useGameSelector(selectBpm);
  const level = useGameSelector(selectHeartbeatLevel);
  const label = useGameSelector(selectHeartbeatLabel);
  const tensionPercent = useGameSelector(selectTensionPercent);
  const critical = useGameSelector(selectIsCriticalOverload);
  const gazeWarning = useGameSelector(selectGazeWarning);
  const calming = useGameSelector(selectIsCalmingBreath);

  return (
    <div className="mt-2 border-t border-[#588060]/30 pt-1.5" data-testid="hud-heartbeat-meter">
      <div className="font-mono-meter flex items-center justify-between gap-3 text-[11px] tabular-nums">
        <span className="text-[#9aa894]">
          心率{' '}
          <strong
            data-testid="hud-bpm-value"
            className={LEVEL_TEXT_CLASS[level] ?? LEVEL_TEXT_CLASS.calm}
          >
            {bpm} BPM
          </strong>
        </span>
        <span className={LEVEL_BADGE_CLASS[level] ?? LEVEL_BADGE_CLASS.calm}>{label}</span>
      </div>

      <div className="relative mt-1 h-[4px] w-full overflow-hidden bg-[#162019]">
        <div
          className="h-full transition-[width,background-color] duration-150"
          style={{
            width: `${Math.max(8, tensionPercent)}%`,
            backgroundColor: LEVEL_BAR_COLOR[level] ?? LEVEL_BAR_COLOR.calm,
          }}
        />
        {/* 180 BPM 致命红线刻度（58..196 区间的 ~88.4%） */}
        <span
          className="absolute top-0 bottom-0 w-[1.5px] bg-[#ff685c]/80"
          style={{ left: '88.4%' }}
          aria-hidden="true"
        />
      </div>

      {gazeWarning && (
        <div className="font-mono-meter mt-1 text-[10px] tracking-wider text-[#ff7369]">
          正与怨灵对视 · 移开视线降心率
        </div>
      )}
      {calming && !critical && (
        <div className="font-mono-meter mt-1 text-[10px] tracking-wider text-[#84c490]">
          停步缓气中 · 心率平复
        </div>
      )}
    </div>
  );
});
