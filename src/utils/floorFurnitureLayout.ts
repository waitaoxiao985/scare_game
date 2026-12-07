/**
 * @module floorFurnitureLayout
 * Pure-TypeScript declarative 1F antique Chinese furniture placements & AABB collider builder
 * (Dept 2 — Core Gameplay / Dept 3 — 3D Scene integration).
 * Zero React or Three.js dependencies so `npm test` (`tsx --test`) runs directly.
 */
import type { Aabb2D } from './floorLayout';

export type FurnitureKind =
  | 'furn_luohan_bed'
  | 'furn_console_table'
  | 'furn_desk'
  | 'furn_shelf_cabinet'
  | 'furn_armchair'
  | 'furn_tea_table'
  | 'furn_stool'
  | 'furn_screen'
  | 'furn_rug'
  | 'furn_lantern';

export interface FurnitureDimensions {
  /** Exported GLB width along local X axis (meters). */
  widthX: number;
  /** Exported GLB height along local Y axis (meters). */
  heightY: number;
  /** Exported GLB depth along local Z axis (meters; front faces +Z). */
  depthZ: number;
}

/**
 * Exported Three.js bounding dimensions (`widthX x heightY x depthZ` in meters)
 * for each normalized `public/models/furn_*.glb` asset (grounded at minY=0, centered X=0/Z=0).
 */
export const FURNITURE_DIMENSIONS: Readonly<Record<FurnitureKind, FurnitureDimensions>> = {
  furn_luohan_bed: { widthX: 1.9, heightY: 0.715, depthZ: 0.805 },
  furn_console_table: { widthX: 2.088, heightY: 0.802, depthZ: 0.412 },
  furn_desk: { widthX: 1.744, heightY: 0.785, depthZ: 0.456 },
  furn_shelf_cabinet: { widthX: 0.92, heightY: 2.1, depthZ: 0.536 },
  furn_armchair: { widthX: 0.577, heightY: 1.08, depthZ: 0.537 },
  furn_tea_table: { widthX: 0.72, heightY: 0.427, depthZ: 0.715 },
  furn_stool: { widthX: 0.427, heightY: 0.45, depthZ: 0.361 },
  furn_screen: { widthX: 1.435, heightY: 1.92, depthZ: 0.288 },
  furn_rug: { widthX: 2.2, heightY: 0.003, depthZ: 2.2 },
  furn_lantern: { widthX: 0.551, heightY: 0.497, depthZ: 0.551 },
};

export interface FurnitureFootprint {
  /** Local-space half-width along model X axis (meters). */
  halfW: number;
  /** Local-space half-depth along model Z axis (meters). */
  halfD: number;
}

export interface FloorFurniturePlacement {
  id: string;
  kind: FurnitureKind;
  roomKey: 'A' | 'B' | 'C' | 'D';
  x: number;
  y: number;
  z: number;
  /** Y-axis rotation in radians (local +Z is furniture front). */
  rotY: number;
  /** Local collision footprint, or null for non-colliding decor (rug, ceiling lantern). */
  footprint: FurnitureFootprint | null;
  /** Whether the GLB instance casts flashlight shadows (false for rug, lantern, thin decor). */
  castShadow: boolean;
  /** Optional world-Y height for mounting tabletop procedural props (e.g. 1F duty desk lamp/thermos). */
  desktopTopY?: number;
}

function footprintOf(kind: FurnitureKind, padX = 0, padZ = 0): FurnitureFootprint {
  const dim = FURNITURE_DIMENSIONS[kind];
  return {
    halfW: Number((dim.widthX * 0.5 + padX).toFixed(3)),
    halfD: Number((dim.depthZ * 0.5 + padZ).toFixed(3)),
  };
}

/**
 * Curated 1F antique Chinese furniture showcase placements across all 4 enterable 1F rooms:
 * - Room A (`值班室` 老周值班室, X[-14.4..-8.0], Z[1.6..8.0]): desk + stool + folding screen
 * - Room B (`101` 杂物间, X[8.0..14.4], Z[1.6..8.0]): shelf cabinet + armchair + stool
 * - Room C (`102` 老式客厅, X[-14.4..-8.0], Z[-14.4..-8.0]): Hero parlor (rug, Luohan bed,
 *   tea table, armchair, console table, folding screen, ceiling lantern)
 * - Room D (`工具房`, X[1.6..8.0], Z[-14.4..-8.0]): console workbench + stool (keeps transformer)
 */
