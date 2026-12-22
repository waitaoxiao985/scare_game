/**
 * @module buildingLayouts
 * Grid compiler & dynamic door/furniture collider builder for all 7 floors (Dept 2 — Core Gameplay).
 * Pure TypeScript (zero React / Three.js deps). Static 11x11 floor grids live in `floorBlueprints.ts`.
 */
import {
  FLOOR_HEIGHT,
  PLAYER_RADIUS,
  WALL_THICKNESS,
  type Aabb2D,
  type FloorZoneId,
  type MeterBoxSpec,
  type WallSegmentSpec,
} from './floorLayout';
import type { BatteryPickupSpec } from './batteryEngine';
import type { GhostCornerAnchor } from './ghostEngine';
import type { ResidentDoorAnchor } from '../data/storyClues';
import {
  appendDoorLeafAabbs,
  buildDoorLeafAabbs,
  computeDoorGap,
  type DoorLeafGeometry,
} from './doorGeometry';
import {
  FLOOR_BLUEPRINTS,
  type BreakerBlueprint,
  type DoorBlueprint,
  type FloorBlueprint,
} from './floorBlueprints';
import {
  getCachedFloorFurnitureColliders,
  getFloorFurniturePlacements,
} from './floorFurnitureLayout';

export const CELL_SIZE = 3.2;
export const GRID_COLS = 11;
export const GRID_ROWS = 11;
export const DOOR_WIDTH = 1.24;
export const DOOR_HEIGHT = 2.38;
/** Stairwell fire-door aperture height — matches the persistent rig's 2.18m outer frame. */
export const STAIR_DOOR_HEIGHT = 2.18;
/** Clear inner width of the stair annex bay (matches the stair assembly's side fade planes). */
export const STAIR_BAY_WIDTH = 3.1;
/** Depth of the annex bay behind the stairwell fire door. */
export const STAIR_BAY_DEPTH = 6.0;
/** Stair-foot barricade band, measured from the door plane into the bay (+ direction). */
export const STAIR_BARRIER_NEAR = 1.3;
export const STAIR_BARRIER_FAR = 1.46;
/** Player stand depth inside the bay (facing the closed fire door). */
export const STAIR_INSIDE_DEPTH = 0.86;
/** Player stand depth outside the bay after pushing the door open. */
export const STAIR_OUTSIDE_DEPTH = -0.92;
/** Fire-door leaf geometry matches createFireDoorTransitionRig (1.0 m leaf, ±0.5 m jambs). */
export const STAIR_DOOR_LEAF_WIDTH = 1.0;
export const STAIR_DOOR_CLEAR_WIDTH = 1.0;
export const STAIR_DOOR_OPEN_ANGLE = -1.62;
/** 1F 单元入口门完全推开角度（正角 = 朝 local -Z = 向南门外摆；配合 doorSwingSignAwayFrom 双向摆开）。 */
export const ENTRANCE_DOOR_OPEN_ANGLE = 1.62;
/** 1F 单元门外封闭小门廊宽度 / 深度 / 门外防穿出拦挡带（以门洞中心向南 +Z 计量）。 */
export const ENTRANCE_BAY_WIDTH = 3.1;
export const ENTRANCE_BAY_DEPTH = 2.8;
export const ENTRANCE_BARRIER_NEAR = 1.55;
export const ENTRANCE_BARRIER_FAR = 1.72;

const ANNEX_VECTORS: Record<CardinalDir, [number, number]> = {
  N: [0, -1],
  S: [0, 1],
  E: [1, 0],
  W: [-1, 0],
};

export type SlabMaterialKind =
  | 'corridor_terrazzo'
  | 'room_wood'
  | 'room_tile'
  | 'room_concrete'
  | 'room_burnt'
  | 'rooftop_deck';

export type RoomArchetype =
  | 'duty_office'
  | 'living_room'
  | 'kitchen'
  | 'bathroom'
  | 'electrical'
  | 'storage'
  | 'mourning_hall'
  | 'bedroom'
  | 'room_404'
  | 'rooftop_pump';

export type CardinalDir = 'N' | 'S' | 'E' | 'W';

export interface CompiledSlabSpec {
  id: string;
  col: number;
  row: number;
  centerX: number;
  centerZ: number;
  width: number;
  depth: number;
  material: SlabMaterialKind;
  isRoom: boolean;
  roomKey: string | null;
  hasCeiling: boolean;
}

export interface CompiledWallSpec extends WallSegmentSpec {
  height: number;
  yOffset: number;
  isParapet: boolean;
  isRoomWall: boolean;
  isLintel: boolean;
  /** Optional custom material tint for interior room walls */
  wallTheme: 'corridor' | 'plaster' | 'tile' | 'concrete' | 'burnt' | 'parapet';
}

export interface CompiledDoorSpec {
  id: string;
  label: string;
  plaqueCode: string;
  roomKey: string;
  /** Center of the doorway in world space */
  x: number;
  z: number;
  /** Orientation of wall containing the door ('horizontal' runs along X, 'vertical' runs along Z) */
  orientation: 'horizontal' | 'vertical';
  /** Base rotation Y of door assembly so +Z points toward corridor/outside */
  rotY: number;
  /** Swing angle when open (radians) */
  openAngle: number;
  /** Whether this door is heavy green iron (electrical/404/stairwell) vs 1999 painted wood */
  isIron: boolean;
  /** Optional key required to unlock before opening */
  lockedByKeyId: string | null;
  requiredKeyLabel: string | null;
  /** Whether this is the iconic 404 room entrance */
  isDoor404?: boolean;
  /** Dynamic closed-door AABB collider (omitted from active collision when opened) */
  closedCollider: Aabb2D;
  /** Interaction center */
  interactX: number;
  interactZ: number;
}

export interface CompiledKeySpec {
  id: string;
  label: string;
  description: string;
  roomKey: string;
  x: number;
  y: number;
  z: number;
}

export interface CompiledBreakerSpec {
  id: string;
  label: string;
  roomKey: string;
  x: number;
  y: number;
  z: number;
  rotY: number;
  interactX: number;
  interactZ: number;
  /** Chain role: 'sub' must be pulled before 'main' (4F v5.0 先副后主). Legacy single breakers are 'main'. */
  role: 'sub' | 'main';
  /** Id of the breaker that must already be pulled before this one may be pulled (null = no prerequisite). */
  requiresBreakerId: string | null;
}

export interface CompiledWardrobeSpec {
  id: string;
  label: string;
  roomKey: string;
  /** Center of wardrobe base on floor */
  x: number;
  z: number;
  /** Rotation Y where local +Z is the front slatted doors facing into the room */
  rotY: number;
  /** Camera position when hiding inside */
  insideX: number;
  insideZ: number;
  /** Base yaw looking out through the slatted doors */
  peekYaw: number;
  /** Interact point directly in front of the wardrobe */
  interactX: number;
  interactZ: number;
  /** Solid collider when player is NOT hiding inside */
  collider: Aabb2D;
}

export interface CompiledSignSpec {
  id: string;
  kind: 'directional' | 'exit_lightbox' | 'floor_stencil' | 'room_plaque';
  text: string;
  subtext?: string;
  x: number;
  y: number;
  z: number;
  rotY: number;
}

export interface CompiledLampSpec {
  id: string;
  x: number;
  z: number;
  isRoom: boolean;
  isStairwell: boolean;
}

/**
 * A real, walk-in stairwell annex attached to the floor's 'X' cell. The fire door at the
 * annex mouth is a persistent scene prop (constant-closed); the bay behind it holds the
 * concrete stair flight. All pose fields are precomputed so the transition cinematic can
 * terminate exactly at the door instead of teleporting to the generic spawn point.
 */
export interface CompiledStairwellSpec {
  col: number;
  row: number;
  /** Unit vector from the stairwell cell into the annex bay (cardinal axis). */
  dirX: number;
  dirZ: number;
  /** Assembly/door-rig yaw: local +Z faces the stairwell cell, local −Z runs into the bay. */
  rotY: number;
  /** Center of the doorway plane on the cell edge. */
  doorX: number;
  doorZ: number;
  /** Collider of the constant-closed leaf (removed while the leaf is open). */
  doorCollider: Aabb2D;
  /** Camera/player stand point inside the bay, facing the closed door. */
  insideX: number;
  insideZ: number;
  /** Player stand point outside the doorway after stepping through. */
  outsideX: number;
  outsideZ: number;
  /** Camera yaw looking at the door from inside the bay. */
  faceYaw: number;
  /** Camera yaw after exiting into the corridor on this floor. */
  exitYaw: number;
  /** Axis-aligned footprint of the bay (for clamps / validation). */
  bayCenterX: number;
  bayCenterZ: number;
  bayWidth: number;
  bayDepth: number;
  label: string;
}

export interface CompiledEntranceDoorSpec {
  x: number;
  z: number;
  /** Front (+Z) faces the foyer interior. */
  rotY: number;
  doorCollider: Aabb2D;
  /** Unit vector pointing from the doorway out into the exterior stoop bay. */
  dirX: number;
  dirZ: number;
  /** Axis-aligned footprint of the exterior vestibule bay (for clamps / validation). */
  bayCenterX: number;
  bayCenterZ: number;
  bayWidth: number;
  bayDepth: number;
}

export interface SpecialDoorAngles {
  /** Current stairwell fire-door leaf angle (radians). */
  stair?: number;
  /** Current 1F unit entrance leaf angle (radians). */
  entrance?: number;
  /** Current meter-box cabinet door angles keyed by meter id (radians). */
  meters?: Readonly<Record<string, number>>;
  /**
   * Meter-box hinge side keyed by meter id. `true` mirrors the cabinet door onto
   * the right jamb so the leaf swings toward the side away from whoever opened it.
   */
  meterMirrors?: Readonly<Record<string, boolean>>;
}

/** Local-frame pose of a world point relative to a stairwell doorway. */
export function stairwellLocal(
  sw: CompiledStairwellSpec,
  x: number,
  z: number
): { depth: number; lateral: number } {
  const dx = x - sw.doorX;
  const dz = z - sw.doorZ;
  return {
    depth: dx * sw.dirX + dz * sw.dirZ,
    lateral: dx * -sw.dirZ + dz * sw.dirX,
  };
}

/** True while the player stands inside the annex bay near the stair foot. */
export function isInsideStairwellBay(
  sw: CompiledStairwellSpec,
  x: number,
  z: number
): boolean {
  const { depth, lateral } = stairwellLocal(sw, x, z);
  return depth > 0.42 && depth < 1.15 && Math.abs(lateral) < 1.45;
}

