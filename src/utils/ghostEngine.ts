/**
 * @module ghostEngine
 * Pure-function AI state machine & grid BFS pathfinder for the Onryo ghost (Dept 2 — Core Gameplay).
 * Handles corner peeks, flicker approaches, door-opening pursuit, wardrobe stalking, and line-of-sight.
 */
import {
  ALL_COLLIDERS,
  resolveCircleWallCollision,
  WALL_COLLIDERS,
  type Aabb2D,
  type FloorZoneId,
} from './floorLayout';
import {
  computeDoorGap,
  isDoorPassable,
  type DoorLeafGeometry,
} from './doorGeometry';

export type GhostBehaviorMode =
  | 'hidden'
  | 'corner_peek'
  | 'flicker_approach'
  | 'pursuing'
  | 'wardrobe_stalk'
  | 'retreating';

export interface GhostWardrobeTarget {
  id?: string;
  interactX: number;
  interactZ: number;
  insideX: number;
  insideZ: number;
}

export interface GhostNavDoor {
  id: string;
  x: number;
  z: number;
  orientation: 'horizontal' | 'vertical';
  /** Door assembly yaw (local +Z faces the corridor). */
  rotY?: number;
  /** Fully-open angle in radians (signed; positive swings into the room). */
  openAngle?: number;
  /** Physical leaf width. */
  leafWidth?: number;
  /** Clear width between jambs. */
  clearWidth?: number;
  /** Whether the ghost is allowed to open this door at all. */
  openable?: boolean;
}

export interface GhostNavFloor {
  gridCols?: number;
  gridRows?: number;
  grid: readonly string[];
  doors: readonly GhostNavDoor[];
}

export interface GhostCornerAnchor {
  id: string;
  label: string;
  zone: FloorZoneId;
  /** Concealed standing point behind the blind corner wall */
  hideX: number;
  hideZ: number;
  /** Exposed peeking point when leaning half-body/head out from the corner */
  peekX: number;
  peekZ: number;
  /** Direction the ghost faces while peeking (radians, 0 = +Z south) */
  faceYaw: number;
  /** Direction of head/shoulder lean (+1 or -1) so her pale face tilts out past the corner jamb */
  leanSign: 1 | -1;
}

export interface GhostRuntimeState {
  mode: GhostBehaviorMode;
  anchorId: string | null;
  x: number;
  z: number;
  yaw: number;
  /** 0 = hidden behind corner, 1 = fully leaning out / visible */
  peekAmount: number;
  /** 0..1 visibility alpha for ghost fade/flicker */
  opacity: number;
  /** Seconds remaining in current phase or cooldown before next manifestation */
  timerSec: number;
  /** Elapsed seconds inside current manifestation */
  elapsedInModeSec: number;
  /** Discrete flicker-step count for flicker_approach mode */
  approachStep: number;
  /** Lean tilt sign (+1 / -1) */
  leanSign: 1 | -1;
  /** Accumulated direct player gaze seconds during current encounter */
  staredAtSec: number;
  /** Total times the ghost manifested during this patrol */
  encounterCount: number;
  /** Whether the player's flashlight beam was illuminating the ghost on the prior tick */
  wasLitByBeam: boolean;
  /** Cooldown seconds before another sudden head-snap reaction can trigger */
  beamSnapCooldownSec: number;
  /** 0..1 decaying surge pulse driving violent snapped-neck lock-on & shroud shiver */
  beamSnapPulse: number;
  /** Continuous seconds the ghost has stayed inside the player's flashlight beam */
  beamLitAccumSec: number;
  /** Seconds spent sniffing directly outside the player's hiding wardrobe */
  wardrobeSniffSec: number;
  /** Accumulated seconds with !isHoldingBreath during wardrobe sniffing */
  unheldBreathSec: number;
  /** Cached wardrobe coordinates locked when entering wardrobe_stalk */
  stalkWardrobe: GhostWardrobeTarget | null;
  /** Optional wardrobe id locked when entering wardrobe_stalk */
  stalkWardrobeId?: string | null;
  /** Door the ghost is waiting outside while it opens. */
  waitingDoorId?: string | null;
  /** Seconds spent waiting at the current door. */
  doorWaitSec?: number;
  /** Door the ghost is holding open while crossing. */
  doorHoldId?: string | null;
  /** Seconds since the ghost cleared the door plane (for delayed release). */
  doorHoldReleaseSec?: number;
  /** Seconds spent stuck near a door before re-pathing. */
  doorStuckSec?: number;
}

export interface GhostStepInput {
  playerX: number;
  playerZ: number;
  playerYaw: number;
  playerPitch: number;
  flashlightOn: boolean;
  batteryPercent: number;
  corridorElapsedSec: number;
  dt: number;
  /** Optional dynamic floor colliders for multi-floor room topologies */
  wallColliders?: readonly Aabb2D[];
  allColliders?: readonly Aabb2D[];
  cornerAnchors?: readonly GhostCornerAnchor[];
  /** True when player is concealed inside a slatted wardrobe with flashlight off */
  isPlayerHidden?: boolean;
  /** Floor number (1..7); 4F+ enables escalated hunting manifestations */
  floorNumber?: number;
  /** True when player is sprinting (close-range sprinting provokes pursuit) */
  isPlayerSprinting?: boolean;
  /** True when player is actively holding breath inside a wardrobe */
  isHoldingBreath?: boolean;
  /** Active wardrobe target coordinates when player hides inside a wardrobe */
  targetWardrobe?: GhostWardrobeTarget | null;
  /** Optional active hiding wardrobe id (synced into stalkWardrobeId) */
  hidingWardrobeId?: string | null;
  /** Floor grid + doors for BFS pathfinding across corridors and opened doors */
  navFloor?: GhostNavFloor;
  /** Opened door IDs allowing the ghost to pathfind into rooms */
  openDoorIds?: ReadonlySet<string>;
  /** Closed-but-openable door IDs; BFS may plan through them, movement waits outside. */
  openableDoorIds?: ReadonlySet<string>;
  /** Doors that are locked/story-blocked and must never be planned through. */
  blockedDoorIds?: ReadonlySet<string>;
  /** Current leaf angles in radians, keyed by door id. */
  doorAngles?: Readonly<Record<string, number>>;
  /** Current doors that are geometrically passable for this ghost radius. */
  passableDoorIds?: ReadonlySet<string>;
  /** When true (e.g. during active walkie-talkie dialogue), freezes hidden spawn timer & prevents ambient manifestation */
  pauseAmbientSpawn?: boolean;
  /** Optional deterministic RNG for testing */
  rng?: () => number;
}

export interface GhostStepOutput {
  state: GhostRuntimeState;
  /** 0..1 direct gaze terror intensity (0 when hidden or occluded by walls) */
  gazeIntensity: number;
  /** 0..1 normalized flashlight cone illumination hitting the ghost */
  beamHitIntensity: number;
  /** Horizontal distance from player to ghost */
  distanceToPlayer: number;
  /** True on the exact tick a new manifestation begins (for whisper/rattle audio cue) */
  justManifested: boolean;
  /** True on the exact tick a flicker-step blink jumps closer */
  justFlickerStepped: boolean;
  /** True on the exact tick the flashlight beam first sweeps across the ghost -> head-snap reaction */
  justLitSnap: boolean;
  /** True on the exact tick a visible ghost instantaneously blink-vanishes into retreating */
  justBlinkVanished?: boolean;
  /** True on the exact tick a pursuing ghost catches the player outside a wardrobe (< 1.15m) */
  justCaughtPlayer?: boolean;
  /** True on the exact tick a stalking ghost breaches the wardrobe due to unheld breath (> 0.45s) */
  justBreachedWardrobe?: boolean;
  /** Door the ghost wants opened this tick (openable but not yet passable). */
  requestDoorOpenId?: string | null;
  /** Door the ghost is currently holding open so it can pass through. */
  ghostDoorHoldId?: string | null;
}

/**
 * Eight curated blind-corner peek & dark-corridor stalking anchors mapped to the expanded 1F layout.
 */
export const GHOST_CORNER_ANCHORS: readonly GhostCornerAnchor[] = [
  {
    id: 'corner-sw-junction',
    label: '西南拐角暗影',
    zone: 'main_corridor',
    hideX: -2.85,
    hideZ: -2.18,
    peekX: -2.18,
    peekZ: -2.18,
    faceYaw: Math.PI / 2 - 0.35,
    leanSign: 1,
  },
  {
    id: 'corner-east-junction',
    label: '东翼路口暗角',
    zone: 'main_corridor',
    hideX: 2.88,
    hideZ: -2.28,
    peekX: 2.18,
    peekZ: -2.28,
    faceYaw: -Math.PI / 2 + 0.35,
    leanSign: -1,
  },
  {
    id: 'corner-sw-turn',
    label: '102 户北折暗角',
    zone: 'west_wing',
    hideX: -7.15,
    hideZ: -3.25,
    peekX: -7.15,
    peekZ: -2.35,
    faceYaw: 0.35,
    leanSign: 1,
  },
  {
    id: 'corner-nw-junction',
    label: '西北支廊拐角',
    zone: 'main_corridor',
    hideX: -2.92,
    hideZ: -9.45,
    peekX: -2.18,
    peekZ: -9.45,
    faceYaw: Math.PI / 2 - 0.3,
    leanSign: 1,
  },
  {
    id: 'corner-nw-turn',
    label: '105 杂物折角',
    zone: 'nw_laundry_wing',
    hideX: -7.35,
    hideZ: -12.78,
    peekX: -7.35,
    peekZ: -11.78,
    faceYaw: 0.32,
    leanSign: 1,
  },
  {
    id: 'corner-ne-junction',
    label: '东北水表廊拐角',
    zone: 'main_corridor',
    hideX: 2.92,
    hideZ: -12.82,
    peekX: 2.18,
    peekZ: -12.82,
    faceYaw: -Math.PI / 2 + 0.3,
    leanSign: -1,
  },
  {
    id: 'corner-ne-turn',
    label: '106 户南折盲角',
    zone: 'ne_meter_wing',
    hideX: 7.42,
    hideZ: -11.62,
    peekX: 7.42,
    peekZ: -12.56,
    faceYaw: Math.PI - 0.32,
    leanSign: -1,
  },
  {
    id: 'corner-north-404',
    label: '404 门前长廊深处',
    zone: 'main_corridor',
    hideX: -1.75,
    hideZ: -17.85,
    peekX: -0.92,
    peekZ: -17.4,
    faceYaw: 0.18,
    leanSign: 1,
  },
];

export const GHOST_CONFIG = {
  initialCooldownMinSec: 20.0,
  initialCooldownMaxSec: 30.0,
  cooldownMinSec: 18.0,
  cooldownMaxSec: 32.0,
  peekDurationSec: 6.2,
  flickerDurationSec: 7.0,
  retreatDurationSec: 0.14,
  minSpawnDist: 3.1,
  maxSpawnDist: 12.8,
  closeSpookDist: 2.15,
  maxGazeDist: 12.5,
  /** Seconds of continuous direct staring before the ghost recoils behind cover */
  maxStareSec: 3.2,
  /** Seconds of continuous direct staring that escalates the ghost into active pursuit */
  starePursuitThresholdSec: 2.1,
  /** Close-range sprint distance (m) that provokes pursuit */
  sprintProvokeDist: 5.2,
  /** Pursuit phase max duration before giving up if player evades */
  pursuitDurationSec: 12.0,
  /** Pursuit movement speed (m/s) on 1F–3F */
  pursuitSpeedMps: 3.15,
  /** Pursuit movement speed (m/s) on 4F–7F */
  pursuitHighFloorSpeedMps: 3.55,
  /** Catch distance (m) outside wardrobe that triggers justCaughtPlayer */
  catchDist: 1.15,
  /** Speed (m/s) while stalking toward a hiding wardrobe */
  wardrobeStalkApproachSpeedMps: 3.35,
  /** Arrival tolerance (m) at wardrobe front interact point to begin sniffing */
  wardrobeStalkArriveDist: 0.45,
  /** Required seconds to survive outside-wardrobe sniffing before ghost retreats */
  wardrobeSniffDurationSec: 2.5,
  /** Maximum unheld-breath seconds tolerated during wardrobe sniffing before breach */
  wardrobeBreathFailSec: 0.45,
  /** Overall timeout for approaching an unreachable wardrobe before retreating */
  wardrobeStalkTimeoutSec: 14.0,
  /** Continuous flashlight beam hold seconds before escalating into pursuit (2F+) */
  beamPursuitHoldSec: 1.25,
  /** Collision radius used by pathing and movement. */
  collisionRadius: 0.39,
  /** Maximum distance at which the ghost asks the scene to open a door. */
  doorRequestDist: 2.35,
  /** Distance outside the door plane where the ghost waits for the leaf. */
  doorWaitDist: 1.35,
  /** Distance past the door plane before the ghost releases its hold. */
  doorReleaseDist: 0.55,
  /** Delay after clearing the door before checking whether to release the hold. */
  doorHoldReleaseDelaySec: 1.0,
  /** Door angle must be this close to fully open before crossing. */
  doorOpenAngleTolerance: 0.08,
  /** Extra clearance beyond twice the ghost radius. */
  doorGapClearance: 0.06,
  /** How far past the door plane the ghost steers before resuming direct pursuit. */
  doorClearCrossDist: 0.42,
  /** If a passable door still blocks movement for this long, give up and retreat. */
  doorStuckTimeoutSec: 1.5,
} as const;

