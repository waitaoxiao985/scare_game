import React, { useEffect, useMemo, useRef } from 'react';
import { buildFloorMapData, computePlayerArrow, getZoneShortLabel } from '../utils/floorMap';
import { getPlayerPose } from '../utils/playerPoseStore';
import type { FloorZoneId } from '../utils/floorLayout';

interface FloorMinimapProps {
  zone: FloorZoneId;
  checkedMeterIds: readonly string[];
  collectedPickupIds: readonly string[];
  floorNumber: number;
  maxFloor: number;
  /** 主题染色（与 3D 楼层一致），让 HUD 不跳脱 */
  accentHex: string;
  compact?: boolean;
}

const MAP_W = 168;
const MAP_H = 208;

/**
 * 1999 楼道平面图 HUD：直接由 floorLayout 数据绘制。
 * 玩家箭头由 rAF 从 playerPoseStore 读取并直接写 SVG 属性，
 * 因此 60fps 移动不会触发任何 React 重渲染。
 */
export const FloorMinimap: React.FC<FloorMinimapProps> = ({
  zone,
  checkedMeterIds,
  collectedPickupIds,
  floorNumber,
  maxFloor,
  accentHex,
  compact = false,
}) => {
  const data = useMemo(() => buildFloorMapData(MAP_W, MAP_H, 7), []);
  const arrowRef = useRef<SVGPolygonElement | null>(null);
  const coordRef = useRef<HTMLSpanElement | null>(null);

  const checked = useMemo(() => new Set(checkedMeterIds), [checkedMeterIds]);
  const collected = useMemo(() => new Set(collectedPickupIds), [collectedPickupIds]);

  useEffect(() => {
    let raf = 0;
    const sync = () => {
      const pose = getPlayerPose();
      const arrow = computePlayerArrow(data.projection, pose.x, pose.z, pose.yaw, 4.6);
      if (arrowRef.current) {
        arrowRef.current.setAttribute('points', arrow.points);
      }
      if (coordRef.current) {
        coordRef.current.textContent = `X ${pose.x.toFixed(1)} · Z ${pose.z.toFixed(1)}`;
      }
      raf = window.requestAnimationFrame(sync);
    };
    raf = window.requestAnimationFrame(sync);
    return () => window.cancelAnimationFrame(raf);
  }, [data.projection]);

  return (
    <div
      className="pointer-events-none select-none"
      data-testid="floor-minimap"
      aria-label={`第 ${floorNumber} 层平面图，${getZoneShortLabel(zone)}`}
    >
      <div className="flex items-baseline justify-between gap-2 border-b border-[#588060]/30 pb-1">
        <span className="font-mono-meter text-[10px] tracking-[0.18em] text-[#c9d6c1]">
          楼道平面图
        </span>
        <span className="font-mono-meter text-[10px] tabular-nums tracking-wider text-[#e2b857]/85">
          {floorNumber}F/{maxFloor}F · 表 {checkedMeterIds.length}/{data.meters.length}
        </span>
      </div>

      <svg
        width={MAP_W}
        height={compact ? Math.round(MAP_H * 0.82) : MAP_H}
        viewBox={`0 0 ${MAP_W} ${MAP_H}`}
        preserveAspectRatio="xMidYMid meet"
        className="mt-1 block"
        role="img"
      >
        <defs>
          <radialGradient id="minimap-vignette" cx="50%" cy="46%" r="62%">
            <stop offset="0%" stopColor="#0d1a12" stopOpacity="0.9" />
            <stop offset="100%" stopColor="#040805" stopOpacity="0.98" />
          </radialGradient>
          <filter id="minimap-glow" x="-60%" y="-60%" width="220%" height="220%">
            <feGaussianBlur stdDeviation="1.5" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        <rect x="0" y="0" width={MAP_W} height={MAP_H} fill="url(#minimap-vignette)" />

        {/* 可行走板块 */}
        {data.slabs.map((s) => (
          <rect
            key={s.id}
            x={s.x}
            y={s.y}
            width={s.w}
            height={s.h}
            fill="#2c4a36"
            fillOpacity="0.28"
          />
        ))}

        {/* 墙体 */}
        {data.walls.map((w) => (
          <line
            key={w.id}
            x1={w.x1}
            y1={w.y1}
            x2={w.x2}
            y2={w.y2}
            stroke="#9db69a"
            strokeOpacity="0.62"
            strokeWidth="1.35"
            strokeLinecap="square"
          />
        ))}

        {/* 电池 */}
        {data.batteries.map((b) =>
          collected.has(b.id) ? null : (
            <circle key={b.id} cx={b.x} cy={b.y} r="1.7" fill="#c9a04a" fillOpacity="0.8" />
          )
        )}

        {/* 电表：未查红点 / 已查绿点 */}
        {data.meters.map((m) => {
          const isDone = checked.has(m.id);
          return (
            <g key={m.id} filter={isDone ? undefined : 'url(#minimap-glow)'}>
              <circle
                cx={m.x}
                cy={m.y}
                r={isDone ? 2.4 : 3.1}
                fill={isDone ? '#6fc287' : '#e0442f'}
                fillOpacity={isDone ? 0.9 : 0.95}
              />
              <circle
                cx={m.x}
                cy={m.y}
                r="4.6"
                fill="none"
                stroke={isDone ? '#6fc287' : '#e0442f'}
                strokeOpacity="0.3"
                strokeWidth="1"
              />
            </g>
          );
        })}

        {/* 玩家朝向箭头（rAF 直接更新 points） */}
        <polygon
          ref={arrowRef}
          points="0,0 0,0 0,0"
          fill={accentHex}
          fillOpacity="0.95"
          stroke="#050a06"
          strokeWidth="0.8"
          filter="url(#minimap-glow)"
        />

        {/* 北向指示 */}
        <text
          x={MAP_W - 12}
          y={14}
          textAnchor="middle"
          fontSize="8"
          fill="#9db69a"
          fillOpacity="0.75"
          fontFamily="monospace"
        >
          N
        </text>
        <line
          x1={MAP_W - 12}
          y1={17}
          x2={MAP_W - 12}
          y2={26}
          stroke="#9db69a"
          strokeOpacity="0.55"
          strokeWidth="1"
        />
      </svg>

      <div className="font-mono-meter mt-0.5 flex items-center justify-between text-[9px] tracking-[0.1em] text-[#8fa08a]">
        <span>{getZoneShortLabel(zone, floorNumber)}</span>
        <span ref={coordRef} className="tabular-nums">
          X 0.0 · Z 0.0
        </span>
      </div>
    </div>
  );
};