export const FLOOR_1_FURNITURE_PLACEMENTS: readonly FloorFurniturePlacement[] = [
  // ---------- Room A: 老周值班室 (duty_office) ----------
  // Door at (-8.0, 3.2) swings into X[-9.4..-8.0], Z[2.2..4.2]
  // Wardrobe at (-12.8, 7.54), Note at (-13.12, 3.44), Battery at (-10.02, 6.75)
  {
    id: 'duty-desk',
    kind: 'furn_desk',
    roomKey: 'A',
    x: -8.46,
    y: 0,
    z: 5.85,
    rotY: -Math.PI / 2, // Back against East wall (-8.0), facing West into room
    footprint: footprintOf('furn_desk'),
    castShadow: true,
    desktopTopY: 0.76,
  },
  {
    id: 'duty-stool',
    kind: 'furn_stool',
    roomKey: 'A',
    x: -9.25,
    y: 0,
    z: 5.85,
    rotY: Math.PI / 2, // Pulled in front of desk, facing East
    footprint: footprintOf('furn_stool'),
    castShadow: true,
  },
  {
    id: 'duty-screen',
    kind: 'furn_screen',
    roomKey: 'A',
    x: -11.4,
    y: 0,
    z: 2.02,
    rotY: 0, // Back against North wall (1.6), clear of note (-13.12, 3.44) & door swing
    footprint: footprintOf('furn_screen'),
    castShadow: true,
  },

  // ---------- Room B: 101 杂物间 (storage) ----------
  // Door at (8.0, 3.2) swings into X[8.0..9.5], Z[2.2..4.2]
  // Wardrobe at (12.8, 2.06), Key at (13.15, 6.65)
  {
    id: 'storage-shelf',
    kind: 'furn_shelf_cabinet',
    roomKey: 'B',
    x: 10.65,
    y: 0,
    z: 7.5,
    rotY: Math.PI, // Back against South wall (8.0), facing North; beside key path
    footprint: footprintOf('furn_shelf_cabinet'),
    castShadow: true,
  },
  {
    id: 'storage-armchair',
    kind: 'furn_armchair',
    roomKey: 'B',
    x: 8.95,
    y: 0,
    z: 6.95,
    rotY: Math.PI * 0.75, // Angled in dusty SW corner facing NE
    footprint: footprintOf('furn_armchair'),
    castShadow: true,
  },
  {
    id: 'storage-stool',
    kind: 'furn_stool',
    roomKey: 'B',
    x: 13.7,
    y: 0,
    z: 4.55,
    rotY: -Math.PI / 2, // Against East wall between wardrobe and key
    footprint: footprintOf('furn_stool'),
    castShadow: true,
  },

  // ---------- Room C: 102 老式客厅 (living_room — Hero showcase) ----------
  // Door at (-8.0, -12.8) swings into X[-9.5..-8.0], Z[-13.8..-11.8]
  // Wardrobe at (-12.8, -13.94), Meter at (-14.25, -9.6) interact (-13.45, -9.6), Battery (-10.02, -9.25)
  {
    id: 'living-rug',
    kind: 'furn_rug',
    roomKey: 'C',
    x: -11.75,
    y: 0.012,
    z: -10.35,
    rotY: 0,
    footprint: null,
    castShadow: false,
  },
  {
    id: 'living-luohan-bed',
    kind: 'furn_luohan_bed',
    roomKey: 'C',
    x: -11.75,
    y: 0,
    z: -8.62,
    rotY: Math.PI, // Back against South wall (-8.0), facing North into parlor
    footprint: footprintOf('furn_luohan_bed'),
    castShadow: true,
  },
  {
    id: 'living-tea-table',
    kind: 'furn_tea_table',
    roomKey: 'C',
    x: -11.75,
    y: 0,
    z: -10.35,
    rotY: 0, // Centered on rug in front of Luohan bed
    footprint: footprintOf('furn_tea_table'),
    castShadow: true,
  },
  {
    id: 'living-armchair',
    kind: 'furn_armchair',
    roomKey: 'C',
    x: -11.75,
    y: 0,
    z: -11.65,
    rotY: 0, // Facing South toward tea table & Luohan bed
    footprint: footprintOf('furn_armchair'),
    castShadow: true,
  },
  {
    id: 'living-console-table',
    kind: 'furn_console_table',
    roomKey: 'C',
    x: -8.44,
    y: 0,
    z: -10.05,
    rotY: -Math.PI / 2, // Back against East wall (-8.0), clear of door swing & battery
    footprint: footprintOf('furn_console_table'),
    castShadow: true,
  },
  {
    id: 'living-screen',
    kind: 'furn_screen',
    roomKey: 'C',
    x: -13.98,
    y: 0,
    z: -11.7,
    rotY: Math.PI / 2, // Back against West wall (-14.4), between wardrobe & meter
    footprint: footprintOf('furn_screen'),
    castShadow: true,
  },
  {
    id: 'living-lantern',
    kind: 'furn_lantern',
    roomKey: 'C',
    x: -11.75,
    y: 2.7,
    z: -10.35,
    rotY: 0, // Flush against ceiling (Y=3.20 - 0.497m ≈ 2.70m) above tea table & rug
    footprint: null,
    castShadow: false,
  },

  // ---------- Room D: 物业工具房 (electrical) ----------
  // Door at (1.6, -12.8) swings into X[1.6..3.1], Z[-13.8..-11.8]
  // Meter at (7.85, -9.6) interact (7.05, -9.6), Transformer at (6.4, -9.6), Battery (2.78, -9.25)
  {
    id: 'tool-workbench',
    kind: 'furn_console_table',
    roomKey: 'D',
    x: 5.5,
    y: 0,
    z: -13.95,
    rotY: 0, // Back against North wall (-14.4), facing South as repair workbench
    footprint: footprintOf('furn_console_table'),
    castShadow: true,
  },
  {
    id: 'tool-stool',
    kind: 'furn_stool',
    roomKey: 'D',
    x: 5.5,
    y: 0,
    z: -13.2,
    rotY: Math.PI, // Facing North toward repair workbench
    footprint: footprintOf('furn_stool'),
    castShadow: true,
  },
];

