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
  | 'furn_corridor_clutter'
  | 'furn_301_bed'
  | 'furn_301_curtain'
  | 'furn_303_sofa'
  | 'furn_303_fan'
  | 'furn_elec_cabinet'
  | 'furn_coal_heap'
  | 'furn_floor3_clutter'
  | 'furn_courtyard_railing'
  | 'furn_401_brazier'
  | 'furn_401_inner_altar'
  | 'furn_402_coal_crate'
  | 'furn_403_emergency_lamp'
  | 'furn_405_paper_effigy'
  | 'furn_405_paper_craft_table'
  | 'furn_405_white_lantern'
  | 'furn_floor4_corridor_altar'
  | 'furn_501_mourning_altar'
  | 'furn_501_funeral_wreath'
  | 'furn_505_opera_trunk'
  | 'furn_505_costume_rack'
  | 'furn_5f_fire_pump'
  | 'furn_603_burnt_stove'
  | 'furn_6f_water_manifold'
  | 'furn_404_burnt_shrine'
  | 'furn_404_charred_bed'
  | 'furn_7f_water_tank_pump'
  | 'furn_7f_drying_rack'
  | 'furn_7f_master_console'
  | 'furn_7f_roof_ac_unit'
  | 'furn_7f_roof_antenna_junk';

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
  // 3F 1990s courtyard tenement props (exact measured Blender glTF / Three.js bounding dimensions, minY=0)
  furn_301_bed: { widthX: 2.23, heightY: 0.75, depthZ: 0.885 },
  furn_301_curtain: { widthX: 1.408, heightY: 1.841, depthZ: 0.224 },
  furn_303_sofa: { widthX: 1.8, heightY: 0.887, depthZ: 1.25 },
  furn_303_fan: { widthX: 1.207, heightY: 0.68, depthZ: 1.13 },
  furn_elec_cabinet: { widthX: 1.198, heightY: 1.9, depthZ: 0.515 },
  furn_coal_heap: { widthX: 1.494, heightY: 0.942, depthZ: 0.984 },
  furn_floor3_clutter: { widthX: 1.584, heightY: 1.106, depthZ: 0.58 },
  furn_courtyard_railing: { widthX: 3.2, heightY: 0.62, depthZ: 0.348 },
  // 4F v5.0 1990s folklore-horror props (exact measured Blender glTF / Three.js bounding dimensions, minY=0)
  furn_401_brazier: { widthX: 0.724, heightY: 0.364, depthZ: 0.731 },
  furn_401_inner_altar: { widthX: 1.17, heightY: 1.418, depthZ: 0.452 },
  furn_402_coal_crate: { widthX: 0.889, heightY: 0.578, depthZ: 0.562 },
  furn_403_emergency_lamp: { widthX: 0.71, heightY: 0.78, depthZ: 0.71 },
  furn_405_paper_effigy: { widthX: 0.614, heightY: 1.46, depthZ: 0.57 },
  furn_405_paper_craft_table: { widthX: 1.34, heightY: 1.226, depthZ: 0.54 },
  furn_405_white_lantern: { widthX: 0.444, heightY: 0.531, depthZ: 0.444 },
  furn_floor4_corridor_altar: { widthX: 1.177, heightY: 0.762, depthZ: 0.478 },
  // 5F 1990s mourning-hall & opera-storage props (measured Blender glTF / Three.js dims, minY=0)
  furn_501_mourning_altar: { widthX: 1.4, heightY: 1.4, depthZ: 0.63 },
  furn_501_funeral_wreath: { widthX: 0.76, heightY: 1.403, depthZ: 0.464 },
  furn_505_opera_trunk: { widthX: 1.049, heightY: 0.756, depthZ: 0.559 },
  furn_505_costume_rack: { widthX: 0.92, heightY: 1.74, depthZ: 0.428 },
  furn_5f_fire_pump: { widthX: 1.189, heightY: 0.749, depthZ: 0.624 },
  // 6F 1990s Room-404 fire-truth props (measured Blender glTF / Three.js dims, minY=0)
  furn_603_burnt_stove: { widthX: 1.37, heightY: 1.12, depthZ: 0.56 },
  furn_6f_water_manifold: { widthX: 1.28, heightY: 1.4, depthZ: 0.4 },
  furn_404_burnt_shrine: { widthX: 1.122, heightY: 1.008, depthZ: 0.859 },
  furn_404_charred_bed: { widthX: 1.85, heightY: 0.819, depthZ: 0.84 },
  // 7F 1990s open-sky rooftop & master power-room props (measured Blender glTF / Three.js dims, minY=0)
  furn_7f_water_tank_pump: { widthX: 1.42, heightY: 1.855, depthZ: 0.899 },
  furn_7f_drying_rack: { widthX: 1.5, heightY: 1.662, depthZ: 0.474 },
  furn_7f_master_console: { widthX: 1.52, heightY: 1.25, depthZ: 0.596 },
  furn_7f_roof_ac_unit: { widthX: 1.094, heightY: 1.165, depthZ: 0.76 },
  furn_7f_roof_antenna_junk: { widthX: 0.957, heightY: 1.846, depthZ: 0.677 },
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
 * Curated 3F 1990s courtyard tenement (四合天井围廊·中空漏雨黑井) furniture & exterior placements:
 * - Room A (301 暗室卧室, X[-14.31..-8.09], Z[8.09..14.31]): bed + nightstand/calendar + moonlit curtain + desk + stool
 * - Room B (303 断电户套间, X[-14.31..-8.09], Z[-14.31..-8.09]): sagging sofa + rug + ceiling fan + tea table + stool + console
 * - Room C (三楼总配电房, X[8.09..14.31], Z[-14.31..-8.09]): HV cabinet + workbench + stool (alongside auto transformer)
 * - Room D (三楼储煤间, X[8.09..14.31], Z[8.09..14.31]): coal heap + briquettes + tall shelf + stool
 * - Courtyard Parapet Railings (roomKey: '', 12 seamless 3.20m segments at y=1.12m, local +Z facing courtyard void)
 * - Corridor Clutter (roomKey: '', 2 wet-corridor ladder/basin/drip-bucket clusters)
 */
