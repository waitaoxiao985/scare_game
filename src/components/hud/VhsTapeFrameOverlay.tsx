/**
 * HUD · 1999 实体 VHS 录像带 / 老 CRT 监视器边框与 VCR OSD
 * ------------------------------------------------------------------
 * 位于 270p 粗像素 3D 画布之上的清晰矢量/文字覆层（像《恶魔轮盘》一样：
 * 3D 世界粗像素强抖动，HUD 文字清爽锐利）：
 *   - 仅当未显式传入 `trackingAlert` 时，通过子组件订阅 store 布尔切片（离散翻转才重渲染）
 *   - 全程 `pointer-events-none`，位于氛围层之上、交互 HUD 与弹窗之下（z-[15]）
 *   - 严禁遮挡中央准星、底部交互提示、电表特写弹窗与守则夹板
 *   - 四周深黑 CRT 显像管暗框贴合 270p 高对比暗黑氛围与 uCrtCurvature 微弧边角
 */

import React from 'react';
import { useGameSelector } from '../../hooks/useGameStore';
import type { GameStoreState } from '../../utils/gameStore';
import { formatVcrTapeCode } from '../../utils/pixelRetroEngine';

export interface VhsTapeFrameOverlayProps {
  floorNumber: number;
  clockString: string;
  isPrologue?: boolean;
  /** 可选显式追踪干扰高亮；缺省时自动以低频布尔切片订阅 GameStore */
  trackingAlert?: boolean;
  /** 推门过场或全屏黑场时隐藏 */
  hidden?: boolean;
}

const selectTapeTrackingAlert = (s: GameStoreState): boolean =>
  s.ghostGazeLevel > 0.24 ||
  s.heartbeat.isCriticalOverload ||
  s.activeTrigger !== null ||
  s.ghostMode === 'pursuing';

interface VhsTapeFrameViewProps {
  floorNumber: number;
  clockString: string;
  isPrologue: boolean;
  trackingAlert: boolean;
  hidden: boolean;
}