/** True while the player stands inside the 1F unit entrance stoop/vestibule bay (past the doorway). */
export function isInsideEntranceBay(
  ent: CompiledEntranceDoorSpec,
  x: number,
  z: number
): boolean {
  const dx = x - ent.x;
  const dz = z - ent.z;
  const depth = dx * ent.dirX + dz * ent.dirZ;
  const lateral = dx * -ent.dirZ + dz * ent.dirX;
  return depth > 0.35 && depth < ENTRANCE_BAY_DEPTH && Math.abs(lateral) < ent.bayWidth * 0.5;
}

export interface CompiledRoomInfo {
  key: string;
  code: string;
  name: string;
  archetype: RoomArchetype;
  floorMaterial: SlabMaterialKind;
  wallTheme: CompiledWallSpec['wallTheme'];
  cells: readonly { col: number; row: number; x: number; z: number }[];
  centerX: number;
  centerZ: number;
  /** Placement point for the archetype's main furniture collider. */
  furnitureAnchorX: number;
  furnitureAnchorZ: number;
}

export interface CompiledFloorData {
  floorNumber: number;
  topologyTitle: string;
  topologySubtitle: string;
  openSky: boolean;
  hasCourtyard: boolean;
  spawn: { x: number; z: number; yaw: number; pitch: number };
  stairExit: {
    x: number;
    z: number;
    col: number;
    row: number;
    label: string;
    rotY: number;
  };
  /** Real stairwell annex behind the constant-closed fire door (built for every floor). */
  stairwell: CompiledStairwellSpec;
  /** Diegetic unit entrance door behind the 1F foyer spawn (null on upper floors). */
  entranceDoor: CompiledEntranceDoorSpec | null;
  rooms: readonly CompiledRoomInfo[];
  slabs: readonly CompiledSlabSpec[];
  walls: readonly CompiledWallSpec[];
  staticWallColliders: readonly Aabb2D[];
  doors: readonly CompiledDoorSpec[];
  keys: readonly CompiledKeySpec[];
  /**
   * Legacy single-breaker view: the LAST breaker of the chain (the main breaker that unlocks the
   * stairwell). Floors without any breaker keep `null`.
   */
  breaker: CompiledBreakerSpec | null;
  /** Full ordered breaker chain (先副后主). Empty on floors without breakers; length 1 on legacy floors. */
  breakers: readonly CompiledBreakerSpec[];
  meters: readonly MeterBoxSpec[];
  wardrobes: readonly CompiledWardrobeSpec[];
  batteries: readonly BatteryPickupSpec[];
  storyNotePos: { x: number; z: number; roomLabel: string } | null;
  residentDoors: readonly ResidentDoorAnchor[];
  signs: readonly CompiledSignSpec[];
  lamps: readonly CompiledLampSpec[];
  ghostAnchors: readonly GhostCornerAnchor[];
  courtyardCells: readonly { col: number; row: number; x: number; z: number }[];
  /** Grid lookup for fast room/corridor naming & BFS validation */
  gridCols: number;
  gridRows: number;
  grid: readonly string[];
  cellNames: Record<string, string>;
}

// ---------- Coordinate & Wall-Mounting Helpers ----------

function round3(value: number): number {
  const r = Math.round(value * 1000) / 1000;
  return r === 0 ? 0 : r;
}

export function cellToWorld(
  col: number,
  row: number,
  cols = GRID_COLS,
  rows = GRID_ROWS
): { x: number; z: number } {
  return {
    x: round3((col - (cols - 1) / 2) * CELL_SIZE),
    z: round3((row - (rows - 1) / 2) * CELL_SIZE),
  };
}

export function worldToCell(
  x: number,
  z: number,
  cols = GRID_COLS,
  rows = GRID_ROWS
): { col: number; row: number } {
  const col = Math.round(x / CELL_SIZE + (cols - 1) / 2);
  const row = Math.round(z / CELL_SIZE + (rows - 1) / 2);
  return {
    col: col < 0 ? 0 : col >= cols ? cols - 1 : col,
    row: row < 0 ? 0 : row >= rows ? rows - 1 : row,
  };
}

function isWalkableChar(ch: string | undefined): boolean {
  return Boolean(ch && ch !== '#' && ch !== ' ' && ch !== 'V');
}

function isRoomChar(ch: string | undefined): boolean {
  return Boolean(ch && ch >= 'A' && ch <= 'Z' && ch !== 'S' && ch !== 'X' && ch !== 'V');
}

function mountOnCellWall(
  col: number,
  row: number,
  wall: CardinalDir,
  wallInset = 0.14,
  interactDist = 0.78,
  cols = GRID_COLS,
  rows = GRID_ROWS
): { x: number; z: number; rotY: number; interactX: number; interactZ: number } {
  const c = cellToWorld(col, row, cols, rows);
  const half = CELL_SIZE / 2;
  if (wall === 'N') {
    return {
      x: c.x,
      z: round3(c.z - half + wallInset),
      rotY: 0,
      interactX: c.x,
      interactZ: round3(c.z - half + interactDist),
    };
  }
  if (wall === 'S') {
    return {
      x: c.x,
      z: round3(c.z + half - wallInset),
      rotY: Math.PI,
      interactX: c.x,
      interactZ: round3(c.z + half - interactDist),
    };
  }
  if (wall === 'W') {
    return {
      x: round3(c.x - half + wallInset),
      z: c.z,
      rotY: Math.PI / 2,
      interactX: round3(c.x - half + interactDist),
      interactZ: c.z,
    };
  }
  return {
    x: round3(c.x + half - wallInset),
    z: c.z,
    rotY: -Math.PI / 2,
    interactX: round3(c.x + half - interactDist),
    interactZ: c.z,
  };
}

// ---------- Compiler Engine ----------

const compiledCache = new Map<number, CompiledFloorData>();

function makeEdgeWall(
  id: string,
  x1: number,
  z1: number,
  x2: number,
  z2: number,
  height: number,
  yOffset: number,
  isParapet: boolean,
  isRoomWall: boolean,
  isLintel: boolean,
  wallTheme: CompiledWallSpec['wallTheme']
): CompiledWallSpec {
  return {
    id,
    x1: round3(x1),
    z1: round3(z1),
    x2: round3(x2),
    z2: round3(z2),
    thickness: WALL_THICKNESS,
    height,
    yOffset,
    isParapet,
    isRoomWall,
    isLintel,
    wallTheme,
  };
}

function wallSpecToAabb(w: CompiledWallSpec): Aabb2D {
  const halfT = (w.thickness ?? WALL_THICKNESS) * 0.5;
  const minX = (w.x1 < w.x2 ? w.x1 : w.x2) - halfT;
  const maxX = (w.x1 > w.x2 ? w.x1 : w.x2) + halfT;
  const minZ = (w.z1 < w.z2 ? w.z1 : w.z2) - halfT;
  const maxZ = (w.z1 > w.z2 ? w.z1 : w.z2) + halfT;
  return {
    id: w.id,
    minX: round3(minX),
    maxX: round3(maxX),
    minZ: round3(minZ),
    maxZ: round3(maxZ),
  };
}

function doorKey(c1: number, r1: number, c2: number, r2: number): string {
  return c1 < c2 || (c1 === c2 && r1 < r2)
    ? `${c1},${r1}|${c2},${r2}`
    : `${c2},${r2}|${c1},${r1}`;
}