export const GHOST_COLLISION_RADIUS = GHOST_CONFIG.collisionRadius;

/** Floor-tiered initial ghost manifestation safe-window cooldown (seconds). */
export function getInitialGhostCooldownForFloor(floorNumber: number): number {
  if (floorNumber <= 1) return 52;
  if (floorNumber <= 3) return 32;
  return 28;
}

export function createInitialGhostState(initialDelaySec?: number): GhostRuntimeState {
  return {
    mode: 'hidden',
    anchorId: null,
    x: 0,
    z: -16.8,
    yaw: 0,
    peekAmount: 0,
    opacity: 0,
    timerSec: initialDelaySec ?? getInitialGhostCooldownForFloor(1),
    elapsedInModeSec: 0,
    approachStep: 0,
    leanSign: 1,
    staredAtSec: 0,
    encounterCount: 0,
    wasLitByBeam: false,
    beamSnapCooldownSec: 0,
    beamSnapPulse: 0,
    beamLitAccumSec: 0,
    wardrobeSniffSec: 0,
    unheldBreathSec: 0,
    stalkWardrobe: null,
    stalkWardrobeId: null,
    waitingDoorId: null,
    doorWaitSec: 0,
    doorHoldId: null,
    doorHoldReleaseSec: 0,
    doorStuckSec: 0,
  };
}

function round3(v: number): number {
  const r = Math.round(v * 1000) / 1000;
  return r === 0 ? 0 : r;
}

function round4(v: number): number {
  const r = Math.round(v * 10000) / 10000;
  return r === 0 ? 0 : r;
}

// ================= 2D LINE-OF-SIGHT SPATIAL INDEX (ZERO-ALLOC HOT PATH) =================

const LOS_GRID_MIN_BOXES = 24;
const LOS_BROADPHASE_EPS = 1e-9;

interface LosSpatialGrid {
  length: number;
  originX: number;
  originZ: number;
  cellSize: number;
  invCellSize: number;
  cols: number;
  rows: number;
  globalMinX: number;
  globalMaxX: number;
  globalMinZ: number;
  globalMaxZ: number;
  cellOffsets: Int32Array;
  cellBoxes: Int32Array;
  /** Packed [minX, maxX, minZ, maxZ] per collider index for cache-local scalar slab tests. */
  bounds: Float64Array;
}

// Lazy 2-stage cache: 1st query marks `null` and runs scalar linear scan (avoids wasting
// build cost on throwaway per-frame arrays); 2nd query on the same array builds & caches the grid.
const losGridCache = new WeakMap<readonly Aabb2D[], LosSpatialGrid | null>();

let losStampCapacity = 512;
let losVisitStamp = new Uint32Array(losStampCapacity);
let losStampCounter = 1;

function nextLosStamp(boxCount: number): number {
  if (boxCount > losStampCapacity) {
    let nextCap = losStampCapacity;
    while (nextCap < boxCount) nextCap <<= 1;
    losStampCapacity = nextCap;
    losVisitStamp = new Uint32Array(nextCap);
    losStampCounter = 1;
  }
  let stamp = losStampCounter + 1;
  if (stamp >= 0xfffffffe) {
    losVisitStamp.fill(0);
    stamp = 1;
  }
  losStampCounter = stamp;
  return stamp;
}

function buildLosSpatialGrid(colliders: readonly Aabb2D[]): LosSpatialGrid {
  const len = colliders.length;
  const bounds = new Float64Array(len * 4);
  let globalMinX = Infinity;
  let globalMaxX = -Infinity;
  let globalMinZ = Infinity;
  let globalMaxZ = -Infinity;

  for (let i = 0; i < len; i++) {
    const box = colliders[i];
    const b4 = i << 2;
    const minX = box.minX;
    const maxX = box.maxX;
    const minZ = box.minZ;
    const maxZ = box.maxZ;
    bounds[b4] = minX;
    bounds[b4 + 1] = maxX;
    bounds[b4 + 2] = minZ;
    bounds[b4 + 3] = maxZ;
    if (minX < globalMinX) globalMinX = minX;
    if (maxX > globalMaxX) globalMaxX = maxX;
    if (minZ < globalMinZ) globalMinZ = minZ;
    if (maxZ > globalMaxZ) globalMaxZ = maxZ;
  }

  const spanX = Math.max(0.01, globalMaxX - globalMinX);
  const spanZ = Math.max(0.01, globalMaxZ - globalMinZ);
  let cellSize = 2.5;
  const maxCells = 2048;
  if ((spanX / cellSize + 1) * (spanZ / cellSize + 1) > maxCells) {
    cellSize = Math.sqrt((spanX * spanZ) / maxCells) + 0.01;
  }
  const invCellSize = 1 / cellSize;
  const originX = globalMinX;
  const originZ = globalMinZ;
  const cols = Math.max(1, Math.floor(spanX * invCellSize) + 1);
  const rows = Math.max(1, Math.floor(spanZ * invCellSize) + 1);
  const cellCount = cols * rows;
  const maxCol = cols - 1;
  const maxRow = rows - 1;

  const cellOffsets = new Int32Array(cellCount + 1);
  for (let i = 0; i < len; i++) {
    const b4 = i << 2;
    let bc0 = Math.floor((bounds[b4] - originX) * invCellSize);
    let bc1 = Math.floor((bounds[b4 + 1] - originX) * invCellSize);
    let br0 = Math.floor((bounds[b4 + 2] - originZ) * invCellSize);
    let br1 = Math.floor((bounds[b4 + 3] - originZ) * invCellSize);
    if (bc0 > bc1) {
      const t = bc0;
      bc0 = bc1;
      bc1 = t;
    }
    if (br0 > br1) {
      const t = br0;
      br0 = br1;
      br1 = t;
    }
    if (bc0 < 0) bc0 = 0;
    else if (bc0 > maxCol) bc0 = maxCol;
    if (bc1 < 0) bc1 = 0;
    else if (bc1 > maxCol) bc1 = maxCol;
    if (br0 < 0) br0 = 0;
    else if (br0 > maxRow) br0 = maxRow;
    if (br1 < 0) br1 = 0;
    else if (br1 > maxRow) br1 = maxRow;
    for (let r = br0; r <= br1; r++) {
      const rowOff = r * cols;
      for (let c = bc0; c <= bc1; c++) {
        cellOffsets[rowOff + c + 1]++;
      }
    }
  }

  for (let i = 1; i <= cellCount; i++) {
    cellOffsets[i] += cellOffsets[i - 1];
  }
  const totalRefs = cellOffsets[cellCount];
  const cellBoxes = new Int32Array(totalRefs);
  const writeCursor = new Int32Array(cellCount);
  for (let i = 0; i < cellCount; i++) {
    writeCursor[i] = cellOffsets[i];
  }

  for (let i = 0; i < len; i++) {
    const b4 = i << 2;
    let bc0 = Math.floor((bounds[b4] - originX) * invCellSize);
    let bc1 = Math.floor((bounds[b4 + 1] - originX) * invCellSize);
    let br0 = Math.floor((bounds[b4 + 2] - originZ) * invCellSize);
    let br1 = Math.floor((bounds[b4 + 3] - originZ) * invCellSize);
    if (bc0 > bc1) {
      const t = bc0;
      bc0 = bc1;
      bc1 = t;
    }
    if (br0 > br1) {
      const t = br0;
      br0 = br1;
      br1 = t;
    }
    if (bc0 < 0) bc0 = 0;
    else if (bc0 > maxCol) bc0 = maxCol;
    if (bc1 < 0) bc1 = 0;
    else if (bc1 > maxCol) bc1 = maxCol;
    if (br0 < 0) br0 = 0;
    else if (br0 > maxRow) br0 = maxRow;
    if (br1 < 0) br1 = 0;
    else if (br1 > maxRow) br1 = maxRow;
    for (let r = br0; r <= br1; r++) {
      const rowOff = r * cols;
      for (let c = bc0; c <= bc1; c++) {
        const ci = rowOff + c;
        cellBoxes[writeCursor[ci]++] = i;
      }
    }
  }

  return {
    length: len,
    originX,
    originZ,
    cellSize,
    invCellSize,
    cols,
    rows,
    globalMinX,
    globalMaxX,
    globalMinZ,
    globalMaxZ,
    cellOffsets,
    cellBoxes,
    bounds,
  };
}

/**
 * Checks whether a clear horizontal line of sight exists between two points without hitting solid walls.
 */
