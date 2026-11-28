export type FloorZoneId = 'foyer' | 'main_corridor' | 'west_wing' | 'east_stairwell';

export interface FloorZoneMeta {
  id: FloorZoneId;
  name: string;
  shortLabel: string;
  ambientHint: string;
}

export const FLOOR_ZONE_META: Record<FloorZoneId, FloorZoneMeta> = {
  foyer: {
    id: 'foyer',
    name: '单元门厅',
    shortLabel: '1F · 单元门厅',
    ambientHint: '老式绿漆信报箱与铁栅单元门',
  },
  main_corridor: {
    id: 'main_corridor',
    name: '主走廊 · 404 方向',
    shortLabel: '1F · 主走廊',
    ambientHint: '尽头是四〇四铁门与红绣鞋',
  },
  west_wing: {
    id: 'west_wing',
    name: '西翼 · 101-102 户',
    shortLabel: '1F · 西翼居民廊',
    ambientHint: '走廊堆满杂物，102 户附近潮湿阴冷',
  },
  east_stairwell: {
    id: 'east_stairwell',
    name: '东翼 · 103 户与楼梯间',
    shortLabel: '1F · 东翼楼梯间',
    ambientHint: '高窗漏下冷青月光，楼梯深处偶有异响',
  },
};

export interface Aabb2D {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface FloorSlabSpec {
  id: string;
  centerX: number;
  centerZ: number;
  width: number;
  depth: number;
}

export interface WallSegmentSpec {
  id: string;
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  thickness?: number;
}

export interface MeterBoxSpec {
  id: string;
  label: string;
  zone: FloorZoneId;
  /** Wall-mounted 3D position */
  x: number;
  y: number;
  z: number;
  rotY: number;
  /** Grounded standing point directly in front of meter box */
  interactX: number;
  interactZ: number;
  readingText: string;
}

export const FLOOR_HEIGHT = 3.2;
export const WALL_THICKNESS = 0.18;
export const PLAYER_RADIUS = 0.34;
export const METER_INTERACT_RADIUS = 2.45;

export const PLAYER_SPAWN = {
  x: 0,
  z: 5.45,
  yaw: 0,
  pitch: -0.04,
} as const;

/**
 * Four contiguous rectangular floor/ceiling slabs covering the expanded 1F plan:
 * - South Entry Foyer: 5.4m x 4.4m (x in [-2.7, 2.7], z in [2.2, 6.6])
 * - Central/North Main Corridor: 4.6m x 9.0m (x in [-2.3, 2.3], z in [-6.8, 2.2])
 * - West Residential Wing: 7.2m x 3.6m (x in [-9.5, -2.3], z in [-2.8, 0.8])
 * - East Stairwell Hall + Stair Bay: 7.0m x 3.8m + 3.2m x 2.7m north stair bay
 */
export const FLOOR_SLABS: readonly FloorSlabSpec[] = [
  { id: 'slab-foyer', centerX: 0, centerZ: 4.4, width: 5.4, depth: 4.4 },
  { id: 'slab-main', centerX: 0, centerZ: -2.3, width: 4.6, depth: 9.0 },
  { id: 'slab-west', centerX: -5.9, centerZ: -1.0, width: 7.2, depth: 3.6 },
  { id: 'slab-east', centerX: 5.8, centerZ: -1.0, width: 7.0, depth: 3.8 },
  { id: 'slab-stair-bay', centerX: 7.7, centerZ: -4.25, width: 3.2, depth: 2.7 },
];

/**
 * Single source of truth for exterior & interior partition wall segments.
 * Both Three.js wall meshes and 2D AABB colliders are derived directly from this list.
 */
export const FLOOR_WALLS: readonly WallSegmentSpec[] = [
  // South Entry Foyer perimeter
  { id: 'wall-foyer-south', x1: -2.7, z1: 6.6, x2: 2.7, z2: 6.6 },
  { id: 'wall-foyer-west', x1: -2.7, z1: 2.2, x2: -2.7, z2: 6.6 },
  { id: 'wall-foyer-east', x1: 2.7, z1: 2.2, x2: 2.7, z2: 6.6 },
  { id: 'wall-foyer-shoulder-w', x1: -2.7, z1: 2.2, x2: -2.3, z2: 2.2 },
  { id: 'wall-foyer-shoulder-e', x1: 2.3, z1: 2.2, x2: 2.7, z2: 2.2 },

  // Main Corridor walls (split around West & East wing openings)
  { id: 'wall-main-west-s', x1: -2.3, z1: 0.8, x2: -2.3, z2: 2.2 },
  { id: 'wall-main-west-n', x1: -2.3, z1: -6.8, x2: -2.3, z2: -2.8 },
  { id: 'wall-main-east-s', x1: 2.3, z1: 0.9, x2: 2.3, z2: 2.2 },
  { id: 'wall-main-east-n', x1: 2.3, z1: -6.8, x2: 2.3, z2: -2.9 },
  { id: 'wall-main-north-404', x1: -2.3, z1: -6.8, x2: 2.3, z2: -6.8 },

  // West Residential Wing (Units 101 & 102)
  { id: 'wall-west-north', x1: -9.5, z1: -2.8, x2: -2.3, z2: -2.8 },
  { id: 'wall-west-south', x1: -9.5, z1: 0.8, x2: -2.3, z2: 0.8 },
  { id: 'wall-west-end', x1: -9.5, z1: -2.8, x2: -9.5, z2: 0.8 },

  // East Stairwell Wing (Unit 103 & Stairwell Bay)
  { id: 'wall-east-north', x1: 2.3, z1: -2.9, x2: 6.1, z2: -2.9 },
  { id: 'wall-east-south', x1: 2.3, z1: 0.9, x2: 9.3, z2: 0.9 },
  { id: 'wall-east-outer', x1: 9.3, z1: -5.6, x2: 9.3, z2: 0.9 },
  { id: 'wall-stair-west', x1: 6.1, z1: -5.6, x2: 6.1, z2: -2.9 },
  { id: 'wall-stair-north', x1: 6.1, z1: -5.6, x2: 9.3, z2: -5.6 },
];

/**
 * Grounded 3D prop & stairwell physical colliders (crates, bicycle, mailbox base, stair railing).
 */
export const OBSTACLE_COLLIDERS: readonly Aabb2D[] = [
  // Foyer west wall mailbox bench / low shelf footprint
  { id: 'obs-foyer-mailbox', minX: -2.7, maxX: -2.25, minZ: 2.55, maxZ: 4.35 },
  // West Wing clutter stack #1 (wooden crates & washbasin near south wall)
  { id: 'obs-west-crates', minX: -6.25, maxX: -4.95, minZ: -0.15, maxZ: 0.8 },
  // West Wing leaning vintage bicycle & cardboard boxes near 102 south wall
  { id: 'obs-west-bike', minX: -8.95, maxX: -7.45, minZ: -0.05, maxZ: 0.8 },
  // East Wing small stacked boxes near south-east corner
  { id: 'obs-east-boxes', minX: 7.05, maxX: 8.15, minZ: 0.15, maxZ: 0.9 },
  // East Stairwell concrete steps + iron handrail barricade (keeps player at stair foot)
  { id: 'obs-east-stairs', minX: 6.1, maxX: 9.3, minZ: -5.6, maxZ: -2.05 },
];

export function wallToAabb(wall: WallSegmentSpec): Aabb2D {
  const halfT = (wall.thickness ?? WALL_THICKNESS) * 0.5;
  return {
    id: wall.id,
    minX: Math.min(wall.x1, wall.x2) - halfT,
    maxX: Math.max(wall.x1, wall.x2) + halfT,
    minZ: Math.min(wall.z1, wall.z2) - halfT,
    maxZ: Math.max(wall.z1, wall.z2) + halfT,
  };
}

export const ALL_COLLIDERS: readonly Aabb2D[] = [
  ...FLOOR_WALLS.map(wallToAabb),
  ...OBSTACLE_COLLIDERS,
];

/**
 * Three distributed 1999 electric meter checkpoints across Main Corridor, West Wing, and East Stairwell.
 */
export const FLOOR_METER_BOXES: readonly MeterBoxSpec[] = [
  {
    id: 'meter-main',
    label: '主廊 404 总电表箱',
    zone: 'main_corridor',
    x: -2.16,
    y: 1.54,
    z: -4.5,
    rotY: Math.PI / 2,
    interactX: -1.55,
    interactZ: -4.5,
    readingText: '0404.0 kWh · 铝盘缓慢正转',
  },
  {
    id: 'meter-west',
    label: '西翼 101-102 分电表箱',
    zone: 'west_wing',
    x: -9.36,
    y: 1.54,
    z: -1.0,
    rotY: Math.PI / 2,
    interactX: -8.65,
    interactZ: -1.0,
    readingText: '0102.4 kWh · 102 户接线潮湿发烫',
  },
  {
    id: 'meter-east',
    label: '东翼 103 楼梯分电表箱',
    zone: 'east_stairwell',
    x: 4.6,
    y: 1.54,
    z: 0.76,
    rotY: Math.PI,
    interactX: 4.6,
    interactZ: 0.12,
    readingText: '0103.8 kWh · 箱内隐约传出 50Hz 爆弧声',
  },
];

/**
 * Computes world-space horizontal displacement (dx, dz) from forward/strafe inputs and current yaw.
 * At yaw = 0, forward faces -Z (North) and right faces +X (East).
 * Turning left increases yaw (counter-clockwise in XZ viewed from +Y).
 */
export function computeRelativeMoveDelta(
  forwardInput: number,
  strafeInput: number,
  yaw: number,
  moveSpeed: number,
  dt: number
): { dx: number; dz: number } {
  if ((forwardInput === 0 && strafeInput === 0) || moveSpeed <= 0 || dt <= 0) {
    return { dx: 0, dz: 0 };
  }
  const len = Math.hypot(forwardInput, strafeInput);
  const f = forwardInput / len;
  const s = strafeInput / len;

  const forwardX = -Math.sin(yaw);
  const forwardZ = -Math.cos(yaw);
  const rightX = Math.cos(yaw);
  const rightZ = -Math.sin(yaw);

  const step = moveSpeed * dt;
  return {
    dx: (forwardX * f + rightX * s) * step,
    dz: (forwardZ * f + rightZ * s) * step,
  };
}

function pushCircleOutOfAabb(
  x: number,
  z: number,
  radius: number,
  box: Aabb2D
): { x: number; z: number; collided: boolean } {
  const closestX = Math.max(box.minX, Math.min(x, box.maxX));
  const closestZ = Math.max(box.minZ, Math.min(z, box.maxZ));
  const diffX = x - closestX;
  const diffZ = z - closestZ;
  const distSq = diffX * diffX + diffZ * diffZ;

  if (distSq >= radius * radius) {
    return { x, z, collided: false };
  }

  if (distSq > 1e-8) {
    const dist = Math.sqrt(distSq);
    const push = radius - dist;
    return {
      x: x + (diffX / dist) * push,
      z: z + (diffZ / dist) * push,
      collided: true,
    };
  }

  // Fallback if center penetrated inside AABB: eject along shallowest axis
  const leftPen = Math.abs(x - box.minX);
  const rightPen = Math.abs(box.maxX - x);
  const topPen = Math.abs(z - box.minZ);
  const botPen = Math.abs(box.maxZ - z);
  const minPen = Math.min(leftPen, rightPen, topPen, botPen);

  if (minPen === leftPen) return { x: box.minX - radius, z, collided: true };
  if (minPen === rightPen) return { x: box.maxX + radius, z, collided: true };
  if (minPen === topPen) return { x, z: box.minZ - radius, collided: true };
  return { x, z: box.maxZ + radius, collided: true };
}

/**
 * Resolves 2D circle-vs-AABB movement with sub-stepped anti-tunneling and smooth wall sliding.
 */
export function resolveCircleWallCollision(
  startX: number,
  startZ: number,
  dx: number,
  dz: number,
  radius: number = PLAYER_RADIUS,
  colliders: readonly Aabb2D[] = ALL_COLLIDERS
): { x: number; z: number; collided: boolean } {
  const totalDist = Math.hypot(dx, dz);
  const maxStep = Math.max(0.08, radius * 0.45);
  const steps = Math.max(1, Math.ceil(totalDist / maxStep));
  const stepDx = dx / steps;
  const stepDz = dz / steps;

  let x = startX;
  let z = startZ;
  let collided = false;

  for (let s = 0; s < steps; s++) {
    // Axis-separated X pass
    x += stepDx;
    for (let i = 0; i < colliders.length; i++) {
      const res = pushCircleOutOfAabb(x, z, radius, colliders[i]);
      if (res.collided) {
        x = res.x;
        z = res.z;
        collided = true;
      }
    }

    // Axis-separated Z pass
    z += stepDz;
    for (let i = 0; i < colliders.length; i++) {
      const res = pushCircleOutOfAabb(x, z, radius, colliders[i]);
      if (res.collided) {
        x = res.x;
        z = res.z;
        collided = true;
      }
    }

    // Corner stabilization pass (prevents micro-overlap at L-junction corners)
    for (let i = 0; i < colliders.length; i++) {
      const res = pushCircleOutOfAabb(x, z, radius, colliders[i]);
      if (res.collided) {
        x = res.x;
        z = res.z;
        collided = true;
      }
    }
  }

  return { x, z, collided };
}

/**
 * Classifies player world coordinates (x, z) into one of the four 1F zones.
 */
export function detectFloorZone(x: number, z: number): FloorZoneId {
  if (x < -2.3) return 'west_wing';
  if (x > 2.3) return 'east_stairwell';
  if (z >= 2.2) return 'foyer';
  return 'main_corridor';
}

/**
 * Finds the nearest wall-mounted meter box within horizontal interaction reach.
 */
export function findNearestMeterBox(
  playerX: number,
  playerZ: number,
  meters: readonly MeterBoxSpec[] = FLOOR_METER_BOXES,
  maxRadius: number = METER_INTERACT_RADIUS
): { meter: MeterBoxSpec; distance: number } | null {
  let best: { meter: MeterBoxSpec; distance: number } | null = null;
  for (let i = 0; i < meters.length; i++) {
    const m = meters[i];
    const dist = Math.hypot(m.interactX - playerX, m.interactZ - playerZ);
    if (dist <= maxRadius && (!best || dist < best.distance)) {
      best = { meter: m, distance: Number(dist.toFixed(3)) };
    }
  }
  return best;
}
