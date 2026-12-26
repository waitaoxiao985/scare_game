/**
 * Exports all 7 compiled single-player floors (1F–7F), GLB furniture & extra prop placements,
 * walkable grids, corridor folklore decals, enriched resident doors, 3D spatial audio emitters,
 * reactive prop configs, Director He walkie-talkie beats, rule scenarios, 6 Lao Zhou notes,
 * 6 rules, themes, audio paths, and 3 endings from the pure TypeScript single-source-of-truth
 * engines into:
 *   godot-client/data/singleplayer_floors.json
 *
 * Run: npx tsx scripts/export-godot-singleplayer-data.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  CELL_SIZE,
  cellToWorld,
  compileFloorLayout,
  worldToCell,
  type CompiledFloorData,
} from '../src/utils/buildingLayouts';
import { WALL_THICKNESS, type Aabb2D } from '../src/utils/floorLayout';
import {
  computeFurniturePlacementAabb,
  FURNITURE_DIMENSIONS,
  getFloorFurniturePlacements,
  type FloorFurniturePlacement,
  type FurnitureKind,
} from '../src/utils/floorFurnitureLayout';
import {
  buildFloorScenario,
  createRuleTaboo,
  evaluateDoorKnock,
  FAKE_DOOR_REACTION_POOL,
  formatFakeDoorLockedMessage,
  MASTER_METER_ID,
  OPERA_LOOK_DOWN_PITCH_RAD,
  stepRuleTaboo,
  TRUE_ENDING_REQUIRED_NOTES,
} from '../src/utils/ruleEngine';
import {
  getFloorSpatialLoopEmitters,
  SPATIAL_AUDIO_ASSET_PATHS,
  type SpatialLoopEmitterSpec,
} from '../src/utils/spatialAudioEngine';
import {
  getReactivePropCategory,
  type ReactivePropCategory,
} from '../src/utils/propProgressionEngine';
import {
  WALKIE_CONFIG,
  WALKIE_SCRIPT,
  type WalkieBeat,
  type WalkieBeatId,
} from '../src/utils/walkieTalkieEngine';
import {
  DEFAULT_TRIGGER_INTERVAL,
  HORROR_TRIGGER_EVENTS,
} from '../src/utils/horrorTriggers';
import {
  HALLUCINATION_CONFIG,
  HALLUCINATION_EFFECTS,
} from '../src/utils/hallucinationEngine';
import {
  CRT_BOOT_MILESTONES,
  CRT_BOOT_MIN_DURATION_MS,
  INTRO_STORY_ACTS,
  INTRO_TOTAL_DURATION_MS,
  PROLOGUE_INTRO_ACTS,
} from '../src/utils/introSequenceEngine';
import {
  OPENING_CINEMA_ACTS,
  OPENING_CINEMA_DEFAULT_DURATION_SEC,
  OPENING_CINEMA_LAMP_CLICK_SEC,
  OPENING_CINEMA_SKIP_UNLOCK_SEC,
  OPENING_CINEMA_SUBTITLES,
} from '../src/utils/openingCinemaEngine';
import {
  PROLOGUE_GHOST_PURSUIT_SPAWN,
  PROLOGUE_INITIAL_OPEN_DOORS,
  PROLOGUE_LOCKED_DISTRACTION_DOORS,
  PROLOGUE_SPAWN,
  validatePrologueMeterDecision,
} from '../src/utils/prologueEngine';
import { HEARTBEAT_CONFIG } from '../src/utils/heartbeatEngine';
import { BATTERY_CONFIG } from '../src/utils/batteryEngine';
import { BATTERY_REPLENISH_CONFIG } from '../src/utils/batteryRespawnEngine';
import { ALL_SFX_ASSET_IDS } from '../src/utils/sfxManifest';
import { getFloorTheme } from '../src/scene/floorTheme';
import { formatDoorLabel, STORY_NOTES } from '../src/data/storyClues';
import { ENDING_COPY, getEndingToast, NORMAL_ENDING_HINT } from '../src/data/endings';
import { ANOMALIES, COVER_PRESETS, GAME_META, LIGHTING_MOODS, RULES } from '../src/data/gameData';

const FURNITURE_KIND_TO_GLB: Record<FurnitureKind, string> = {
  furn_luohan_bed: 'furn_luohan_bed.glb',
  furn_console_table: 'furn_console_table.glb',
  furn_desk: 'furn_desk.glb',
  furn_shelf_cabinet: 'furn_shelf_cabinet.glb',
  furn_armchair: 'furn_armchair.glb',
  furn_tea_table: 'furn_tea_table.glb',
  furn_stool: 'furn_stool.glb',
  furn_screen: 'furn_screen.glb',
  furn_rug: 'furn_rug.glb',
  furn_lantern: 'furn_lantern.glb',
  furn_tofu_stove: 'prop_tofu_stove_90s.glb',
  furn_stone_mill: 'prop_stone_mill_90s.glb',
  furn_tv_cabinet: 'prop_tv_cabinet_90s.glb',
  furn_bath_pool: 'prop_bath_pool_90s.glb',
  furn_sewing_machine: 'prop_sewing_machine_90s.glb',
  furn_bookshelf_radio: 'prop_bookshelf_radio_90s.glb',
  furn_corridor_clutter: 'prop_corridor_clutter_90s.glb',
  furn_301_bed: 'prop_301_bed_90s.glb',
  furn_301_curtain: 'prop_301_curtain_90s.glb',
  furn_303_sofa: 'prop_303_sofa_90s.glb',
  furn_303_fan: 'prop_303_fan_90s.glb',
  furn_elec_cabinet: 'prop_elec_cabinet_90s.glb',
  furn_coal_heap: 'prop_coal_heap_90s.glb',
  furn_floor3_clutter: 'prop_floor3_clutter_90s.glb',
  furn_courtyard_railing: 'prop_courtyard_railing_90s.glb',
  furn_401_brazier: 'prop_401_brazier_90s.glb',
  furn_401_inner_altar: 'prop_401_inner_altar_90s.glb',
  furn_402_coal_crate: 'prop_402_coal_crate_90s.glb',
  furn_403_emergency_lamp: 'prop_403_emergency_lamp_90s.glb',
  furn_405_paper_effigy: 'prop_405_paper_effigy_90s.glb',
  furn_405_paper_craft_table: 'prop_405_paper_craft_table_90s.glb',
  furn_405_white_lantern: 'prop_405_white_lantern_90s.glb',
  furn_floor4_corridor_altar: 'prop_floor4_corridor_altar_90s.glb',
  furn_501_mourning_altar: 'prop_501_mourning_altar_90s.glb',
  furn_501_funeral_wreath: 'prop_501_funeral_wreath_90s.glb',
  furn_505_opera_trunk: 'prop_505_opera_trunk_90s.glb',
  furn_505_costume_rack: 'prop_505_costume_rack_90s.glb',
  furn_5f_fire_pump: 'prop_5f_fire_pump_90s.glb',
  furn_603_burnt_stove: 'prop_603_burnt_stove_90s.glb',
  furn_6f_water_manifold: 'prop_6f_water_manifold_90s.glb',
  furn_404_burnt_shrine: 'prop_404_burnt_shrine_90s.glb',
  furn_404_charred_bed: 'prop_404_charred_bed_90s.glb',
  furn_7f_water_tank_pump: 'prop_7f_water_tank_pump_90s.glb',
  furn_7f_drying_rack: 'prop_7f_drying_rack_90s.glb',
  furn_7f_master_console: 'prop_7f_master_console_90s.glb',
  furn_7f_roof_ac_unit: 'prop_7f_roof_ac_unit_90s.glb',
  furn_7f_roof_antenna_junk: 'prop_7f_roof_antenna_junk_90s.glb',
};

const FLOOR_AMBIENT_OGG: Record<number, string> = {
  1: 'f1_duty_tenement_loop.ogg',
  2: 'f2_damp_bath_loop.ogg',
  3: 'f3_courtyard_rain_loop.ogg',
  4: 'f4_paper_ritual_loop.ogg',
  5: 'f5_mourning_hall_loop.ogg',
  6: 'f6_404_radio_opera_loop.ogg',
  7: 'f7_rooftop_hv_loop.ogg',
};

const KOUPI_TEXTURES = [
  'koupi_疏通.png',
  'koupi_开锁.png',
  'koupi_办证.png',
  'koupi_家电.png',
] as const;

interface ExportedGrid {
  cellSize: number;
  gridCols: number;
  gridRows: number;
  originX: number;
  originZ: number;
  walkable: number[][];
}

interface ExportedExtraProp {
  id: string;
  glb: string;
  x: number;
  y: number;
  z: number;
  rotY: number;
  scale: number;
  hasCollider: boolean;
  halfW: number;
  halfD: number;
  heightY: number;
}

interface ExportedDecal {
  id: string;
  texture: string;
  x: number;
  y: number;
  z: number;
  rotY: number;
  width: number;
  height: number;
  kind: string;
}

interface ExportedSpatialAudio {
  id: string;
  ogg: string;
  x: number;
  y: number;
  z: number;
  maxDistance: number;
  volumeDb: number;
  doorId: string;
}

interface ExportedReactiveProp {
  furnitureId: string;
  category: ReactivePropCategory;
  watchMode: 'turn_when_unseen' | 'emissive_escalate' | 'strobe';
}

interface ExportedWalkieChoice {
  key: string;
  label: string;
  reply: string;
  response: string;
  stance: 'probe' | 'comply' | 'defy';
}

interface ExportedWalkieBeat {
  id: string;
  trigger: 'enter' | 'first_meter' | 'breaker';
  speaker: string;
  lines: string[];
  defiantLines: string[];
  silenceResponse: string | null;
  coughBefore: boolean;
  choices: ExportedWalkieChoice[];
}

function round3(value: number): number {
  const r = Math.round(value * 1000) / 1000;
  return r === 0 ? 0 : r;
}

function hexToRgbArray(hex: number): [number, number, number] {
  return [
    Number((((hex >> 16) & 0xff) / 255).toFixed(4)),
    Number((((hex >> 8) & 0xff) / 255).toFixed(4)),
    Number(((hex & 0xff) / 255).toFixed(4)),
  ];
}

function hashString(input: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

function isWalkableChar(ch: string | undefined): boolean {
  return Boolean(ch && ch !== '#' && ch !== ' ' && ch !== 'V');
}

function buildFloorGrid(compiled: CompiledFloorData): ExportedGrid {
  const origin = cellToWorld(0, 0, compiled.gridCols, compiled.gridRows);
  const walkable: number[][] = [];
  let walkableCount = 0;
  for (let r = 0; r < compiled.gridRows; r++) {
    const rowArr: number[] = [];
    const line = compiled.grid[r] ?? '';
    for (let c = 0; c < compiled.gridCols; c++) {
      const w = isWalkableChar(line[c]) ? 1 : 0;
      rowArr.push(w);
      walkableCount += w;
    }
    walkable.push(rowArr);
  }
  // Verify exact coordinate agreement with cellToWorld(col, row)
  for (let r = 0; r < compiled.gridRows; r++) {
    for (let c = 0; c < compiled.gridCols; c++) {
      const expected = cellToWorld(c, r, compiled.gridCols, compiled.gridRows);
      const gx = round3(origin.x + c * CELL_SIZE);
      const gz = round3(origin.z + r * CELL_SIZE);
      if (Math.abs(gx - expected.x) > 1e-3 || Math.abs(gz - expected.z) > 1e-3) {
        throw new Error(
          `[export-godot-sp] Grid coordinate mismatch on ${compiled.floorNumber}F (${c},${r}): (${gx},${gz}) != (${expected.x},${expected.z})`
        );
      }
    }
  }
  if (walkableCount !== compiled.slabs.length) {
    throw new Error(
      `[export-godot-sp] Grid walkable count mismatch on ${compiled.floorNumber}F: ${walkableCount} != slabs(${compiled.slabs.length})`
    );
  }
  return {
    cellSize: CELL_SIZE,
    gridCols: compiled.gridCols,
    gridRows: compiled.gridRows,
    originX: origin.x,
    originZ: origin.z,
    walkable,
  };
}

/**
 * Curated collision-safe placements for the remaining 4 Blender 90s GLB models
 * (`prop_duty_desk_set_90s.glb`, `prop_mailbox_90s.glb`, `prop_washroom_sink_90s.glb`,
 * `prop_transformer_90s.glb`) matching `src/scene/interiorProps.ts`.
 */
