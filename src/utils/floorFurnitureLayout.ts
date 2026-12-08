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
  | 'furn_lantern'
  | 'furn_tofu_stove'
  | 'furn_stone_mill'
  | 'furn_tv_cabinet'
  | 'furn_bath_pool'
  | 'furn_sewing_machine'
  | 'furn_bookshelf_radio'
  | 'furn_corridor_clutter';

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
  // 2F 1990s tenement props (exact measured Blender glTF / Three.js bounding dimensions, minY=0)
  furn_tofu_stove: { widthX: 1.85, heightY: 1.55, depthZ: 0.905 },
  furn_stone_mill: { widthX: 1.042, heightY: 1.074, depthZ: 0.884 },
  furn_tv_cabinet: { widthX: 1.282, heightY: 1.251, depthZ: 0.572 },
  furn_bath_pool: { widthX: 2.1, heightY: 1.95, depthZ: 1.15 },
  furn_sewing_machine: { widthX: 1.05, heightY: 1.078, depthZ: 0.54 },
  furn_bookshelf_radio: { widthX: 1.18, heightY: 1.88, depthZ: 0.473 },
  furn_corridor_clutter: { widthX: 1.393, heightY: 0.955, depthZ: 0.547 },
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
  roomKey: 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H' | '';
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
 * Curated 1F antique Chinese furniture placements across the real 1990s 筒子楼 1F rooms:
 * - Room A (`传达室` 老周传达室, X[-8.0..-1.6], Z[1.6..8.0]): desk + stool + folding screen
 * - Room B (`101 堂屋` 外厅, X[-11.2..-4.8], Z[-4.8..-1.6]): Hero parlor (rug, console table,
 *   tea table, armchair, folding screen, ceiling lantern)
 * - Room F (`101 里屋` 卧室, X[-11.2..-4.8], Z[-8.0..-4.8]): Luohan bed + tall shelf cabinet
 * - Room C (`102` 搬迁杂物间, X[-14.4..-8.0], Z[1.6..8.0]): shelf cabinet + armchair + stool
 * - Room E (`工具房` 物业工具房, X[1.6..8.0], Z[-8.0..-1.6]): console workbench + stool (with transformer)
 */
