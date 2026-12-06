/**
 * First-patrol step-by-step tutorial engine for《幸福里 404：夜间抄表守则》.
 *
 * A tiny pure state machine + localStorage persistence: first-time players get a
 * prominent sequential objective card while patrolling 1F (inspect a meter → clear
 * the whole floor → head upstairs); veteran players never see it again.
 *
 * The engine holds no React or DOM dependencies so it stays unit-testable.
 */

import type { CompiledFloorData } from './buildingLayouts';

export const TUTORIAL_STORAGE_KEY = 'xingfuli404.tutorial.v2';
export const TUTORIAL_STATE_STORAGE_KEY = 'xingfuli404.tutorial.state.v2';

/** Sequential guided steps; 'done' is the terminal state. */
export type TutorialStepId =
  | 'basics'
  | 'inspect_meter'
  | 'judge_meter'
  | 'breaker'
  | 'ghost_rules'
  | 'fire_door'
  | 'ascend'
  | 'done';

export interface TutorialState {
  step: TutorialStepId;
  checkedMeterIds: string[];
  flaggedMeterIds: string[];
  signedMeterIds: string[];
  openedMeterIds: string[];
  visitedZoneIds: string[];
  practicedActions: string[];
}

/** Everything the engine needs to know to advance one step. */
export interface TutorialContext {
  floorNumber: number;
  checkedMeters: number;
  totalMeters: number;
  checkedMeterIds?: readonly string[];
  flaggedMeterIds?: readonly string[];
  openedMeterId?: string | null;
  floorNarrative?: string | null;
  zoneId?: string | null;
  powerRestored?: boolean;
  /** 当前楼层是否有配电闸；1F 序章教学没有闸，应直接跳过 breaker 步。 */
  hasBreaker?: boolean;
  stairDoorOpened?: boolean;
  usedFlashlight?: boolean;
  usedSprint?: boolean;
  usedStomp?: boolean;
  usedCrosshairSettings?: boolean;
  ghostEncountered?: boolean;
  redLightSeen?: boolean;
  x?: number;
  z?: number;
}

export interface TutorialHint {
  step: Exclude<TutorialStepId, 'done'>;
  /** 1-based ordinal shown in the card ("步骤 1/3") */
  stepIndex: number;
  totalSteps: number;
  title: string;
  body: string;
  zoneId: string;
  waypointLabel: string;
  waypointKey?: string;
}

export const TUTORIAL_TOTAL_STEPS = 7;

const TUTORIAL_STORAGE_VERSION = 2;

interface PersistedTutorialState extends TutorialState {
  version: number;
}

export function createInitialTutorialState(completedBefore: boolean): TutorialState {
  return {
    step: completedBefore ? 'done' : 'basics',
    checkedMeterIds: [],
    flaggedMeterIds: [],
    signedMeterIds: [],
    openedMeterIds: [],
    visitedZoneIds: [],
    practicedActions: [],
  };
}

export function isTutorialComplete(state: TutorialState): boolean {
  return state.step === 'done';
}

function uniqueAppend(values: readonly string[], next: string | null | undefined): string[] {
  if (!next || values.includes(next)) return [...values];
  return [...values, next];
}

function rememberList(
  state: TutorialState,
  key: 'checkedMeterIds' | 'flaggedMeterIds' | 'signedMeterIds' | 'openedMeterIds' | 'visitedZoneIds' | 'practicedActions',
  values: readonly (string | null | undefined)[]
): string[] {
  let result = [...state[key]];
  for (const value of values) result = uniqueAppend(result, value);
  return result;
}

function recordContext(state: TutorialState, ctx: TutorialContext): TutorialState {
  return {
    ...state,
    checkedMeterIds: rememberList(state, 'checkedMeterIds', ctx.checkedMeterIds ?? []),
    flaggedMeterIds: rememberList(state, 'flaggedMeterIds', ctx.flaggedMeterIds ?? []),
    openedMeterIds: rememberList(state, 'openedMeterIds', [ctx.openedMeterId]),
    visitedZoneIds: rememberList(state, 'visitedZoneIds', [ctx.zoneId]),
    practicedActions: rememberList(state, 'practicedActions', [
      ctx.usedFlashlight ? 'flashlight' : null,
      ctx.usedSprint ? 'sprint' : null,
      ctx.usedStomp ? 'stomp' : null,
      ctx.usedCrosshairSettings ? 'crosshair-settings' : null,
    ]),
  };
}

