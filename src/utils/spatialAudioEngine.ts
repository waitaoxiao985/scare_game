/**
 * @module spatialAudioEngine
 * Pure-TypeScript spatial audio mix math for 1F–7F whole-building diegetic loop emitters and
 * silent-mutation cues
 * (Dept 2 — Core Gameplay). Zero React / Three.js / Web Audio DOM dependencies so
 * `npm test -- src/utils/spatialAudioEngine.test.ts` executes directly under `tsx --test`.
 *
 * 60Hz hot path is zero-heap-allocation: every evaluator writes into a caller-owned `out` struct
 * and returns that same reference; per-floor emitter lookups hit a prebuilt cache table
 * (no per-frame `.filter()` / array building).
 */
import type { PropProgressionStage, ReactivePropCategory } from './propProgressionEngine';

export type SpatialAudioAssetId =
  | 'f1_duty_tenement_loop'
  | 'f2_damp_bath_loop'
  | 'f3_courtyard_rain_loop'
  | 'f4_paper_ritual_loop'
  | 'f5_mourning_hall_loop'
  | 'f5_costume_rack_cue'
  | 'f6_404_radio_opera_loop'
  | 'f7_rooftop_hv_loop';

export type SpatialLoopAssetId = Exclude<SpatialAudioAssetId, 'f5_costume_rack_cue'>;

export const SPATIAL_AUDIO_ASSET_PATHS: Readonly<Record<SpatialAudioAssetId, string>> = {
  f1_duty_tenement_loop: './audio/f1_duty_tenement_loop.ogg',
  f2_damp_bath_loop: './audio/f2_damp_bath_loop.ogg',
  f3_courtyard_rain_loop: './audio/f3_courtyard_rain_loop.ogg',
  f4_paper_ritual_loop: './audio/f4_paper_ritual_loop.ogg',
  f5_mourning_hall_loop: './audio/f5_mourning_hall_loop.ogg',
  f5_costume_rack_cue: './audio/f5_costume_rack_cue.ogg',
  f6_404_radio_opera_loop: './audio/f6_404_radio_opera_loop.ogg',
  f7_rooftop_hv_loop: './audio/f7_rooftop_hv_loop.ogg',
};

export interface SpatialLoopEmitterSpec {
  id: string;
  floorNumber: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  assetId: SpatialLoopAssetId;
  x: number;
  z: number;
  refDistance: number;
  maxDistance: number;
  baseGain: number;
  stageGainBoost: number;
  occludingDoorId: string | null;
  /**
   * 多门房间（如 2F 205 公共澡堂）的完整遮挡门集合：
   * 只有**全部**门均关闭才算遮挡，任一门开启立即解除遮挡。
   * 省略时回退到单门 `occludingDoorId`。
   */
  occludingDoorIds?: readonly string[];
  interiorRoomKey: string | null;
  openLowpassHz: number;
  occludedLowpassHz: number;
  occludedGainScale: number;
  stageCutoffBoostHz: number;
  maxPan: number;
}

export interface SpatialListenerInput {
  x: number;
  z: number;
  /** Three.js yaw: forward=(-sin(yaw), -cos(yaw)), right=(cos(yaw), -sin(yaw)) */
  yaw: number;
  roomKey: string | null;
  stage: PropProgressionStage;
}

export interface SpatialEmitterMixOutput {
  gain: number;
  pan: number;
  lowpassHz: number;
  occluded: boolean;
  audible: boolean;
}

export interface SpatialCueEvalOutput {
  shouldPlay: boolean;
  gain: number;
  pan: number;
  lowpassHz: number;
}