export const FLOOR_3_FURNITURE_PLACEMENTS: readonly FloorFurniturePlacement[] = [
  // ---------- Room A: 301 暗室卧室 (bedroom, X[-14.31..-8.09], Z[8.09..14.31]) ----------
  {
    id: 'f3-301-bed',
    kind: 'furn_301_bed',
    roomKey: 'A',
    x: -13.8,
    y: 0,
    z: 12.85,
    rotY: Math.PI / 2, // Against West wall facing East; nightstand (-X) maps to +Z beside key-3f-elec
    footprint: footprintOf('furn_301_bed'),
    castShadow: true,
  },
  {
    id: 'f3-301-curtain',
    kind: 'furn_301_curtain',
    roomKey: 'A',
    x: -11.4,
    y: 0,
    z: 14.17,
    rotY: Math.PI, // Flush against South exterior wall facing North
    footprint: footprintOf('furn_301_curtain'),
    castShadow: false,
  },
  {
    id: 'f3-301-desk',
    kind: 'furn_desk',
    roomKey: 'A',
    x: -8.36,
    y: 0,
    z: 13.15,
    rotY: -Math.PI / 2, // Against East wall south of door swing, beside bat-3f-2
    footprint: footprintOf('furn_desk'),
    castShadow: true,
  },
  {
    id: 'f3-301-stool',
    kind: 'furn_stool',
    roomKey: 'A',
    x: -9.1,
    y: 0,
    z: 12.6,
    rotY: Math.PI / 2,
    footprint: footprintOf('furn_stool'),
    castShadow: true,
  },

  // ---------- Room B: 303 断电户套间 (living_room, X[-14.31..-8.09], Z[-14.31..-8.09]) ----------
  {
    id: 'f3-303-sofa',
    kind: 'furn_303_sofa',
    roomKey: 'B',
    x: -10.85,
    y: 0,
    z: -8.76,
    rotY: Math.PI, // Against South wall facing North, clear of door-3f-303 swing
    footprint: footprintOf('furn_303_sofa'),
    castShadow: true,
  },
  {
    id: 'f3-303-rug',
    kind: 'furn_rug',
    roomKey: 'B',
    x: -10.85,
    y: 0.012,
    z: -9.6,
    rotY: 0,
    footprint: null,
    castShadow: false,
  },
  {
    id: 'f3-303-fan',
    kind: 'furn_303_fan',
    roomKey: 'B',
    x: -11.2,
    y: 2.52,
    z: -11.2,
    rotY: 0, // Suspended from ceiling center (y + 0.68 = 3.20m)
    footprint: null,
    castShadow: false,
  },
  {
    id: 'f3-303-tea-table',
    kind: 'furn_tea_table',
    roomKey: 'B',
    x: -13.9,
    y: 0,
    z: -10.45,
    rotY: Math.PI / 2, // Against West wall beside note-3f
    footprint: footprintOf('furn_tea_table'),
    castShadow: true,
  },
  {
    id: 'f3-303-stool',
    kind: 'furn_stool',
    roomKey: 'B',
    x: -13.92,
    y: 0,
    z: -11.25,
    rotY: 0,
    footprint: footprintOf('furn_stool'),
    castShadow: true,
  },
  {
    id: 'f3-303-console',
    kind: 'furn_console_table',
    roomKey: 'B',
    x: -8.35,
    y: 0,
    z: -11.75,
    rotY: -Math.PI / 2, // Against East wall north of door swing
    footprint: footprintOf('furn_console_table'),
    castShadow: true,
  },

  // ---------- Room C: 三楼总配电房 (electrical, X[8.09..14.31], Z[-14.31..-8.09]) ----------
  {
    id: 'f3-elec-cabinet',
    kind: 'furn_elec_cabinet',
    roomKey: 'C',
    x: 10.65,
    y: 0,
    z: -14.02,
    rotY: 0, // Against North wall facing South, west of breaker-3f
    footprint: footprintOf('furn_elec_cabinet'),
    castShadow: true,
  },
  {
    id: 'f3-elec-workbench',
    kind: 'furn_console_table',
    roomKey: 'C',
    x: 10.8,
    y: 0,
    z: -8.34,
    rotY: Math.PI, // Against South wall, clear of iron door & auto transformer
    footprint: footprintOf('furn_console_table'),
    castShadow: true,
  },
  {
    id: 'f3-elec-stool',
    kind: 'furn_stool',
    roomKey: 'C',
    x: 10.8,
    y: 0,
    z: -9.05,
    rotY: 0,
    footprint: footprintOf('furn_stool'),
    castShadow: true,
  },

  // ---------- Room D: 三楼储煤间 (storage, X[8.09..14.31], Z[8.09..14.31]) ----------
  {
    id: 'f3-coal-heap',
    kind: 'furn_coal_heap',
    roomKey: 'D',
    x: 10.9,
    y: 0,
    z: 13.76,
    rotY: Math.PI, // Against South wall between bat-3f-6 and meter-3f-coal
    footprint: footprintOf('furn_coal_heap'),
    castShadow: true,
  },
  {
    id: 'f3-coal-shelf',
    kind: 'furn_shelf_cabinet',
    roomKey: 'D',
    x: 13.99,
    y: 0,
    z: 11.45,
    rotY: -Math.PI / 2, // Against East wall between wardrobe and meter
    footprint: footprintOf('furn_shelf_cabinet'),
    castShadow: true,
  },
  {
    id: 'f3-coal-stool',
    kind: 'furn_stool',
    roomKey: 'D',
    x: 8.35,
    y: 0,
    z: 11.35,
    rotY: Math.PI / 2, // Against West wall south of door-3f-coal swing
    footprint: footprintOf('furn_stool'),
    castShadow: true,
  },

  // ---------- Courtyard Parapet Railings (roomKey: '', 12 × 3.20m segments at y=1.12m) ----------
  // North parapet edge (z = -4.8, local +Z gutter projects South into courtyard void)
  {
    id: 'f3-railing-n-1',
    kind: 'furn_courtyard_railing',
    roomKey: '',
    x: -3.2,
    y: 1.12,
    z: -4.8,
    rotY: 0,
    footprint: null,
    castShadow: false,
  },
  {
    id: 'f3-railing-n-2',
    kind: 'furn_courtyard_railing',
    roomKey: '',
    x: 0,
    y: 1.12,
    z: -4.8,
    rotY: 0,
    footprint: null,
    castShadow: false,
  },
  {
    id: 'f3-railing-n-3',
    kind: 'furn_courtyard_railing',
    roomKey: '',
    x: 3.2,
    y: 1.12,
    z: -4.8,
    rotY: 0,
    footprint: null,
    castShadow: false,
  },
  // South parapet edge (z = +4.8, local +Z gutter projects North into courtyard void)
  {
    id: 'f3-railing-s-1',
    kind: 'furn_courtyard_railing',
    roomKey: '',
    x: -3.2,
    y: 1.12,
    z: 4.8,
    rotY: Math.PI,
    footprint: null,
    castShadow: false,
  },
  {
    id: 'f3-railing-s-2',
    kind: 'furn_courtyard_railing',
    roomKey: '',
    x: 0,
    y: 1.12,
    z: 4.8,
    rotY: Math.PI,
    footprint: null,
    castShadow: false,
  },
  {
    id: 'f3-railing-s-3',
    kind: 'furn_courtyard_railing',
    roomKey: '',
    x: 3.2,
    y: 1.12,
    z: 4.8,
    rotY: Math.PI,
    footprint: null,
    castShadow: false,
  },
  // West parapet edge (x = -4.8, local +Z gutter projects East into courtyard void)
  {
    id: 'f3-railing-w-1',
    kind: 'furn_courtyard_railing',
    roomKey: '',
    x: -4.8,
    y: 1.12,
    z: -3.2,
    rotY: Math.PI / 2,
    footprint: null,
    castShadow: false,
  },
  {
    id: 'f3-railing-w-2',
    kind: 'furn_courtyard_railing',
    roomKey: '',
    x: -4.8,
    y: 1.12,
    z: 0,
    rotY: Math.PI / 2,
    footprint: null,
    castShadow: false,
  },
  {
    id: 'f3-railing-w-3',
    kind: 'furn_courtyard_railing',
    roomKey: '',
    x: -4.8,
    y: 1.12,
    z: 3.2,
    rotY: Math.PI / 2,
    footprint: null,
    castShadow: false,
  },
  // East parapet edge (x = +4.8, local +Z gutter projects West into courtyard void)
  {
    id: 'f3-railing-e-1',
    kind: 'furn_courtyard_railing',
    roomKey: '',
    x: 4.8,
    y: 1.12,
    z: -3.2,
    rotY: -Math.PI / 2,
    footprint: null,
    castShadow: false,
  },
  {
    id: 'f3-railing-e-2',
    kind: 'furn_courtyard_railing',
    roomKey: '',
    x: 4.8,
    y: 1.12,
    z: 0,
    rotY: -Math.PI / 2,
    footprint: null,
    castShadow: false,
  },
  {
    id: 'f3-railing-e-3',
    kind: 'furn_courtyard_railing',
    roomKey: '',
    x: 4.8,
    y: 1.12,
    z: 3.2,
    rotY: -Math.PI / 2,
    footprint: null,
    castShadow: false,
  },

  // ---------- Courtyard Corridor Clutter (roomKey: '') ----------
  {
    id: 'f3-corridor-clutter-west',
    kind: 'furn_floor3_clutter',
    roomKey: '',
    x: -9.6,
    y: 0,
    z: -4.38,
    rotY: 0, // West corridor cell (2,4), back against North wall (-4.71)
    footprint: footprintOf('furn_floor3_clutter'),
    castShadow: true,
  },
  {
    id: 'f3-corridor-clutter-east',
    kind: 'furn_floor3_clutter',
    roomKey: '',
    x: 9.55,
    y: 0,
    z: 4.38,
    rotY: Math.PI, // East corridor cell (8,6), back against South wall (4.71)
    footprint: footprintOf('furn_floor3_clutter'),
    castShadow: true,
  },
];