export function hasLineOfSight2D(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  wallColliders: readonly Aabb2D[] = WALL_COLLIDERS,
  radius = 0
): boolean {
  const len = wallColliders.length;
  if (len === 0) return true;

  const r = radius > 1e-6 ? radius : 0;
  const dx = bx - ax;
  const dz = bz - az;
  const absDx = dx < 0 ? -dx : dx;
  const absDz = dz < 0 ? -dz : dz;
  const dxZero = absDx < 1e-8;
  const dzZero = absDz < 1e-8;
  const invDx = dxZero ? 0 : 1 / dx;
  const invDz = dzZero ? 0 : 1 / dz;

  const pad = r + LOS_BROADPHASE_EPS;
  const segMinX = (ax < bx ? ax : bx) - pad;
  const segMaxX = (ax > bx ? ax : bx) + pad;
  const segMinZ = (az < bz ? az : bz) - pad;
  const segMaxZ = (az > bz ? az : bz) + pad;

  let grid: LosSpatialGrid | null | undefined;
  if (len >= LOS_GRID_MIN_BOXES) {
    grid = losGridCache.get(wallColliders);
    if (grid === undefined) {
      losGridCache.set(wallColliders, null);
    } else if (grid === null || grid.length !== len) {
      grid = buildLosSpatialGrid(wallColliders);
      losGridCache.set(wallColliders, grid);
    }
  }

  if (grid) {
    if (
      segMaxX < grid.globalMinX ||
      segMinX > grid.globalMaxX ||
      segMaxZ < grid.globalMinZ ||
      segMinZ > grid.globalMaxZ
    ) {
      return true;
    }

    const originX = grid.originX;
    const originZ = grid.originZ;
    const cellSize = grid.cellSize;
    const invCell = grid.invCellSize;
    const cols = grid.cols;
    const rows = grid.rows;
    const maxCol = cols - 1;
    const maxRow = rows - 1;

    let c0 = Math.floor((segMinX - originX) * invCell);
    let c1 = Math.floor((segMaxX - originX) * invCell);
    let r0 = Math.floor((segMinZ - originZ) * invCell);
    let r1 = Math.floor((segMaxZ - originZ) * invCell);
    if (c0 < 0) c0 = 0;
    else if (c0 > maxCol) c0 = maxCol;
    if (c1 < 0) c1 = 0;
    else if (c1 > maxCol) c1 = maxCol;
    if (r0 < 0) r0 = 0;
    else if (r0 > maxRow) r0 = maxRow;
    if (r1 < 0) r1 = 0;
    else if (r1 > maxRow) r1 = maxRow;

    const { cellOffsets, cellBoxes, bounds } = grid;
    const singleCell = c0 === c1 && r0 === r1;
    const stamp = singleCell ? 0 : nextLosStamp(len);

    // Unified major-axis conservative slab sweep (collapses to exact 1D/single-cell loop when r0===r1 or c0===c1)
    if (absDx >= absDz || r0 === r1) {
      const bandWidth = cellSize + 2 * pad;
      const singleRow = r0 === r1;
      for (let cx = c0; cx <= c1; cx++) {
        let cz0 = r0;
        let cz1 = r1;
        if (!singleRow) {
          const bandMinX = originX + cx * cellSize - pad;
          const bandMaxX = bandMinX + bandWidth;
          let tLo = 0;
          let tHi = 1;
          if (!dxZero) {
            let ta = (bandMinX - ax) * invDx;
            let tb = (bandMaxX - ax) * invDx;
            if (ta > tb) {
              const tmp = ta;
              ta = tb;
              tb = tmp;
            }
            if (ta > 0) tLo = ta;
            if (tb < 1) tHi = tb;
            if (tLo > tHi) continue;
          }
          const zA = az + dz * tLo;
          const zB = az + dz * tHi;
          cz0 = Math.floor(((zA < zB ? zA : zB) - pad - originZ) * invCell);
          cz1 = Math.floor(((zA > zB ? zA : zB) + pad - originZ) * invCell);
          if (cz0 < r0) cz0 = r0;
          if (cz1 > r1) cz1 = r1;
        }
        for (let cz = cz0; cz <= cz1; cz++) {
          const cellIdx = cz * cols + cx;
          const start = cellOffsets[cellIdx];
          const end = cellOffsets[cellIdx + 1];
          for (let k = start; k < end; k++) {
            const boxIdx = cellBoxes[k];
            if (stamp !== 0) {
              if (losVisitStamp[boxIdx] === stamp) continue;
              losVisitStamp[boxIdx] = stamp;
            }
            const b4 = boxIdx << 2;
            const rawMinX = bounds[b4];
            const rawMaxX = bounds[b4 + 1];
            if (rawMaxX < segMinX || rawMinX > segMaxX) continue;
            const rawMinZ = bounds[b4 + 2];
            const rawMaxZ = bounds[b4 + 3];
            if (rawMaxZ < segMinZ || rawMinZ > segMaxZ) continue;
            const minX = rawMinX - r;
            const maxX = rawMaxX + r;
            const minZ = rawMinZ - r;
            const maxZ = rawMaxZ + r;
            let tMin = 0;
            let tMax = 1;
            if (dxZero) {
              if (ax < minX || ax > maxX) continue;
            } else {
              let t1 = (minX - ax) * invDx;
              let t2 = (maxX - ax) * invDx;
              if (t1 > t2) {
                const tmp = t1;
                t1 = t2;
                t2 = tmp;
              }
              if (t1 > tMin) tMin = t1;
              if (t2 < tMax) tMax = t2;
              if (tMin > tMax) continue;
            }
            if (dzZero) {
              if (az < minZ || az > maxZ) continue;
            } else {
              let t1 = (minZ - az) * invDz;
              let t2 = (maxZ - az) * invDz;
              if (t1 > t2) {
                const tmp = t1;
                t1 = t2;
                t2 = tmp;
              }
              if (t1 > tMin) tMin = t1;
              if (t2 < tMax) tMax = t2;
              if (tMin > tMax) continue;
            }
            if (tMax >= 0 && tMin <= 1) return false;
          }
        }
      }
      return true;
    }

    const bandHeight = cellSize + 2 * pad;
    const singleCol = c0 === c1;
    for (let cz = r0; cz <= r1; cz++) {
      let cx0 = c0;
      let cx1 = c1;
      if (!singleCol) {
        const bandMinZ = originZ + cz * cellSize - pad;
        const bandMaxZ = bandMinZ + bandHeight;
        let tLo = 0;
        let tHi = 1;
        if (!dzZero) {
          let ta = (bandMinZ - az) * invDz;
          let tb = (bandMaxZ - az) * invDz;
          if (ta > tb) {
            const tmp = ta;
            ta = tb;
            tb = tmp;
          }
          if (ta > 0) tLo = ta;
          if (tb < 1) tHi = tb;
          if (tLo > tHi) continue;
        }
        const xA = ax + dx * tLo;
        const xB = ax + dx * tHi;
        cx0 = Math.floor(((xA < xB ? xA : xB) - pad - originX) * invCell);
        cx1 = Math.floor(((xA > xB ? xA : xB) + pad - originX) * invCell);
        if (cx0 < c0) cx0 = c0;
        if (cx1 > c1) cx1 = c1;
      }
      const rowOff = cz * cols;
      for (let cx = cx0; cx <= cx1; cx++) {
        const cellIdx = rowOff + cx;
        const start = cellOffsets[cellIdx];
        const end = cellOffsets[cellIdx + 1];
        for (let k = start; k < end; k++) {
          const boxIdx = cellBoxes[k];
          if (stamp !== 0) {
            if (losVisitStamp[boxIdx] === stamp) continue;
            losVisitStamp[boxIdx] = stamp;
          }
          const b4 = boxIdx << 2;
          const rawMinX = bounds[b4];
          const rawMaxX = bounds[b4 + 1];
          if (rawMaxX < segMinX || rawMinX > segMaxX) continue;
          const rawMinZ = bounds[b4 + 2];
          const rawMaxZ = bounds[b4 + 3];
          if (rawMaxZ < segMinZ || rawMinZ > segMaxZ) continue;
          const minX = rawMinX - r;
          const maxX = rawMaxX + r;
          const minZ = rawMinZ - r;
          const maxZ = rawMaxZ + r;
          let tMin = 0;
          let tMax = 1;
          if (dxZero) {
            if (ax < minX || ax > maxX) continue;
          } else {
            let t1 = (minX - ax) * invDx;
            let t2 = (maxX - ax) * invDx;
            if (t1 > t2) {
              const tmp = t1;
              t1 = t2;
              t2 = tmp;
            }
            if (t1 > tMin) tMin = t1;
            if (t2 < tMax) tMax = t2;
            if (tMin > tMax) continue;
          }
          if (dzZero) {
            if (az < minZ || az > maxZ) continue;
          } else {
            let t1 = (minZ - az) * invDz;
            let t2 = (maxZ - az) * invDz;
            if (t1 > t2) {
              const tmp = t1;
              t1 = t2;
              t2 = tmp;
            }
            if (t1 > tMin) tMin = t1;
            if (t2 < tMax) tMax = t2;
            if (tMin > tMax) continue;
          }
          if (tMax >= 0 && tMin <= 1) return false;
        }
      }
    }
    return true;
  }

  // Scalar linear scan with 2D segment AABB broad-phase reject (zero allocation)
  for (let i = 0; i < len; i++) {
    const box = wallColliders[i];
    if (box.maxX < segMinX || box.minX > segMaxX || box.maxZ < segMinZ || box.minZ > segMaxZ) {
      continue;
    }
    const minX = box.minX - r;
    const maxX = box.maxX + r;
    const minZ = box.minZ - r;
    const maxZ = box.maxZ + r;
    let tMin = 0;
    let tMax = 1;
    if (dxZero) {
      if (ax < minX || ax > maxX) continue;
    } else {
      let t1 = (minX - ax) * invDx;
      let t2 = (maxX - ax) * invDx;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      if (t1 > tMin) tMin = t1;
      if (t2 < tMax) tMax = t2;
      if (tMin > tMax) continue;
    }
    if (dzZero) {
      if (az < minZ || az > maxZ) continue;
    } else {
      let t1 = (minZ - az) * invDz;
      let t2 = (maxZ - az) * invDz;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      if (t1 > tMin) tMin = t1;
      if (t2 < tMax) tMax = t2;
      if (tMin > tMax) continue;
    }
    if (tMax >= 0 && tMin <= 1) return false;
  }
  return true;
}

/**
 * Evaluates normalized [0..1] direct gaze terror intensity when the player looks at the visible ghost.
 * Returns 0 if hidden, behind a wall, behind the player, or too far away.
 */
export function computeGhostGazeIntensity(
  playerX: number,
  playerZ: number,
  playerYaw: number,
  ghostX: number,
  ghostZ: number,
  ghostOpacity: number,
  flashlightEffectiveOn: boolean,
  wallColliders: readonly Aabb2D[] = WALL_COLLIDERS
): { gazeIntensity: number; distance: number; alignedDot: number; hasLos: boolean } {
  const toX = ghostX - playerX;
  const toZ = ghostZ - playerZ;
  const distance = Math.sqrt(toX * toX + toZ * toZ);

  if (ghostOpacity < 0.14 || distance < 0.1 || distance > GHOST_CONFIG.maxGazeDist) {
    return { gazeIntensity: 0, distance, alignedDot: -1, hasLos: false };
  }

  // At yaw = 0, camera forward is (0, -1)
  const fwdX = -Math.sin(playerYaw);
  const fwdZ = -Math.cos(playerYaw);
  const alignedDot = (fwdX * toX + fwdZ * toZ) / distance;

  // Outside ~46 deg half-FOV cone
  if (alignedDot < 0.68) {
    return { gazeIntensity: 0, distance, alignedDot, hasLos: false };
  }

  const hasLos = hasLineOfSight2D(playerX, playerZ, ghostX, ghostZ, wallColliders);
  if (!hasLos) {
    return { gazeIntensity: 0, distance, alignedDot, hasLos: false };
  }

  // Smooth central-cone focus [0..1] (strongest within center ~20 deg)
  const angleFocus = Math.max(0, Math.min(1, (alignedDot - 0.68) / 0.28));
  // Distance pressure: very intense at <= 5.5m, still palpable at 10m
  const distFactor = Math.max(0, Math.min(1, 1 - (distance - 2.0) / 10.5));
  // Flashlight beam reveals her pale visage starkly; darkness still chills at close range
  const visibilityMult = flashlightEffectiveOn ? 1.0 : distance < 5.5 ? 0.84 : 0.48;

  const raw = angleFocus * (0.42 + distFactor * 0.72) * Math.min(1, ghostOpacity * 1.15) * visibilityMult;
  return {
    gazeIntensity: round4(Math.max(0, Math.min(1, raw))),
    distance: round3(distance),
    alignedDot: round4(alignedDot),
    hasLos: true,
  };
}

/**
 * Evaluates normalized [0..1] flashlight cone illumination hitting the visible ghost.
 * Returns 0 when flashlight is off/depleted, ghost is hidden, outside beam cone/range, or behind a wall.
 */
export function computeFlashlightBeamHit(
  playerX: number,
  playerZ: number,
  playerYaw: number,
  ghostX: number,
  ghostZ: number,
  ghostOpacity: number,
  flashlightEffectiveOn: boolean,
  wallColliders: readonly Aabb2D[] = WALL_COLLIDERS
): { beamHitIntensity: number; inBeam: boolean } {
  if (!flashlightEffectiveOn || ghostOpacity < 0.16) {
    return { beamHitIntensity: 0, inBeam: false };
  }

  const toX = ghostX - playerX;
  const toZ = ghostZ - playerZ;
  const distance = Math.sqrt(toX * toX + toZ * toZ);
  if (distance < 0.12 || distance > 15.5) {
    return { beamHitIntensity: 0, inBeam: false };
  }

  const fwdX = -Math.sin(playerYaw);
  const fwdZ = -Math.cos(playerYaw);
  const dot = (fwdX * toX + fwdZ * toZ) / distance;
  // Matches SpotLight cone (~32° half-angle => cos ~0.848)
  if (dot < 0.84) {
    return { beamHitIntensity: 0, inBeam: false };
  }

  if (!hasLineOfSight2D(playerX, playerZ, ghostX, ghostZ, wallColliders)) {
    return { beamHitIntensity: 0, inBeam: false };
  }

  const coneFocus = Math.max(0, Math.min(1, (dot - 0.84) / 0.14));
  const rangeFalloff = Math.max(0, Math.min(1, 1 - (distance - 1.5) / 14.0));
  const intensity = Math.max(
    0,
    Math.min(1, coneFocus * (0.35 + rangeFalloff * 0.65) * Math.min(1, ghostOpacity * 1.15))
  );
  return {
    beamHitIntensity: round4(intensity),
    inBeam: intensity >= 0.34,
  };
}

const MIN_SPAWN_DIST_SQ = GHOST_CONFIG.minSpawnDist * GHOST_CONFIG.minSpawnDist;
const MAX_SPAWN_DIST_SQ = GHOST_CONFIG.maxSpawnDist * GHOST_CONFIG.maxSpawnDist;
const FLICKER_SPAWN_DISTANCES = [7.8, 6.4, 5.2, 4.4] as const;
const FORCED_AHEAD_CANDIDATE_DISTS = [3.15, 3.8, 2.7] as const;

/**
 * Selects the best blind-corner peek anchor ahead of the player within [minSpawnDist, maxSpawnDist].
 */
export function pickCornerPeekAnchor(
  playerX: number,
  playerZ: number,
  playerYaw: number,
  lastAnchorId: string | null,
  rng: () => number = Math.random,
  anchors: readonly GhostCornerAnchor[] = GHOST_CORNER_ANCHORS,
  wallColliders: readonly Aabb2D[] = WALL_COLLIDERS
): GhostCornerAnchor | null {
  const fwdX = -Math.sin(playerYaw);
  const fwdZ = -Math.cos(playerYaw);

  // Zero-allocation top-3 selection preserving exact stable descending tie-breaking
  let top0: GhostCornerAnchor | null = null;
  let top1: GhostCornerAnchor | null = null;
  let top2: GhostCornerAnchor | null = null;
  let score0 = -Infinity;
  let score1 = -Infinity;
  let score2 = -Infinity;
  let count = 0;

  for (let i = 0; i < anchors.length; i++) {
    const anchor = anchors[i];
    const dx = anchor.peekX - playerX;
    const dz = anchor.peekZ - playerZ;
    const distSq = dx * dx + dz * dz;
    if (distSq < MIN_SPAWN_DIST_SQ || distSq > MAX_SPAWN_DIST_SQ) continue;
    const dist = Math.sqrt(distSq);
    const dot = (fwdX * dx + fwdZ * dz) / dist;
    // Prefer corners generally in front of or diagonally ahead of the player
    if (dot < -0.1) continue;
    if (!hasLineOfSight2D(playerX, playerZ, anchor.peekX, anchor.peekZ, wallColliders)) continue;
    const repeatPenalty = anchor.id === lastAnchorId ? 0.5 : 1.0;
    const idealDistScore = 1 - Math.abs(dist - 6.2) / 8.0;
    const score = Math.max(0.1, (dot + 0.55) * (0.6 + idealDistScore) * repeatPenalty);

    if (score > score0) {
      top2 = top1;
      score2 = score1;
      top1 = top0;
      score1 = score0;
      top0 = anchor;
      score0 = score;
      if (count < 3) count++;
    } else if (score > score1) {
      top2 = top1;
      score2 = score1;
      top1 = anchor;
      score1 = score;
      if (count < 3) count++;
    } else if (score > score2) {
      top2 = anchor;
      score2 = score;
      if (count < 3) count++;
    }
  }

  if (count === 0) return null;
  const pickIdx = Math.floor(Math.max(0, Math.min(0.99999, rng())) * count);
  return pickIdx === 0 ? top0 : pickIdx === 1 ? top1 : top2;
}

/**
 * Finds a clear point down the corridor ahead of the player for flicker-step approach spawning.
 */