function buildExtraPropsForFloor(
  floorNumber: number,
  compiled: CompiledFloorData,
  furniture: readonly FloorFurniturePlacement[]
): ExportedExtraProp[] {
  const props: ExportedExtraProp[] = [];

  if (floorNumber === 1) {
    // 1F 老周传达室桌上台灯/暖水瓶/台账套件 (mounted directly on duty-desk desktop)
    props.push({
      id: 'extra-1f-duty-desk-set',
      glb: 'prop_duty_desk_set_90s.glb',
      x: -2.18,
      y: 0.76,
      z: 6.15,
      rotY: round3(-Math.PI / 2),
      scale: 1,
      hasCollider: false,
      halfW: 0.456,
      halfD: 0.21,
      heightY: 0.418,
    });
    // 1F 南门厅东墙 12 格信报箱 (wall inner face X=1.51; back at local Z=0 -> 0.02m proud)
    props.push({
      id: 'extra-1f-mailbox',
      glb: 'prop_mailbox_90s.glb',
      x: 1.49,
      y: 0,
      z: 6.4,
      rotY: round3(-Math.PI / 2),
      scale: 1,
      hasCollider: false,
      halfW: 0.62,
      halfD: 0.111,
      heightY: 1.48,
    });
    // 1F 公共水房南墙老式长条水池
    props.push({
      id: 'extra-1f-washroom-sink',
      glb: 'prop_washroom_sink_90s.glb',
      x: 0.2,
      y: 0,
      z: -2.08,
      rotY: round3(Math.PI),
      scale: 1,
      hasCollider: true,
      halfW: 0.59,
      halfD: 0.33,
      heightY: 1.32,
    });
    // 1F 物业工具房南墙高压变压器
    props.push({
      id: 'extra-1f-transformer',
      glb: 'prop_transformer_90s.glb',
      x: 6.4,
      y: 0,
      z: -2.12,
      rotY: round3(Math.PI),
      scale: 1,
      hasCollider: true,
      halfW: 0.38,
      halfD: 0.295,
      heightY: 1.68,
    });
  } else if (floorNumber === 2) {
    // 2F 205 废弃公共澡堂北墙水池
    props.push({
      id: 'extra-2f-washroom-sink',
      glb: 'prop_washroom_sink_90s.glb',
      x: 12.8,
      y: 0,
      z: 5.3,
      rotY: 0,
      scale: 1,
      hasCollider: true,
      halfW: 0.59,
      halfD: 0.33,
      heightY: 1.32,
    });
    // 2F 二楼配电间南墙高压变压器
    props.push({
      id: 'extra-2f-transformer',
      glb: 'prop_transformer_90s.glb',
      x: 12.8,
      y: 0,
      z: -8.52,
      rotY: round3(Math.PI),
      scale: 1,
      hasCollider: true,
      halfW: 0.38,
      halfD: 0.295,
      heightY: 1.68,
    });
  } else if (floorNumber === 3) {
    // 3F 总配电房北墙西角高压变压器 (远离东墙电表与北墙闸刀)
    props.push({
      id: 'extra-3f-transformer',
      glb: 'prop_transformer_90s.glb',
      x: 8.75,
      y: 0,
      z: -13.88,
      rotY: 0,
      scale: 1,
      hasCollider: true,
      halfW: 0.38,
      halfD: 0.295,
      heightY: 1.68,
    });
  } else if (floorNumber === 4) {
    // 4F 404 门前观察室桌上值班套件
    props.push({
      id: 'extra-4f-duty-desk-set',
      glb: 'prop_duty_desk_set_90s.glb',
      x: 13.2,
      y: 0.76,
      z: -17.25,
      rotY: 0,
      scale: 1,
      hasCollider: false,
      halfW: 0.456,
      halfD: 0.21,
      heightY: 0.418,
    });
    // 4F 弱电井机房南墙高压变压器
    props.push({
      id: 'extra-4f-transformer',
      glb: 'prop_transformer_90s.glb',
      x: 0.45,
      y: 0,
      z: -11.75,
      rotY: round3(Math.PI),
      scale: 1,
      hasCollider: true,
      halfW: 0.38,
      halfD: 0.295,
      heightY: 1.68,
    });
  } else if (floorNumber === 5) {
    // 5F 消防水泵房南墙高压变压器
    props.push({
      id: 'extra-5f-transformer',
      glb: 'prop_transformer_90s.glb',
      x: 9.6,
      y: 0,
      z: -5.32,
      rotY: round3(Math.PI),
      scale: 1,
      hasCollider: true,
      halfW: 0.38,
      halfD: 0.295,
      heightY: 1.68,
    });
  } else if (floorNumber === 6) {
    // 6F 老周留宿间桌上值班套件 (mounted directly on f6-zhou-desk)
    props.push({
      id: 'extra-6f-duty-desk-set',
      glb: 'prop_duty_desk_set_90s.glb',
      x: -6.4,
      y: 0.76,
      z: 1.96,
      rotY: 0,
      scale: 1,
      hasCollider: false,
      halfW: 0.456,
      halfD: 0.21,
      heightY: 0.418,
    });
  } else if (floorNumber === 7) {
    // 7F 天台总配电室东南角高压变压器
    props.push({
      id: 'extra-7f-transformer',
      glb: 'prop_transformer_90s.glb',
      x: -2.4,
      y: 0,
      z: -8.52,
      rotY: round3(Math.PI),
      scale: 1,
      hasCollider: true,
      halfW: 0.38,
      halfD: 0.295,
      heightY: 1.68,
    });
  }

  // Validate every extraProp against walls, furniture AABBs, doors, spawn, and interactive spots
  const furnAabbs: Aabb2D[] = [];
  for (const p of furniture) {
    const aabb = computeFurniturePlacementAabb(p, floorNumber);
    if (aabb) furnAabbs.push(aabb);
  }

  for (const prop of props) {
    const cell = worldToCell(prop.x, prop.z, compiled.gridCols, compiled.gridRows);
    const ch = compiled.grid[cell.row]?.[cell.col];
    if (!isWalkableChar(ch)) {
      throw new Error(
        `[export-godot-sp] extraProp "${prop.id}" at (${prop.x},${prop.z}) lies on non-walkable cell (${cell.col},${cell.row})`
      );
    }
    if (Math.hypot(prop.x - compiled.spawn.x, prop.z - compiled.spawn.z) < 1.1) {
      throw new Error(
        `[export-godot-sp] extraProp "${prop.id}" clips player spawn on ${floorNumber}F`
      );
    }
    if (!prop.hasCollider) continue;

    const c = Math.abs(Math.cos(prop.rotY));
    const s = Math.abs(Math.sin(prop.rotY));
    const hx = prop.halfW * c + prop.halfD * s;
    const hz = prop.halfW * s + prop.halfD * c;
    const minX = prop.x - hx;
    const maxX = prop.x + hx;
    const minZ = prop.z - hz;
    const maxZ = prop.z + hz;

    for (const w of compiled.staticWallColliders) {
      if (minX < w.maxX && maxX > w.minX && minZ < w.maxZ && maxZ > w.minZ) {
        throw new Error(
          `[export-godot-sp] extraProp "${prop.id}" clips static wall "${w.id}" on ${floorNumber}F`
        );
      }
    }
    for (const fa of furnAabbs) {
      if (minX < fa.maxX && maxX > fa.minX && minZ < fa.maxZ && maxZ > fa.minZ) {
        throw new Error(
          `[export-godot-sp] extraProp "${prop.id}" clips furniture "${fa.id}" on ${floorNumber}F`
        );
      }
    }
    for (const d of compiled.doors) {
      if (Math.hypot(prop.x - d.x, prop.z - d.z) < 1.45) {
        throw new Error(
          `[export-godot-sp] extraProp "${prop.id}" clips doorway "${d.id}" on ${floorNumber}F`
        );
      }
    }
    for (const w of compiled.wardrobes) {
      const wc = w.collider;
      if (minX < wc.maxX && maxX > wc.minX && minZ < wc.maxZ && maxZ > wc.minZ) {
        throw new Error(
          `[export-godot-sp] extraProp "${prop.id}" clips wardrobe "${w.id}" on ${floorNumber}F`
        );
      }
    }
    for (const m of compiled.meters) {
      if (Math.hypot(prop.x - m.interactX, prop.z - m.interactZ) < 0.85) {
        throw new Error(
          `[export-godot-sp] extraProp "${prop.id}" blocks meter "${m.id}" interact on ${floorNumber}F`
        );
      }
    }
    for (const b of compiled.breakers) {
      if (Math.hypot(prop.x - b.interactX, prop.z - b.interactZ) < 0.85) {
        throw new Error(
          `[export-godot-sp] extraProp "${prop.id}" blocks breaker "${b.id}" interact on ${floorNumber}F`
        );
      }
    }
  }

  return props;
}