/** 1F 传达室值班桌（`duty-desk`）。 */
const F1_DUTY_OFFICE_EMITTER: SpatialLoopEmitterSpec = {
  id: 'spatial-f1-duty-office',
  floorNumber: 1,
  assetId: 'f1_duty_tenement_loop',
  x: -2.18,
  z: 6.15,
  refDistance: 2.4,
  maxDistance: 12.0,
  baseGain: 0.24,
  stageGainBoost: 0.10,
  occludingDoorId: 'door-1f-duty',
  interiorRoomKey: 'A',
  openLowpassHz: 4400,
  occludedLowpassHz: 620,
  occludedGainScale: 0.45,
  stageCutoffBoostHz: 800,
  maxPan: 0.72,
};

/** 1F 101 客厅吊灯（`living-lantern`）。 */
const F1_101_PARLOR_EMITTER: SpatialLoopEmitterSpec = {
  id: 'spatial-f1-101-parlor',
  floorNumber: 1,
  assetId: 'f1_duty_tenement_loop',
  x: -8.1,
  z: -2.85,
  refDistance: 2.5,
  maxDistance: 12.5,
  baseGain: 0.22,
  stageGainBoost: 0.12,
  occludingDoorId: 'door-1f-101',
  interiorRoomKey: 'B',
  openLowpassHz: 3900,
  occludedLowpassHz: 580,
  occludedGainScale: 0.42,
  stageCutoffBoostHz: 900,
  maxPan: 0.75,
};

/** 2F 205 废弃公共澡堂水池（`f2-bath-pool`）——东西双门，任一开门即解除遮挡。 */
const F2_BATH_POOL_EMITTER: SpatialLoopEmitterSpec = {
  id: 'spatial-f2-bath-pool',
  floorNumber: 2,
  assetId: 'f2_damp_bath_loop',
  x: 11.15,
  z: 10.48,
  refDistance: 2.8,
  maxDistance: 15.0,
  baseGain: 0.28,
  stageGainBoost: 0.12,
  occludingDoorId: 'door-2f-205-w',
  occludingDoorIds: ['door-2f-205-w', 'door-2f-205-e'],
  interiorRoomKey: 'G',
  openLowpassHz: 5000,
  occludedLowpassHz: 660,
  occludedGainScale: 0.44,
  stageCutoffBoostHz: 900,
  maxPan: 0.78,
};

/** 2F 204 漏水旧书房书架收音机（`f2-study-bookshelf-radio`）。 */
const F2_STUDY_RADIO_EMITTER: SpatialLoopEmitterSpec = {
  id: 'spatial-f2-study-radio',
  floorNumber: 2,
  assetId: 'f6_404_radio_opera_loop',
  x: 10.65,
  z: -4.43,
  refDistance: 2.0,
  maxDistance: 11.5,
  baseGain: 0.18,
  stageGainBoost: 0.12,
  occludingDoorId: 'door-2f-204',
  interiorRoomKey: 'F',
  openLowpassHz: 3400,
  occludedLowpassHz: 460,
  occludedGainScale: 0.36,
  stageCutoffBoostHz: 800,
  maxPan: 0.80,
};

/** 3F 露天天井暴雨（无遮挡门，永不遮挡）。 */
const F3_COURTYARD_RAIN_EMITTER: SpatialLoopEmitterSpec = {
  id: 'spatial-f3-courtyard-rain',
  floorNumber: 3,
  assetId: 'f3_courtyard_rain_loop',
  x: 0.0,
  z: 0.0,
  refDistance: 5.5,
  maxDistance: 20.5,
  baseGain: 0.34,
  stageGainBoost: 0.14,
  occludingDoorId: null,
  interiorRoomKey: null,
  openLowpassHz: 5800,
  occludedLowpassHz: 5800,
  occludedGainScale: 1.0,
  stageCutoffBoostHz: 1000,
  maxPan: 0.55,
};

/** 3F 总配电房配电柜（`f3-elec-cabinet`）。 */
const F3_ELEC_CABINET_EMITTER: SpatialLoopEmitterSpec = {
  id: 'spatial-f3-elec-cabinet',
  floorNumber: 3,
  assetId: 'f7_rooftop_hv_loop',
  x: 10.65,
  z: -14.02,
  refDistance: 2.4,
  maxDistance: 12.0,
  baseGain: 0.22,
  stageGainBoost: 0.14,
  occludingDoorId: 'door-3f-elec',
  interiorRoomKey: 'C',
  openLowpassHz: 3200,
  occludedLowpassHz: 520,
  occludedGainScale: 0.44,
  stageCutoffBoostHz: 900,
  maxPan: 0.72,
};

