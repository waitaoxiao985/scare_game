/**
 * HUD · 手电电量条
 * ------------------------------------------------------------------
 * 电量以 1.85%/s 连续下降，但 HUD 只显示整数百分比，因此这里订阅
 * `selectBatteryPercentRounded`：只有跨过整数百分比时才重渲染
 * （约每 0.54s 一次，而不是每个 50ms 逻辑步一次）。
 */

import React, { useMemo } from 'react';
import { useGameSelector } from '../../hooks/useGameStore';
import { selectBatteryPercentRounded } from '../../utils/gameStore';
import {
  BATTERY_CONFIG,
  computeLowBatteryWarningState,
  estimateBatteryRemainingSec,
} from '../../utils/batteryEngine';

export interface HudBatteryGaugeProps {
  flashlightOn: boolean;
  /** 本层可用电池总数（静态 + 应急补给） */
  totalBatteries: number;
  /** 尚未拾取的电池数 */
  remainingPickups: number;
}

/** 低电闪烁脉冲：单独订阅，避免它影响电量数字的重渲染频率。 */
const selectLowBatPulse = (s: { lowBatFlickerPulse: boolean }): boolean =>
  s.lowBatFlickerPulse;

export const HudBatteryGauge = React.memo(function HudBatteryGauge({
  flashlightOn,
  totalBatteries,
  remainingPickups,
}: HudBatteryGaugeProps) {
  const batteryPercent = useGameSelector(selectBatteryPercentRounded);
  const lowBatFlickerPulse = useGameSelector(selectLowBatPulse);

  // 整数电量即可决定告警等级与剩余秒数，无需订阅原始小数
  const lowBatteryWarning = useMemo(
    () => computeLowBatteryWarningState(batteryPercent, flashlightOn, 0),
    [batteryPercent, flashlightOn]
  );
  const lowBatteryWarningActive = lowBatteryWarning.isWarningActive;
  const remainingFlashlightSec = useMemo(
    () => estimateBatteryRemainingSec(batteryPercent),
    [batteryPercent]
  );

  return (
    <div
      data-testid="hud-battery-gauge"
      className={`mt-2 border-t pt-1.5 transition-colors duration-150 ${
        lowBatteryWarningActive && lowBatFlickerPulse
          ? 'border-[#ef5a4f]'
          : lowBatteryWarningActive
            ? 'border-[#d94136]/65'
            : 'border-[#588060]/30'
      }`}
    >
      <div className="font-mono-meter flex items-center justify-between gap-3 text-[11px] tabular-nums">
        <span className="text-[#9aa894]">
          手电电量{' '}
          <strong
            data-testid="hud-battery-value"
            className={
              batteryPercent < BATTERY_CONFIG.criticalThreshold
                ? 'font-semibold text-[#ef5a4f]'
                : batteryPercent <= BATTERY_CONFIG.lowThreshold
                  ? 'font-semibold text-[#e29b4b]'
                  : 'font-semibold text-[#d7e6c8]'
            }
          >
            {batteryPercent}%
          </strong>
        </span>
        <span
          className={
            lowBatteryWarningActive ? 'font-medium text-[#ef6b5c]' : 'text-[#899a84]'
          }
        >
          {lowBatteryWarningActive
            ? `电量告急 · 约 ${remainingFlashlightSec}s`
            : flashlightOn && batteryPercent > 0
              ? `约 ${remainingFlashlightSec}s · 余 ${remainingPickups}/${totalBatteries}`
              : `已关灯 · 余 ${remainingPickups}/${totalBatteries}`}
        </span>
      </div>

      <div className="mt-1 grid grid-cols-5 gap-1" aria-hidden="true">
        {[0, 1, 2, 3, 4].map((cellIdx) => {
          const cellFill = Math.max(0, Math.min(1, (batteryPercent - cellIdx * 20) / 20));
          const barColor =
            batteryPercent < BATTERY_CONFIG.criticalThreshold
              ? lowBatFlickerPulse
                ? '#ff7a6b'
                : '#d9382e'
              : batteryPercent <= BATTERY_CONFIG.lowThreshold
                ? '#d98836'
                : '#7bb57e';
          return (
            <div key={cellIdx} className="h-[4px] overflow-hidden bg-[#1a261e]">
              <div
                className="h-full transition-[width,background-color] duration-150"
                style={{
                  width: `${Math.round(cellFill * 100)}%`,
                  backgroundColor: barColor,
                }}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
});
