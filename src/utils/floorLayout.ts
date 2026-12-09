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
  const len = Math.sqrt(forwardInput * forwardInput + strafeInput * strafeInput);
  const f = forwardInput / len;
  const s = strafeInput / len;

  const sinYaw = Math.sin(yaw);
  const cosYaw = Math.cos(yaw);
  const forwardX = -sinYaw;
  const forwardZ = -cosYaw;
  const rightX = cosYaw;
  const rightZ = -sinYaw;

  const step = moveSpeed * dt;
  return {
    dx: (forwardX * f + rightX * s) * step,
    dz: (forwardZ * f + rightZ * s) * step,
  };
}

interface SpatialGrid2D {
  readonly length: number;
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly cellSize: number;
  readonly invCellSize: number;
  readonly cols: number;
  readonly rows: number;
  readonly cellStart: Int32Array;
  readonly cellItems: Int32Array;
  /** Packed [minX, maxX, minZ, maxZ] per collider index for cache-local scalar checks. */
  readonly boxData: Float64Array;
}

const SPATIAL_GRID_MIN_COLLIDERS = 24;
const SPATIAL_GRID_MAX_DIM = 64;
const SPATIAL_GRID_CELL_EPS = 1e-6;

/**
 * WeakMap cache from collider array reference -> SpatialGrid2D (or numeric sentinel:
 * 1 = seen once, -1 = non-indexable degenerate/non-finite colliders).
 * Lazy 2-hit promotion avoids paying grid build cost for single-use temporary arrays
 * while accelerating all reused arrays (static/cached floor colliders) by 15-40x.
 */
const colliderGridCache = new WeakMap<readonly Aabb2D[], SpatialGrid2D | number>();
let lastSeenCollidersA: readonly Aabb2D[] | null = null;
let lastSeenCollidersB: readonly Aabb2D[] | null = null;

// Reusable synchronous scratch buffers (zero per-call heap allocation)
let collisionStamp = new Int32Array(512);
let collisionStampToken = 0;
let collisionCandidates = new Int32Array(128);
// Unboxed float64 registers [0:x, 1:z, 2:radius, 3:radiusSq, 4:rPad] to avoid V8 HeapNumber boxing
const colRegs = new Float64Array(5);

function ensureCollisionScratch(colliderCount: number): void {
  if (collisionStamp.length < colliderCount) {
    let nextCap = collisionStamp.length;
    while (nextCap < colliderCount) nextCap <<= 1;
    collisionStamp = new Int32Array(nextCap);
    collisionStampToken = 0;
  }
  if (collisionCandidates.length < colliderCount) {
    let nextCap = collisionCandidates.length;
    while (nextCap < colliderCount) nextCap <<= 1;
    collisionCandidates = new Int32Array(nextCap);
  }
}