/** 4F 401 烧纸客厅铁皮火盆（`f4-401-brazier`）。 */
const F4_401_BRAZIER_EMITTER: SpatialLoopEmitterSpec = {
  id: 'spatial-f4-401-brazier',
  floorNumber: 4,
  assetId: 'f4_paper_ritual_loop',
  x: -14.2,
  z: 14.7,
  refDistance: 2.6,
  maxDistance: 14.0,
  baseGain: 0.28,
  stageGainBoost: 0.14,
  occludingDoorId: 'door-4f-401-out',
  interiorRoomKey: 'A',
  openLowpassHz: 4800,
  occludedLowpassHz: 620,
  occludedGainScale: 0.40,
  stageCutoffBoostHz: 950,
  maxPan: 0.76,
};

/** 4F 405 纸扎间民俗纸人（`f4-405-paper-effigy`）。 */
const F4_405_EFFIGY_EMITTER: SpatialLoopEmitterSpec = {
  id: 'spatial-f4-405-effigy',
  floorNumber: 4,
  assetId: 'f4_paper_ritual_loop',
  x: 14.55,
  z: 0.45,
  refDistance: 2.4,
  maxDistance: 13.5,
  baseGain: 0.26,
  stageGainBoost: 0.16,
  occludingDoorId: 'door-4f-paper',
  interiorRoomKey: 'G',
  openLowpassHz: 4600,
  occludedLowpassHz: 580,
  occludedGainScale: 0.40,
  stageCutoffBoostHz: 1100,
  maxPan: 0.82,
};

/** 4F 观察室书架收音机（`f4-obs-bookshelf`）。 */
const F4_OBS_RADIO_EMITTER: SpatialLoopEmitterSpec = {
  id: 'spatial-f4-obs-radio',
  floorNumber: 4,
  assetId: 'f6_404_radio_opera_loop',
  x: 11.56,
  z: -15.2,
  refDistance: 2.0,
  maxDistance: 12.5,
  baseGain: 0.22,
  stageGainBoost: 0.14,
  occludingDoorId: 'door-4f-obs',
  interiorRoomKey: 'F',
  openLowpassHz: 3800,
  occludedLowpassHz: 480,
  occludedGainScale: 0.36,
  stageCutoffBoostHz: 850,
  maxPan: 0.82,
};

/** 5F 501 设灵堂屋 — 灵堂正中供桌（`f5-501-altar`）。 */
const F5_MOURNING_ALTAR_EMITTER: SpatialLoopEmitterSpec = {
  id: 'spatial-f5-mourning-altar',
  floorNumber: 5,
  assetId: 'f5_mourning_hall_loop',
  x: 0.0,
  z: -1.65,
  refDistance: 2.8,
  maxDistance: 15.5,
  baseGain: 0.30,
  stageGainBoost: 0.14,
  occludingDoorId: 'door-5f-hall-s',
  interiorRoomKey: 'A',
  openLowpassHz: 5200,
  occludedLowpassHz: 680,
  occludedGainScale: 0.42,
  stageCutoffBoostHz: 1100,
  maxPan: 0.78,
};

/** 6F 404 焦黑遗物桌上的老收音机（`f6-404-shrine`）。 */
const F6_404_RADIO_EMITTER: SpatialLoopEmitterSpec = {
  id: 'spatial-f6-404-radio',
  floorNumber: 6,
  assetId: 'f6_404_radio_opera_loop',
  x: 0.0,
  z: -11.15,
  refDistance: 2.2,
  maxDistance: 14.5,
  baseGain: 0.34,
  stageGainBoost: 0.16,
  occludingDoorId: 'door-6f-404',
  interiorRoomKey: 'E',
  openLowpassHz: 4600,
  occludedLowpassHz: 520,
  occludedGainScale: 0.38,
  stageCutoffBoostHz: 900,
  maxPan: 0.85,
};