export const FLOOR_1_FURNITURE_PLACEMENTS: readonly FloorFurniturePlacement[] = [
  // ---------- Room A: 老周传达室 (duty_office, X[-7.88..-1.72], Z[1.72..7.88]) ----------
  // Door at (-1.6, 3.2) swings into X[-3.0..-1.6], Z[2.2..4.2]
  // Wardrobe at (-6.4, 7.54) interact (-6.4, 6.68), Note at (-6.4, 3.2), Battery at (-3.45, 6.05)
  {
    id: 'duty-desk',
    kind: 'furn_desk',
    roomKey: 'A',
    x: -2.18,
    y: 0,
    z: 6.15,
    rotY: -Math.PI / 2, // Back against East wall (-1.72), facing West into duty lodge
    footprint: footprintOf('furn_desk'),
    castShadow: true,
    desktopTopY: 0.76,
  },
  {
    id: 'duty-stool',
    kind: 'furn_stool',
    roomKey: 'A',
    x: -2.92,
    y: 0,
    z: 6.15,
    rotY: Math.PI / 2, // Pulled in front of desk, facing East
    footprint: footprintOf('furn_stool'),
    castShadow: true,
  },
  {
    id: 'duty-screen',
    kind: 'furn_screen',
    roomKey: 'A',
    x: -4.65,
    y: 0,
    z: 2.02,
    rotY: 0, // Back against North wall (1.72), clear of note (-6.4, 3.2) & door swing
    footprint: footprintOf('furn_screen'),
    castShadow: true,
  },

  // ---------- Room B: 101 中式堂屋（外厅）(living_room, X[-11.08..-4.92], Z[-4.68..-1.72]) ----------
  // South corridor door at (-6.4, -1.6) swings North into X[-7.2..-5.6], Z[-3.0..-1.6]
  // North inner bedroom door at (-9.6, -4.8) swings North into Room F
  {
    id: 'living-rug',
    kind: 'furn_rug',
    roomKey: 'B',
    x: -8.1,
    y: 0.012,
    z: -2.85,
    rotY: 0,
    footprint: null,
    castShadow: false,
  },
  {
    id: 'living-console-table',
    kind: 'furn_console_table',
    roomKey: 'B',
    x: -6.35,
    y: 0,
    z: -4.4,
    rotY: 0, // Back against North wall (-4.68), facing South directly opposite the 101 entrance door
    footprint: footprintOf('furn_console_table'),
    castShadow: true,
  },
  {
    id: 'living-tea-table',
    kind: 'furn_tea_table',
    roomKey: 'B',
    x: -8.05,
    y: 0,
    z: -2.55,
    rotY: 0, // Leaves >1.25m clear walkway north of tea table straight to inner bedroom door
    footprint: footprintOf('furn_tea_table'),
    castShadow: true,
  },
  {
    id: 'living-armchair',
    kind: 'furn_armchair',
    roomKey: 'B',
    x: -9.05,
    y: 0,
    z: -2.42,
    rotY: Math.PI / 2, // Facing East toward tea table; wide open passage to inner door at (-9.6, -4.8)
    footprint: footprintOf('furn_armchair'),
    castShadow: true,
  },
  {
    id: 'living-screen',
    kind: 'furn_screen',
    roomKey: 'B',
    x: -10.82,
    y: 0,
    z: -2.85,
    rotY: Math.PI / 2, // Back against West wall (-11.08), framing the parlor
    footprint: footprintOf('furn_screen'),
    castShadow: true,
  },
  {
    id: 'living-lantern',
    kind: 'furn_lantern',
    roomKey: 'B',
    x: -8.1,
    y: 2.7,
    z: -2.85,
    rotY: 0, // Flush against ceiling (Y=3.20 - 0.497m ≈ 2.70m) above tea table & rug
    footprint: null,
    castShadow: false,
  },

  // ---------- Room F: 101 里屋卧室 (bedroom, X[-11.08..-4.92], Z[-7.88..-4.92]) ----------
  // South inner door at (-9.6, -4.8) swings North into X[-10.4..-8.8], Z[-6.1..-4.8]
  // Meter at (-11.05, -6.4) interact (-10.25, -6.4), Wardrobe at (-6.4, -7.54) interact (-6.4, -6.68)
  {
    id: 'living-luohan-bed',
    kind: 'furn_luohan_bed',
    roomKey: 'F',
    x: -6.35,
    y: 0,
    z: -5.45,
    rotY: Math.PI, // Back against South wall (-4.92), facing North into bedroom, clear of wardrobe interact
    footprint: footprintOf('furn_luohan_bed'),
    castShadow: true,
  },
  {
    id: 'bedroom-shelf',
    kind: 'furn_shelf_cabinet',
    roomKey: 'F',
    x: -8.55,
    y: 0,
    z: -7.52,
    rotY: 0, // Back against North wall (-7.88), between meter & wardrobe
    footprint: footprintOf('furn_shelf_cabinet'),
    castShadow: true,
  },

  // ---------- Room C: 102 搬迁杂物间 (storage, X[-14.28..-8.12], Z[1.72..7.88]) ----------
  // North door at (-9.6, 1.6) swings South into X[-10.4..-8.8], Z[1.6..3.0]
  // Key at (-12.8, 6.4), Wardrobe at (-9.6, 7.54) interact (-9.6, 6.68)
  {
    id: 'storage-shelf',
    kind: 'furn_shelf_cabinet',
    roomKey: 'C',
    x: -13.9,
    y: 0,
    z: 3.45,
    rotY: Math.PI / 2, // Back against West wall (-14.28), clear of key at (-12.8, 6.4)
    footprint: footprintOf('furn_shelf_cabinet'),
    castShadow: true,
  },
  {
    id: 'storage-armchair',
    kind: 'furn_armchair',
    roomKey: 'C',
    x: -12.75,
    y: 0,
    z: 2.32,
    rotY: 0, // Back against North wall (1.72), facing South into room
    footprint: footprintOf('furn_armchair'),
    castShadow: true,
  },
  {
    id: 'storage-stool',
    kind: 'furn_stool',
    roomKey: 'C',
    x: -8.52,
    y: 0,
    z: 5.05,
    rotY: -Math.PI / 2, // Against East wall (-8.12)
    footprint: footprintOf('furn_stool'),
    castShadow: true,
  },

  // ---------- Room E: 物业工具房 (electrical, X[1.72..7.88], Z[-7.88..-1.72]) ----------
  // South locked iron door at (3.2, -1.6) swings North into X[2.4..4.0], Z[-3.0..-1.6]
  // Meter at (7.85, -6.4) interact (7.05, -6.4), Transformer at (6.4, -3.2), Battery at (2.85, -6.05)
  {
    id: 'tool-workbench',
    kind: 'furn_console_table',
    roomKey: 'E',
    x: 4.55,
    y: 0,
    z: -7.56,
    rotY: 0, // Back against North wall (-7.88), facing South as repair workbench
    footprint: footprintOf('furn_console_table'),
    castShadow: true,
  },
  {
    id: 'tool-stool',
    kind: 'furn_stool',
    roomKey: 'E',
    x: 4.55,
    y: 0,
    z: -6.82,
    rotY: Math.PI, // Facing North toward repair workbench
    footprint: footprintOf('furn_stool'),
    castShadow: true,
  },
];