export function evaluateTutorialZone(
  state: TutorialState,
  floor1: CompiledFloorData,
  ctx: TutorialContext
): { zoneId: string; distanceM: number } | null {
  if (state.step === 'done' || ctx.floorNumber !== 1) return null;
  const stepZoneByStage: Record<Exclude<TutorialStepId, 'done'>, string> = {
    basics: 'zone-basics',
    inspect_meter: 'zone-meter',
    judge_meter: 'zone-meter',
    breaker: 'zone-breaker',
    ghost_rules: 'zone-ghost',
    fire_door: 'zone-fire-door',
    ascend: 'zone-stairs',
  };
  const target =
    state.step === 'basics'
      ? { x: floor1.spawn.x, z: floor1.spawn.z }
      : state.step === 'inspect_meter' || state.step === 'judge_meter'
        ? (floor1.meters.find((meter) => meter.id === 'meter-1f-foyer') ?? floor1.meters[0])
        : state.step === 'breaker' && floor1.breaker
          ? floor1.breaker
          : state.step === 'breaker'
            ? floor1.meters[0]
          : state.step === 'ghost_rules'
            ? floor1.wardrobes[0]
            : { x: floor1.stairExit.x, z: floor1.stairExit.z };
  if (!target) return null;
  const dx = ctx.x ?? target.x;
  const dz = ctx.z ?? target.z;
  return {
    zoneId: stepZoneByStage[state.step],
    distanceM: Math.hypot(dx - target.x, dz - target.z),
  };
}

/**
 * Advances the tutorial one step given the live gameplay context.
 * Each transition is one-way and idempotent — calling it every render is safe.
 */
export function advanceTutorial(state: TutorialState, ctx: TutorialContext): TutorialState {
  if (state.step === 'done') return state;
  const nextBase = recordContext(state, ctx);
  let step: TutorialStepId = state.step;
  const signed = rememberList(
    nextBase,
    'signedMeterIds',
    (ctx.checkedMeterIds ?? []).filter((id) => !nextBase.flaggedMeterIds.includes(id))
  );

  if (step === 'basics' && (ctx.openedMeterId || nextBase.openedMeterIds.length > 0)) {
    step = 'inspect_meter';
  } else if (
    step === 'inspect_meter' &&
    (nextBase.checkedMeterIds.length > 0 || ctx.checkedMeters >= 1)
  ) {
    step = 'judge_meter';
  } else if (
    step === 'judge_meter' &&
    (nextBase.signedMeterIds.length > 0 || nextBase.flaggedMeterIds.length > 0)
  ) {
    step = 'breaker';
  } else if (
    step === 'breaker' &&
    (ctx.hasBreaker === false || ctx.powerRestored || ctx.totalMeters === 0)
  ) {
    step = 'ghost_rules';
  } else if (
    step === 'ghost_rules' &&
    (ctx.ghostEncountered || ctx.redLightSeen)
  ) {
    step = 'fire_door';
  } else if (step === 'fire_door' && ctx.stairDoorOpened) {
    step = 'ascend';
  } else if (step === 'ascend' && ctx.floorNumber > 1) {
    step = 'done';
  }
  return { ...nextBase, signedMeterIds: signed, step };
}