function findFlickerCorridorSpawn(
  playerX: number,
  playerZ: number,
  playerYaw: number,
  wallColliders: readonly Aabb2D[] = WALL_COLLIDERS,
  allColliders: readonly Aabb2D[] = ALL_COLLIDERS
): { x: number; z: number } | null {
  const fwdX = -Math.sin(playerYaw);
  const fwdZ = -Math.cos(playerYaw);

  for (let di = 0; di < FLICKER_SPAWN_DISTANCES.length; di++) {
    const d = FLICKER_SPAWN_DISTANCES[di];
    const cx = playerX + fwdX * d;
    const cz = playerZ + fwdZ * d;
    // Ensure clear sightline & not inside any collider
    let blocked = false;
    for (let i = 0; i < allColliders.length; i++) {
      const box = allColliders[i];
      if (cx >= box.minX - 0.35 && cx <= box.maxX + 0.35 && cz >= box.minZ - 0.35 && cz <= box.maxZ + 0.35) {
        blocked = true;
        break;
      }
    }
    if (!blocked && hasLineOfSight2D(playerX, playerZ, cx, cz, wallColliders)) {
      return { x: cx, z: cz };
    }
  }
  return null;
}

/**
 * Forces the pale ghost to manifest directly ahead of the player (for debug/test hooks or peak scares).
 */
export function createForcedAheadGhostState(
  playerX: number,
  playerZ: number,
  playerYaw: number,
  wallColliders: readonly Aabb2D[] = WALL_COLLIDERS,
  allColliders: readonly Aabb2D[] = ALL_COLLIDERS
): GhostRuntimeState {
  const fwdX = -Math.sin(playerYaw);
  const fwdZ = -Math.cos(playerYaw);
  const rightX = Math.cos(playerYaw);
  const rightZ = -Math.sin(playerYaw);

  // Prefer dramatic 3.15m framing slightly offset so the pale shroud & contorted head read cleanly
  let spawn: { x: number; z: number } | null = null;
  for (let di = 0; di < FORCED_AHEAD_CANDIDATE_DISTS.length; di++) {
    const dist = FORCED_AHEAD_CANDIDATE_DISTS[di];
    const cx = playerX + fwdX * dist + rightX * 0.14;
    const cz = playerZ + fwdZ * dist + rightZ * 0.14;
    const safe = resolveCircleWallCollision(cx, cz, 0, 0, 0.34, allColliders);
    if (!safe.collided && hasLineOfSight2D(playerX, playerZ, cx, cz, wallColliders)) {
      spawn = { x: cx, z: cz };
      break;
    }
  }
  if (!spawn) {
    spawn = findFlickerCorridorSpawn(playerX, playerZ, playerYaw, wallColliders, allColliders) ?? {
      x: playerX + fwdX * 3.15,
      z: playerZ + fwdZ * 3.15,
    };
  }
  const faceYaw = Math.atan2(playerX - spawn.x, playerZ - spawn.z);
  return {
    mode: 'flicker_approach',
    anchorId: null,
    x: spawn.x,
    z: spawn.z,
    yaw: faceYaw,
    peekAmount: 1,
    opacity: 0.98,
    timerSec: 18,
    elapsedInModeSec: 0,
    approachStep: 0,
    leanSign: 1,
    staredAtSec: 0,
    encounterCount: 1,
    wasLitByBeam: false,
    beamSnapCooldownSec: 0,
    beamSnapPulse: 0.92,
    beamLitAccumSec: 0,
    wardrobeSniffSec: 0,
    unheldBreathSec: 0,
    stalkWardrobe: null,
    stalkWardrobeId: null,
  };
}

/**
 * Directly summons the pale ghost outside a target hiding wardrobe in `wardrobe_stalk` mode
 * (used by 6F prologue anti-softlock respawn whenever the player hides after a missed pursuit).
 */
export function createWardrobeStalkGhostState(
  wardrobe: GhostWardrobeTarget,
  prev?: GhostRuntimeState,
  allColliders?: readonly Aabb2D[],
  approachOffsetM = 0.85
): GhostRuntimeState {
  const outDx = wardrobe.interactX - wardrobe.insideX;
  const outDz = wardrobe.interactZ - wardrobe.insideZ;
  const outLen = Math.hypot(outDx, outDz);
  const nx = outLen > 1e-4 ? outDx / outLen : 0;
  const nz = outLen > 1e-4 ? outDz / outLen : 1;

  let spawnX = wardrobe.interactX;
  let spawnZ = wardrobe.interactZ;
  if (approachOffsetM > 0) {
    const candidates = [approachOffsetM, Math.min(0.45, approachOffsetM * 0.5), 0];
    for (let i = 0; i < candidates.length; i++) {
      const dist = candidates[i];
      const cx = round3(wardrobe.interactX + nx * dist);
      const cz = round3(wardrobe.interactZ + nz * dist);
      if (!allColliders) {
        spawnX = cx;
        spawnZ = cz;
        break;
      }
      const check = resolveCircleWallCollision(
        cx,
        cz,
        0,
        0,
        GHOST_COLLISION_RADIUS,
        allColliders
      );
      if (!check.collided) {
        spawnX = cx;
        spawnZ = cz;
        break;
      }
    }
  }

  return {
    mode: 'wardrobe_stalk',
    anchorId: null,
    x: spawnX,
    z: spawnZ,
    yaw: Math.atan2(wardrobe.insideX - spawnX, wardrobe.insideZ - spawnZ),
    peekAmount: 1,
    opacity: 0.98,
    timerSec: GHOST_CONFIG.wardrobeStalkTimeoutSec,
    elapsedInModeSec: 0,
    approachStep: 0,
    leanSign: prev?.leanSign ?? 1,
    staredAtSec: 0,
    encounterCount: (prev?.encounterCount ?? 0) + 1,
    wasLitByBeam: false,
    beamSnapCooldownSec: 0,
    beamSnapPulse: 0,
    beamLitAccumSec: 0,
    wardrobeSniffSec: 0,
    unheldBreathSec: 0,
    stalkWardrobe: { ...wardrobe },
    stalkWardrobeId: wardrobe.id ?? null,
    waitingDoorId: null,
    doorWaitSec: 0,
    doorHoldId: null,
    doorHoldReleaseSec: 0,
    doorStuckSec: 0,
  };
}

// ================= GRID BFS PATHFINDING (PURSUING & WARDROBE STALK) =================

const NAV_CELL_SIZE = 3.2;

function isNavWalkable(ch: string | undefined): boolean {
  return Boolean(ch && ch !== '#' && ch !== ' ' && ch !== 'V');
}

function isNavRoom(ch: string | undefined): boolean {
  return Boolean(ch && ch >= 'A' && ch <= 'Z' && ch !== 'S' && ch !== 'X' && ch !== 'V');
}

interface NavFloorTopology {
  cols: number;
  rows: number;
  cellCount: number;
  doorsRef: readonly GhostNavDoor[];
  doorCount: number;
  /** Directed edge door index (cellIdx * 4 + dir), -1 if no door on edge. Dirs: 0=N, 1=S, 2=W, 3=E. */
  edgeDoorIdx: Int16Array;
  /** Precomputed CSR adjacency list in exact N/S/W/E order (walkable & same-room-or-door edges only). */
  adjOffsets: Int32Array;
  adjTarget: Int16Array;
  /** -1 if free same-room move, >= 0 door index if room boundary requiring open/openable door. */
  adjDoor: Int16Array;
  /** Precomputed cell col/row for unreachable-target fallback distance check. */
  cellCol: Uint16Array;
  cellRow: Uint16Array;
  /** Precomputed world coordinates per cell (exact match to navCellToWorld). */
  cellWorldX: Float64Array;
  cellWorldZ: Float64Array;
  /** Precomputed DoorLeafGeometry per door for path & movement layers. */
  doorPathGeometries: DoorLeafGeometry[];
  doorNavGeometries: DoorLeafGeometry[];
  doorSinRotY: Float64Array;
  doorCosRotY: Float64Array;
  doorIndexById: Map<string, number>;
}

const navFloorTopoCache = new WeakMap<GhostNavFloor, NavFloorTopology>();
const navGridTopoCache = new WeakMap<readonly string[], NavFloorTopology>();

function buildNavFloorTopology(
  navFloor: GhostNavFloor,
  cols: number,
  rows: number
): NavFloorTopology {
  const cellCount = rows * cols;
  const walkable = new Uint8Array(cellCount);
  const roomId = new Uint8Array(cellCount);
  const cellCol = new Uint16Array(cellCount);
  const cellRow = new Uint16Array(cellCount);
  const cellWorldX = new Float64Array(cellCount);
  const cellWorldZ = new Float64Array(cellCount);
  const halfCols = (cols - 1) / 2;
  const halfRows = (rows - 1) / 2;

  for (let r = 0; r < rows; r++) {
    const rowStr = navFloor.grid[r];
    const rowOff = r * cols;
    const wz = Number(((r - halfRows) * NAV_CELL_SIZE).toFixed(3));
    for (let c = 0; c < cols; c++) {
      const idx = rowOff + c;
      const ch = rowStr?.[c];
      if (isNavWalkable(ch)) walkable[idx] = 1;
      if (isNavRoom(ch) && ch !== undefined) roomId[idx] = ch.charCodeAt(0);
      cellCol[idx] = c;
      cellRow[idx] = r;
      cellWorldX[idx] = Number(((c - halfCols) * NAV_CELL_SIZE).toFixed(3));
      cellWorldZ[idx] = wz;
    }
  }

  const edgeDoorIdx = new Int16Array(cellCount * 4);
  edgeDoorIdx.fill(-1);

  const doors = navFloor.doors;
  const doorCount = doors.length;
  const doorPathGeometries: DoorLeafGeometry[] = new Array(doorCount);
  const doorNavGeometries: DoorLeafGeometry[] = new Array(doorCount);
  const doorSinRotY = new Float64Array(doorCount);
  const doorCosRotY = new Float64Array(doorCount);
  const doorIndexById = new Map<string, number>();

  for (let i = 0; i < doorCount; i++) {
    const d = doors[i];
    doorIndexById.set(d.id, i);

    const rotY = d.rotY ?? (d.orientation === 'horizontal' ? 0 : Math.PI / 2);
    const leafWidth = d.leafWidth ?? 1.02;
    const pathClearWidth = d.clearWidth ?? 1.02;
    const navClearWidth = d.clearWidth ?? leafWidth;
    const openAngle = d.openAngle ?? 1.68;

    const pathGeo: DoorLeafGeometry = {
      id: d.id,
      x: d.x,
      z: d.z,
      rotY,
      openAngle,
      leafWidth,
      clearWidth: pathClearWidth,
      hingeLocalX: -pathClearWidth / 2,
      leafDir: 1,
    };
    doorPathGeometries[i] = pathGeo;
    doorNavGeometries[i] =
      navClearWidth === pathClearWidth
        ? { ...pathGeo, planeLocalZ: 0, thickness: 0.07 }
        : {
            id: d.id,
            x: d.x,
            z: d.z,
            rotY,
            openAngle,
            leafWidth,
            clearWidth: navClearWidth,
            hingeLocalX: -navClearWidth / 2,
            planeLocalZ: 0,
            leafDir: 1,
            thickness: 0.07,
          };
    doorSinRotY[i] = Math.sin(rotY);
    doorCosRotY[i] = Math.cos(rotY);

    let ax: number;
    let az: number;
    let bx: number;
    let bz: number;
    if (d.orientation === 'horizontal') {
      ax = d.x;
      az = d.z - NAV_CELL_SIZE * 0.5;
      bx = d.x;
      bz = d.z + NAV_CELL_SIZE * 0.5;
    } else {
      ax = d.x - NAV_CELL_SIZE * 0.5;
      az = d.z;
      bx = d.x + NAV_CELL_SIZE * 0.5;
      bz = d.z;
    }

    let ac = Math.round(ax / NAV_CELL_SIZE + halfCols);
    let ar = Math.round(az / NAV_CELL_SIZE + halfRows);
    let bc = Math.round(bx / NAV_CELL_SIZE + halfCols);
    let br = Math.round(bz / NAV_CELL_SIZE + halfRows);
    if (ac < 0) ac = 0;
    else if (ac >= cols) ac = cols - 1;
    if (ar < 0) ar = 0;
    else if (ar >= rows) ar = rows - 1;
    if (bc < 0) bc = 0;
    else if (bc >= cols) bc = cols - 1;
    if (br < 0) br = 0;
    else if (br >= rows) br = rows - 1;

    const aIdx = ar * cols + ac;
    const bIdx = br * cols + bc;
    if (ac === bc && br === ar - 1) {
      edgeDoorIdx[(aIdx << 2) + 0] = i;
      edgeDoorIdx[(bIdx << 2) + 1] = i;
    } else if (ac === bc && br === ar + 1) {
      edgeDoorIdx[(aIdx << 2) + 1] = i;
      edgeDoorIdx[(bIdx << 2) + 0] = i;
    } else if (ar === br && bc === ac - 1) {
      edgeDoorIdx[(aIdx << 2) + 2] = i;
      edgeDoorIdx[(bIdx << 2) + 3] = i;
    } else if (ar === br && bc === ac + 1) {
      edgeDoorIdx[(aIdx << 2) + 3] = i;
      edgeDoorIdx[(bIdx << 2) + 2] = i;
    }
  }

  // Build compact CSR adjacency list in exact N/S/W/E order
  const adjOffsets = new Int32Array(cellCount + 1);
  const tmpTarget: number[] = [];
  const tmpDoor: number[] = [];
  for (let r = 0; r < rows; r++) {
    const rowOff = r * cols;
    for (let c = 0; c < cols; c++) {
      const curr = rowOff + c;
      const r1 = roomId[curr];
      const edgeBase = curr << 2;
      adjOffsets[curr] = tmpTarget.length;

      // Dir 0: North (0, -1)
      if (r > 0) {
        const next = curr - cols;
        if (walkable[next] !== 0) {
          if (r1 === roomId[next]) {
            tmpTarget.push(next);
            tmpDoor.push(-1);
          } else {
            const di = edgeDoorIdx[edgeBase];
            if (di >= 0) {
              tmpTarget.push(next);
              tmpDoor.push(di);
            }
          }
        }
      }
      // Dir 1: South (0, +1)
      if (r + 1 < rows) {
        const next = curr + cols;
        if (walkable[next] !== 0) {
          if (r1 === roomId[next]) {
            tmpTarget.push(next);
            tmpDoor.push(-1);
          } else {
            const di = edgeDoorIdx[edgeBase + 1];
            if (di >= 0) {
              tmpTarget.push(next);
              tmpDoor.push(di);
            }
          }
        }
      }
      // Dir 2: West (-1, 0)
      if (c > 0) {
        const next = curr - 1;
        if (walkable[next] !== 0) {
          if (r1 === roomId[next]) {
            tmpTarget.push(next);
            tmpDoor.push(-1);
          } else {
            const di = edgeDoorIdx[edgeBase + 2];
            if (di >= 0) {
              tmpTarget.push(next);
              tmpDoor.push(di);
            }
          }
        }
      }
      // Dir 3: East (+1, 0)
      if (c + 1 < cols) {
        const next = curr + 1;
        if (walkable[next] !== 0) {
          if (r1 === roomId[next]) {
            tmpTarget.push(next);
            tmpDoor.push(-1);
          } else {
            const di = edgeDoorIdx[edgeBase + 3];
            if (di >= 0) {
              tmpTarget.push(next);
              tmpDoor.push(di);
            }
          }
        }
      }
    }
  }
  adjOffsets[cellCount] = tmpTarget.length;
  const adjTarget = new Int16Array(tmpTarget);
  const adjDoor = new Int16Array(tmpDoor);

  return {
    cols,
    rows,
    cellCount,
    doorsRef: doors,
    doorCount,
    edgeDoorIdx,
    adjOffsets,
    adjTarget,
    adjDoor,
    cellCol,
    cellRow,
    cellWorldX,
    cellWorldZ,
    doorPathGeometries,
    doorNavGeometries,
    doorSinRotY,
    doorCosRotY,
    doorIndexById,
  };
}

