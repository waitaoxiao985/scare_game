/**
 * @module propProgressionEngine
 * Pure-TypeScript floor-wide prop progression & silent out-of-view mutation engine.
 * Zero React or Three.js dependencies so `npm test -- src/utils/propProgressionEngine.test.ts`
 * executes directly under `tsx --test`.
 */
import type { FloorFurniturePlacement, FurnitureKind } from './floorFurnitureLayout';

export type PropProgressionStage = 0 | 1 | 2 | 3;

export interface FloorProgressInput {
  checkedMeters: number;
  totalMeters: number;
  collectedKeys: number;
  totalKeys: number;
  pulledBreakers: number;
  totalBreakers: number;
  powerRestored: boolean;
  floorNumber: number;
}

export interface FloorProgressionSnapshot {
  stage: PropProgressionStage;
  progress01: number;
}

export type ReactivePropCategory =
  | 'paper_effigy'
  | 'inner_altar'
  | 'brazier'
  | 'emergency_lamp'
  | 'white_lantern'
  | 'classic_lantern'
  | 'craft_table'
  | 'coal_crate'
  | 'corridor_altar'
  | 'ceiling_fan'
  | 'curtain'
  | 'tv_cabinet'
  | 'bookshelf_radio'
  | 'folding_screen'
  | 'mourning_altar'
  | 'funeral_wreath'
  | 'costume_rack'
  | 'burnt_stove'
  | 'burnt_shrine'
  | 'drying_rack'
  | 'master_console';

export interface ReactivePropState {
  id: string;
  kind: FurnitureKind;
  category: ReactivePropCategory;
  baseX: number;
  baseY: number;
  baseZ: number;
  baseRotY: number;
  appliedStage: PropProgressionStage;
  pendingStage: PropProgressionStage;
  phaseSeed: number;
  mutatedYawOffset: number;
  mutatedTiltX: number;
  mutatedTiltZ: number;
}

export interface ReactivePropEvalOutput {
  appliedStage: PropProgressionStage;
  didSilentMutate: boolean;
  rotX: number;
  rotY: number;
  rotZ: number;
  posYOffset: number;
  primaryEmissiveIntensity: number;
  primaryEmissiveHex: number | null;
  secondaryEmissiveIntensity: number;
  secondaryEmissiveHex: number | null;
  colorDarkenFactor: number;
  fanSpinRadPerSec: number;
}

const WEIGHT_METERS = 0.55;
const WEIGHT_KEYS = 0.2;
const WEIGHT_BREAKERS = 0.25;

const STAGE_1_THRESHOLD = 0.22;
const STAGE_2_THRESHOLD = 0.52;
const STAGE_3_THRESHOLD = 0.82;

const DEFAULT_MIN_HIDDEN_DIST_M = 11;
const DEFAULT_FRONT_COS_CUTOFF = 0.15;
const FACE_TO_FACE_GUARD_DIST_M = 1.2;

const FURNITURE_TO_REACTIVE_CATEGORY: Partial<Record<FurnitureKind, ReactivePropCategory>> = {
  furn_405_paper_effigy: 'paper_effigy',
  furn_401_inner_altar: 'inner_altar',
  furn_401_brazier: 'brazier',
  furn_403_emergency_lamp: 'emergency_lamp',
  furn_405_white_lantern: 'white_lantern',
  furn_lantern: 'classic_lantern',
  furn_405_paper_craft_table: 'craft_table',
  furn_402_coal_crate: 'coal_crate',
  furn_floor4_corridor_altar: 'corridor_altar',
  furn_303_fan: 'ceiling_fan',
  furn_301_curtain: 'curtain',
  furn_tv_cabinet: 'tv_cabinet',
  furn_bookshelf_radio: 'bookshelf_radio',
  furn_screen: 'folding_screen',
  furn_501_mourning_altar: 'mourning_altar',
  furn_501_funeral_wreath: 'funeral_wreath',
  furn_505_costume_rack: 'costume_rack',
  furn_603_burnt_stove: 'burnt_stove',
  furn_404_burnt_shrine: 'burnt_shrine',
  furn_7f_drying_rack: 'drying_rack',
  furn_7f_master_console: 'master_console',
};

const PAPER_EFFIGY_MAX_YAW = [0, 0.2, 0.38, 0.55] as const;
const PAPER_EFFIGY_TILT_X = [0, 0.03, 0.07, 0.11] as const;
const PAPER_EFFIGY_TILT_Z = [0, 0.008, 0.018, 0.03] as const;
const PAPER_EFFIGY_DARKEN = [1.0, 0.94, 0.88, 0.82] as const;

const INNER_ALTAR_YAW = [0, 0.008, 0.018, 0.03] as const;
const INNER_ALTAR_TILT_X = [0, 0.004, 0.01, 0.016] as const;
const INNER_ALTAR_TILT_Z = [0, 0.015, 0.03, 0.045] as const;
const INNER_ALTAR_EMISSIVE = [0, 0.06, 0.14, 0.26] as const;
const INNER_ALTAR_DARKEN = [1.0, 0.93, 0.85, 0.78] as const;