export function compileFloorLayout(floorNumber: number): CompiledFloorData {
  const clamped = Math.max(1, Math.min(7, Math.round(floorNumber)));
  const cached = compiledCache.get(clamped);
  if (cached) return cached;

  const bp = FLOOR_BLUEPRINTS[clamped - 1];
  const gridRows = bp.grid.length;
  const gridCols = gridRows > 0 ? bp.grid[0].length : GRID_COLS;
  const openSky = Boolean(bp.openSky);
  const slabs: CompiledSlabSpec[] = [];
  const walls: CompiledWallSpec[] = [];
  const staticWallColliders: Aabb2D[] = [];
  const doors: CompiledDoorSpec[] = [];
  const lamps: CompiledLampSpec[] = [];
  const courtyardCells: { col: number; row: number; x: number; z: number }[] = [];
  const cellNames: Record<string, string> = {};

  const doorLookup = new Map<string, DoorBlueprint>();
  for (const d of bp.doors) {
    doorLookup.set(doorKey(d.from[0], d.from[1], d.to[0], d.to[1]), d);
  }

  let spawnCell = { col: 5, row: 9 };
  let stairCell = { col: 8, row: 2 };
  const roomCellMap = new Map<string, { col: number; row: number; x: number; z: number }[]>();

  const gridChar = (c: number, r: number): string => {
    if (r < 0 || r >= gridRows || c < 0 || c >= gridCols) return '#';
    return bp.grid[r][c] ?? '#';
  };

  // 1. Scan cells -> Slabs, Spawn, Stairwell, Courtyards, Room cell lists
  for (let r = 0; r < gridRows; r++) {
    for (let c = 0; c < gridCols; c++) {
      const ch = gridChar(c, r);
      const { x, z } = cellToWorld(c, r, gridCols, gridRows);

      if (ch === 'V') {
        courtyardCells.push({ col: c, row: r, x, z });
        continue;
      }
      if (!isWalkableChar(ch)) continue;

      if (ch === 'S') spawnCell = { col: c, row: r };
      if (ch === 'X') stairCell = { col: c, row: r };

      const inRoom = isRoomChar(ch);
      const roomBp = inRoom ? bp.rooms[ch] : undefined;

      const mat: SlabMaterialKind = inRoom && roomBp
        ? roomBp.floorMaterial
        : openSky
          ? 'rooftop_deck'
          : 'corridor_terrazzo';

      slabs.push({
        id: `slab-f${clamped}-${c}-${r}`,
        col: c,
        row: r,
        centerX: x,
        centerZ: z,
        width: CELL_SIZE,
        depth: CELL_SIZE,
        material: mat,
        isRoom: inRoom,
        roomKey: inRoom ? ch : null,
        // Rooftop rooms still have roofs; open rooftop deck does not
        hasCeiling: inRoom ? true : !openSky,
      });

      if (inRoom && roomBp) {
        cellNames[`${c},${r}`] = `${clamped}F · ${roomBp.name}`;
        const list = roomCellMap.get(ch) ?? [];
        list.push({ col: c, row: r, x, z });
        roomCellMap.set(ch, list);
      } else {
        cellNames[`${c},${r}`] = bp.corridorNames(c, r);
      }

      // Distribute visual corridor/room ceiling lamps cleanly on checkerboard & hubs
      if ((!openSky || inRoom) && (ch === 'S' || ch === 'X' || (c + r) % 2 === 0)) {
        lamps.push({
          id: `lamp-f${clamped}-${c}-${r}`,
          x,
          z,
          isRoom: inRoom,
          isStairwell: ch === 'X',
        });
      }
    }
  }

  // 2. Build Walls & Doorway Openings (deduplicated per edge via integer key)
  const emittedEdges = new Set<number>();
  const half = CELL_SIZE / 2;

  /** Cuts a plain doorway (2 jambs + lintel) into one cell edge — used by the stairwell fire door and the 1F entrance. */
  const cutDoorway = (
    idPrefix: string,
    isHorizontal: boolean,
    x1: number,
    x2: number,
    z1: number,
    z2: number,
    doorHeight: number,
    theme: CompiledWallSpec['wallTheme']
  ): { walls: CompiledWallSpec[]; colliders: Aabb2D[] } => {
    const jambLen = (CELL_SIZE - DOOR_WIDTH) / 2;
    const outWalls: CompiledWallSpec[] = [];
    const outColliders: Aabb2D[] = [];
    if (isHorizontal) {
      const midZ = (z1 + z2) / 2;
      const left = makeEdgeWall(`${idPrefix}-l`, x1, midZ, x1 + jambLen, midZ, FLOOR_HEIGHT, 0, false, true, false, theme);
      const right = makeEdgeWall(`${idPrefix}-r`, x2 - jambLen, midZ, x2, midZ, FLOOR_HEIGHT, 0, false, true, false, theme);
      const lintel = makeEdgeWall(`${idPrefix}-lintel`, x1 + jambLen, midZ, x2 - jambLen, midZ, FLOOR_HEIGHT - doorHeight, doorHeight, false, true, true, theme);
      outWalls.push(left, right, lintel);
      outColliders.push(wallSpecToAabb(left), wallSpecToAabb(right));
    } else {
      const midX = (x1 + x2) / 2;
      const top = makeEdgeWall(`${idPrefix}-t`, midX, z1, midX, z1 + jambLen, FLOOR_HEIGHT, 0, false, true, false, theme);
      const bot = makeEdgeWall(`${idPrefix}-b`, midX, z2 - jambLen, midX, z2, FLOOR_HEIGHT, 0, false, true, false, theme);
      const lintel = makeEdgeWall(`${idPrefix}-lintel`, midX, z1 + jambLen, midX, z2 - jambLen, FLOOR_HEIGHT - doorHeight, doorHeight, false, true, true, theme);
      outWalls.push(top, bot, lintel);
      outColliders.push(wallSpecToAabb(top), wallSpecToAabb(bot));
    }
    return { walls: outWalls, colliders: outColliders };
  };

  const processEdge = (c1: number, r1: number, c2: number, r2: number) => {
    const firstOrder = c1 < c2 || (c1 === c2 && r1 < r2);
    const aC = (firstOrder ? c1 : c2) + 1;
    const aR = (firstOrder ? r1 : r2) + 1;
    const bC = (firstOrder ? c2 : c1) + 1;
    const bR = (firstOrder ? r2 : r1) + 1;
    const edgeIntKey = (aC << 15) | (aR << 10) | (bC << 5) | bR;
    if (emittedEdges.has(edgeIntKey)) return;
    emittedEdges.add(edgeIntKey);

    const ch1 = gridChar(c1, r1);
    const ch2 = gridChar(c2, r2);
    const w1 = isWalkableChar(ch1);
    const w2 = isWalkableChar(ch2);
    if (!w1 && !w2) return;

    const room1 = isRoomChar(ch1) ? ch1 : null;
    const room2 = isRoomChar(ch2) ? ch2 : null;
    // Same zone walkable neighbors (corridor-corridor or same-room) -> open passage, no wall
    if (w1 && w2 && room1 === room2) return;

    const key = doorKey(c1, r1, c2, r2);

    const p1 = cellToWorld(c1, r1, gridCols, gridRows);
    const p2 = cellToWorld(c2, r2, gridCols, gridRows);
    const isHorizontal = c1 === c2; // wall runs along X (between row r1 and r2)
    const edgeMidX = isHorizontal ? p1.x : (p1.x + p2.x) / 2;
    const edgeMidZ = isHorizontal ? (p1.z + p2.z) / 2 : p1.z;

    const x1 = isHorizontal ? edgeMidX - half : edgeMidX;
    const x2 = isHorizontal ? edgeMidX + half : edgeMidX;
    const z1 = isHorizontal ? edgeMidZ : edgeMidZ - half;
    const z2 = isHorizontal ? edgeMidZ : edgeMidZ + half;

    // Real stairwell annex: the 'X' cell's annex edge gets a fire-door aperture instead of a
    // solid wall. The bay itself (slab / side walls / barricade) is built after this loop.
    const stairDoorEdge = (() => {
      if (ch1 !== 'X' && ch2 !== 'X') return false;
      const sc = ch1 === 'X' ? c1 : c2;
      const sr = ch1 === 'X' ? r1 : r2;
      if (sc !== stairCell.col || sr !== stairCell.row) return false;
      const [ax, az] = ANNEX_VECTORS[bp.stairAnnex];
      const oc = ch1 === 'X' ? c2 : c1;
      const or = ch1 === 'X' ? r2 : r1;
      return oc === sc + ax && or === sr + az;
    })();
    if (stairDoorEdge) {
      const parts = cutDoorway(
        `wall-f${clamped}-stair`,
        isHorizontal,
        x1,
        x2,
        z1,
        z2,
        STAIR_DOOR_HEIGHT,
        'concrete'
      );
      walls.push(...parts.walls);
      staticWallColliders.push(...parts.colliders);
      return;
    }

    // 1F unit entrance: cut a real doorway into the foyer spawn cell's exterior wall.
    const entranceEdge =
      Boolean(bp.entranceDoor) &&
      ((ch1 === 'S' &&
        c1 === spawnCell.col &&
        r1 === spawnCell.row &&
        c2 === spawnCell.col &&
        r2 === spawnCell.row + 1) ||
        (ch2 === 'S' &&
          c2 === spawnCell.col &&
          r2 === spawnCell.row &&
          c1 === spawnCell.col &&
          r1 === spawnCell.row + 1));
    if (entranceEdge) {
      const parts = cutDoorway(
        `wall-f${clamped}-entrance`,
        isHorizontal,
        x1,
        x2,
        z1,
        z2,
        STAIR_DOOR_HEIGHT,
        'corridor'
      );
      walls.push(...parts.walls);
      staticWallColliders.push(...parts.colliders);
      return;
    }

    const touchesVoid = ch1 === 'V' || ch2 === 'V';
    const isRoomWall = Boolean(room1 || room2);
    const isParapet = touchesVoid || (openSky && !isRoomWall);
    const wallHeight = isParapet ? 1.12 : FLOOR_HEIGHT;
    const themeRoomKey = room1 ?? room2;
    const wallTheme: CompiledWallSpec['wallTheme'] = isParapet
      ? 'parapet'
      : themeRoomKey && bp.rooms[themeRoomKey]
        ? bp.rooms[themeRoomKey].wallTheme
        : 'corridor';

    const doorBp = doorLookup.get(key);
    if (doorBp && w1 && w2) {
      // Split wall into Left Jamb + Right Jamb + Top Lintel framing a 1.24m x 2.38m doorway!
      const jambLen = (CELL_SIZE - DOOR_WIDTH) / 2; // 0.98m each
      if (isHorizontal) {
        const leftWall = makeEdgeWall(
          `wall-f${clamped}-${key}-l`,
          x1,
          edgeMidZ,
          x1 + jambLen,
          edgeMidZ,
          FLOOR_HEIGHT,
          0,
          false,
          true,
          false,
          wallTheme
        );
        const rightWall = makeEdgeWall(
          `wall-f${clamped}-${key}-r`,
          x2 - jambLen,
          edgeMidZ,
          x2,
          edgeMidZ,
          FLOOR_HEIGHT,
          0,
          false,
          true,
          false,
          wallTheme
        );
        const lintel = makeEdgeWall(
          `wall-f${clamped}-${key}-lintel`,
          x1 + jambLen,
          edgeMidZ,
          x2 - jambLen,
          edgeMidZ,
          FLOOR_HEIGHT - DOOR_HEIGHT,
          DOOR_HEIGHT,
          false,
          true,
          true,
          wallTheme
        );
        walls.push(leftWall, rightWall, lintel);
        staticWallColliders.push(wallSpecToAabb(leftWall), wallSpecToAabb(rightWall));
      } else {
        const topWall = makeEdgeWall(
          `wall-f${clamped}-${key}-t`,
          edgeMidX,
          z1,
          edgeMidX,
          z1 + jambLen,
          FLOOR_HEIGHT,
          0,
          false,
          true,
          false,
          wallTheme
        );
        const botWall = makeEdgeWall(
          `wall-f${clamped}-${key}-b`,
          edgeMidX,
          z2 - jambLen,
          edgeMidX,
          z2,
          FLOOR_HEIGHT,
          0,
          false,
          true,
          false,
          wallTheme
        );
        const lintel = makeEdgeWall(
          `wall-f${clamped}-${key}-lintel`,
          edgeMidX,
          z1 + jambLen,
          edgeMidX,
          z2 - jambLen,
          FLOOR_HEIGHT - DOOR_HEIGHT,
          DOOR_HEIGHT,
          false,
          true,
          true,
          wallTheme
        );
        walls.push(topWall, botWall, lintel);
        staticWallColliders.push(wallSpecToAabb(topWall), wallSpecToAabb(botWall));
      }

      // Determine door facing so front faces the corridor ('from') and door swings into the room ('to')
      const [fc, fr] = doorBp.from;
      const [tc, tr] = doorBp.to;
      let rotY = 0;
      if (isHorizontal) {
        // Corridor is South of room (fr > tr) -> front faces +Z (rotY = 0), swings North (-Z)
        rotY = fr > tr ? 0 : Math.PI;
      } else {
        // Corridor is East of room (fc > tc) -> front faces +X (rotY = Math.PI/2)
        rotY = fc > tc ? Math.PI / 2 : -Math.PI / 2;
      }

      const closedCollider: Aabb2D = isHorizontal
        ? {
            id: `door-col-${doorBp.id}`,
            minX: Number((edgeMidX - DOOR_WIDTH / 2).toFixed(3)),
            maxX: Number((edgeMidX + DOOR_WIDTH / 2).toFixed(3)),
            minZ: Number((edgeMidZ - 0.1).toFixed(3)),
            maxZ: Number((edgeMidZ + 0.1).toFixed(3)),
          }
        : {
            id: `door-col-${doorBp.id}`,
            minX: Number((edgeMidX - 0.1).toFixed(3)),
            maxX: Number((edgeMidX + 0.1).toFixed(3)),
            minZ: Number((edgeMidZ - DOOR_WIDTH / 2).toFixed(3)),
            maxZ: Number((edgeMidZ + DOOR_WIDTH / 2).toFixed(3)),
          };

      doors.push({
        id: doorBp.id,
        label: doorBp.label,
        plaqueCode: doorBp.plaqueCode,
        roomKey: doorBp.roomKey,
        x: Number(edgeMidX.toFixed(3)),
        z: Number(edgeMidZ.toFixed(3)),
        orientation: isHorizontal ? 'horizontal' : 'vertical',
        rotY,
        openAngle: 1.68,
        isIron: Boolean(doorBp.isIron),
        lockedByKeyId: doorBp.lockedByKeyId ?? null,
        requiredKeyLabel: doorBp.requiredKeyLabel ?? null,
        isDoor404: Boolean(doorBp.isDoor404),
        closedCollider,
        interactX: Number(edgeMidX.toFixed(3)),
        interactZ: Number(edgeMidZ.toFixed(3)),
      });
      return;
    }

    // Solid full wall or parapet
    const fullWall = makeEdgeWall(
      `wall-f${clamped}-${key}`,
      x1,
      z1,
      x2,
      z2,
      wallHeight,
      0,
      isParapet,
      isRoomWall,
      false,
      wallTheme
    );
    walls.push(fullWall);
    staticWallColliders.push(wallSpecToAabb(fullWall));
  };

  for (let r = 0; r < gridRows; r++) {
    for (let c = 0; c < gridCols; c++) {
      processEdge(c, r, c, r - 1);
      processEdge(c, r, c, r + 1);
      processEdge(c, r, c - 1, r);
      processEdge(c, r, c + 1, r);
    }
  }

  // 2b. Real stairwell annex bay behind the fire door: walkable concrete slab, enclosing
  // side/end walls, and an invisible stair-foot barricade (the flight itself is blocked).
  const stairWorld = cellToWorld(stairCell.col, stairCell.row, gridCols, gridRows);
  const spawnWorld = cellToWorld(spawnCell.col, spawnCell.row, gridCols, gridRows);
  const [annexX, annexZ] = ANNEX_VECTORS[bp.stairAnnex];
  const stairRotY = Math.atan2(-annexX, -annexZ);
  const stairDoorX = Number((stairWorld.x + annexX * half).toFixed(3));
  const stairDoorZ = Number((stairWorld.z + annexZ * half).toFixed(3));
  const latX = -annexZ;
  const latZ = annexX;
  const halfBay = STAIR_BAY_WIDTH / 2;
  const bayCenterX = Number((stairDoorX + annexX * (STAIR_BAY_DEPTH / 2)).toFixed(3));
  const bayCenterZ = Number((stairDoorZ + annexZ * (STAIR_BAY_DEPTH / 2)).toFixed(3));

  slabs.push({
    id: `slab-f${clamped}-stair-bay`,
    col: stairCell.col,
    row: stairCell.row,
    centerX: bayCenterX,
    centerZ: bayCenterZ,
    width: annexX !== 0 ? STAIR_BAY_DEPTH : STAIR_BAY_WIDTH,
    depth: annexX !== 0 ? STAIR_BAY_WIDTH : STAIR_BAY_DEPTH,
    material: 'room_concrete',
    isRoom: false,
    roomKey: null,
    hasCeiling: true,
  });

  for (const side of [1, -1] as const) {
    const sideX = stairDoorX + latX * halfBay * side;
    const sideZ = stairDoorZ + latZ * halfBay * side;
    const sideWall = makeEdgeWall(
      `wall-f${clamped}-stair-side-${side > 0 ? 'p' : 'n'}`,
      sideX,
      sideZ,
      sideX + annexX * STAIR_BAY_DEPTH,
      sideZ + annexZ * STAIR_BAY_DEPTH,
      FLOOR_HEIGHT,
      0,
      false,
      true,
      false,
      'concrete'
    );
    walls.push(sideWall);
    staticWallColliders.push(wallSpecToAabb(sideWall));
  }
  {
    const endAX = stairDoorX + latX * halfBay + annexX * STAIR_BAY_DEPTH;
    const endAZ = stairDoorZ + latZ * halfBay + annexZ * STAIR_BAY_DEPTH;
    const endBX = stairDoorX - latX * halfBay + annexX * STAIR_BAY_DEPTH;
    const endBZ = stairDoorZ - latZ * halfBay + annexZ * STAIR_BAY_DEPTH;
    const endWall = makeEdgeWall(
      `wall-f${clamped}-stair-end`,
      endAX,
      endAZ,
      endBX,
      endBZ,
      FLOOR_HEIGHT,
      0,
      false,
      true,
      false,
      'concrete'
    );
    walls.push(endWall);
    staticWallColliders.push(wallSpecToAabb(endWall));
  }
  {
    // The painted caution bar sits at ~1.40m; the collider stops the player just shy of it
    // while still leaving the doorway pocket deep enough to trigger the ascent prompt.
    const b1x = stairDoorX + annexX * STAIR_BARRIER_NEAR;
    const b1z = stairDoorZ + annexZ * STAIR_BARRIER_NEAR;
    const b2x = stairDoorX + annexX * STAIR_BARRIER_FAR;
    const b2z = stairDoorZ + annexZ * STAIR_BARRIER_FAR;
    const exX = annexX !== 0 ? 0.06 : halfBay + 0.12;
    const exZ = annexZ !== 0 ? 0.06 : halfBay + 0.12;
    staticWallColliders.push({
      id: `stair-barrier-f${clamped}`,
      minX: Number((Math.min(b1x, b2x) - exX).toFixed(3)),
      maxX: Number((Math.max(b1x, b2x) + exX).toFixed(3)),
      minZ: Number((Math.min(b1z, b2z) - exZ).toFixed(3)),
      maxZ: Number((Math.max(b1z, b2z) + exZ).toFixed(3)),
    });
  }

  // 2c. Real 1F unit entrance vestibule bay: walkable concrete stoop slab, three enclosing
  // concrete walls and an invisible barricade so the player can never walk out into the void.
  if (bp.entranceDoor) {
    const ex = spawnWorld.x;
    const ez = Number((spawnWorld.z + half).toFixed(3));
    const entDirX = 0;
    const entDirZ = 1;
    const entLatX = 1;
    const entLatZ = 0;
    const entHalfBay = ENTRANCE_BAY_WIDTH / 2;
    const entBayCenterX = ex;
    const entBayCenterZ = Number((ez + ENTRANCE_BAY_DEPTH / 2).toFixed(3));

    slabs.push({
      id: `slab-f${clamped}-entrance-bay`,
      col: spawnCell.col,
      row: spawnCell.row,
      centerX: entBayCenterX,
      centerZ: entBayCenterZ,
      width: ENTRANCE_BAY_WIDTH,
      depth: ENTRANCE_BAY_DEPTH,
      material: 'room_concrete',
      isRoom: false,
      roomKey: null,
      hasCeiling: true,
    });

    for (const side of [1, -1] as const) {
      const sideX = ex + entLatX * entHalfBay * side;
      const sideZ = ez + entLatZ * entHalfBay * side;
      const sideWall = makeEdgeWall(
        `wall-f${clamped}-entrance-side-${side > 0 ? 'p' : 'n'}`,
        sideX,
        sideZ,
        sideX + entDirX * ENTRANCE_BAY_DEPTH,
        sideZ + entDirZ * ENTRANCE_BAY_DEPTH,
        FLOOR_HEIGHT,
        0,
        false,
        true,
        false,
        'concrete'
      );
      walls.push(sideWall);
      staticWallColliders.push(wallSpecToAabb(sideWall));
    }
    {
      const endAX = ex + entLatX * entHalfBay + entDirX * ENTRANCE_BAY_DEPTH;
      const endAZ = ez + entLatZ * entHalfBay + entDirZ * ENTRANCE_BAY_DEPTH;
      const endBX = ex - entLatX * entHalfBay + entDirX * ENTRANCE_BAY_DEPTH;
      const endBZ = ez - entLatZ * entHalfBay + entDirZ * ENTRANCE_BAY_DEPTH;
      const endWall = makeEdgeWall(
        `wall-f${clamped}-entrance-end`,
        endAX,
        endAZ,
        endBX,
        endBZ,
        FLOOR_HEIGHT,
        0,
        false,
        true,
        false,
        'concrete'
      );
      walls.push(endWall);
      staticWallColliders.push(wallSpecToAabb(endWall));
    }
    staticWallColliders.push({
      id: `entrance-barrier-f${clamped}`,
      minX: round3(ex - entHalfBay - 0.12),
      maxX: round3(ex + entHalfBay + 0.12),
      minZ: round3(ez + ENTRANCE_BARRIER_NEAR - 0.06),
      maxZ: round3(ez + ENTRANCE_BARRIER_FAR + 0.06),
    });
  }

  // 3. Compile Rooms Summary
  const rooms: CompiledRoomInfo[] = Object.entries(bp.rooms).map(([key, rbp]) => {
    const cells = roomCellMap.get(key) ?? [];
    const avgX = cells.length > 0 ? cells.reduce((s, v) => s + v.x, 0) / cells.length : 0;
    const avgZ = cells.length > 0 ? cells.reduce((s, v) => s + v.z, 0) / cells.length : 0;
    const wardrobeCells = bp.wardrobes
      .filter((wardrobe) => wardrobe.roomKey === key)
      .map((wardrobe) => cellToWorld(wardrobe.col, wardrobe.row, gridCols, gridRows));
    const needsClearAnchor =
      rbp.archetype === 'bathroom' ||
      rbp.archetype === 'electrical' ||
      rbp.archetype === 'rooftop_pump' ||
      rbp.archetype === 'bedroom';
    let furnitureAnchor = cells[cells.length - 1] ?? { x: avgX, z: avgZ };
    if (needsClearAnchor && wardrobeCells.length > 0) {
      let bestClearance = -1;
      for (const cell of cells) {
        const nearestWardrobe = Math.min(
          ...wardrobeCells.map((wardrobe) => Math.hypot(cell.x - wardrobe.x, cell.z - wardrobe.z))
        );
        if (nearestWardrobe > bestClearance) {
          bestClearance = nearestWardrobe;
          furnitureAnchor = cell;
        }
      }
    }
    const usesRoomCentre = rbp.archetype === 'mourning_hall' || rbp.archetype === 'room_404';
    return {
      key,
      code: rbp.code,
      name: rbp.name,
      archetype: rbp.archetype,
      floorMaterial: rbp.floorMaterial,
      wallTheme: rbp.wallTheme,
      cells,
      centerX: Number(avgX.toFixed(3)),
      centerZ: Number(avgZ.toFixed(3)),
      furnitureAnchorX: Number((usesRoomCentre ? avgX : furnitureAnchor.x).toFixed(3)),
      furnitureAnchorZ: Number((usesRoomCentre ? avgZ : furnitureAnchor.z).toFixed(3)),
    };
  });

  // 4. Compile Keys, Breaker, Meters, Wardrobes, Batteries, Note, Resident Doors, Signs
  const keys: CompiledKeySpec[] = bp.keys.map((k) => {
    const c = cellToWorld(k.col, k.row, gridCols, gridRows);
    return {
      id: k.id,
      label: k.label,
      description: k.description,
      roomKey: k.roomKey,
      x: Number((c.x + (k.offsetX ?? 0.35)).toFixed(3)),
      y: 0.88,
      z: Number((c.z + (k.offsetZ ?? 0.25)).toFixed(3)),
    };
  });

  const compileBreaker = (b: BreakerBlueprint): CompiledBreakerSpec => {
    const m = mountOnCellWall(b.col, b.row, b.wall, 0.16, 0.95, gridCols, gridRows);
    return {
      id: b.id,
      label: b.label,
      roomKey: b.roomKey ?? '',
      x: m.x,
      y: 1.48,
      z: m.z,
      rotY: m.rotY,
      interactX: m.interactX,
      interactZ: m.interactZ,
      role: b.role,
      requiresBreakerId: b.requiresBreakerId ?? null,
    };
  };

  // Ordered chain (4F v5.0: 副闸 → 主闸). Legacy floors fall back to their single `breaker` as 'main'.
  const breakerChain: readonly BreakerBlueprint[] = bp.breakers?.length
    ? bp.breakers
    : bp.breaker
      ? [{ ...bp.breaker, role: 'main' as const }]
      : [];
  const breakers: readonly CompiledBreakerSpec[] = breakerChain.map(compileBreaker);
  const breaker: CompiledBreakerSpec | null = breakers.length > 0 ? breakers[breakers.length - 1] : null;

  if (bp.breakers?.length && bp.breaker && bp.breaker.id !== breakerChain[breakerChain.length - 1].id) {
    throw new Error(
      `Floor ${bp.floorNumber}: breaker "${bp.breaker.id}" must mirror the LAST entry of breakers[] ("${breakerChain[breakerChain.length - 1].id}")`
    );
  }

  const meters: MeterBoxSpec[] = bp.meters.map((m) => {
    const mount = mountOnCellWall(m.col, m.row, m.wall, 0.15, 0.95, gridCols, gridRows);
    const zone: FloorZoneId = m.roomKey ? 'ne_meter_wing' : 'main_corridor';
    return {
      id: m.id,
      label: m.label,
      zone,
      x: mount.x,
      y: 1.54,
      z: mount.z,
      rotY: mount.rotY,
      interactX: mount.interactX,
      interactZ: mount.interactZ,
      readingText: m.readingText ?? '0404.0 kWh',
    };
  });

  const wardrobes: CompiledWardrobeSpec[] = bp.wardrobes.map((w) => {
    // Wardrobe is 1.06m wide x 0.72m deep, flush against backWall
    const mount = mountOnCellWall(w.col, w.row, w.backWall, 0.46, 1.32, gridCols, gridRows);
    const halfW = 0.52;
    const halfD = 0.36;
    const isNS = w.backWall === 'N' || w.backWall === 'S';
    const boxHalfX = isNS ? halfW : halfD;
    const boxHalfZ = isNS ? halfD : halfW;

    // Facing out into the room (+Z local = front doors -> peekYaw faces away from backWall)
    // In camera yaw convention: yaw=0 looks -Z (N), yaw=PI looks +Z (S), yaw=-PI/2 looks +X (E), yaw=PI/2 looks -X (W)
    let peekYaw = 0;
    if (w.backWall === 'N') peekYaw = Math.PI; // back at North wall -> look South (+Z)
    else if (w.backWall === 'S') peekYaw = 0; // back at South wall -> look North (-Z)
    else if (w.backWall === 'W') peekYaw = -Math.PI / 2; // back at West wall -> look East (+X)
    else peekYaw = Math.PI / 2; // back at East wall -> look West (-X)

    return {
      id: w.id,
      label: w.label,
      roomKey: w.roomKey,
      x: mount.x,
      z: mount.z,
      rotY: mount.rotY,
      insideX: mount.x,
      insideZ: mount.z,
      peekYaw,
      interactX: mount.interactX,
      interactZ: mount.interactZ,
      collider: {
        id: `wardrobe-col-${w.id}`,
        minX: Number((mount.x - boxHalfX).toFixed(3)),
        maxX: Number((mount.x + boxHalfX).toFixed(3)),
        minZ: Number((mount.z - boxHalfZ).toFixed(3)),
        maxZ: Number((mount.z + boxHalfZ).toFixed(3)),
      },
    };
  });

  // Keep the bed footprint clear of both the wardrobe interaction point and the
  // inward door sweep. The room cell itself is not enough: some rooms put the
  // centred wardrobe directly against the bed.
  // Precompute room-local walls and the 9-step door sweep AABBs ONCE per bedroom
  // instead of rebuilding all door leaf AABBs inside every 0.1m grid candidate.
  const wardrobeClearSq = (PLAYER_RADIUS + 0.03) * (PLAYER_RADIUS + 0.03);
  const cellHalfInside = CELL_SIZE * 0.5 - 0.01;
  for (let rIdx = 0; rIdx < rooms.length; rIdx++) {
    const room = rooms[rIdx];
    if (room.archetype !== 'bedroom' || room.cells.length === 0) continue;

    const roomCells = room.cells;
    let minCellX = roomCells[0].x;
    let maxCellX = roomCells[0].x;
    let minCellZ = roomCells[0].z;
    let maxCellZ = roomCells[0].z;
    for (let i = 1; i < roomCells.length; i++) {
      const cx = roomCells[i].x;
      const cz = roomCells[i].z;
      if (cx < minCellX) minCellX = cx;
      if (cx > maxCellX) maxCellX = cx;
      if (cz < minCellZ) minCellZ = cz;
      if (cz > maxCellZ) maxCellZ = cz;
    }
    minCellX -= CELL_SIZE * 0.5;
    maxCellX += CELL_SIZE * 0.5;
    minCellZ -= CELL_SIZE * 0.5;
    maxCellZ += CELL_SIZE * 0.5;

    const roomWardrobes = wardrobes.filter((wardrobe) => wardrobe.roomKey === room.key);
    const roomDoors = doors.filter((door) => door.roomKey === room.key);

    // Filter walls to only those that can possibly overlap the room bounding box
    const roomWalls: Aabb2D[] = [];
    for (let i = 0; i < staticWallColliders.length; i++) {
      const w = staticWallColliders[i];
      if (w.maxX > minCellX && w.minX < maxCellX && w.maxZ > minCellZ && w.minZ < maxCellZ) {
        roomWalls.push(w);
      }
    }

    // Precompute all 9 sweep-angle leaf AABBs + overall sweep envelope once per room door
    const roomDoorSweepAabbs: Aabb2D[] = [];
    let sweepMinX = Infinity;
    let sweepMaxX = -Infinity;
    let sweepMinZ = Infinity;
    let sweepMaxZ = -Infinity;
    for (let dIdx = 0; dIdx < roomDoors.length; dIdx++) {
      const door = roomDoors[dIdx];
      const geometry = compiledDoorGeometry(door);
      for (let step = 0; step <= 8; step++) {
        appendDoorLeafAabbs(roomDoorSweepAabbs, geometry, (door.openAngle * step) / 8);
      }
    }
    for (let i = 0; i < roomDoorSweepAabbs.length; i++) {
      const a = roomDoorSweepAabbs[i];
      if (a.minX < sweepMinX) sweepMinX = a.minX;
      if (a.maxX > sweepMaxX) sweepMaxX = a.maxX;
      if (a.minZ < sweepMinZ) sweepMinZ = a.minZ;
      if (a.maxZ > sweepMaxZ) sweepMaxZ = a.maxZ;
    }

    // Fast path for single-cell rooms (exact match to pointInsideRoom, zero internal cell seam)
    const isSingleCell = roomCells.length === 1;
    const singleMinX = isSingleCell ? roomCells[0].x - cellHalfInside : 0;
    const singleMaxX = isSingleCell ? roomCells[0].x + cellHalfInside : 0;
    const singleMinZ = isSingleCell ? roomCells[0].z - cellHalfInside : 0;
    const singleMaxZ = isSingleCell ? roomCells[0].z + cellHalfInside : 0;

    const halfW = 0.55;
    const halfD = 0.74;
    const pointInsideRoom = (px: number, pz: number): boolean => {
      for (let i = 0; i < roomCells.length; i++) {
        const cell = roomCells[i];
        if (Math.abs(px - cell.x) <= cellHalfInside && Math.abs(pz - cell.z) <= cellHalfInside) {
          return true;
        }
      }
      return false;
    };

    const bedFits = (x: number, z: number): boolean => {
      const bedMinX = x - halfW;
      const bedMaxX = x + halfW;
      const bedMinZ = z - halfD;
      const bedMaxZ = z + halfD;
      if (isSingleCell) {
        if (bedMinX < singleMinX || bedMaxX > singleMaxX || bedMinZ < singleMinZ || bedMaxZ > singleMaxZ) {
          return false;
        }
      } else if (
        !pointInsideRoom(bedMinX, bedMinZ) ||
        !pointInsideRoom(bedMinX, bedMaxZ) ||
        !pointInsideRoom(bedMaxX, bedMinZ) ||
        !pointInsideRoom(bedMaxX, bedMaxZ)
      ) {
        return false;
      }
      for (let i = 0; i < roomWalls.length; i++) {
        const w = roomWalls[i];
        if (bedMinX < w.maxX && bedMaxX > w.minX && bedMinZ < w.maxZ && bedMaxZ > w.minZ) {
          return false;
        }
      }
      for (let i = 0; i < roomWardrobes.length; i++) {
        const wardrobe = roomWardrobes[i];
        const wc = wardrobe.collider;
        if (bedMinX < wc.maxX && bedMaxX > wc.minX && bedMinZ < wc.maxZ && bedMaxZ > wc.minZ) {
          return false;
        }
        const nearestX =
          wardrobe.interactX < bedMinX
            ? bedMinX
            : wardrobe.interactX > bedMaxX
              ? bedMaxX
              : wardrobe.interactX;
        const nearestZ =
          wardrobe.interactZ < bedMinZ
            ? bedMinZ
            : wardrobe.interactZ > bedMaxZ
              ? bedMaxZ
              : wardrobe.interactZ;
        const dx = wardrobe.interactX - nearestX;
        const dz = wardrobe.interactZ - nearestZ;
        if (dx * dx + dz * dz < wardrobeClearSq) {
          return false;
        }
      }
      if (
        roomDoorSweepAabbs.length > 0 &&
        bedMinX < sweepMaxX &&
        bedMaxX > sweepMinX &&
        bedMinZ < sweepMaxZ &&
        bedMaxZ > sweepMinZ
      ) {
        for (let i = 0; i < roomDoorSweepAabbs.length; i++) {
          const leaf = roomDoorSweepAabbs[i];
          if (bedMinX < leaf.maxX && bedMaxX > leaf.minX && bedMinZ < leaf.maxZ && bedMaxZ > leaf.minZ) {
            return false;
          }
        }
      }
      return true;
    };

    if (bedFits(room.furnitureAnchorX, room.furnitureAnchorZ)) continue;

    let bestX = room.furnitureAnchorX;
    let bestZ = room.furnitureAnchorZ;
    let bestDoorClearance = -1;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (let x = minCellX + halfW; x <= maxCellX - halfW + 1e-6; x += 0.1) {
      for (let z = minCellZ + halfD; z <= maxCellZ - halfD + 1e-6; z += 0.1) {
        if (!bedFits(x, z)) continue;
        let doorClearance = Number.POSITIVE_INFINITY;
        for (let dIdx = 0; dIdx < roomDoors.length; dIdx++) {
          const door = roomDoors[dIdx];
          const d = Math.hypot(x - door.x, z - door.z);
          if (d < doorClearance) doorClearance = d;
        }
        const distance = Math.hypot(x - room.furnitureAnchorX, z - room.furnitureAnchorZ);
        if (
          doorClearance > bestDoorClearance + 1e-6 ||
          (Math.abs(doorClearance - bestDoorClearance) <= 1e-6 && distance < bestDistance)
        ) {
          bestDoorClearance = doorClearance;
          bestDistance = distance;
          bestX = x;
          bestZ = z;
        }
      }
    }
    if (bestDistance < Number.POSITIVE_INFINITY) {
      room.furnitureAnchorX = round3(bestX);
      room.furnitureAnchorZ = round3(bestZ);
    }
  }

  const batteries: BatteryPickupSpec[] = bp.batteries.map((b) => {
    const c = cellToWorld(b.col, b.row, gridCols, gridRows);
    return {
      id: b.id,
      label: b.label,
      zone: 'main_corridor',
      x: Number((c.x + (b.dx ?? -0.42)).toFixed(3)),
      z: Number((c.z + (b.dz ?? 0.35)).toFixed(3)),
    };
  });

  const storyNotePos = bp.storyNoteCell
    ? (() => {
        const c = cellToWorld(bp.storyNoteCell.col, bp.storyNoteCell.row, gridCols, gridRows);
        return {
          x: Number((c.x - 0.32).toFixed(3)),
          z: Number((c.z + 0.24).toFixed(3)),
          roomLabel: bp.storyNoteCell.roomLabel,
        };
      })()
    : null;

  const residentDoors: ResidentDoorAnchor[] = bp.residentDoors.map((rd) => {
    const c = cellToWorld(rd.col, rd.row, gridCols, gridRows);
    return {
      unitSuffix: rd.unitSuffix,
      zone: 'main_corridor',
      x: c.x,
      z: c.z,
      ...(rd.wall ? { wall: rd.wall } : {}),
    };
  });

  const signs: CompiledSignSpec[] = bp.signs.map((s) => {
    const mount = mountOnCellWall(s.col, s.row, s.wall, 0.13, 0.8, gridCols, gridRows);
    return {
      id: s.id,
      kind: s.kind,
      text: s.text,
      subtext: s.subtext,
      x: mount.x,
      y: s.kind === 'exit_lightbox' ? 2.35 : s.kind === 'floor_stencil' ? 1.85 : 1.9,
      z: mount.z,
      rotY: mount.rotY,
    };
  });

  // Note: Room door plaques (`d.plaqueCode`) are mounted directly onto each door leaf
  // in `interiorProps.ts` (`createInteractiveDoorGroup` / `createCorridorFakeDoors`) so
  // every doorway's number plate swings with its door leaf instead of hanging on the side wall.

  // 5. Auto-generate Ghost Corner Peek Anchors at corridor T-junctions & L-turns
  // (4F raises the cap so BOTH rings of the 双环迷宫 get anchors instead of only the north ring)
  const ghostAnchorLimit = bp.ghostAnchorLimit ?? 10;
  const ghostAnchors: GhostCornerAnchor[] = [];
  for (let r = 1; r < gridRows - 1; r++) {
    for (let c = 1; c < gridCols - 1; c++) {
      if (gridChar(c, r) !== '.') continue;
      const nOpen = gridChar(c, r - 1) === '.';
      const sOpen = gridChar(c, r + 1) === '.';
      const wOpen = gridChar(c - 1, r) === '.';
      const eOpen = gridChar(c + 1, r) === '.';
      const openCount = Number(nOpen) + Number(sOpen) + Number(wOpen) + Number(eOpen);
      const isTurn = (nOpen || sOpen) && (wOpen || eOpen);
      if (isTurn && openCount >= 2 && ghostAnchors.length < ghostAnchorLimit) {
        const pos = cellToWorld(c, r, gridCols, gridRows);
        const offsetDirX = wOpen ? -0.58 : 0.58;
        const offsetDirZ = nOpen ? -0.58 : 0.58;
        ghostAnchors.push({
          id: `ghost-f${clamped}-${c}-${r}`,
          label: `${clamped}F 拐角暗影`,
          zone: 'main_corridor',
          hideX: Number((pos.x + offsetDirX).toFixed(3)),
          hideZ: Number((pos.z + offsetDirZ).toFixed(3)),
          peekX: pos.x,
          peekZ: pos.z,
          faceYaw: 0,
          leanSign: (c + r) % 2 === 0 ? 1 : -1,
        });
      }
    }
  }

  const stairLabel = clamped >= 7 ? '天台总表核结出口' : `${clamped + 1}F 楼梯间`;
  const faceYaw = Math.atan2(annexX, annexZ);
  const doorHalfThin = 0.1;
  const stairwell: CompiledStairwellSpec = {
    col: stairCell.col,
    row: stairCell.row,
    dirX: annexX,
    dirZ: annexZ,
    rotY: stairRotY,
    doorX: stairDoorX,
    doorZ: stairDoorZ,
    doorCollider:
      annexX !== 0
        ? {
            id: `door-col-stair-f${clamped}`,
            minX: Number((stairDoorX - doorHalfThin).toFixed(3)),
            maxX: Number((stairDoorX + doorHalfThin).toFixed(3)),
            minZ: Number((stairDoorZ - DOOR_WIDTH / 2).toFixed(3)),
            maxZ: Number((stairDoorZ + DOOR_WIDTH / 2).toFixed(3)),
          }
        : {
            id: `door-col-stair-f${clamped}`,
            minX: Number((stairDoorX - DOOR_WIDTH / 2).toFixed(3)),
            maxX: Number((stairDoorX + DOOR_WIDTH / 2).toFixed(3)),
            minZ: Number((stairDoorZ - doorHalfThin).toFixed(3)),
            maxZ: Number((stairDoorZ + doorHalfThin).toFixed(3)),
          },
    insideX: Number((stairDoorX + annexX * STAIR_INSIDE_DEPTH).toFixed(3)),
    insideZ: Number((stairDoorZ + annexZ * STAIR_INSIDE_DEPTH).toFixed(3)),
    outsideX: Number((stairDoorX + annexX * STAIR_OUTSIDE_DEPTH).toFixed(3)),
    outsideZ: Number((stairDoorZ + annexZ * STAIR_OUTSIDE_DEPTH).toFixed(3)),
    faceYaw,
    exitYaw: bp.stairExitYaw,
    bayCenterX,
    bayCenterZ,
    bayWidth: annexX !== 0 ? STAIR_BAY_DEPTH : STAIR_BAY_WIDTH,
    bayDepth: annexX !== 0 ? STAIR_BAY_WIDTH : STAIR_BAY_DEPTH,
    label: stairLabel,
  };

  const entranceDoor: CompiledEntranceDoorSpec | null = bp.entranceDoor
    ? (() => {
        const ex = spawnWorld.x;
        const ez = Number((spawnWorld.z + half).toFixed(3));
        return {
          x: ex,
          z: ez,
          rotY: Math.PI,
          doorCollider: {
            id: `door-col-entrance-f${clamped}`,
            minX: Number((ex - DOOR_WIDTH / 2).toFixed(3)),
            maxX: Number((ex + DOOR_WIDTH / 2).toFixed(3)),
            minZ: Number((ez - doorHalfThin).toFixed(3)),
            maxZ: Number((ez + doorHalfThin).toFixed(3)),
          },
          dirX: 0,
          dirZ: 1,
          bayCenterX: ex,
          bayCenterZ: Number((ez + ENTRANCE_BAY_DEPTH / 2).toFixed(3)),
          bayWidth: ENTRANCE_BAY_WIDTH,
          bayDepth: ENTRANCE_BAY_DEPTH,
        };
      })()
    : null;

  const compiled: CompiledFloorData = {
    floorNumber: clamped,
    topologyTitle: bp.topologyTitle,
    topologySubtitle: bp.topologySubtitle,
    openSky,
    hasCourtyard: courtyardCells.length > 0,
    spawn: {
      x: spawnWorld.x,
      z: spawnWorld.z,
      yaw: bp.spawnYaw,
      pitch: -0.04,
    },
    stairExit: {
      // 上楼触发已改为“真实楼梯间门口”：导航箭头与提示都锚在门外走廊侧，
      // 不再指向常闭防火门之后的格心（那里玩家看都看不见）。
      x: stairwell.outsideX,
      z: stairwell.outsideZ,
      col: stairCell.col,
      row: stairCell.row,
      label: stairLabel,
      rotY: bp.stairRotY,
    },
    stairwell,
    entranceDoor,
    rooms,
    slabs,
    walls,
    staticWallColliders,
    doors,
    keys,
    breaker,
    breakers,
    meters,
    wardrobes,
    batteries,
    storyNotePos,
    residentDoors,
    signs,
    lamps,
    ghostAnchors,
    courtyardCells,
    gridCols,
    gridRows,
    grid: bp.grid,
    cellNames,
  };

  compiledCache.set(clamped, compiled);
  return compiled;
}