/** 7F 天台总配电室高压控制台（`f7-master-console`）。 */
const F7_MASTER_CONSOLE_EMITTER: SpatialLoopEmitterSpec = {
  id: 'spatial-f7-master-console',
  floorNumber: 7,
  assetId: 'f7_rooftop_hv_loop',
  x: -6.4,
  z: -13.85,
  refDistance: 3.0,
  maxDistance: 17.0,
  baseGain: 0.28,
  stageGainBoost: 0.16,
  occludingDoorId: 'door-7f-master',
  interiorRoomKey: 'C',
  openLowpassHz: 4200,
  occludedLowpassHz: 620,
  occludedGainScale: 0.48,
  stageCutoffBoostHz: 1200,
  maxPan: 0.75,
};

/** 7F 电梯高位水箱与水泵（`f7-tank-main`）。 */
const F7_TANK_PUMP_EMITTER: SpatialLoopEmitterSpec = {
  id: 'spatial-f7-tank-pump',
  floorNumber: 7,
  assetId: 'f7_rooftop_hv_loop',
  x: -8.6,
  z: 0.88,
  refDistance: 2.4,
  maxDistance: 11.5,
  baseGain: 0.20,
  stageGainBoost: 0.10,
  occludingDoorId: 'door-7f-tank',
  interiorRoomKey: 'A',
  openLowpassHz: 2600,
  occludedLowpassHz: 460,
  occludedGainScale: 0.45,
  stageCutoffBoostHz: 600,
  maxPan: 0.72,
};

export const SPATIAL_LOOP_EMITTERS: readonly SpatialLoopEmitterSpec[] = Object.freeze([
  F1_DUTY_OFFICE_EMITTER,
  F1_101_PARLOR_EMITTER,
  F2_BATH_POOL_EMITTER,
  F2_STUDY_RADIO_EMITTER,
  F3_COURTYARD_RAIN_EMITTER,
  F3_ELEC_CABINET_EMITTER,
  F4_401_BRAZIER_EMITTER,
  F4_405_EFFIGY_EMITTER,
  F4_OBS_RADIO_EMITTER,
  F5_MOURNING_ALTAR_EMITTER,
  F6_404_RADIO_EMITTER,
  F7_MASTER_CONSOLE_EMITTER,
  F7_TANK_PUMP_EMITTER,
]);

/** 越界楼层（0、8 等）共享的只读空数组，保证零分配。 */
const EMPTY_FLOOR_EMITTERS: readonly SpatialLoopEmitterSpec[] = Object.freeze([]);

const FLOOR_1_EMITTERS: readonly SpatialLoopEmitterSpec[] = Object.freeze([
  F1_DUTY_OFFICE_EMITTER,
  F1_101_PARLOR_EMITTER,
]);
const FLOOR_2_EMITTERS: readonly SpatialLoopEmitterSpec[] = Object.freeze([
  F2_BATH_POOL_EMITTER,
  F2_STUDY_RADIO_EMITTER,
]);
const FLOOR_3_EMITTERS: readonly SpatialLoopEmitterSpec[] = Object.freeze([
  F3_COURTYARD_RAIN_EMITTER,
  F3_ELEC_CABINET_EMITTER,
]);
const FLOOR_4_EMITTERS: readonly SpatialLoopEmitterSpec[] = Object.freeze([
  F4_401_BRAZIER_EMITTER,
  F4_405_EFFIGY_EMITTER,
  F4_OBS_RADIO_EMITTER,
]);
const FLOOR_5_EMITTERS: readonly SpatialLoopEmitterSpec[] = Object.freeze([F5_MOURNING_ALTAR_EMITTER]);
const FLOOR_6_EMITTERS: readonly SpatialLoopEmitterSpec[] = Object.freeze([F6_404_RADIO_EMITTER]);
const FLOOR_7_EMITTERS: readonly SpatialLoopEmitterSpec[] = Object.freeze([
  F7_MASTER_CONSOLE_EMITTER,
  F7_TANK_PUMP_EMITTER,
]);

