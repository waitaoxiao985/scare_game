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
  buildDoorLeafAabbs,
  computeDoorGap,
  type DoorLeafGeometry,
} from './doorGeometry';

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
}

export interface SpecialDoorAngles {
  /** Current stairwell fire-door leaf angle (radians). */
  stair?: number;
  /** Current 1F unit entrance leaf angle (radians). */
  entrance?: number;
  /** Current meter-box cabinet door angles keyed by meter id (radians). */
  meters?: Readonly<Record<string, number>>;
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
  breaker: CompiledBreakerSpec | null;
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
  grid: readonly string[];
  cellNames: Record<string, string>;
}

// ---------- Internal Declarative Blueprint Types ----------

interface RoomBlueprint {
  code: string;
  name: string;
  archetype: RoomArchetype;
  floorMaterial: SlabMaterialKind;
  wallTheme: CompiledWallSpec['wallTheme'];
}

interface DoorBlueprint {
  id: string;
  /** Corridor/outside cell */
  from: [number, number];
  /** Target room/inside cell */
  to: [number, number];
  roomKey: string;
  label: string;
  plaqueCode: string;
  isIron?: boolean;
  lockedByKeyId?: string;
  requiredKeyLabel?: string;
  isDoor404?: boolean;
}

interface WallMountedBlueprint {
  id: string;
  label: string;
  col: number;
  row: number;
  wall: CardinalDir;
  roomKey?: string;
  readingText?: string;
}

interface KeyBlueprint {
  id: string;
  label: string;
  description: string;
  col: number;
  row: number;
  offsetX?: number;
  offsetZ?: number;
  roomKey: string;
}

interface WardrobeBlueprint {
  id: string;
  label: string;
  col: number;
  row: number;
  backWall: CardinalDir;
  roomKey: string;
}

interface SignBlueprint {
  id: string;
  kind: CompiledSignSpec['kind'];
  text: string;
  subtext?: string;
  col: number;
  row: number;
  wall: CardinalDir;
}

interface FloorBlueprint {
  floorNumber: number;
  topologyTitle: string;
  topologySubtitle: string;
  openSky?: boolean;
  /** 11 rows of 11 chars: '#' solid, '.' corridor, 'S' spawn, 'X' stairwell, 'V' courtyard void, 'A'..'E' rooms */
  grid: readonly string[];
  spawnYaw: number;
  stairRotY: number;
  /** Which side of the 'X' cell opens into the real stairwell annex bay. */
  stairAnnex: CardinalDir;
  /** Camera yaw once the player has stepped out of the stair door into the corridor. */
  stairExitYaw: number;
  /** Cuts a real unit entrance doorway into the foyer spawn cell's south wall (1F only). */
  entranceDoor?: boolean;
  rooms: Record<string, RoomBlueprint>;
  doors: readonly DoorBlueprint[];
  keys: readonly KeyBlueprint[];
  breaker: WallMountedBlueprint | null;
  meters: readonly WallMountedBlueprint[];
  wardrobes: readonly WardrobeBlueprint[];
  batteries: readonly { id: string; label: string; col: number; row: number; dx?: number; dz?: number }[];
  storyNoteCell: { col: number; row: number; roomLabel: string } | null;
  residentDoors: readonly { unitSuffix: ResidentDoorAnchor['unitSuffix']; col: number; row: number }[];
  signs: readonly SignBlueprint[];
  corridorNames: (col: number, row: number) => string;
}

// ---------- Coordinate & Wall-Mounting Helpers ----------

export function cellToWorld(col: number, row: number): { x: number; z: number } {
  return {
    x: Number(((col - (GRID_COLS - 1) / 2) * CELL_SIZE).toFixed(3)),
    z: Number(((row - (GRID_ROWS - 1) / 2) * CELL_SIZE).toFixed(3)),
  };
}

export function worldToCell(x: number, z: number): { col: number; row: number } {
  const col = Math.round(x / CELL_SIZE + (GRID_COLS - 1) / 2);
  const row = Math.round(z / CELL_SIZE + (GRID_ROWS - 1) / 2);
  return {
    col: Math.max(0, Math.min(GRID_COLS - 1, col)),
    row: Math.max(0, Math.min(GRID_ROWS - 1, row)),
  };
}

function isWalkableChar(ch: string | undefined): boolean {
  return Boolean(ch && ch !== '#' && ch !== ' ' && ch !== 'V');
}

function isRoomChar(ch: string | undefined): boolean {
  return Boolean(ch && ch >= 'A' && ch <= 'E');
}

function mountOnCellWall(
  col: number,
  row: number,
  wall: CardinalDir,
  wallInset = 0.14,
  interactDist = 0.78
): { x: number; z: number; rotY: number; interactX: number; interactZ: number } {
  const c = cellToWorld(col, row);
  const half = CELL_SIZE / 2;
  if (wall === 'N') {
    return {
      x: c.x,
      z: Number((c.z - half + wallInset).toFixed(3)),
      rotY: 0,
      interactX: c.x,
      interactZ: Number((c.z - half + interactDist).toFixed(3)),
    };
  }
  if (wall === 'S') {
    return {
      x: c.x,
      z: Number((c.z + half - wallInset).toFixed(3)),
      rotY: Math.PI,
      interactX: c.x,
      interactZ: Number((c.z + half - interactDist).toFixed(3)),
    };
  }
  if (wall === 'W') {
    return {
      x: Number((c.x - half + wallInset).toFixed(3)),
      z: c.z,
      rotY: Math.PI / 2,
      interactX: Number((c.x - half + interactDist).toFixed(3)),
      interactZ: c.z,
    };
  }
  return {
    x: Number((c.x + half - wallInset).toFixed(3)),
    z: c.z,
    rotY: -Math.PI / 2,
    interactX: Number((c.x + half - interactDist).toFixed(3)),
    interactZ: c.z,
  };
}

// ---------- 7 DISTINCT FLOOR BLUEPRINTS (1F–7F) ----------
// Grid is 11 cols (0..10) x 11 rows (0..10), 3.2m per cell (~35.2m x 35.2m)