/**
 * Curated 2F 1990s tenement GLB furniture & corridor clutter placements across all 8 rooms (A..H)
 * plus 2 damp corridor clutter clusters (`roomKey: ''`):
 * - Room A (`201 潮湿客厅`, X[-14.31..-8.09], Z[4.89..11.11]): CRT TV cabinet beside key-2f-elec + rug + tea table + 2 armchairs
 * - Room B (`201 里屋卧室`, X[-14.31..-8.09], Z[-1.51..4.71]): Luohan bed + tall shelf cabinet + stool
 * - Room C (`203 豆腐坊前堂`, X[-14.31..-8.09], Z[-14.31..-8.09]): Stone tofu mill + console table + 2 stools
 * - Room D (`203 偷电大灶厨房`, X[-7.91..-1.69], Z[-14.31..-8.09]): Brick tofu stove + console workbench + stool
 * - Room E (`202 裁缝杂物间`, X[-4.71..1.51], Z[-4.71..1.51]): Treadle sewing machine beside key-2f-203 + stool + shelf + screen
 * - Room F (`204 漏水旧书房`, X[8.09..14.31], Z[-4.71..1.51]): Glass bookshelf w/ radio + desk + stool
 * - Room G (`205 废弃公共澡堂`, X[4.89..14.31], Z[4.89..11.11]): Tiled public bath pool + stool (paired w/ auto washroomSink)
 * - Room H (`二楼配电间`, X[8.09..14.31], Z[-14.31..-8.09]): Console workbench + stool (paired w/ auto transformer)
 * - Corridor (`roomKey: ''`): 2 honeycomb-briquette/washbasin clutter clusters along outer walls
 */