/** Index = floorNumber (0 槽位占位)。预建缓存表，查询零分配。 */
const FLOOR_EMITTER_TABLE: readonly (readonly SpatialLoopEmitterSpec[] | undefined)[] = Object.freeze([
  EMPTY_FLOOR_EMITTERS, // 0 (unused)
  FLOOR_1_EMITTERS,
  FLOOR_2_EMITTERS,
  FLOOR_3_EMITTERS,
  FLOOR_4_EMITTERS,
  FLOOR_5_EMITTERS,
  FLOOR_6_EMITTERS,
  FLOOR_7_EMITTERS,
]);

export function getFloorSpatialLoopEmitters(floorNumber: number): readonly SpatialLoopEmitterSpec[] {
  return FLOOR_EMITTER_TABLE[floorNumber] ?? EMPTY_FLOOR_EMITTERS;
}

export function createEmptySpatialEmitterMixOutput(): SpatialEmitterMixOutput {
  return { gain: 0, pan: 0, lowpassHz: 0, occluded: false, audible: false };
}

export function createEmptySpatialCueEvalOutput(): SpatialCueEvalOutput {
  return { shouldPlay: false, gain: 0, pan: 0, lowpassHz: 0 };
}

/**
 * 相机相对立体声声像：`+` 右耳、`-` 左耳。
 * 近距离（< 1.2m）按距离线性收拢到中置，避免贴脸声源左右乱跳。
 */
export function computeSpatialStereoPan(
  listenerX: number,
  listenerZ: number,
  listenerYaw: number,
  sourceX: number,
  sourceZ: number,
  maxPan = 0.85
): number {
  const dx = sourceX - listenerX;
  const dz = sourceZ - listenerZ;
  const dist = Math.hypot(dx, dz);
  if (!Number.isFinite(dist) || dist < 0.05) return 0;

  // 相机右向量 (cos(yaw), -sin(yaw))
  const rightDot = (dx * Math.cos(listenerYaw) - dz * Math.sin(listenerYaw)) / dist;
  const nearBlend = dist < 1.2 ? dist / 1.2 : 1;
  const pan = rightDot * nearBlend * maxPan;
  if (!Number.isFinite(pan)) return 0;
  return pan < -maxPan ? -maxPan : pan > maxPan ? maxPan : pan;
}

/**
 * 循环声源混音求值：距离二次滚降 + 隔门遮挡 + 阶段恶化抬升。
 * 全字段写入并返回 `out`（零分配）。
 */
