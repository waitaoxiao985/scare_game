/**
 * 游戏状态中心（Game Store）
 * ------------------------------------------------------------------
 * 每 200ms 的游戏心跳此前直接调用 React setState，导致 2900 行的
 * CorridorPreview 整体重渲染。这里把可变的引擎状态搬进一个外部 store：
 *
 *  - 引擎（stepRuleTaboo / advanceAcuteStress / drainBattery /
 *    advanceCardiacOverload …）只读写 store 的普通字段，不碰 React；
 *  - HUD 用 selector 订阅自己需要的那一小片数据，
 *    取整后数值不变时不会触发重渲染；
 *  - document.body.dataset 镜像改为「值变化才写对应键」。
 *
 * 本文件不依赖 React，方便在 node:test 下直接验证。
 * 与 React 对接的 hook 见 src/hooks/useGameStore.ts。
 */

import type { HeartbeatState } from './heartbeatEngine';
import type { HallucinationEffect } from './hallucinationEngine';
import type { ActiveRuleTaboo } from './ruleEngine';
import type { WalkieView } from './walkieTalkieEngine';
import type { GhostBehaviorMode } from './ghostEngine';
import type { ActiveHorrorTriggerState } from '../components/Corridor3DScene';

export interface GameStoreState {
  // ===== 心电 / 压力（200ms 逻辑步驱动）=====
  acuteStress: number;
  ghostGazeIntensity: number;
  ghostDistance: number;
  /** 对视强度，2 位小数取整（HUD 只在跨过阈值时提示） */
  ghostGazeLevel: number;
  heartbeat: HeartbeatState;
  cardiacOverloadSec: number;
  isCalmingBreath: boolean;
  darknessSec: number;
  /** 走廊滞留秒数（原来的 1s 定时器累加） */
  corridorDwellSec: number;
  lastHeartbeatAt: number;
  beatFlashActive: boolean;

  // ===== 手电电量 =====
  batteryPercent: number;
  lowBatFlickerPulse: boolean;

  // ===== 全屏频闪（rAF 驱动，不进 React state）=====
  /** 跺脚光晕 0..1，按 0.01 量化 */
  stompFlash: number;

  // ===== 玩家位姿 / 体力（3D 场景 10Hz telemetry）=====
  playerPitch: number;
  playerX: number;
  playerZ: number;
  isStationary: boolean;
  isSprinting: boolean;
  sprintStamina: number;

  // ===== 氛围 / 事件 =====
  activeTaboo: ActiveRuleTaboo | null;
  activeTrigger: ActiveHorrorTriggerState | null;
  activeHallucination: HallucinationEffect | null;
  encounterCount: number;
  footstepCount: number;
  lastFootstep: string | null;
  ghostMode: GhostBehaviorMode;
  /** 柜内屏息状态 */
  isHoldingBreath: boolean;
  /** 柜内屏息余量 0..1（按 0.05 量化，避免微抖触发重渲染） */
  breathStamina: number;

  // ===== 邻近交互目标 =====
  nearbyMeterId: string | null;
  nearbyInteractiveDoorId: string | null;
  nearbyDoorSuffix: string | null;
  nearbyKeyId: string | null;
  nearbyBreaker: boolean;
  nearbyWardrobeId: string | null;
  nearbyPickupId: string | null;
  hoveredPickupId: string | null;
  nearbyNoteId: string | null;
  hidingWardrobeId: string | null;

  // ===== 楼层 / 位置 =====
  floorNumber: number;
  locationLabel: string;
  locationRoomKey: string | null;
  isAtStairwell: boolean;

  // ===== 所长对讲机 =====
  /** 只在离散事件（开始一句 / 弹出选项 / 收线）时替换；null = 没在通话 */
  walkieView: WalkieView | null;
}

export const INITIAL_HEARTBEAT_FALLBACK: HeartbeatState = {
  tension: 0,
  bpm: 58,
  intervalMs: 1034,
  lubDubGapMs: 240,
  volume: 0.14,
  level: 'calm',
  label: '平稳',
  isCriticalOverload: false,
};

export interface GameStoreInitialState {
  acuteStress?: number;
  ghostGazeIntensity?: number;
  ghostDistance?: number;
  heartbeat?: HeartbeatState;
  cardiacOverloadSec?: number;
  darknessSec?: number;
  corridorDwellSec?: number;
  batteryPercent?: number;
  floorNumber?: number;
  locationLabel?: string;
  isAtStairwell?: boolean;
  activeTaboo?: ActiveRuleTaboo | null;
  lastHeartbeatAt?: number;
  ghostMode?: GhostBehaviorMode;
  isHoldingBreath?: boolean;
  breathStamina?: number;
}