const BRAZIER_YAW = [0, 0.02, 0.05, 0.09] as const;
const BRAZIER_EMISSIVE = [0.45, 0.85, 1.35, 1.95] as const;
const BRAZIER_DARKEN = [1.0, 0.96, 0.91, 0.86] as const;

const EMERGENCY_YAW = [0, 0.012, 0.028, 0.05] as const;
const EMERGENCY_TILT_Z = [0, 0.01, 0.024, 0.042] as const;
const EMERGENCY_DARKEN = [1.0, 0.95, 0.9, 0.84] as const;

const LANTERN_SWAY_AMP = [0.015, 0.035, 0.06, 0.085] as const;
const WHITE_LANTERN_YAW = [0, 0.06, 0.14, 0.24] as const;
const WHITE_LANTERN_EMISSIVE = [0.35, 0.52, 0.72, 0.95] as const;
const WHITE_LANTERN_DARKEN = [1.0, 0.95, 0.89, 0.83] as const;

const CLASSIC_LANTERN_YAW = [0, 0.05, 0.11, 0.2] as const;
const CLASSIC_LANTERN_HEX = [0xffb85c, 0xf08c3a, 0xd95d22, 0xb83614] as const;
const CLASSIC_LANTERN_EMISSIVE = [1.05, 0.82, 0.58, 0.36] as const;
const CLASSIC_LANTERN_DARKEN = [1.0, 0.94, 0.87, 0.8] as const;

const CRAFT_TABLE_YAW = [0, 0.035, 0.075, 0.115] as const;
const CRAFT_TABLE_TILT_Z = [0, 0.005, 0.011, 0.018] as const;
const COAL_CRATE_YAW = [0, 0.03, 0.07, 0.11] as const;
const CORRIDOR_ALTAR_YAW = [0, 0.04, 0.08, 0.12] as const;
const CORRIDOR_ALTAR_TILT_X = [0, 0.004, 0.009, 0.015] as const;
const CORRIDOR_ALTAR_TILT_Z = [0, 0.008, 0.016, 0.024] as const;
const FOLDING_SCREEN_YAW = [0, 0.035, 0.075, 0.12] as const;
const FOLDING_SCREEN_TILT_X = [0, 0.005, 0.012, 0.02] as const;
const SUBTLE_PROP_DARKEN = [1.0, 0.93, 0.86, 0.79] as const;
const CORRIDOR_ALTAR_DARKEN = [1.0, 0.92, 0.84, 0.77] as const;

const FAN_TILT_X = [0, 0.008, 0.018, 0.032] as const;
const FAN_TILT_Z = [0, 0.006, 0.015, 0.028] as const;
const FAN_DARKEN = [1.0, 0.95, 0.9, 0.84] as const;

const CURTAIN_YAW = [0, 0.02, 0.045, 0.075] as const;
const CURTAIN_SWAY_AMP = [0.012, 0.032, 0.062, 0.105] as const;
const CURTAIN_DARKEN = [1.0, 0.94, 0.88, 0.82] as const;

const MEDIA_YAW = [0, 0.025, 0.055, 0.09] as const;
const MEDIA_TILT_Z = [0, 0.006, 0.014, 0.024] as const;
const TV_EMISSIVE = [0, 0.18, 0.42, 0.78] as const;
const RADIO_EMISSIVE = [0, 0.22, 0.52, 0.92] as const;
const MEDIA_DARKEN = [1.0, 0.94, 0.88, 0.82] as const;

// --- 5F–7F 阶段递进道具（零动态光源，仅材质自发光通道） ---
const MOURNING_ALTAR_YAW = [0, 0.01, 0.02, 0.035] as const;
const MOURNING_ALTAR_TILT_X = [0, 0.004, 0.009, 0.015] as const;
const MOURNING_ALTAR_TILT_Z = [0, 0.008, 0.018, 0.028] as const;
const MOURNING_ALTAR_PRIMARY_HEX = [0xff9e3d, 0xee6c26, 0xd43b18, 0xa81612] as const;
const MOURNING_ALTAR_PRIMARY_EMISSIVE = [1.4, 1.15, 0.85, 0.55] as const;
const MOURNING_ALTAR_SECONDARY_EMISSIVE = [0.25, 0.55, 0.95, 1.45] as const;
const MOURNING_ALTAR_DARKEN = [1.0, 0.94, 0.87, 0.8] as const;

const FUNERAL_WREATH_MAX_YAW = [0, 0.1, 0.22, 0.34] as const;
const FUNERAL_WREATH_TILT_Z = [0, 0.01, 0.022, 0.035] as const;
const FUNERAL_WREATH_SWAY_AMP = [0.005, 0.012, 0.024, 0.04] as const;
const FUNERAL_WREATH_DARKEN = [1.0, 0.93, 0.85, 0.78] as const;

const COSTUME_RACK_MAX_YAW = [0, 0.14, 0.28, 0.42] as const;
const COSTUME_RACK_TILT_X = [0, 0.015, 0.035, 0.06] as const;
const COSTUME_RACK_TILT_Z = [0, 0.008, 0.016, 0.026] as const;
const COSTUME_RACK_SWAY_AMP = [0.008, 0.022, 0.045, 0.075] as const;
const COSTUME_RACK_DARKEN = [1.0, 0.94, 0.87, 0.8] as const;

