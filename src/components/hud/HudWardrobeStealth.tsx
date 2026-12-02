/**
 * HUD · 衣柜硬核避险状态条
 * ------------------------------------------------------------------
 * 仅在玩家藏身衣柜且场景未冻结时渲染：
 *  - 常态：「手电已自动熄灭 · 平复呼吸中」
 *  - 怨灵驻足门外（ghostMode === 'wardrobe_stalk'）：
 *    切换暗红警报态「她在门缝外！按住 [Space] 屏息！」并显示 10 段复古屏息气力条。
 *
 * 性能红线：
 *  - 通过 useGameSelector + tupleEqual 仅订阅最小量化切片；
 *  - 非躲柜期间恒返回静态元组，0 额外重渲染；
 *  - 同时支持父层传入量化 props 覆盖，方便总控部按需接入。
 */

import React from 'react';
import { EyeOff, ShieldAlert, Wind } from 'lucide-react';
import { useGameSelector } from '../../hooks/useGameStore';
import { tupleEqual, type GameStoreState } from '../../utils/gameStore';

export interface HudWardrobeStealthProps {
  /** 场景冻结（暂停 / 弹窗 / 结算 / 转场）时隐藏 */
  frozen?: boolean;
  /** 可选：当前藏身衣柜名称（仅作辅助标注） */
  wardrobeLabel?: string | null;
  /** 可选：父层显式传入藏身状态；省略时订阅 store.hidingWardrobeId !== null */
  isHiding?: boolean;
  /** 可选：父层显式传入怨灵模式；省略时订阅 store.ghostMode */
  ghostMode?: string;
  /** 可选：父层显式传入屏息气力（0..100，量化整数）；省略时读取 store.breathStamina */
  breathStamina?: number;
  /** 可选：父层显式传入是否正在按住 [Space] 屏息；省略时读取 store.isHoldingBreath */
  isHoldingBreath?: boolean;
  /** 可选：玩家在柜内手动重新打开有电的手电时告警 */
  flashlightLeaking?: boolean;
}

type WardrobeStoreExt = GameStoreState & {
  breathStamina?: number;
  isHoldingBreath?: boolean;
};

type WardrobeStealthTuple = readonly [
  storeHiding: boolean,
  storeStalking: boolean,
  storeStamina: number | null,
  storeHolding: boolean,
];

const IDLE_TUPLE: WardrobeStealthTuple = [false, false, null, false];

const SEGMENT_COUNT = 10;
const SEGMENT_INDICES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

const selectWardrobeStealthSlice = (s: GameStoreState): WardrobeStealthTuple => {
  const ext = s as WardrobeStoreExt;
  const storeHiding = s.hidingWardrobeId !== null;
  const storeStalking = s.ghostMode === 'wardrobe_stalk';
  const rawStamina = ext.breathStamina;
  // gameStore.breathStamina is 0..1 (quantized in 0.05 increments -> 0..100% display).
  const hasActiveStamina =
    typeof rawStamina === 'number' &&
    Number.isFinite(rawStamina) &&
    (storeHiding || storeStalking || rawStamina < 1);
  const storeHolding = Boolean(ext.isHoldingBreath) && (storeHiding || storeStalking);

  if (!storeHiding && !storeStalking && !hasActiveStamina && !storeHolding) {
    return IDLE_TUPLE;
  }

  const scaledPercent =
    hasActiveStamina && rawStamina !== undefined
      ? rawStamina <= 1
        ? rawStamina * 100
        : rawStamina
      : null;
  const quantizedStamina =
    scaledPercent !== null ? Math.max(0, Math.min(100, Math.round(scaledPercent))) : null;
  return [storeHiding, storeStalking, quantizedStamina, storeHolding];
};