/** 将屏息余量钳制至 0..1 并按 0.05 步长量化，消除微抖重渲染。 */
export function quantizeBreathStamina(value: number): number {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 1));
  return Number((Math.round(clamped * 20) / 20).toFixed(2));
}

/** 由 CorridorPreview 的 URL 参数 / 楼层编译结果构造初始状态。 */
export function createInitialGameState(init: GameStoreInitialState = {}): GameStoreState {
  return {
    acuteStress: init.acuteStress ?? 0,
    ghostGazeIntensity: init.ghostGazeIntensity ?? 0,
    ghostDistance: init.ghostDistance ?? Infinity,
    ghostGazeLevel: 0,
    heartbeat: init.heartbeat ?? INITIAL_HEARTBEAT_FALLBACK,
    cardiacOverloadSec: init.cardiacOverloadSec ?? 0,
    isCalmingBreath: false,
    darknessSec: init.darknessSec ?? 0,
    corridorDwellSec: init.corridorDwellSec ?? 0,
    lastHeartbeatAt: init.lastHeartbeatAt ?? 0,
    beatFlashActive: false,

    batteryPercent: init.batteryPercent ?? 100,
    lowBatFlickerPulse: false,
    stompFlash: 0,

    playerPitch: 0,
    playerX: 0,
    playerZ: 0,
    isStationary: true,
    isSprinting: false,
    sprintStamina: 100,

    activeTaboo: init.activeTaboo ?? null,
    activeTrigger: null,
    activeHallucination: null,
    encounterCount: 0,
    footstepCount: 0,
    lastFootstep: null,
    ghostMode: init.ghostMode ?? 'hidden',
    isHoldingBreath: init.isHoldingBreath ?? false,
    breathStamina: quantizeBreathStamina(init.breathStamina ?? 1),

    nearbyMeterId: null,
    nearbyInteractiveDoorId: null,
    nearbyDoorSuffix: null,
    nearbyKeyId: null,
    nearbyBreaker: false,
    nearbyWardrobeId: null,
    nearbyPickupId: null,
    hoveredPickupId: null,
    nearbyNoteId: null,
    hidingWardrobeId: null,

    floorNumber: init.floorNumber ?? 1,
    locationLabel: init.locationLabel ?? '',
    locationRoomKey: null,
    isAtStairwell: init.isAtStairwell ?? false,

    walkieView: null,
  };
}

export type GameStatePatch =
  | Partial<GameStoreState>
  | ((state: GameStoreState) => Partial<GameStoreState>);

export type EqualityFn<T> = (a: T, b: T) => boolean;

export interface GameStore {
  getState(): GameStoreState;
  /** 合并式写入；若所有键与旧值相同则不通知订阅者。 */
  setState(patch: GameStatePatch): void;
  /** 粗粒度订阅（HUD 之外很少用）。 */
  subscribe(listener: () => void): () => void;
  /**
   * 细粒度订阅：只有 selector 结果按 isEqual 变化时才回调。
   * 这是 HUD 子组件「只在显示值变化时更新」的基础。
   */
  subscribeSelector<T>(
    selector: (state: GameStoreState) => T,
    listener: () => void,
    isEqual?: EqualityFn<T>
  ): () => void;
}

function isEmptyPatch(patch: Partial<GameStoreState>): boolean {
  for (const _key in patch) return false;
  return true;
}

/**
 * 判断合并后的 state 是否与旧 state 完全一致（浅比较 patch 内的键）。
 * 用于「写同值不通知」，避免 dataset 镜像与 HUD 做无用功。
 */
function patchChangesState(
  prev: GameStoreState,
  patch: Partial<GameStoreState>
): boolean {
  for (const key in patch) {
    const k = key as keyof GameStoreState;
    if (!Object.is(prev[k], patch[k])) return true;
  }
  return false;
}