export const FLOOR_2_FURNITURE_PLACEMENTS: readonly FloorFurniturePlacement[] = [
  // ---------- Room A: 201 潮湿客厅 (living_room, X[-14.31..-8.09], Z[4.89..11.11]) ----------
  // Door (-12.8, 11.2) -> -Z; inner door (-9.6, 4.8) -> -Z into B; key-2f-elec at (-9.25, 0.88, 9.85)
  {
    id: 'f2-tv-cabinet',
    kind: 'furn_tv_cabinet',
    roomKey: 'A',
    x: -8.42,
    y: 0,
    z: 9.85,
    rotY: -Math.PI / 2, // Back against East wall (-8.09), facing West right beside key-2f-elec
    footprint: footprintOf('furn_tv_cabinet'),
    castShadow: true,
  },
  {
    id: 'f2-living-rug',
    kind: 'furn_rug',
    roomKey: 'A',
    x: -11.2,
    y: 0.012,
    z: 7.6,
    rotY: 0,
    footprint: null,
    castShadow: false,
  },
  {
    id: 'f2-living-tea-table',
    kind: 'furn_tea_table',
    roomKey: 'A',
    x: -11.2,
    y: 0,
    z: 7.6,
    rotY: 0,
    footprint: footprintOf('furn_tea_table'),
    castShadow: true,
  },
  {
    id: 'f2-living-armchair-w',
    kind: 'furn_armchair',
    roomKey: 'A',
    x: -12.35,
    y: 0,
    z: 7.6,
    rotY: Math.PI / 2, // Facing East toward tea table
    footprint: footprintOf('furn_armchair'),
    castShadow: true,
  },
  {
    id: 'f2-living-armchair-n',
    kind: 'furn_armchair',
    roomKey: 'A',
    x: -11.2,
    y: 0,
    z: 6.45,
    rotY: 0, // Facing South toward tea table & TV
    footprint: footprintOf('furn_armchair'),
    castShadow: true,
  },

  // ---------- Room B: 201 里屋卧室 (bedroom, X[-14.31..-8.09], Z[-1.51..4.71]) ----------
  // Inner door (-9.6, 4.8) -> -Z; wardrobe-2f-201b at (-12.8, -1.14); bat-2f-2 at (-13.22, 3.55)
  {
    id: 'f2-bedroom-luohan-bed',
    kind: 'furn_luohan_bed',
    roomKey: 'B',
    x: -8.54,
    y: 0,
    z: 0.65,
    rotY: -Math.PI / 2, // Back against East wall (-8.09), clear of inner door swing
    footprint: footprintOf('furn_luohan_bed'),
    castShadow: true,
  },
  {
    id: 'f2-bedroom-shelf',
    kind: 'furn_shelf_cabinet',
    roomKey: 'B',
    x: -10.25,
    y: 0,
    z: -1.2,
    rotY: 0, // Back against North wall (-1.51), East of wardrobe
    footprint: footprintOf('furn_shelf_cabinet'),
    castShadow: true,
  },
  {
    id: 'f2-bedroom-stool',
    kind: 'furn_stool',
    roomKey: 'B',
    x: -14.08,
    y: 0,
    z: 1.65,
    rotY: Math.PI / 2, // Against West wall (-14.31)
    footprint: footprintOf('furn_stool'),
    castShadow: true,
  },

  // ---------- Room C: 203 豆腐坊前堂 (storage, X[-14.31..-8.09], Z[-14.31..-8.09]) ----------
  // Doors (-14.4, -12.8) -> +X & (-8.0, -12.8) -> +X into D; bat-2f-4 at (-13.22, -9.25)
  {
    id: 'f2-tofu-stone-mill',
    kind: 'furn_stone_mill',
    roomKey: 'C',
    x: -11.2,
    y: 0,
    z: -10.6,
    rotY: 0, // Centerpiece stone tofu mill with wide passage on all sides
    footprint: footprintOf('furn_stone_mill'),
    castShadow: true,
  },
  {
    id: 'f2-tofu-front-console',
    kind: 'furn_console_table',
    roomKey: 'C',
    x: -10.35,
    y: 0,
    z: -8.35,
    rotY: Math.PI, // Back against South wall (-8.09), facing North
    footprint: footprintOf('furn_console_table'),
    castShadow: true,
  },
  {
    id: 'f2-tofu-front-stool-1',
    kind: 'furn_stool',
    roomKey: 'C',
    x: -10.8,
    y: 0,
    z: -14.08,
    rotY: 0, // Back against North wall (-14.31)
    footprint: footprintOf('furn_stool'),
    castShadow: true,
  },
  {
    id: 'f2-tofu-front-stool-2',
    kind: 'furn_stool',
    roomKey: 'C',
    x: -10.0,
    y: 0,
    z: -14.08,
    rotY: 0,
    footprint: footprintOf('furn_stool'),
    castShadow: true,
  },

  // ---------- Room D: 203 偷电大灶厨房 (kitchen, X[-7.91..-1.69], Z[-14.31..-8.09]) ----------
  // Door (-8.0, -12.8) -> +X; meter-2f-203 (-1.75, -9.6); wardrobe (-6.4, -8.46); note-2f (-3.52, -12.56)
  {
    id: 'f2-tofu-stove',
    kind: 'furn_tofu_stove',
    roomKey: 'D',
    x: -4.35,
    y: 0,
    z: -13.81,
    rotY: 0, // Back against North wall (-14.31), facing South right behind note-2f
    footprint: footprintOf('furn_tofu_stove'),
    castShadow: true,
  },
  {
    id: 'f2-kitchen-workbench',
    kind: 'furn_console_table',
    roomKey: 'D',
    x: -4.25,
    y: 0,
    z: -8.35,
    rotY: Math.PI, // Back against South wall (-8.09), East of wardrobe
    footprint: footprintOf('furn_console_table'),
    castShadow: true,
  },
  {
    id: 'f2-kitchen-stool',
    kind: 'furn_stool',
    roomKey: 'D',
    x: -7.66,
    y: 0,
    z: -10.4,
    rotY: Math.PI / 2, // Against West wall (-7.91), South of door swing
    footprint: footprintOf('furn_stool'),
    castShadow: true,
  },

  // ---------- Room E: 202 裁缝杂物间 (storage, X[-4.71..1.51], Z[-4.71..1.51]) ----------
  // Doors (-4.8, -3.2) -> +X & (1.6, 0) -> -X; key-2f-203 at (0.25, 0.88, -3.45)
  {
    id: 'f2-tailor-sewing-machine',
    kind: 'furn_sewing_machine',
    roomKey: 'E',
    x: 0.25,
    y: 0,
    z: -4.39,
    rotY: 0, // Back against North wall (-4.71), facing South right behind key-2f-203
    footprint: footprintOf('furn_sewing_machine'),
    castShadow: true,
  },
  {
    id: 'f2-tailor-stool',
    kind: 'furn_stool',
    roomKey: 'E',
    x: -0.68,
    y: 0,
    z: -4.08,
    rotY: 0.35, // Angled beside sewing machine, clear of key-2f-203
    footprint: footprintOf('furn_stool'),
    castShadow: true,
  },
  {
    id: 'f2-tailor-shelf',
    kind: 'furn_shelf_cabinet',
    roomKey: 'E',
    x: -2.2,
    y: 0,
    z: 1.2,
    rotY: Math.PI, // Back against South wall (1.51)
    footprint: footprintOf('furn_shelf_cabinet'),
    castShadow: true,
  },
  {
    id: 'f2-tailor-screen',
    kind: 'furn_screen',
    roomKey: 'E',
    x: -4.52,
    y: 0,
    z: 0.25,
    rotY: Math.PI / 2, // Back against West wall (-4.71), South of West door swing
    footprint: footprintOf('furn_screen'),
    castShadow: true,
  },

  // ---------- Room F: 204 漏水旧书房 (living_room, X[8.09..14.31], Z[-4.71..1.51]) ----------
  // Door (8.0, 0) -> +X; meter-2f-204 (14.25, 0); wardrobe (12.8, -4.34); bat-2f-7 (9.18, -2.85)
  {
    id: 'f2-study-bookshelf-radio',
    kind: 'furn_bookshelf_radio',
    roomKey: 'F',
    x: 10.65,
    y: 0,
    z: -4.43,
    rotY: 0, // Back against North wall (-4.71), West of wardrobe
    footprint: footprintOf('furn_bookshelf_radio'),
    castShadow: true,
  },
  {
    id: 'f2-study-desk',
    kind: 'furn_desk',
    roomKey: 'F',
    x: 11.35,
    y: 0,
    z: 1.24,
    rotY: Math.PI, // Back against South wall (1.51), facing North
    footprint: footprintOf('furn_desk'),
    castShadow: true,
  },
  {
    id: 'f2-study-stool',
    kind: 'furn_stool',
    roomKey: 'F',
    x: 11.35,
    y: 0,
    z: 0.55,
    rotY: 0, // Facing South toward study desk
    footprint: footprintOf('furn_stool'),
    castShadow: true,
  },

  // ---------- Room G: 205 废弃公共澡堂 (bathroom, X[4.89..14.31], Z[4.89..11.11]) ----------
  // Doors (4.8, 6.4) -> +X & (14.4, 9.6) -> -X; auto washroomSink (12.8, 6.4);
  // meter-2f-205 (9.6, 4.95); wardrobe (6.4, 10.74); bat-2f-8 (9.18, 9.95)
  {
    id: 'f2-bath-pool',
    kind: 'furn_bath_pool',
    roomKey: 'G',
    x: 11.15,
    y: 0,
    z: 10.48,
    rotY: Math.PI, // Back against South wall (11.11), facing North; preserves central ghost-juking lane
    footprint: footprintOf('furn_bath_pool'),
    castShadow: true,
  },
  {
    id: 'f2-bath-stool',
    kind: 'furn_stool',
    roomKey: 'G',
    x: 5.12,
    y: 0,
    z: 8.45,
    rotY: Math.PI / 2, // Against West wall (4.89), between West door swing and wardrobe
    footprint: footprintOf('furn_stool'),
    castShadow: true,
  },

  // ---------- Room H: 二楼配电间 (electrical, X[8.09..14.31], Z[-14.31..-8.09]) ----------
  // Locked iron door (14.4, -12.8) -> -X; auto transformer (12.8, -9.6);
  // breaker-2f (8.16, -12.8); meter-2f-elec (9.6, -8.15)
  {
    id: 'f2-elec-workbench',
    kind: 'furn_console_table',
    roomKey: 'H',
    x: 11.15,
    y: 0,
    z: -14.05,
    rotY: 0, // Back against North wall (-14.31), facing South as electrical repair bench
    footprint: footprintOf('furn_console_table'),
    castShadow: true,
  },
  {
    id: 'f2-elec-stool',
    kind: 'furn_stool',
    roomKey: 'H',
    x: 11.15,
    y: 0,
    z: -13.3,
    rotY: Math.PI, // Facing North toward electrical workbench
    footprint: footprintOf('furn_stool'),
    castShadow: true,
  },

  // ---------- Corridor Clutter (roomKey: '') ----------
  {
    id: 'f2-corridor-clutter-north',
    kind: 'furn_corridor_clutter',
    roomKey: '',
    x: -12.8,
    y: 0,
    z: -17.18,
    rotY: 0, // North outer corridor cell (2,1), back against North wall (-17.51)
    footprint: footprintOf('furn_corridor_clutter'),
    castShadow: true,
  },
  {
    id: 'f2-corridor-clutter-south',
    kind: 'furn_corridor_clutter',
    roomKey: '',
    x: -9.6,
    y: 0,
    z: 13.98,
    rotY: Math.PI, // South-west corridor cell (3,10), back against South wall (14.31)
    footprint: footprintOf('furn_corridor_clutter'),
    castShadow: true,
  },
];