// ---------- Per-Floor Runtime Collider & Geometry Cache ----------

interface CachedDoorColliderEntry {
  door: CompiledDoorSpec;
  geometry: DoorLeafGeometry;
  closedLeafAabbs: readonly Aabb2D[];
  openPosLeafAabbs: readonly Aabb2D[];
  openNegLeafAabbs: readonly Aabb2D[];
}

interface CachedMeterColliderEntry {
  id: string;
  geoNormal: DoorLeafGeometry;
  geoMirrored: DoorLeafGeometry;
  closedNormalAabbs: readonly Aabb2D[];
  closedMirroredAabbs: readonly Aabb2D[];
}

interface FloorRuntimeCache {
  staticBaseColliders: readonly Aabb2D[];
  doorEntries: readonly CachedDoorColliderEntry[];
  stairGeometry: DoorLeafGeometry;
  stairClosedLeafAabbs: readonly Aabb2D[];
  stairOpenPosLeafAabbs: readonly Aabb2D[];
  stairOpenNegLeafAabbs: readonly Aabb2D[];
  entranceGeometry: DoorLeafGeometry | null;
  entranceClosedLeafAabbs: readonly Aabb2D[] | null;
  entranceOpenPosLeafAabbs: readonly Aabb2D[] | null;
  entranceOpenNegLeafAabbs: readonly Aabb2D[] | null;
  meterEntries: readonly CachedMeterColliderEntry[];
  cellNameTable: readonly (string | undefined)[];
  fallbackCorridorLabel: string;
}