const BURNT_STOVE_YAW = [0, 0.01, 0.025, 0.04] as const;
const BURNT_STOVE_EMISSIVE = [0.55, 0.95, 1.45, 2.05] as const;
const BURNT_STOVE_DARKEN = [1.0, 0.95, 0.9, 0.84] as const;

const BURNT_SHRINE_YAW = [0, 0.015, 0.035, 0.06] as const;
const BURNT_SHRINE_TILT_Z = [0, 0.006, 0.014, 0.024] as const;
const BURNT_SHRINE_EMISSIVE = [0.85, 1.25, 1.75, 2.35] as const;
const BURNT_SHRINE_DARKEN = [1.0, 0.93, 0.86, 0.78] as const;

const DRYING_RACK_YAW = [0, 0.04, 0.09, 0.15] as const;
const DRYING_RACK_TILT_Z = [0, 0.008, 0.018, 0.03] as const;
const DRYING_RACK_SWAY_AMP = [0.012, 0.03, 0.055, 0.09] as const;
const DRYING_RACK_DARKEN = [1.0, 0.94, 0.88, 0.82] as const;

const MASTER_CONSOLE_TILT_Z = [0, 0.005, 0.012, 0.02] as const;
const MASTER_CONSOLE_AMBER_EMISSIVE = [0.9, 0.72, 0.52, 0.3] as const;
const MASTER_CONSOLE_DARKEN = [1.0, 0.95, 0.9, 0.84] as const;

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  if (v < min) return min;
  if (v > max) return max;
  return v;
}

function safeRatio(done: number, total: number): number {
  if (!Number.isFinite(total) || total <= 0) return 0;
  if (!Number.isFinite(done) || done <= 0) return 0;
  return done >= total ? 1 : done / total;
}

