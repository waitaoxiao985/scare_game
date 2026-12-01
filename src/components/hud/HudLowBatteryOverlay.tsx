/**
 * HUD · 低电灯丝闪烁遮罩
 * ------------------------------------------------------------------
 * 依赖电量与闪烁脉冲；旧实现放在 CorridorPreview 里，
 * 电量每秒下降都会让整棵树重渲染。现在只订阅「整数电量」与脉冲布尔。
 */

import React, { useMemo } from 'react';
import { useGameSelector } from '../../hooks/useGameStore';
import { computeLowBatteryWarningState } from '../../utils/batteryEngine';

const selectBatteryRounded = (s: { batteryPercent: number }): number =>
  Math.round(s.batteryPercent);
const selectLowBatPulse = (s: { lowBatFlickerPulse: boolean }): boolean =>
  s.lowBatFlickerPulse;

export interface HudLowBatteryOverlayProps {
  flashlightOn: boolean;
}

export const HudLowBatteryOverlay = React.memo(function HudLowBatteryOverlay({
  flashlightOn,
}: HudLowBatteryOverlayProps) {
  const batteryRounded = useGameSelector(selectBatteryRounded);
  const pulse = useGameSelector(selectLowBatPulse);
  const warning = useMemo(
    () => computeLowBatteryWarningState(batteryRounded, flashlightOn, 0),
    [batteryRounded, flashlightOn]
  );

  if (!warning.isWarningActive) return null;

  return (
    <div
      className="pointer-events-none fixed inset-0 z-[14] transition-opacity duration-75"
      data-testid="low-battery-flicker-overlay"
      aria-hidden="true"
      style={{
        opacity: pulse
          ? Math.min(0.92, 0.56 + warning.severity * 0.36)
          : 0.22 + warning.severity * 0.18,
        background: pulse
          ? 'radial-gradient(ellipse at center, rgba(16, 8, 2, 0.28) 18%, rgba(68, 18, 6, 0.54) 72%, rgba(4, 2, 1, 0.94) 100%)'
          : 'radial-gradient(ellipse at center, transparent 46%, rgba(74, 22, 8, 0.34) 84%, rgba(8, 3, 1, 0.78) 100%)',
      }}
    />
  );
});