/**
 * 4F v5.0 「双环套 S 形迷宫」房间家具占位（第二阶段：只复用现有 GLB，不等新模型）。
 *
 * 13×13 可变网格，每格 3.2m；cellToWorld(col,row) = ((col-6)*3.2, (row-6)*3.2)，行 0 在最北。
 * 房间内部净空 = 单元格外包框内缩 WALL_THICKNESS/2 (0.09m)：
 * - A `401 烧纸客厅` (living_room)  X[-17.51..-11.29] Z[11.29..17.51]
 *     门 door-4f-401-out 在 (-16.0, 11.2) 向南开；衣柜 wardrobe-4f-401-out 在 (1,11) 背南墙，
 *     交互点 (-16.0, 16.28)；电表 meter-4f-401-out 在 (2,10) 东墙，交互点 (-12.15, 12.8)
 * - B `401 烧纸里屋` (bedroom)       X[-11.11..-4.89]  Z[11.29..17.51]
 *     门 door-4f-401-inner 在 (-9.6, 11.2) 向南开；暗表 meter-4f-401-inner 在 (4,11) 南墙，
 *     交互点 (-6.4, 16.65)。本房间登记了家具 → 自动床 collider 自动消失（见 buildRoomFurnitureColliders）
 * - C `402 堆煤储物间` (storage)      X[-17.51..-11.29] Z[1.69..7.91]
 *     门 door-4f-402 在 (-11.2, 6.4) 向西开；衣柜 wardrobe-4f-402 在 (1,7) 背北墙，交互点 (-16.0, 2.92)；
 *     钥匙 key-4f-weak (-12.45, 3.45)；电表 meter-4f-402 在 (1,8) 西墙，交互点 (-16.65, 6.4)；
 *     老周笔记 (-16.32, 6.64)
 * - D `403 断电套间` (living_room)    X[11.29..17.51]  Z[11.29..17.51]
 *     门 door-4f-403 在 (11.2, 12.8) 向东开；衣柜 wardrobe-4f-403 在 (11,10) 背东墙，交互点 (16.28, 12.8)；
 *     副闸 breaker-4f-sub 在 (11,11) 南墙，交互点 (16.0, 16.65)；电表 meter-4f-403 在 (10,11) 南墙，
 *     交互点 (12.8, 16.65)
 * - E `弱电井机房` (electrical)        X[-4.71..1.51]   Z[-17.51..-11.29]
 *     门 door-4f-weak 在 (-3.2, -11.2) 向北开；主闸 breaker-4f-main 在 (5,1) 北墙，交互点 (-3.2, -16.65)；
 *     总表 meter-4f-weak 在 (6,1) 北墙，交互点 (0, -16.65)；自动变压器 collider 锚在 (6,2) = (0, -12.8)
 * - F `404 门前观察室` (duty_office)   X[11.29..17.51]  Z[-17.51..-11.29]
 *     门 door-4f-obs 在 (12.8, -11.2) 向北开；衣柜 wardrobe-4f-obs 在 (11,2) 背东墙，交互点 (16.28, -12.8)；
 *     倒转表 meter-4f-obs 在 (11,1) 北墙，交互点 (16.0, -16.65)
 * - G `405 纸扎间` (storage)          X[11.29..17.51]  Z[-1.51..4.71]
 *     门 door-4f-paper 在 (11.2, 0) 向东开；钥匙 key-4f-inner (13.15, 0.25)
 *
 * 4F v5.0 终版道具布局（7 间实景房 + 4 处走廊烧纸遗留堆）：
 * 接入 8 件 4F 专属 90 年代民俗恐怖 PBR GLB（401 铁皮烧纸火盆、401 里屋遗像供案、402 蜂窝煤木箱、
 * 403 断电双头应急灯茶几、405 民俗纸人、405 纸扎半成品工作台、405 白纸「奠」字丧灯笼、
 * 4F 走廊角落烧纸遗留堆），全面替换第一阶段占位家具并由 `createFloor4TenementProps` 渲染走廊件。
 */