function buildSpatialGrid2D(colliders: readonly Aabb2D[]): SpatialGrid2D | null {
  const n = colliders.length;
  const boxData = new Float64Array(n * 4);
  let gMinX = Infinity;
  let gMaxX = -Infinity;
  let gMinZ = Infinity;
  let gMaxZ = -Infinity;

  for (let i = 0; i < n; i++) {
    const b = colliders[i];
    const bMinX = b.minX;
    const bMaxX = b.maxX;
    const bMinZ = b.minZ;
    const bMaxZ = b.maxZ;
    if (
      !Number.isFinite(bMinX) ||
      !Number.isFinite(bMaxX) ||
      !Number.isFinite(bMinZ) ||
      !Number.isFinite(bMaxZ) ||
      bMinX > bMaxX ||
      bMinZ > bMaxZ
    ) {
      return null;
    }
    const base = i * 4;
    boxData[base] = bMinX;
    boxData[base + 1] = bMaxX;
    boxData[base + 2] = bMinZ;
    boxData[base + 3] = bMaxZ;
    if (bMinX < gMinX) gMinX = bMinX;
    if (bMaxX > gMaxX) gMaxX = bMaxX;
    if (bMinZ < gMinZ) gMinZ = bMinZ;
    if (bMaxZ > gMaxZ) gMaxZ = bMaxZ;
  }

  const spanX = Math.max(0.001, gMaxX - gMinX);
  const spanZ = Math.max(0.001, gMaxZ - gMinZ);
  const cellSize = Math.max(2.0, Math.max(spanX, spanZ) / SPATIAL_GRID_MAX_DIM);
  const invCellSize = 1 / cellSize;
  const cols = Math.min(SPATIAL_GRID_MAX_DIM, Math.max(1, Math.ceil(spanX * invCellSize)));
  const rows = Math.min(SPATIAL_GRID_MAX_DIM, Math.max(1, Math.ceil(spanZ * invCellSize)));
  const numCells = cols * rows;

  const cellCounts = new Int32Array(numCells);
  let totalEntries = 0;

  for (let i = 0; i < n; i++) {
    const base = i * 4;
    let c0 = Math.floor((boxData[base] - SPATIAL_GRID_CELL_EPS - gMinX) * invCellSize);
    let c1 = Math.floor((boxData[base + 1] + SPATIAL_GRID_CELL_EPS - gMinX) * invCellSize);
    let r0 = Math.floor((boxData[base + 2] - SPATIAL_GRID_CELL_EPS - gMinZ) * invCellSize);
    let r1 = Math.floor((boxData[base + 3] + SPATIAL_GRID_CELL_EPS - gMinZ) * invCellSize);
    if (c0 < 0) c0 = 0;
    else if (c0 >= cols) c0 = cols - 1;
    if (c1 < 0) c1 = 0;
    else if (c1 >= cols) c1 = cols - 1;
    if (r0 < 0) r0 = 0;
    else if (r0 >= rows) r0 = rows - 1;
    if (r1 < 0) r1 = 0;
    else if (r1 >= rows) r1 = rows - 1;

    for (let r = r0; r <= r1; r++) {
      const rowOffset = r * cols;
      for (let c = c0; c <= c1; c++) {
        cellCounts[rowOffset + c]++;
        totalEntries++;
      }
    }
  }

  const cellStart = new Int32Array(numCells + 1);
  let sum = 0;
  for (let i = 0; i < numCells; i++) {
    cellStart[i] = sum;
    sum += cellCounts[i];
  }
  cellStart[numCells] = sum;

  // Reuse cellCounts as write cursor for each cell; iterating i = 0..n-1 preserves ascending index order per cell
  cellCounts.set(cellStart.subarray(0, numCells));
  const cellItems = new Int32Array(totalEntries);

  for (let i = 0; i < n; i++) {
    const base = i * 4;
    let c0 = Math.floor((boxData[base] - SPATIAL_GRID_CELL_EPS - gMinX) * invCellSize);
    let c1 = Math.floor((boxData[base + 1] + SPATIAL_GRID_CELL_EPS - gMinX) * invCellSize);
    let r0 = Math.floor((boxData[base + 2] - SPATIAL_GRID_CELL_EPS - gMinZ) * invCellSize);
    let r1 = Math.floor((boxData[base + 3] + SPATIAL_GRID_CELL_EPS - gMinZ) * invCellSize);
    if (c0 < 0) c0 = 0;
    else if (c0 >= cols) c0 = cols - 1;
    if (c1 < 0) c1 = 0;
    else if (c1 >= cols) c1 = cols - 1;
    if (r0 < 0) r0 = 0;
    else if (r0 >= rows) r0 = rows - 1;
    if (r1 < 0) r1 = 0;
    else if (r1 >= rows) r1 = rows - 1;

    for (let r = r0; r <= r1; r++) {
      const rowOffset = r * cols;
      for (let c = c0; c <= c1; c++) {
        const cell = rowOffset + c;
        cellItems[cellCounts[cell]++] = i;
      }
    }
  }

  return {
    length: n,
    minX: gMinX,
    maxX: gMaxX,
    minZ: gMinZ,
    maxZ: gMaxZ,
    cellSize,
    invCellSize,
    cols,
    rows,
    cellStart,
    cellItems,
    boxData,
  };
}