const floorRuntimeCache = new WeakMap<CompiledFloorData, FloorRuntimeCache>();

function pushAllAabbs(out: Aabb2D[], src: readonly Aabb2D[]): void {
  for (let i = 0; i < src.length; i++) {
    out.push(src[i]);
  }
}

function getFloorRuntimeCache(floor: CompiledFloorData): FloorRuntimeCache {
  let cached = floorRuntimeCache.get(floor);
  if (cached) return cached;

  const staticBaseColliders: Aabb2D[] = floor.staticWallColliders.slice();
  const roomFurniture = buildRoomFurnitureColliders(floor.rooms, floor.floorNumber);
  pushAllAabbs(staticBaseColliders, roomFurniture);
  const curatedFurniture = getCachedFloorFurnitureColliders(floor.floorNumber);
  pushAllAabbs(staticBaseColliders, curatedFurniture);

  const doorEntries: CachedDoorColliderEntry[] = new Array(floor.doors.length);
  for (let i = 0; i < floor.doors.length; i++) {
    const door = floor.doors[i];
    const geometry = compiledDoorGeometry(door);
    doorEntries[i] = {
      door,
      geometry,
      closedLeafAabbs: buildDoorLeafAabbs(geometry, 0),
      openPosLeafAabbs: buildDoorLeafAabbs(geometry, door.openAngle),
      openNegLeafAabbs: buildDoorLeafAabbs(geometry, -door.openAngle),
    };
  }

  const stairGeometry = stairDoorGeometry(floor);
  const stairClosedLeafAabbs = buildDoorLeafAabbs(stairGeometry, 0);
  const stairOpenPosLeafAabbs = buildDoorLeafAabbs(stairGeometry, STAIR_DOOR_OPEN_ANGLE);
  const stairOpenNegLeafAabbs = buildDoorLeafAabbs(stairGeometry, -STAIR_DOOR_OPEN_ANGLE);

  const entranceGeometry = entranceDoorGeometry(floor);
  const entranceClosedLeafAabbs = entranceGeometry ? buildDoorLeafAabbs(entranceGeometry, 0) : null;
  const entranceOpenPosLeafAabbs = entranceGeometry
    ? buildDoorLeafAabbs(entranceGeometry, ENTRANCE_DOOR_OPEN_ANGLE)
    : null;
  const entranceOpenNegLeafAabbs = entranceGeometry
    ? buildDoorLeafAabbs(entranceGeometry, -ENTRANCE_DOOR_OPEN_ANGLE)
    : null;

  const meterEntries: CachedMeterColliderEntry[] = new Array(floor.meters.length);
  for (let i = 0; i < floor.meters.length; i++) {
    const meter = floor.meters[i];
    const geoNormal = meterDoorGeometry(floor, meter, false);
    const geoMirrored = meterDoorGeometry(floor, meter, true);
    meterEntries[i] = {
      id: meter.id,
      geoNormal,
      geoMirrored,
      closedNormalAabbs: buildDoorLeafAabbs(geoNormal, 0, 4),
      closedMirroredAabbs: buildDoorLeafAabbs(geoMirrored, 0, 4),
    };
  }

  const cellNameTable = new Array<string | undefined>(floor.gridCols * floor.gridRows);
  for (let r = 0; r < floor.gridRows; r++) {
    for (let c = 0; c < floor.gridCols; c++) {
      cellNameTable[r * floor.gridCols + c] = floor.cellNames[`${c},${r}`];
    }
  }

  cached = {
    staticBaseColliders,
    doorEntries,
    stairGeometry,
    stairClosedLeafAabbs,
    stairOpenPosLeafAabbs,
    stairOpenNegLeafAabbs,
    entranceGeometry,
    entranceClosedLeafAabbs,
    entranceOpenPosLeafAabbs,
    entranceOpenNegLeafAabbs,
    meterEntries,
    cellNameTable,
    fallbackCorridorLabel: `${floor.floorNumber}F 走廊`,
  };
  floorRuntimeCache.set(floor, cached);
  return cached;
}

