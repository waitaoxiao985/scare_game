import {
  FLOOR_METER_BOXES,
  FLOOR_SLABS,
  FLOOR_WALLS,
  FLOOR_ZONE_META,
  type FloorZoneId,
} from './floorLayout';
import { INITIAL_BATTERY_PICKUPS } from './batteryEngine';

/**
 * 平面图投影（Floor Map Projection）
 * ------------------------------------------------------------------
 * 把 floorLayout 的米制世界坐标 (x, z) 投到 SVG 视口坐标。
 * 纯函数、零依赖，HUD 小地图与单测共用。
 */

export interface MapProjection {
  width: number;
  height: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  scale: number;
  padding: number;
  toSvg: (x: number, z: number) => { sx: number; sy: number };
}

export interface FloorMapBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/**
 * 从地板板块推导整层的世界包围盒（板块即所有可行走区域）。
 */
export function computeFloorMapBounds(): FloorMapBounds {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const slab of FLOOR_SLABS) {
    minX = Math.min(minX, slab.centerX - slab.width / 2);
    maxX = Math.max(maxX, slab.centerX + slab.width / 2);
    minZ = Math.min(minZ, slab.centerZ - slab.depth / 2);
    maxZ = Math.max(maxZ, slab.centerZ + slab.depth / 2);
  }
  return { minX, maxX, minZ, maxZ };
}

/**
 * 构建等比缩放投影。z 轴在 SVG 里向下增长，因此保持 z→y 的正向映射
 * （北 = 屏幕上 = z 更小），与玩家 yaw=0 面向 -Z 的朝向一致。
 */
export function createMapProjection(
  width: number,
  height: number,
  padding = 6,
  bounds: FloorMapBounds = computeFloorMapBounds()
): MapProjection {
  const worldW = Math.max(0.001, bounds.maxX - bounds.minX);
  const worldH = Math.max(0.001, bounds.maxZ - bounds.minZ);
  const usableW = Math.max(1, width - padding * 2);
  const usableH = Math.max(1, height - padding * 2);
  const scale = Math.min(usableW / worldW, usableH / worldH);

  const offsetX = padding + (usableW - worldW * scale) / 2;
  const offsetY = padding + (usableH - worldH * scale) / 2;

  return {
    width,
    height,
    minX: bounds.minX,
    maxX: bounds.maxX,
    minZ: bounds.minZ,
    maxZ: bounds.maxZ,
    scale,
    padding,
    toSvg: (x: number, z: number) => ({
      sx: offsetX + (x - bounds.minX) * scale,
      sy: offsetY + (z - bounds.minZ) * scale,
    }),
  };
}

export interface MapWallLine {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface MapMarker {
  id: string;
  label: string;
  x: number;
  y: number;
  kind: 'meter' | 'battery';
}

export interface FloorMapData {
  walls: MapWallLine[];
  slabs: { id: string; x: number; y: number; w: number; h: number }[];
  meters: MapMarker[];
  batteries: MapMarker[];
  projection: MapProjection;
}

/**
 * 生成 HUD 小地图所需的全部几何（墙体、可行走板块、电表、电池）。
 */
export function buildFloorMapData(width: number, height: number, padding = 6): FloorMapData {
  const projection = createMapProjection(width, height, padding);

  const walls: MapWallLine[] = FLOOR_WALLS.map((w) => {
    const a = projection.toSvg(w.x1, w.z1);
    const b = projection.toSvg(w.x2, w.z2);
    return { id: w.id, x1: a.sx, y1: a.sy, x2: b.sx, y2: b.sy };
  });

  const slabs = FLOOR_SLABS.map((s) => {
    const left = s.centerX - s.width / 2;
    const top = s.centerZ - s.depth / 2;
    const p = projection.toSvg(left, top);
    return {
      id: s.id,
      x: p.sx,
      y: p.sy,
      w: s.width * projection.scale,
      h: s.depth * projection.scale,
    };
  });

  const meters: MapMarker[] = FLOOR_METER_BOXES.map((m) => {
    const p = projection.toSvg(m.interactX, m.interactZ);
    return { id: m.id, label: m.label, x: p.sx, y: p.sy, kind: 'meter' };
  });

  const batteries: MapMarker[] = INITIAL_BATTERY_PICKUPS.map((b) => {
    const p = projection.toSvg(b.x, b.z);
    return { id: b.id, label: b.label, x: p.sx, y: p.sy, kind: 'battery' };
  });

  return { walls, slabs, meters, batteries, projection };
}

/**
 * 把玩家世界坐标 + yaw 转成 SVG 上的箭头（三角形三点）。
 * yaw = 0 面向 -Z，即屏幕正上方。
 */
export function computePlayerArrow(
  projection: MapProjection,
  playerX: number,
  playerZ: number,
  yaw: number,
  size = 5
): { cx: number; cy: number; points: string } {
  const { sx, sy } = projection.toSvg(playerX, playerZ);
  // 屏幕方向：forward = (-sin yaw, -cos yaw) 在 (x, z) 平面 → SVG 里 y 轴同向
  const fx = -Math.sin(yaw);
  const fy = -Math.cos(yaw);
  const px = -fy;
  const py = fx;

  const tipX = sx + fx * size * 1.5;
  const tipY = sy + fy * size * 1.5;
  const baseLX = sx - fx * size * 0.6 + px * size * 0.8;
  const baseLY = sy - fy * size * 0.6 + py * size * 0.8;
  const baseRX = sx - fx * size * 0.6 - px * size * 0.8;
  const baseRY = sy - fy * size * 0.6 - py * size * 0.8;

  return {
    cx: sx,
    cy: sy,
    points: `${tipX.toFixed(2)},${tipY.toFixed(2)} ${baseLX.toFixed(2)},${baseLY.toFixed(2)} ${baseRX.toFixed(2)},${baseRY.toFixed(2)}`,
  };
}

/**
 * 当前所在区域的短标签，供小地图高亮标题使用。
 */
export function getZoneShortLabel(zone: FloorZoneId, floorNumber?: number): string {
  const base = FLOOR_ZONE_META[zone].shortLabel;
  if (typeof floorNumber === 'number' && Number.isFinite(floorNumber)) {
    return base.replace(/^\d+F/, `${Math.max(1, Math.round(floorNumber))}F`);
  }
  return base;
}