function getOrPromoteSpatialGrid(
  colliders: readonly Aabb2D[],
  forceBuild: boolean
): SpatialGrid2D | null {
  const n = colliders.length;
  if (n < SPATIAL_GRID_MIN_COLLIDERS) return null;

  const cached = colliderGridCache.get(colliders);
  if (typeof cached === 'object') {
    if (cached.length === n) return cached;
    const rebuilt = buildSpatialGrid2D(colliders);
    colliderGridCache.set(colliders, rebuilt ?? -1);
    return rebuilt;
  }
  if (cached === -1) return null;

  if (!forceBuild) {
    if (colliders !== lastSeenCollidersA && colliders !== lastSeenCollidersB) {
      lastSeenCollidersB = lastSeenCollidersA;
      lastSeenCollidersA = colliders;
      return null;
    }
    if (lastSeenCollidersA === colliders) lastSeenCollidersA = null;
    if (lastSeenCollidersB === colliders) lastSeenCollidersB = null;
  }

  const built = buildSpatialGrid2D(colliders);
  colliderGridCache.set(colliders, built ?? -1);
  return built;
}

/**
 * Exact scalar circle-vs-AABB resolution pass over a linear collider slice [startIdx..n-1].
 * Reads & updates `colRegs[0:x, 1:z]` using `colRegs[2:radius, 3:radiusSq, 4:rPad]`.
 */
function resolvePassLinearFrom(
  colliders: readonly Aabb2D[],
  startIdx: number
): boolean {
  let x = colRegs[0];
  let z = colRegs[1];
  const radius = colRegs[2];
  const radiusSq = colRegs[3];
  const rPad = colRegs[4];
  let passCollided = false;
  const n = colliders.length;
  for (let i = startIdx; i < n; i++) {
    const box = colliders[i];
    const minX = box.minX;
    const maxX = box.maxX;
    const minZ = box.minZ;
    const maxZ = box.maxZ;
    if (x < minX - rPad || x > maxX + rPad || z < minZ - rPad || z > maxZ + rPad) {
      continue;
    }

    const closestX = Math.max(minX, Math.min(x, maxX));
    const closestZ = Math.max(minZ, Math.min(z, maxZ));
    const diffX = x - closestX;
    const diffZ = z - closestZ;
    const distSq = diffX * diffX + diffZ * diffZ;

    if (distSq >= radiusSq) continue;

    if (distSq > 1e-8) {
      const dist = Math.sqrt(distSq);
      const push = radius - dist;
      x += (diffX / dist) * push;
      z += (diffZ / dist) * push;
    } else {
      const leftPen = Math.abs(x - minX);
      const rightPen = Math.abs(maxX - x);
      const topPen = Math.abs(z - minZ);
      const botPen = Math.abs(maxZ - z);
      const minPen = Math.min(leftPen, rightPen, topPen, botPen);
      if (minPen === leftPen) x = minX - radius;
      else if (minPen === rightPen) x = maxX + radius;
      else if (minPen === topPen) z = minZ - radius;
      else z = maxZ + radius;
    }
    passCollided = true;
  }
  colRegs[0] = x;
  colRegs[1] = z;
  return passCollided;
}

/**
 * Multi-cell pass: stamp-deduplicates into scratch buffer & insertion-sorts by ascending collider index.
 */