function normalizeAngleRad(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function hashIdToPhaseSeed(id: string): number {
  let hash = 2166136261;
  for (let i = 0; i < id.length; i += 1) {
    hash ^= id.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const normalized = (hash >>> 0) / 4294967296;
  return normalized * Math.PI * 2;
}

function seedSignOf(phaseSeed: number): number {
  return phaseSeed >= Math.PI ? 1 : -1;
}

/**
 * Resolves a silent yaw offset that turns the prop toward the player, clamped to `maxYaw`.
 * Falls back to a deterministic sign-based half offset when the player stands on the prop.
 */
function resolvePlayerFacingYaw(
  state: ReactivePropState,
  maxYaw: number,
  sign: number,
  playerX: number,
  playerZ: number,
): number {
  const dx = playerX - state.baseX;
  const dz = playerZ - state.baseZ;
  if (dx * dx + dz * dz < 1e-6) {
    return sign * maxYaw * 0.5;
  }
  const desiredYaw = Math.atan2(dx, dz);
  const delta = normalizeAngleRad(desiredYaw - state.baseRotY);
  return Math.abs(delta) < 0.05 ? sign * maxYaw * 0.45 : clamp(delta, -maxYaw, maxYaw);
}

/**
 * Computes the current floor progression stage (0..3) and normalized progress [0, 1]
 * from meters (55%), keys (20%), breakers (25%), and `powerRestored` override.
 */
export function computeFloorProgressionStage(
  input: FloorProgressInput,
): FloorProgressionSnapshot {
  let weightedSum = 0;
  let activeWeight = 0;

  if (Number.isFinite(input.totalMeters) && input.totalMeters > 0) {
    weightedSum += safeRatio(input.checkedMeters, input.totalMeters) * WEIGHT_METERS;
    activeWeight += WEIGHT_METERS;
  }
  if (Number.isFinite(input.totalKeys) && input.totalKeys > 0) {
    weightedSum += safeRatio(input.collectedKeys, input.totalKeys) * WEIGHT_KEYS;
    activeWeight += WEIGHT_KEYS;
  }
  if (Number.isFinite(input.totalBreakers) && input.totalBreakers > 0) {
    weightedSum += safeRatio(input.pulledBreakers, input.totalBreakers) * WEIGHT_BREAKERS;
    activeWeight += WEIGHT_BREAKERS;
  }

  let progress01 = activeWeight > 0 ? clamp(weightedSum / activeWeight, 0, 1) : 0;

  if (input.powerRestored) {
    if (progress01 < STAGE_3_THRESHOLD) {
      progress01 = STAGE_3_THRESHOLD;
    }
    return { stage: 3, progress01 };
  }

  let stage: PropProgressionStage = 0;
  if (progress01 >= STAGE_3_THRESHOLD) {
    stage = 3;
  } else if (progress01 >= STAGE_2_THRESHOLD) {
    stage = 2;
  } else if (progress01 >= STAGE_1_THRESHOLD) {
    stage = 1;
  }

  return { stage, progress01 };
}

/**
 * Returns true when a prop is out of the player's direct view (either farther than
 * `minHiddenDistM` or outside the forward cone `dot < frontCosCutoff`).
 * Uses Three.js camera yaw convention: forward = (-sin(yaw), -cos(yaw)).
 * Face-to-face close inspection (< 1.2m directly ahead) always returns false.
 */
export function isPropOutOfPlayerView(
  propX: number,
  propZ: number,
  playerX: number,
  playerZ: number,
  cameraYaw: number,
  minHiddenDistM: number = DEFAULT_MIN_HIDDEN_DIST_M,
  frontCosCutoff: number = DEFAULT_FRONT_COS_CUTOFF,
): boolean {
  const dx = propX - playerX;
  const dz = propZ - playerZ;
  const distSq = dx * dx + dz * dz;
  if (distSq < 1e-8) {
    return false;
  }

  const dist = Math.sqrt(distSq);
  const fx = -Math.sin(cameraYaw);
  const fz = -Math.cos(cameraYaw);
  const dot = (dx * fx + dz * fz) / dist;

  const frontGuardCos = frontCosCutoff > 0 ? frontCosCutoff : 0;
  if (dist < FACE_TO_FACE_GUARD_DIST_M && dot >= frontGuardCos) {
    return false;
  }

  if (dist > minHiddenDistM) {
    return true;
  }

  return dot < frontCosCutoff;
}

export function getReactivePropCategory(kind: FurnitureKind): ReactivePropCategory | null {
  return FURNITURE_TO_REACTIVE_CATEGORY[kind] ?? null;
}

export function createReactivePropState(
  placement: Pick<FloorFurniturePlacement, 'id' | 'kind' | 'x' | 'y' | 'z' | 'rotY'>,
): ReactivePropState | null {
  const category = getReactivePropCategory(placement.kind);
  if (category === null) {
    return null;
  }

  return {
    id: placement.id,
    kind: placement.kind,
    category,
    baseX: placement.x,
    baseY: placement.y,
    baseZ: placement.z,
    baseRotY: placement.rotY,
    appliedStage: 0,
    pendingStage: 0,
    phaseSeed: hashIdToPhaseSeed(placement.id),
    mutatedYawOffset: 0,
    mutatedTiltX: 0,
    mutatedTiltZ: 0,
  };
}

export function createEmptyReactivePropEvalOutput(): ReactivePropEvalOutput {
  return {
    appliedStage: 0,
    didSilentMutate: false,
    rotX: 0,
    rotY: 0,
    rotZ: 0,
    posYOffset: 0,
    primaryEmissiveIntensity: 0,
    primaryEmissiveHex: null,
    secondaryEmissiveIntensity: 0,
    secondaryEmissiveHex: null,
    colorDarkenFactor: 1,
    fanSpinRadPerSec: 0,
  };
}

function applySilentStageMutation(
  state: ReactivePropState,
  stage: PropProgressionStage,
  playerX: number,
  playerZ: number,
): void {
  const sign = seedSignOf(state.phaseSeed);
  switch (state.category) {
    case 'paper_effigy': {
      const maxYaw = PAPER_EFFIGY_MAX_YAW[stage];
      if (stage === 0) {
        state.mutatedYawOffset = 0;
      } else {
        const dx = playerX - state.baseX;
        const dz = playerZ - state.baseZ;
        if (dx * dx + dz * dz < 1e-6) {
          state.mutatedYawOffset = sign * maxYaw * 0.5;
        } else {
          const desiredYaw = Math.atan2(dx, dz);
          const delta = normalizeAngleRad(desiredYaw - state.baseRotY);
          state.mutatedYawOffset =
            Math.abs(delta) < 0.05
              ? sign * maxYaw * 0.45
              : clamp(delta, -maxYaw, maxYaw);
        }
      }
      state.mutatedTiltX = PAPER_EFFIGY_TILT_X[stage];
      state.mutatedTiltZ = sign * PAPER_EFFIGY_TILT_Z[stage];
      break;
    }
    case 'inner_altar': {
      state.mutatedYawOffset = sign * INNER_ALTAR_YAW[stage];
      state.mutatedTiltX = INNER_ALTAR_TILT_X[stage];
      state.mutatedTiltZ = sign * INNER_ALTAR_TILT_Z[stage];
      break;
    }
    case 'brazier': {
      state.mutatedYawOffset = sign * BRAZIER_YAW[stage];
      state.mutatedTiltX = 0;
      state.mutatedTiltZ = 0;
      break;
    }
    case 'emergency_lamp': {
      state.mutatedYawOffset = sign * EMERGENCY_YAW[stage];
      state.mutatedTiltX = 0;
      state.mutatedTiltZ = sign * EMERGENCY_TILT_Z[stage];
      break;
    }
    case 'white_lantern': {
      state.mutatedYawOffset = sign * WHITE_LANTERN_YAW[stage];
      state.mutatedTiltX = 0;
      state.mutatedTiltZ = 0;
      break;
    }
    case 'classic_lantern': {
      state.mutatedYawOffset = sign * CLASSIC_LANTERN_YAW[stage];
      state.mutatedTiltX = 0;
      state.mutatedTiltZ = 0;
      break;
    }
    case 'craft_table': {
      state.mutatedYawOffset = sign * CRAFT_TABLE_YAW[stage];
      state.mutatedTiltX = 0;
      state.mutatedTiltZ = sign * CRAFT_TABLE_TILT_Z[stage];
      break;
    }
    case 'coal_crate': {
      state.mutatedYawOffset = sign * COAL_CRATE_YAW[stage];
      state.mutatedTiltX = 0;
      state.mutatedTiltZ = 0;
      break;
    }
    case 'corridor_altar': {
      state.mutatedYawOffset = sign * CORRIDOR_ALTAR_YAW[stage];
      state.mutatedTiltX = CORRIDOR_ALTAR_TILT_X[stage];
      state.mutatedTiltZ = sign * CORRIDOR_ALTAR_TILT_Z[stage];
      break;
    }
    case 'folding_screen': {
      state.mutatedYawOffset = sign * FOLDING_SCREEN_YAW[stage];
      state.mutatedTiltX = FOLDING_SCREEN_TILT_X[stage];
      state.mutatedTiltZ = 0;
      break;
    }
    case 'ceiling_fan': {
      state.mutatedYawOffset = 0;
      state.mutatedTiltX = sign * FAN_TILT_X[stage];
      state.mutatedTiltZ = -sign * FAN_TILT_Z[stage];
      break;
    }
    case 'curtain': {
      state.mutatedYawOffset = sign * CURTAIN_YAW[stage];
      state.mutatedTiltX = 0;
      state.mutatedTiltZ = 0;
      break;
    }
    case 'tv_cabinet':
    case 'bookshelf_radio': {
      state.mutatedYawOffset = sign * MEDIA_YAW[stage];
      state.mutatedTiltX = 0;
      state.mutatedTiltZ = sign * MEDIA_TILT_Z[stage];
      break;
    }
    case 'mourning_altar': {
      state.mutatedYawOffset = sign * MOURNING_ALTAR_YAW[stage];
      state.mutatedTiltX = MOURNING_ALTAR_TILT_X[stage];
      state.mutatedTiltZ = sign * MOURNING_ALTAR_TILT_Z[stage];
      break;
    }
    case 'funeral_wreath': {
      state.mutatedYawOffset =
        stage === 0
          ? 0
          : resolvePlayerFacingYaw(
              state,
              FUNERAL_WREATH_MAX_YAW[stage],
              sign,
              playerX,
              playerZ,
            );
      state.mutatedTiltX = 0;
      state.mutatedTiltZ = sign * FUNERAL_WREATH_TILT_Z[stage];
      break;
    }
    case 'costume_rack': {
      state.mutatedYawOffset =
        stage === 0
          ? 0
          : resolvePlayerFacingYaw(state, COSTUME_RACK_MAX_YAW[stage], sign, playerX, playerZ);
      state.mutatedTiltX = COSTUME_RACK_TILT_X[stage];
      state.mutatedTiltZ = sign * COSTUME_RACK_TILT_Z[stage];
      break;
    }
    case 'burnt_stove': {
      state.mutatedYawOffset = sign * BURNT_STOVE_YAW[stage];
      state.mutatedTiltX = 0;
      state.mutatedTiltZ = 0;
      break;
    }
    case 'burnt_shrine': {
      state.mutatedYawOffset = sign * BURNT_SHRINE_YAW[stage];
      state.mutatedTiltX = 0;
      state.mutatedTiltZ = sign * BURNT_SHRINE_TILT_Z[stage];
      break;
    }
    case 'drying_rack': {
      state.mutatedYawOffset = sign * DRYING_RACK_YAW[stage];
      state.mutatedTiltX = 0;
      state.mutatedTiltZ = sign * DRYING_RACK_TILT_Z[stage];
      break;
    }
    case 'master_console': {
      state.mutatedYawOffset = 0;
      state.mutatedTiltX = 0;
      state.mutatedTiltZ = sign * MASTER_CONSOLE_TILT_Z[stage];
      break;
    }
  }
}

/**
 * Advances a reactive prop by one frame, mutating `state` and `out` in place (zero GC).
 * Geometric/structural mutations commit only when the stage monotonically rises AND
 * the prop is out of the player's view; live ambient dynamics (emissive pulses, sway,
 * fan stutter, wind) update smoothly from the live stage every frame.
 */
export function stepReactiveProp(
  state: ReactivePropState,
  targetStage: PropProgressionStage,
  elapsedSec: number,
  playerX: number,
  playerZ: number,
  cameraYaw: number,
  out: ReactivePropEvalOutput,
): ReactivePropEvalOutput {
  if (targetStage > state.pendingStage) {
    state.pendingStage = targetStage;
  }

  let didSilentMutate = false;
  if (
    state.pendingStage > state.appliedStage &&
    isPropOutOfPlayerView(state.baseX, state.baseZ, playerX, playerZ, cameraYaw)
  ) {
    state.appliedStage = state.pendingStage;
    applySilentStageMutation(state, state.appliedStage, playerX, playerZ);
    didSilentMutate = true;
  }

  const liveStage: PropProgressionStage =
    state.pendingStage > state.appliedStage ? state.pendingStage : state.appliedStage;
  const seed = state.phaseSeed;

  // Reset every field of `out` unconditionally to avoid stale leaks across reused buffers.
  out.appliedStage = state.appliedStage;
  out.didSilentMutate = didSilentMutate;
  out.rotX = state.mutatedTiltX;
  out.rotY = state.baseRotY + state.mutatedYawOffset;
  out.rotZ = state.mutatedTiltZ;
  out.posYOffset = 0;
  out.primaryEmissiveIntensity = 0;
  out.primaryEmissiveHex = null;
  out.secondaryEmissiveIntensity = 0;
  out.secondaryEmissiveHex = null;
  out.colorDarkenFactor = 1;
  out.fanSpinRadPerSec = 0;

  switch (state.category) {
    case 'paper_effigy': {
      out.colorDarkenFactor = PAPER_EFFIGY_DARKEN[liveStage];
      break;
    }
    case 'inner_altar': {
      out.primaryEmissiveHex = 0x5c0e0c;
      const baseGlow = INNER_ALTAR_EMISSIVE[liveStage];
      if (baseGlow > 0) {
        const breath = 1.0 + 0.14 * Math.sin(elapsedSec * (0.9 + liveStage * 0.25) + seed);
        out.primaryEmissiveIntensity = baseGlow * breath;
      }
      out.colorDarkenFactor = INNER_ALTAR_DARKEN[liveStage];
      break;
    }
    case 'brazier': {
      out.primaryEmissiveHex = 0xd9380a;
      const baseEmber = BRAZIER_EMISSIVE[liveStage];
      const waveA = Math.sin(elapsedSec * (3.2 + liveStage * 1.4) + seed);
      const waveB = Math.sin(elapsedSec * (7.9 + liveStage * 2.1) + seed * 1.7);
      const flicker = 0.86 + 0.14 * waveA + 0.08 * waveB;
      out.primaryEmissiveIntensity = baseEmber * (flicker > 0.35 ? flicker : 0.35);
      out.colorDarkenFactor = BRAZIER_DARKEN[liveStage];
      break;
    }
    case 'emergency_lamp': {
      out.primaryEmissiveHex = 0xff1e12;
      out.secondaryEmissiveHex = 0xffc666;
      if (liveStage === 0) {
        const blink = 0.5 + 0.5 * Math.sin(elapsedSec * 2.4 + seed);
        out.primaryEmissiveIntensity = 0.08 + 0.42 * blink * blink;
        out.secondaryEmissiveIntensity = 1.15 + 0.02 * Math.sin(elapsedSec * 1.7 + seed);
      } else if (liveStage === 1) {
        const blink = 0.5 + 0.5 * Math.sin(elapsedSec * 5.2 + seed);
        out.primaryEmissiveIntensity = 0.15 + 0.85 * blink * blink;
        out.secondaryEmissiveIntensity = 0.96 + 0.05 * Math.sin(elapsedSec * 3.1 + seed);
      } else if (liveStage === 2) {
        const blink = 0.5 + 0.5 * Math.sin(elapsedSec * 10.5 + seed);
        out.primaryEmissiveIntensity = 0.2 + 1.35 * blink * blink;
        const dipGate = Math.sin(elapsedSec * 2.3 + seed);
        const fastDrop = 0.5 + 0.5 * Math.sin(elapsedSec * 19.0 + seed * 1.3);
        out.secondaryEmissiveIntensity =
          dipGate > 0.72 ? 0.42 + 0.22 * fastDrop : 0.78 + 0.06 * Math.sin(elapsedSec * 4.4 + seed);
      } else {
        const strobeRaw = Math.sin(elapsedSec * 22.0 + seed);
        out.primaryEmissiveIntensity = strobeRaw > 0.15 ? 2.1 : 0.18;
        const jitter =
          0.5 +
          0.32 * Math.sin(elapsedSec * 17.3 + seed) +
          0.18 * Math.sin(elapsedSec * 31.1 + seed * 1.9);
        out.secondaryEmissiveIntensity = 0.25 + 0.3 * clamp(jitter, 0, 1);
      }
      out.colorDarkenFactor = EMERGENCY_DARKEN[liveStage];
      break;
    }
    case 'white_lantern': {
      const amp = LANTERN_SWAY_AMP[liveStage];
      const swayX = amp * Math.sin(elapsedSec * (0.95 + liveStage * 0.28) + seed);
      const swayZ = amp * 0.82 * Math.cos(elapsedSec * (0.78 + liveStage * 0.24) + seed * 1.3);
      out.rotX = state.mutatedTiltX + swayX;
      out.rotY =
        state.baseRotY +
        state.mutatedYawOffset +
        amp * 0.45 * Math.sin(elapsedSec * 0.55 + seed);
      out.rotZ = state.mutatedTiltZ + swayZ;
      out.posYOffset = -Math.abs(swayX) * 0.04;
      out.primaryEmissiveHex = 0xb6ccb8;
      const pulse =
        0.78 +
        0.22 * Math.sin(elapsedSec * (1.3 + liveStage * 0.5) + seed) +
        0.08 * Math.sin(elapsedSec * 4.7 + seed);
      out.primaryEmissiveIntensity =
        WHITE_LANTERN_EMISSIVE[liveStage] * (pulse > 0.25 ? pulse : 0.25);
      out.colorDarkenFactor = WHITE_LANTERN_DARKEN[liveStage];
      break;
    }
    case 'classic_lantern': {
      const amp = LANTERN_SWAY_AMP[liveStage];
      const swayX = amp * Math.sin(elapsedSec * (0.9 + liveStage * 0.26) + seed);
      const swayZ = amp * 0.82 * Math.cos(elapsedSec * (0.74 + liveStage * 0.22) + seed * 1.25);
      out.rotX = state.mutatedTiltX + swayX;
      out.rotY =
        state.baseRotY +
        state.mutatedYawOffset +
        amp * 0.4 * Math.sin(elapsedSec * 0.5 + seed);
      out.rotZ = state.mutatedTiltZ + swayZ;
      out.posYOffset = -Math.abs(swayX) * 0.04;
      out.primaryEmissiveHex = CLASSIC_LANTERN_HEX[liveStage];
      const glowWave = 0.9 + 0.1 * Math.sin(elapsedSec * (1.6 + liveStage * 0.6) + seed);
      out.primaryEmissiveIntensity = CLASSIC_LANTERN_EMISSIVE[liveStage] * glowWave;
      out.colorDarkenFactor = CLASSIC_LANTERN_DARKEN[liveStage];
      break;
    }
    case 'craft_table':
    case 'coal_crate':
    case 'folding_screen': {
      out.colorDarkenFactor = SUBTLE_PROP_DARKEN[liveStage];
      break;
    }
    case 'corridor_altar': {
      out.colorDarkenFactor = CORRIDOR_ALTAR_DARKEN[liveStage];
      break;
    }
    case 'ceiling_fan': {
      if (liveStage === 0) {
        out.fanSpinRadPerSec = 0.9;
      } else if (liveStage === 1) {
        out.fanSpinRadPerSec = 1.2 + 0.15 * Math.sin(elapsedSec * 0.8 + seed);
      } else if (liveStage === 2) {
        const s = Math.sin(elapsedSec * 1.35 + seed);
        out.fanSpinRadPerSec = s < -0.55 ? 0.12 : 1.5 + 0.35 * s;
      } else {
        const wave =
          Math.sin(elapsedSec * 1.9 + seed) + 0.45 * Math.sin(elapsedSec * 4.1 + seed * 1.4);
        out.fanSpinRadPerSec = wave < -0.15 ? 0 : 0.75 + 1.45 * clamp(wave + 0.15, 0, 1.45);
      }
      const wobbleAmp = liveStage === 0 ? 0.004 : 0.006 + liveStage * 0.006;
      const wobbleScale = out.fanSpinRadPerSec > 0.05 ? 1 : 0.15;
      out.rotX = state.mutatedTiltX + wobbleAmp * wobbleScale * Math.sin(elapsedSec * 3.1 + seed);
      out.rotZ = state.mutatedTiltZ + wobbleAmp * wobbleScale * Math.cos(elapsedSec * 2.7 + seed);
      out.colorDarkenFactor = FAN_DARKEN[liveStage];
      break;
    }
    case 'curtain': {
      const amp = CURTAIN_SWAY_AMP[liveStage];
      const gust = 0.65 + 0.35 * Math.sin(elapsedSec * (0.65 + liveStage * 0.25) + seed * 0.7);
      out.rotX =
        state.mutatedTiltX + amp * gust * Math.sin(elapsedSec * (1.1 + liveStage * 0.35) + seed);
      out.rotZ =
        state.mutatedTiltZ +
        amp * 0.7 * gust * Math.cos(elapsedSec * (0.85 + liveStage * 0.3) + seed * 1.4);
      out.colorDarkenFactor = CURTAIN_DARKEN[liveStage];
      break;
    }
    case 'tv_cabinet': {
      out.primaryEmissiveHex = 0x4b7499;
      const baseSnow = TV_EMISSIVE[liveStage];
      if (baseSnow > 0) {
        const staticNoise =
          0.74 +
          0.26 * Math.sin(elapsedSec * 13.7 + seed) * Math.cos(elapsedSec * 5.3 + seed * 2.1);
        out.primaryEmissiveIntensity = baseSnow * staticNoise;
      }
      out.colorDarkenFactor = MEDIA_DARKEN[liveStage];
      break;
    }
    case 'bookshelf_radio': {
      out.primaryEmissiveHex = 0xa81c18;
      const baseLed = RADIO_EMISSIVE[liveStage];
      if (baseLed > 0) {
        const pulse = 0.7 + 0.3 * Math.sin(elapsedSec * (2.2 + liveStage * 1.1) + seed);
        out.primaryEmissiveIntensity = baseLed * pulse;
      }
      out.colorDarkenFactor = MEDIA_DARKEN[liveStage];
      break;
    }
    case 'mourning_altar': {
      out.primaryEmissiveHex = MOURNING_ALTAR_PRIMARY_HEX[liveStage];
      const candleJitter =
        0.92 +
        0.06 * Math.sin(elapsedSec * (5.3 + liveStage * 1.7) + seed) +
        0.03 * Math.sin(elapsedSec * (11.9 + liveStage * 2.3) + seed * 1.9);
      out.primaryEmissiveIntensity = MOURNING_ALTAR_PRIMARY_EMISSIVE[liveStage] * candleJitter;
      out.secondaryEmissiveHex = 0xd9380a;
      out.secondaryEmissiveIntensity =
        MOURNING_ALTAR_SECONDARY_EMISSIVE[liveStage] *
        (0.88 + 0.12 * Math.sin(elapsedSec * (2.6 + liveStage * 0.9) + seed * 0.6));
      out.colorDarkenFactor = MOURNING_ALTAR_DARKEN[liveStage];
      break;
    }
    case 'funeral_wreath': {
      const amp = FUNERAL_WREATH_SWAY_AMP[liveStage];
      const gust = 0.6 + 0.4 * Math.sin(elapsedSec * (0.8 + liveStage * 0.3) + seed * 0.8);
      out.rotZ =
        state.mutatedTiltZ +
        amp * gust * Math.sin(elapsedSec * (1.35 + liveStage * 0.4) + seed);
      out.colorDarkenFactor = FUNERAL_WREATH_DARKEN[liveStage];
      break;
    }
    case 'costume_rack': {
      const amp = COSTUME_RACK_SWAY_AMP[liveStage];
      const gust = 0.6 + 0.4 * Math.sin(elapsedSec * (0.7 + liveStage * 0.3) + seed * 0.5);
      out.rotX =
        state.mutatedTiltX +
        amp * gust * Math.sin(elapsedSec * (1.25 + liveStage * 0.45) + seed);
      out.rotZ =
        state.mutatedTiltZ +
        amp * 0.75 * gust * Math.cos(elapsedSec * (0.95 + liveStage * 0.35) + seed * 1.3);
      out.colorDarkenFactor = COSTUME_RACK_DARKEN[liveStage];
      break;
    }
    case 'burnt_stove': {
      out.primaryEmissiveHex = 0xd9320a;
      const waveA = Math.sin(elapsedSec * (3.4 + liveStage * 1.5) + seed);
      const waveB = Math.sin(elapsedSec * (8.3 + liveStage * 2.4) + seed * 1.6);
      const flicker = 0.86 + 0.14 * waveA + 0.08 * waveB;
      out.primaryEmissiveIntensity =
        BURNT_STOVE_EMISSIVE[liveStage] * (flicker > 0.35 ? flicker : 0.35);
      out.colorDarkenFactor = BURNT_STOVE_DARKEN[liveStage];
      break;
    }
    case 'burnt_shrine': {
      out.primaryEmissiveHex = 0xd92118;
      const pulse = 0.5 + 0.5 * Math.sin(elapsedSec * (3.0 + liveStage * 2.6) + seed);
      out.primaryEmissiveIntensity = BURNT_SHRINE_EMISSIVE[liveStage] * (0.55 + 0.45 * pulse * pulse);
      out.colorDarkenFactor = BURNT_SHRINE_DARKEN[liveStage];
      break;
    }
    case 'drying_rack': {
      const amp = DRYING_RACK_SWAY_AMP[liveStage];
      const gust = 0.6 + 0.4 * Math.sin(elapsedSec * (0.9 + liveStage * 0.35) + seed * 0.9);
      out.rotX =
        state.mutatedTiltX +
        amp * gust * Math.sin(elapsedSec * (1.45 + liveStage * 0.5) + seed);
      out.rotZ =
        state.mutatedTiltZ +
        amp * 0.8 * gust * Math.cos(elapsedSec * (1.05 + liveStage * 0.4) + seed * 1.2);
      out.colorDarkenFactor = DRYING_RACK_DARKEN[liveStage];
      break;
    }
    case 'master_console': {
      out.primaryEmissiveHex = 0xff1e12;
      out.secondaryEmissiveHex = 0xffb833;
      if (liveStage === 0) {
        const blink = 0.5 + 0.5 * Math.sin(elapsedSec * 2.4 + seed);
        out.primaryEmissiveIntensity = 0.08 + 0.42 * blink * blink;
      } else if (liveStage === 1) {
        const blink = 0.5 + 0.5 * Math.sin(elapsedSec * 5.2 + seed);
        out.primaryEmissiveIntensity = 0.15 + 0.85 * blink * blink;
      } else if (liveStage === 2) {
        const blink = 0.5 + 0.5 * Math.sin(elapsedSec * 10.5 + seed);
        out.primaryEmissiveIntensity = 0.2 + 1.45 * blink * blink;
      } else {
        const strobe = Math.sin(elapsedSec * 23.0 + seed) + Math.sin(elapsedSec * 37.0 + seed * 1.7);
        out.primaryEmissiveIntensity = strobe > 0.15 ? 2.2 : 0.2;
      }
      const amberBase = MASTER_CONSOLE_AMBER_EMISSIVE[liveStage];
      const amberJitter =
        0.9 + 0.1 * Math.sin(elapsedSec * (2.2 + liveStage * 2.4) + seed * 0.8);
      out.secondaryEmissiveIntensity = amberBase * (amberJitter > 0.5 ? amberJitter : 0.5);
      out.colorDarkenFactor = MASTER_CONSOLE_DARKEN[liveStage];
      break;
    }
  }

  return out;
}
