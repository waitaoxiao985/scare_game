/**
 * HUD · 3D 屏幕动态路标（Waypoint Beacon）
 * ------------------------------------------------------------------
 * 零 React 高频重渲染：
 *  - 当 target && !frozen 时仅启动单条 requestAnimationFrame，
 *    直接读取 playerPoseStore.getPlayerPose() 投影至视口并改写 DOM
 *    ref.style.transform 与距离文本 textContent。
 */

import React, { useEffect, useRef } from 'react';
import { getPlayerPose } from '../../utils/playerPoseStore';

export interface WaypointBeaconTarget {
  x: number;
  y?: number;
  z: number;
  label: string;
  keyHint?: string;
  urgent?: boolean;
}

export interface HudWaypointBeaconProps {
  target: WaypointBeaconTarget | null;
  frozen?: boolean;
}

const EYE_HEIGHT = 1.56;
const DEFAULT_TARGET_Y = 1.45;
const DEFAULT_FOV_DEG = 68;
const SAFE_MARGIN_PX = 56;

export const HudWaypointBeacon = React.memo(function HudWaypointBeacon({
  target,
  frozen = false,
}: HudWaypointBeaconProps) {
  const anchorRef = useRef<HTMLDivElement | null>(null);
  const distRef = useRef<HTMLSpanElement | null>(null);

  const tx = target?.x ?? 0;
  const ty = target?.y ?? DEFAULT_TARGET_Y;
  const tz = target?.z ?? 0;
  const active = Boolean(target) && !frozen;

  useEffect(() => {
    if (!active) return;

    let rafId = 0;
    let lastDistText = '';

    const updateFrame = () => {
      const anchor = anchorRef.current;
      if (anchor) {
        const pose = getPlayerPose();
        const poseExt = pose as { pitch?: number; fov?: number };
        const pitch =
          typeof poseExt.pitch === 'number' && Number.isFinite(poseExt.pitch)
            ? poseExt.pitch
            : 0;
        const fovDeg =
          typeof poseExt.fov === 'number' && Number.isFinite(poseExt.fov)
            ? poseExt.fov
            : DEFAULT_FOV_DEG;

        const yaw = pose.yaw;
        const cosP = Math.cos(pitch);
        const sinP = Math.sin(pitch);
        const sinY = Math.sin(yaw);
        const cosY = Math.cos(yaw);

        // 相机前向 / 右向 / 上向基向量
        const fwdX = -sinY * cosP;
        const fwdY = sinP;
        const fwdZ = -cosY * cosP;

        const rightX = cosY;
        const rightZ = -sinY;

        const upX = sinY * sinP;
        const upY = cosP;
        const upZ = cosY * sinP;

        const dx = tx - pose.x;
        const dy = ty - EYE_HEIGHT;
        const dz = tz - pose.z;

        const camX = dx * rightX + dz * rightZ;
        const camY = dx * upX + dy * upY + dz * upZ;
        const camZ = dx * fwdX + dy * fwdY + dz * fwdZ;

        const vw = window.innerWidth || 1280;
        const vh = window.innerHeight || 720;
        const halfH = Math.tan(((fovDeg * Math.PI) / 180) * 0.5);
        const halfW = halfH * (vw / Math.max(1, vh));

        const minX = SAFE_MARGIN_PX;
        const maxX = Math.max(SAFE_MARGIN_PX, vw - SAFE_MARGIN_PX);
        const minY = SAFE_MARGIN_PX;
        const maxY = Math.max(SAFE_MARGIN_PX, vh - SAFE_MARGIN_PX);

        let sx: number;
        let sy: number;

        if (camZ > 0.08) {
          const ndcX = camX / (camZ * halfW);
          const ndcY = camY / (camZ * halfH);
          sx = (ndcX * 0.5 + 0.5) * vw;
          sy = (0.5 - ndcY * 0.5) * vh;
        } else {
          // 目标在相机后方：沿水平/垂直方向推至安全框边缘，避免镜像翻转
          const cx = vw * 0.5;
          const cy = vh * 0.5;
          let dirX = camX;
          let dirY = -camY;
          if (Math.hypot(dirX, dirY) < 1e-4) {
            dirX = 0;
            dirY = 1;
          }
          const boundX = Math.max(1, cx - SAFE_MARGIN_PX);
          const boundY = Math.max(1, cy - SAFE_MARGIN_PX);
          const scaleX = Math.abs(dirX) > 1e-5 ? boundX / Math.abs(dirX) : Infinity;
          const scaleY = Math.abs(dirY) > 1e-5 ? boundY / Math.abs(dirY) : Infinity;
          const t = Math.min(scaleX, scaleY);
          sx = cx + dirX * t;
          sy = cy + dirY * t;
        }

        const clampedX = Math.max(minX, Math.min(maxX, sx));
        const clampedY = Math.max(minY, Math.min(maxY, sy));
        anchor.style.transform = `translate3d(${clampedX.toFixed(1)}px, ${clampedY.toFixed(1)}px, 0)`;

        if (distRef.current) {
          const distText = `${Math.hypot(dx, dy, dz).toFixed(1)}m`;
          if (distText !== lastDistText) {
            lastDistText = distText;
            distRef.current.textContent = distText;
          }
        }
      }

      rafId = window.requestAnimationFrame(updateFrame);
    };

    updateFrame();
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [active, tx, ty, tz]);

  if (!active || !target) return null;

  const urgent = Boolean(target.urgent);

  return (
    <div
      ref={anchorRef}
      data-testid="hud-waypoint-beacon"
      data-urgent={urgent ? 'true' : 'false'}
      aria-hidden="true"
      className="pointer-events-none fixed left-0 top-0 z-[21] will-change-transform"
    >
      <div className="-translate-x-1/2 -translate-y-1/2 flex flex-col items-center gap-1">
        <span
          className={`text-sm leading-none ${
            urgent
              ? 'animate-pulse text-[#ff584d] [text-shadow:0_0_10px_rgba(217,65,54,0.95)]'
              : 'text-[#e2b857] [text-shadow:0_0_8px_rgba(132,209,149,0.85)]'
          }`}
        >
          ◆
        </span>
        <div
          className={`font-mono-meter flex items-center gap-1.5 whitespace-nowrap border px-2 py-0.5 text-[0.82em] tracking-[0.12em] tabular-nums [text-shadow:0_1px_3px_rgba(0,0,0,0.95)] ${
            urgent
              ? 'animate-pulse border-[#d94136] bg-[#240606]/92 text-[#ffd8d2] shadow-[0_0_18px_rgba(217,65,54,0.55)]'
              : 'border-[#84c490]/55 bg-[#060d09]/88 text-[#e7f3dc] shadow-[0_6px_18px_rgba(0,0,0,0.85)]'
          }`}
        >
          {target.keyHint && (
            <span className={urgent ? 'font-bold text-[#ff7369]' : 'font-semibold text-[#e2b857]'}>
              [{target.keyHint}]
            </span>
          )}
          <span>{target.label}</span>
          <span className="opacity-65">·</span>
          <span ref={distRef} data-testid="hud-waypoint-distance">
            --.-m
          </span>
        </div>
      </div>
    </div>
  );
});