function getNavFloorTopology(navFloor: GhostNavFloor): NavFloorTopology | null {
  const rows = navFloor.gridRows ?? navFloor.grid.length;
  const cols = navFloor.gridCols ?? (rows > 0 ? navFloor.grid[0].length : 0);
  if (rows === 0 || cols === 0) return null;

  let topo = navFloorTopoCache.get(navFloor);
  if (
    topo !== undefined &&
    topo.cols === cols &&
    topo.rows === rows &&
    topo.doorsRef === navFloor.doors &&
    topo.doorCount === navFloor.doors.length
  ) {
    return topo;
  }

  topo = navGridTopoCache.get(navFloor.grid);
  if (
    topo !== undefined &&
    topo.cols === cols &&
    topo.rows === rows &&
    topo.doorsRef === navFloor.doors &&
    topo.doorCount === navFloor.doors.length
  ) {
    navFloorTopoCache.set(navFloor, topo);
    return topo;
  }

  topo = buildNavFloorTopology(navFloor, cols, rows);
  navFloorTopoCache.set(navFloor, topo);
  navGridTopoCache.set(navFloor.grid, topo);
  return topo;
}

// Module-level reusable BFS scratch buffers (O(1) reset via incrementing visit stamp)
let bfsCapacity = 256;
let bfsQueue = new Int32Array(bfsCapacity);
let bfsParent = new Int32Array(bfsCapacity);
let bfsVisitedStamp = new Uint32Array(bfsCapacity);
let bfsChain = new Int32Array(bfsCapacity);
let bfsStampCounter = 1;

let bfsDoorCapacity = 64;
let bfsDoorStates = new Uint8Array(bfsDoorCapacity); // 0=blocked, 1=openable, 2=open

let bfsLastChainLen = 0;
let bfsLastFound = false;
let bfsLastStartIdx = 0;

function ensureBfsCapacity(cellCount: number): void {
  if (cellCount <= bfsCapacity) return;
  let nextCap = bfsCapacity;
  while (nextCap < cellCount) nextCap <<= 1;
  bfsCapacity = nextCap;
  bfsQueue = new Int32Array(nextCap);
  bfsParent = new Int32Array(nextCap);
  bfsVisitedStamp = new Uint32Array(nextCap);
  bfsChain = new Int32Array(nextCap);
  bfsStampCounter = 1;
}

function ensureDoorStateCapacity(doorCount: number): void {
  if (doorCount <= bfsDoorCapacity) return;
  let nextCap = bfsDoorCapacity;
  while (nextCap < doorCount) nextCap <<= 1;
  bfsDoorCapacity = nextCap;
  bfsDoorStates = new Uint8Array(nextCap);
}

/**
 * Executes zero-allocation grid BFS into module-level `bfsChain[0..bfsLastChainLen-1]`
 * (stored goal-to-start so `bfsChain[bfsLastChainLen - 1] === startIdx`).
 */
function runGhostGridBfs(
  startX: number,
  startZ: number,
  targetX: number,
  targetZ: number,
  topo: NavFloorTopology,
  openDoorIds?: ReadonlySet<string>,
  openableDoorIds?: ReadonlySet<string>,
  blockedDoorIds?: ReadonlySet<string>
): boolean {
  const { cols, rows, cellCount, adjOffsets, adjTarget, adjDoor, cellCol, cellRow, doorsRef } =
    topo;
  const halfCols = (cols - 1) / 2;
  const halfRows = (rows - 1) / 2;

  let startCol = Math.round(startX / NAV_CELL_SIZE + halfCols);
  let startRow = Math.round(startZ / NAV_CELL_SIZE + halfRows);
  if (startCol < 0) startCol = 0;
  else if (startCol >= cols) startCol = cols - 1;
  if (startRow < 0) startRow = 0;
  else if (startRow >= rows) startRow = rows - 1;

  let goalCol = Math.round(targetX / NAV_CELL_SIZE + halfCols);
  let goalRow = Math.round(targetZ / NAV_CELL_SIZE + halfRows);
  if (goalCol < 0) goalCol = 0;
  else if (goalCol >= cols) goalCol = cols - 1;
  if (goalRow < 0) goalRow = 0;
  else if (goalRow >= rows) goalRow = rows - 1;

  const startIdx = startRow * cols + startCol;
  const goalIdx = goalRow * cols + goalCol;
  bfsLastStartIdx = startIdx;

  if (startIdx === goalIdx) {
    bfsChain[0] = startIdx;
    bfsLastChainLen = 1;
    bfsLastFound = true;
    return true;
  }

  ensureBfsCapacity(cellCount);
  const doorCount = doorsRef.length;
  ensureDoorStateCapacity(doorCount);

  for (let i = 0; i < doorCount; i++) {
    const door = doorsRef[i];
    const id = door.id;
    // Physically opened doors are always traversable (even if a story door like 404 is in
    // `blockedDoorIds` to prevent the ghost from auto-opening it while closed).
    if (openDoorIds !== undefined && openDoorIds.has(id)) {
      bfsDoorStates[i] = 2;
    } else if (blockedDoorIds !== undefined && blockedDoorIds.has(id)) {
      bfsDoorStates[i] = 0;
    } else if (
      openableDoorIds !== undefined &&
      openableDoorIds.has(id) &&
      door.openable !== false
    ) {
      bfsDoorStates[i] = 1;
    } else {
      bfsDoorStates[i] = 0;
    }
  }

  let stamp = bfsStampCounter + 1;
  if (stamp >= 0xfffffffe) {
    bfsVisitedStamp.fill(0);
    stamp = 1;
  }
  bfsStampCounter = stamp;

  bfsVisitedStamp[startIdx] = stamp;
  bfsParent[startIdx] = -1;
  bfsQueue[0] = startIdx;
  let head = 0;
  let tail = 1;
  let found = false;

  while (head < tail) {
    const curr = bfsQueue[head++];
    const aStart = adjOffsets[curr];
    const aEnd = adjOffsets[curr + 1];
    for (let ai = aStart; ai < aEnd; ai++) {
      const next = adjTarget[ai];
      if (bfsVisitedStamp[next] === stamp) continue;
      const di = adjDoor[ai];
      if (di >= 0 && bfsDoorStates[di] === 0) continue;
      bfsVisitedStamp[next] = stamp;
      bfsParent[next] = curr;
      if (next === goalIdx) {
        found = true;
        break;
      }
      bfsQueue[tail++] = next;
    }
    if (found) break;
  }

  let cursor = goalIdx;
  if (!found) {
    let closestIdx = startIdx;
    const dc0 = startCol - goalCol;
    const dr0 = startRow - goalRow;
    let closestDistSq = dc0 * dc0 + dr0 * dr0;
    for (let i = 1; i < tail; i++) {
      const idx = bfsQueue[i];
      const dc = cellCol[idx] - goalCol;
      const dr = cellRow[idx] - goalRow;
      const dSq = dc * dc + dr * dr;
      if (dSq < closestDistSq) {
        closestDistSq = dSq;
        closestIdx = idx;
      }
    }
    cursor = closestIdx;
  }

  let chainLen = 0;
  while (cursor !== -1) {
    bfsChain[chainLen++] = cursor;
    cursor = bfsParent[cursor];
  }
  bfsLastChainLen = chainLen;
  bfsLastFound = found;
  return found;
}

/**
 * Pure 2D grid BFS pathfinder across corridors and room doors.
 *
 * Door model:
 * - open: in `openDoorIds` and geometrically passable;
 * - openable: in `openableDoorIds` (closed but the ghost may request it);
 * - blocked: everything else. Locked/story doors are excluded by the caller.
 *
 * BFS deliberately plans through both open and openable doors. The movement
 * layer is what stops the ghost outside a closed door and asks the scene to
 * open it; if BFS treated closed doors as walls the ghost could never reach
 * the request point.
 */
export function findGhostGridPath(
  startX: number,
  startZ: number,
  targetX: number,
  targetZ: number,
  navFloor: GhostNavFloor,
  openDoorIds?: ReadonlySet<string>,
  openableDoorIds?: ReadonlySet<string>,
  doorAngles?: Readonly<Record<string, number>>,
  blockedDoorIds?: ReadonlySet<string>
): {
  waypoints: {
    x: number;
    z: number;
    doorId?: string;
    doorPassable?: boolean;
    doorExitSign?: 1 | -1;
  }[];
  reachedTarget: boolean;
} {
  const topo = getNavFloorTopology(navFloor);
  if (!topo) {
    return { waypoints: [{ x: targetX, z: targetZ }], reachedTarget: true };
  }

  const found = runGhostGridBfs(
    startX,
    startZ,
    targetX,
    targetZ,
    topo,
    openDoorIds,
    openableDoorIds,
    blockedDoorIds
  );
  const chainLen = bfsLastChainLen;

  if (chainLen === 1 && found) {
    return { waypoints: [{ x: targetX, z: targetZ }], reachedTarget: true };
  }

  const {
    cols,
    edgeDoorIdx,
    cellWorldX,
    cellWorldZ,
    doorsRef,
    doorPathGeometries,
    doorSinRotY,
    doorCosRotY,
  } = topo;

  const waypoints: {
    x: number;
    z: number;
    doorId?: string;
    doorPassable?: boolean;
    doorExitSign?: 1 | -1;
  }[] = [];

  for (let k = chainLen - 2; k >= 0; k--) {
    const prevIdx = bfsChain[k + 1];
    const nextIdx = bfsChain[k];
    const diff = nextIdx - prevIdx;
    const dir = diff === -cols ? 0 : diff === cols ? 1 : diff === -1 ? 2 : 3;
    const doorIdx = edgeDoorIdx[(prevIdx << 2) + dir];
    if (doorIdx >= 0) {
      const door = doorsRef[doorIdx];
      const geometry = doorPathGeometries[doorIdx];
      const angle = doorAngles?.[door.id] ?? 0;
      const gap = computeDoorGap(geometry, angle);
      const nextX = cellWorldX[nextIdx];
      const nextZ = cellWorldZ[nextIdx];
      const exitDepth =
        (nextX - geometry.x) * doorSinRotY[doorIdx] +
        (nextZ - geometry.z) * doorCosRotY[doorIdx];
      // Always steer through the real free-gap centre, never door.x/z: those are
      // only correct for a 90° outward-swinging leaf.
      waypoints.push({
        x: gap.centerX,
        z: gap.centerZ,
        doorId: door.id,
        doorPassable: bfsDoorStates[doorIdx] === 2,
        doorExitSign: exitDepth >= 0 ? 1 : -1,
      });
    }
    if (k > 0 || !found) {
      waypoints.push({ x: cellWorldX[nextIdx], z: cellWorldZ[nextIdx] });
    }
  }
  if (found) {
    waypoints.push({ x: targetX, z: targetZ });
  }
  if (waypoints.length === 0) {
    waypoints.push(
      found
        ? { x: targetX, z: targetZ }
        : { x: cellWorldX[bfsLastStartIdx], z: cellWorldZ[bfsLastStartIdx] }
    );
  }

  return { waypoints, reachedTarget: found };
}