/**
 * Returns the exact human-readable room or corridor name for the player's current position on any floor.
 */
export function detectFloorLocationName(
  floor: CompiledFloorData,
  x: number,
  z: number
): { label: string; roomKey: string | null; isAtStairwell: boolean } {
  const cols = floor.gridCols;
  const rows = floor.gridRows;
  const rawCol = Math.round(x / CELL_SIZE + (cols - 1) / 2);
  const rawRow = Math.round(z / CELL_SIZE + (rows - 1) / 2);
  const col = rawCol < 0 ? 0 : rawCol >= cols ? cols - 1 : rawCol;
  const row = rawRow < 0 ? 0 : rawRow >= rows ? rows - 1 : rawRow;
  const ch = floor.grid[row]?.[col] ?? '#';
  if (floor.entranceDoor && isInsideEntranceBay(floor.entranceDoor, x, z)) {
    return { label: '1F 单元门外', roomKey: null, isAtStairwell: false };
  }
  const cache = getFloorRuntimeCache(floor);
  const label = cache.cellNameTable[row * cols + col] ?? cache.fallbackCorridorLabel;
  const roomKey = isRoomChar(ch) ? ch : null;
  return {
    label,
    roomKey,
    // Only standing inside the real annex bay (past the fire door, at the stair foot)
    // counts as "at the stairwell" now — the painted trigger plane is gone.
    isAtStairwell: isInsideStairwellBay(floor.stairwell, x, z),
  };
}