export const FLOOR_4_FURNITURE_PLACEMENTS: readonly FloorFurniturePlacement[] = [
  // ---------- Room A: 401 烧纸客厅 (living_room, X[-17.51..-11.29], Z[11.29..17.51]) ----------
  {
    id: 'f4-401-rug',
    kind: 'furn_rug',
    roomKey: 'A',
    x: -14.4,
    y: 0,
    z: 14.4,
    rotY: 0, // 烧纸客厅中央地毯（无碰撞）
    footprint: null,
    castShadow: false,
  },
  {
    id: 'f4-401-console',
    kind: 'furn_console_table',
    roomKey: 'A',
    x: -13.3,
    y: 0,
    z: 17.27,
    rotY: Math.PI, // 背靠南墙 (17.51)，当供桌用；避开 (1,11) 衣柜与 (2,10) 电表
    footprint: footprintOf('furn_console_table'),
    castShadow: true,
  },
  {
    id: 'f4-401-brazier',
    kind: 'furn_401_brazier',
    roomKey: 'A',
    x: -14.2,
    y: 0,
    z: 14.7,
    rotY: 0, // 铁皮烧纸火盆（含纸灰余烬、锡箔元宝与破蒲扇），压在地毯上
    footprint: footprintOf('furn_401_brazier'),
    castShadow: true,
  },
  {
    id: 'f4-401-armchair',
    kind: 'furn_armchair',
    roomKey: 'A',
    x: -12.0,
    y: 0,
    z: 15.2,
    rotY: -Math.PI / 2, // 背靠东墙 (-11.29) 朝西，留空门→衣柜的西侧通道
    footprint: footprintOf('furn_armchair'),
    castShadow: true,
  },
  {
    id: 'f4-401-lantern',
    kind: 'furn_lantern',
    roomKey: 'A',
    x: -14.2,
    y: 2.7,
    z: 14.7,
    rotY: 0, // 吸顶灯笼 (3.20 - 0.497 ≈ 2.70m)，悬在烧纸盆正上方
    footprint: null,
    castShadow: false,
  },

  // ---------- Room B: 401 烧纸里屋 (bedroom, X[-11.11..-4.89], Z[11.29..17.51]) ----------
  {
    id: 'f4-401-inner-bed',
    kind: 'furn_luohan_bed',
    roomKey: 'B',
    x: -5.32,
    y: 0,
    z: 13.0,
    rotY: -Math.PI / 2, // 背靠东墙 (-4.89) 朝西，避开 (-9.6, 11.2) 门扇与南墙暗表
    footprint: footprintOf('furn_luohan_bed'),
    castShadow: true,
  },
  {
    id: 'f4-401-inner-altar',
    kind: 'furn_401_inner_altar',
    roomKey: 'B',
    x: -10.85,
    y: 0,
    z: 16.2,
    rotY: Math.PI / 2, // 背靠西墙 (-11.11) 朝东，黑框遗像供案正对房内与床前，避开门扇摆幅
    footprint: footprintOf('furn_401_inner_altar'),
    castShadow: true,
  },
  {
    id: 'f4-401-inner-stool',
    kind: 'furn_stool',
    roomKey: 'B',
    x: -7.0,
    y: 0,
    z: 13.0,
    rotY: 0, // 床前凳，避开 (-6.4, 16.65) 暗表交互点
    footprint: footprintOf('furn_stool'),
    castShadow: true,
  },

  // ---------- Room C: 402 堆煤储物间 (storage, X[-17.51..-11.29], Z[1.69..7.91]) ----------
  {
    id: 'f4-402-coal',
    kind: 'furn_coal_heap',
    roomKey: 'C',
    x: -13.6,
    y: 0,
    z: 7.0,
    rotY: 0, // 散煤堆靠南墙；避开 (-11.2, 6.4) 门扇、(-16.32, 6.64) 笔记与钥匙
    footprint: footprintOf('furn_coal_heap'),
    castShadow: true,
  },
  {
    id: 'f4-402-shelf',
    kind: 'furn_shelf_cabinet',
    roomKey: 'C',
    x: -13.9,
    y: 0,
    z: 1.99,
    rotY: 0, // 背靠北墙 (1.69) 朝南，与 (1,7) 衣柜留 1.1m 通道
    footprint: footprintOf('furn_shelf_cabinet'),
    castShadow: true,
  },
  {
    id: 'f4-402-coal-crate',
    kind: 'furn_402_coal_crate',
    roomKey: 'C',
    x: -13.35,
    y: 0,
    z: 4.75,
    rotY: 0, // 402 专属蜂窝煤木板箱（紧邻弱电机房钥匙 (-12.45, 3.45)，离东墙留 1.6m 通道）
    footprint: footprintOf('furn_402_coal_crate'),
    castShadow: true,
  },

  // ---------- Room D: 403 断电套间 (living_room, X[11.29..17.51], Z[11.29..17.51]) ----------
  {
    id: 'f4-403-sofa',
    kind: 'furn_303_sofa',
    roomKey: 'D',
    x: 14.4,
    y: 0,
    z: 11.95,
    rotY: 0, // 背靠北墙 (11.29) 朝南；避开 (11.2, 12.8) 门扇与 (11,10) 衣柜
    footprint: footprintOf('furn_303_sofa'),
    castShadow: true,
  },
  {
    id: 'f4-403-emergency-lamp',
    kind: 'furn_403_emergency_lamp',
    roomKey: 'D',
    x: 14.4,
    y: 0,
    z: 14.4,
    rotY: 0, // 403 专属断电双头消防应急灯茶几（亮红警灯珠与残光），保证门→衣柜/副闸/电表可达
    footprint: footprintOf('furn_403_emergency_lamp'),
    castShadow: true,
  },
  {
    id: 'f4-403-tv',
    kind: 'furn_tv_cabinet',
    roomKey: 'D',
    x: 14.6,
    y: 0,
    z: 17.19,
    rotY: Math.PI, // 背靠南墙 (17.51) 朝北，夹在 (10,11) 电表与 (11,11) 副闸之间
    footprint: footprintOf('furn_tv_cabinet'),
    castShadow: true,
  },

  // ---------- Room E: 弱电井机房 (electrical, X[-4.71..1.51], Z[-17.51..-11.29]) ----------
  {
    id: 'f4-weak-elec-cabinet',
    kind: 'furn_elec_cabinet',
    roomKey: 'E',
    x: 1.22,
    y: 0,
    z: -15.2,
    rotY: -Math.PI / 2, // 背靠东墙 (1.51) 朝西；与 (6,2) 自动变压器留 0.58m，避开 (6,1) 总表
    footprint: footprintOf('furn_elec_cabinet'),
    castShadow: true,
  },
  {
    id: 'f4-weak-desk',
    kind: 'furn_desk',
    roomKey: 'E',
    x: -4.45,
    y: 0,
    z: -15.4,
    rotY: Math.PI / 2, // 背靠西墙 (-4.71) 朝东；避开 (-3.2, -11.2) 门扇与 (-3.2, -16.65) 主闸
    footprint: footprintOf('furn_desk'),
    castShadow: true,
  },

  // ---------- Room F: 404 门前观察室 (duty_office, X[11.29..17.51], Z[-17.51..-11.29]) ----------
  {
    id: 'f4-obs-desk',
    kind: 'furn_desk',
    roomKey: 'F',
    x: 13.2,
    y: 0,
    z: -17.25,
    rotY: 0, // 背靠北墙 (-17.51) 朝南；避开 (11,1) 倒转表与 (11,2) 铁柜
    footprint: footprintOf('furn_desk'),
    castShadow: true,
  },
  {
    id: 'f4-obs-bookshelf',
    kind: 'furn_bookshelf_radio',
    roomKey: 'F',
    x: 11.56,
    y: 0,
    z: -15.2,
    rotY: Math.PI / 2, // 背靠西墙 (11.29) 朝东；避开 (12.8, -11.2) 门扇摆幅
    footprint: footprintOf('furn_bookshelf_radio'),
    castShadow: true,
  },
  {
    id: 'f4-obs-stool',
    kind: 'furn_stool',
    roomKey: 'F',
    x: 13.2,
    y: 0,
    z: -16.45,
    rotY: 0, // 值班凳，贴着办公桌前沿
    footprint: footprintOf('furn_stool'),
    castShadow: true,
  },

  // ---------- Room G: 405 纸扎间 (storage, X[11.29..17.51], Z[-1.51..4.71]) ----------
  {
    id: 'f4-405-paper-effigy',
    kind: 'furn_405_paper_effigy',
    roomKey: 'G',
    x: 14.55,
    y: 0,
    z: 0.45,
    rotY: -Math.PI / 2, // 405 民俗纸人立像面向西侧房门与钥匙 (13.15, 0.25)，距钥匙 1.1m 不挡拾取
    footprint: footprintOf('furn_405_paper_effigy'),
    castShadow: true,
  },
  {
    id: 'f4-405-craft-table',
    kind: 'furn_405_paper_craft_table',
    roomKey: 'G',
    x: 17.2,
    y: 0,
    z: 3.1,
    rotY: -Math.PI / 2, // 纸扎半成品工作台背靠东墙 (17.51) 朝西
    footprint: footprintOf('furn_405_paper_craft_table'),
    castShadow: true,
  },
  {
    id: 'f4-405-white-lantern',
    kind: 'furn_405_white_lantern',
    roomKey: 'G',
    x: 14.6,
    y: 2.66,
    z: 2.4,
    rotY: -Math.PI / 2, // 白纸「奠」字丧灯笼吸顶 (2.66 + 0.531 = 3.191m)，正面朝西正对房门
    footprint: null,
    castShadow: false,
  },

  // ---------- 4F Corridor Ritual & Clutter Props (roomKey: '') ----------
  {
    id: 'f4-corr-south-entry',
    kind: 'furn_floor4_corridor_altar',
    roomKey: '',
    x: 3.2,
    y: 0,
    z: 14.8,
    rotY: 0, // 南廊 (7,11) 贴北实墙 (7,10) 朝南，出生点面西前行右侧第一眼定调
    footprint: footprintOf('furn_floor4_corridor_altar'),
    castShadow: true,
  },
  {
    id: 'f4-corr-mid-south',
    kind: 'furn_floor4_corridor_altar',
    roomKey: '',
    x: 0.0,
    y: 0,
    z: 5.2,
    rotY: 0, // 中南环廊 (6,8) 贴北实墙 (6,7) 朝南，远离 402 门、路标与电池
    footprint: footprintOf('furn_floor4_corridor_altar'),
    castShadow: true,
  },
  {
    id: 'f4-corr-mid-east',
    kind: 'furn_floor4_corridor_altar',
    roomKey: '',
    x: 3.2,
    y: 0,
    z: -2.0,
    rotY: Math.PI, // 中北环廊 (7,5) 贴南实墙 (7,6) 朝北，通道净宽 >2.4m
    footprint: footprintOf('furn_floor4_corridor_altar'),
    castShadow: true,
  },
  {
    id: 'f4-corr-north-west',
    kind: 'furn_floor4_corridor_altar',
    roomKey: '',
    x: -16.0,
    y: 0,
    z: -10.8,
    rotY: 0, // 北廊西拐角 (1,3) 贴北实墙 (1,2) 朝南，远离弱电井与楼梯门禁
    footprint: footprintOf('furn_floor4_corridor_altar'),
    castShadow: true,
  },
];