interface CorridorWallSlot {
  mx: number;
  mz: number;
  nx: number;
  nz: number;
  tx: number;
  tz: number;
  rotY: number;
  len: number;
  surfaceOffset: number;
  distSpawn: number;
  wallTheme: string;
}

function findUnobstructedWallSlots(
  compiled: CompiledFloorData,
  extraProps: readonly ExportedExtraProp[],
  furniture: readonly FloorFurniturePlacement[]
): CorridorWallSlot[] {
  const halfCell = CELL_SIZE * 0.5;
  const fakeDoorPos = compiled.residentDoors
    .filter((rd) => Boolean(rd.wall))
    .map((rd) => {
      const inset = halfCell - 0.145;
      let dx = rd.x;
      let dz = rd.z;
      if (rd.wall === 'N') dz -= inset;
      else if (rd.wall === 'S') dz += inset;
      else if (rd.wall === 'W') dx -= inset;
      else if (rd.wall === 'E') dx += inset;
      return { x: dx, z: dz, r: 1.6 };
    });

  const occupied: Array<{ x: number; z: number; r: number }> = [
    ...compiled.doors.map((d) => ({ x: d.x, z: d.z, r: 1.45 })),
    ...compiled.meters.map((m) => ({ x: m.x, z: m.z, r: 1.25 })),
    ...compiled.breakers.map((b) => ({ x: b.x, z: b.z, r: 1.2 })),
    ...compiled.wardrobes.map((w) => ({ x: w.x, z: w.z, r: 1.45 })),
    ...compiled.signs.map((s) => ({ x: s.x, z: s.z, r: 1.35 })),
    ...fakeDoorPos,
    ...extraProps.map((ep) => ({ x: ep.x, z: ep.z, r: 1.35 })),
    ...furniture
      .filter((p) => p.roomKey === '' && p.footprint !== null)
      .map((p) => ({ x: p.x, z: p.z, r: 1.2 })),
  ];

  const slots: CorridorWallSlot[] = [];
  for (const w of compiled.walls) {
    if (w.isParapet || w.isLintel || w.height < 2.5) continue;
    const len = Math.hypot(w.x2 - w.x1, w.z2 - w.z1);
    if (len < 1.35) continue;

    const mx = (w.x1 + w.x2) * 0.5;
    const mz = (w.z1 + w.z2) * 0.5;
    const tx = (w.x2 - w.x1) / len;
    const tz = (w.z2 - w.z1) / len;
    // Exact 0.02m proud of wall box face (wall box extends thickness * 0.5 along outward normal)
    const surfaceOffset = (w.thickness ?? WALL_THICKNESS) * 0.5 + 0.02;

    for (const sign of [1, -1] as const) {
      const nx = -tz * sign;
      const nz = tx * sign;
      const probe = worldToCell(
        mx + nx * 0.9,
        mz + nz * 0.9,
        compiled.gridCols,
        compiled.gridRows
      );
      const ch = compiled.grid[probe.row]?.[probe.col];
      const isOpenCorridor = ch === '.' || ch === 'S' || ch === 'X';
      if (!isOpenCorridor) continue;

      const wx = mx + nx * surfaceOffset;
      const wz = mz + nz * surfaceOffset;
      if (occupied.some((o) => Math.hypot(o.x - wx, o.z - wz) < o.r)) continue;

      slots.push({
        mx,
        mz,
        nx,
        nz,
        tx,
        tz,
        rotY: round3(Math.atan2(nx, nz)),
        len,
        surfaceOffset,
        distSpawn: Math.hypot(wx - compiled.spawn.x, wz - compiled.spawn.z),
        wallTheme: w.wallTheme,
      });
    }
  }

  slots.sort((a, b) => a.distSpawn - b.distSpawn);
  return slots;
}

