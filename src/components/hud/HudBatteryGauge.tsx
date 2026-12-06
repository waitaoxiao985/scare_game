/**
 * @module HudBatteryGauge
 * Minimalist dynamic-fade 5-cell flashlight battery icon.
 * Hidden during calm exploration; fades in for 3.2s on toggle or battery pickup,
 * and stays visible when battery drops to <= 25% (or empty).
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Flashlight } from 'lucide-react';
import { useGameSelector } from '../../hooks/useGameStore';
import { selectBatteryPercentRounded } from '../../utils/gameStore';
import { BATTERY_CONFIG, computeLowBatteryWarningState } from '../../utils/batteryEngine';

export interface HudBatteryGaugeProps {
  flashlightOn: boolean;
  /** 本层可用电池总数（静态 + 应急补给，保留兼容签名） */
  totalBatteries?: number;
  /** 尚未拾取的电池数（保留兼容签名） */
  remainingPickups?: number;
}

const selectLowBatPulse = (s: { lowBatFlickerPulse: boolean }): boolean =>
  s.lowBatFlickerPulse;

const LOW_STAY_THRESHOLD = 25;
const REVEAL_HOLD_MS = 3200;

export const HudBatteryGauge = React.memo(function HudBatteryGauge({
  flashlightOn,
}: HudBatteryGaugeProps) {
  const batteryPercent = useGameSelector(selectBatteryPercentRounded);
  const lowBatFlickerPulse = useGameSelector(selectLowBatPulse);

  const [recentlyRevealed, setRecentlyRevealed] = useState(false);
  const prevFlashlightRef = useRef<boolean | null>(null);
  const prevBatteryRef = useRef<number | null>(null);
  const hideTimerRef = useRef<number | null>(null);

  const triggerReveal = () => {
    setRecentlyRevealed(true);
    if (hideTimerRef.current !== null) window.clearTimeout(hideTimerRef.current);
    hideTimerRef.current = window.setTimeout(() => {
      setRecentlyRevealed(false);
      hideTimerRef.current = null;
    }, REVEAL_HOLD_MS);
  };

  useEffect(() => {
    if (prevFlashlightRef.current !== null && prevFlashlightRef.current !== flashlightOn) {
      triggerReveal();
    }
    prevFlashlightRef.current = flashlightOn;
  }, [flashlightOn]);

  useEffect(() => {
    if (prevBatteryRef.current !== null && batteryPercent > prevBatteryRef.current) {
      triggerReveal();
    }
    prevBatteryRef.current = batteryPercent;
  }, [batteryPercent]);

  useEffect(() => {
    return () => {
      if (hideTimerRef.current !== null) window.clearTimeout(hideTimerRef.current);
    };
  }, []);

  const lowBatteryWarning = useMemo(
    () => computeLowBatteryWarningState(batteryPercent, flashlightOn, 0),
    [batteryPercent, flashlightOn]
  );

  const isLow = batteryPercent <= LOW_STAY_THRESHOLD;
  const visible = isLow || recentlyRevealed;

  return (
    <div
      data-testid="hud-battery-gauge"
      data-visible={visible ? 'true' : 'false'}
      aria-hidden={!visible}
      className={`pointer-events-none flex items-center gap-2 transition-opacity duration-500 ${
        visible ? 'opacity-90' : 'opacity-0'
      }`}
    >
      <Flashlight
        className={`h-3.5 w-3.5 shrink-0 drop-shadow-[0_1px_4px_rgba(0,0,0,0.95)] ${
          lowBatteryWarning.isWarningActive && lowBatFlickerPulse
            ? 'text-[#ff5e52]'
            : isLow
              ? 'text-[#e29b4b]'
              : flashlightOn
                ? 'text-[#e8dfc4]'
                : 'text-[#899a84]'
        }`}
        aria-hidden="true"
      />
      <div className="flex items-center gap-[3px]" aria-hidden="true">
        {[0, 1, 2, 3, 4].map((cellIdx) => {
          const cellFill = Math.max(0, Math.min(1, (batteryPercent - cellIdx * 20) / 20));
          const barColor =
            batteryPercent < BATTERY_CONFIG.criticalThreshold
              ? lowBatFlickerPulse
                ? '#ff7a6b'
                : '#d9382e'
              : batteryPercent <= LOW_STAY_THRESHOLD
                ? '#d98836'
                : flashlightOn
                  ? '#dcd4b6'
                  : '#7a8a78';
          return (
            <div
              key={cellIdx}
              className="h-[7px] w-[10px] overflow-hidden bg-black/55 ring-1 ring-white/15"
            >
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
      <span
        data-testid="hud-battery-value"
        className={`font-mono-meter text-[11px] tabular-nums [text-shadow:0_1px_4px_rgba(0,0,0,0.95)] ${
          isLow ? 'text-[#ef7b68]' : 'sr-only'
        }`}
      >
        {batteryPercent}%
      </span>
    </div>
  );
});