/** Current prominent guidance card content, or null once the tutorial is done. */
export function getTutorialHint(state: TutorialState): TutorialHint | null {
  switch (state.step) {
    case 'basics':
      return {
        step: 'basics',
        stepIndex: 1,
        totalSteps: TUTORIAL_TOTAL_STEPS,
        title: '查门厅电表',
        body: 'WASD 移动 · [F] 手电 · 对准电表箱按 [E] 打开',
        zoneId: 'zone-basics',
        waypointLabel: '门厅第一块铁皮表箱',
        waypointKey: 'E',
      };
    case 'inspect_meter':
      return {
        step: 'inspect_meter',
        stepIndex: 2,
        totalSteps: TUTORIAL_TOTAL_STEPS,
        title: '核对铝盘读数',
        body: '正常正转按 [E] 签字 · 倒转/狂转/火花按 [Q] 拒签',
        zoneId: 'zone-meter',
        waypointLabel: '门厅第一块铁皮表箱',
        waypointKey: 'E / Q',
      };
    case 'judge_meter':
      return {
        step: 'judge_meter',
        stepIndex: 3,
        totalSteps: TUTORIAL_TOTAL_STEPS,
        title: '签字或拒签',
        body: '异常表绝不能签字，按 [Q] 标记拒签',
        zoneId: 'zone-meter',
        waypointLabel: '复核当前表箱判断',
        waypointKey: 'Q',
      };
    case 'breaker':
      return {
        step: 'breaker',
        stepIndex: 4,
        totalSteps: TUTORIAL_TOTAL_STEPS,
        title: '查完本层电表',
        body: '查完所有电表并拉合配电闸 · 随时按 [Tab] 看夹板',
        zoneId: 'zone-breaker',
        waypointLabel: '配电闸 / 本层剩余电表',
        waypointKey: 'E',
      };
    case 'ghost_rules':
      return {
        step: 'ghost_rules',
        stepIndex: 5,
        totalSteps: TUTORIAL_TOTAL_STEPS,
        title: '躲避楼道异象',
        body: '遇红灯 [F] 关灯站定 · 遇追捕按 [E] 躲柜并按住 [Space]',
        zoneId: 'zone-ghost',
        waypointLabel: '就近木柜 / 安全站位',
        waypointKey: 'E / Space',
      };
    case 'fire_door':
      return {
        step: 'fire_door',
        stepIndex: 6,
        totalSteps: TUTORIAL_TOTAL_STEPS,
        title: '推开防火门',
        body: '循绿牌走近防火门按 [E] 推开进入楼梯间',
        zoneId: 'zone-fire-door',
        waypointLabel: '安全出口 · 2F 楼梯',
        waypointKey: 'E',
      };
    case 'ascend':
      return {
        step: 'ascend',
        stepIndex: 7,
        totalSteps: TUTORIAL_TOTAL_STEPS,
        title: '上 2F',
        body: '在楼梯间按 [E] 上 2F 继续巡楼',
        zoneId: 'zone-stairs',
        waypointLabel: '楼梯间 · 登 2F',
        waypointKey: 'E',
      };
    default:
      return null;
  }
}

export function saveTutorialState(
  state: TutorialState,
  storage?: Pick<Storage, 'setItem'>
): void {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    store?.setItem(
      TUTORIAL_STATE_STORAGE_KEY,
      JSON.stringify({ version: TUTORIAL_STORAGE_VERSION, ...state })
    );
  } catch {
    // Ignore private-mode storage quota failures
  }
}

export function loadTutorialState(storage?: Pick<Storage, 'getItem'>): TutorialState {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    const raw = store?.getItem(TUTORIAL_STATE_STORAGE_KEY);
    if (!raw) return createInitialTutorialState(loadTutorialCompleted(storage));
    const parsed = JSON.parse(raw) as Partial<PersistedTutorialState>;
    if (parsed.version !== TUTORIAL_STORAGE_VERSION || !parsed.step) {
      return createInitialTutorialState(false);
    }
    return {
      step: parsed.step,
      checkedMeterIds: Array.isArray(parsed.checkedMeterIds) ? parsed.checkedMeterIds : [],
      flaggedMeterIds: Array.isArray(parsed.flaggedMeterIds) ? parsed.flaggedMeterIds : [],
      signedMeterIds: Array.isArray(parsed.signedMeterIds) ? parsed.signedMeterIds : [],
      openedMeterIds: Array.isArray(parsed.openedMeterIds) ? parsed.openedMeterIds : [],
      visitedZoneIds: Array.isArray(parsed.visitedZoneIds) ? parsed.visitedZoneIds : [],
      practicedActions: Array.isArray(parsed.practicedActions) ? parsed.practicedActions : [],
    };
  } catch {
    return createInitialTutorialState(false);
  }
}

