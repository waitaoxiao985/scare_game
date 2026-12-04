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

export const TUTORIAL_STORAGE_KEY = 'xingfuli404.tutorial.v1';

/** Sequential guided steps; 'done' is the terminal state. */
export type TutorialStepId = 'move' | 'inspect' | 'ascend' | 'done';

export interface TutorialState {
  step: TutorialStepId;
}

/** Everything the engine needs to know to advance one step. */
export interface TutorialContext {
  floorNumber: number;
  checkedMeters: number;
  totalMeters: number;
}

export interface TutorialHint {
  step: Exclude<TutorialStepId, 'done'>;
  /** 1-based ordinal shown in the card ("步骤 1/3") */
  stepIndex: number;
  totalSteps: number;
  title: string;
  body: string;
}

export const TUTORIAL_TOTAL_STEPS = 3;

export function createInitialTutorialState(completedBefore: boolean): TutorialState {
  return { step: completedBefore ? 'done' : 'move' };
}

export function isTutorialComplete(state: TutorialState): boolean {
  return state.step === 'done';
}

/**
 * Advances the tutorial one step given the live gameplay context.
 * Each transition is one-way and idempotent — calling it every render is safe.
 */
export function advanceTutorial(state: TutorialState, ctx: TutorialContext): TutorialState {
  if (state.step === 'done') return state;
  if (state.step === 'move' && ctx.checkedMeters >= 1) {
    return { step: 'inspect' };
  }
  if (
    state.step === 'inspect' &&
    ctx.totalMeters > 0 &&
    ctx.checkedMeters >= ctx.totalMeters
  ) {
    return { step: 'ascend' };
  }
  if (state.step === 'ascend' && ctx.floorNumber > 1) {
    return { step: 'done' };
  }
  return state;
}

/** Current prominent guidance card content, or null once the tutorial is done. */
export function getTutorialHint(state: TutorialState): TutorialHint | null {
  switch (state.step) {
    case 'move':
      return {
        step: 'move',
        stepIndex: 1,
        totalSteps: TUTORIAL_TOTAL_STEPS,
        title: '巡楼指引 · 移动与查表',
        body: '用 [W A S D] 移动，按住鼠标拖动环顾四周。沿走廊找到墙上挂着的铁皮电表箱，走近后按 [E] 打开查验。',
      };
    case 'inspect':
      return {
        step: 'inspect',
        stepIndex: 2,
        totalSteps: TUTORIAL_TOTAL_STEPS,
        title: '巡楼指引 · 判定与搜证',
        body: '核对铝盘转速与读数：运转正常就「签字确认」，有异样务必「标记异常」——给异常电表签字＝当场毙命，没有第二次机会。搜遍房间查完本层全部电表——钥匙可能藏在屋里，木衣柜也可按 [E] 避险。',
      };
    case 'ascend':
      return {
        step: 'ascend',
        stepIndex: 3,
        totalSteps: TUTORIAL_TOTAL_STEPS,
        title: '巡楼指引 · 前往楼梯间',
        body: '本层巡检完毕！楼梯间铁门若断电闭锁，先拉合本层配电闸通电，再循绿色「安全出口」灯箱按 [E] 登上 2F。戏腔响起时低头或就近入柜均可避险；进衣柜自动熄灭手电，若怨灵追至柜门外窥探，须按住 [Space] 屏息直至其离开。',
      };
    default:
      return null;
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
  if (step === 'move') {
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