interface GhostNavContext {
  navFloor?: GhostNavFloor;
  openDoorIds?: ReadonlySet<string>;
  openableDoorIds?: ReadonlySet<string>;
  blockedDoorIds?: ReadonlySet<string>;
  doorAngles?: Readonly<Record<string, number>>;
  passableDoorIds?: ReadonlySet<string>;
}

interface GhostMoveResult {
  x: number;
  z: number;
  yaw: number;
  moved: boolean;
  waitingDoorId: string | null;
  requestDoorOpenId: string | null;
  holdDoorId: string | null;
  passableDoorAhead: boolean;
}

const _moveResult: GhostMoveResult = {
  x: 0,
  z: 0,
  yaw: 0,
  moved: false,
  waitingDoorId: null,
  requestDoorOpenId: null,
  holdDoorId: null,
  passableDoorAhead: false,
};

function setMoveResult(
  x: number,
  z: number,
  yaw: number,
  moved: boolean,
  waitingDoorId: string | null,
  requestDoorOpenId: string | null,
  holdDoorId: string | null,
  passableDoorAhead: boolean
): GhostMoveResult {
  _moveResult.x = x;
  _moveResult.z = z;
  _moveResult.yaw = yaw;
  _moveResult.moved = moved;
  _moveResult.waitingDoorId = waitingDoorId;
  _moveResult.requestDoorOpenId = requestDoorOpenId;
  _moveResult.holdDoorId = holdDoorId;
  _moveResult.passableDoorAhead = passableDoorAhead;
  return _moveResult;
}

function isNavDoorPassable(
  door: GhostNavDoor,
  geometry: DoorLeafGeometry,
  context: GhostNavContext
): boolean {
  if (context.passableDoorIds) return context.passableDoorIds.has(door.id);
  const angle = context.doorAngles?.[door.id] ?? 0;
  if (context.doorAngles) {
    return isDoorPassable(
      geometry,
      angle,
      GHOST_COLLISION_RADIUS,
      GHOST_CONFIG.doorGapClearance,
      GHOST_CONFIG.doorOpenAngleTolerance
    );
  }
  return context.openDoorIds?.has(door.id) ?? false;
}

const WAYPOINT_MIN_DIST_SQ = 0.04 * 0.04;

function moveGhostTowardTarget(
  x: number,
  z: number,
  targetX: number,
  targetZ: number,
  speedMps: number,
  dt: number,
  allColliders: readonly Aabb2D[],
  context: GhostNavContext = {}
): GhostMoveResult {
  const maxStep = speedMps * dt;
  const directDx = targetX - x;
  const directDz = targetZ - z;
  const directDist = Math.sqrt(directDx * directDx + directDz * directDz);
  if (directDist < 1e-4) {
    return setMoveResult(x, z, 0, false, null, null, null, false);
  }

  let hasPath = false;
  let upcomingDoorIdx = -1;
  let upcomingExitSign: 1 | -1 = 1;
  let upcomingDepth = 0;
  let hasNextWp = false;
  let nextWpX = 0;
  let nextWpZ = 0;

  let topo: NavFloorTopology | null = null;
  if (context.navFloor) {
    hasPath = true;
    topo = getNavFloorTopology(context.navFloor);
    if (!topo) {
      if (directDist > 0.04) {
        hasNextWp = true;
        nextWpX = targetX;
        nextWpZ = targetZ;
      }
    } else {
      const found = runGhostGridBfs(
        x,
        z,
        targetX,
        targetZ,
        topo,
        context.openDoorIds,
        context.openableDoorIds,
        context.blockedDoorIds
      );
      const chainLen = bfsLastChainLen;

      if (chainLen === 1 && found) {
        if (directDist > 0.04) {
          hasNextWp = true;
          nextWpX = targetX;
          nextWpZ = targetZ;
        }
      } else {
        const {
          cols,
          edgeDoorIdx,
          cellWorldX,
          cellWorldZ,
          doorNavGeometries,
          doorSinRotY,
          doorCosRotY,
        } = topo;

        // Single pass over BFS cell chain: locate first uncrossed door & first non-door waypoint > 0.04m
        let producedNonDoorWp = false;
        for (let k = chainLen - 2; k >= 0; k--) {
          const prevIdx = bfsChain[k + 1];
          const nextIdx = bfsChain[k];

          if (upcomingDoorIdx < 0) {
            const diff = nextIdx - prevIdx;
            const dir = diff === -cols ? 0 : diff === cols ? 1 : diff === -1 ? 2 : 3;
            const doorIdx = edgeDoorIdx[(prevIdx << 2) + dir];
            if (doorIdx >= 0) {
              const geometry = doorNavGeometries[doorIdx];
              const sinR = doorSinRotY[doorIdx];
              const cosR = doorCosRotY[doorIdx];
              const nextX = cellWorldX[nextIdx];
              const nextZ = cellWorldZ[nextIdx];
              const exitDepth =
                (nextX - geometry.x) * sinR + (nextZ - geometry.z) * cosR;
              const exitSign: 1 | -1 = exitDepth >= 0 ? 1 : -1;
              const depth = (x - geometry.x) * sinR + (z - geometry.z) * cosR;
              const crossed = exitSign > 0 ? depth > 0.02 : depth < -0.02;
              if (!crossed) {
                upcomingDoorIdx = doorIdx;
                upcomingExitSign = exitSign;
                upcomingDepth = depth;
              }
            }
          }

          if (k > 0 || !found) {
            producedNonDoorWp = true;
            if (!hasNextWp) {
              const wx = cellWorldX[nextIdx];
              const wz = cellWorldZ[nextIdx];
              const ddx = wx - x;
              const ddz = wz - z;
              if (ddx * ddx + ddz * ddz > WAYPOINT_MIN_DIST_SQ) {
                hasNextWp = true;
                nextWpX = wx;
                nextWpZ = wz;
              }
            }
          }
        }

        if (found) {
          if (!hasNextWp && directDist > 0.04) {
            hasNextWp = true;
            nextWpX = targetX;
            nextWpZ = targetZ;
          }
        } else if (!producedNonDoorWp && !hasNextWp) {
          const wx = cellWorldX[bfsLastStartIdx];
          const wz = cellWorldZ[bfsLastStartIdx];
          const ddx = wx - x;
          const ddz = wz - z;
          if (ddx * ddx + ddz * ddz > WAYPOINT_MIN_DIST_SQ) {
            hasNextWp = true;
            nextWpX = wx;
            nextWpZ = wz;
          }
        }
      }
    }
  }

  let steerX = targetX;
  let steerZ = targetZ;
  let waitingDoorId: string | null = null;
  let requestDoorOpenId: string | null = null;
  let holdDoorId: string | null = null;
  let passableDoorAhead = false;
  let hasDirectClear = false;
  let computedDirectClear = false;

  if (upcomingDoorIdx >= 0 && topo !== null) {
    const door = topo.doorsRef[upcomingDoorIdx];
    const geometry = topo.doorNavGeometries[upcomingDoorIdx];
    const angle = context.doorAngles?.[door.id] ?? 0;
    const gap = computeDoorGap(geometry, angle);
    const exitSign = upcomingExitSign;
    const depth = upcomingDepth;

    const passable = isNavDoorPassable(door, geometry, context);
    passableDoorAhead = passable;
    const gdx = gap.centerX - x;
    const gdz = gap.centerZ - z;
    const gapDist = Math.sqrt(gdx * gdx + gdz * gdz);
    const nearDoor = gapDist <= GHOST_CONFIG.doorRequestDist;
    const logicalOpen = context.openDoorIds?.has(door.id) ?? false;
    const openable =
      door.openable !== false && (context.openableDoorIds?.has(door.id) ?? false);

    if (!passable) {
      if (nearDoor) {
        waitingDoorId = door.id;
        requestDoorOpenId = openable && !logicalOpen ? door.id : null;
        if (openable || logicalOpen) holdDoorId = door.id;
        const side = depth >= 0 ? 1 : -1;
        const waitX = gap.centerX + gap.normalX * side * GHOST_CONFIG.doorWaitDist;
        const waitZ = gap.centerZ + gap.normalZ * side * GHOST_CONFIG.doorWaitDist;
        const waitClear = hasLineOfSight2D(
          x,
          z,
          waitX,
          waitZ,
          allColliders,
          GHOST_COLLISION_RADIUS
        );
        if (waitClear) {
          steerX = waitX;
          steerZ = waitZ;
        } else if (hasNextWp) {
          steerX = nextWpX;
          steerZ = nextWpZ;
        }
        const sdx = steerX - x;
        const sdz = steerZ - z;
        if (sdx * sdx + sdz * sdz <= 0.06 * 0.06) {
          return setMoveResult(
            x,
            z,
            Math.atan2(gap.centerX - x, gap.centerZ - z),
            false,
            waitingDoorId,
            requestDoorOpenId,
            holdDoorId,
            passableDoorAhead
          );
        }
      } else if (hasPath) {
        hasDirectClear = hasLineOfSight2D(
          x,
          z,
          targetX,
          targetZ,
          allColliders,
          GHOST_COLLISION_RADIUS
        );
        computedDirectClear = true;
        if (!hasDirectClear && hasNextWp) {
          steerX = nextWpX;
          steerZ = nextWpZ;
        }
      }
    } else {
      if (nearDoor) holdDoorId = door.id;
      const crossed = exitSign > 0 ? depth > 0.02 : depth < -0.02;
      if (nearDoor && !crossed) {
        if (gapDist > 0.1) {
          steerX = gap.centerX;
          steerZ = gap.centerZ;
        } else {
          steerX = gap.centerX + gap.normalX * exitSign * GHOST_CONFIG.doorClearCrossDist;
          steerZ = gap.centerZ + gap.normalZ * exitSign * GHOST_CONFIG.doorClearCrossDist;
        }
      } else if (hasPath) {
        hasDirectClear = hasLineOfSight2D(
          x,
          z,
          targetX,
          targetZ,
          allColliders,
          GHOST_COLLISION_RADIUS
        );
        computedDirectClear = true;
        if (!hasDirectClear && hasNextWp) {
          steerX = nextWpX;
          steerZ = nextWpZ;
        }
      }
    }
  } else if (hasPath) {
    hasDirectClear = hasLineOfSight2D(
      x,
      z,
      targetX,
      targetZ,
      allColliders,
      GHOST_COLLISION_RADIUS
    );
    computedDirectClear = true;
    if (!hasDirectClear && hasNextWp) {
      steerX = nextWpX;
      steerZ = nextWpZ;
    }
  }

  const dx = steerX - x;
  const dz = steerZ - z;
  const dist = Math.sqrt(dx * dx + dz * dz);
  if (dist < 1e-4) {
    return setMoveResult(
      x,
      z,
      Math.atan2(directDx, directDz),
      false,
      waitingDoorId,
      requestDoorOpenId,
      holdDoorId,
      passableDoorAhead
    );
  }

  const step = Math.min(maxStep, dist);
  const moveX = (dx / dist) * step;
  const moveZ = (dz / dist) * step;
  const resolved = resolveCircleWallCollision(
    x,
    z,
    moveX,
    moveZ,
    GHOST_COLLISION_RADIUS,
    allColliders
  );
  const adx = resolved.x - x;
  const adz = resolved.z - z;
  const actualDist = Math.sqrt(adx * adx + adz * adz);

  // If direct movement snagged on a corner while navFloor is available, retry along grid path.
  // Never retry through a doorway that is not passable yet; the wait point is deliberate.
  if (
    upcomingDoorIdx < 0 &&
    computedDirectClear &&
    hasDirectClear &&
    hasPath &&
    actualDist < step * 0.25 &&
    directDist > 0.5 &&
    hasNextWp
  ) {
    const wdx = nextWpX - x;
    const wdz = nextWpZ - z;
    const wdist = Math.sqrt(wdx * wdx + wdz * wdz);
    const wstep = Math.min(maxStep, wdist);
    const retry = resolveCircleWallCollision(
      x,
      z,
      (wdx / wdist) * wstep,
      (wdz / wdist) * wstep,
      GHOST_COLLISION_RADIUS,
      allColliders
    );
    const rdx = retry.x - x;
    const rdz = retry.z - z;
    return setMoveResult(
      round3(retry.x),
      round3(retry.z),
      Math.atan2(wdx, wdz),
      rdx * rdx + rdz * rdz > 1e-8,
      waitingDoorId,
      requestDoorOpenId,
      holdDoorId,
      passableDoorAhead
    );
  }

  return setMoveResult(
    round3(resolved.x),
    round3(resolved.z),
    Math.atan2(dx, dz),
    actualDist > 1e-4,
    waitingDoorId,
    requestDoorOpenId,
    holdDoorId,
    passableDoorAhead
  );
}

