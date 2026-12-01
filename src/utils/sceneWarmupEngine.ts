/**
 * Pure 3D scene pre-warm stage progression and per-floor physical wetness profiles
 * (zero DOM / WebGL dependencies for deterministic unit testing).
 */

export type SceneWarmupStageId =
  | 'init_renderer'
  | 'bake_textures'
  | 'build_floor'
  | 'precompile_shaders'
  | 'first_frame'
  | 'ready';

export interface SceneWarmupStageSpec {
  id: SceneWarmupStageId;
  percent: number;
  label: string;
}

export const SCENE_WARMUP_STAGES: readonly SceneWarmupStageSpec[] = [
  { id: 'init_renderer', percent: 18, label: '初始化 3D 渲染管线与环境光' },
  { id: 'bake_textures', percent: 42, label: '烘焙 1999 老楼材质与显存贴图' },
  { id: 'build_floor', percent: 68, label: '构筑当前楼层空间与民俗陈设' },
  { id: 'precompile_shaders', percent: 90, label: '预编译怨灵着色器与光影首帧' },
  { id: 'first_frame', percent: 98, label: '校验首帧画面与光照缓存' },
  { id: 'ready', percent: 100, label: '首帧画面就绪 · 进入楼道' },
];

export function getSceneWarmupStage(id: SceneWarmupStageId): SceneWarmupStageSpec {
  const found = SCENE_WARMUP_STAGES.find((s) => s.id === id);
  return found ?? SCENE_WARMUP_STAGES[0];
}

/** Inclusive percentage window on the loading bar. */
export interface WarmupProgressBand {
  min: number;
  max: number;
}

/**
 * The floor builder and the shader pre-compiler both report percentages from the
 * *boot* timeline (42 % → 78 % while building, 83 % → 95 % while compiling), because
 * that is how they were first written. A stairwell hot-swap starts at 0 % however,
 * so those raw numbers make the curtain jump straight to 69 % and then sit still.
 *
 * These pairs describe how to squeeze the raw range into the band that is actually
 * free during a swap, so the phosphor bar tracks real work on every floor.
 */
export const SWAP_FLOOR_BUILD_REMAP = {
  source: { min: 69, max: 78 },
  target: { min: 6, max: 72 },
} as const satisfies { source: WarmupProgressBand; target: WarmupProgressBand };

export const SWAP_SHADER_REMAP = {
  source: { min: 83, max: 95 },
  target: { min: 74, max: 96 },
} as const satisfies { source: WarmupProgressBand; target: WarmupProgressBand };

/**
 * Linearly remaps `percent` from one percentage window into another.
 * Values outside the source window are clamped; the result is rounded and clamped to 0..100.
 */
export function remapProgress(
  percent: number,
  source: WarmupProgressBand,
  target: WarmupProgressBand
): number {
  const srcMin = Math.min(source.min, source.max);
  const srcMax = Math.max(source.min, source.max);
  const span = Math.max(0.0001, srcMax - srcMin);
  const clamped = Math.max(srcMin, Math.min(srcMax, percent));
  const t = (clamped - srcMin) / span;
  const out = target.min + t * (target.max - target.min);
  return Math.round(Math.max(0, Math.min(100, out)));
}

export interface FloorWetnessProfile {
  floorNumber: number;
  /** Overall wetness coverage intensity [0..1] */
  wetness: number;
  /** Noise threshold where standing mirror puddles form (lower = larger puddles) */
  puddleThreshold: number;
  /** Physical porous-stone albedo darkening factor inside standing puddles [0..0.55] */
  darkenStrength: number;
  /** Animated raindrop micro-ripple specular perturbation (strong on 3F & 7F, 0 on dry floors) */
  rippleStrength: number;
}

/**
 * Tailored per-floor realistic world-space dampness & standing water profiles (1F–7F).
 * Replaces fake tiled circular floor blobs with continuous non-repeating seepage & rain puddles.
 */
export function getFloorWetnessProfile(floorNumber: number): FloorWetnessProfile {
  const f = Math.max(1, Math.min(7, Math.round(floorNumber)));
  switch (f) {
    case 1:
      // 1F Entry Hallway: subtle nocturnal dampness near entrance & leaking pipes
      return {
        floorNumber: 1,
        wetness: 0.42,
        puddleThreshold: 0.63,
        darkenStrength: 0.30,
        rippleStrength: 0.0,
      };
    case 2:
      // 2F Damp Basement/Pipe Corridor: slightly wider pipe seepage patches
      return {
        floorNumber: 2,
        wetness: 0.56,
        puddleThreshold: 0.58,
        darkenStrength: 0.34,
        rippleStrength: 0.08,
      };
    case 3:
      // 3F Rainwell Courtyard Veranda: rain-swept stone slabs with active standing rain puddles & ripples
      return {
        floorNumber: 3,
        wetness: 0.84,
        puddleThreshold: 0.47,
        darkenStrength: 0.40,
        rippleStrength: 0.48,
      };
    case 4:
      // 4F Vacant Peeling Floor: dry dusty terrazzo with minimal dark damp seepage
      return {
        floorNumber: 4,
        wetness: 0.28,
        puddleThreshold: 0.69,
        darkenStrength: 0.24,
        rippleStrength: 0.0,
      };
    case 5:
      // 5F Mourning Hall: cold clammy terrazzo with restrained dark condensation pools
      return {
        floorNumber: 5,
        wetness: 0.36,
        puddleThreshold: 0.66,
        darkenStrength: 0.28,
        rippleStrength: 0.0,
      };
    case 6:
      // 6F Burnt 404 Floor: mostly dry scorched floor with faint soot-damp patches
      return {
        floorNumber: 6,
        wetness: 0.24,
        puddleThreshold: 0.71,
        darkenStrength: 0.25,
        rippleStrength: 0.0,
      };
    default:
      // 7F Open Stormy Rooftop: drenched concrete deck with broad rainwater sheets & rain ripples
      return {
        floorNumber: 7,
        wetness: 0.94,
        puddleThreshold: 0.41,
        darkenStrength: 0.44,
        rippleStrength: 0.68,
      };
  }
}