function buildFloorDecals(
  compiled: CompiledFloorData,
  hasForgedNotice: boolean,
  extraProps: readonly ExportedExtraProp[],
  furniture: readonly FloorFurniturePlacement[]
): ExportedDecal[] {
  const f = compiled.floorNumber;
  const slots = findUnobstructedWallSlots(compiled, extraProps, furniture);
  const usedSlots: CorridorWallSlot[] = [];
  const decals: ExportedDecal[] = [];

  const takeSlot = (
    minLen: number,
    minSpacing = 2.0,
    predicate?: (s: CorridorWallSlot) => boolean
  ): CorridorWallSlot | null => {
    for (const s of slots) {
      if (s.len < minLen) continue;
      if (usedSlots.some((u) => Math.hypot(u.mx - s.mx, u.mz - s.mz) < minSpacing)) continue;
      if (!predicate || predicate(s)) {
        usedSlots.push(s);
        return s;
      }
    }
    return null;
  };

  const pushDecal = (
    id: string,
    texture: string,
    slot: CorridorWallSlot,
    y: number,
    width: number,
    height: number,
    kind: string,
    alongOffset = 0
  ) => {
    const maxAlong = Math.max(0, (slot.len - width) * 0.5 - 0.12);
    const along = Math.max(-maxAlong, Math.min(maxAlong, alongOffset));
    decals.push({
      id,
      texture,
      x: round3(slot.mx + slot.nx * slot.surfaceOffset + slot.tx * along),
      y: round3(y),
      z: round3(slot.mz + slot.nz * slot.surfaceOffset + slot.tz * along),
      rotY: slot.rotY,
      width: round3(width),
      height: round3(height),
      kind,
    });
  };

  // 1. Primary property notice near entrance/corridor (5F & 6F display forged black-stamp notice)
  const noticeSlot = takeSlot(1.4, 2.0);
  if (noticeSlot) {
    pushDecal(
      `decal-f${f}-notice-main`,
      hasForgedNotice ? 'notice_fake_blackstamp.png' : 'notice_normal.png',
      noticeSlot,
      1.56,
      0.78,
      1.02,
      hasForgedNotice ? 'notice_forged' : 'notice'
    );
  }
  if (hasForgedNotice) {
    const secondNoticeSlot = takeSlot(1.4, 2.2);
    if (secondNoticeSlot) {
      pushDecal(
        `decal-f${f}-notice-normal`,
        'notice_normal.png',
        secondNoticeSlot,
        1.56,
        0.74,
        0.96,
        'notice'
      );
    }
  }

  // 2. Electrical safety poster (burnt variant on 5F/6F, normal on 1F-4F/7F)
  const useBurntPoster = f === 5 || f === 6;
  const posterSlot =
    (f === 6
      ? takeSlot(1.35, 2.0, (s) => s.wallTheme === 'burnt') ??
        takeSlot(1.35, 2.0, (s) => s.mx < 0 && s.mz < 0)
      : null) ?? takeSlot(1.35, 2.0);
  if (posterSlot) {
    pushDecal(
      `decal-f${f}-safety-poster`,
      useBurntPoster ? 'poster_safety_burnt.png' : 'poster_safety_normal.png',
      posterSlot,
      1.58,
      0.56,
      0.76,
      'poster'
    );
  }

  // 3. Authentic 1999 "牛皮癣" corridor stickers (疏通 / 开锁 / 办证 / 家电)
  const koupiCount = f === 7 ? 2 : 3;
  let seed = (f * 7919 + 19991127) >>> 0;
  const nextRand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed;
  };
  for (let i = 0; i < koupiCount; i++) {
    const slot = takeSlot(1.35, 1.9);
    if (!slot) break;
    const h = nextRand();
    const tex = KOUPI_TEXTURES[(f * 3 + i + ((h >>> 16) % KOUPI_TEXTURES.length)) % KOUPI_TEXTURES.length];
    const along = (((h >>> 8) % 5) - 2) * 0.22;
    const yPos = 1.38 + (((h >>> 12) % 5) - 2) * 0.05;
    pushDecal(`decal-f${f}-koupi-${i + 1}`, tex, slot, yPos, 0.3, 0.44, 'koupi', along);
  }

  // 4. Folklore / mourning / blood corridor wall decals on 4F–6F
  if (f === 4) {
    const slotA = takeSlot(1.35, 2.0);
    if (slotA) {
      pushDecal(`decal-f4-folklore-fu`, 'fu_inverted.png', slotA, 1.62, 0.42, 0.42, 'folklore');
    }
    const slotB = takeSlot(1.35, 2.0);
    if (slotB) {
      pushDecal(`decal-f4-folklore-chunlian`, 'chunlian_faded.png', slotB, 1.5, 0.24, 1.24, 'folklore');
    }
  } else if (f === 5) {
    const slotA = takeSlot(1.35, 2.0);
    if (slotA) {
      pushDecal(`decal-f5-mourning-fu`, 'fu_mourning.png', slotA, 1.62, 0.44, 0.44, 'mourning');
    }
    const slotB = takeSlot(1.35, 2.0);
    if (slotB) {
      pushDecal(`decal-f5-mourning-chunlian`, 'chunlian_mourning.png', slotB, 1.5, 0.24, 1.24, 'mourning');
    }
  } else if (f === 6) {
    const slotA = takeSlot(1.35, 2.0, (s) => s.mz < 0) ?? takeSlot(1.35, 2.0);
    if (slotA) {
      pushDecal(`decal-f6-blood-fu`, 'fu_blood.png', slotA, 1.62, 0.44, 0.44, 'blood');
    }
    const slotB = takeSlot(1.35, 2.0, (s) => s.mz < 0) ?? takeSlot(1.35, 2.0);
    if (slotB) {
      pushDecal(`decal-f6-blood-chunlian`, 'chunlian_blood.png', slotB, 1.5, 0.24, 1.24, 'blood');
    }
  }

  return decals;
}

function resolveDoorDecals(
  floorNumber: number,
  unitCode: string,
  is404: boolean,
  availableDecals: ReadonlySet<string>
): { doorplateTex: string; chunlianTex: string; fuTex: string } {
  const plateCandidate = `doorplate_${unitCode}.png`;
  const doorplateTex = availableDecals.has(plateCandidate) ? plateCandidate : '';

  if (is404) {
    return {
      doorplateTex,
      chunlianTex: 'chunlian_blood.png',
      fuTex: 'fu_blood.png',
    };
  }
  if (floorNumber === 5) {
    return {
      doorplateTex,
      chunlianTex: 'chunlian_mourning.png',
      fuTex: 'fu_mourning.png',
    };
  }
  const h = hashString(`${floorNumber}:${unitCode}`);
  if (floorNumber === 4) {
    const isRitual = unitCode === '401' || unitCode === '405' || h % 2 === 0;
    return {
      doorplateTex,
      chunlianTex: isRitual ? 'chunlian_mourning.png' : 'chunlian_faded.png',
      fuTex: isRitual ? 'fu_mourning.png' : 'fu_inverted.png',
    };
  }
  if (floorNumber === 6) {
    return {
      doorplateTex,
      chunlianTex: 'chunlian_mourning.png',
      fuTex: 'fu_inverted.png',
    };
  }
  if (floorNumber <= 2) {
    return {
      doorplateTex,
      chunlianTex: h % 2 === 0 ? 'chunlian_normal.png' : 'chunlian_faded.png',
      fuTex: h % 3 === 0 ? 'fu_inverted.png' : 'fu_normal.png',
    };
  }
  return {
    doorplateTex,
    chunlianTex: 'chunlian_faded.png',
    fuTex: h % 2 === 0 ? 'fu_inverted.png' : 'fu_normal.png',
  };
}

function hasFullHeightWallAt(
  compiled: CompiledFloorData,
  doorX: number,
  doorZ: number,
  rotY: number
): boolean {
  // Outward normal from door into corridor is (sin(rotY), cos(rotY)); wall center sits ~0.145m behind door.
  const backX = doorX - Math.sin(rotY) * 0.145;
  const backZ = doorZ - Math.cos(rotY) * 0.145;
  for (const w of compiled.walls) {
    if (w.isParapet || w.isLintel || w.height < 2.5) continue;
    const vx = w.x2 - w.x1;
    const vz = w.z2 - w.z1;
    const lenSq = vx * vx + vz * vz;
    if (lenSq < 1e-4) continue;
    const t = Math.max(0, Math.min(1, ((backX - w.x1) * vx + (backZ - w.z1) * vz) / lenSq));
    const px = w.x1 + t * vx;
    const pz = w.z1 + t * vz;
    if (Math.hypot(backX - px, backZ - pz) <= 0.25) {
      return true;
    }
  }
  return false;
}