/**
 * Returns curated GLB furniture placements for a given floor (and optionally filtered to a room).
 * Currently populated for 1F; floors 2F–7F return an empty list and retain procedural room props.
 */
export function getFloorFurniturePlacements(
  floorNumber: number,
  roomKey?: string
): readonly FloorFurniturePlacement[] {
  if (floorNumber !== 1) return [];
  if (!roomKey) return FLOOR_1_FURNITURE_PLACEMENTS;
  return FLOOR_1_FURNITURE_PLACEMENTS.filter((p) => p.roomKey === roomKey);
}

/**
 * Computes the world-space axis-aligned bounding box for a placed furniture piece,
 * accounting for arbitrary Y-axis rotation. Returns null for non-colliding pieces (rug, lantern).
 */
export function computeFurniturePlacementAabb(placement: FloorFurniturePlacement): Aabb2D | null {
  if (!placement.footprint) return null;
  const c = Math.abs(Math.cos(placement.rotY));
  const s = Math.abs(Math.sin(placement.rotY));
  const halfX = placement.footprint.halfW * c + placement.footprint.halfD * s;
  const halfZ = placement.footprint.halfW * s + placement.footprint.halfD * c;
  return {
    id: `furn1f-${placement.roomKey}-${placement.id}`,
    minX: Number((placement.x - halfX).toFixed(3)),
    maxX: Number((placement.x + halfX).toFixed(3)),
    minZ: Number((placement.z - halfZ).toFixed(3)),
    maxZ: Number((placement.z + halfZ).toFixed(3)),
  };
}

/**
 * Builds the 2D collision AABBs for all solid 1F furniture pieces.
 * Non-colliding decor (`furn_rug`, `furn_lantern`) is automatically excluded.
 */
export function buildFloor1FurnitureColliders(): Aabb2D[] {
  const colliders: Aabb2D[] = [];
  for (let i = 0; i < FLOOR_1_FURNITURE_PLACEMENTS.length; i++) {
    const aabb = computeFurniturePlacementAabb(FLOOR_1_FURNITURE_PLACEMENTS[i]);
    if (aabb) colliders.push(aabb);
  }
  return colliders;
}
