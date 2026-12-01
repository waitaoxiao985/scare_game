/**
 * HUD · 全屏氛围遮罩组
 * ------------------------------------------------------------------
 * 旧实现里这些遮罩直接写在 CorridorPreview 的 JSX 中，依赖 tempo 级状态，
 * 于是每一次心跳都会重算整棵 2900 行组件树。
 * 现在它们各自只订阅自己需要的量化切片：
 *   - 心率暗角：张力 1% 量化 + 心跳脉冲布尔 + 过载 0.1s
 *   - 低电闪烁：整数电量 + 脉冲布尔
 *   - 禁忌氛围：类型/违规/阶段 三元组
 *   - 幻觉噪声：整个 effect 对象（本来就低频）
 *   - 跺脚光晕：0.01 量化（rAF 驱动，不经过 React state）
 */

import React, { useMemo } from 'react';
import { useGameSelector } from '../../hooks/useGameStore';
import {
  selectCardiacOverloadTenths,
  selectHeartbeatTension,
  selectIsCriticalOverload,
  selectBatteryPercentRounded,
  tupleEqual,
} from '../../utils/gameStore';
import { computeLowBatteryWarningState } from '../../utils/batteryEngine';
import { HEARTBEAT_CONFIG } from '../../utils/heartbeatEngine';
import type { HallucinationEffect } from '../../utils/hallucinationEngine';

const HALLUCINATION_NOISE_DATA_URI =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='120' height='120'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.82' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='120' height='120' filter='url(%23n)' opacity='0.9'/%3E%3C/svg%3E\")";

const selectBeatFlash = (s: { beatFlashActive: boolean }): boolean => s.beatFlashActive;
const selectLowBatPulse = (s: { lowBatFlickerPulse: boolean }): boolean =>
  s.lowBatFlickerPulse;
const selectHallucination = (s: { activeHallucination: HallucinationEffect | null }) =>
  s.activeHallucination;

/** 禁忌氛围三元组：[类型, 是否违规, 阶段] */
const selectTabooWash = (s: {
  activeTaboo: { type: string; phase: string; isViolating: boolean } | null;
}): [string | null, boolean, string | null] =>
  s.activeTaboo
    ? [s.activeTaboo.type, s.activeTaboo.isViolating, s.activeTaboo.phase]
    : [null, false, null];

/** 跺脚光晕按 0.01 量化：1.9s 的衰减约 52 次更新，肉眼看不出差别。 */
const selectStompFlash = (s: { stompFlash: number }): number =>
  Math.round(s.stompFlash * 100) / 100;

export interface HudAtmosphereOverlaysProps {
  frozen: boolean;
  flashlightOn: boolean;
}