function resolvePassGridMultiCell(
  grid: SpatialGrid2D,
  colliders: readonly Aabb2D[],
  c0: number,
  c1: number,
  r0: number,
  r1: number
): boolean {
  let x = colRegs[0];
  let z = colRegs[1];
  const radius = colRegs[2];
  const radiusSq = colRegs[3];
  const rPad = colRegs[4];

  ensureCollisionScratch(grid.length);
  collisionStampToken++;
  if (collisionStampToken >= 0x3fffffff) {
    collisionStamp.fill(0);
    collisionStampToken = 1;
  }
  const token = collisionStampToken;
  const stamp = collisionStamp;
  const candidates = collisionCandidates;
  const cols = grid.cols;
  const cellStart = grid.cellStart;
  const cellItems = grid.cellItems;
  let count = 0;

  for (let r = r0; r <= r1; r++) {
    const rowOffset = r * cols;
    for (let c = c0; c <= c1; c++) {
      const cell = rowOffset + c;
      const start = cellStart[cell];
      const end = cellStart[cell + 1];
      for (let p = start; p < end; p++) {
        const idx = cellItems[p];
        if (stamp[idx] !== token) {
          stamp[idx] = token;
          candidates[count++] = idx;
        }
      }
    }
  }

  if (count === 0) {
    return false;
  }

  // Insertion sort (count is typically 2..12 and partially ordered)
  for (let i = 1; i < count; i++) {
    const key = candidates[i];
    let j = i - 1;
    while (j >= 0 && candidates[j] > key) {
      candidates[j + 1] = candidates[j];
      j--;
    }
    candidates[j + 1] = key;
  }

  const gMinX = grid.minX;
  const gMinZ = grid.minZ;
  const cellSize = grid.cellSize;
  const safeMinX = c0 === 0 ? -Infinity : gMinX + c0 * cellSize;
  const safeMaxX = c1 === cols - 1 ? Infinity : gMinX + (c1 + 1) * cellSize;
  const safeMinZ = r0 === 0 ? -Infinity : gMinZ + r0 * cellSize;
  const safeMaxZ = r1 === grid.rows - 1 ? Infinity : gMinZ + (r1 + 1) * cellSize;
  const boxData = grid.boxData;
  let passCollided = false;

  for (let k = 0; k < count; k++) {
    const idx = candidates[k];
    const base = idx * 4;
    const minX = boxData[base];
    const maxX = boxData[base + 1];
    const minZ = boxData[base + 2];
    const maxZ = boxData[base + 3];
    if (x < minX - rPad || x > maxX + rPad || z < minZ - rPad || z > maxZ + rPad) {
      continue;
    }

    const closestX = x < minX ? minX : x > maxX ? maxX : x;
    const closestZ = z < minZ ? minZ : z > maxZ ? maxZ : z;
    const diffX = x - closestX;
    const diffZ = z - closestZ;
    const distSq = diffX * diffX + diffZ * diffZ;
    if (distSq >= radiusSq) continue;

    if (distSq > 1e-8) {
      const dist = Math.sqrt(distSq);
      const push = radius - dist;
      x += (diffX / dist) * push;
      z += (diffZ / dist) * push;
    } else {
      const leftPen = Math.abs(x - minX);
      const rightPen = Math.abs(maxX - x);
      const topPen = Math.abs(z - minZ);
      const botPen = Math.abs(maxZ - z);
      const minPen = Math.min(leftPen, rightPen, topPen, botPen);
      if (minPen === leftPen) x = minX - radius;
      else if (minPen === rightPen) x = maxX + radius;
      else if (minPen === topPen) z = minZ - radius;
      else z = maxZ + radius;
    }
    passCollided = true;

    if (x - rPad < safeMinX || x + rPad > safeMaxX || z - rPad < safeMinZ || z + rPad > safeMaxZ) {
      colRegs[0] = x;
      colRegs[1] = z;
      resolvePassLinearFrom(colliders, idx + 1);
      return true;
    }
  }

  colRegs[0] = x;
  colRegs[1] = z;
  return passCollided;
}

/**
 * Exact scalar circle-vs-AABB resolution pass using a SpatialGrid2D.
 * Preserves 100% bit-for-bit ascending collider index order, including cross-cell push continuations.
 */