function enrichResidentDoors(
  compiled: CompiledFloorData,
  availableDecals: ReadonlySet<string>
) {
  const f = compiled.floorNumber;
  const inset = CELL_SIZE * 0.5 - 0.145;

  return compiled.residentDoors.map((rd) => {
    const unitCode = rd.unitSuffix === '404' ? '404' : `${f}${rd.unitSuffix}`;
    const is404 = rd.unitSuffix === '404' || unitCode === '404';
    const { doorplateTex, chunlianTex, fuTex } = resolveDoorDecals(
      f,
      unitCode,
      is404,
      availableDecals
    );

    const linkedDoor = !rd.wall
      ? compiled.doors.find((d) => Math.hypot(d.x - rd.x, d.z - rd.z) < 2.0) ?? null
      : null;

    let wallMount: { wallX: number; wallZ: number; rotY: number } | null = null;
    if (rd.wall) {
      let wx = rd.x;
      let wz = rd.z;
      let rotY = 0;
      if (rd.wall === 'N') {
        wz = round3(rd.z - inset);
        rotY = 0;
      } else if (rd.wall === 'S') {
        wz = round3(rd.z + inset);
        rotY = round3(Math.PI);
      } else if (rd.wall === 'W') {
        wx = round3(rd.x - inset);
        rotY = round3(Math.PI / 2);
      } else {
        wx = round3(rd.x + inset);
        rotY = round3(-Math.PI / 2);
      }
      if (!hasFullHeightWallAt(compiled, wx, wz, rotY)) {
        throw new Error(
          `[export-godot-sp] residentDoor "${f}${rd.unitSuffix}" wall="${rd.wall}" at (${wx},${wz}) does not back onto a full-height non-parapet wall`
        );
      }
      wallMount = { wallX: wx, wallZ: wz, rotY };
    } else if (linkedDoor) {
      wallMount = {
        wallX: linkedDoor.x,
        wallZ: linkedDoor.z,
        rotY: round3(linkedDoor.rotY),
      };
    }
    // Note: open-sky parapet anchors without a real door or full-height wall (e.g. 7F 404 on 1.12m parapet)
    // intentionally omit wallX/wallZ/rotY so Godot never floats a 2.3m door over a low parapet.

    const hasRedShoes = is404 || (f === 5 && unitCode === '501');

    return {
      ...rd,
      id: `res-f${f}-${rd.unitSuffix}`,
      unitCode,
      label: formatDoorLabel(rd.unitSuffix, f),
      doorplateTex,
      chunlianTex,
      fuTex,
      isIron: true,
      hasRedShoes,
      ...(wallMount ?? {}),
      linkedDoorId: linkedDoor?.id ?? '',
    };
  });
}

function resolveSpatialEmitterY(spec: SpatialLoopEmitterSpec): number {
  if (spec.id === 'spatial-f1-101-parlor' || spec.id === 'spatial-f3-courtyard-rain') {
    return 2.6;
  }
  if (spec.id === 'spatial-f4-401-brazier' || spec.id === 'spatial-f2-bath-pool') {
    return 0.55;
  }
  return 1.25;
}