const VhsTapeFrameView = React.memo(function VhsTapeFrameView({
  floorNumber,
  clockString,
  isPrologue,
  trackingAlert,
  hidden,
}: VhsTapeFrameViewProps) {
  const tapeCode = formatVcrTapeCode(floorNumber, isPrologue);

  return (
    <div
      className={`pointer-events-none fixed inset-0 z-[15] select-none overflow-hidden transition-opacity duration-200 ${
        hidden ? 'opacity-0' : 'opacity-100'
      }`}
      data-testid="vhs-tape-frame-overlay"
      data-tracking-alert={trackingAlert ? 'active' : 'idle'}
      aria-hidden="true"
    >
      {/* 四周老显像管深黑微弧机壳内框与暗黑压边（纯 CSS，零 backdrop-filter，贴合 270p 高对比焦黑暗部） */}
      <div
        className="absolute inset-0"
        style={{
          boxShadow:
            'inset 0 0 0 12px rgba(2, 3, 2, 0.98), inset 0 0 0 13px rgba(176, 192, 170, 0.11), inset 0 0 46px 18px rgba(1, 2, 1, 0.92)',
        }}
      />

      {/* 四角圆弧显像管遮角与机壳压痕角线（精准包覆 0.048 CRT 曲率边角） */}
      <svg
        className="absolute inset-0 h-full w-full"
        viewBox="0 0 1000 1000"
        preserveAspectRatio="none"
      >
        {/* 四角微弧焦黑管角 */}
        <path d="M0,0 L48,0 Q13,7 7,48 L0,48 Z" fill="#020302" />
        <path d="M1000,0 L952,0 Q987,7 993,48 L1000,48 Z" fill="#020302" />
        <path d="M0,1000 L48,1000 Q13,993 7,952 L0,952 Z" fill="#020302" />
        <path d="M1000,1000 L952,1000 Q987,993 993,952 L1000,952 Z" fill="#020302" />

        {/* 四角极克制的 CRT 内框哑光塑料倒角压痕 */}
        <path
          d="M16,56 L16,24 Q16,16 24,16 L56,16"
          fill="none"
          stroke="rgba(206, 220, 200, 0.15)"
          strokeWidth="1.25"
        />
        <path
          d="M984,56 L984,24 Q984,16 976,16 L944,16"
          fill="none"
          stroke="rgba(206, 220, 200, 0.15)"
          strokeWidth="1.25"
        />
        <path
          d="M16,944 L16,976 Q16,984 24,984 L56,984"
          fill="none"
          stroke="rgba(206, 220, 200, 0.15)"
          strokeWidth="1.25"
        />
        <path
          d="M984,944 L984,976 Q984,984 976,984 L944,984"
          fill="none"
          stroke="rgba(206, 220, 200, 0.15)"
          strokeWidth="1.25"
        />
      </svg>

      {/* 显像管顶/底极克制曲玻璃反光细边 */}
      <div
        className="absolute inset-x-12 top-[13px] h-[1px]"
        style={{
          background:
            'linear-gradient(90deg, transparent 0%, rgba(214, 232, 208, 0.11) 28%, rgba(214, 232, 208, 0.16) 50%, rgba(214, 232, 208, 0.11) 72%, transparent 100%)',
        }}
      />
      <div
        className="absolute inset-x-12 bottom-[13px] h-[1px]"
        style={{
          background:
            'linear-gradient(90deg, transparent 0%, rgba(190, 206, 184, 0.08) 50%, transparent 100%)',
        }}
      />

      {/* 左上角清晰锐利 VCR OSD（位于主目标下方，绝不遮挡 left-6 top-5 目标区） */}
      <div
        className="font-mono-meter absolute left-6 top-[74px] flex flex-col gap-0.5 text-[10.5px] leading-tight tracking-[0.18em] text-[#e1eee0]/80 [text-shadow:0_1px_4px_rgba(0,0,0,1),0_0_8px_rgba(145,204,148,0.22)]"
        data-testid="vhs-osd-top-left"
      >
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1 font-semibold text-[#eef7e8]/92">
            <span>PLAY</span>
            <span aria-hidden="true" className="text-[9px] text-[#9ee0a4]">
              ▶
            </span>
          </span>
          <span className="text-[#cadbc3]/76">SP</span>
          {trackingAlert && (
            <span className="border border-[#e0524b]/75 bg-[#3b0c0a]/85 px-1 py-[0.5px] text-[9px] font-semibold tracking-[0.16em] text-[#ff8d84]">
              TRACKING
            </span>
          )}
        </div>
        <div className="text-[10px] tracking-[0.15em] text-[#cedec7]/72">
          {tapeCode} · 1999.11.27
        </div>
      </div>

      {/* 右上角克制监视器通道印记（避开 FPS 徽章与跳过序章按钮） */}
      <div
        className="font-mono-meter absolute right-6 top-[52px] text-right text-[10px] tracking-[0.2em] text-[#d2e0cc]/54 [text-shadow:0_1px_4px_rgba(0,0,0,1)]"
        data-testid="vhs-osd-top-right"
      >
        <span>AV-1</span>
        <span className="mx-1.5 text-[#8ea089]/55">·</span>
        <span>VHS</span>
      </div>

      {/* 右下角清晰磁带时间码与计数感（右下角无交互控件） */}
      <div
        className="font-mono-meter absolute bottom-5 right-6 flex flex-col items-end gap-0.5 text-right text-[10.5px] tabular-nums tracking-[0.18em] text-[#dcead4]/74 [text-shadow:0_1px_4px_rgba(0,0,0,1)]"
        data-testid="vhs-osd-bottom-right"
      >
        <div className="flex items-center gap-2 text-[#e8f2e1]/86">
          <span className="text-[9px] tracking-[0.2em] text-[#a4b89e]/75">HI-FI</span>
          <span>{clockString}</span>
        </div>
        <div className="text-[9px] tracking-[0.2em] text-[#b4c5ae]/58">
          CNT 00:{String(Math.max(0, floorNumber)).padStart(2, '0')}:404
        </div>
      </div>
    </div>
  );
});

const VhsTapeFrameStoreBridge = React.memo(function VhsTapeFrameStoreBridge(
  props: Omit<VhsTapeFrameViewProps, 'trackingAlert'>
) {
  const trackingAlert = useGameSelector(selectTapeTrackingAlert);
  return <VhsTapeFrameView {...props} trackingAlert={trackingAlert} />;
});

export const VhsTapeFrameOverlay = React.memo(function VhsTapeFrameOverlay({
  floorNumber,
  clockString,
  isPrologue = false,
  trackingAlert,
  hidden = false,
}: VhsTapeFrameOverlayProps) {
  if (typeof trackingAlert === 'boolean') {
    return (
      <VhsTapeFrameView
        floorNumber={floorNumber}
        clockString={clockString}
        isPrologue={isPrologue}
        trackingAlert={trackingAlert}
        hidden={hidden}
      />
    );
  }
  return (
    <VhsTapeFrameStoreBridge
      floorNumber={floorNumber}
      clockString={clockString}
      isPrologue={isPrologue}
      hidden={hidden}
    />
  );
});