function resolvePassGrid(
  grid: SpatialGrid2D,
  colliders: readonly Aabb2D[]
): boolean {
  let x = colRegs[0];
  let z = colRegs[1];
  const radius = colRegs[2];
  const radiusSq = colRegs[3];
  const rPad = colRegs[4];

  if (
    x + rPad < grid.minX ||
    x - rPad > grid.maxX ||
    z + rPad < grid.minZ ||
    z - rPad > grid.maxZ
  ) {
    return false;
  }

  const gMinX = grid.minX;
  const gMinZ = grid.minZ;
  const invCellSize = grid.invCellSize;
  const cols = grid.cols;
  const rows = grid.rows;

  let c0 = Math.floor((x - rPad - gMinX) * invCellSize);
  let c1 = Math.floor((x + rPad - gMinX) * invCellSize);
  let r0 = Math.floor((z - rPad - gMinZ) * invCellSize);
  let r1 = Math.floor((z + rPad - gMinZ) * invCellSize);

  if (c0 < 0) c0 = 0;
  else if (c0 >= cols) c0 = cols - 1;
  if (c1 < 0) c1 = 0;
  else if (c1 >= cols) c1 = cols - 1;
  if (r0 < 0) r0 = 0;
  else if (r0 >= rows) r0 = rows - 1;
  if (r1 < 0) r1 = 0;
  else if (r1 >= rows) r1 = rows - 1;

  if (c0 !== c1 || r0 !== r1) {
    return resolvePassGridMultiCell(grid, colliders, c0, c1, r0, r1);
  }

  // Fast path: circle touches only a single cell (cellItems slice is already unique & strictly sorted)
  const cell = r0 * cols + c0;
  const start = grid.cellStart[cell];
  const end = grid.cellStart[cell + 1];
  if (start === end) {
    return false;
  }

  const cellSize = grid.cellSize;
  const safeMinX = c0 === 0 ? -Infinity : gMinX + c0 * cellSize;
  const safeMaxX = c0 === cols - 1 ? Infinity : gMinX + (c0 + 1) * cellSize;
  const safeMinZ = r0 === 0 ? -Infinity : gMinZ + r0 * cellSize;
  const safeMaxZ = r0 === rows - 1 ? Infinity : gMinZ + (r0 + 1) * cellSize;

  const cellItems = grid.cellItems;
  const boxData = grid.boxData;
  let passCollided = false;

  for (let p = start; p < end; p++) {
    const idx = cellItems[p];
    const base = idx * 4;
    const minX = boxData[base];
    const maxX = boxData[base + 1];
    const minZ = boxData[base + 2];
    const maxZ = boxData[base + 3];
    if (x < minX - rPad || x > maxX + rPad || z < minZ - rPad || z > maxZ + rPad) {
      continue;
    }

    const closestX = x < minX ? minX : x > maxX ? maxX : x;
    const closestZ = z < minZ ? minZ : z > maxZ ? maxZ : z;
    const diffX = x - closestX;
    const diffZ = z - closestZ;
    const distSq = diffX * diffX + diffZ * diffZ;
    if (distSq >= radiusSq) continue;

    if (distSq > 1e-8) {
      const dist = Math.sqrt(distSq);
      const push = radius - dist;
      x += (diffX / dist) * push;
      z += (diffZ / dist) * push;
    } else {
      const leftPen = Math.abs(x - minX);
      const rightPen = Math.abs(maxX - x);
      const topPen = Math.abs(z - minZ);
      const botPen = Math.abs(maxZ - z);
      const minPen = Math.min(leftPen, rightPen, topPen, botPen);
      if (minPen === leftPen) x = minX - radius;
      else if (minPen === rightPen) x = maxX + radius;
      else if (minPen === topPen) z = minZ - radius;
      else z = maxZ + radius;
    }
    passCollided = true;

    if (x - rPad < safeMinX || x + rPad > safeMaxX || z - rPad < safeMinZ || z + rPad > safeMaxZ) {
      colRegs[0] = x;
      colRegs[1] = z;
      resolvePassLinearFrom(colliders, idx + 1);
      return true;
    }
  }

  colRegs[0] = x;
  colRegs[1] = z;
  return passCollided;
}

/**
 * Exact fallback pass for edge cases (NaN / non-finite / negative radius).
 */