/**
 * Returns curated GLB furniture placements for a given floor (and optionally filtered to a room).
 * Pass `roomKey = ''` to query corridor-mounted placements (e.g. 2F corridor clutter);
 * omit `roomKey` to get all placements on that floor.
 */
export function getFloorFurniturePlacements(
  floorNumber: number,
  roomKey?: string
): readonly FloorFurniturePlacement[] {
  const list =
    floorNumber === 1
      ? FLOOR_1_FURNITURE_PLACEMENTS
      : floorNumber === 2
        ? FLOOR_2_FURNITURE_PLACEMENTS
        : null;
  if (!list) return [];
  if (roomKey === undefined) return list;
  return list.filter((p) => p.roomKey === roomKey);
}

/**
 * Computes the world-space axis-aligned bounding box for a placed furniture piece,
 * accounting for arbitrary Y-axis rotation. Returns null for non-colliding pieces (rug, lantern).
 */
export function computeFurniturePlacementAabb(
  placement: FloorFurniturePlacement,
  floorNumber?: number
): Aabb2D | null {
  if (!placement.footprint) return null;
  const c = Math.abs(Math.cos(placement.rotY));
  const s = Math.abs(Math.sin(placement.rotY));
  const halfX = placement.footprint.halfW * c + placement.footprint.halfD * s;
  const halfZ = placement.footprint.halfW * s + placement.footprint.halfD * c;
  const floorTag =
    floorNumber !== undefined
      ? `furn${floorNumber}f`
      : placement.id.startsWith('f2-')
        ? 'furn2f'
        : 'furn1f';
  const roomSeg = placement.roomKey || 'corridor';
  return {
    id: `${floorTag}-${roomSeg}-${placement.id}`,
    minX: Number((placement.x - halfX).toFixed(3)),
    maxX: Number((placement.x + halfX).toFixed(3)),
    minZ: Number((placement.z - halfZ).toFixed(3)),
    maxZ: Number((placement.z + halfZ).toFixed(3)),
  };
}

/**
 * Builds the 2D collision AABBs for all solid curated furniture pieces on the specified floor.
 */
export function buildFloorFurnitureColliders(floorNumber: number): Aabb2D[] {
  const placements = getFloorFurniturePlacements(floorNumber);
  const colliders: Aabb2D[] = [];
  for (let i = 0; i < placements.length; i++) {
    const aabb = computeFurniturePlacementAabb(placements[i], floorNumber);
    if (aabb) colliders.push(aabb);
  }
  return colliders;
}

/**
 * Builds the 2D collision AABBs for all solid 1F furniture pieces.
 * Non-colliding decor (`furn_rug`, `furn_lantern`) is automatically excluded.
 */
export function buildFloor1FurnitureColliders(): Aabb2D[] {
  return buildFloorFurnitureColliders(1);
}