function buildSpatialAudioForFloor(floorNumber: number): ExportedSpatialAudio[] {
  const emitters = getFloorSpatialLoopEmitters(floorNumber);
  return emitters.map((spec) => {
    const rawPath = SPATIAL_AUDIO_ASSET_PATHS[spec.assetId];
    const ogg = rawPath.replace(/^\.\/audio\//, '');
    const volumeDb = Number((20 * Math.log10(Math.max(0.05, spec.baseGain)) + 3.0).toFixed(2));
    return {
      id: spec.id,
      ogg,
      x: round3(spec.x),
      y: resolveSpatialEmitterY(spec),
      z: round3(spec.z),
      maxDistance: spec.maxDistance,
      volumeDb,
      doorId: spec.occludingDoorId ?? '',
    };
  });
}

const REACTIVE_WATCH_MODE: Partial<
  Record<ReactivePropCategory, 'turn_when_unseen' | 'emissive_escalate' | 'strobe'>
> = {
  paper_effigy: 'turn_when_unseen',
  costume_rack: 'turn_when_unseen',
  inner_altar: 'turn_when_unseen',
  funeral_wreath: 'turn_when_unseen',
  mourning_altar: 'emissive_escalate',
  brazier: 'emissive_escalate',
  burnt_shrine: 'emissive_escalate',
  white_lantern: 'emissive_escalate',
  classic_lantern: 'emissive_escalate',
  burnt_stove: 'emissive_escalate',
  tv_cabinet: 'emissive_escalate',
  bookshelf_radio: 'emissive_escalate',
  master_console: 'strobe',
  emergency_lamp: 'strobe',
};

function buildReactivePropsForFloor(
  furniture: readonly FloorFurniturePlacement[]
): ExportedReactiveProp[] {
  const list: ExportedReactiveProp[] = [];
  for (const item of furniture) {
    const category = getReactivePropCategory(item.kind);
    if (!category) continue;
    const watchMode = REACTIVE_WATCH_MODE[category];
    if (!watchMode) continue;
    list.push({
      furnitureId: item.id,
      category,
      watchMode,
    });
  }
  return list;
}

const DIRECTOR_HE_SPEAKER = '何所长 · CH-04';

function formatWalkieBeat(
  beat: WalkieBeat,
  trigger: 'enter' | 'first_meter' | 'breaker'
): ExportedWalkieBeat {
  return {
    id: beat.id,
    trigger,
    speaker: DIRECTOR_HE_SPEAKER,
    lines: [...beat.lines],
    defiantLines: beat.defiantLines ? [...beat.defiantLines] : [],
    silenceResponse: beat.silenceResponse ?? null,
    coughBefore: Boolean(beat.coughBefore),
    choices: (beat.choices ?? []).map((c) => ({
      key: c.key,
      label: c.label,
      reply: c.response,
      response: c.response,
      stance: c.stance,
    })),
  };
}

function buildWalkieBeatsForFloor(floorNumber: number): ExportedWalkieBeat[] {
  switch (floorNumber) {
    case 1:
      return [
        formatWalkieBeat(WALKIE_SCRIPT.start, 'enter'),
        formatWalkieBeat(WALKIE_SCRIPT.first_meter, 'first_meter'),
      ];
    case 2:
      return [
        formatWalkieBeat(WALKIE_SCRIPT.floor_2, 'enter'),
        formatWalkieBeat(WALKIE_SCRIPT.first_flag, 'first_meter'),
        {
          id: 'breaker_2f',
          trigger: 'breaker',
          speaker: DIRECTOR_HE_SPEAKER,
          lines: ['二楼总闸合上了？电表都记完就赶紧上三楼，别在二〇三厨房多待。'],
          defiantLines: [],
          silenceResponse: null,
          coughBefore: false,
          choices: [],
        },
      ];
    case 3:
      return [
        formatWalkieBeat(WALKIE_SCRIPT.floor_3, 'enter'),
        formatWalkieBeat(WALKIE_SCRIPT.blackout_ok, 'breaker'),
      ];
    case 4:
      return [
        formatWalkieBeat(WALKIE_SCRIPT.floor_4, 'enter'),
        formatWalkieBeat(WALKIE_SCRIPT.note_4, 'first_meter'),
        {
          id: 'breaker_4f',
          trigger: 'breaker',
          speaker: DIRECTOR_HE_SPEAKER,
          lines: ['弱电井主闸通了？行，把观察室那块表签了，赶紧上五楼。'],
          defiantLines: [],
          silenceResponse: null,
          coughBefore: false,
          choices: [],
        },
      ];
    case 5:
      return [
        formatWalkieBeat(WALKIE_SCRIPT.floor_5, 'enter'),
        formatWalkieBeat(WALKIE_SCRIPT.note_5, 'first_meter'),
        {
          id: 'breaker_5f',
          trigger: 'breaker',
          speaker: DIRECTOR_HE_SPEAKER,
          lines: ['水泵房闸拉好了？别听楼道里唱戏，抄完表直接上六楼。'],
          defiantLines: [],
          silenceResponse: null,
          coughBefore: false,
          choices: [],
        },
      ];
    case 6:
      return [
        formatWalkieBeat(WALKIE_SCRIPT.floor_6, 'enter'),
        formatWalkieBeat(WALKIE_SCRIPT.note_6, 'first_meter'),
        {
          id: 'breaker_6f',
          trigger: 'breaker',
          speaker: DIRECTOR_HE_SPEAKER,
          lines: ['水表室拉完闸就上天台，四〇四那屋里没什么好看的。'],
          defiantLines: [],
          silenceResponse: null,
          coughBefore: false,
          choices: [],
        },
      ];
    case 7:
      return [
        formatWalkieBeat(WALKIE_SCRIPT.floor_7, 'enter'),
        formatWalkieBeat(WALKIE_SCRIPT.master_flag, 'breaker'),
      ];
    default:
      return [];
  }
}

function extractImageFilename(imageUrl: string): string {
  try {
    return path.basename(new URL(imageUrl).pathname);
  } catch {
    return path.basename(imageUrl.split('?')[0]);
  }
}

function buildWalkieScriptExport() {
  const result: Record<
    string,
    {
      id: WalkieBeatId;
      speaker: string;
      lines: string[];
      defiantLines: string[];
      silenceResponse: string | null;
      coughBefore: boolean;
      choices: ExportedWalkieChoice[];
    }
  > = {};
  for (const beatId of Object.keys(WALKIE_SCRIPT) as WalkieBeatId[]) {
    const beat = WALKIE_SCRIPT[beatId];
    result[beatId] = {
      id: beat.id,
      speaker: DIRECTOR_HE_SPEAKER,
      lines: [...beat.lines],
      defiantLines: beat.defiantLines ? [...beat.defiantLines] : [],
      silenceResponse: beat.silenceResponse ?? null,
      coughBefore: Boolean(beat.coughBefore),
      choices: (beat.choices ?? []).map((c) => ({
        key: c.key,
        label: c.label,
        reply: c.response,
        response: c.response,
        stance: c.stance,
      })),
    };
  }
  return result;
}

function buildFakeDoorReactionsExport() {
  const sampleLabel = formatDoorLabel('03', 1);
  const reactions = FAKE_DOOR_REACTION_POOL.map((_, idx) => {
    const res = evaluateDoorKnock('03', 1, null, false, {
      isFakeDoor: true,
      knockCount: idx,
    });
    return {
      kind: res.kind,
      messageTemplate: res.message.replaceAll(sampleLabel, '{door}'),
      stressDelta: res.stressDelta,
      delayMs: res.delayMs ?? 0,
      doorImpulse: res.doorImpulse ?? 'none',
      cameraShake: res.cameraShake ?? 0,
    };
  });

  const slam404 = evaluateDoorKnock('404', 1, null, false);
  const coughVerified = evaluateDoorKnock('03', 3, '03', false);
  const peepholeStare = evaluateDoorKnock('01', 2, null, false);
  const scratching = evaluateDoorKnock('02', 1, null, false);
  const silence = evaluateDoorKnock('04', 1, null, false);

  return {
    poolOrder: [...FAKE_DOOR_REACTION_POOL],
    reactions,
    lockedFirstTemplate: formatFakeDoorLockedMessage('03', 1, false).replaceAll(sampleLabel, '{door}'),
    lockedRepeatTemplate: formatFakeDoorLockedMessage('03', 1, true).replaceAll(sampleLabel, '{door}'),
    specialKnocks: {
      slam_404: {
        kind: slam404.kind,
        messageTemplate: slam404.message,
        stressDelta: slam404.stressDelta,
        anomalyIdToUnlock: slam404.anomalyIdToUnlock,
        doorImpulse: slam404.doorImpulse ?? 'none',
        cameraShake: slam404.cameraShake ?? 0,
      },
      cough_verified: {
        kind: coughVerified.kind,
        messageTemplate: coughVerified.message.replaceAll(formatDoorLabel('03', 3), '{door}'),
        stressDelta: coughVerified.stressDelta,
        anomalyIdToUnlock: coughVerified.anomalyIdToUnlock,
        delayMs: coughVerified.delayMs ?? 360,
      },
      peephole_stare: {
        kind: peepholeStare.kind,
        messageTemplate: peepholeStare.message.replaceAll(formatDoorLabel('01', 2), '{door}'),
        stressDelta: peepholeStare.stressDelta,
        anomalyIdToUnlock: peepholeStare.anomalyIdToUnlock,
      },
      scratching: {
        kind: scratching.kind,
        messageTemplate: scratching.message.replaceAll(formatDoorLabel('02', 1), '{door}'),
        stressDelta: scratching.stressDelta,
        anomalyIdToUnlock: scratching.anomalyIdToUnlock,
        delayMs: scratching.delayMs ?? 620,
      },
      silence: {
        kind: silence.kind,
        messageTemplate: silence.message.replaceAll(formatDoorLabel('04', 1), '{door}'),
        stressDelta: silence.stressDelta,
        anomalyIdToUnlock: silence.anomalyIdToUnlock,
      },
    },
  };
}

function buildRuleTabooConfigExport() {
  const redInit = createRuleTaboo('red_light_freeze');
  const redToStomp = stepRuleTaboo(
    { ...redInit, holdProgressSec: redInit.requiredHoldSec - 0.1, elapsedSec: redInit.graceSec + 1 },
    { dtSec: 0.2, flashlightOn: false, isStationary: true, cameraPitchRad: 0, justStomped: false }
  );
  const redResolved = stepRuleTaboo(redToStomp.taboo, {
    dtSec: 0.1,
    flashlightOn: false,
    isStationary: true,
    cameraPitchRad: 0,
    justStomped: true,
  });

  const operaInit = createRuleTaboo('opera_look_down');
  const operaResolved = stepRuleTaboo(
    { ...operaInit, holdProgressSec: operaInit.requiredHoldSec - 0.1, elapsedSec: operaInit.graceSec + 1 },
    {
      dtSec: 0.2,
      flashlightOn: true,
      isStationary: true,
      cameraPitchRad: OPERA_LOOK_DOWN_PITCH_RAD - 0.05,
      justStomped: false,
    }
  );

  return {
    operaLookDownPitchRad: OPERA_LOOK_DOWN_PITCH_RAD,
    redLight: {
      graceSec: redInit.graceSec,
      requiredHoldSec: redInit.requiredHoldSec,
      unlockAnomalyId: redResolved.anomalyIdToUnlock ?? 10,
      awaitStompMessage: redToStomp.statusMessage ?? '',
      resolvedMessage: redResolved.statusMessage ?? '',
    },
    opera: {
      graceSec: operaInit.graceSec,
      requiredHoldSec: operaInit.requiredHoldSec,
      unlockAnomalyId: operaResolved.anomalyIdToUnlock ?? 11,
      resolvedMessage: operaResolved.statusMessage ?? '',
    },
  };
}

// ---------- Asset Discovery & Main Export ----------

const assetsRoot = path.resolve(process.cwd(), 'godot-client', 'assets');
const modelsDir = path.join(assetsRoot, 'models');
const decalsDir = path.join(assetsRoot, 'decals');
const audioDir = path.join(assetsRoot, 'audio');
const imagesDir = path.join(assetsRoot, 'images');

const availableModels = new Set(
  fs.existsSync(modelsDir) ? fs.readdirSync(modelsDir).filter((f) => f.endsWith('.glb')) : []
);
const availableDecals = new Set(
  fs.existsSync(decalsDir) ? fs.readdirSync(decalsDir).filter((f) => f.endsWith('.png')) : []
);

function assertAssetExists(kind: 'glb' | 'decal' | 'audio' | 'image', relFile: string, context: string): void {
  const full =
    kind === 'glb'
      ? path.join(modelsDir, relFile)
      : kind === 'decal'
        ? path.join(decalsDir, relFile)
        : kind === 'image'
          ? path.join(imagesDir, relFile)
          : path.join(audioDir, relFile);
  if (!fs.existsSync(full)) {
    throw new Error(`[export-godot-sp] Missing ${kind} asset "${relFile}" referenced by ${context} (${full})`);
  }
}

const floors = [];

for (let f = 1; f <= 7; f++) {
  const compiled = compileFloorLayout(f);
  const theme = getFloorTheme(f);
  const scenario = buildFloorScenario(f, 0, compiled.meters);
  const rawFurniture = getFloorFurniturePlacements(f);
  const furniture = rawFurniture.map((item) => {
    const dim = FURNITURE_DIMENSIONS[item.kind];
    return {
      id: item.id,
      kind: item.kind,
      glb: FURNITURE_KIND_TO_GLB[item.kind],
      roomKey: item.roomKey,
      x: item.x,
      y: item.y,
      z: item.z,
      rotY: item.rotY,
      castShadow: item.castShadow,
      footprint: item.footprint,
      dim,
    };
  });

  const grid = buildFloorGrid(compiled);
  const extraProps = buildExtraPropsForFloor(f, compiled, rawFurniture);
  const decals = buildFloorDecals(compiled, scenario.hasForgedNotice, extraProps, rawFurniture);
  const residentDoors = enrichResidentDoors(compiled, availableDecals);
  const spatialAudio = buildSpatialAudioForFloor(f);
  const reactiveProps = buildReactivePropsForFloor(rawFurniture);
  const walkieBeats = buildWalkieBeatsForFloor(f);

  const noteSpec = STORY_NOTES.find((n) => n.floor === f) ?? null;
  const ambientOgg = FLOOR_AMBIENT_OGG[f] ?? 'f1_duty_tenement_loop.ogg';

  // Verify every single asset & cross-reference on this floor
  assertAssetExists('audio', ambientOgg, `floor ${f} ambientOgg`);
  for (const sa of spatialAudio) {
    assertAssetExists('audio', sa.ogg, `floor ${f} spatialAudio "${sa.id}"`);
  }
  const furnIdSet = new Set<string>();
  for (const item of furniture) {
    furnIdSet.add(item.id);
    if (!availableModels.has(item.glb)) {
      assertAssetExists('glb', item.glb, `floor ${f} furniture "${item.id}"`);
    }
  }
  for (const ep of extraProps) {
    assertAssetExists('glb', ep.glb, `floor ${f} extraProp "${ep.id}"`);
  }
  for (const dec of decals) {
    assertAssetExists('decal', dec.texture, `floor ${f} decal "${dec.id}"`);
  }
  for (const rd of residentDoors) {
    if (rd.doorplateTex) assertAssetExists('decal', rd.doorplateTex, `floor ${f} residentDoor "${rd.id}" doorplateTex`);
    if (rd.chunlianTex) assertAssetExists('decal', rd.chunlianTex, `floor ${f} residentDoor "${rd.id}" chunlianTex`);
    if (rd.fuTex) assertAssetExists('decal', rd.fuTex, `floor ${f} residentDoor "${rd.id}" fuTex`);
  }
  for (const rp of reactiveProps) {
    if (!furnIdSet.has(rp.furnitureId)) {
      throw new Error(
        `[export-godot-sp] reactiveProp "${rp.furnitureId}" does not match any exported furniture on floor ${f}`
      );
    }
  }

  floors.push({
    floorNumber: f,
    topologyTitle: compiled.topologyTitle,
    topologySubtitle: compiled.topologySubtitle,
    openSky: compiled.openSky,
    hasCourtyard: compiled.hasCourtyard,
    ambientOgg,
    theme: {
      name: theme.name,
      tagline: theme.tagline,
      dressing: theme.dressing,
      wallTint: hexToRgbArray(theme.wallTint),
      floorTint: hexToRgbArray(theme.floorTint),
      ceilTint: hexToRgbArray(theme.ceilTint),
      lampColor: hexToRgbArray(theme.lampColor),
      lampIntensity: theme.lampIntensity,
      hemiColor: hexToRgbArray(theme.hemiColor),
      fogColor: hexToRgbArray(theme.fogColor),
      fogScale: theme.fogScale,
      openSky: theme.openSky,
      rainIntensity: theme.rainIntensity,
      dripIntensity: theme.dripIntensity,
      exposure: theme.exposure,
    },
    grid,
    spawn: compiled.spawn,
    slabs: compiled.slabs,
    walls: compiled.walls,
    doors: compiled.doors,
    keys: compiled.keys,
    breakers: compiled.breakers,
    breakerChain: {
      isMultiBreaker: compiled.breakers.length > 1,
      order: compiled.breakers.map((b) => ({
        id: b.id,
        label: b.label,
        role: b.role,
        requiresBreakerId: b.requiresBreakerId,
      })),
    },
    meters: compiled.meters.map((m) => ({
      ...m,
      manifest: scenario.meters[m.id] ?? null,
    })),
    wardrobes: compiled.wardrobes,
    batteries: compiled.batteries,
    residentDoors,
    signs: compiled.signs,
    lamps: compiled.lamps,
    ghostAnchors: compiled.ghostAnchors,
    storyNotePos: compiled.storyNotePos,
    storyNote: noteSpec,
    furniture,
    extraProps,
    decals,
    spatialAudio,
    reactiveProps,
    walkieBeats,
    blackoutTargetUnit: scenario.blackoutTargetUnit,
    hasForgedNotice: scenario.hasForgedNotice,
    forgedNoticeText: scenario.forgedNoticeText,
  });
}

const pkgJson = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf8')
) as { version?: string };
const rawVersion = typeof pkgJson.version === 'string' && pkgJson.version.trim() ? pkgJson.version.trim() : '3.0.0';