/**
 * Builds the live collider array for a floor given which doors are currently open and whether
 * the player is hiding inside a wardrobe. The stairwell fire door and the 1F entrance door
 * contribute their own colliders while closed.
 */
export function buildActiveFloorColliders(
  floor: CompiledFloorData,
  openDoorIds: ReadonlySet<string>,
  hidingWardrobeId: string | null = null,
  stairDoorOpen = false,
  doorAngles: Readonly<Record<string, number>> = {},
  specialDoorAngles: SpecialDoorAngles = {}
): Aabb2D[] {
  const cache = getFloorRuntimeCache(floor);
  const result: Aabb2D[] = cache.staticBaseColliders.slice();

  const doorEntries = cache.doorEntries;
  for (let i = 0; i < doorEntries.length; i++) {
    const entry = doorEntries[i];
    const d = entry.door;
    const angle = doorAngles[d.id] ?? (openDoorIds.has(d.id) ? d.openAngle : 0);
    if (angle === 0) {
      pushAllAabbs(result, entry.closedLeafAabbs);
      result.push(d.closedCollider);
    } else if (angle === d.openAngle) {
      pushAllAabbs(result, entry.openPosLeafAabbs);
      if (Math.abs(angle) < 0.08) result.push(d.closedCollider);
    } else if (angle === -d.openAngle) {
      pushAllAabbs(result, entry.openNegLeafAabbs);
      if (Math.abs(angle) < 0.08) result.push(d.closedCollider);
    } else {
      appendDoorLeafAabbs(result, entry.geometry, angle);
      if (Math.abs(angle) < 0.08) result.push(d.closedCollider);
    }
  }

  for (let i = 0; i < floor.wardrobes.length; i++) {
    const w = floor.wardrobes[i];
    if (w.id !== hidingWardrobeId) {
      result.push(w.collider);
    }
  }

  const stairAngle =
    specialDoorAngles.stair ?? (stairDoorOpen ? STAIR_DOOR_OPEN_ANGLE : 0);
  if (stairAngle === 0) {
    pushAllAabbs(result, cache.stairClosedLeafAabbs);
    result.push(floor.stairwell.doorCollider);
  } else if (stairAngle === STAIR_DOOR_OPEN_ANGLE) {
    pushAllAabbs(result, cache.stairOpenPosLeafAabbs);
  } else if (stairAngle === -STAIR_DOOR_OPEN_ANGLE) {
    pushAllAabbs(result, cache.stairOpenNegLeafAabbs);
  } else {
    appendDoorLeafAabbs(result, cache.stairGeometry, stairAngle);
    if (Math.abs(stairAngle) < 0.08) result.push(floor.stairwell.doorCollider);
  }

  if (floor.entranceDoor && cache.entranceGeometry) {
    const entranceAngle = specialDoorAngles.entrance ?? 0;
    if (entranceAngle === 0 && cache.entranceClosedLeafAabbs) {
      pushAllAabbs(result, cache.entranceClosedLeafAabbs);
      result.push(floor.entranceDoor.doorCollider);
    } else if (entranceAngle === ENTRANCE_DOOR_OPEN_ANGLE && cache.entranceOpenPosLeafAabbs) {
      pushAllAabbs(result, cache.entranceOpenPosLeafAabbs);
    } else if (entranceAngle === -ENTRANCE_DOOR_OPEN_ANGLE && cache.entranceOpenNegLeafAabbs) {
      pushAllAabbs(result, cache.entranceOpenNegLeafAabbs);
    } else {
      appendDoorLeafAabbs(result, cache.entranceGeometry, entranceAngle);
      if (Math.abs(entranceAngle) < 0.08) result.push(floor.entranceDoor.doorCollider);
    }
  }

  const meterAngles = specialDoorAngles.meters;
  const meterMirrors = specialDoorAngles.meterMirrors;
  const meterEntries = cache.meterEntries;
  for (let i = 0; i < meterEntries.length; i++) {
    const entry = meterEntries[i];
    const angle = meterAngles ? meterAngles[entry.id] ?? 0 : 0;
    const mirrored = meterMirrors ? meterMirrors[entry.id] === true : false;
    if (angle === 0) {
      pushAllAabbs(result, mirrored ? entry.closedMirroredAabbs : entry.closedNormalAabbs);
    } else {
      appendDoorLeafAabbs(result, mirrored ? entry.geoMirrored : entry.geoNormal, angle, 4);
    }
  }
  return result;
}

