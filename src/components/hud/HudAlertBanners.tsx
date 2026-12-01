/**
 * HUD · 警告横幅（心率过载倒计时 + 第三条/第四条禁忌）
 * ------------------------------------------------------------------
 * 这两个横幅被 200ms 逻辑步高频改写，是旧实现里最重的重渲染来源之一。
 * 现在它们订阅量化后的切片：
 *   - 过载秒数按 0.1s 量化（倒计时本来就用 toFixed(1) 显示）
 *   - 禁忌进度按 1% 量化（进度条宽度本来就用整数百分比）
 * 因此每拍只有「显示值真的变了」才会重渲染。
 */

import React from 'react';
import { HeartPulse, ShieldAlert } from 'lucide-react';
import { useGameSelector } from '../../hooks/useGameStore';
import {
  selectBpm,
  selectCardiacOverloadTenths,
  selectIsCriticalOverload,
  tupleEqual,
} from '../../utils/gameStore';
import { OPERA_LOOK_DOWN_PITCH_RAD } from '../../utils/ruleEngine';
import { HEARTBEAT_CONFIG as HB_CONFIG } from '../../utils/heartbeatEngine';

export interface HudAlertBannersProps {
  frozen: boolean;
  flashlightOn: boolean;
}

/** 过载进度条宽度（整数 %）。 */
const selectOverloadRatioPercent = (s: { cardiacOverloadSec: number }): number =>
  Math.round(Math.min(1, s.cardiacOverloadSec / HB_CONFIG.lethalHoldSeconds) * 100);

/** 禁忌横幅所需的 4 元组：[类型, 阶段, 是否违规, 进度百分比] */
type TabooTuple = [string | null, string | null, boolean, number];

const selectTabooTuple = (s: {
  activeTaboo: {
    type: string;
    phase: string;
    isViolating: boolean;
    holdProgressSec: number;
    requiredHoldSec: number;
  } | null;
}): TabooTuple => {
  const t = s.activeTaboo;
  if (!t) return [null, null, false, 0];
  return [
    t.type,
    t.phase,
    t.isViolating,
    Math.min(100, Math.round((t.holdProgressSec / t.requiredHoldSec) * 100)),
  ];
};

const selectIsStationary = (s: { isStationary: boolean }): boolean => s.isStationary;
const selectIsLookingDown = (s: { playerPitch: number }): boolean =>
  s.playerPitch <= OPERA_LOOK_DOWN_PITCH_RAD;