const coverPresetsExport = COVER_PRESETS.map((preset) => {
  const imageFile = extractImageFilename(preset.imageUrl);
  assertAssetExists('image', imageFile, `coverPreset "${preset.id}"`);
  return {
    id: preset.id,
    name: preset.name,
    shortLabel: preset.shortLabel,
    aspect: preset.aspect,
    imageFile,
    imagePath: `res://assets/images/${imageFile}`,
    alt: preset.alt,
    tagline: preset.tagline,
    recommendedMood: preset.recommendedMood,
    lampOrigin: { ...preset.lampOrigin },
  };
});

const introActsExport = INTRO_STORY_ACTS.map((act) => {
  const imageFile = extractImageFilename(act.imageUrl);
  assertAssetExists('image', imageFile, `introAct "${act.id}"`);
  return {
    id: act.id,
    index: act.index,
    startMs: act.startMs,
    endMs: act.endMs,
    dateCode: act.dateCode,
    chapterTitle: act.chapterTitle,
    lines: [...act.lines],
    accentTone: act.accentTone,
    imageFile,
    imagePath: `res://assets/images/${imageFile}`,
    cue: act.cue,
  };
});

const prologueIntroActsExport = PROLOGUE_INTRO_ACTS.map((act) => {
  const imageFile = extractImageFilename(act.imageUrl);
  assertAssetExists('image', imageFile, `prologueIntroAct "${act.id}"`);
  return {
    id: act.id,
    index: act.index,
    stamp: act.stamp,
    headline: act.headline,
    subline: act.subline,
    detail: act.detail,
    accentTone: act.accentTone,
    imageFile,
    imagePath: `res://assets/images/${imageFile}`,
    cue: act.cue,
  };
});

// Verify synced title BGM (prefer .ogg, allow .mp3 fallback)
const hasTitleBgmOgg = fs.existsSync(path.join(audioDir, 'title_bgm_404.ogg'));
const hasTitleBgmMp3 = fs.existsSync(path.join(audioDir, 'title_bgm_404.mp3'));
if (!hasTitleBgmOgg && !hasTitleBgmMp3) {
  throw new Error(
    `[export-godot-sp] Missing title BGM in ${audioDir} (expected title_bgm_404.ogg or title_bgm_404.mp3). Run "npm run godot:sync-assets" first.`
  );
}
const titleBgmFile = hasTitleBgmOgg ? 'title_bgm_404.ogg' : 'title_bgm_404.mp3';

// Verify all 43 SFX .ogg files exist in godot-client/assets/audio/sfx/
for (const sfxId of ALL_SFX_ASSET_IDS) {
  assertAssetExists('audio', path.join('sfx', `${sfxId}.ogg`), `sfxManifest "${sfxId}"`);
}

const walkieScriptExport = buildWalkieScriptExport();
const fakeDoorReactionsExport = buildFakeDoorReactionsExport();
const ruleTabooConfigExport = buildRuleTabooConfigExport();

const normalZeroParagraphs = ENDING_COPY.normal.paragraphs(0);
const normalTemplateParagraphs = ENDING_COPY.normal.paragraphs(999).map((p) => p.replace('999', '{n}'));