const FLOOR_BLUEPRINTS: readonly FloorBlueprint[] = [
  // ================= 1F: 井字形东西双环廊 (4 rooms) =================
  {
    floorNumber: 1,
    topologyTitle: '井字双环廊',
    topologySubtitle: '东西双环贯通门厅，四间一楼用房与工具房铁门',
    spawnYaw: 0,
    stairRotY: Math.PI / 2,
    stairAnnex: 'E',
    stairExitYaw: 0,
    entranceDoor: true,
    grid: [
      '###########',
      '#CC...DD.##',
      '#CC.#.DDX##',
      '##..#....##',
      '##.......##',
      '##.#...#.##',
      '#AA.....BB#',
      '#AA.#.#.BB#',
      '##..#.#..##',
      '####.S.####',
      '###########',
    ],
    rooms: {
      A: {
        code: '值班室',
        name: '老周值班室',
        archetype: 'duty_office',
        floorMaterial: 'room_wood',
        wallTheme: 'plaster',
      },
      B: {
        code: '101',
        name: '101 杂物间',
        archetype: 'storage',
        floorMaterial: 'room_concrete',
        wallTheme: 'concrete',
      },
      C: {
        code: '102',
        name: '102 老式客厅',
        archetype: 'living_room',
        floorMaterial: 'room_wood',
        wallTheme: 'plaster',
      },
      D: {
        code: '工具房',
        name: '物业工具房',
        archetype: 'electrical',
        floorMaterial: 'room_concrete',
        wallTheme: 'concrete',
      },
    },
    doors: [
      {
        id: 'door-1f-duty',
        from: [3, 6],
        to: [2, 6],
        roomKey: 'A',
        label: '老周值班室门',
        plaqueCode: '值班室',
      },
      {
        id: 'door-1f-101',
        from: [7, 6],
        to: [8, 6],
        roomKey: 'B',
        label: '101 杂物间门',
        plaqueCode: '101 杂物间',
      },
      {
        id: 'door-1f-102',
        from: [3, 1],
        to: [2, 1],
        roomKey: 'C',
        label: '102 客厅木门',
        plaqueCode: '102 客厅',
      },
      {
        id: 'door-1f-tool',
        from: [5, 1],
        to: [6, 1],
        roomKey: 'D',
        label: '物业工具房铁门',
        plaqueCode: '工具房',
        isIron: true,
        lockedByKeyId: 'key-1f-tool',
        requiredKeyLabel: '物业工具房黄铜钥匙',
      },
    ],
    keys: [
      {
        id: 'key-1f-tool',
        label: '物业工具房黄铜钥匙',
        description: '挂在 101 杂物间旧货架边，贴着「工具房」红胶布',
        col: 9,
        row: 7,
        roomKey: 'B',
      },
    ],
    breaker: null,
    meters: [
      {
        id: 'meter-1f-foyer',
        label: '1F 中央主廊电表箱',
        col: 5,
        row: 7,
        wall: 'W',
        readingText: '0101.2 kWh · 铝盘缓慢正转',
      },
      {
        id: 'meter-1f-102',
        label: '102 客厅室内分表',
        col: 1,
        row: 2,
        wall: 'W',
        roomKey: 'C',
        readingText: '0102.6 kWh · 室内分表平稳运转',
      },
      {
        id: 'meter-1f-west',
        label: '西环廊拐角分表箱',
        col: 2,
        row: 4,
        wall: 'W',
        readingText: '0104.0 kWh · 墙角返潮微鸣',
      },
      {
        id: 'meter-1f-tool',
        label: '物业工具房总分表',
        col: 7,
        row: 2,
        wall: 'E',
        roomKey: 'D',
        readingText: '0108.4 kWh · 工具房总闸回路正常',
      },
    ],
    wardrobes: [
      { id: 'wardrobe-1f-duty', label: '值班室旧木衣柜', col: 1, row: 7, backWall: 'S', roomKey: 'A' },
      { id: 'wardrobe-1f-102', label: '102 客厅双门大衣柜', col: 1, row: 1, backWall: 'N', roomKey: 'C' },
      { id: 'wardrobe-1f-101', label: '101 铁皮工具柜', col: 9, row: 6, backWall: 'N', roomKey: 'B' },
      { id: 'wardrobe-1f-corridor', label: '1F 北廊储物铁柜', col: 6, row: 3, backWall: 'N', roomKey: '' },
    ],
    batteries: [
      { id: 'bat-1f-1', label: '门厅墙角电池', col: 4, row: 8 },
      { id: 'bat-1f-2', label: '值班室桌下电池', col: 2, row: 7 },
      { id: 'bat-1f-3', label: '西环廊暗角电池', col: 3, row: 3 },
      { id: 'bat-1f-4', label: '102 客厅电视旁电池', col: 2, row: 2 },
      { id: 'bat-1f-5', label: '东环廊窗台电池', col: 8, row: 4 },
      { id: 'bat-1f-6', label: '工具房货架电池', col: 6, row: 2 },
    ],
    storyNoteCell: { col: 1, row: 6, roomLabel: '老周值班室' },
    residentDoors: [
      { unitSuffix: '01', col: 7, row: 6 },
      { unitSuffix: '02', col: 3, row: 1 },
      { unitSuffix: '03', col: 7, row: 3 },
    ],
    signs: [
      { id: 'sign-1f-entry', kind: 'floor_stencil', text: '1F 幸福里四号楼', subtext: '井字双环廊 · 查验四处电表', col: 5, row: 8, wall: 'W' },
      { id: 'sign-1f-mid', kind: 'directional', text: '← 值班室 · 102 客厅', subtext: '101 杂物间 · 工具房 →', col: 4, row: 4, wall: 'N' },
      { id: 'sign-1f-north', kind: 'directional', text: '← 102 客厅', subtext: '物业工具房 · 楼梯间 →', col: 5, row: 1, wall: 'N' },
      { id: 'sign-1f-exit', kind: 'exit_lightbox', text: '安全出口 · 2F 楼梯', subtext: 'EXIT', col: 8, row: 1, wall: 'N' },
    ],
    corridorNames: (c, r) => {
      if (r >= 8) return '1F 单元门厅';
      if (c <= 3) return '1F 西环廊';
      if (c >= 7) return r <= 2 ? '1F 东北楼梯间' : '1F 东环廊';
      if (r <= 2) return '1F 北穿廊';
      return '1F 中央纵廊';
    },
  },

  // ================= 2F: 大回字形双环筒子楼 (4 rooms) =================
  {
    floorNumber: 2,
    topologyTitle: '大回字双环筒子楼',
    topologySubtitle: '超长外环廊包围潮湿中庭墙体，厨房偷电表与配电间拉闸',
    spawnYaw: Math.PI / 2,
    stairRotY: Math.PI,
    stairAnnex: 'E',
    stairExitYaw: Math.PI / 2,
    grid: [
      '###########',
      '#.........#',
      '#.BB.#.DD.#',
      '#.BB.#.DD.#',
      '#.#.....#.#',
      '#.#.###.#.#',
      '#.#.....#.#',
      '#.AA.#.CC.#',
      '#.AA.#.CC.#',
      '#....S...X#',
      '###########',
    ],
    rooms: {
      A: {
        code: '201',
        name: '201 潮湿起居室',
        archetype: 'living_room',
        floorMaterial: 'room_wood',
        wallTheme: 'plaster',
      },
      B: {
        code: '203',
        name: '203 偷电改线厨房',
        archetype: 'kitchen',
        floorMaterial: 'room_tile',
        wallTheme: 'tile',
      },
      C: {
        code: '205',
        name: '205 废弃公共浴室',
        archetype: 'bathroom',
        floorMaterial: 'room_tile',
        wallTheme: 'tile',
      },
      D: {
        code: '配电间',
        name: '二楼配电间',
        archetype: 'electrical',
        floorMaterial: 'room_concrete',
        wallTheme: 'concrete',
      },
    },
    doors: [
      {
        id: 'door-2f-201',
        from: [1, 7],
        to: [2, 7],
        roomKey: 'A',
        label: '201 起居室木门',
        plaqueCode: '201 室',
      },
      {
        id: 'door-2f-203',
        from: [1, 2],
        to: [2, 2],
        roomKey: 'B',
        label: '203 厨房推拉门',
        plaqueCode: '203 厨房',
      },
      {
        id: 'door-2f-205',
        from: [9, 7],
        to: [8, 7],
        roomKey: 'C',
        label: '205 公共浴室门',
        plaqueCode: '205 浴室',
      },
      {
        id: 'door-2f-elec',
        from: [9, 2],
        to: [8, 2],
        roomKey: 'D',
        label: '二楼配电间铁门',
        plaqueCode: '2F 配电间',
        isIron: true,
        lockedByKeyId: 'key-2f-elec',
        requiredKeyLabel: '二楼配电间铁钥匙',
      },
    ],
    keys: [
      {
        id: 'key-2f-elec',
        label: '二楼配电间铁钥匙',
        description: '藏在 201 潮湿起居室老电视柜旁',
        col: 3,
        row: 8,
        roomKey: 'A',
      },
    ],
    breaker: {
      id: 'breaker-2f',
      label: '2F 配电间总闸刀',
      col: 7,
      row: 2,
      wall: 'W',
      roomKey: 'D',
    },
    meters: [
      {
        id: 'meter-2f-203',
        label: '203 厨房私改电表箱',
        col: 3,
        row: 3,
        wall: 'E',
        roomKey: 'B',
        readingText: '0404.4 kWh · 铝盘高频嘶鸣冒火花',
      },
      {
        id: 'meter-2f-elec',
        label: '二楼配电间总分表',
        col: 7,
        row: 3,
        wall: 'S',
        roomKey: 'D',
        readingText: '0208.1 kWh · 二楼支路主计量表',
      },
      {
        id: 'meter-2f-north',
        label: '北外环廊水电表箱',
        col: 5,
        row: 1,
        wall: 'N',
        readingText: '0204.5 kWh · 潮湿外壳渗绿锈',
      },
      {
        id: 'meter-2f-205',
        label: '205 浴室墙外分表',
        col: 7,
        row: 8,
        wall: 'W',
        roomKey: 'C',
        readingText: '0205.0 kWh · 水汽凝结滴滴答答',
      },
    ],
    wardrobes: [
      { id: 'wardrobe-2f-201', label: '201 老式大衣柜', col: 3, row: 7, backWall: 'N', roomKey: 'A' },
      { id: 'wardrobe-2f-205', label: '205 浴室更衣铁柜', col: 7, row: 7, backWall: 'N', roomKey: 'C' },
      { id: 'wardrobe-2f-203', label: '203 厨房高立橱柜', col: 3, row: 2, backWall: 'N', roomKey: 'B' },
      { id: 'wardrobe-2f-corridor', label: '2F 内廊储物铁柜', col: 6, row: 6, backWall: 'N', roomKey: '' },
    ],
    batteries: [
      { id: 'bat-2f-1', label: '西南环廊拐角电池', col: 1, row: 9 },
      { id: 'bat-2f-2', label: '201 客厅地板电池', col: 2, row: 8 },
      { id: 'bat-2f-3', label: '中庭北穿廊电池', col: 5, row: 4 },
      { id: 'bat-2f-4', label: '203 厨房灶边电池', col: 2, row: 3 },
      { id: 'bat-2f-5', label: '东北角外廊电池', col: 9, row: 1 },
      { id: 'bat-2f-6', label: '205 浴室长凳电池', col: 8, row: 8 },
    ],
    storyNoteCell: { col: 3, row: 2, roomLabel: '203 偷电改线厨房' },
    residentDoors: [
      { unitSuffix: '01', col: 1, row: 7 },
      { unitSuffix: '03', col: 1, row: 2 },
      { unitSuffix: '05', col: 9, row: 7 },
    ],
    signs: [
      { id: 'sign-2f-entry', kind: 'floor_stencil', text: '2F 潮湿抄表层', subtext: '大回字环廊 · 寻钥匙进配电间拉闸', col: 5, row: 9, wall: 'S' },
      { id: 'sign-2f-w', kind: 'directional', text: '↑ 203 偷电厨房', subtext: '201 起居室 →', col: 1, row: 5, wall: 'W' },
      { id: 'sign-2f-e', kind: 'directional', text: '↑ 二楼配电间', subtext: '← 205 公共浴室', col: 9, row: 5, wall: 'E' },
      { id: 'sign-2f-exit', kind: 'exit_lightbox', text: '安全出口 · 3F 楼梯', subtext: '需拉闸通电', col: 9, row: 9, wall: 'S' },
    ],
    corridorNames: (c, r) => {
      if (r === 1) return '2F 北外环廊';
      if (r === 9) return c >= 8 ? '2F 东南楼梯间' : '2F 南外环廊';
      if (c === 1) return '2F 西外环廊';
      if (c === 9) return '2F 东外环廊';
      return '2F 内环穿堂';
    },
  },

  // ================= 3F: 四合天井围廊·中空漏雨黑井 (4 rooms) =================
  {
    floorNumber: 3,
    topologyTitle: '四合天井围廊',
    topologySubtitle: '中空漏雨黑天井四周回廊，全层断电需寻钥匙进总配电房拉闸',
    spawnYaw: 0,
    stairRotY: -Math.PI / 2,
    stairAnnex: 'N',
    stairExitYaw: -Math.PI / 2,
    grid: [
      '###########',
      '#BB.....CC#',
      '#BB.....CC#',
      '###.....###',
      '##..VVV..##',
      '#X..VVV..##',
      '##..VVV..##',
      '###.....###',
      '#AA.....DD#',
      '#AA..S..DD#',
      '###########',
    ],
    rooms: {
      A: {
        code: '301',
        name: '301 暗室卧室',
        archetype: 'bedroom',
        floorMaterial: 'room_wood',
        wallTheme: 'plaster',
      },
      B: {
        code: '303',
        name: '303 断电户套间',
        archetype: 'living_room',
        floorMaterial: 'room_wood',
        wallTheme: 'plaster',
      },
      C: {
        code: '总配电',
        name: '三楼总配电房',
        archetype: 'electrical',
        floorMaterial: 'room_concrete',
        wallTheme: 'concrete',
      },
      D: {
        code: '储煤间',
        name: '三楼储煤间',
        archetype: 'storage',
        floorMaterial: 'room_concrete',
        wallTheme: 'concrete',
      },
    },
    doors: [
      {
        id: 'door-3f-301',
        from: [3, 8],
        to: [2, 8],
        roomKey: 'A',
        label: '301 暗室卧室门',
        plaqueCode: '301 卧室',
      },
      {
        id: 'door-3f-303',
        from: [3, 2],
        to: [2, 2],
        roomKey: 'B',
        label: '303 断电户套间门',
        plaqueCode: '303 室',
      },
      {
        id: 'door-3f-elec',
        from: [7, 2],
        to: [8, 2],
        roomKey: 'C',
        label: '三楼总配电房铁门',
        plaqueCode: '3F 总配电房',
        isIron: true,
        lockedByKeyId: 'key-3f-elec',
        requiredKeyLabel: '三楼总配电房铜钥匙',
      },
      {
        id: 'door-3f-coal',
        from: [7, 8],
        to: [8, 8],
        roomKey: 'D',
        label: '储煤间木门',
        plaqueCode: '储煤间',
      },
    ],
    keys: [
      {
        id: 'key-3f-elec',
        label: '三楼总配电房铜钥匙',
        description: '压在 301 卧室床头柜旧台历下面',
        col: 1,
        row: 9,
        roomKey: 'A',
      },
    ],
    breaker: {
      id: 'breaker-3f',
      label: '3F 总配电房高压闸刀',
      col: 9,
      row: 1,
      wall: 'N',
      roomKey: 'C',
    },
    meters: [
      {
        id: 'meter-3f-elec',
        label: '总配电房断电主表',
        col: 9,
        row: 2,
        wall: 'E',
        roomKey: 'C',
        readingText: '0000.0 kWh · 唯独 303 红灯亮着',
      },
      {
        id: 'meter-3f-303',
        label: '303 套间室内暗表',
        col: 1,
        row: 1,
        wall: 'W',
        roomKey: 'B',
        readingText: '0303.9 kWh · 表罩内侧积满焦灰',
      },
      {
        id: 'meter-3f-east',
        label: '天井东回廊分表',
        col: 8,
        row: 5,
        wall: 'E',
        readingText: '0305.4 kWh · 断电静止无声',
      },
      {
        id: 'meter-3f-coal',
        label: '储煤间墙角旧电表',
        col: 9,
        row: 9,
        wall: 'S',
        roomKey: 'D',
        readingText: '0307.1 kWh · 煤灰蒙盖表盘',
      },
    ],
    wardrobes: [
      { id: 'wardrobe-3f-301', label: '301 卧室老衣柜', col: 1, row: 8, backWall: 'N', roomKey: 'A' },
      { id: 'wardrobe-3f-303', label: '303 客厅立柜', col: 2, row: 1, backWall: 'N', roomKey: 'B' },
      { id: 'wardrobe-3f-coal', label: '储煤间铁皮柜', col: 9, row: 8, backWall: 'N', roomKey: 'D' },
      { id: 'wardrobe-3f-corridor', label: '3F 西廊储物铁柜', col: 2, row: 6, backWall: 'W', roomKey: '' },
    ],
    batteries: [
      { id: 'bat-3f-1', label: '天井南回廊电池', col: 4, row: 8 },
      { id: 'bat-3f-2', label: '301 卧室桌角电池', col: 2, row: 9 },
      { id: 'bat-3f-3', label: '天井西栏杆旁电池', col: 2, row: 4 },
      { id: 'bat-3f-4', label: '天井北回廊电池', col: 5, row: 1 },
      { id: 'bat-3f-5', label: '天井东栏杆旁电池', col: 8, row: 6 },
      { id: 'bat-3f-6', label: '储煤间煤堆旁电池', col: 8, row: 9 },
    ],
    storyNoteCell: { col: 1, row: 2, roomLabel: '303 断电户套间' },
    residentDoors: [
      { unitSuffix: '01', col: 3, row: 8 },
      { unitSuffix: '03', col: 3, row: 2 },
    ],
    signs: [
      { id: 'sign-3f-entry', kind: 'floor_stencil', text: '3F 断电层 · 中空天井', subtext: '全层拉闸 · 301寻钥匙进总配电房', col: 5, row: 9, wall: 'S' },
      { id: 'sign-3f-n', kind: 'directional', text: '← 303 断电套间', subtext: '三楼总配电房 →', col: 5, row: 1, wall: 'N' },
      { id: 'sign-3f-e', kind: 'directional', text: '↑ 总配电房', subtext: '储煤间 ↓', col: 8, row: 4, wall: 'E' },
      { id: 'sign-3f-exit', kind: 'exit_lightbox', text: '安全出口 · 4F 楼梯', subtext: '拉闸后开启', col: 1, row: 5, wall: 'W' },
    ],
    corridorNames: (c, r) => {
      if (r <= 3) return '3F 天井北围廊';
      if (r >= 7) return '3F 天井南围廊';
      if (c <= 3) return c === 1 ? '3F 西翼楼梯间' : '3F 天井西围廊';
      return '3F 天井东围廊';
    },
  },

  // ================= 4F: S 形双折多盲角迷宫 (4 rooms) =================
  {
    floorNumber: 4,
    topologyTitle: 'S 形折返盲角迷宫',
    topologySubtitle: '三段折返长廊与密集死角，多处衣柜可紧急避开怨灵',
    spawnYaw: 0,
    stairRotY: Math.PI,
    stairAnnex: 'W',
    stairExitYaw: -Math.PI / 2,
    grid: [
      '###########',
      '#X..#DD..C#',
      '###.#DD.#C#',
      '#........C#',
      '#.######.##',
      '#....#...##',
      '##.#...#..#',
      '#BB######.#',
      '#BB.......#',
      '###AA###S##',
      '###########',
    ],
    rooms: {
      A: {
        code: '401',
        name: '401 烧纸客厅',
        archetype: 'living_room',
        floorMaterial: 'room_wood',
        wallTheme: 'plaster',
      },
      B: {
        code: '402',
        name: '402 堆煤储物间',
        archetype: 'storage',
        floorMaterial: 'room_concrete',
        wallTheme: 'concrete',
      },
      C: {
        code: '观察室',
        name: '404 门前观察室',
        archetype: 'duty_office',
        floorMaterial: 'room_wood',
        wallTheme: 'plaster',
      },
      D: {
        code: '弱电井',
        name: '弱电井机房',
        archetype: 'electrical',
        floorMaterial: 'room_concrete',
        wallTheme: 'concrete',
      },
    },
    doors: [
      {
        id: 'door-4f-401',
        from: [3, 8],
        to: [3, 9],
        roomKey: 'A',
        label: '401 烧纸客厅门',
        plaqueCode: '401 室',
      },
      {
        id: 'door-4f-402',
        from: [3, 8],
        to: [2, 8],
        roomKey: 'B',
        label: '402 储物间木门',
        plaqueCode: '402 储物间',
      },
      {
        id: 'door-4f-obs',
        from: [8, 3],
        to: [9, 3],
        roomKey: 'C',
        label: '404 观察室木门',
        plaqueCode: '观察室',
      },
      {
        id: 'door-4f-weak',
        from: [5, 3],
        to: [5, 2],
        roomKey: 'D',
        label: '弱电井机房铁门',
        plaqueCode: '弱电机房',
        isIron: true,
        lockedByKeyId: 'key-4f-weak',
        requiredKeyLabel: '弱电井机房钥匙',
      },
    ],
    keys: [
      {
        id: 'key-4f-weak',
        label: '弱电井机房钥匙',
        description: '塞在 402 堆煤储物间蜂窝煤箱缝隙里',
        col: 2,
        row: 7,
        roomKey: 'B',
      },
    ],
    breaker: {
      id: 'breaker-4f',
      label: '4F 弱电机房配电闸',
      col: 6,
      row: 1,
      wall: 'N',
      roomKey: 'D',
    },
    meters: [
      {
        id: 'meter-4f-401',
        label: '401 客厅内墙电表',
        col: 4,
        row: 9,
        wall: 'E',
        roomKey: 'A',
        readingText: '0401.6 kWh · 纸灰落满表盖',
      },
      {
        id: 'meter-4f-mid',
        label: '中折廊暗角分表箱',
        col: 4,
        row: 5,
        wall: 'E',
        readingText: '0402.8 kWh · 潮湿微响',
      },
      {
        id: 'meter-4f-obs',
        label: '观察室窗边分表',
        col: 9,
        row: 1,
        wall: 'N',
        roomKey: 'C',
        readingText: '0404.4 kWh · 铝盘失控倒转',
      },
      {
        id: 'meter-4f-weak',
        label: '弱电机房总电表箱',
        col: 5,
        row: 1,
        wall: 'N',
        roomKey: 'D',
        readingText: '0404.4 kWh · 蓝白电弧爆响',
      },
    ],
    wardrobes: [
      { id: 'wardrobe-4f-401', label: '401 客厅立式衣柜', col: 3, row: 9, backWall: 'S', roomKey: 'A' },
      { id: 'wardrobe-4f-402', label: '402 储物间大柜', col: 1, row: 7, backWall: 'N', roomKey: 'B' },
      { id: 'wardrobe-4f-obs', label: '观察室档案铁柜', col: 9, row: 2, backWall: 'E', roomKey: 'C' },
      { id: 'wardrobe-4f-corridor', label: '4F 中廊储物铁柜', col: 2, row: 5, backWall: 'N', roomKey: '' },
    ],
    batteries: [
      { id: 'bat-4f-1', label: '南折廊墙脚电池', col: 6, row: 8 },
      { id: 'bat-4f-2', label: '402 煤炉旁电池', col: 2, row: 8 },
      { id: 'bat-4f-3', label: '中折西拐角电池', col: 1, row: 5 },
      { id: 'bat-4f-4', label: '中折东盲角电池', col: 7, row: 5 },
      { id: 'bat-4f-5', label: '北折廊管道下电池', col: 3, row: 3 },
      { id: 'bat-4f-6', label: '观察室书桌下电池', col: 9, row: 3 },
    ],
    storyNoteCell: { col: 1, row: 8, roomLabel: '402 堆煤储物间' },
    residentDoors: [
      { unitSuffix: '02', col: 3, row: 8 },
      { unitSuffix: '04', col: 8, row: 3 },
    ],
    signs: [
      { id: 'sign-4f-entry', kind: 'floor_stencil', text: '4F 中元折返层', subtext: 'S 形多盲角 · 善用衣柜避鬼', col: 8, row: 9, wall: 'S' },
      { id: 'sign-4f-s', kind: 'directional', text: '← 401 烧纸客厅 · 402 储物间', subtext: '北折通道 ↑', col: 5, row: 8, wall: 'N' },
      { id: 'sign-4f-n', kind: 'directional', text: '← 5F 楼梯间 · 弱电机房 ↑', subtext: '404 观察室 →', col: 5, row: 3, wall: 'S' },
      { id: 'sign-4f-exit', kind: 'exit_lightbox', text: '安全出口 · 5F 楼梯', subtext: 'EXIT', col: 2, row: 1, wall: 'N' },
    ],
    corridorNames: (c, r) => {
      if (r >= 8) return '4F 南折返廊';
      if (r >= 5) return '4F 中段盲角廊';
      if (r <= 2 && c <= 3) return '4F 西北楼梯间';
      return '4F 北折返廊';
    },
  },

  // ================= 5F: 中轴灵堂 + 左右对称翼环廊 (4 rooms) =================
  {
    floorNumber: 5,
    topologyTitle: '中轴灵堂双翼环廊',
    topologySubtitle: '白布灵堂居中，东西对称回廊暗藏戏服库与水泵房',
    spawnYaw: 0,
    stairRotY: 0,
    stairAnnex: 'N',
    stairExitYaw: Math.PI,
    grid: [
      '###########',
      '#....X....#',
      '#.BB.#.DD.#',
      '#.BB.#.DD.#',
      '#...AAA...#',
      '#.#.AAA.#.#',
      '#.#.AAA.#.#',
      '#.CC...CC.#',
      '#.#.....#.#',
      '#....S....#',
      '###########',
    ],
    rooms: {
      A: {
        code: '灵堂',
        name: '501 设灵堂屋',
        archetype: 'mourning_hall',
        floorMaterial: 'room_wood',
        wallTheme: 'plaster',
      },
      B: {
        code: '502',
        name: '502 守夜偏房',
        archetype: 'bedroom',
        floorMaterial: 'room_wood',
        wallTheme: 'plaster',
      },
      C: {
        code: '505',
        name: '505 戏服储藏室',
        archetype: 'storage',
        floorMaterial: 'room_wood',
        wallTheme: 'plaster',
      },
      D: {
        code: '水泵房',
        name: '消防水泵房',
        archetype: 'electrical',
        floorMaterial: 'room_concrete',
        wallTheme: 'concrete',
      },
    },
    doors: [
      {
        id: 'door-5f-hall-s',
        from: [5, 7],
        to: [5, 6],
        roomKey: 'A',
        label: '501 灵堂正门',
        plaqueCode: '501 灵堂',
      },
      {
        id: 'door-5f-502',
        from: [1, 2],
        to: [2, 2],
        roomKey: 'B',
        label: '502 守夜偏房门',
        plaqueCode: '502 偏房',
      },
      {
        id: 'door-5f-505w',
        from: [1, 7],
        to: [2, 7],
        roomKey: 'C',
        label: '505 戏服库西门',
        plaqueCode: '505 戏服库',
      },
      {
        id: 'door-5f-505e',
        from: [9, 7],
        to: [8, 7],
        roomKey: 'C',
        label: '505 戏服库东门',
        plaqueCode: '505 东库',
      },
      {
        id: 'door-5f-pump',
        from: [9, 2],
        to: [8, 2],
        roomKey: 'D',
        label: '消防水泵房铁门',
        plaqueCode: '消防泵房',
        isIron: true,
        lockedByKeyId: 'key-5f-pump',
        requiredKeyLabel: '消防水泵房铁钥匙',
      },
    ],
    keys: [
      {
        id: 'key-5f-pump',
        label: '消防水泵房铁钥匙',
        description: '压在 502 守夜偏房折凳上，沾着白色纸灰',
        col: 3,
        row: 3,
        roomKey: 'B',
      },
    ],
    breaker: {
      id: 'breaker-5f',
      label: '5F 水泵房总配电闸',
      col: 7,
      row: 2,
      wall: 'W',
      roomKey: 'D',
    },
    meters: [
      {
        id: 'meter-5f-hall',
        label: '501 灵堂香案侧电表',
        col: 6,
        row: 4,
        wall: 'N',
        roomKey: 'A',
        readingText: '0404.0 kWh · 铝盘倒转渗满白灰',
      },
      {
        id: 'meter-5f-505',
        label: '505 戏服库内墙分表',
        col: 3,
        row: 7,
        wall: 'S',
        roomKey: 'C',
        readingText: '0505.2 kWh · 隐约传出胡琴弦音',
      },
      {
        id: 'meter-5f-pump',
        label: '消防水泵房高压表',
        col: 7,
        row: 3,
        wall: 'S',
        roomKey: 'D',
        readingText: '0404.4 kWh · 泵房表盘狂转爆弧',
      },
      {
        id: 'meter-5f-west',
        label: '西翼白事长廊分表',
        col: 1,
        row: 5,
        wall: 'W',
        readingText: '0502.4 kWh · 正常慢转',
      },
    ],
    wardrobes: [
      { id: 'wardrobe-5f-502', label: '502 偏房老木衣柜', col: 3, row: 2, backWall: 'N', roomKey: 'B' },
      { id: 'wardrobe-5f-hall', label: '灵堂角落供品大柜', col: 4, row: 4, backWall: 'N', roomKey: 'A' },
      { id: 'wardrobe-5f-505', label: '505 戏班大衣箱柜', col: 7, row: 7, backWall: 'S', roomKey: 'C' },
      { id: 'wardrobe-5f-corridor', label: '5F 东廊储物铁柜', col: 9, row: 4, backWall: 'E', roomKey: '' },
    ],
    batteries: [
      { id: 'bat-5f-1', label: '南门厅白灯下电池', col: 3, row: 9 },
      { id: 'bat-5f-2', label: '501 灵堂供桌下电池', col: 5, row: 5 },
      { id: 'bat-5f-3', label: '西翼环廊电池', col: 1, row: 4 },
      { id: 'bat-5f-4', label: '东翼环廊电池', col: 9, row: 5 },
      { id: 'bat-5f-5', label: '北楼梯口电池', col: 4, row: 1 },
      { id: 'bat-5f-6', label: '505 东库戏箱电池', col: 8, row: 7 },
    ],
    storyNoteCell: { col: 4, row: 6, roomLabel: '501 设灵堂屋' },
    residentDoors: [
      { unitSuffix: '01', col: 5, row: 7 },
      { unitSuffix: '02', col: 1, row: 2 },
      { unitSuffix: '05', col: 1, row: 7 },
    ],
    signs: [
      { id: 'sign-5f-entry', kind: 'floor_stencil', text: '5F 白事层 · 中轴灵堂', subtext: '切勿轻信黑章补充通知', col: 5, row: 9, wall: 'S' },
      { id: 'sign-5f-mid', kind: 'directional', text: '← 西翼 502 偏房', subtext: '东翼消防泵房 →', col: 4, row: 7, wall: 'N' },
      { id: 'sign-5f-exit', kind: 'exit_lightbox', text: '安全出口 · 6F 404回廊', subtext: '需泵房拉闸', col: 3, row: 1, wall: 'N' },
    ],
    corridorNames: (c, r) => {
      if (r <= 1) return '5F 北翼楼梯间';
      if (r >= 9) return '5F 南白事门厅';
      if (c <= 2) return '5F 西翼白事环廊';
      if (c >= 8) return '5F 东翼白事环廊';
      return '5F 灵堂外环';
    },
  },

  // ================= 6F: 8 字错位双环回廊 + 可进入 404 室内部 (5 rooms) =================
  {
    floorNumber: 6,
    topologyTitle: '8 字错位双环 · 404 室开放',
    topologySubtitle: '五间可进房间与终极 404 室内部，寻焦黑铜钥匙推开 404 铁门',
    spawnYaw: Math.PI / 2,
    stairRotY: -Math.PI / 2,
    stairAnnex: 'N',
    stairExitYaw: Math.PI,
    grid: [
      '###########',
      '#...EEE..X#',
      '#.#.EEE.#.#',
      '#.#.....#.#',
      '#.CC.#.DD.#',
      '#....#....#',
      '#.AA.#.BB.#',
      '#.#.....#.#',
      '#.#.###.#.#',
      '#....S....#',
      '###########',
    ],
    rooms: {
      A: {
        code: '留宿间',
        name: '老周留宿间',
        archetype: 'duty_office',
        floorMaterial: 'room_wood',
        wallTheme: 'plaster',
      },
      B: {
        code: '601',
        name: '601 猫眼暗间',
        archetype: 'bedroom',
        floorMaterial: 'room_wood',
        wallTheme: 'plaster',
      },
      C: {
        code: '603',
        name: '603 焦黑起火点',
        archetype: 'kitchen',
        floorMaterial: 'room_burnt',
        wallTheme: 'burnt',
      },
      D: {
        code: '水表室',
        name: '水表控制室',
        archetype: 'electrical',
        floorMaterial: 'room_concrete',
        wallTheme: 'concrete',
      },
      E: {
        code: '404',
        name: '404 室内部',
        archetype: 'room_404',
        floorMaterial: 'room_burnt',
        wallTheme: 'burnt',
      },
    },
    doors: [
      {
        id: 'door-6f-zhou',
        from: [3, 7],
        to: [3, 6],
        roomKey: 'A',
        label: '老周留宿间门',
        plaqueCode: '留宿间',
      },
      {
        id: 'door-6f-601',
        from: [7, 7],
        to: [7, 6],
        roomKey: 'B',
        label: '601 猫眼暗间门',
        plaqueCode: '601 室',
      },
      {
        id: 'door-6f-603',
        from: [3, 5],
        to: [3, 4],
        roomKey: 'C',
        label: '603 焦黑厨房门',
        plaqueCode: '603 起火点',
      },
      {
        id: 'door-6f-water',
        from: [7, 5],
        to: [7, 4],
        roomKey: 'D',
        label: '水表控制室铁门',
        plaqueCode: '水表控制室',
        isIron: true,
      },
      {
        id: 'door-6f-404',
        from: [5, 3],
        to: [5, 2],
        roomKey: 'E',
        label: '404 室防盗铁门',
        plaqueCode: '404 室',
        isIron: true,
        isDoor404: true,
        lockedByKeyId: 'key-6f-404',
        requiredKeyLabel: '焦黑 404 铜钥匙',
      },
    ],
    keys: [
      {
        id: 'key-6f-404',
        label: '焦黑 404 铜钥匙',
        description: '在 603 焦黑起火点烧熔的电线槽下发现，齿纹焦黑',
        col: 2,
        row: 4,
        roomKey: 'C',
      },
    ],
    breaker: {
      id: 'breaker-6f',
      label: '6F 水表控制室总闸',
      col: 8,
      row: 4,
      wall: 'E',
      roomKey: 'D',
    },
    meters: [
      {
        id: 'meter-6f-601',
        label: '601 猫眼暗间分表',
        col: 8,
        row: 6,
        wall: 'E',
        roomKey: 'B',
        readingText: '0000.0 kWh · 仅 601 红灯刺眼',
      },
      {
        id: 'meter-6f-603',
        label: '603 起火点狂转电表',
        col: 2,
        row: 4,
        wall: 'W',
        roomKey: 'C',
        readingText: '0404.4 kWh · 焦黑铜线直冒电弧',
      },
      {
        id: 'meter-6f-water',
        label: '水表控制室总分表',
        col: 7,
        row: 4,
        wall: 'N',
        roomKey: 'D',
        readingText: '0606.8 kWh · 正常平稳运转',
      },
      {
        id: 'meter-6f-404',
        label: '404 室内部总电表箱',
        col: 5,
        row: 1,
        wall: 'N',
        roomKey: 'E',
        readingText: '0404.0 kWh · 倒转渗灰，箱门内侧写满"老周"',
      },
    ],
    wardrobes: [
      { id: 'wardrobe-6f-zhou', label: '留宿间老木衣柜', col: 2, row: 6, backWall: 'W', roomKey: 'A' },
      { id: 'wardrobe-6f-601', label: '601 暗间高衣柜', col: 8, row: 6, backWall: 'N', roomKey: 'B' },
      { id: 'wardrobe-6f-404', label: '404 室焦黑大衣柜', col: 4, row: 1, backWall: 'W', roomKey: 'E' },
      { id: 'wardrobe-6f-corridor', label: '6F 404 廊储物铁柜', col: 6, row: 3, backWall: 'N', roomKey: '' },
    ],
    batteries: [
      { id: 'bat-6f-1', label: '南环廊转角电池', col: 1, row: 9 },
      { id: 'bat-6f-2', label: '老周留宿间床底电池', col: 3, row: 6 },
      { id: 'bat-6f-3', label: '西环北段电池', col: 1, row: 3 },
      { id: 'bat-6f-4', label: '404 门前血灯下电池', col: 4, row: 3 },
      { id: 'bat-6f-5', label: '东环廊管道下电池', col: 9, row: 5 },
      { id: 'bat-6f-6', label: '404 室内收音机旁电池', col: 6, row: 2 },
    ],
    storyNoteCell: { col: 2, row: 6, roomLabel: '老周留宿间' },
    residentDoors: [
      { unitSuffix: '01', col: 7, row: 7 },
      { unitSuffix: '404', col: 5, row: 3 },
    ],
    signs: [
      { id: 'sign-6f-entry', kind: 'floor_stencil', text: '6F 404 错位双环', subtext: '603 寻焦黑钥匙 · 推开 404 铁门', col: 5, row: 9, wall: 'S' },
      { id: 'sign-6f-w', kind: 'directional', text: '↑ 603 起火点 · 404 室', subtext: '老周留宿间 →', col: 1, row: 5, wall: 'W' },
      { id: 'sign-6f-e', kind: 'directional', text: '↑ 7F 天台楼梯 · 水表室', subtext: '← 601 猫眼暗间', col: 9, row: 5, wall: 'E' },
      { id: 'sign-6f-exit', kind: 'exit_lightbox', text: '安全出口 · 7F 天台', subtext: '拉闸且查完 404', col: 8, row: 1, wall: 'N' },
    ],
    corridorNames: (c, r) => {
      if (r <= 1 && c >= 8) return '6F 东北天台楼梯间';
      if (r <= 3 && c >= 3 && c <= 7) return '6F 404 门前血光廊';
      if (r >= 9) return '6F 南环入口廊';
      if (c <= 2) return '6F 西环廊';
      if (c >= 8) return '6F 东环廊';
      return '6F 中央错位穿廊';
    },
  },

  // ================= 7F: 露天错落屋面 + 独立屋面机房群 (3 rooftop rooms) =================
  {
    floorNumber: 7,
    topologyTitle: '露天屋面与机房群',
    topologySubtitle: '冷雨夜空下的混凝土屋面与三座独立机房，拉通总闸核对顶层总表',
    openSky: true,
    spawnYaw: 0,
    stairRotY: 0,
    stairAnnex: 'N',
    stairExitYaw: Math.PI,
    grid: [
      '###########',
      '#.CCC..X..#',
      '#.CCC.....#',
      '#.........#',
      '#.AA...BB.#',
      '#.AA...BB.#',
      '#.........#',
      '##.......##',
      '###.....###',
      '####.S.####',
      '###########',
    ],
    rooms: {
      A: {
        code: '水箱房',
        name: '电梯水箱机房',
        archetype: 'rooftop_pump',
        floorMaterial: 'room_concrete',
        wallTheme: 'concrete',
      },
      B: {
        code: '晾晒棚',
        name: '旧物晾晒棚',
        archetype: 'storage',
        floorMaterial: 'room_concrete',
        wallTheme: 'concrete',
      },
      C: {
        code: '总电房',
        name: '天台总配电室',
        archetype: 'electrical',
        floorMaterial: 'room_concrete',
        wallTheme: 'concrete',
      },
    },
    doors: [
      {
        id: 'door-7f-tank',
        from: [4, 5],
        to: [3, 5],
        roomKey: 'A',
        label: '电梯水箱机房铁门',
        plaqueCode: '水箱机房',
        isIron: true,
      },
      {
        id: 'door-7f-shed',
        from: [6, 5],
        to: [7, 5],
        roomKey: 'B',
        label: '旧物晾晒棚门',
        plaqueCode: '晾晒棚',
      },
      {
        id: 'door-7f-master',
        from: [3, 3],
        to: [3, 2],
        roomKey: 'C',
        label: '天台总配电室铁门',
        plaqueCode: '总配电室',
        isIron: true,
        lockedByKeyId: 'key-7f-master',
        requiredKeyLabel: '天台总配电室铜钥匙',
      },
    ],
    keys: [
      {
        id: 'key-7f-master',
        label: '天台总配电室铜钥匙',
        description: '挂在电梯水箱机房锈蚀阀门旁边',
        col: 2,
        row: 4,
        roomKey: 'A',
      },
    ],
    breaker: {
      id: 'breaker-7f',
      label: '全楼 7F 顶层总配电闸',
      col: 2,
      row: 1,
      wall: 'W',
      roomKey: 'C',
    },
    meters: [
      {
        id: 'meter-7f-tank',
        label: '水箱机房水泵电表',
        col: 2,
        row: 5,
        wall: 'W',
        roomKey: 'A',
        readingText: '0701.5 kWh · 水泵嗡鸣正常',
      },
      {
        id: 'meter-7f-shed',
        label: '旧物棚照明分表',
        col: 8,
        row: 4,
        wall: 'E',
        roomKey: 'B',
        readingText: '0702.0 kWh · 雨丝浸湿表框',
      },
      {
        id: 'meter-7f-master',
        label: '四〇四 · 全楼总表',
        col: 4,
        row: 1,
        wall: 'E',
        roomKey: 'C',
        readingText: '0404.0 kWh · 倒转，三个月没停过',
      },
      {
        id: 'meter-7f-east',
        label: '东女儿墙防水总表箱',
        col: 9,
        row: 2,
        wall: 'E',
        readingText: '0709.9 kWh · 雨水顺铁盒下淌',
      },
    ],
    wardrobes: [
      { id: 'wardrobe-7f-tank', label: '水箱房检修铁柜', col: 3, row: 4, backWall: 'N', roomKey: 'A' },
      { id: 'wardrobe-7f-shed', label: '晾晒棚旧木柜', col: 8, row: 5, backWall: 'S', roomKey: 'B' },
      { id: 'wardrobe-7f-corridor', label: '7F 屋面防雨储物铁柜', col: 5, row: 2, backWall: 'W', roomKey: '' },
    ],
    batteries: [
      { id: 'bat-7f-1', label: '天台入口雨地电池', col: 5, row: 8 },
      { id: 'bat-7f-2', label: '水箱机房门口电池', col: 4, row: 6 },
      { id: 'bat-7f-3', label: '晾晒棚角落电池', col: 7, row: 4 },
      { id: 'bat-7f-4', label: '总配电室外雨池电池', col: 5, row: 3 },
    ],
    storyNoteCell: null,
    residentDoors: [{ unitSuffix: '404', col: 7, row: 1 }],
    signs: [
      { id: 'sign-7f-entry', kind: 'floor_stencil', text: '7F 顶层露天屋面', subtext: '水箱房寻钥匙 · 全楼总闸在总配电室', col: 5, row: 9, wall: 'S' },
      { id: 'sign-7f-exit', kind: 'exit_lightbox', text: '天台总表核结出口', subtext: 'FINISH PATROL', col: 9, row: 1, wall: 'N' },
    ],
    corridorNames: (c, r) => {
      if (r <= 2 && c >= 6) return '7F 天台出口屋面';
      if (r >= 8) return '7F 天台入口平台';
      if (c <= 4) return '7F 西侧雨夜屋面';
      return '7F 东侧雨夜屋面';
    },
  },
];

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
    x1: Number(x1.toFixed(3)),
    z1: Number(z1.toFixed(3)),
    x2: Number(x2.toFixed(3)),
    z2: Number(z2.toFixed(3)),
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
  return {
    id: w.id,
    minX: Number((Math.min(w.x1, w.x2) - halfT).toFixed(3)),
    maxX: Number((Math.max(w.x1, w.x2) + halfT).toFixed(3)),
    minZ: Number((Math.min(w.z1, w.z2) - halfT).toFixed(3)),
    maxZ: Number((Math.max(w.z1, w.z2) + halfT).toFixed(3)),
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
    if (r < 0 || r >= GRID_ROWS || c < 0 || c >= GRID_COLS) return '#';
    return bp.grid[r][c] ?? '#';
  };

  // 1. Scan cells -> Slabs, Spawn, Stairwell, Courtyards, Room cell lists
  for (let r = 0; r < GRID_ROWS; r++) {
    for (let c = 0; c < GRID_COLS; c++) {
      const ch = gridChar(c, r);
      const { x, z } = cellToWorld(c, r);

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

  // 2. Build Walls & Doorway Openings (deduplicated per edge)
  const emittedEdges = new Set<string>();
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
    const key = doorKey(c1, r1, c2, r2);
    if (emittedEdges.has(key)) return;
    emittedEdges.add(key);

    const ch1 = gridChar(c1, r1);
    const ch2 = gridChar(c2, r2);
    const w1 = isWalkableChar(ch1);
    const w2 = isWalkableChar(ch2);
    if (!w1 && !w2) return;

    const room1 = isRoomChar(ch1) ? ch1 : null;
    const room2 = isRoomChar(ch2) ? ch2 : null;
    // Same zone walkable neighbors (corridor-corridor or same-room) -> open passage, no wall
    if (w1 && w2 && room1 === room2) return;

    const p1 = cellToWorld(c1, r1);
    const isHorizontal = c1 === c2; // wall runs along X (between row r1 and r2)
    const edgeMidX = isHorizontal ? p1.x : (p1.x + cellToWorld(c2, r2).x) / 2;
    const edgeMidZ = isHorizontal ? (p1.z + cellToWorld(c2, r2).z) / 2 : p1.z;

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

  for (let r = 0; r < GRID_ROWS; r++) {
    for (let c = 0; c < GRID_COLS; c++) {
      processEdge(c, r, c, r - 1);
      processEdge(c, r, c, r + 1);
      processEdge(c, r, c - 1, r);
      processEdge(c, r, c + 1, r);
    }
  }

  // 2b. Real stairwell annex bay behind the fire door: walkable concrete slab, enclosing
  // side/end walls, and an invisible stair-foot barricade (the flight itself is blocked).
  const stairWorld = cellToWorld(stairCell.col, stairCell.row);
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

  // 3. Compile Rooms Summary
  const rooms: CompiledRoomInfo[] = Object.entries(bp.rooms).map(([key, rbp]) => {
    const cells = roomCellMap.get(key) ?? [];
    const avgX = cells.length > 0 ? cells.reduce((s, v) => s + v.x, 0) / cells.length : 0;
    const avgZ = cells.length > 0 ? cells.reduce((s, v) => s + v.z, 0) / cells.length : 0;
    const wardrobeCells = bp.wardrobes
      .filter((wardrobe) => wardrobe.roomKey === key)
      .map((wardrobe) => cellToWorld(wardrobe.col, wardrobe.row));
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
    const c = cellToWorld(k.col, k.row);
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

  const breaker: CompiledBreakerSpec | null = bp.breaker
    ? (() => {
        const m = mountOnCellWall(bp.breaker.col, bp.breaker.row, bp.breaker.wall, 0.16, 0.95);
        return {
          id: bp.breaker.id,
          label: bp.breaker.label,
          roomKey: bp.breaker.roomKey ?? '',
          x: m.x,
          y: 1.48,
          z: m.z,
          rotY: m.rotY,
          interactX: m.interactX,
          interactZ: m.interactZ,
        };
      })()
    : null;

  const meters: MeterBoxSpec[] = bp.meters.map((m) => {
    const mount = mountOnCellWall(m.col, m.row, m.wall, 0.15, 0.95);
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
    const mount = mountOnCellWall(w.col, w.row, w.backWall, 0.46, 1.32);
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
  const furnitureOverlaps = (a: Aabb2D, b: Aabb2D): boolean =>
    a.minX < b.maxX && a.maxX > b.minX && a.minZ < b.maxZ && a.maxZ > b.minZ;
  for (const room of rooms) {
    if (room.archetype !== 'bedroom' || room.cells.length === 0) continue;
    const roomWardrobes = wardrobes.filter((wardrobe) => wardrobe.roomKey === room.key);
    const roomDoors = doors.filter((door) => door.roomKey === room.key);
    const halfW = 0.55;
    const halfD = 0.74;
    const pointInsideRoom = (x: number, z: number): boolean =>
      room.cells.some(
        (cell) =>
          Math.abs(x - cell.x) <= CELL_SIZE * 0.5 - 0.01 &&
          Math.abs(z - cell.z) <= CELL_SIZE * 0.5 - 0.01
      );
    const bedFits = (x: number, z: number): boolean => {
      const bed: Aabb2D = {
        id: `furniture-${room.key}-probe`,
        minX: x - halfW,
        maxX: x + halfW,
        minZ: z - halfD,
        maxZ: z + halfD,
      };
      if (
        !pointInsideRoom(bed.minX, bed.minZ) ||
        !pointInsideRoom(bed.minX, bed.maxZ) ||
        !pointInsideRoom(bed.maxX, bed.minZ) ||
        !pointInsideRoom(bed.maxX, bed.maxZ)
      ) {
        return false;
      }
      if (staticWallColliders.some((wall) => furnitureOverlaps(bed, wall))) {
        return false;
      }
      for (const wardrobe of roomWardrobes) {
        if (furnitureOverlaps(bed, wardrobe.collider)) return false;
        const nearestX = Math.max(bed.minX, Math.min(wardrobe.interactX, bed.maxX));
        const nearestZ = Math.max(bed.minZ, Math.min(wardrobe.interactZ, bed.maxZ));
        if (
          Math.hypot(wardrobe.interactX - nearestX, wardrobe.interactZ - nearestZ) <
          PLAYER_RADIUS + 0.03
        ) {
          return false;
        }
      }
      for (const door of roomDoors) {
        const geometry = compiledDoorGeometry(door);
        for (let step = 0; step <= 8; step++) {
          const angle = (door.openAngle * step) / 8;
          if (
            buildDoorLeafAabbs(geometry, angle).some((leaf) =>
              furnitureOverlaps(bed, leaf)
            )
          ) {
            return false;
          }
        }
      }
      return true;
    };

    if (bedFits(room.furnitureAnchorX, room.furnitureAnchorZ)) continue;

    const minCellX = Math.min(...room.cells.map((cell) => cell.x)) - CELL_SIZE * 0.5;
    const maxCellX = Math.max(...room.cells.map((cell) => cell.x)) + CELL_SIZE * 0.5;
    const minCellZ = Math.min(...room.cells.map((cell) => cell.z)) - CELL_SIZE * 0.5;
    const maxCellZ = Math.max(...room.cells.map((cell) => cell.z)) + CELL_SIZE * 0.5;
    let bestX = room.furnitureAnchorX;
    let bestZ = room.furnitureAnchorZ;
    let bestDoorClearance = -1;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (let x = minCellX + halfW; x <= maxCellX - halfW + 1e-6; x += 0.1) {
      for (let z = minCellZ + halfD; z <= maxCellZ - halfD + 1e-6; z += 0.1) {
        if (!bedFits(x, z)) continue;
        const doorClearance =
          roomDoors.length > 0
            ? Math.min(
                ...roomDoors.map((door) => Math.hypot(x - door.x, z - door.z))
              )
            : Number.POSITIVE_INFINITY;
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
      room.furnitureAnchorX = Number(bestX.toFixed(3));
      room.furnitureAnchorZ = Number(bestZ.toFixed(3));
    }
  }

  const batteries: BatteryPickupSpec[] = bp.batteries.map((b) => {
    const c = cellToWorld(b.col, b.row);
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
        const c = cellToWorld(bp.storyNoteCell.col, bp.storyNoteCell.row);
        return {
          x: Number((c.x - 0.32).toFixed(3)),
          z: Number((c.z + 0.24).toFixed(3)),
          roomLabel: bp.storyNoteCell.roomLabel,
        };
      })()
    : null;

  const residentDoors: ResidentDoorAnchor[] = bp.residentDoors.map((rd) => {
    const c = cellToWorld(rd.col, rd.row);
    return {
      unitSuffix: rd.unitSuffix,
      zone: 'main_corridor',
      x: c.x,
      z: c.z,
    };
  });

  const signs: CompiledSignSpec[] = bp.signs.map((s) => {
    const mount = mountOnCellWall(s.col, s.row, s.wall, 0.13, 0.8);
    return {
      id: s.id,
      kind: s.kind,
      text: s.text,
      subtext: s.subtext,
      x: mount.x,
      y: s.kind === 'exit_lightbox' ? 2.58 : s.kind === 'floor_stencil' ? 1.85 : 1.92,
      z: mount.z,
      rotY: mount.rotY,
    };
  });

  // Also add an enamel room plaque beside every doorway on the corridor side!
  for (const d of doors) {
    const normalX = Math.sin(d.rotY);
    const normalZ = Math.cos(d.rotY);
    const tangentX = Math.cos(d.rotY);
    const tangentZ = -Math.sin(d.rotY);
    signs.push({
      id: `plaque-${d.id}`,
      kind: 'room_plaque',
      text: d.plaqueCode,
      x: Number((d.x + tangentX * 0.84 + normalX * 0.12).toFixed(3)),
      y: 1.78,
      z: Number((d.z + tangentZ * 0.84 + normalZ * 0.12).toFixed(3)),
      rotY: d.rotY,
    });
  }

  // 5. Auto-generate Ghost Corner Peek Anchors at corridor T-junctions & L-turns
  const ghostAnchors: GhostCornerAnchor[] = [];
  for (let r = 1; r < GRID_ROWS - 1; r++) {
    for (let c = 1; c < GRID_COLS - 1; c++) {
      if (gridChar(c, r) !== '.') continue;
      const nOpen = gridChar(c, r - 1) === '.';
      const sOpen = gridChar(c, r + 1) === '.';
      const wOpen = gridChar(c - 1, r) === '.';
      const eOpen = gridChar(c + 1, r) === '.';
      const openCount = Number(nOpen) + Number(sOpen) + Number(wOpen) + Number(eOpen);
      const isTurn = (nOpen || sOpen) && (wOpen || eOpen);
      if (isTurn && openCount >= 2 && ghostAnchors.length < 10) {
        const pos = cellToWorld(c, r);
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

  const spawnWorld = cellToWorld(spawnCell.col, spawnCell.row);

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
    meters,
    wardrobes,
    batteries,
    storyNotePos,
    residentDoors,
    signs,
    lamps,
    ghostAnchors,
    courtyardCells,
    grid: bp.grid,
    cellNames,
  };

  compiledCache.set(clamped, compiled);
  return compiled;
}

/**
 * Returns the exact human-readable room or corridor name for the player's current position on any floor.
 */
export function detectFloorLocationName(
  floor: CompiledFloorData,
  x: number,
  z: number
): { label: string; roomKey: string | null; isAtStairwell: boolean } {
  const { col, row } = worldToCell(x, z);
  const ch = floor.grid[row]?.[col] ?? '#';
  const key = `${col},${row}`;
  const label = floor.cellNames[key] ?? `${floor.floorNumber}F 走廊`;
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
  const result: Aabb2D[] = [...floor.staticWallColliders];
  result.push(...buildRoomFurnitureColliders(floor.rooms));
  for (let i = 0; i < floor.doors.length; i++) {
    const d = floor.doors[i];
    const angle =
      doorAngles[d.id] ?? (openDoorIds.has(d.id) ? d.openAngle : 0);
    result.push(...buildDoorLeafAabbs(compiledDoorGeometry(d), angle));
    if (Math.abs(angle) < 0.08) result.push(d.closedCollider);
  }
  for (let i = 0; i < floor.wardrobes.length; i++) {
    const w = floor.wardrobes[i];
    if (w.id !== hidingWardrobeId) {
      result.push(w.collider);
    }
  }
  const stairAngle =
    specialDoorAngles.stair ?? (stairDoorOpen ? STAIR_DOOR_OPEN_ANGLE : 0);
  result.push(...buildDoorLeafAabbs(stairDoorGeometry(floor), stairAngle));
  if (Math.abs(stairAngle) < 0.08) result.push(floor.stairwell.doorCollider);

  if (floor.entranceDoor) {
    const entranceAngle = specialDoorAngles.entrance ?? 0;
    const entranceGeometry = entranceDoorGeometry(floor);
    if (entranceGeometry) {
      result.push(...buildDoorLeafAabbs(entranceGeometry, entranceAngle));
    }
    if (Math.abs(entranceAngle) < 0.08) result.push(floor.entranceDoor.doorCollider);
  }
  result.push(...buildMeterDoorColliders(floor, specialDoorAngles.meters ?? {}));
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
    openAngle: STAIR_DOOR_OPEN_ANGLE,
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
  meter: MeterBoxSpec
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
    hingeLocalX: -0.38,
    planeLocalZ: 0.13,
    leafDir: 1,
    thickness: 0.03,
  };
}

export function buildMeterDoorColliders(
  floor: CompiledFloorData,
  meterAngles: Readonly<Record<string, number>>
): Aabb2D[] {
  const colliders: Aabb2D[] = [];
  for (const meter of floor.meters) {
    const angle = meterAngles[meter.id] ?? 0;
    colliders.push(...buildDoorLeafAabbs(meterDoorGeometry(floor, meter), angle, 4));
  }
  return colliders;
}

export function buildRoomFurnitureColliders(rooms: readonly CompiledRoomInfo[]): Aabb2D[] {
  const colliders: Aabb2D[] = [];
  for (const room of rooms) {
    const originX = room.furnitureAnchorX;
    const originZ = room.furnitureAnchorZ;
    const boxesByArchetype: [number, number, number, number][] =
      room.archetype === 'bathroom'
        ? [[-0.59, -0.33, 1.18, 0.66], [-0.58, -0.34, 0.2, 0.2]]
        : room.archetype === 'electrical' || room.archetype === 'rooftop_pump'
          ? [[-0.38, -0.29, 0.76, 0.58], [-0.36, -0.22, 0.72, 0.44]]
          : room.archetype === 'mourning_hall'
            ? [[-0.7, -0.33, 1.4, 0.66]]
            : room.archetype === 'bedroom'
              ? [[-0.56, -0.76, 1.12, 1.52]]
              : [];
    for (const [offsetX, offsetZ, width, depth] of boxesByArchetype) {
      const minX = originX + offsetX;
      const minZ = originZ + offsetZ;
      colliders.push({
        id: `furniture-${room.key}-${colliders.length}`,
        minX: Number(minX.toFixed(3)),
        maxX: Number((minX + width).toFixed(3)),
        minZ: Number(minZ.toFixed(3)),
        maxZ: Number((minZ + depth).toFixed(3)),
      });
    }
  }
  return colliders;
}

export function buildDoorLeafColliders(door: CompiledDoorSpec, openRatio: number): Aabb2D[] {
  const ratio = Math.max(0, Math.min(1, openRatio));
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
    const hw = slab.width / 2 - 0.36;
    const hd = slab.depth / 2 - 0.36;
    const cx = Math.max(slab.centerX - hw, Math.min(slab.centerX + hw, x));
    const cz = Math.max(slab.centerZ - hd, Math.min(slab.centerZ + hd, z));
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
 * Proximity finders for interactive doors, keys, breaker, and wardrobes.
 */
export function findNearestDoor(
  floor: CompiledFloorData,
  x: number,
  z: number,
  maxRadius = 2.05
): CompiledDoorSpec | null {
  let best: CompiledDoorSpec | null = null;
  let bestD = maxRadius;
  for (const d of floor.doors) {
    const dist = Math.hypot(d.interactX - x, d.interactZ - z);
    if (dist <= bestD) {
      bestD = dist;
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
  let bestD = maxRadius;
  for (const k of floor.keys) {
    if (collectedKeyIds.has(k.id)) continue;
    const dist = Math.hypot(k.x - x, k.z - z);
    if (dist <= bestD) {
      bestD = dist;
      best = k;
    }
  }
  return best;
}

export function findNearbyBreaker(
  floor: CompiledFloorData,
  x: number,
  z: number,
  maxRadius = 2.05
): CompiledBreakerSpec | null {
  if (!floor.breaker) return null;
  const dist = Math.hypot(floor.breaker.interactX - x, floor.breaker.interactZ - z);
  return dist <= maxRadius ? floor.breaker : null;
}

export function findNearestWardrobe(
  floor: CompiledFloorData,
  x: number,
  z: number,
  maxRadius = 1.95
): CompiledWardrobeSpec | null {
  let best: CompiledWardrobeSpec | null = null;
  let bestD = maxRadius;
  for (const w of floor.wardrobes) {
    const dist = Math.hypot(w.interactX - x, w.interactZ - z);
    if (dist <= bestD) {
      bestD = dist;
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
  let best: { anchor: ResidentDoorAnchor; distance: number } | null = null;
  for (const anchor of floor.residentDoors) {
    const dist = Math.hypot(anchor.x - x, anchor.z - z);
    if (dist <= maxRadius && (!best || dist < best.distance)) {
      best = { anchor, distance: Number(dist.toFixed(3)) };
    }
  }
  return best;
}