export const HudAtmosphereOverlays = React.memo(function HudAtmosphereOverlays({
  frozen,
  flashlightOn,
}: HudAtmosphereOverlaysProps) {
  const tension = useGameSelector(selectHeartbeatTension);
  const tensionPercent = Math.round(tension * 100) / 100;
  const overloadSec = useGameSelector(selectCardiacOverloadTenths);
  const critical = useGameSelector(selectIsCriticalOverload);
  const beatFlash = useGameSelector(selectBeatFlash);
  const batteryPercent = useGameSelector(selectBatteryPercentRounded);
  const lowBatPulse = useGameSelector(selectLowBatPulse);
  const [tabooType, tabooViolating, tabooPhase] = useGameSelector(
    selectTabooWash,
    tupleEqual
  );
  const hallucination = useGameSelector(selectHallucination);
  const stompFlash = useGameSelector(selectStompFlash);

  const overloadRatio = Math.min(1, overloadSec / HEARTBEAT_CONFIG.lethalHoldSeconds);
  const lowBatteryWarning = useMemo(
    () => computeLowBatteryWarningState(batteryPercent, flashlightOn, 0),
    [batteryPercent, flashlightOn]
  );

  return (
    <>
      {/* 跺脚暖光爆闪 */}
      {!frozen && stompFlash > 0.004 && (
        <div
          className="pointer-events-none fixed inset-0 z-[13] transition-none"
          data-testid="stomp-light-surge-overlay"
          aria-hidden="true"
          style={{
            opacity: stompFlash,
            background:
              'radial-gradient(ellipse at center, rgba(255, 236, 178, 0.34) 0%, rgba(240, 196, 110, 0.22) 34%, rgba(120, 88, 36, 0.10) 68%, transparent 100%)',
            mixBlendMode: 'screen',
          }}
        />
      )}

      {/* 暗处幻觉噪声 */}
      {!frozen && hallucination && (
        <div
          className="pointer-events-none fixed inset-0 z-[13] overflow-hidden"
          data-testid="hallucination-noise-overlay"
          aria-hidden="true"
        >
          <div
            className="absolute inset-0"
            style={{ backgroundColor: hallucination.tintColor }}
          />
          <div
            className="absolute inset-0 bg-repeat"
            style={{
              backgroundImage: HALLUCINATION_NOISE_DATA_URI,
              backgroundSize: '120px 120px',
              opacity: hallucination.noiseOpacity,
              mixBlendMode: 'overlay',
            }}
          />
          <div
            className="absolute inset-x-0 top-[22%] h-[2px] bg-[#d8f0e2]/35"
            style={{
              boxShadow:
                '0 36vh 0 rgba(235, 196, 128, 0.28), 0 54vh 0 rgba(196, 56, 72, 0.32)',
            }}
          />
        </div>
      )}

      {/* 心率 / 过载 暗角 */}
      {!frozen && (tensionPercent >= 0.25 || overloadSec > 0) && (
        <div
          className="pointer-events-none fixed inset-0 z-[14] transition-opacity duration-150"
          data-testid="heartbeat-vignette"
          aria-hidden="true"
          style={{
            opacity: Math.min(
              0.94,
              (tensionPercent - 0.2) * (beatFlash ? 0.95 : 0.45) + overloadRatio * 0.48
            ),
            background:
              critical || overloadSec > 0
                ? 'radial-gradient(ellipse at center, transparent 48%, rgba(128, 8, 8, 0.52) 84%, rgba(20, 1, 1, 0.92) 100%)'
                : 'radial-gradient(ellipse at center, transparent 50%, rgba(92, 10, 10, 0.48) 86%, rgba(18, 2, 2, 0.88) 100%)',
          }}
        />
      )}

      {/* 低电灯丝闪烁 */}
      {lowBatteryWarning.isWarningActive && (
        <div
          className="pointer-events-none fixed inset-0 z-[14] transition-opacity duration-75"
          data-testid="low-battery-flicker-overlay"
          aria-hidden="true"
          style={{
            opacity: lowBatPulse
              ? Math.min(0.92, 0.56 + lowBatteryWarning.severity * 0.36)
              : 0.22 + lowBatteryWarning.severity * 0.18,
            background: lowBatPulse
              ? 'radial-gradient(ellipse at center, rgba(16, 8, 2, 0.28) 18%, rgba(68, 18, 6, 0.54) 72%, rgba(4, 2, 1, 0.94) 100%)'
              : 'radial-gradient(ellipse at center, transparent 46%, rgba(74, 22, 8, 0.34) 84%, rgba(8, 3, 1, 0.78) 100%)',
          }}
        />
      )}

      {/* 禁忌氛围洗色 */}
      {!frozen && tabooType && tabooPhase !== 'await_stomp' && (
        <div
          className="pointer-events-none fixed inset-0 z-[14] transition-opacity duration-200"
          data-testid="rule-taboo-atmosphere-overlay"
          aria-hidden="true"
          style={{
            background:
              tabooType === 'red_light_freeze'
                ? tabooViolating
                  ? 'radial-gradient(ellipse at center, rgba(140, 12, 10, 0.22) 22%, rgba(168, 16, 12, 0.56) 76%, rgba(40, 2, 2, 0.88) 100%)'
                  : 'radial-gradient(ellipse at center, rgba(120, 14, 12, 0.14) 28%, rgba(135, 16, 14, 0.42) 78%, rgba(28, 3, 3, 0.78) 100%)'
                : tabooViolating
                  ? 'radial-gradient(ellipse at center, transparent 32%, rgba(108, 28, 56, 0.45) 80%, rgba(18, 4, 12, 0.86) 100%)'
                  : 'radial-gradient(ellipse at center, transparent 48%, rgba(42, 68, 56, 0.25) 84%, rgba(6, 12, 10, 0.65) 100%)',
          }}
        />
      )}
    </>
  );
});
