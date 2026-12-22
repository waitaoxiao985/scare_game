/**
 * Shared crosshair-center 3D interaction focus (single source of truth).
 *
 * When a target provides physical 3D bounds (`bounds` or `orientedBounds`),
 * interaction requires the center-screen 3D camera ray to literally intersect
 * the physical object volume (plus a 4cm micro-tolerance only on tiny pickups
 * like keys, batteries and notes) and remain unoccluded in 3D by walls/doors.
 *
 * Pure TypeScript (zero React / Three.js dependencies) so unit tests run directly.
 */

export type InteractionFocusKind =
  | 'door'
  | 'meter'
  | 'key'
  | 'wardrobe'
  | 'breaker'
  | 'pickup'
  | 'note'
  | 'residentDoor'
  | 'stairDoor'
  | 'entranceDoor';

export interface InteractionBox3 {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

/**
 * Y-axis oriented 3D box for swinging door leaves (room doors, 404 door, stairwell fire door).
 * Local X runs along the leaf span (`[-halfWidth, +halfWidth]`), local Z along thickness
 * (`[-halfThickness, +halfThickness]`), rotated around Y by `yaw` (Three.js convention:
 * worldX = centerX + localX * cos(yaw) + localZ * sin(yaw),
 * worldZ = centerZ - localX * sin(yaw) + localZ * cos(yaw)).
 */
export interface InteractionOrientedBox3 {
  centerX: number;
  centerZ: number;
  minY: number;
  maxY: number;
  halfWidth: number;
  halfThickness: number;
  yaw: number;
}

/** 2D wall / door-leaf collider extended vertically for 3D ray occlusion. */
export interface InteractionSightBlocker {
  id?: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  minY?: number;
  maxY?: number;
}

export interface InteractionFocusTarget {
  id: string;
  kind: InteractionFocusKind;
  /** World-space aim point (used for fallback cone mode and tie-breaking). */
  x: number;
  y: number;
  z: number;
  /** Optional proximity point; defaults to the aim point. */
  distanceX?: number;
  distanceZ?: number;
  /** Maximum horizontal interaction distance in metres. */
  maxDistance: number;
  /** Legacy fallback angular tolerance in radians (only used when no 3D bounds are provided). */
  maxAimAngle?: number;
  /** Physical world-space axis-aligned 3D bounding box of the visible object. */
  bounds?: InteractionBox3;
  /** Physical Y-oriented 3D bounding box (used for swinging door leaves). */
  orientedBounds?: InteractionOrientedBox3;
  /** Optional explicit hitbox padding in metres; defaults by kind (4cm for small pickups, 0 for large props). */
  hitboxPadding?: number;
}

export interface InteractionFocusView {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
}

export interface FocusedInteraction<T extends InteractionFocusTarget> {
  target: T;
  distance: number;
  aimError: number;
  /** 3D ray intersection distance in metres when matched via physical 3D bounds. */
  rayDistance: number;
  /** Exact 3D world-space hit point on the object's bounding volume. */
  hitX: number;
  hitY: number;
  hitZ: number;
}

export interface RayBoxHit {
  hit: boolean;
  t: number;
  hitX: number;
  hitY: number;
  hitZ: number;
}

export const DEFAULT_INTERACTION_AIM_ANGLE = 0.34;
export const PLAYER_EYE_HEIGHT = 1.56;
/** Small-item micro-tolerance (4 cm) so tiny keys/batteries/notes stay fair without false triggers in empty air. */
export const SMALL_PICKUP_HITBOX_PADDING = 0.04;
const DEFAULT_BLOCKER_MIN_Y = 0;
const DEFAULT_BLOCKER_MAX_Y = 3.0;
const RAY_EPSILON = 1e-8;

export function isSmallPickupKind(kind: InteractionFocusKind): boolean {
  return kind === 'key' || kind === 'pickup' || kind === 'note';
}

export function getDefaultHitboxPadding(kind: InteractionFocusKind): number {
  return isSmallPickupKind(kind) ? SMALL_PICKUP_HITBOX_PADDING : 0;
}

/** Normalizes an angle into [-PI, PI]. */
export function normalizeInteractionAngle(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Unit 3D forward vector matching Corridor3DScene's camera convention:
 * yaw 0 looks toward -Z, positive yaw turns left (-X), positive pitch looks up (+Y).
 */
export function computeViewRayDirection(
  yaw: number,
  pitch: number
): { x: number; y: number; z: number } {
  const cosPitch = Math.cos(pitch);
  return {
    x: -Math.sin(yaw) * cosPitch,
    y: Math.sin(pitch),
    z: -Math.cos(yaw) * cosPitch,
  };
}

// Unboxed float64 registers [0:ox, 1:oy, 2:oz, 3:dx, 4:dy, 5:dz, 6:maxRayDist, 7:padding]
// Avoids V8 multi-float-argument HeapNumber boxing when testing multiple targets in rankFocusedInteractions.
const focusRayRegs = new Float64Array(8);

function rayIntersectRegsBox3(box: InteractionBox3): number {
  const ox = focusRayRegs[0];
  const oy = focusRayRegs[1];
  const oz = focusRayRegs[2];
  const dx = focusRayRegs[3];
  const dy = focusRayRegs[4];
  const dz = focusRayRegs[5];
  const maxRayDistance = focusRayRegs[6];
  const padding = focusRayRegs[7];

  const minX = box.minX - padding;
  const maxX = box.maxX + padding;
  const minY = box.minY - padding;
  const maxY = box.maxY + padding;
  const minZ = box.minZ - padding;
  const maxZ = box.maxZ + padding;

  let tMin = 0;
  let tMax = maxRayDistance;

  if (Math.abs(dx) < RAY_EPSILON) {
    if (ox < minX || ox > maxX) return -1;
  } else {
    const invD = 1 / dx;
    let t1 = (minX - ox) * invD;
    let t2 = (maxX - ox) * invD;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return -1;
  }

  if (Math.abs(dy) < RAY_EPSILON) {
    if (oy < minY || oy > maxY) return -1;
  } else {
    const invD = 1 / dy;
    let t1 = (minY - oy) * invD;
    let t2 = (maxY - oy) * invD;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return -1;
  }

  if (Math.abs(dz) < RAY_EPSILON) {
    if (oz < minZ || oz > maxZ) return -1;
  } else {
    const invD = 1 / dz;
    let t1 = (minZ - oz) * invD;
    let t2 = (maxZ - oz) * invD;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return -1;
  }

  if (tMax < 0 || tMin > maxRayDistance || !(tMin <= tMax)) {
    return -1;
  }
  return tMin > 0 ? tMin : 0;
}

function rayIntersectRegsOrientedBox3(obox: InteractionOrientedBox3): number {
  const ox = focusRayRegs[0];
  const oy = focusRayRegs[1];
  const oz = focusRayRegs[2];
  const dx = focusRayRegs[3];
  const dy = focusRayRegs[4];
  const dz = focusRayRegs[5];
  const maxRayDistance = focusRayRegs[6];
  const padding = focusRayRegs[7];

  const c = Math.cos(obox.yaw);
  const s = Math.sin(obox.yaw);
  const rx = ox - obox.centerX;
  const rz = oz - obox.centerZ;
  const localOx = rx * c - rz * s;
  const localOz = rx * s + rz * c;
  const localDx = dx * c - dz * s;
  const localDz = dx * s + dz * c;

  const minX = -obox.halfWidth - padding;
  const maxX = obox.halfWidth + padding;
  const minY = obox.minY - padding;
  const maxY = obox.maxY + padding;
  const minZ = -obox.halfThickness - padding;
  const maxZ = obox.halfThickness + padding;

  let tMin = 0;
  let tMax = maxRayDistance;

  if (Math.abs(localDx) < RAY_EPSILON) {
    if (localOx < minX || localOx > maxX) return -1;
  } else {
    const invD = 1 / localDx;
    let t1 = (minX - localOx) * invD;
    let t2 = (maxX - localOx) * invD;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return -1;
  }

  if (Math.abs(dy) < RAY_EPSILON) {
    if (oy < minY || oy > maxY) return -1;
  } else {
    const invD = 1 / dy;
    let t1 = (minY - oy) * invD;
    let t2 = (maxY - oy) * invD;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return -1;
  }

  if (Math.abs(localDz) < RAY_EPSILON) {
    if (localOz < minZ || localOz > maxZ) return -1;
  } else {
    const invD = 1 / localDz;
    let t1 = (minZ - localOz) * invD;
    let t2 = (maxZ - localOz) * invD;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return -1;
  }

  if (tMax < 0 || tMin > maxRayDistance || !(tMin <= tMax)) {
    return -1;
  }
  return tMin > 0 ? tMin : 0;
}

/**
 * Exact slab-method 3D ray-vs-AABB intersection.
 * Returns the nearest non-negative intersection distance `t <= maxRayDistance`.
 */
export function rayIntersectBox3(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  box: InteractionBox3,
  maxRayDistance: number,
  padding = 0
): RayBoxHit {
  focusRayRegs[0] = ox;
  focusRayRegs[1] = oy;
  focusRayRegs[2] = oz;
  focusRayRegs[3] = dx;
  focusRayRegs[4] = dy;
  focusRayRegs[5] = dz;
  focusRayRegs[6] = maxRayDistance;
  focusRayRegs[7] = padding;
  const t = rayIntersectRegsBox3(box);
  if (t < 0) {
    return { hit: false, t: Infinity, hitX: 0, hitY: 0, hitZ: 0 };
  }
  return {
    hit: true,
    t,
    hitX: ox + dx * t,
    hitY: oy + dy * t,
    hitZ: oz + dz * t,
  };
}

/**
 * Exact 3D ray intersection against a Y-oriented box (e.g. a door leaf swung to any angle).
 * Transforms the ray into the leaf's local frame so a 45°-opened door keeps a razor-tight slab hitbox.
 */
export function rayIntersectOrientedBox3(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  obox: InteractionOrientedBox3,
  maxRayDistance: number,
  padding = 0
): RayBoxHit {
  focusRayRegs[0] = ox;
  focusRayRegs[1] = oy;
  focusRayRegs[2] = oz;
  focusRayRegs[3] = dx;
  focusRayRegs[4] = dy;
  focusRayRegs[5] = dz;
  focusRayRegs[6] = maxRayDistance;
  focusRayRegs[7] = padding;
  const t = rayIntersectRegsOrientedBox3(obox);
  if (t < 0) {
    return { hit: false, t: Infinity, hitX: 0, hitY: 0, hitZ: 0 };
  }
  return {
    hit: true,
    t,
    hitX: ox + dx * t,
    hitY: oy + dy * t,
    hitZ: oz + dz * t,
  };
}

/**
 * Builds an exact Y-oriented 3D door-leaf box from a world-space hinge-to-tip segment.
 */
export function buildOrientedDoorBoxFromSegment(
  x1: number,
  z1: number,
  x2: number,
  z2: number,
  minY: number,
  maxY: number,
  thickness = 0.08
): InteractionOrientedBox3 {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const length = Math.max(0.05, Math.sqrt(dx * dx + dz * dz));
  // Matches worldX = centerX + localX * cos(yaw), worldZ = centerZ - localX * sin(yaw)
  const yaw = Math.atan2(-dz, dx);
  return {
    centerX: (x1 + x2) * 0.5,
    centerZ: (z1 + z2) * 0.5,
    minY,
    maxY,
    halfWidth: length * 0.5,
    halfThickness: Math.max(0.02, thickness * 0.5),
    yaw,
  };
}

interface BlockerSpatialGrid {
  readonly length: number;
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly cellSize: number;
  readonly invCellSize: number;
  readonly cols: number;
  readonly rows: number;
  readonly cellStart: Int32Array;
  readonly cellItems: Int32Array;
  /** Packed [minX, maxX, minY, maxY, minZ, maxZ] per blocker index. */
  readonly boxData: Float64Array;
}

const BLOCKER_GRID_MIN_COUNT = 24;
const BLOCKER_GRID_MAX_DIM = 64;
const BLOCKER_CELL_EPS = 1e-6;
const RAY_BROADPHASE_EPS = 1e-9;

/**
 * WeakMap cache from blocker array reference -> BlockerSpatialGrid (or sentinel:
 * 1 = seen once, -1 = non-indexable degenerate/non-finite blockers).
 * Lazy 2-hit promotion avoids building throwaway grids for per-call `.filter()` arrays
 * while giving O(1) DDA traversal for reused scene sight-blocker arrays.
 */
const blockerGridCache = new WeakMap<readonly InteractionSightBlocker[], BlockerSpatialGrid | number>();
let lastSeenBlockersA: readonly InteractionSightBlocker[] | null = null;
let lastSeenBlockersB: readonly InteractionSightBlocker[] | null = null;

let blockerStamp = new Int32Array(512);
let blockerStampToken = 0;

function ensureBlockerStamp(count: number): void {
  if (blockerStamp.length < count) {
    let nextCap = blockerStamp.length;
    while (nextCap < count) nextCap <<= 1;
    blockerStamp = new Int32Array(nextCap);
    blockerStampToken = 0;
  }
}

function nextBlockerStampToken(count: number): number {
  ensureBlockerStamp(count);
  blockerStampToken++;
  if (blockerStampToken >= 0x3fffffff) {
    blockerStamp.fill(0);
    blockerStampToken = 1;
  }
  return blockerStampToken;
}

function buildBlockerSpatialGrid(
  blockers: readonly InteractionSightBlocker[]
): BlockerSpatialGrid | null {
  const n = blockers.length;
  const boxData = new Float64Array(n * 6);
  let gMinX = Infinity;
  let gMaxX = -Infinity;
  let gMinY = Infinity;
  let gMaxY = -Infinity;
  let gMinZ = Infinity;
  let gMaxZ = -Infinity;

  for (let i = 0; i < n; i++) {
    const b = blockers[i];
    const bMinX = b.minX;
    const bMaxX = b.maxX;
    const bMinY = b.minY ?? DEFAULT_BLOCKER_MIN_Y;
    const bMaxY = b.maxY ?? DEFAULT_BLOCKER_MAX_Y;
    const bMinZ = b.minZ;
    const bMaxZ = b.maxZ;
    if (
      !Number.isFinite(bMinX) ||
      !Number.isFinite(bMaxX) ||
      !Number.isFinite(bMinY) ||
      !Number.isFinite(bMaxY) ||
      !Number.isFinite(bMinZ) ||
      !Number.isFinite(bMaxZ) ||
      bMinX > bMaxX ||
      bMinY > bMaxY ||
      bMinZ > bMaxZ
    ) {
      return null;
    }
    const base = i * 6;
    boxData[base] = bMinX;
    boxData[base + 1] = bMaxX;
    boxData[base + 2] = bMinY;
    boxData[base + 3] = bMaxY;
    boxData[base + 4] = bMinZ;
    boxData[base + 5] = bMaxZ;

    if (bMinX < gMinX) gMinX = bMinX;
    if (bMaxX > gMaxX) gMaxX = bMaxX;
    if (bMinY < gMinY) gMinY = bMinY;
    if (bMaxY > gMaxY) gMaxY = bMaxY;
    if (bMinZ < gMinZ) gMinZ = bMinZ;
    if (bMaxZ > gMaxZ) gMaxZ = bMaxZ;
  }

  const spanX = Math.max(0.001, gMaxX - gMinX);
  const spanZ = Math.max(0.001, gMaxZ - gMinZ);
  const cellSize = Math.max(2.0, Math.max(spanX, spanZ) / BLOCKER_GRID_MAX_DIM);
  const invCellSize = 1 / cellSize;
  const cols = Math.min(BLOCKER_GRID_MAX_DIM, Math.max(1, Math.ceil(spanX * invCellSize)));
  const rows = Math.min(BLOCKER_GRID_MAX_DIM, Math.max(1, Math.ceil(spanZ * invCellSize)));
  const numCells = cols * rows;

  const cellCounts = new Int32Array(numCells);
  let totalEntries = 0;

  for (let i = 0; i < n; i++) {
    const base = i * 6;
    let c0 = Math.floor((boxData[base] - BLOCKER_CELL_EPS - gMinX) * invCellSize);
    let c1 = Math.floor((boxData[base + 1] + BLOCKER_CELL_EPS - gMinX) * invCellSize);
    let r0 = Math.floor((boxData[base + 4] - BLOCKER_CELL_EPS - gMinZ) * invCellSize);
    let r1 = Math.floor((boxData[base + 5] + BLOCKER_CELL_EPS - gMinZ) * invCellSize);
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

  cellCounts.set(cellStart.subarray(0, numCells));
  const cellItems = new Int32Array(totalEntries);

  for (let i = 0; i < n; i++) {
    const base = i * 6;
    let c0 = Math.floor((boxData[base] - BLOCKER_CELL_EPS - gMinX) * invCellSize);
    let c1 = Math.floor((boxData[base + 1] + BLOCKER_CELL_EPS - gMinX) * invCellSize);
    let r0 = Math.floor((boxData[base + 4] - BLOCKER_CELL_EPS - gMinZ) * invCellSize);
    let r1 = Math.floor((boxData[base + 5] + BLOCKER_CELL_EPS - gMinZ) * invCellSize);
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
    minY: gMinY,
    maxY: gMaxY,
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

function getOrPromoteBlockerGrid(
  blockers: readonly InteractionSightBlocker[]
): BlockerSpatialGrid | null {
  const n = blockers.length;
  if (n < BLOCKER_GRID_MIN_COUNT) return null;

  const cached = blockerGridCache.get(blockers);
  if (typeof cached === 'object') {
    if (cached.length === n) return cached;
    const rebuilt = buildBlockerSpatialGrid(blockers);
    blockerGridCache.set(blockers, rebuilt ?? -1);
    return rebuilt;
  }
  if (cached === -1) return null;

  if (blockers !== lastSeenBlockersA && blockers !== lastSeenBlockersB) {
    lastSeenBlockersB = lastSeenBlockersA;
    lastSeenBlockersA = blockers;
    return null;
  }
  if (lastSeenBlockersA === blockers) lastSeenBlockersA = null;
  if (lastSeenBlockersB === blockers) lastSeenBlockersB = null;

  const built = buildBlockerSpatialGrid(blockers);
  blockerGridCache.set(blockers, built ?? -1);
  return built;
}

// Reusable unboxed float64 scratch buffer for ray parameters to prevent V8 multi-arg HeapNumber boxing
// Layout: [0:ox, 1:oy, 2:oz, 3:dx, 4:dy, 5:dz, 6:invDx, 7:invDy, 8:invDz, 9:limit, 10:qMinX, 11:qMaxX, 12:qMinY, 13:qMaxY, 14:qMinZ, 15:qMaxZ]
const rayParams = new Float64Array(16);

function rayHitsPackedBlocker(
  boxData: Float64Array,
  base: number,
  xParallel: boolean,
  yParallel: boolean,
  zParallel: boolean
): boolean {
  const bMinX = boxData[base];
  const bMaxX = boxData[base + 1];
  const bMinZ = boxData[base + 4];
  const bMaxZ = boxData[base + 5];
  if (
    bMaxX < rayParams[10] ||
    bMinX > rayParams[11] ||
    bMaxZ < rayParams[14] ||
    bMinZ > rayParams[15]
  ) {
    return false;
  }
  const bMinY = boxData[base + 2];
  const bMaxY = boxData[base + 3];
  if (bMaxY < rayParams[12] || bMinY > rayParams[13]) return false;

  const ox = rayParams[0];
  const oy = rayParams[1];
  const oz = rayParams[2];
  const limit = rayParams[9];
  let tMin = 0;
  let tMax = limit;

  if (xParallel) {
    if (ox < bMinX || ox > bMaxX) return false;
  } else {
    const invDx = rayParams[6];
    let t1 = (bMinX - ox) * invDx;
    let t2 = (bMaxX - ox) * invDx;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return false;
  }

  if (zParallel) {
    if (oz < bMinZ || oz > bMaxZ) return false;
  } else {
    const invDz = rayParams[8];
    let t1 = (bMinZ - oz) * invDz;
    let t2 = (bMaxZ - oz) * invDz;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return false;
  }

  if (yParallel) {
    if (oy < bMinY || oy > bMaxY) return false;
  } else {
    const invDy = rayParams[7];
    let t1 = (bMinY - oy) * invDy;
    let t2 = (bMaxY - oy) * invDy;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return false;
  }

  return tMin > 0.01 && tMin < limit && tMin <= tMax;
}

function isRayOccludedGridMultiOrDda(
  grid: BlockerSpatialGrid,
  blockers: readonly InteractionSightBlocker[],
  c0: number,
  c1: number,
  r0: number,
  r1: number,
  xParallel: boolean,
  yParallel: boolean,
  zParallel: boolean,
  hasIgnore: boolean,
  ignoreIdPrefix?: string
): boolean {
  const cols = grid.cols;
  const rows = grid.rows;
  const cellStart = grid.cellStart;
  const cellItems = grid.cellItems;
  const boxData = grid.boxData;
  const token = nextBlockerStampToken(grid.length);
  const stamp = blockerStamp;

  // Small 2..4 cell neighborhood: direct check without DDA setup overhead
  if ((c1 - c0 + 1) * (r1 - r0 + 1) <= 4) {
    for (let r = r0; r <= r1; r++) {
      const rowOffset = r * cols;
      for (let c = c0; c <= c1; c++) {
        const cell = rowOffset + c;
        const start = cellStart[cell];
        const end = cellStart[cell + 1];
        for (let p = start; p < end; p++) {
          const idx = cellItems[p];
          if (stamp[idx] === token) continue;
          stamp[idx] = token;
          if (rayHitsPackedBlocker(boxData, idx * 6, xParallel, yParallel, zParallel)) {
            if (hasIgnore) {
              const id = blockers[idx].id;
              if (id !== undefined && id.startsWith(ignoreIdPrefix!)) continue;
            }
            return true;
          }
        }
      }
    }
    return false;
  }

  // Long ray (> 4 cells): 2D Amanatides & Woo grid DDA clipped to grid bounds
  const ox = rayParams[0];
  const oz = rayParams[2];
  const dx = rayParams[3];
  const dz = rayParams[5];
  const invDx = rayParams[6];
  const invDz = rayParams[8];
  const gMinX = grid.minX;
  const gMinZ = grid.minZ;
  let tEntry = 0;
  let tExit = rayParams[9];

  if (xParallel) {
    if (ox < gMinX || ox > grid.maxX) return false;
  } else {
    let tx1 = (gMinX - ox) * invDx;
    let tx2 = (grid.maxX - ox) * invDx;
    if (tx1 > tx2) {
      const tmp = tx1;
      tx1 = tx2;
      tx2 = tmp;
    }
    if (tx1 > tEntry) tEntry = tx1;
    if (tx2 < tExit) tExit = tx2;
    if (tEntry > tExit) return false;
  }

  if (zParallel) {
    if (oz < gMinZ || oz > grid.maxZ) return false;
  } else {
    let tz1 = (gMinZ - oz) * invDz;
    let tz2 = (grid.maxZ - oz) * invDz;
    if (tz1 > tz2) {
      const tmp = tz1;
      tz1 = tz2;
      tz2 = tmp;
    }
    if (tz1 > tEntry) tEntry = tz1;
    if (tz2 < tExit) tExit = tz2;
    if (tEntry > tExit) return false;
  }

  const cellSize = grid.cellSize;
  const invCellSize = grid.invCellSize;
  let c = Math.floor((ox + dx * tEntry - gMinX) * invCellSize);
  let r = Math.floor((oz + dz * tEntry - gMinZ) * invCellSize);
  let endC = Math.floor((ox + dx * tExit - gMinX) * invCellSize);
  let endR = Math.floor((oz + dz * tExit - gMinZ) * invCellSize);
  if (c < 0) c = 0;
  else if (c >= cols) c = cols - 1;
  if (r < 0) r = 0;
  else if (r >= rows) r = rows - 1;
  if (endC < 0) endC = 0;
  else if (endC >= cols) endC = cols - 1;
  if (endR < 0) endR = 0;
  else if (endR >= rows) endR = rows - 1;

  const stepX = xParallel ? 0 : dx > 0 ? 1 : -1;
  const stepZ = zParallel ? 0 : dz > 0 ? 1 : -1;
  const tDeltaX = stepX !== 0 ? Math.abs(cellSize * invDx) : Infinity;
  const tDeltaZ = stepZ !== 0 ? Math.abs(cellSize * invDz) : Infinity;
  let tMaxX =
    stepX > 0
      ? (gMinX + (c + 1) * cellSize - ox) * invDx
      : stepX < 0
        ? (gMinX + c * cellSize - ox) * invDx
        : Infinity;
  let tMaxZ =
    stepZ > 0
      ? (gMinZ + (r + 1) * cellSize - oz) * invDz
      : stepZ < 0
        ? (gMinZ + r * cellSize - oz) * invDz
        : Infinity;

  const maxSteps = cols + rows + 2;
  for (let step = 0; step < maxSteps; step++) {
    const cell = r * cols + c;
    const start = cellStart[cell];
    const end = cellStart[cell + 1];
    for (let p = start; p < end; p++) {
      const idx = cellItems[p];
      if (stamp[idx] === token) continue;
      stamp[idx] = token;
      if (rayHitsPackedBlocker(boxData, idx * 6, xParallel, yParallel, zParallel)) {
        if (hasIgnore) {
          const id = blockers[idx].id;
          if (id !== undefined && id.startsWith(ignoreIdPrefix!)) continue;
        }
        return true;
      }
    }

    if (c === endC && r === endR) break;
    if (tMaxX < tMaxZ) {
      if (tMaxX > tExit + 1e-6) break;
      c += stepX;
      if (c < 0 || c >= cols) break;
      tMaxX += tDeltaX;
    } else {
      if (tMaxZ > tExit + 1e-6) break;
      r += stepZ;
      if (r < 0 || r >= rows) break;
      tMaxZ += tDeltaZ;
    }
  }
  return false;
}

/**
 * True if any 3D wall or closed-door blocker intercepts the crosshair ray strictly
 * before `targetRayDistance` (with a small 3 cm seam margin so wall-mounted boxes aren't self-occluded).
 *
 * Optional `ignoreIdPrefix` skips blockers whose `id` starts with that prefix (e.g. a door's own
 * leaf colliders `door-leaf-col-${doorId}-`), avoiding per-frame `.filter()` array allocations.
 */
export function isRayOccludedByBlockers(
  view: InteractionFocusView,
  targetRayDistance: number,
  blockers: readonly InteractionSightBlocker[],
  seamMargin = 0.03,
  ignoreIdPrefix?: string
): boolean {
  const limit = targetRayDistance - seamMargin;
  const n = blockers.length;
  if (!(limit > 0.02) || n === 0) return false;

  const ox = view.x;
  const oy = view.y;
  const oz = view.z;
  const cosPitch = Math.cos(view.pitch);
  const dx = -Math.sin(view.yaw) * cosPitch;
  const dy = Math.sin(view.pitch);
  const dz = -Math.cos(view.yaw) * cosPitch;

  const hasIgnore = Boolean(ignoreIdPrefix);
  const xParallel = Math.abs(dx) < RAY_EPSILON;
  const yParallel = Math.abs(dy) < RAY_EPSILON;
  const zParallel = Math.abs(dz) < RAY_EPSILON;
  const invDx = xParallel ? 0 : 1 / dx;
  const invDy = yParallel ? 0 : 1 / dy;
  const invDz = zParallel ? 0 : 1 / dz;

  const ex = ox + dx * limit;
  const ey = oy + dy * limit;
  const ez = oz + dz * limit;
  const qMinX = (ox < ex ? ox : ex) - RAY_BROADPHASE_EPS;
  const qMaxX = (ox > ex ? ox : ex) + RAY_BROADPHASE_EPS;
  const qMinY = (oy < ey ? oy : ey) - RAY_BROADPHASE_EPS;
  const qMaxY = (oy > ey ? oy : ey) + RAY_BROADPHASE_EPS;
  const qMinZ = (oz < ez ? oz : ez) - RAY_BROADPHASE_EPS;
  const qMaxZ = (oz > ez ? oz : ez) + RAY_BROADPHASE_EPS;

  if (
    Number.isFinite(qMinX) &&
    Number.isFinite(qMaxX) &&
    Number.isFinite(qMinY) &&
    Number.isFinite(qMaxY) &&
    Number.isFinite(qMinZ) &&
    Number.isFinite(qMaxZ)
  ) {
    const grid = getOrPromoteBlockerGrid(blockers);
    if (grid !== null) {
      if (
        qMaxX < grid.minX ||
        qMinX > grid.maxX ||
        qMaxZ < grid.minZ ||
        qMinZ > grid.maxZ ||
        qMaxY < grid.minY ||
        qMinY > grid.maxY
      ) {
        return false;
      }

      const gMinX = grid.minX;
      const gMinZ = grid.minZ;
      const invCellSize = grid.invCellSize;
      const cols = grid.cols;
      const rows = grid.rows;

      let c0 = Math.floor((qMinX - gMinX) * invCellSize);
      let c1 = Math.floor((qMaxX - gMinX) * invCellSize);
      let r0 = Math.floor((qMinZ - gMinZ) * invCellSize);
      let r1 = Math.floor((qMaxZ - gMinZ) * invCellSize);
      if (c0 < 0) c0 = 0;
      else if (c0 >= cols) c0 = cols - 1;
      if (c1 < 0) c1 = 0;
      else if (c1 >= cols) c1 = cols - 1;
      if (r0 < 0) r0 = 0;
      else if (r0 >= rows) r0 = rows - 1;
      if (r1 < 0) r1 = 0;
      else if (r1 >= rows) r1 = rows - 1;

      rayParams[0] = ox;
      rayParams[1] = oy;
      rayParams[2] = oz;
      rayParams[3] = dx;
      rayParams[4] = dy;
      rayParams[5] = dz;
      rayParams[6] = invDx;
      rayParams[7] = invDy;
      rayParams[8] = invDz;
      rayParams[9] = limit;
      rayParams[10] = qMinX;
      rayParams[11] = qMaxX;
      rayParams[12] = qMinY;
      rayParams[13] = qMaxY;
      rayParams[14] = qMinZ;
      rayParams[15] = qMaxZ;

      if (c0 !== c1 || r0 !== r1) {
        return isRayOccludedGridMultiOrDda(
          grid,
          blockers,
          c0,
          c1,
          r0,
          r1,
          xParallel,
          yParallel,
          zParallel,
          hasIgnore,
          ignoreIdPrefix
        );
      }

      // Fast path: single cell
      const cell = r0 * cols + c0;
      const start = grid.cellStart[cell];
      const end = grid.cellStart[cell + 1];
      const cellItems = grid.cellItems;
      const boxData = grid.boxData;
      for (let p = start; p < end; p++) {
        const idx = cellItems[p];
        if (rayHitsPackedBlocker(boxData, idx * 6, xParallel, yParallel, zParallel)) {
          if (hasIgnore) {
            const id = blockers[idx].id;
            if (id !== undefined && id.startsWith(ignoreIdPrefix!)) continue;
          }
          return true;
        }
      }
      return false;
    }
  }

  // Linear zero-allocation broadphase + scalar slab scan (small lists < 24 or one-shot filtered arrays)
  for (let i = 0; i < n; i++) {
    const b = blockers[i];
    const bMinX = b.minX;
    const bMaxX = b.maxX;
    const bMinZ = b.minZ;
    const bMaxZ = b.maxZ;
    if (bMaxX < qMinX || bMinX > qMaxX || bMaxZ < qMinZ || bMinZ > qMaxZ) continue;
    const bMinY = b.minY ?? DEFAULT_BLOCKER_MIN_Y;
    const bMaxY = b.maxY ?? DEFAULT_BLOCKER_MAX_Y;
    if (bMaxY < qMinY || bMinY > qMaxY) continue;

    let tMin = 0;
    let tMax = limit;

    if (xParallel) {
      if (ox < bMinX || ox > bMaxX) continue;
    } else {
      let t1 = (bMinX - ox) * invDx;
      let t2 = (bMaxX - ox) * invDx;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      if (t1 > tMin) tMin = t1;
      if (t2 < tMax) tMax = t2;
      if (tMin > tMax) continue;
    }

    if (zParallel) {
      if (oz < bMinZ || oz > bMaxZ) continue;
    } else {
      let t1 = (bMinZ - oz) * invDz;
      let t2 = (bMaxZ - oz) * invDz;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      if (t1 > tMin) tMin = t1;
      if (t2 < tMax) tMax = t2;
      if (tMin > tMax) continue;
    }

    if (yParallel) {
      if (oy < bMinY || oy > bMaxY) continue;
    } else {
      let t1 = (bMinY - oy) * invDy;
      let t2 = (bMaxY - oy) * invDy;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      if (t1 > tMin) tMin = t1;
      if (t2 < tMax) tMax = t2;
      if (tMin > tMax) continue;
    }

    if (tMin > 0.01 && tMin < limit && tMin <= tMax) {
      if (hasIgnore && b.id !== undefined && b.id.startsWith(ignoreIdPrefix!)) {
        continue;
      }
      return true;
    }
  }
  return false;
}

export interface InteractionAimResult {
  /** Horizontal distance used for the existing proximity ranges. */
  distance: number;
  /** 3D angular distance in radians between view ray and vector to target point. */
  aimError: number;
  /** True when the target is in the forward half-space. */
  inFront: boolean;
}

/**
 * Measures the true 3D angle between the camera's view ray and a world-space point.
 * Polar-safe at ±89° pitch (no yaw singularity when looking straight down or up).
 */
export function computeInteractionAim(
  view: InteractionFocusView,
  target: Pick<InteractionFocusTarget, 'x' | 'y' | 'z'>
): InteractionAimResult {
  const vx = target.x - view.x;
  const vy = target.y - view.y;
  const vz = target.z - view.z;
  const horizSq = vx * vx + vz * vz;
  const horizDist = Math.sqrt(horizSq);
  const dist3d = Math.sqrt(horizSq + vy * vy);

  if (dist3d < 1e-6) {
    return { distance: 0, aimError: 0, inFront: true };
  }

  const cosPitch = Math.cos(view.pitch);
  const dx = -Math.sin(view.yaw) * cosPitch;
  const dy = Math.sin(view.pitch);
  const dz = -Math.cos(view.yaw) * cosPitch;
  const rawDot = (vx * dx + vy * dy + vz * dz) / dist3d;
  const dot = rawDot < -1 ? -1 : rawDot > 1 ? 1 : rawDot;
  const aimError = Math.acos(dot);

  return {
    distance: horizDist,
    aimError,
    inFront: dot > 0,
  };
}

function compareFocusedInteractions<T extends InteractionFocusTarget>(
  a: FocusedInteraction<T>,
  b: FocusedInteraction<T>
): number {
  const aHasBox = Boolean(a.target.bounds || a.target.orientedBounds);
  const bHasBox = Boolean(b.target.bounds || b.target.orientedBounds);
  if (aHasBox && bHasBox) {
    return a.rayDistance - b.rayDistance || a.aimError - b.aimError;
  }
  return a.aimError - b.aimError || a.distance - b.distance;
}

const EYE_DROP_SQ = (PLAYER_EYE_HEIGHT + 0.6) * (PLAYER_EYE_HEIGHT + 0.6);

/**
 * Returns all eligible targets hit by the center-screen ray (or fallback cone when no
 * 3D bounds are provided), ordered by nearest physical ray hit first, then aim error.
 */
export function rankFocusedInteractions<T extends InteractionFocusTarget>(
  view: InteractionFocusView,
  targets: readonly T[],
  defaultMaxAimAngle = DEFAULT_INTERACTION_AIM_ANGLE
): FocusedInteraction<T>[] {
  const focused: FocusedInteraction<T>[] = [];
  const count = targets.length;
  if (count === 0) return focused;

  const ox = view.x;
  const oy = view.y;
  const oz = view.z;
  const cosPitch = Math.cos(view.pitch);
  const dx = -Math.sin(view.yaw) * cosPitch;
  const dy = Math.sin(view.pitch);
  const dz = -Math.cos(view.yaw) * cosPitch;
  focusRayRegs[0] = ox;
  focusRayRegs[1] = oy;
  focusRayRegs[2] = oz;
  focusRayRegs[3] = dx;
  focusRayRegs[4] = dy;
  focusRayRegs[5] = dz;

  for (let i = 0; i < count; i++) {
    const target = targets[i];
    const pdx = (target.distanceX ?? target.x) - ox;
    const pdz = (target.distanceZ ?? target.z) - oz;
    const maxDistLimit = target.maxDistance + 1e-6;
    const proxDistSq = pdx * pdx + pdz * pdz;
    if (proxDistSq > maxDistLimit * maxDistLimit) continue;

    // Exact 3D physical volume raycast when bounds are present
    const obox = target.orientedBounds;
    const box = target.bounds;
    if (obox || box) {
      const padding = target.hitboxPadding ?? getDefaultHitboxPadding(target.kind);
      const reachX = target.maxDistance + 0.35;
      focusRayRegs[6] = Math.sqrt(reachX * reachX + EYE_DROP_SQ);
      focusRayRegs[7] = padding;
      const t = obox ? rayIntersectRegsOrientedBox3(obox) : rayIntersectRegsBox3(box!);
      if (t < 0) continue;

      const vx = target.x - ox;
      const vy = target.y - oy;
      const vz = target.z - oz;
      const dist3d = Math.sqrt(vx * vx + vy * vy + vz * vz);
      let aimError = 0;
      if (dist3d >= 1e-6) {
        const rawDot = (vx * dx + vy * dy + vz * dz) / dist3d;
        const dot = rawDot < -1 ? -1 : rawDot > 1 ? 1 : rawDot;
        aimError = Math.acos(dot);
      }

      focused.push({
        target,
        distance: Math.sqrt(proxDistSq),
        aimError,
        rayDistance: t,
        hitX: ox + dx * t,
        hitY: oy + dy * t,
        hitZ: oz + dz * t,
      });
      continue;
    }

    // Fallback cone mode for legacy callers without 3D bounds
    const vx = target.x - ox;
    const vy = target.y - oy;
    const vz = target.z - oz;
    const dist3d = Math.sqrt(vx * vx + vy * vy + vz * vz);
    let aimError = 0;
    if (dist3d >= 1e-6) {
      const rawDot = (vx * dx + vy * dy + vz * dz) / dist3d;
      const dot = rawDot < -1 ? -1 : rawDot > 1 ? 1 : rawDot;
      if (dot <= 0) continue;
      aimError = Math.acos(dot);
    }
    const maxAimAngle = target.maxAimAngle ?? defaultMaxAimAngle;
    if (aimError > maxAimAngle + 1e-6) continue;

    focused.push({
      target,
      distance: Math.sqrt(proxDistSq),
      aimError,
      rayDistance: dist3d,
      hitX: target.x,
      hitY: target.y,
      hitZ: target.z,
    });
  }

  if (focused.length > 1) {
    focused.sort(compareFocusedInteractions);
  }
  return focused;
}

export function pickFocusedInteraction<T extends InteractionFocusTarget>(
  view: InteractionFocusView,
  targets: readonly T[],
  defaultMaxAimAngle = DEFAULT_INTERACTION_AIM_ANGLE
): T | null {
  return rankFocusedInteractions(view, targets, defaultMaxAimAngle)[0]?.target ?? null;
}

export function isInteractionTargetFocused(
  view: InteractionFocusView,
  target: InteractionFocusTarget,
  defaultMaxAimAngle = DEFAULT_INTERACTION_AIM_ANGLE
): boolean {
  const ox = view.x;
  const oy = view.y;
  const oz = view.z;
  const pdx = (target.distanceX ?? target.x) - ox;
  const pdz = (target.distanceZ ?? target.z) - oz;
  const maxDistLimit = target.maxDistance + 1e-6;
  if (pdx * pdx + pdz * pdz > maxDistLimit * maxDistLimit) return false;

  const cosPitch = Math.cos(view.pitch);
  const dx = -Math.sin(view.yaw) * cosPitch;
  const dy = Math.sin(view.pitch);
  const dz = -Math.cos(view.yaw) * cosPitch;

  const obox = target.orientedBounds;
  const box = target.bounds;
  if (obox || box) {
    const padding = target.hitboxPadding ?? getDefaultHitboxPadding(target.kind);
    const reachX = target.maxDistance + 0.35;
    focusRayRegs[0] = ox;
    focusRayRegs[1] = oy;
    focusRayRegs[2] = oz;
    focusRayRegs[3] = dx;
    focusRayRegs[4] = dy;
    focusRayRegs[5] = dz;
    focusRayRegs[6] = Math.sqrt(reachX * reachX + EYE_DROP_SQ);
    focusRayRegs[7] = padding;
    const t = obox ? rayIntersectRegsOrientedBox3(obox) : rayIntersectRegsBox3(box!);
    return t >= 0;
  }

  const vx = target.x - ox;
  const vy = target.y - oy;
  const vz = target.z - oz;
  const dist3d = Math.sqrt(vx * vx + vy * vy + vz * vz);
  if (dist3d < 1e-6) return true;
  const rawDot = (vx * dx + vy * dy + vz * dz) / dist3d;
  const dot = rawDot < -1 ? -1 : rawDot > 1 ? 1 : rawDot;
  if (dot <= 0) return false;
  const maxAimAngle = target.maxAimAngle ?? defaultMaxAimAngle;
  return Math.acos(dot) <= maxAimAngle + 1e-6;
}