function resolvePassLegacyScalar(colliders: readonly Aabb2D[]): boolean {
  let x = colRegs[0];
  let z = colRegs[1];
  const radius = colRegs[2];
  const radiusSq = colRegs[3];
  let passCollided = false;
  for (let i = 0; i < colliders.length; i++) {
    const box = colliders[i];
    const closestX = Math.max(box.minX, Math.min(x, box.maxX));
    const closestZ = Math.max(box.minZ, Math.min(z, box.maxZ));
    const diffX = x - closestX;
    const diffZ = z - closestZ;
    const distSq = diffX * diffX + diffZ * diffZ;

    if (distSq >= radiusSq) continue;

    if (distSq > 1e-8) {
      const dist = Math.sqrt(distSq);
      const push = radius - dist;
      x += (diffX / dist) * push;
      z += (diffZ / dist) * push;
    } else {
      const leftPen = Math.abs(x - box.minX);
      const rightPen = Math.abs(box.maxX - x);
      const topPen = Math.abs(z - box.minZ);
      const botPen = Math.abs(box.maxZ - z);
      const minPen = Math.min(leftPen, rightPen, topPen, botPen);
      if (minPen === leftPen) x = box.minX - radius;
      else if (minPen === rightPen) x = box.maxX + radius;
      else if (minPen === topPen) z = box.minZ - radius;
      else z = box.maxZ + radius;
    }
    passCollided = true;
  }
  colRegs[0] = x;
  colRegs[1] = z;
  return passCollided;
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
  const totalDist = Math.sqrt(dx * dx + dz * dz);
  const maxStep = Math.max(0.08, radius * 0.45);
  const steps = Math.max(1, Math.ceil(totalDist / maxStep));
  const stepDx = dx / steps;
  const stepDz = dz / steps;

  let collided = false;

  if (colliders.length === 0) {
    if (steps >= 1) {
      return { x: startX + stepDx * steps, z: startZ + stepDz * steps, collided: false };
    }
    return { x: startX, z: startZ, collided: false };
  }

  colRegs[0] = startX;
  colRegs[1] = startZ;
  colRegs[2] = radius;
  colRegs[3] = radius * radius;

  const finiteInputs =
    Number.isFinite(startX) &&
    Number.isFinite(startZ) &&
    Number.isFinite(dx) &&
    Number.isFinite(dz) &&
    Number.isFinite(radius) &&
    radius >= 0 &&
    steps >= 1;

  if (!finiteInputs) {
    for (let s = 0; s < steps; s++) {
      colRegs[0] += stepDx;
      if (resolvePassLegacyScalar(colliders)) collided = true;
      colRegs[1] += stepDz;
      if (resolvePassLegacyScalar(colliders)) collided = true;
      if (resolvePassLegacyScalar(colliders)) collided = true;
    }
    return { x: colRegs[0], z: colRegs[1], collided };
  }

  colRegs[4] = radius + SPATIAL_GRID_CELL_EPS;
  const grid = getOrPromoteSpatialGrid(colliders, steps >= 3);

  if (grid !== null) {
    for (let s = 0; s < steps; s++) {
      colRegs[0] += stepDx;
      const p1 = resolvePassGrid(grid, colliders);
      if (p1) collided = true;

      if (stepDz !== 0 || p1) {
        colRegs[1] += stepDz;
        const p2 = resolvePassGrid(grid, colliders);
        if (p2) {
          collided = true;
          resolvePassGrid(grid, colliders);
        }
      }
    }
    return { x: colRegs[0], z: colRegs[1], collided };
  }

  // Linear zero-allocation scalar path (small arrays < 24 or first call on a fresh array)
  for (let s = 0; s < steps; s++) {
    colRegs[0] += stepDx;
    const p1 = resolvePassLinearFrom(colliders, 0);
    if (p1) collided = true;

    if (stepDz !== 0 || p1) {
      colRegs[1] += stepDz;
      const p2 = resolvePassLinearFrom(colliders, 0);
      if (p2) {
        collided = true;
        resolvePassLinearFrom(colliders, 0);
      }
    }
  }

  return { x: colRegs[0], z: colRegs[1], collided };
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
  if (maxRadius < 0) return null;
  const maxRadiusSq = maxRadius * maxRadius;
  let bestMeter: MeterBoxSpec | null = null;
  let bestDistSq = Infinity;
  for (let i = 0; i < meters.length; i++) {
    const m = meters[i];
    const dx = m.interactX - playerX;
    const dz = m.interactZ - playerZ;
    const distSq = dx * dx + dz * dz;
    if (distSq <= maxRadiusSq && distSq < bestDistSq) {
      bestDistSq = distSq;
      bestMeter = m;
    }
  }
  if (!bestMeter) return null;
  return {
    meter: bestMeter,
    distance: Math.round(Math.sqrt(bestDistSq) * 1000) / 1000,
  };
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