export const HudAlertBanners = React.memo(function HudAlertBanners({
  frozen,
  flashlightOn,
}: HudAlertBannersProps) {
  const bpm = useGameSelector(selectBpm);
  const overloadSec = useGameSelector(selectCardiacOverloadTenths);
  const overloadPercent = useGameSelector(selectOverloadRatioPercent);
  const critical = useGameSelector(selectIsCriticalOverload);
  const [tabooType, tabooPhase, tabooViolating, tabooPercent] = useGameSelector(
    selectTabooTuple,
    tupleEqual
  );
  const isStationary = useGameSelector(selectIsStationary);
  const isLookingDown = useGameSelector(selectIsLookingDown);

  const showCriticalOverloadBar = !frozen && (overloadSec > 0.05 || critical);
  const showRuleTabooBanner = !frozen && !showCriticalOverloadBar && tabooType !== null;
  const overloadRemainingSec = Math.max(
    0,
    HB_CONFIG.lethalHoldSeconds - overloadSec
  );

  return (
    <>
      {/* Top-Center ≥180 BPM 心率过载猝死倒计时 */}
      {showCriticalOverloadBar && (
        <div
          role="alert"
          data-testid="cardiac-overload-alert"
          className="danger-toast-pulse fixed left-1/2 top-5 w-[min(560px,88vw)] -translate-x-1/2 border-2 border-[#ff4236] bg-[#240505]/94 px-6 py-3.5 text-center shadow-[0_14px_44px_rgba(0,0,0,0.95)]"
        >
          <div className="font-mono-meter flex items-center justify-center gap-2 text-sm font-bold tracking-[0.14em] text-[#ffd4ce] tabular-nums">
            <HeartPulse className="h-5 w-5 text-[#ff4b3e]" />
            <span>
              心率过载 {bpm} BPM · 猝死倒计时 {overloadRemainingSec.toFixed(1)}s
            </span>
          </div>
          <div className="mt-2 h-[6px] w-full overflow-hidden bg-[#3a0d0b]">
            <div
              className="h-full bg-[#ff3428] transition-[width] duration-150"
              style={{ width: `${overloadPercent}%` }}
            />
          </div>
          <div className="mt-1.5 text-xs font-medium tracking-wider text-[#ffb3a8]">
            移开视线并停步缓气，或立即拾取电池平复心率！
          </div>
        </div>
      )}

      {/* Top-Center 第三条 / 第四条 禁忌横幅 */}
      {showRuleTabooBanner && (
        <div
          role="alert"
          data-testid="active-rule-taboo-banner"
          className={`danger-toast-pulse fixed left-1/2 top-5 w-[min(640px,90vw)] -translate-x-1/2 border-2 px-6 py-4 text-center shadow-[0_16px_48px_rgba(0,0,0,0.95)] ${
            tabooViolating
              ? 'border-[#ff3b30] bg-[#2c0606]/95 text-[#ffdad4]'
              : tabooPhase === 'await_stomp'
                ? 'border-[#e2b857] bg-[#1a1406]/95 text-[#fcf0c5]'
                : 'border-[#e04a3a] bg-[#180808]/93 text-[#f7ddd4]'
          }`}
        >
          <div className="font-mono-meter flex items-center justify-center gap-2 text-sm font-bold tracking-[0.16em]">
            <ShieldAlert className="h-5 w-5 text-[#ff584d]" />
            <span>
              {tabooType === 'red_light_freeze'
                ? tabooPhase === 'await_stomp'
                  ? '第三条【红灯屏息】· 红灯已灭，立即按 [Space] 跺脚！'
                  : '第三条【红灯屏息】· 关手电 [F] 并站定不动！'
                : '第四条【非礼勿视】· 压低视角盯死脚下地砖！'}
            </span>
          </div>

          {tabooPhase !== 'await_stomp' ? (
            <>
              <div className="mt-2 h-[5px] w-full overflow-hidden bg-[#2b1010]">
                <div
                  className="h-full transition-[width,background-color] duration-150"
                  style={{
                    width: `${tabooPercent}%`,
                    backgroundColor: tabooViolating ? '#ff3428' : '#7ac98c',
                  }}
                />
              </div>
              <div className="font-mono-meter mt-1.5 flex items-center justify-center gap-4 text-[11px]">
                {tabooType === 'red_light_freeze' ? (
                  <>
                    <span
                      className={!flashlightOn ? 'text-[#84d195]' : 'font-semibold text-[#ff6b61]'}
                    >
                      手电：{!flashlightOn ? '已关闭 ✓' : '仍亮着 · 按 F 关灯'}
                    </span>
                    <span
                      className={
                        isStationary ? 'text-[#84d195]' : 'font-semibold text-[#ff6b61]'
                      }
                    >
                      脚步：{isStationary ? '已站定 ✓' : '移动中 · 立即停步'}
                    </span>
                  </>
                ) : (
                  <span
                    className={
                      isLookingDown ? 'text-[#84d195]' : 'font-semibold text-[#ff6b61]'
                    }
                  >
                    视角：{isLookingDown ? '已低头避视 ✓' : '请向下拖动鼠标盯住脚下地砖'}
                  </span>
                )}
              </div>
            </>
          ) : (
            <div className="mt-1.5 text-[11px] tracking-wider text-[#f3dfb0]">
              血红灯光已退去——立刻按空格键 [Space] 跺脚震亮昏黄声控灯！
            </div>
          )}
        </div>
      )}
    </>
  );
});