export function evaluateSpatialLoopEmitter(
  spec: SpatialLoopEmitterSpec,
  listener: SpatialListenerInput,
  openDoorIds: ReadonlySet<string>,
  out: SpatialEmitterMixOutput
): SpatialEmitterMixOutput {
  const dist = Math.hypot(spec.x - listener.x, spec.z - listener.z);
  if (!Number.isFinite(dist) || dist >= spec.maxDistance) {
    out.gain = 0;
    out.pan = 0;
    out.lowpassHz = spec.occludedLowpassHz;
    out.occluded = false;
    out.audible = false;
    return out;
  }

  // 距离平滑衰减：refDistance 内满载，其后二次滚降，maxDistance 处平滑归零无断崖
  let distFactor = 1;
  if (dist > spec.refDistance) {
    const t = (dist - spec.refDistance) / Math.max(0.001, spec.maxDistance - spec.refDistance);
    distFactor = (1 - t) * (1 - t);
  }

  // 隔门遮挡：听者不在声源所在房间内，且遮挡门全部关闭
  let occluded = false;
  if (spec.interiorRoomKey === null || listener.roomKey !== spec.interiorRoomKey) {
    const doorIds = spec.occludingDoorIds;
    if (doorIds !== undefined && doorIds.length > 0) {
      // 多门房间：全部关闭才算遮挡，任一门开启立即解除（零分配 for 循环）
      occluded = true;
      for (let i = 0; i < doorIds.length; i++) {
        if (openDoorIds.has(doorIds[i])) {
          occluded = false;
          break;
        }
      }
    } else if (spec.occludingDoorId !== null && !openDoorIds.has(spec.occludingDoorId)) {
      occluded = true;
    }
  }

  const stageNorm = Math.max(0, Math.min(3, listener.stage)) / 3;

  const rawGain =
    (spec.baseGain + spec.stageGainBoost * stageNorm) * distFactor * (occluded ? spec.occludedGainScale : 1);

  const baseCutoff = occluded ? spec.occludedLowpassHz : spec.openLowpassHz;
  const lowpassHz = baseCutoff + spec.stageCutoffBoostHz * stageNorm * (occluded ? 0.35 : 1);

  out.gain = rawGain < 0 ? 0 : rawGain > 1 ? 1 : rawGain;
  out.pan = computeSpatialStereoPan(listener.x, listener.z, listener.yaw, spec.x, spec.z, spec.maxPan);
  out.lowpassHz = lowpassHz;
  out.occluded = occluded;
  out.audible = rawGain >= 0.004;
  return out;
}

/** 会触发“背身静默突变”方位提示音的道具类别。 */
export const SILENT_MUTATION_AUDIO_CATEGORIES: ReadonlySet<ReactivePropCategory> = new Set([
  'costume_rack',
  'funeral_wreath',
  'paper_effigy',
  'mourning_altar',
  'burnt_shrine',
  'drying_rack',
  'inner_altar',
]);

export const SILENT_MUTATION_CUE_COOLDOWN_SEC = 4.5;
export const SILENT_MUTATION_CUE_MAX_DIST_M = 14.0;

/**
 * 背身静默突变空间异响判定：类别白名单 + 冷却防刷屏 + 14m 距离门限。
 * 全字段写入并返回 `out`（零分配）。
 */
export function evaluateSilentMutationCue(
  category: ReactivePropCategory,
  propX: number,
  propZ: number,
  listener: SpatialListenerInput,
  nowSec: number,
  lastCueAtSec: number,
  out: SpatialCueEvalOutput
): SpatialCueEvalOutput {
  const dist = Math.hypot(propX - listener.x, propZ - listener.z);
  const inCooldown =
    lastCueAtSec >= 0 && nowSec - lastCueAtSec < SILENT_MUTATION_CUE_COOLDOWN_SEC;

  if (
    !SILENT_MUTATION_AUDIO_CATEGORIES.has(category) ||
    inCooldown ||
    !(dist < SILENT_MUTATION_CUE_MAX_DIST_M)
  ) {
    out.shouldPlay = false;
    out.gain = 0;
    out.pan = 0;
    out.lowpassHz = 2800;
    return out;
  }

  const distFactor =
    dist <= 2.2
      ? 1
      : Math.pow(1 - (dist - 2.2) / (SILENT_MUTATION_CUE_MAX_DIST_M - 2.2), 1.6);
  const stageNorm = Math.max(0, Math.min(3, listener.stage)) / 3;
  const gain = Math.min(0.75, (0.28 + 0.14 * stageNorm) * distFactor);

  if (!(gain >= 0.02)) {
    out.shouldPlay = false;
    out.gain = 0;
    out.pan = 0;
    out.lowpassHz = 2800;
    return out;
  }

  out.shouldPlay = true;
  out.gain = gain;
  out.pan = computeSpatialStereoPan(listener.x, listener.z, listener.yaw, propX, propZ, 0.9);
  out.lowpassHz = 1800 + 2600 * distFactor;
  return out;
}