function clearGhostDoorState(next: GhostRuntimeState): void {
  next.waitingDoorId = null;
  next.doorWaitSec = 0;
  next.doorHoldId = null;
  next.doorHoldReleaseSec = 0;
  next.doorStuckSec = 0;
}

function advanceGhostDoorHold(
  next: GhostRuntimeState,
  dt: number,
  context: GhostNavContext
): void {
  const holdId = next.doorHoldId;
  if (!holdId) {
    next.doorHoldReleaseSec = 0;
    return;
  }
  const navFloor = context.navFloor;
  if (!navFloor) {
    next.doorHoldId = null;
    next.doorHoldReleaseSec = 0;
    return;
  }
  const topo = getNavFloorTopology(navFloor);
  let depth = 0;
  if (topo) {
    const doorIdx = topo.doorIndexById.get(holdId);
    if (doorIdx === undefined) {
      next.doorHoldId = null;
      next.doorHoldReleaseSec = 0;
      return;
    }
    const geo = topo.doorNavGeometries[doorIdx];
    depth =
      (next.x - geo.x) * topo.doorSinRotY[doorIdx] +
      (next.z - geo.z) * topo.doorCosRotY[doorIdx];
  } else {
    let foundDoor: GhostNavDoor | null = null;
    const doors = navFloor.doors;
    for (let i = 0; i < doors.length; i++) {
      if (doors[i].id === holdId) {
        foundDoor = doors[i];
        break;
      }
    }
    if (!foundDoor) {
      next.doorHoldId = null;
      next.doorHoldReleaseSec = 0;
      return;
    }
    const rotY = foundDoor.rotY ?? (foundDoor.orientation === 'horizontal' ? 0 : Math.PI / 2);
    depth = (next.x - foundDoor.x) * Math.sin(rotY) + (next.z - foundDoor.z) * Math.cos(rotY);
  }

  const cleared =
    next.waitingDoorId !== holdId &&
    Math.abs(depth) >=
      Math.max(GHOST_CONFIG.doorReleaseDist, GHOST_COLLISION_RADIUS + 0.15);
  if (!cleared) {
    next.doorHoldReleaseSec = 0;
    return;
  }
  next.doorHoldReleaseSec = round4((next.doorHoldReleaseSec ?? 0) + dt);
  if (next.doorHoldReleaseSec >= GHOST_CONFIG.doorHoldReleaseDelaySec) {
    next.doorHoldId = null;
    next.doorHoldReleaseSec = 0;
  }
}

function applyGhostDoorMoveState(
  next: GhostRuntimeState,
  move: GhostMoveResult,
  dt: number,
  context: GhostNavContext
): boolean {
  next.waitingDoorId = move.waitingDoorId;
  next.doorWaitSec = move.waitingDoorId
    ? round4((next.doorWaitSec ?? 0) + dt)
    : 0;

  if (move.holdDoorId && move.holdDoorId !== next.doorHoldId) {
    next.doorHoldId = move.holdDoorId;
    next.doorHoldReleaseSec = 0;
  }

  if (move.moved || move.waitingDoorId) {
    next.doorStuckSec = 0;
  } else if (move.passableDoorAhead) {
    next.doorStuckSec = round4((next.doorStuckSec ?? 0) + dt);
  } else {
    next.doorStuckSec = 0;
  }

  advanceGhostDoorHold(next, dt, context);

  if ((next.doorStuckSec ?? 0) >= GHOST_CONFIG.doorStuckTimeoutSec) {
    clearGhostDoorState(next);
    return false;
  }
  return true;
}

function enterPursuingState(
  next: GhostRuntimeState,
  targetX: number,
  targetZ: number,
  floorNumber: number
): void {
  next.mode = 'pursuing';
  next.anchorId = null;
  next.peekAmount = 1;
  next.opacity = 0.98;
  next.timerSec =
    floorNumber >= 4
      ? GHOST_CONFIG.pursuitDurationSec + 2.5
      : GHOST_CONFIG.pursuitDurationSec;
  next.elapsedInModeSec = 0;
  next.beamLitAccumSec = 0;
  next.wardrobeSniffSec = 0;
  next.unheldBreathSec = 0;
  next.stalkWardrobe = null;
  next.stalkWardrobeId = null;
  clearGhostDoorState(next);
  next.yaw = Math.atan2(targetX - next.x, targetZ - next.z);
}

function enterRetreatingState(next: GhostRuntimeState, keepAnchor = false): void {
  next.mode = 'retreating';
  if (!keepAnchor) next.anchorId = null;
  next.opacity = 0;
  next.peekAmount = 0;
  next.timerSec = GHOST_CONFIG.retreatDurationSec;
  next.elapsedInModeSec = 0;
  next.beamLitAccumSec = 0;
  next.wardrobeSniffSec = 0;
  next.unheldBreathSec = 0;
  next.stalkWardrobe = null;
  next.stalkWardrobeId = null;
  clearGhostDoorState(next);
}

/**
 * Advances the 3D female ghost state machine
 * (hidden -> corner_peek / flicker_approach / pursuing -> wardrobe_stalk -> retreating)
 * and computes live direct-gaze terror intensity.
 */