export function createGameStore(initial: GameStoreInitialState = {}): GameStore {
  let state = createInitialGameState(initial);
  const listeners = new Set<() => void>();

  const notify = () => {
    // 复制一份，允许回调中退订
    for (const listener of Array.from(listeners)) listener();
  };

  return {
    getState: () => state,

    setState(patch) {
      const raw = typeof patch === 'function' ? patch(state) : patch;
      if (isEmptyPatch(raw)) return;
      const resolved =
        raw.breathStamina !== undefined
          ? { ...raw, breathStamina: quantizeBreathStamina(raw.breathStamina) }
          : raw;
      if (!patchChangesState(state, resolved)) return;
      state = { ...state, ...resolved };
      notify();
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    subscribeSelector(selector, listener, isEqual = Object.is) {
      let current = selector(state);
      return this.subscribe(() => {
        const next = selector(state);
        if (isEqual(current, next)) return;
        current = next;
        listener();
      });
    },
  };
}

// =====================================================================
// 常用 selector —— HUD 只订阅这些切片
// =====================================================================

export const selectBpm = (s: GameStoreState): number => s.heartbeat.bpm;
export const selectHeartbeatLevel = (s: GameStoreState): HeartbeatState['level'] =>
  s.heartbeat.level;
export const selectHeartbeatTension = (s: GameStoreState): number => s.heartbeat.tension;
export const selectHeartbeatLabel = (s: GameStoreState): string => s.heartbeat.label;
export const selectIsCriticalOverload = (s: GameStoreState): boolean =>
  s.heartbeat.isCriticalOverload;

/** 电量取整：1.85%/s 的连续下降只在跨过整数百分比时才让 HUD 重渲染。 */
export const selectBatteryPercentRounded = (s: GameStoreState): number =>
  Math.round(s.batteryPercent);

/** 暗处滞留秒：取整后变化才更新。 */
export const selectDarknessSecFloored = (s: GameStoreState): number =>
  Math.floor(s.darknessSec);

/** 过载倒计时 0.1s 精度（警示条已经有 150ms 过渡，够用）。 */
export const selectCardiacOverloadTenths = (s: GameStoreState): number =>
  Math.round(s.cardiacOverloadSec * 10) / 10;

/** 对视提示：只有跨过 0.24 阈值才切换显示。 */
export const selectGazeWarning = (s: GameStoreState): boolean => s.ghostGazeLevel > 0.24;

/** 停步缓气提示。 */
export const selectIsCalmingBreath = (s: GameStoreState): boolean => s.isCalmingBreath;

/**
 * 心跳张力条宽度（百分比整数）。
 * 与原来的 Math.round(tension * 100) 完全等价，因此不会产生视觉差异。
 */
export const selectTensionPercent = (s: GameStoreState): number =>
  Math.round(s.heartbeat.tension * 100);

export const selectSprintStamina = (s: GameStoreState): number => s.sprintStamina;
export const selectIsSprinting = (s: GameStoreState): boolean => s.isSprinting;
export const selectEncounterCount = (s: GameStoreState): number => s.encounterCount;
/** 对讲机字幕视图：对象只在离散事件时更换，HudWalkieTalkie 按引用比较即可 */
export const selectWalkieView = (s: GameStoreState): WalkieView | null => s.walkieView;

export type WardrobeStealthView = {
  isHiding: boolean;
  hidingWardrobeId: string | null;
  ghostMode: GhostBehaviorMode;
  isGhostPursuing: boolean;
  isGhostStalkingWardrobe: boolean;
  isHoldingBreath: boolean;
  /** 0..1 按 0.05 量化 */
  breathStamina: number;
};

/** 柜内隐蔽与屏息切片（配合 shallowEqual 订阅，数值微抖不触发重渲染） */
export const selectWardrobeStealthView = (s: GameStoreState): WardrobeStealthView => ({
  isHiding: s.hidingWardrobeId !== null,
  hidingWardrobeId: s.hidingWardrobeId,
  ghostMode: s.ghostMode,
  isGhostPursuing: s.ghostMode === 'pursuing',
  isGhostStalkingWardrobe: s.ghostMode === 'wardrobe_stalk',
  isHoldingBreath: s.isHoldingBreath,
  breathStamina: quantizeBreathStamina(s.breathStamina),
});

export function shallowEqual<T extends Record<string, unknown>>(a: T, b: T): boolean {
  if (Object.is(a, b)) return true;
  if (!a || !b) return false;
  const aKeys = Object.keys(a);
  if (aKeys.length !== Object.keys(b).length) return false;
  for (const key of aKeys) {
    if (!Object.is(a[key], b[key])) return false;
  }
  return true;
}

/** 元组比较：HUD 订阅 (a, b) 这类组合切片时用。 */
export function tupleEqual<T extends readonly unknown[]>(a: T, b: T): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (!Object.is(a[i], b[i])) return false;
  }
  return true;
}

