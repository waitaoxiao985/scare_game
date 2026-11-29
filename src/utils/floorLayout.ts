export type FloorZoneId =
  | 'foyer'
  | 'main_corridor'
  | 'west_wing'
  | 'east_stairwell'
  | 'nw_laundry_wing'
  | 'ne_meter_wing';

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
    name: '超长主廊 · 404 方向',
    shortLabel: '1F · 主走廊',
    ambientHint: '深邃主廊两侧错落支廊密布，尽头通往四〇四铁门',
  },
  west_wing: {
    id: 'west_wing',
    name: '西南翼 · 101-102 拐角',
    shortLabel: '1F · 西南支廊',
    ambientHint: '101 户堆满杂物，向北 L 形暗角直通 102 户',
  },
  east_stairwell: {
    id: 'east_stairwell',
    name: '东中翼 · 103 与楼梯间',
    shortLabel: '1F · 东翼楼梯间',
    ambientHint: '高窗漏下微弱冷青月光，楼梯上方隐入无尽黑雾',
  },
  nw_laundry_wing: {
    id: 'nw_laundry_wing',
    name: '西北翼 · 104-105 杂物折角',
    shortLabel: '1F · 西北暗角',
    ambientHint: '潮湿积水与废旧煤炉堆积，北折盲角视距极短',
  },
  ne_meter_wing: {
    id: 'ne_meter_wing',
    name: '东北翼 · 106-107 水表盲角',
    shortLabel: '1F · 东北支廊',
    ambientHint: '铸铁管道滋滋作响，南折盲角深处藏有分电表箱',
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
 * Expanded 1F residential building layout (~26m long x 20m wide):
 * - South Entry Foyer: x in [-2.7, 2.7], z in [2.2, 6.6]
 * - Elongated Main Spine: x in [-2.3, 2.3], z in [-19.4, 2.2] (21.6m long corridor to Door 404)
 * - South-West 101-102 Wing + North L-Turn: x in [-9.5, -2.3], z in [-2.8, 0.8] & [-9.5, -6.5] x [-6.0, -2.8]
 * - Mid-East 103 & Stairwell Wing: x in [2.3, 9.3], z in [-2.9, 0.9] & [6.1, 9.3] x [-5.6, -2.9]
 * - North-West 104-105 Laundry Wing + North L-Turn: x in [-10.0, -2.3], z in [-12.2, -8.8] & [-10.0, -6.8] x [-16.2, -12.2]
 * - North-East 106-107 Water-Meter Wing + South L-Turn: x in [2.3, 10.0], z in [-15.6, -12.2] & [6.8, 10.0] x [-12.2, -8.4]
 */
export const FLOOR_SLABS: readonly FloorSlabSpec[] = [
  { id: 'slab-foyer', centerX: 0, centerZ: 4.4, width: 5.4, depth: 4.4 },
  { id: 'slab-main', centerX: 0, centerZ: -8.6, width: 4.6, depth: 21.6 },
  { id: 'slab-sw-stem', centerX: -5.9, centerZ: -1.0, width: 7.2, depth: 3.6 },
  { id: 'slab-sw-turn', centerX: -8.0, centerZ: -4.4, width: 3.0, depth: 3.2 },
  { id: 'slab-east-stem', centerX: 5.8, centerZ: -1.0, width: 7.0, depth: 3.8 },
  { id: 'slab-stair-bay', centerX: 7.7, centerZ: -4.25, width: 3.2, depth: 2.7 },
  { id: 'slab-nw-stem', centerX: -6.15, centerZ: -10.5, width: 7.7, depth: 3.4 },
  { id: 'slab-nw-turn', centerX: -8.4, centerZ: -14.2, width: 3.2, depth: 4.0 },
  { id: 'slab-ne-stem', centerX: 6.15, centerZ: -13.9, width: 7.7, depth: 3.4 },
  { id: 'slab-ne-turn', centerX: 8.4, centerZ: -10.3, width: 3.2, depth: 3.8 },
];

/**
 * Single source of truth for exterior & interior partition wall segments.
 * Both Three.js wall meshes, 2D AABB colliders, and ghost line-of-sight occlusion derive from this list.
 */
export const FLOOR_WALLS: readonly WallSegmentSpec[] = [
  // South Entry Foyer perimeter
  { id: 'wall-foyer-south', x1: -2.7, z1: 6.6, x2: 2.7, z2: 6.6 },
  { id: 'wall-foyer-west', x1: -2.7, z1: 2.2, x2: -2.7, z2: 6.6 },
  { id: 'wall-foyer-east', x1: 2.7, z1: 2.2, x2: 2.7, z2: 6.6 },
  { id: 'wall-foyer-shoulder-w', x1: -2.7, z1: 2.2, x2: -2.3, z2: 2.2 },
  { id: 'wall-foyer-shoulder-e', x1: 2.3, z1: 2.2, x2: 2.7, z2: 2.2 },

  // Elongated Main Spine West Walls (split around SW & NW staggered branch openings)
  { id: 'wall-main-west-s', x1: -2.3, z1: 0.8, x2: -2.3, z2: 2.2 },
  { id: 'wall-main-west-mid', x1: -2.3, z1: -8.8, x2: -2.3, z2: -2.8 },
  { id: 'wall-main-west-n', x1: -2.3, z1: -19.4, x2: -2.3, z2: -12.2 },

  // Elongated Main Spine East Walls (split around East Stairwell & NE staggered branch openings)
  { id: 'wall-main-east-s', x1: 2.3, z1: 0.9, x2: 2.3, z2: 2.2 },
  { id: 'wall-main-east-mid', x1: 2.3, z1: -12.2, x2: 2.3, z2: -2.9 },
  { id: 'wall-main-east-n', x1: 2.3, z1: -19.4, x2: 2.3, z2: -15.6 },

  // Far North Door 404 end wall
  { id: 'wall-main-north-404', x1: -2.3, z1: -19.4, x2: 2.3, z2: -19.4 },

  // South-West Wing (Units 101 & 102 + North L-Turn — far west end x=-9.5 opens into void fog)
  { id: 'wall-sw-south', x1: -9.5, z1: 0.8, x2: -2.3, z2: 0.8 },
  { id: 'wall-sw-north-e', x1: -6.5, z1: -2.8, x2: -2.3, z2: -2.8 },
  { id: 'wall-sw-turn-east', x1: -6.5, z1: -6.0, x2: -6.5, z2: -2.8 },
  { id: 'wall-sw-turn-north', x1: -9.5, z1: -6.0, x2: -6.5, z2: -6.0 },
  { id: 'wall-sw-turn-west', x1: -9.5, z1: -6.0, x2: -9.5, z2: -2.8 },

  // Mid-East Stairwell Wing (Unit 103 & Stairwell Bay — north stair bay opens into endless darkness)
  { id: 'wall-east-north', x1: 2.3, z1: -2.9, x2: 6.1, z2: -2.9 },
  { id: 'wall-east-south', x1: 2.3, z1: 0.9, x2: 9.3, z2: 0.9 },
  { id: 'wall-east-outer', x1: 9.3, z1: -5.6, x2: 9.3, z2: 0.9 },
  { id: 'wall-stair-west', x1: 6.1, z1: -5.6, x2: 6.1, z2: -2.9 },

  // North-West Laundry/Clutter Wing (Units 104 & 105 + North L-Turn — far west x=-10.0 opens into void fog)
  { id: 'wall-nw-south', x1: -10.0, z1: -8.8, x2: -2.3, z2: -8.8 },
  { id: 'wall-nw-north-e', x1: -6.8, z1: -12.2, x2: -2.3, z2: -12.2 },
  { id: 'wall-nw-turn-east', x1: -6.8, z1: -16.2, x2: -6.8, z2: -12.2 },
  { id: 'wall-nw-turn-north', x1: -10.0, z1: -16.2, x2: -6.8, z2: -16.2 },
  { id: 'wall-nw-turn-west', x1: -10.0, z1: -16.2, x2: -10.0, z2: -12.2 },

  // North-East Water-Meter Wing (Units 106 & 107 + South L-Turn — far east x=10.0 opens into void fog)
  { id: 'wall-ne-north', x1: 2.3, z1: -15.6, x2: 10.0, z2: -15.6 },
  { id: 'wall-ne-south-w', x1: 2.3, z1: -12.2, x2: 6.8, z2: -12.2 },
  { id: 'wall-ne-turn-west', x1: 6.8, z1: -12.2, x2: 6.8, z2: -8.4 },
  { id: 'wall-ne-turn-south', x1: 6.8, z1: -8.4, x2: 10.0, z2: -8.4 },
  { id: 'wall-ne-turn-east', x1: 10.0, z1: -12.2, x2: 10.0, z2: -8.4 },
];

/**
 * Grounded 3D prop & open-void boundary physical colliders.
 * Keeps player safely inside walkable corridors while visually extending into infinite darkness fog.
 */
export const OBSTACLE_COLLIDERS: readonly Aabb2D[] = [
  // Foyer west wall mailbox bench footprint
  { id: 'obs-foyer-mailbox', minX: -2.7, maxX: -2.25, minZ: 2.55, maxZ: 4.35 },
  // SW Wing clutter stack #1 (wooden crates & washbasin near south wall)
  { id: 'obs-sw-crates', minX: -6.15, maxX: -4.85, minZ: -0.1, maxZ: 0.8 },
  // SW Wing leaning vintage bicycle near south wall
  { id: 'obs-sw-bike', minX: -8.75, maxX: -7.25, minZ: 0.0, maxZ: 0.8 },
  // SW Wing invisible void boundary stop (inside thickening fog at far west end)
  { id: 'obs-sw-void-edge', minX: -9.65, maxX: -9.25, minZ: -2.8, maxZ: 0.8 },
  // East Wing stacked boxes near south-east corner
  { id: 'obs-east-boxes', minX: 7.05, maxX: 8.15, minZ: 0.15, maxZ: 0.9 },
  // East Stairwell concrete steps + iron handrail barricade
  { id: 'obs-east-stairs', minX: 6.1, maxX: 9.3, minZ: -5.6, maxZ: -2.05 },
  // NW Wing cluttered crates & enamel basin along south wall
  { id: 'obs-nw-crates', minX: -6.35, maxX: -5.05, minZ: -9.65, maxZ: -8.8 },
  // NW Wing invisible void boundary stop (far west end of NW branch)
  { id: 'obs-nw-void-edge', minX: -10.15, maxX: -9.75, minZ: -12.2, maxZ: -8.8 },
  // NE Wing leaning bicycle & boxes near north wall
  { id: 'obs-ne-bike', minX: 3.45, maxX: 4.95, minZ: -15.6, maxZ: -14.85 },
  // NE Wing compact crates in south L-turn corner
  { id: 'obs-ne-crates', minX: 8.85, maxX: 9.85, minZ: -9.6, maxZ: -8.5 },
  // NE Wing invisible void boundary stop (far east end of NE branch)
  { id: 'obs-ne-void-edge', minX: 9.75, maxX: 10.15, minZ: -15.6, maxZ: -12.2 },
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

export const WALL_COLLIDERS: readonly Aabb2D[] = FLOOR_WALLS.map(wallToAabb);

export const ALL_COLLIDERS: readonly Aabb2D[] = [...WALL_COLLIDERS, ...OBSTACLE_COLLIDERS];

/**
 * Four distributed 1999 electric meter checkpoints across the expanded 1F floor:
 * Main Spine (404), SW 101-102 Turn, East Stairwell, and NE 106-107 Blind Corner.
 */
export const FLOOR_METER_BOXES: readonly MeterBoxSpec[] = [
  {
    id: 'meter-main',
    label: '主廊 404 总电表箱',
    zone: 'main_corridor',
    x: -2.16,
    y: 1.54,
    z: -16.8,
    rotY: Math.PI / 2,
    interactX: -1.55,
    interactZ: -16.8,
    readingText: '0404.0 kWh · 铝盘缓慢正转',
  },
  {
    id: 'meter-west',
    label: '西南 101-102 分电表箱',
    zone: 'west_wing',
    x: -6.64,
    y: 1.54,
    z: -4.4,
    rotY: -Math.PI / 2,
    interactX: -7.28,
    interactZ: -4.4,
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
  {
    id: 'meter-ne',
    label: '东北 106-107 暗角分表箱',
    zone: 'ne_meter_wing',
    x: 6.94,
    y: 1.54,
    z: -10.4,
    rotY: Math.PI / 2,
    interactX: 7.58,
    interactZ: -10.4,
    readingText: '0107.2 kWh · 潮湿表壳渗出暗红锈水',
  },
];

/**
 * Clamps an arbitrary world position into the nearest walkable floor slab.
 * Used as a safety net for debug spawn params (`?pos=`) so an out-of-bounds or
 * in-wall coordinate can never leave the player stranded outside the map.
 */
export function clampToWalkableFloor(x: number, z: number): { x: number; z: number } {
  if (!Number.isFinite(x) || !Number.isFinite(z)) {
    return { x: PLAYER_SPAWN.x, z: PLAYER_SPAWN.z };
  }
  let bestDist = Infinity;
  let bestX: number = PLAYER_SPAWN.x;
  let bestZ: number = PLAYER_SPAWN.z;
  for (const slab of FLOOR_SLABS) {
    const halfW = slab.width / 2;
    const halfD = slab.depth / 2;
    const cx = Math.max(slab.centerX - halfW, Math.min(slab.centerX + halfW, x));
    const cz = Math.max(slab.centerZ - halfD, Math.min(slab.centerZ + halfD, z));
    const d = (cx - x) * (cx - x) + (cz - z) * (cz - z);
    if (d < bestDist) {
      bestDist = d;
      bestX = cx;
      bestZ = cz;
    }
  }
  return { x: bestX, z: bestZ };
}

/**
 * Computes world-space horizontal displacement (dx, dz) from forward/strafe inputs and current yaw.
 * At yaw = 0, forward faces -Z (North) and right faces +X (East).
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
    x += stepDx;
    for (let i = 0; i < colliders.length; i++) {
      const res = pushCircleOutOfAabb(x, z, radius, colliders[i]);
      if (res.collided) {
        x = res.x;
        z = res.z;
        collided = true;
      }
    }

    z += stepDz;
    for (let i = 0; i < colliders.length; i++) {
      const res = pushCircleOutOfAabb(x, z, radius, colliders[i]);
      if (res.collided) {
        x = res.x;
        z = res.z;
        collided = true;
      }
    }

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
 * Classifies player world coordinates (x, z) into one of the six expanded 1F zones.
 */
export function detectFloorZone(x: number, z: number): FloorZoneId {
  if (x < -2.3) {
    return z < -7.2 ? 'nw_laundry_wing' : 'west_wing';
  }
  if (x > 2.3) {
    return z < -7.0 ? 'ne_meter_wing' : 'east_stairwell';
  }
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

export interface VoidFogConfig {
  /** Pitch-black void color shared between Three.js scene.background and FogExp2 */
  colorHex: number;
  /** Baseline exponential fog density in the interior corridor (darker, heavier gloom) */
  baseDensity: number;
  /** Additional exponential fog density smoothly added as player approaches open void edges */
  edgeBoostDensity: number;
  /** Distance (meters) from an open void edge where darkness fog begins thickening */
  fadeRangeMeters: number;
}

export const VOID_FOG_CONFIG: VoidFogConfig = {
  colorHex: 0x010201,
  baseDensity: 0.118,
  edgeBoostDensity: 0.27,
  fadeRangeMeters: 3.2,
};

function smoothstep01(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

/**
 * Computes normalized [0..1] proximity to all four open endless-void boundaries
 * (SW west void, East Stairwell north abyss, NW west void, NE east void).
 */
export function computeVoidProximity(
  playerX: number,
  playerZ: number,
  fadeRangeMeters: number = VOID_FOG_CONFIG.fadeRangeMeters
): number {
  if (fadeRangeMeters <= 0) return 0;

  let maxProx = 0;

  // 1. SW Wing open west void (player stops around x = -8.91)
  if (playerX < -5.2 && playerZ >= -3.0 && playerZ <= 1.0) {
    const dist = Math.max(0, playerX - -8.91);
    maxProx = Math.max(maxProx, smoothstep01(1 - dist / fadeRangeMeters));
  }

  // 2. East Stairwell north abyss (stair barricade at z = -2.05)
  if (playerX > 5.4 && playerZ <= 0.8 && playerZ >= -5.6) {
    const dist = Math.max(0, playerZ - -1.71);
    const lateral = smoothstep01((playerX - 5.4) / 1.4);
    maxProx = Math.max(maxProx, smoothstep01(1 - dist / fadeRangeMeters) * lateral);
  }

  // 3. NW Wing open west void (player stops around x = -9.41, z in [-12.2, -8.8])
  if (playerX < -5.8 && playerZ >= -12.4 && playerZ <= -8.6) {
    const dist = Math.max(0, playerX - -9.41);
    maxProx = Math.max(maxProx, smoothstep01(1 - dist / fadeRangeMeters));
  }

  // 4. NE Wing open east void (player stops around x = 9.41, z in [-15.6, -12.2])
  if (playerX > 5.8 && playerZ >= -15.8 && playerZ <= -12.0) {
    const dist = Math.max(0, 9.41 - playerX);
    maxProx = Math.max(maxProx, smoothstep01(1 - dist / fadeRangeMeters));
  }

  return Number(Math.max(0, Math.min(1, maxProx)).toFixed(4));
}

/**
 * Computes live Three.js FogExp2 density combining oppressive darkness gloom, open-edge void
 * proximity fade, and heartbeat dread compression.
 */
export function computeDynamicVoidFogDensity(
  config: VoidFogConfig,
  voidProximity: number,
  heartbeatTension: number,
  beatPulse: number
): number {
  const prox = Math.max(0, Math.min(1, voidProximity));
  const tension = Math.max(0, Math.min(1, heartbeatTension));
  const pulse = Math.max(0, Math.min(1, beatPulse));
  const density =
    config.baseDensity +
    prox * config.edgeBoostDensity +
    tension * 0.048 +
    pulse * tension * 0.012;
  return Number(density.toFixed(4));
}