/**
 * Curated 5F 1990s mourning-hall / opera-storage / fire-pump props across the 4 real 5F rooms:
 * - Room A (`501 设灵堂屋`, X[-4.71..4.71], Z[-4.71..4.71]): mourning altar + twin wreaths + brazier + armchairs + lanterns
 * - Room B (`502 守夜偏房`, X[-11.11..-4.89], Z[-11.11..-4.89]): bed + curtain + bookshelf radio + stool + ceiling fan
 * - Room C (`505 戏服储藏室`, split west/east blocks around the central corridor): trunks + costume racks + stool
 * - Room D (`消防水泵房`, X[4.89..11.11], Z[-11.11..-4.89]): fire pump + electrical cabinet
 * - 5F ring corridor (`roomKey: ''`): wreath + corridor altar + wreath
 */
export const FLOOR_5_FURNITURE_PLACEMENTS: readonly FloorFurniturePlacement[] = [
  // ---------- Room A: 501 设灵堂屋 (mourning_hall, X[-4.71..4.71], Z[-4.71..4.71]) ----------
  {
    id: 'f5-501-altar',
    kind: 'furn_501_mourning_altar',
    roomKey: 'A',
    x: 0.0,
    y: 0,
    z: -1.65,
    rotY: 0, // 灵堂正中供桌，背靠北墙
    footprint: footprintOf('furn_501_mourning_altar'),
    castShadow: true,
  },
  {
    id: 'f5-501-wreath-w',
    kind: 'furn_501_funeral_wreath',
    roomKey: 'A',
    x: -3.2,
    y: 0,
    z: -1.5,
    rotY: 0,
    footprint: footprintOf('furn_501_funeral_wreath'),
    castShadow: true,
  },
  {
    id: 'f5-501-wreath-e',
    kind: 'furn_501_funeral_wreath',
    roomKey: 'A',
    x: 3.2,
    y: 0,
    z: -1.5,
    rotY: 0,
    footprint: footprintOf('furn_501_funeral_wreath'),
    castShadow: true,
  },
  {
    id: 'f5-501-brazier',
    kind: 'furn_401_brazier',
    roomKey: 'A',
    x: 1.55,
    y: 0,
    z: 0.45,
    rotY: 0, // 灵堂烧纸火盆，避开 501 香案侧电表与 bat-5f-2
    footprint: footprintOf('furn_401_brazier'),
    castShadow: true,
  },
  {
    id: 'f5-501-armchair-w',
    kind: 'furn_armchair',
    roomKey: 'A',
    x: -4.2,
    y: 0,
    z: 0.5,
    rotY: Math.PI / 2,
    footprint: footprintOf('furn_armchair'),
    castShadow: true,
  },
  {
    id: 'f5-501-armchair-e',
    kind: 'furn_armchair',
    roomKey: 'A',
    x: 4.2,
    y: 0,
    z: 0.5,
    rotY: -Math.PI / 2,
    footprint: footprintOf('furn_armchair'),
    castShadow: true,
  },
  {
    id: 'f5-501-lantern-w',
    kind: 'furn_405_white_lantern',
    roomKey: 'A',
    x: -2.2,
    y: 2.66,
    z: 0.8,
    rotY: 0, // 吊挂白灯笼（无碰撞）
    footprint: null,
    castShadow: false,
  },
  {
    id: 'f5-501-lantern-e',
    kind: 'furn_405_white_lantern',
    roomKey: 'A',
    x: 2.2,
    y: 2.66,
    z: 0.8,
    rotY: 0, // 吊挂白灯笼（无碰撞）
    footprint: null,
    castShadow: false,
  },

  // ---------- Room B: 502 守夜偏房 (bedroom, X[-11.11..-4.89], Z[-11.11..-4.89]) ----------
  {
    id: 'f5-502-bed',
    kind: 'furn_301_bed',
    roomKey: 'B',
    x: -9.55,
    y: 0,
    z: -5.55,
    rotY: Math.PI,
    footprint: footprintOf('furn_301_bed'),
    castShadow: true,
  },
  {
    id: 'f5-502-curtain',
    kind: 'furn_301_curtain',
    roomKey: 'B',
    x: -5.05,
    y: 1.25,
    z: -9.4,
    rotY: -Math.PI / 2, // 贴东墙门帘，避开 (3,2) 衣柜
    footprint: footprintOf('furn_301_curtain'),
    castShadow: false,
  },
  {
    id: 'f5-502-bookshelf',
    kind: 'furn_bookshelf_radio',
    roomKey: 'B',
    x: -7.5,
    y: 0,
    z: -5.18,
    rotY: Math.PI,
    footprint: footprintOf('furn_bookshelf_radio'),
    castShadow: true,
  },
  {
    id: 'f5-502-stool',
    kind: 'furn_stool',
    roomKey: 'B',
    x: -5.45,
    y: 0,
    z: -5.55,
    rotY: 0,
    footprint: footprintOf('furn_stool'),
    castShadow: true,
  },
  {
    id: 'f5-502-fan',
    kind: 'furn_303_fan',
    roomKey: 'B',
    x: -8.0,
    y: 2.5,
    z: -8.0,
    rotY: 0, // 吊扇（无碰撞）
    footprint: null,
    castShadow: false,
  },

  // ---------- Room C: 505 戏服储藏室 — 西库 (X[-11.11..-4.89], Z[4.89..7.91]) ----------
  {
    id: 'f5-505w-trunk',
    kind: 'furn_505_opera_trunk',
    roomKey: 'C',
    x: -8.2,
    y: 0,
    z: 5.25,
    rotY: 0,
    footprint: footprintOf('furn_505_opera_trunk'),
    castShadow: true,
  },
  {
    id: 'f5-505w-rack',
    kind: 'furn_505_costume_rack',
    roomKey: 'C',
    x: -5.6,
    y: 0,
    z: 5.2,
    rotY: 0,
    footprint: footprintOf('furn_505_costume_rack'),
    castShadow: true,
  },
  {
    id: 'f5-505w-stool',
    kind: 'furn_stool',
    roomKey: 'C',
    x: -8.8,
    y: 0,
    z: 7.55,
    rotY: Math.PI,
    footprint: footprintOf('furn_stool'),
    castShadow: true,
  },

  // ---------- Room C: 505 戏服储藏室 — 东库 (X[4.89..11.11], Z[4.89..7.91]) ----------
  {
    id: 'f5-505e-trunk',
    kind: 'furn_505_opera_trunk',
    roomKey: 'C',
    x: 8.1,
    y: 0,
    z: 5.25,
    rotY: 0,
    footprint: footprintOf('furn_505_opera_trunk'),
    castShadow: true,
  },
  {
    id: 'f5-505e-rack',
    kind: 'furn_505_costume_rack',
    roomKey: 'C',
    x: 5.65,
    y: 0,
    z: 5.2,
    rotY: 0,
    footprint: footprintOf('furn_505_costume_rack'),
    castShadow: true,
  },

  // ---------- Room D: 消防水泵房 (electrical, X[4.89..11.11], Z[-11.11..-4.89]) ----------
  {
    id: 'f5-pump-main',
    kind: 'furn_5f_fire_pump',
    roomKey: 'D',
    x: 7.6,
    y: 0,
    z: -10.65,
    rotY: 0,
    footprint: footprintOf('furn_5f_fire_pump'),
    castShadow: true,
  },
  {
    id: 'f5-pump-elec-cabinet',
    kind: 'furn_elec_cabinet',
    roomKey: 'D',
    x: 5.22,
    y: 0,
    z: -6.8,
    rotY: Math.PI / 2, // 贴西墙，避开 (7,3) 总配电闸与 (7,4) 高压表
    footprint: footprintOf('furn_elec_cabinet'),
    castShadow: true,
  },

  // ---------- 5F 环廊 (roomKey: '') ----------
  {
    id: 'f5-corr-south-wreath',
    kind: 'furn_501_funeral_wreath',
    roomKey: '',
    x: 6.4,
    y: 0,
    z: 14.0,
    rotY: Math.PI, // 南廊贴南墙
    footprint: footprintOf('furn_501_funeral_wreath'),
    castShadow: true,
  },
  {
    id: 'f5-corr-west-altar',
    kind: 'furn_floor4_corridor_altar',
    roomKey: '',
    x: -5.22,
    y: 0,
    z: 0.0,
    rotY: -Math.PI / 2, // 内环西廊贴 501 西墙
    footprint: footprintOf('furn_floor4_corridor_altar'),
    castShadow: true,
  },
  {
    id: 'f5-corr-east-wreath',
    kind: 'furn_501_funeral_wreath',
    roomKey: '',
    x: 5.2,
    y: 0,
    z: 0.0,
    rotY: Math.PI / 2, // 内环东廊贴 501 东墙
    footprint: footprintOf('furn_501_funeral_wreath'),
    castShadow: true,
  },
];