// =====================================================================
// dataset 镜像（值变化才写对应键）
// =====================================================================

export type DatasetTarget = Record<string, string | undefined>;

/**
 * 游戏内 dataset 投影。
 *
 * 兼容性说明（scripts/verify-*.mjs 与截图脚本会读取，禁止改键名/格式）：
 *   - heartbeatBpm / heartbeatVolume / heartbeatLevel / cardiacOverloadSec
 *       ← scripts/verify-fixes.mjs（心率过载相关断言）
 *   - battery / lowBatteryWarning / lowBatteryAudioCount
 *       ← 低电验证脚本
 *   - horrorTrigger / ghostMode / ghostGaze / darknessSec / hallucination
 *       ← 触发器与视幻验证
 *   - floor / location / metersChecked / nearbyMeter / nearbyDoor / nearbyKey /
 *     nearbyBreaker / nearbyWardrobe / hidingWardrobe / openDoors /
 *     keysCollected / powerRestored / batteriesCollected / nearbyPickup /
 *     hoveredPickup
 *       ← 交互与楼层验证（scripts/shot*.mjs、verify-intro-prewarm.mjs）
 *   - lastFootstep / footstepCount ← 脚步验证
 */
export function collectGameplayDataset(state: GameStoreState): Record<string, string> {
  const hb = state.heartbeat;
  return {
    // ---- 心电（scripts: verify-fixes.mjs）----
    heartbeatBpm: String(hb.bpm),
    heartbeatVolume: hb.volume.toFixed(2),
    heartbeatLevel: hb.level,
    cardiacOverloadSec: state.cardiacOverloadSec.toFixed(2),
    horrorTrigger: state.activeTrigger ? state.activeTrigger.event.id : 'idle',
    ghostMode: state.ghostMode,
    ghostGaze: state.ghostGazeIntensity.toFixed(2),

    // ---- 电量（scripts: 低电验证）----
    battery: String(Math.round(state.batteryPercent)),
    lowBatteryWarning: state.lowBatFlickerPulse ? 'active' : 'idle',

    // ---- 暗处 / 视幻 ----
    darknessSec: String(Math.floor(state.darknessSec)),
    hallucination: state.activeHallucination ? state.activeHallucination.id : 'none',

    // ---- 楼层与交互（scripts: shot*.mjs / verify-intro-prewarm.mjs）----
    floor: String(state.floorNumber),
    location: state.locationLabel,
    nearbyMeter: state.nearbyMeterId ?? 'none',
    nearbyDoor: state.nearbyInteractiveDoorId ?? 'none',
    nearbyKey: state.nearbyKeyId ?? 'none',
    nearbyBreaker: state.nearbyBreaker ? 'yes' : 'no',
    nearbyWardrobe: state.nearbyWardrobeId ?? 'none',
    hidingWardrobe: state.hidingWardrobeId ?? 'none',
    nearbyPickup: state.nearbyPickupId ?? 'none',
    hoveredPickup: state.hoveredPickupId ?? 'none',

    // ---- 脚步 ----
    lastFootstep: state.lastFootstep ?? 'none',
    footstepCount: String(state.footstepCount),
  };
}

/**
 * 把 store 投影写进 dataset，但**只写发生变化的键**。
 * 旧的实现是一个 useEffect 依赖 20 个 state，batteryPercent 连续变化时反复整体重写。
 */
export function createDatasetMirror(
  getState: () => GameStoreState,
  target: DatasetTarget,
  project: (state: GameStoreState) => Record<string, string> = collectGameplayDataset
): { sync: () => void; dispose: () => void } {
  let last: Record<string, string> = {};
  let disposed = false;

  return {
    sync() {
      if (disposed) return;
      const next = project(getState());
      for (const key in next) {
        if (last[key] === next[key]) continue;
        // 与现值再比一次，避免被其他写入者覆盖后被无谓重置
        if (target[key] !== next[key]) target[key] = next[key];
      }
      // 清理本次投影里不存在的旧键
      for (const key in last) {
        if (!(key in next)) {
          delete target[key];
          delete last[key];
        }
      }
      last = next;
    },
    dispose() {
      disposed = true;
      last = {};
    },
  };
}