export function stepGhostBehavior(
  prev: GhostRuntimeState,
  input: GhostStepInput
): GhostStepOutput {
  const dt = Math.max(0.001, Math.min(0.25, input.dt));
  const rng = input.rng ?? Math.random;
  const wallColliders = input.wallColliders ?? WALL_COLLIDERS;
  const allColliders = input.allColliders ?? ALL_COLLIDERS;
  const cornerAnchors = input.cornerAnchors ?? GHOST_CORNER_ANCHORS;
  const isPlayerHidden = Boolean(input.isPlayerHidden);
  const floorNumber = input.floorNumber ?? 1;
  const allowPursuitEscalation = floorNumber >= 2;
  const isPlayerSprinting = Boolean(input.isPlayerSprinting);
  const isHoldingBreath = Boolean(input.isHoldingBreath);
  const flashEffectiveOn = input.flashlightOn && input.batteryPercent > 0;
  const wasVisibleBeforeStep =
    prev.mode !== 'hidden' && prev.mode !== 'retreating' && prev.opacity > 0;
  let justManifested = false;
  let justFlickerStepped = false;
  let justCaughtPlayer = false;
  let justBreachedWardrobe = false;
  let requestDoorOpenId: string | null = null;

  const next: GhostRuntimeState = {
    mode: prev.mode,
    anchorId: prev.anchorId,
    x: prev.x,
    z: prev.z,
    yaw: prev.yaw,
    peekAmount: prev.peekAmount,
    opacity: prev.opacity,
    timerSec: prev.timerSec,
    elapsedInModeSec: prev.elapsedInModeSec + dt,
    approachStep: prev.approachStep,
    leanSign: prev.leanSign,
    staredAtSec: prev.staredAtSec,
    encounterCount: prev.encounterCount,
    wasLitByBeam: prev.wasLitByBeam,
    beamSnapCooldownSec: prev.beamSnapCooldownSec,
    beamSnapPulse: prev.beamSnapPulse,
    beamLitAccumSec: prev.beamLitAccumSec ?? 0,
    wardrobeSniffSec: prev.wardrobeSniffSec ?? 0,
    unheldBreathSec: prev.unheldBreathSec ?? 0,
    stalkWardrobe: prev.stalkWardrobe ?? null,
    stalkWardrobeId: prev.stalkWardrobeId,
    waitingDoorId: prev.waitingDoorId,
    doorWaitSec: prev.doorWaitSec,
    doorHoldId: prev.doorHoldId,
    doorHoldReleaseSec: prev.doorHoldReleaseSec,
    doorStuckSec: prev.doorStuckSec,
  };

  if (next.mode === 'hidden') {
    next.peekAmount = 0;
    next.opacity = 0;
    next.staredAtSec = 0;
    next.beamLitAccumSec = 0;
    next.wardrobeSniffSec = 0;
    next.unheldBreathSec = 0;
    next.stalkWardrobe = null;
    clearGhostDoorState(next);
    // Darkness or longer patrol slightly accelerates next ghost manifestation; hiding in wardrobe pauses spawns
    // Walkie-talkie / narrative calls freeze the hidden timer completely so ghosts never interrupt dialogue
    if (!input.pauseAmbientSpawn) {
      const paceBoost = isPlayerHidden ? 0.15 : flashEffectiveOn ? 1.0 : 1.32;
      next.timerSec -= dt * paceBoost;
    }

    if (!input.pauseAmbientSpawn && next.timerSec <= 0 && !isPlayerHidden) {
      // 4F+ roaming hunt chance: manifests directly into active pursuit from corridor sightline or corner
      const highFloorHuntChance = floorNumber >= 6 ? 0.55 : floorNumber >= 4 ? 0.35 : 0;
      const shouldDirectHunt = highFloorHuntChance > 0 && rng() < highFloorHuntChance;

      const preferFlicker = !flashEffectiveOn ? rng() < 0.55 : rng() < 0.36;
      const cornerAnchor = pickCornerPeekAnchor(
        input.playerX,
        input.playerZ,
        input.playerYaw,
        next.anchorId,
        rng,
        cornerAnchors,
        wallColliders
      );

      if (shouldDirectHunt) {
        const huntSpot =
          findFlickerCorridorSpawn(
            input.playerX,
            input.playerZ,
            input.playerYaw,
            wallColliders,
            allColliders
          ) ??
          (cornerAnchor ? { x: cornerAnchor.peekX, z: cornerAnchor.peekZ } : null);

        if (huntSpot) {
          next.x = huntSpot.x;
          next.z = huntSpot.z;
          next.leanSign = rng() < 0.5 ? 1 : -1;
          next.approachStep = 0;
          next.encounterCount += 1;
          enterPursuingState(next, input.playerX, input.playerZ, floorNumber);
          justManifested = true;
        } else {
          next.timerSec = 1.8;
        }
      } else if (!preferFlicker && cornerAnchor) {
        next.mode = 'corner_peek';
        next.anchorId = cornerAnchor.id;
        next.x = cornerAnchor.hideX;
        next.z = cornerAnchor.hideZ;
        next.yaw = cornerAnchor.faceYaw;
        next.leanSign = cornerAnchor.leanSign;
        next.peekAmount = 0.08;
        next.opacity = 0.94;
        next.timerSec = GHOST_CONFIG.peekDurationSec;
        next.elapsedInModeSec = 0;
        next.approachStep = 0;
        next.encounterCount += 1;
        justManifested = true;
      } else {
        const corridorSpot = findFlickerCorridorSpawn(
          input.playerX,
          input.playerZ,
          input.playerYaw,
          wallColliders,
          allColliders
        );
        if (corridorSpot) {
          next.mode = 'flicker_approach';
          next.anchorId = null;
          next.x = corridorSpot.x;
          next.z = corridorSpot.z;
          next.yaw = Math.atan2(input.playerX - corridorSpot.x, input.playerZ - corridorSpot.z);
          next.leanSign = rng() < 0.5 ? 1 : -1;
          next.peekAmount = 1;
          next.opacity = 0.92;
          next.timerSec = GHOST_CONFIG.flickerDurationSec;
          next.elapsedInModeSec = 0;
          next.approachStep = 0;
          next.encounterCount += 1;
          justManifested = true;
        } else if (cornerAnchor) {
          next.mode = 'corner_peek';
          next.anchorId = cornerAnchor.id;
          next.x = cornerAnchor.hideX;
          next.z = cornerAnchor.hideZ;
          next.yaw = cornerAnchor.faceYaw;
          next.leanSign = cornerAnchor.leanSign;
          next.peekAmount = 0.08;
          next.opacity = 0.94;
          next.timerSec = GHOST_CONFIG.peekDurationSec;
          next.elapsedInModeSec = 0;
          next.approachStep = 0;
          next.encounterCount += 1;
          justManifested = true;
        } else {
          // Retry shortly once player enters a new corridor sightline
          next.timerSec = 1.8;
        }
      }
    }
  } else if (next.mode === 'corner_peek') {
    let anchor: GhostCornerAnchor | undefined;
    const targetAnchorId = next.anchorId;
    if (targetAnchorId !== null) {
      for (let i = 0; i < cornerAnchors.length; i++) {
        if (cornerAnchors[i].id === targetAnchorId) {
          anchor = cornerAnchors[i];
          break;
        }
      }
    }
    if (!anchor || isPlayerHidden) {
      enterRetreatingState(next, Boolean(anchor));
    } else {
      // Smoothly lean pale head & wet hair out around the blind corner
      next.peekAmount = Math.min(1, next.peekAmount + dt * 1.45);
      next.x = anchor.hideX + (anchor.peekX - anchor.hideX) * next.peekAmount;
      next.z = anchor.hideZ + (anchor.peekZ - anchor.hideZ) * next.peekAmount;
      // Head turns subtly to lock onto player while peeking
      next.yaw = Math.atan2(input.playerX - next.x, input.playerZ - next.z);
      next.opacity = 0.95;
      next.timerSec -= dt;

      const dpx = next.x - input.playerX;
      const dpz = next.z - input.playerZ;
      const dist = Math.sqrt(dpx * dpx + dpz * dpz);
      // 1F newbie protection: never auto-escalate into pursuing; stare/approach recoils cleanly
      if (
        allowPursuitEscalation &&
        (next.staredAtSec >= GHOST_CONFIG.starePursuitThresholdSec ||
          (isPlayerSprinting && dist < GHOST_CONFIG.sprintProvokeDist))
      ) {
        enterPursuingState(next, input.playerX, input.playerZ, floorNumber);
      } else if (
        dist < GHOST_CONFIG.closeSpookDist ||
        next.timerSec <= 0 ||
        next.staredAtSec >= GHOST_CONFIG.starePursuitThresholdSec ||
        next.staredAtSec > GHOST_CONFIG.maxStareSec
      ) {
        enterRetreatingState(next, true);
      }
    }
  } else if (next.mode === 'flicker_approach') {
    if (isPlayerHidden) {
      // Player slipped into a dark wardrobe before pursuit started -> ghost loses sight and retreats
      enterRetreatingState(next);
    } else {
      next.yaw = Math.atan2(input.playerX - next.x, input.playerZ - next.z);
      next.timerSec -= dt;

      // Discrete unsettling flicker-step blink closer every ~2.2s up to 2 jumps (stops safely at >= 2.4m)
      const desiredStep = Math.min(2, Math.floor(next.elapsedInModeSec / 2.2));
      if (desiredStep > next.approachStep) {
        next.approachStep = desiredStep;
        const dx = input.playerX - next.x;
        const dz = input.playerZ - next.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 3.0) {
          const jump = Math.min(1.85, dist - 2.45);
          const candX = next.x + (dx / dist) * jump;
          const candZ = next.z + (dz / dist) * jump;
          if (hasLineOfSight2D(input.playerX, input.playerZ, candX, candZ, wallColliders)) {
            next.x = candX;
            next.z = candZ;
            justFlickerStepped = true;
          }
        }
      }

      // Brief flicker opacity stutter on blink
      const stepWindow = next.elapsedInModeSec % 2.2;
      next.opacity = stepWindow < 0.14 && next.approachStep > 0 ? 0.25 : 0.96;

      const dist = Math.hypot(next.x - input.playerX, next.z - input.playerZ);
      if (
        allowPursuitEscalation &&
        (next.staredAtSec >= GHOST_CONFIG.starePursuitThresholdSec ||
          (isPlayerSprinting && dist < GHOST_CONFIG.sprintProvokeDist) ||
          (floorNumber >= 4 && next.approachStep >= 2 && next.elapsedInModeSec >= 4.4))
      ) {
        enterPursuingState(next, input.playerX, input.playerZ, floorNumber);
      } else if (
        dist < GHOST_CONFIG.closeSpookDist ||
        next.timerSec <= 0 ||
        next.staredAtSec >= GHOST_CONFIG.starePursuitThresholdSec
      ) {
        enterRetreatingState(next);
      }
    }
  } else if (next.mode === 'pursuing') {
    if (isPlayerHidden) {
      if (input.targetWardrobe) {
        // Player dove into a wardrobe mid-pursuit -> ghost stalks directly to the wardrobe door!
        next.mode = 'wardrobe_stalk';
        next.anchorId = null;
        next.peekAmount = 1;
        next.opacity = 0.98;
        next.timerSec = GHOST_CONFIG.wardrobeStalkTimeoutSec;
        next.elapsedInModeSec = 0;
        next.wardrobeSniffSec = 0;
        next.unheldBreathSec = 0;
        next.stalkWardrobe = { ...input.targetWardrobe };
        next.stalkWardrobeId = input.targetWardrobe.id ?? input.hidingWardrobeId ?? null;
      } else {
        enterRetreatingState(next);
      }
    } else {
      next.peekAmount = 1;
      next.opacity = 0.98;
      next.timerSec -= dt;

      const pursuitSpeed =
        floorNumber >= 4 ? GHOST_CONFIG.pursuitHighFloorSpeedMps : GHOST_CONFIG.pursuitSpeedMps;
      const step = moveGhostTowardTarget(
        next.x,
        next.z,
        input.playerX,
        input.playerZ,
        pursuitSpeed,
        dt,
        allColliders,
        input
      );
      next.x = step.x;
      next.z = step.z;
      next.yaw = step.moved ? step.yaw : Math.atan2(input.playerX - next.x, input.playerZ - next.z);

      if (!applyGhostDoorMoveState(next, step, dt, input)) {
        enterRetreatingState(next);
      } else {
        requestDoorOpenId = step.requestDoorOpenId;
        const cdx = next.x - input.playerX;
        const cdz = next.z - input.playerZ;
        const dist = Math.sqrt(cdx * cdx + cdz * cdz);
        if (dist < GHOST_CONFIG.catchDist) {
          justCaughtPlayer = true;
          enterRetreatingState(next);
          requestDoorOpenId = null;
        } else if (next.timerSec <= 0) {
          enterRetreatingState(next);
          requestDoorOpenId = null;
        }
      }
    }
  } else if (next.mode === 'wardrobe_stalk') {
    const targetW = input.targetWardrobe ?? next.stalkWardrobe;
    if (!targetW) {
      enterRetreatingState(next);
    } else if (!isPlayerHidden) {
      // Player stepped out of the wardrobe while ghost was stalking it -> resume immediate pursuit!
      enterPursuingState(next, input.playerX, input.playerZ, floorNumber);
      next.timerSec = Math.max(6.0, next.timerSec);
    } else {
      const existingW = next.stalkWardrobe;
      if (
        !existingW ||
        existingW.id !== targetW.id ||
        existingW.interactX !== targetW.interactX ||
        existingW.interactZ !== targetW.interactZ ||
        existingW.insideX !== targetW.insideX ||
        existingW.insideZ !== targetW.insideZ
      ) {
        next.stalkWardrobe = { ...targetW };
      }
      next.peekAmount = 1;
      next.opacity = 0.98;
      next.timerSec -= dt;

      const fdx = targetW.interactX - next.x;
      const fdz = targetW.interactZ - next.z;
      const distToFront = Math.sqrt(fdx * fdx + fdz * fdz);
      if (next.wardrobeSniffSec === 0 && distToFront > GHOST_CONFIG.wardrobeStalkArriveDist) {
        const step = moveGhostTowardTarget(
          next.x,
          next.z,
          targetW.interactX,
          targetW.interactZ,
          GHOST_CONFIG.wardrobeStalkApproachSpeedMps,
          dt,
          allColliders,
          input
        );
        next.x = step.x;
        next.z = step.z;
        const doorStateOk = applyGhostDoorMoveState(next, step, dt, input);
        requestDoorOpenId = doorStateOk ? step.requestDoorOpenId : null;
        const pdx = targetW.interactX - next.x;
        const pdz = targetW.interactZ - next.z;
        const postDist = Math.sqrt(pdx * pdx + pdz * pdz);
        if (postDist <= GHOST_CONFIG.wardrobeStalkArriveDist) {
          next.yaw = Math.atan2(targetW.insideX - next.x, targetW.insideZ - next.z);
        } else {
          next.yaw = step.moved
            ? step.yaw
            : Math.atan2(targetW.interactX - next.x, targetW.interactZ - next.z);
        }

        if (!doorStateOk || next.timerSec <= 0) {
          enterRetreatingState(next);
          requestDoorOpenId = null;
        }
      } else {
        // Arrived in front of slatted wardrobe doors -> sniff for 2.5s; fail if !isHoldingBreath > 0.45s
        next.waitingDoorId = null;
        advanceGhostDoorHold(next, dt, input);
        next.yaw = Math.atan2(targetW.insideX - next.x, targetW.insideZ - next.z);
        next.wardrobeSniffSec = round4(next.wardrobeSniffSec + dt);
        if (!isHoldingBreath) {
          next.unheldBreathSec = round4(next.unheldBreathSec + dt);
        }

        if (next.unheldBreathSec > GHOST_CONFIG.wardrobeBreathFailSec) {
          justBreachedWardrobe = true;
          enterRetreatingState(next);
        } else if (next.wardrobeSniffSec >= GHOST_CONFIG.wardrobeSniffDurationSec) {
          enterRetreatingState(next);
        }
      }
    }
  } else if (next.mode === 'retreating') {
    // Instant hard-cut blink vanish: stay completely invisible at 0 opacity without sliding back
    next.timerSec -= dt;
    next.opacity = 0;
    next.peekAmount = 0;
    if (next.timerSec <= 1e-6) {
      next.mode = 'hidden';
      next.opacity = 0;
      next.peekAmount = 0;
      next.staredAtSec = 0;
      next.wasLitByBeam = false;
      next.beamSnapPulse = 0;
      next.beamLitAccumSec = 0;
      next.wardrobeSniffSec = 0;
      next.unheldBreathSec = 0;
      next.stalkWardrobe = null;
      next.stalkWardrobeId = null;
      clearGhostDoorState(next);
      const span = GHOST_CONFIG.cooldownMaxSec - GHOST_CONFIG.cooldownMinSec;
      next.timerSec = GHOST_CONFIG.cooldownMinSec + rng() * span;
      next.elapsedInModeSec = 0;
    }
  }

  const justBlinkVanished =
    wasVisibleBeforeStep &&
    next.mode === 'retreating' &&
    !justCaughtPlayer &&
    !justBreachedWardrobe;

  const toX = next.x - input.playerX;
  const toZ = next.z - input.playerZ;
  const rawDistance = Math.sqrt(toX * toX + toZ * toZ);

  let gazeIntensity = 0;
  let distanceToPlayer = rawDistance;
  let beamHitIntensity = 0;
  let inBeam = false;

  if (!isPlayerHidden && next.opacity >= 0.14 && rawDistance >= 0.1 && rawDistance <= 15.5) {
    const fwdX = -Math.sin(input.playerYaw);
    const fwdZ = -Math.cos(input.playerYaw);
    const alignedDot = (fwdX * toX + fwdZ * toZ) / rawDistance;

    const canGaze = rawDistance <= GHOST_CONFIG.maxGazeDist && alignedDot >= 0.68;
    const canBeam =
      flashEffectiveOn &&
      next.opacity >= 0.16 &&
      rawDistance >= 0.12 &&
      alignedDot >= 0.84;

    if (canGaze || canBeam) {
      if (hasLineOfSight2D(input.playerX, input.playerZ, next.x, next.z, wallColliders)) {
        const opacityBoost = Math.min(1, next.opacity * 1.15);
        if (canGaze) {
          const angleFocus = Math.max(0, Math.min(1, (alignedDot - 0.68) / 0.28));
          const distFactor = Math.max(0, Math.min(1, 1 - (rawDistance - 2.0) / 10.5));
          const visibilityMult = flashEffectiveOn ? 1.0 : rawDistance < 5.5 ? 0.84 : 0.48;
          const rawGaze =
            angleFocus * (0.42 + distFactor * 0.72) * opacityBoost * visibilityMult;
          gazeIntensity = round4(Math.max(0, Math.min(1, rawGaze)));
          distanceToPlayer = round3(rawDistance);
        }
        if (canBeam) {
          const coneFocus = Math.max(0, Math.min(1, (alignedDot - 0.84) / 0.14));
          const rangeFalloff = Math.max(0, Math.min(1, 1 - (rawDistance - 1.5) / 14.0));
          const rawBeam = Math.max(
            0,
            Math.min(1, coneFocus * (0.35 + rangeFalloff * 0.65) * opacityBoost)
          );
          beamHitIntensity = round4(rawBeam);
          inBeam = rawBeam >= 0.34;
        }
      }
    }
  }

  next.beamSnapCooldownSec = Math.max(0, next.beamSnapCooldownSec - dt);
  next.beamSnapPulse = Math.max(0, next.beamSnapPulse - dt * 1.45);

  let justLitSnap = false;
  if (!isPlayerHidden && next.mode !== 'hidden' && inBeam && !next.wasLitByBeam && next.beamSnapCooldownSec <= 0) {
    justLitSnap = true;
    next.beamSnapPulse = 1.0;
    next.beamSnapCooldownSec = 3.2;
    // Immediately snap ghost body yaw straight toward the player's light source
    next.yaw = Math.atan2(input.playerX - next.x, input.playerZ - next.z);
  }
  next.wasLitByBeam = !isPlayerHidden && next.mode !== 'hidden' && inBeam;

  // Flashlight pursuit buffer: requires continuous illumination >= beamPursuitHoldSec (1.25s) on 2F+
  const inActiveBeam =
    !isPlayerHidden &&
    !justManifested &&
    (next.mode === 'corner_peek' || next.mode === 'flicker_approach') &&
    inBeam;
  if (inActiveBeam) {
    next.beamLitAccumSec = round4(next.beamLitAccumSec + dt);
    if (allowPursuitEscalation && next.beamLitAccumSec >= GHOST_CONFIG.beamPursuitHoldSec) {
      enterPursuingState(next, input.playerX, input.playerZ, floorNumber);
    }
  } else {
    next.beamLitAccumSec = round4(Math.max(0, next.beamLitAccumSec - dt * 2.0));
  }

  if (gazeIntensity > 0.22) {
    next.staredAtSec += dt;
  }

  return {
    state: next,
    gazeIntensity,
    beamHitIntensity,
    distanceToPlayer,
    justManifested,
    justFlickerStepped,
    justLitSnap,
    justBlinkVanished,
    justCaughtPlayer,
    justBreachedWardrobe,
    requestDoorOpenId,
    ghostDoorHoldId: next.doorHoldId ?? null,
  };
}