/**
 * Curated 6F 1990s fire-truth furniture placements across the 8 字错位双环回廊 rooms:
 * - Room A (`老周留宿间`, X[-11.11..-4.89], Z[1.69..4.71]): desk + stool + bookshelf radio
 * - Room B (`601 猫眼暗间`, X[4.89..11.11], Z[1.69..4.71]): bed + TV cabinet + curtain
 * - Room C (`603 焦黑起火点`, X[-11.11..-4.89], Z[-4.71..-1.69]): burnt stove + coal heap
 * - Room D (`水表控制室`, X[4.89..11.11], Z[-4.71..-1.69]): water manifold + stool
 * - Room E (`404 室内部`, X[-4.71..4.71], Z[-14.31..-8.09]): burnt shrine + charred bed + brazier + curtain + white lantern
 * - 6F ring corridor (`roomKey: ''`): south clutter + corridor altar + west clutter
 */
export const FLOOR_6_FURNITURE_PLACEMENTS: readonly FloorFurniturePlacement[] = [
  // ---------- Room A: 老周留宿间 (duty_office, X[-11.11..-4.89], Z[1.69..4.71]) ----------
  {
    id: 'f6-zhou-desk',
    kind: 'furn_desk',
    roomKey: 'A',
    x: -6.4,
    y: 0,
    z: 1.96,
    rotY: 0,
    footprint: footprintOf('furn_desk'),
    castShadow: true,
    desktopTopY: 0.76,
  },
  {
    id: 'f6-zhou-stool',
    kind: 'furn_stool',
    roomKey: 'A',
    x: -6.4,
    y: 0,
    z: 2.58,
    rotY: Math.PI,
    footprint: footprintOf('furn_stool'),
    castShadow: true,
  },
  {
    id: 'f6-zhou-bookshelf',
    kind: 'furn_bookshelf_radio',
    roomKey: 'A',
    x: -8.85,
    y: 0,
    z: 1.98,
    rotY: 0,
    footprint: footprintOf('furn_bookshelf_radio'),
    castShadow: true,
  },

  // ---------- Room B: 601 猫眼暗间 (bedroom, X[4.89..11.11], Z[1.69..4.71]) ----------
  {
    id: 'f6-601-bed',
    kind: 'furn_301_bed',
    roomKey: 'B',
    x: 6.45,
    y: 0,
    z: 2.18,
    rotY: 0,
    footprint: footprintOf('furn_301_bed'),
    castShadow: true,
  },
  {
    id: 'f6-601-tv',
    kind: 'furn_tv_cabinet',
    roomKey: 'B',
    x: 8.8,
    y: 0,
    z: 4.35,
    rotY: Math.PI,
    footprint: footprintOf('furn_tv_cabinet'),
    castShadow: true,
  },
  {
    id: 'f6-601-curtain',
    kind: 'furn_301_curtain',
    roomKey: 'B',
    x: 5.05,
    y: 1.25,
    z: 3.45,
    rotY: Math.PI / 2,
    footprint: footprintOf('furn_301_curtain'),
    castShadow: false,
  },

  // ---------- Room C: 603 焦黑起火点 (kitchen, X[-11.11..-4.89], Z[-4.71..-1.69]) ----------
  {
    id: 'f6-603-burnt-stove',
    kind: 'furn_603_burnt_stove',
    roomKey: 'C',
    x: -8.3,
    y: 0,
    z: -4.38,
    rotY: 0,
    footprint: footprintOf('furn_603_burnt_stove'),
    castShadow: true,
  },
  {
    id: 'f6-603-coal',
    kind: 'furn_coal_heap',
    roomKey: 'C',
    x: -5.45,
    y: 0,
    z: -3.85,
    rotY: -Math.PI / 2,
    footprint: footprintOf('furn_coal_heap'),
    castShadow: true,
  },

  // ---------- Room D: 水表控制室 (electrical, X[4.89..11.11], Z[-4.71..-1.69]) ----------
  {
    id: 'f6-water-manifold',
    kind: 'furn_6f_water_manifold',
    roomKey: 'D',
    x: 5.15,
    y: 0,
    z: -3.2,
    rotY: Math.PI / 2,
    footprint: footprintOf('furn_6f_water_manifold'),
    castShadow: true,
  },
  {
    id: 'f6-water-stool',
    kind: 'furn_stool',
    roomKey: 'D',
    x: 8.15,
    y: 0,
    z: -4.45,
    rotY: 0,
    footprint: footprintOf('furn_stool'),
    castShadow: true,
  },

  // ---------- Room E: 404 室内部 (room_404, X[-4.71..4.71], Z[-14.31..-8.09]) ----------
  {
    id: 'f6-404-shrine',
    kind: 'furn_404_burnt_shrine',
    roomKey: 'E',
    x: 0.0,
    y: 0,
    z: -11.15,
    rotY: 0,
    footprint: footprintOf('furn_404_burnt_shrine'),
    castShadow: true,
  },
  {
    id: 'f6-404-charred-bed',
    kind: 'furn_404_charred_bed',
    roomKey: 'E',
    x: 4.2,
    y: 0,
    z: -12.6,
    rotY: -Math.PI / 2,
    footprint: footprintOf('furn_404_charred_bed'),
    castShadow: true,
  },
  {
    id: 'f6-404-brazier',
    kind: 'furn_401_brazier',
    roomKey: 'E',
    x: -3.2,
    y: 0,
    z: -9.5,
    rotY: 0,
    footprint: footprintOf('furn_401_brazier'),
    castShadow: true,
  },
  {
    id: 'f6-404-curtain',
    kind: 'furn_301_curtain',
    roomKey: 'E',
    x: -4.55,
    y: 1.25,
    z: -10.3,
    rotY: Math.PI / 2,
    footprint: footprintOf('furn_301_curtain'),
    castShadow: false,
  },
  {
    id: 'f6-404-white-lantern',
    kind: 'furn_405_white_lantern',
    roomKey: 'E',
    x: 0.0,
    y: 2.66,
    z: -11.15,
    rotY: 0,
    footprint: null, // 吊灯（无碰撞）
    castShadow: false,
  },

  // ---------- 6F 环廊 (roomKey: '') ----------
  {
    id: 'f6-corr-south-clutter',
    kind: 'furn_floor3_clutter',
    roomKey: '',
    x: 6.4,
    y: 0,
    z: 14.0,
    rotY: Math.PI,
    footprint: footprintOf('furn_floor3_clutter'),
    castShadow: true,
  },
  {
    id: 'f6-corr-center-altar',
    kind: 'furn_floor4_corridor_altar',
    roomKey: '',
    x: 0.0,
    y: 0,
    z: 7.5, // 中廊贴南隔墙（z=7.64 会压到 row8 隔墙碰撞盒，故内收 0.14m）
    rotY: Math.PI,
    footprint: footprintOf('furn_floor4_corridor_altar'),
    castShadow: true,
  },
  {
    id: 'f6-corr-west-clutter',
    kind: 'furn_corridor_clutter',
    roomKey: '',
    x: -9.6,
    y: 0,
    z: -14.0,
    rotY: 0,
    footprint: footprintOf('furn_corridor_clutter'),
    castShadow: true,
  },
];

