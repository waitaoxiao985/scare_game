/**
 * HUD · 心率暗角
 * ------------------------------------------------------------------
 * 旧实现直接写在 CorridorPreview 的 JSX 里，依赖 `heartbeatState.tension`
 * 与 `beatFlashActive`，导致每次心跳（约 2Hz）整棵树重渲染。
 * 现在只订阅这两个来自 store 的量化切片：
 *   - tension 按 1% 量化（暗角透明度本来就乘 0.45/0.95，看不出差别）
 *   - beatFlash 布尔（每次心跳切换一次）
 * 过载部分由 props 传入（只在危机期间非零，本来就高频变化）。
 */

import React from 'react';
import { useGameSelector } from '../../hooks/useGameStore';

const selectTensionPercent = (s: { heartbeat: { tension: number } }): number =>
  Math.round(s.heartbeat.tension * 100);
const selectBeatFlash = (s: { beatFlashActive: boolean }): boolean => s.beatFlashActive;

export interface HudHeartbeatVignetteProps {
  frozen: boolean;
  /** 过载进度 0..1（0 表示未过载） */
  overloadRatio: number;
  /** 当前是否处于 >=180 BPM 的致命区间 */
  critical: boolean;
}

export const HudHeartbeatVignette = React.memo(function HudHeartbeatVignette({
  frozen,
  overloadRatio,
  critical,
}: HudHeartbeatVignetteProps) {
  const tensionPercent = useGameSelector(selectTensionPercent);
  const beatFlash = useGameSelector(selectBeatFlash);
  const tension = tensionPercent / 100;

  // Always keep the layer mounted: first-mount promotion of a full-screen gradient over the
  // WebGL canvas was a visible hitch on the first ghost encounter. Idle = opacity 0.
  const active = !frozen && (tension >= 0.25 || overloadRatio > 0);
  const opacity = active
    ? Math.min(0.94, (tension - 0.2) * (beatFlash ? 0.95 : 0.45) + overloadRatio * 0.48)
    : 0;

  return (
    <div
      className="pointer-events-none fixed inset-0 z-[14] transition-opacity duration-150"
      data-testid="heartbeat-vignette"
      aria-hidden="true"
      style={{
        opacity,
        willChange: 'opacity',
        background:
          critical || overloadRatio > 0
            ? 'radial-gradient(ellipse at center, transparent 48%, rgba(128, 8, 8, 0.52) 84%, rgba(20, 1, 1, 0.92) 100%)'
            : 'radial-gradient(ellipse at center, transparent 50%, rgba(92, 10, 10, 0.48) 86%, rgba(18, 2, 2, 0.88) 100%)',
      }}
    />
  );
});