export function clearTutorialState(storage?: Pick<Storage, 'removeItem'>): void {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    store?.removeItem(TUTORIAL_STATE_STORAGE_KEY);
    store?.removeItem(TUTORIAL_STORAGE_KEY);
  } catch {
    // Ignore private-mode storage quota failures
  }
}

export function loadTutorialCompleted(storage?: Pick<Storage, 'getItem'>): boolean {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    if (!store) return false;
    return store.getItem(TUTORIAL_STORAGE_KEY) === 'done';
  } catch {
    return false;
  }
}

export function saveTutorialCompleted(storage?: Pick<Storage, 'setItem'>): void {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    store?.setItem(TUTORIAL_STORAGE_KEY, 'done');
  } catch {
    // Ignore private-mode storage quota failures
  }
}

export function getTutorialWaypoint(
  state: TutorialState,
  floor1: CompiledFloorData,
  powerRestored: boolean
): FirstFloorWaypoint | null {
  const hint = getTutorialHint(state);
  if (!hint) return null;
  if (state.step === 'basics' || state.step === 'inspect_meter' || state.step === 'judge_meter') {
    const meter = floor1.meters.find((entry) => entry.id === 'meter-1f-foyer') ?? floor1.meters[0];
    if (!meter) return null;
    return {
      x: meter.interactX,
      y: meter.y,
      z: meter.interactZ,
      label: hint.waypointLabel,
      keyHint: hint.waypointKey,
    };
  }
  if (state.step === 'breaker' && floor1.breaker && !powerRestored) {
    return {
      x: floor1.breaker.interactX,
      y: floor1.breaker.y,
      z: floor1.breaker.interactZ,
      label: hint.waypointLabel,
      keyHint: hint.waypointKey,
    };
  }
  if (state.step === 'ghost_rules' && floor1.wardrobes[0]) {
    const wardrobe = floor1.wardrobes[0];
    return {
      x: wardrobe.interactX,
      y: 1.4,
      z: wardrobe.interactZ,
      label: hint.waypointLabel,
      keyHint: hint.waypointKey,
    };
  }
  return {
    x: floor1.stairExit.x,
    y: 1.6,
    z: floor1.stairExit.z,
    label: hint.waypointLabel,
    keyHint: hint.waypointKey,
  };
}

export interface FirstFloorWaypoint {
  x: number;
  y: number;
  z: number;
  label: string;
  keyHint?: string;
}

/**
 * 1F 首轮巡检路标：
 * - step === 'move' 且首表 meter-1f-foyer 未查时指向其交互点
 * - step === 'ascend' 时未拉闸指向本层配电闸，否则指向 1F 楼梯间出口
 * - 其余步骤返回 null
 */
export function getFirstFloorWaypoint(
  step: TutorialStepId,
  floor1: CompiledFloorData,
  checkedMeterIds: readonly string[],
  powerRestored: boolean
): FirstFloorWaypoint | null {
  if (step === 'basics' || step === 'inspect_meter' || step === 'judge_meter') {
    if (checkedMeterIds.includes('meter-1f-foyer')) return null;
    const foyerMeter =
      floor1.meters.find((m) => m.id === 'meter-1f-foyer') ?? floor1.meters[0] ?? null;
    if (!foyerMeter) return null;
    return {
      x: foyerMeter.interactX,
      y: foyerMeter.y,
      z: foyerMeter.interactZ,
      label: foyerMeter.label,
      keyHint: 'E',
    };
  }

  if (step === 'ascend') {
    if (floor1.breaker && !powerRestored) {
      return {
        x: floor1.breaker.interactX,
        y: floor1.breaker.y,
        z: floor1.breaker.interactZ,
        label: floor1.breaker.label,
        keyHint: 'E',
      };
    }
    return {
      x: floor1.stairExit.x,
      y: 1.6,
      z: floor1.stairExit.z,
      label: floor1.stairExit.label,
      keyHint: 'E',
    };
  }

  return null;
}