/**
 * Curated 7F open-sky rooftop & master power-room furniture placements:
 * - Room A (`电梯水箱机房` rooftop_pump, X[-11.11..-4.89], Z[-4.71..1.51]): water tank pump + aux fire pump + elec cabinet
 * - Room B (`旧物晾晒棚` storage, X[4.89..11.11], Z[-4.71..1.51]): drying rack + shelf cabinet + clutter + stool
 * - Room C (`天台总配电室` electrical, X[-11.11..-1.69], Z[-14.31..-8.09]): master console + 2 elec cabinets + desk + stool
 * - 7F open-sky rooftop (`roomKey: ''`): 4 AC units + 2 antenna junk piles (all ground-mounted, no ceiling props)
 */
export const FLOOR_7_FURNITURE_PLACEMENTS: readonly FloorFurniturePlacement[] = [
  // ---------- Room A: 电梯水箱机房 (rooftop_pump, X[-11.11..-4.89], Z[-4.71..1.51]) ----------
  {
    id: 'f7-tank-main',
    kind: 'furn_7f_water_tank_pump',
    roomKey: 'A',
    x: -8.6,
    y: 0,
    z: 0.88,
    rotY: Math.PI,
    footprint: footprintOf('furn_7f_water_tank_pump'),
    castShadow: true,
  },
  {
    id: 'f7-tank-aux-pump',
    kind: 'furn_5f_fire_pump',
    roomKey: 'A',
    x: -10.15,
    y: 0,
    z: -4.2,
    rotY: 0,
    footprint: footprintOf('furn_5f_fire_pump'),
    castShadow: true,
  },
  {
    id: 'f7-tank-elec-cabinet',
    kind: 'furn_elec_cabinet',
    roomKey: 'A',
    x: -10.72,
    y: 0,
    z: -2.2,
    rotY: Math.PI / 2,
    footprint: footprintOf('furn_elec_cabinet'),
    castShadow: true,
  },

  // ---------- Room B: 旧物晾晒棚 (storage, X[4.89..11.11], Z[-4.71..1.51]) ----------
  {
    id: 'f7-shed-drying-rack',
    kind: 'furn_7f_drying_rack',
    roomKey: 'B',
    x: 8.1,
    y: 0,
    z: -4.25,
    rotY: 0,
    footprint: footprintOf('furn_7f_drying_rack'),
    castShadow: true,
  },
  {
    id: 'f7-shed-shelf',
    kind: 'furn_shelf_cabinet',
    roomKey: 'B',
    x: 10.72,
    y: 0,
    z: -0.95,
    rotY: -Math.PI / 2,
    footprint: footprintOf('furn_shelf_cabinet'),
    castShadow: true,
  },
  {
    id: 'f7-shed-clutter',
    kind: 'furn_corridor_clutter',
    roomKey: 'B',
    x: 7.3,
    y: 0,
    z: 1.12,
    rotY: Math.PI,
    footprint: footprintOf('furn_corridor_clutter'),
    castShadow: true,
  },
  {
    id: 'f7-shed-stool',
    kind: 'furn_stool',
    roomKey: 'B',
    x: 8.1,
    y: 0,
    z: -2.0,
    rotY: 0,
    footprint: footprintOf('furn_stool'),
    castShadow: true,
  },

  // ---------- Room C: 天台总配电室 (electrical, X[-11.11..-1.69], Z[-14.31..-8.09]) ----------
  {
    id: 'f7-master-console',
    kind: 'furn_7f_master_console',
    roomKey: 'C',
    x: -6.4,
    y: 0,
    z: -13.85,
    rotY: 0,
    footprint: footprintOf('furn_7f_master_console'),
    castShadow: true,
  },
  {
    id: 'f7-master-elec-nw',
    kind: 'furn_elec_cabinet',
    roomKey: 'C',
    x: -8.65,
    y: 0,
    z: -13.95,
    rotY: 0,
    footprint: footprintOf('furn_elec_cabinet'),
    castShadow: true,
  },
  {
    id: 'f7-master-elec-w',
    kind: 'furn_elec_cabinet',
    roomKey: 'C',
    x: -10.75,
    y: 0,
    z: -9.8,
    rotY: Math.PI / 2,
    footprint: footprintOf('furn_elec_cabinet'),
    castShadow: true,
  },
  {
    id: 'f7-master-desk',
    kind: 'furn_desk',
    roomKey: 'C',
    x: -4.15,
    y: 0,
    z: -13.98,
    rotY: 0,
    footprint: footprintOf('furn_desk'),
    castShadow: true,
  },
  {
    id: 'f7-master-stool',
    kind: 'furn_stool',
    roomKey: 'C',
    x: -6.4,
    y: 0,
    z: -12.9,
    rotY: Math.PI,
    footprint: footprintOf('furn_stool'),
    castShadow: true,
  },

  // ---------- 7F open-sky rainy rooftop (roomKey: '', ground-mounted only) ----------
  {
    id: 'f7-roof-ac-sw',
    kind: 'furn_7f_roof_ac_unit',
    roomKey: '',
    x: -9.6,
    y: 0,
    z: 7.42,
    rotY: Math.PI,
    footprint: footprintOf('furn_7f_roof_ac_unit'),
    castShadow: true,
  },
  {
    id: 'f7-roof-ac-se',
    kind: 'furn_7f_roof_ac_unit',
    roomKey: '',
    x: 9.6,
    y: 0,
    z: 7.42,
    rotY: Math.PI,
    footprint: footprintOf('furn_7f_roof_ac_unit'),
    castShadow: true,
  },
  {
    id: 'f7-roof-ac-mid-e',
    kind: 'furn_7f_roof_ac_unit',
    roomKey: '',
    x: 8.0,
    y: 0,
    z: -5.35,
    rotY: Math.PI,
    footprint: footprintOf('furn_7f_roof_ac_unit'),
    castShadow: true,
  },
  {
    id: 'f7-roof-ac-nw',
    kind: 'furn_7f_roof_ac_unit',
    roomKey: '',
    x: -13.82,
    y: 0,
    z: -6.4,
    rotY: Math.PI / 2,
    footprint: footprintOf('furn_7f_roof_ac_unit'),
    castShadow: true,
  },
  {
    id: 'f7-roof-antenna-w',
    kind: 'furn_7f_roof_antenna_junk',
    roomKey: '',
    x: -6.4,
    y: 0,
    z: 10.72,
    rotY: Math.PI,
    footprint: footprintOf('furn_7f_roof_antenna_junk'),
    castShadow: true,
  },
  {
    id: 'f7-roof-antenna-e',
    kind: 'furn_7f_roof_antenna_junk',
    roomKey: '',
    x: 6.4,
    y: 0,
    z: 10.72,
    rotY: Math.PI,
    footprint: footprintOf('furn_7f_roof_antenna_junk'),
    castShadow: true,
  },
];