export function compiledDoorGeometry(door: CompiledDoorSpec): DoorLeafGeometry {
  const clearWidth = DOOR_WIDTH - 0.22;
  return {
    id: door.id,
    x: door.x,
    z: door.z,
    rotY: door.rotY,
    openAngle: door.openAngle,
    leafWidth: clearWidth,
    clearWidth,
    hingeLocalX: -clearWidth / 2,
    planeLocalZ: -0.02,
    leafDir: 1,
    thickness: 0.07,
  };
}

export function stairDoorGeometry(floor: CompiledFloorData): DoorLeafGeometry {
  const sw = floor.stairwell;
  return {
    id: `stair-door-f${floor.floorNumber}`,
    x: sw.doorX,
    z: sw.doorZ,
    rotY: sw.rotY,
    openAngle: STAIR_DOOR_OPEN_ANGLE,
    leafWidth: STAIR_DOOR_LEAF_WIDTH,
    clearWidth: STAIR_DOOR_CLEAR_WIDTH,
    hingeLocalX: -STAIR_DOOR_LEAF_WIDTH / 2,
    planeLocalZ: 0,
    leafDir: 1,
    thickness: 0.06,
  };
}

export function entranceDoorGeometry(floor: CompiledFloorData): DoorLeafGeometry | null {
  const entrance = floor.entranceDoor;
  if (!entrance) return null;
  return {
    id: `entrance-door-f${floor.floorNumber}`,
    x: entrance.x,
    z: entrance.z,
    rotY: entrance.rotY,
    openAngle: ENTRANCE_DOOR_OPEN_ANGLE,
    leafWidth: STAIR_DOOR_LEAF_WIDTH,
    clearWidth: STAIR_DOOR_CLEAR_WIDTH,
    hingeLocalX: -STAIR_DOOR_LEAF_WIDTH / 2,
    planeLocalZ: 0,
    leafDir: 1,
    thickness: 0.06,
  };
}

export function meterDoorGeometry(
  floor: CompiledFloorData,
  meter: MeterBoxSpec,
  mirrored = false
): DoorLeafGeometry {
  return {
    id: `meter-door-${meter.id}`,
    x: meter.x,
    z: meter.z,
    rotY: meter.rotY,
    openAngle: 0.2,
    leafWidth: 0.78,
    clearWidth: 0.78,
    // The GLB cabinet pivots on the left at x=-0.38; the procedural fallback
    // below uses the same hinge so gameplay colliders match both paths.
    // `mirrored` flips the hinge to the right jamb so the leaf opens toward the
    // side away from whoever opened the box (wall cabinets cannot swing inward).
    hingeLocalX: mirrored ? 0.38 : -0.38,
    planeLocalZ: 0.13,
    leafDir: mirrored ? -1 : 1,
    thickness: 0.03,
  };
}

export function buildMeterDoorColliders(
  floor: CompiledFloorData,
  meterAngles: Readonly<Record<string, number>>,
  meterMirrors: Readonly<Record<string, boolean>> = {}
): Aabb2D[] {
  const cache = getFloorRuntimeCache(floor);
  const colliders: Aabb2D[] = [];
  const entries = cache.meterEntries;
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const angle = meterAngles[entry.id] ?? 0;
    const mirrored = meterMirrors[entry.id] === true;
    if (angle === 0) {
      pushAllAabbs(colliders, mirrored ? entry.closedMirroredAabbs : entry.closedNormalAabbs);
    } else {
      appendDoorLeafAabbs(colliders, mirrored ? entry.geoMirrored : entry.geoNormal, angle, 4);
    }
  }
  return colliders;
}

export function buildRoomFurnitureColliders(
  rooms: readonly CompiledRoomInfo[],
  floorNumber = 0
): Aabb2D[] {
  const colliders: Aabb2D[] = [];
  for (let i = 0; i < rooms.length; i++) {
    const room = rooms[i];
    const originX = room.furnitureAnchorX;
    const originZ = room.furnitureAnchorZ;
    const boxesByArchetype: readonly [number, number, number, number][] =
      room.archetype === 'bathroom'
        ? [[-0.59, -0.33, 1.18, 0.66], [-0.58, -0.34, 0.2, 0.2]]
        : room.archetype === 'rooftop_pump' &&
            getFloorFurniturePlacements(floorNumber, room.key).length === 0
          ? [[-0.38, -0.29, 0.76, 0.58], [-0.36, -0.22, 0.72, 0.44]]
          : room.archetype === 'electrical'
            ? [[-0.38, -0.29, 0.76, 0.58], [-0.36, -0.22, 0.72, 0.44]]
          : room.archetype === 'mourning_hall' &&
              getFloorFurniturePlacements(floorNumber, room.key).length === 0
            ? [[-0.7, -0.33, 1.4, 0.66]]
            : room.archetype === 'bedroom' &&
                getFloorFurniturePlacements(floorNumber, room.key).length === 0
              ? [[-0.56, -0.76, 1.12, 1.52]]
              : [];
    for (let b = 0; b < boxesByArchetype.length; b++) {
      const box = boxesByArchetype[b];
      const minX = originX + box[0];
      const minZ = originZ + box[1];
      colliders.push({
        id: `furniture-${room.key}-${colliders.length}`,
        minX: round3(minX),
        maxX: round3(minX + box[2]),
        minZ: round3(minZ),
        maxZ: round3(minZ + box[3]),
      });
    }
  }
  return colliders;
}

/**
 * Leaf colliders for a door at `openRatio` of its authored swing.
 * The ratio is signed (-1..1): doors now open away from whoever triggered them, so a
 * negative ratio means the leaf swings toward local +Z (the corridor side).
 */
export function buildDoorLeafColliders(door: CompiledDoorSpec, openRatio: number): Aabb2D[] {
  const ratio = openRatio < -1 ? -1 : openRatio > 1 ? 1 : openRatio;
  return buildDoorLeafAabbs(compiledDoorGeometry(door), ratio * door.openAngle);
}

/**
 * Clamps a world position onto the nearest walkable slab on the given floor.
 */
export function clampToCompiledFloor(
  floor: CompiledFloorData,
  x: number,
  z: number
): { x: number; z: number } {
  if (!Number.isFinite(x) || !Number.isFinite(z)) {
    return { x: floor.spawn.x, z: floor.spawn.z };
  }
  let bestDist = Infinity;
  let bestX = floor.spawn.x;
  let bestZ = floor.spawn.z;
  for (let i = 0; i < floor.slabs.length; i++) {
    const slab = floor.slabs[i];
    const hw = slab.width * 0.5 - 0.36;
    const hd = slab.depth * 0.5 - 0.36;
    const minX = slab.centerX - hw;
    const maxX = slab.centerX + hw;
    const minZ = slab.centerZ - hd;
    const maxZ = slab.centerZ + hd;
    const cx = x < minX ? minX : x > maxX ? maxX : x;
    const cz = z < minZ ? minZ : z > maxZ ? maxZ : z;
    const dx = cx - x;
    const dz = cz - z;
    const d = dx * dx + dz * dz;
    if (d < bestDist) {
      bestDist = d;
      bestX = cx;
      bestZ = cz;
    }
  }
  return { x: bestX, z: bestZ };
}

/**
 * Proximity finders for interactive doors, keys, breaker, and wardrobes.
 */
export function findNearestDoor(
  floor: CompiledFloorData,
  x: number,
  z: number,
  maxRadius = 2.05
): CompiledDoorSpec | null {
  let best: CompiledDoorSpec | null = null;
  let bestDSq = maxRadius * maxRadius;
  const doors = floor.doors;
  for (let i = 0; i < doors.length; i++) {
    const d = doors[i];
    const dx = d.interactX - x;
    const dz = d.interactZ - z;
    const dSq = dx * dx + dz * dz;
    if (dSq <= bestDSq) {
      bestDSq = dSq;
      best = d;
    }
  }
  return best;
}

export function findNearestKey(
  floor: CompiledFloorData,
  x: number,
  z: number,
  collectedKeyIds: ReadonlySet<string>,
  maxRadius = 1.95
): CompiledKeySpec | null {
  let best: CompiledKeySpec | null = null;
  let bestDSq = maxRadius * maxRadius;
  const keys = floor.keys;
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    if (collectedKeyIds.has(k.id)) continue;
    const dx = k.x - x;
    const dz = k.z - z;
    const dSq = dx * dx + dz * dz;
    if (dSq <= bestDSq) {
      bestDSq = dSq;
      best = k;
    }
  }
  return best;
}

/**
 * Nearest breaker within `maxRadius` of the player — searches the whole chain (4F v5.0 has 副闸 + 主闸),
 * skipping breakers that are already pulled when `pulledIds` is supplied.
 */
export function findNearbyBreaker(
  floor: CompiledFloorData,
  x: number,
  z: number,
  maxRadius = 2.05,
  pulledIds?: ReadonlySet<string>
): CompiledBreakerSpec | null {
  let best: CompiledBreakerSpec | null = null;
  let bestDSq = maxRadius * maxRadius;
  const breakers = floor.breakers;
  for (let i = 0; i < breakers.length; i++) {
    const b = breakers[i];
    if (pulledIds?.has(b.id)) continue;
    const dx = b.interactX - x;
    const dz = b.interactZ - z;
    const dSq = dx * dx + dz * dz;
    if (dSq <= bestDSq) {
      bestDSq = dSq;
      best = b;
    }
  }
  return best;
}

export function findNearestWardrobe(
  floor: CompiledFloorData,
  x: number,
  z: number,
  maxRadius = 1.95
): CompiledWardrobeSpec | null {
  let best: CompiledWardrobeSpec | null = null;
  let bestDSq = maxRadius * maxRadius;
  const wardrobes = floor.wardrobes;
  for (let i = 0; i < wardrobes.length; i++) {
    const w = wardrobes[i];
    const dx = w.interactX - x;
    const dz = w.interactZ - z;
    const dSq = dx * dx + dz * dz;
    if (dSq <= bestDSq) {
      bestDSq = dSq;
      best = w;
    }
  }
  return best;
}

export function findNearestResidentDoorOnFloor(
  floor: CompiledFloorData,
  x: number,
  z: number,
  maxRadius = 2.25
): { anchor: ResidentDoorAnchor; distance: number } | null {
  let bestAnchor: ResidentDoorAnchor | null = null;
  let bestDistSq = maxRadius * maxRadius;
  const anchors = floor.residentDoors;
  for (let i = 0; i < anchors.length; i++) {
    const anchor = anchors[i];
    const dx = anchor.x - x;
    const dz = anchor.z - z;
    const dSq = dx * dx + dz * dz;
    if (dSq <= bestDistSq && (!bestAnchor || dSq < bestDistSq)) {
      bestDistSq = dSq;
      bestAnchor = anchor;
    }
  }
  return bestAnchor ? { anchor: bestAnchor, distance: round3(Math.sqrt(bestDistSq)) } : null;
}