const payload = {
  version: 2,
  masterMeterId: MASTER_METER_ID,
  trueEndingRequiredNotes: TRUE_ENDING_REQUIRED_NOTES,
  meta: {
    title: GAME_META.title,
    subtitle: GAME_META.subtitle,
    englishSub: GAME_META.englishSub,
    edition: GAME_META.edition,
    docNo: GAME_META.docNo,
    stampDate: GAME_META.stampDate,
    logline: GAME_META.logline,
    warning: GAME_META.warning,
    repoUrl: GAME_META.repoUrl,
    version: `v${rawVersion}`,
    rawVersion,
  },
  rules: RULES.map((r) => ({
    id: r.id,
    tag: r.tag,
    title: r.title,
    body: r.body,
    keys: r.keys,
    handwrittenNote: r.handwrittenNote ?? null,
  })),
  anomalies: ANOMALIES.map((a) => ({
    id: a.id,
    key: a.key,
    name: a.name,
    klass: a.klass,
    danger: a.danger,
    desc: a.desc,
    note: a.note,
    hint: a.hint,
  })),
  storyNotes: STORY_NOTES.map((n) => ({
    id: n.id,
    floor: n.floor,
    title: n.title,
    dateStamp: n.dateStamp,
    author: n.author,
    zone: n.zone,
    x: n.x,
    z: n.z,
    shortLabel: n.shortLabel,
    paragraphs: [...n.paragraphs],
    marginNote: n.marginNote,
    relatedAnomalyId: n.relatedAnomalyId ?? null,
  })),
  endings: {
    true: {
      badge: ENDING_COPY.true.badge,
      title: ENDING_COPY.true.title,
      tone: ENDING_COPY.true.tone,
      toast: getEndingToast('true'),
      paragraphs: ENDING_COPY.true.paragraphs(6),
    },
    normal: {
      badge: ENDING_COPY.normal.badge,
      title: ENDING_COPY.normal.title,
      tone: ENDING_COPY.normal.tone,
      toast: getEndingToast('normal'),
      paragraphs: normalZeroParagraphs,
      paragraphsZero: normalZeroParagraphs,
      paragraphsWithCountTemplate: normalTemplateParagraphs,
    },
    hidden: {
      badge: ENDING_COPY.hidden.badge,
      title: ENDING_COPY.hidden.title,
      tone: ENDING_COPY.hidden.tone,
      toast: getEndingToast('hidden'),
      emphasis: ENDING_COPY.hidden.emphasis ?? '',
      paragraphs: ENDING_COPY.hidden.paragraphs(0),
    },
  },
  normalEndingHint: NORMAL_ENDING_HINT,
  masterConfirmSignLabel: '这是四〇四的销户签字。落笔就收不回了。',
  hiddenEndingRule6Annotation: '（你的笔迹）别签。不管是谁让你签。',
  walkieConfig: { ...WALKIE_CONFIG },
  walkieScript: walkieScriptExport,
  horrorTriggers: {
    interval: { ...DEFAULT_TRIGGER_INTERVAL },
    events: HORROR_TRIGGER_EVENTS.map((e) => ({ ...e })),
  },
  hallucinations: {
    config: { ...HALLUCINATION_CONFIG },
    effects: HALLUCINATION_EFFECTS.map((e) => ({
      id: e.id,
      label: e.label,
      caption: e.caption,
      cssFilter: e.cssFilter,
      grade: {
        hue: e.grade.hue,
        saturation: e.grade.saturation,
        contrast: e.grade.contrast,
        brightness: e.grade.brightness,
        invert: e.grade.invert,
        tint: [...e.grade.tint],
        tintAmount: e.grade.tintAmount,
      },
      noiseOpacity: e.noiseOpacity,
      tintColor: e.tintColor,
      durationMs: e.durationMs,
    })),
  },
  introActs: {
    totalDurationMs: INTRO_TOTAL_DURATION_MS,
    bootMinDurationMs: CRT_BOOT_MIN_DURATION_MS,
    bootMilestones: CRT_BOOT_MILESTONES.map((m) => ({ ...m })),
    acts: introActsExport,
    prologueIntroActs: prologueIntroActsExport,
  },
  openingCinema: {
    durationSec: OPENING_CINEMA_DEFAULT_DURATION_SEC,
    skipUnlockSec: OPENING_CINEMA_SKIP_UNLOCK_SEC,
    lampClickSec: OPENING_CINEMA_LAMP_CLICK_SEC,
    acts: OPENING_CINEMA_ACTS.map((a) => ({ ...a })),
    subtitles: OPENING_CINEMA_SUBTITLES.map((s) => ({
      id: s.id,
      actIndex: s.actIndex,
      startSec: s.startSec,
      endSec: s.endSec,
      speaker: s.speaker ?? null,
      text: s.text,
      tone: s.tone ?? 'narration',
    })),
  },
  prologue: {
    spawn: { ...PROLOGUE_SPAWN },
    initialOpenDoors: [...PROLOGUE_INITIAL_OPEN_DOORS],
    lockedDistractionDoors: [...PROLOGUE_LOCKED_DISTRACTION_DOORS],
    ghostPursuitSpawn: { ...PROLOGUE_GHOST_PURSUIT_SPAWN },
    introActs: prologueIntroActsExport,
    meterValidation: {
      waterMustSign: validatePrologueMeterDecision('water_normal', 'meter-6f-water', 'flag').blockReason ?? '',
      fire603MustFlag: validatePrologueMeterDecision('fire_anomaly_key', 'meter-6f-603', 'sign').blockReason ?? '',
    },
    climax: {
      stubTag: '404 室表箱内壁夹层 · 泛黄存根',
      stubTitle: '幸福里供电所 · 夜间销户存根',
      stubStamp: '已归档',
      stubUnit: '户号：幸福里 404 室',
      stubMeterNo: '表号：DD862-404-1999',
      stubDate: '日期：1999 年 11 月 24 日',
      stubReason: '事由：户主销户 · 当夜接替核销',
      forgedSignLabel: '抄表员签字（代签生效）：',
      forgedSigner: '老周',
      forgedBadge: '何所长代签',
      monologue: '「怪不得走不出去……楼是认纸的，姓何的早就替我把名签了！」',
      writeButtonLabel: '[E / 点击] 拔出红笔给徒弟留话',
      redNoteHeader: '抄表守则夹板 · 空白页边',
      redNoteLines: ['红笔批注：异常表绝不能签！', '听见戏腔躲进衣柜屏息！'],
      redNoteSignoff: '—— 1999.11.24 00:42 · 周',
      aftermathDate: '三日后 · 1999.11.27 00:05',
      aftermathLine: '夹板出现在了供电所台阶上',
    },
  },
  fakeDoorReactions: fakeDoorReactionsExport,
  deathCopy: {
    ghost_caught: {
      tag: 'GAME OVER · CAUGHT IN CORRIDOR',
      title: '被她认出了',
      descTemplate: '苍白寿衣的身影在「{zone}」的廊道深处追上了你——回头看清那张脸的瞬间，呼吸戛然而止。',
      ruleId: 4,
    },
    wardrobe_breach: {
      tag: 'GAME OVER · WARDROBE BREACHED',
      title: '柜门被拽开了',
      descTemplate: '她在「{zone}」的百叶柜门外听见了你的喘息——木条应声碎裂，冷风直扑面门。',
      ruleId: 4,
    },
    rule_violation: {
      tag: 'GAME OVER · RULE 2 VIOLATION',
      title: '签字即认账',
      descTemplate: '你给「{detail}」落了笔。墨迹未干，认账的回执便已生效——冰凉的手指从背后搭上了你的肩，心跳声停在了这一页。',
      ruleId: 2,
    },
    cardiac_arrest: {
      tag: 'GAME OVER · CARDIAC ARREST',
      title: '心源性猝死',
      descTemplate: '心率持续达到 180 BPM 以上超过 6.5 秒，你在「{zone}」的浓黑长廊中骤然倒下。',
      ruleId: 3,
    },
  },
  heartbeatConfig: { ...HEARTBEAT_CONFIG },
  batteryConfig: { ...BATTERY_CONFIG },
  batteryReplenishConfig: { ...BATTERY_REPLENISH_CONFIG },
  breakerChainCopy: {
    outOfOrderStressDelta: 0.12,
    outOfOrderTemplate:
      '「{target}」刚合上就「啪」地跳回——整层断电，楼梯间门禁纹丝不动。先副后主：得先去拉「{missing}」，再来合这把主闸。',
    partialTemplate:
      '「{target}」已拉合。本层还有「{next}」待拉——先副后主，两把都合上才能解除楼梯间门禁。',
    completeTemplate:
      '「{target}」已拉合！走廊应急绿灯亮起，安全出口铁门电磁锁已解除。',
  },
  ruleTabooConfig: ruleTabooConfigExport,
  coverPresets: coverPresetsExport,
  lightingMoods: LIGHTING_MOODS.map((m) => ({ ...m })),
  mediaAssets: {
    titleBgmFile,
    titleBgmPath: `res://assets/audio/${titleBgmFile}`,
    coverImages: fs
      .readdirSync(imagesDir)
      .filter((f) => /\.(jpg|jpeg|png|webp)$/i.test(f))
      .sort()
      .map((f) => `res://assets/images/${f}`),
    sfxDir: 'res://assets/audio/sfx',
    sfxIds: [...ALL_SFX_ASSET_IDS],
  },
  floors,
};

const outDir = path.resolve(process.cwd(), 'godot-client', 'data');
fs.mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, 'singleplayer_floors.json');
fs.writeFileSync(outFile, JSON.stringify(payload, null, 2), 'utf8');

const stat = fs.statSync(outFile);
const totalWalls = floors.reduce((s, fl) => s + fl.walls.length, 0);
const totalDoors = floors.reduce((s, fl) => s + fl.doors.length, 0);
const totalResDoors = floors.reduce((s, fl) => s + fl.residentDoors.length, 0);
const totalMeters = floors.reduce((s, fl) => s + fl.meters.length, 0);
const totalFurn = floors.reduce((s, fl) => s + fl.furniture.length, 0);
const totalExtra = floors.reduce((s, fl) => s + fl.extraProps.length, 0);
const totalDecals = floors.reduce((s, fl) => s + fl.decals.length, 0);
const totalSpatial = floors.reduce((s, fl) => s + fl.spatialAudio.length, 0);
const totalReactive = floors.reduce((s, fl) => s + fl.reactiveProps.length, 0);
const totalWalkie = floors.reduce((s, fl) => s + fl.walkieBeats.length, 0);
console.log(
  `[export-godot-sp] Exported 7 floors -> godot-client/data/singleplayer_floors.json (${(stat.size / 1024).toFixed(1)} KB | walls=${totalWalls} doors=${totalDoors} resDoors=${totalResDoors} meters=${totalMeters} furniture=${totalFurn} extraProps=${totalExtra} decals=${totalDecals} spatialAudio=${totalSpatial} reactiveProps=${totalReactive} walkieBeats=${totalWalkie})`
);