export const HudWardrobeStealth = React.memo(function HudWardrobeStealth({
  frozen = false,
  wardrobeLabel,
  isHiding: isHidingProp,
  ghostMode: ghostModeProp,
  breathStamina: breathStaminaProp,
  isHoldingBreath: isHoldingBreathProp,
  flashlightLeaking = false,
}: HudWardrobeStealthProps) {
  const [storeHiding, storeStalking, storeStamina, storeHolding] = useGameSelector(
    selectWardrobeStealthSlice,
    tupleEqual
  );

  const isHiding = isHidingProp ?? storeHiding;
  if (frozen || !isHiding) return null;

  const isStalking =
    ghostModeProp !== undefined ? ghostModeProp === 'wardrobe_stalk' : storeStalking;
  const rawBreath = breathStaminaProp ?? storeStamina ?? 100;
  const breathPercent = Math.max(0, Math.min(100, Math.round(rawBreath)));
  const isHoldingBreath = isHoldingBreathProp ?? storeHolding;

  const isLowBreath = breathPercent <= 25;
  const isWarnBreath = breathPercent > 25 && breathPercent <= 50;

  return (
    <div
      role={isStalking ? 'alert' : 'status'}
      aria-live={isStalking ? 'assertive' : 'polite'}
      data-testid="hud-wardrobe-stealth"
      data-state={isStalking ? 'wardrobe_stalk' : 'calm'}
      className="pointer-events-none fixed bottom-[124px] left-1/2 z-[22] w-[min(520px,90vw)] -translate-x-1/2"
    >
      {isStalking ? (
        <div className="danger-toast-pulse border-2 border-[#ff4236] bg-[#240505]/95 px-5 py-3 text-center shadow-[0_14px_44px_rgba(0,0,0,0.95)]">
          {/* 暗红警报主标题 */}
          <div className="font-mono-meter flex items-center justify-center gap-2 text-sm font-bold tracking-[0.14em] text-[#ffd4ce] [text-shadow:0_1px_4px_rgba(0,0,0,0.95)]">
            <ShieldAlert className="h-4 w-4 shrink-0 text-[#ff5448]" aria-hidden="true" />
            <span>她在门缝外！按住 [Space] 屏息！</span>
          </div>

          {/* 复古 10 段式屏息气力条 */}
          <div
            className="mt-2.5 border-t border-[#ff5448]/30 pt-2"
            data-testid="hud-breath-stamina-bar"
            data-breath-stamina={breathPercent}
          >
            <div className="font-mono-meter flex items-center justify-between text-[11px] tracking-[0.12em] tabular-nums">
              <span className="flex items-center gap-1.5 text-[#f4b8ae]">
                <Wind className="h-3.5 w-3.5 shrink-0 text-[#ff7369]" aria-hidden="true" />
                <span>
                  {isHoldingBreath
                    ? '屏息闭气中 · 切勿松手'
                    : isLowBreath
                      ? '屏息气力告急'
                      : '屏息气力'}
                </span>
              </span>
              <strong
                data-testid="hud-breath-stamina-value"
                className={
                  isLowBreath
                    ? 'font-bold text-[#ff4d42]'
                    : isWarnBreath
                      ? 'font-semibold text-[#e29b4b]'
                      : 'font-semibold text-[#f3dfb0]'
                }
              >
                {breathPercent}%
              </strong>
            </div>

            <div
              className="mt-1.5 grid grid-cols-10 gap-1 border border-[#6e1c18]/80 bg-[#140303]/90 p-1"
              aria-hidden="true"
            >
              {SEGMENT_INDICES.map((segIdx) => {
                const segFill = Math.max(
                  0,
                  Math.min(1, (breathPercent - segIdx * (100 / SEGMENT_COUNT)) / (100 / SEGMENT_COUNT))
                );
                const segColor = isLowBreath
                  ? '#ff3428'
                  : isWarnBreath
                    ? '#e28836'
                    : isHoldingBreath
                      ? '#f2cf72'
                      : '#d6a84a';
                return (
                  <div
                    key={segIdx}
                    className="h-[7px] overflow-hidden bg-[#2b0b0a] shadow-[inset_0_1px_2px_rgba(0,0,0,0.85)]"
                  >
                    <div
                      className="h-full transition-[width,background-color] duration-100"
                      style={{
                        width: `${Math.round(segFill * 100)}%`,
                        backgroundColor: segColor,
                      }}
                    />
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      ) : flashlightLeaking ? (
        <div className="danger-toast-pulse border-2 border-[#ff4236] bg-[#240505]/95 px-4 py-2.5 text-center shadow-[0_10px_28px_rgba(0,0,0,0.88)]">
          {wardrobeLabel && (
            <div className="font-mono-meter mb-0.5 text-[10px] tracking-[0.22em] text-[#f4b8ae]">
              柜内隐蔽 · {wardrobeLabel}
            </div>
          )}
          <div className="font-mono-meter flex items-center justify-center gap-2 text-xs font-bold tracking-[0.14em] text-[#ffd4ce] [text-shadow:0_1px_3px_rgba(0,0,0,0.95)]">
            <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-[#ff5448]" aria-hidden="true" />
            <span>手电光正透出柜缝！立刻按 [F] 关灯！</span>
          </div>
        </div>
      ) : (
        <div className="border border-[#588060]/45 bg-[#060b08]/94 px-4 py-2.5 text-center shadow-[0_10px_28px_rgba(0,0,0,0.88)]">
          {wardrobeLabel && (
            <div className="font-mono-meter mb-0.5 text-[10px] tracking-[0.22em] text-[#8fa08a]">
              柜内隐蔽 · {wardrobeLabel}
            </div>
          )}
          <div className="font-mono-meter flex items-center justify-center gap-2 text-xs tracking-[0.16em] text-[#cde0c6] [text-shadow:0_1px_3px_rgba(0,0,0,0.95)]">
            <EyeOff className="h-3.5 w-3.5 shrink-0 text-[#84c490]" aria-hidden="true" />
            <span>手电已自动熄灭 · 平复呼吸中</span>
          </div>
        </div>
      )}
    </div>
  );
});