const EMPTY_PLACEMENTS: readonly FloorFurniturePlacement[] = [];
const EMPTY_AABBS: readonly Aabb2D[] = [];
const placementsByFloorRoomCache = new Map<number, Map<string, readonly FloorFurniturePlacement[]>>();
const furnitureCollidersCache = new Map<number, readonly Aabb2D[]>();

function round3(value: number): number {
  const r = Math.round(value * 1000) / 1000;
  return r === 0 ? 0 : r;
}

/**
 * Returns curated GLB furniture placements for a given floor (and optionally filtered to a room).
 * Pass `roomKey = ''` to query corridor/courtyard-mounted placements (e.g. 2F corridor clutter,
 * 3F courtyard parapet railings & corridor clutter); omit `roomKey` to get all placements on that floor.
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
        : floorNumber === 3
          ? FLOOR_3_FURNITURE_PLACEMENTS
          : floorNumber === 4
            ? FLOOR_4_FURNITURE_PLACEMENTS
            : floorNumber === 5
              ? FLOOR_5_FURNITURE_PLACEMENTS
              : floorNumber === 6
                ? FLOOR_6_FURNITURE_PLACEMENTS
                : floorNumber === 7
                  ? FLOOR_7_FURNITURE_PLACEMENTS
                  : null;
  if (!list) return EMPTY_PLACEMENTS;
  if (roomKey === undefined) return list;

  let byRoom = placementsByFloorRoomCache.get(floorNumber);
  if (!byRoom) {
    byRoom = new Map<string, FloorFurniturePlacement[]>();
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      let bucket = byRoom.get(p.roomKey) as FloorFurniturePlacement[] | undefined;
      if (!bucket) {
        bucket = [];
        byRoom.set(p.roomKey, bucket);
      }
      bucket.push(p);
    }
    placementsByFloorRoomCache.set(floorNumber, byRoom);
  }
  return byRoom.get(roomKey) ?? EMPTY_PLACEMENTS;
}

/**
 * Computes the world-space axis-aligned bounding box for a placed furniture piece,
 * accounting for arbitrary Y-axis rotation. Returns null for non-colliding pieces (rug, lantern, ceiling fan, parapet railing).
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
      : placement.id.startsWith('f7-')
        ? 'furn7f'
        : placement.id.startsWith('f6-')
        ? 'furn6f'
        : placement.id.startsWith('f5-')
        ? 'furn5f'
        : placement.id.startsWith('f4-')
        ? 'furn4f'
        : placement.id.startsWith('f3-')
          ? 'furn3f'
          : placement.id.startsWith('f2-')
            ? 'furn2f'
            : 'furn1f';
  const roomSeg = placement.roomKey || 'corridor';
  return {
    id: `${floorTag}-${roomSeg}-${placement.id}`,
    minX: round3(placement.x - halfX),
    maxX: round3(placement.x + halfX),
    minZ: round3(placement.z - halfZ),
    maxZ: round3(placement.z + halfZ),
  };
}

/**
 * Returns the cached immutable 2D collision AABBs for all solid curated furniture pieces on a floor.
 * Internal callers must never mutate the returned array.
 */
export function getCachedFloorFurnitureColliders(floorNumber: number): readonly Aabb2D[] {
  let cached = furnitureCollidersCache.get(floorNumber);
  if (cached) return cached;

  const placements = getFloorFurniturePlacements(floorNumber);
  if (placements.length === 0) {
    furnitureCollidersCache.set(floorNumber, EMPTY_AABBS);
    return EMPTY_AABBS;
  }
  const colliders: Aabb2D[] = [];
  for (let i = 0; i < placements.length; i++) {
    const aabb = computeFurniturePlacementAabb(placements[i], floorNumber);
    if (aabb) colliders.push(aabb);
  }
  furnitureCollidersCache.set(floorNumber, colliders);
  return colliders;
}

/**
 * Builds the 2D collision AABBs for all solid curated furniture pieces on the specified floor.
 * Returns a fresh shallow array copy so external callers cannot mutate the floor cache.
 */
export function buildFloorFurnitureColliders(floorNumber: number): Aabb2D[] {
  const cached = getCachedFloorFurnitureColliders(floorNumber);
  return cached.length === 0 ? [] : cached.slice();
}

/**
 * Builds the 2D collision AABBs for all solid 1F furniture pieces.
 * Non-colliding decor (`furn_rug`, `furn_lantern`) is automatically excluded.
 */
export function buildFloor1FurnitureColliders(): Aabb2D[] {
  return buildFloorFurnitureColliders(1);
}
