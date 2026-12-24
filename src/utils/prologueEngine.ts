/**
 * 老周 6F 失联之夜序章引擎（Prologue Engine）
 * ------------------------------------------------------------------
 * 纯 TypeScript、零 React / DOM 依赖，可直接在 node:test 下验证：
 *  - 入口分流（URL 参数 & 本地持久化标记）
 *  - 5 步线性序章状态机（含 404 开门触发怨灵追捕与柜前嗅探）
 *  - 水表室正常表 / 603 狂转表防呆纠偏
 *  - 老周口语指引与 3D 路标点位 + 纯数学 3D→2D 视口投影
 */

import type { CompiledFloorData } from './buildingLayouts';
import type { GhostBehaviorMode } from './ghostEngine';

export const PROLOGUE_STORAGE_KEY = 'xingfuli404.prologue.v2';

/** 6F 老周留宿间 [3,6] 出生位姿（朝南面向留宿间门口） */
export const PROLOGUE_SPAWN = { x: -6.4, z: 3.2, yaw: Math.PI } as const;

/** 序章初始保持敞开的门（老周留宿间门） */
export const PROLOGUE_INITIAL_OPEN_DOORS: readonly string[] = ['door-6f-zhou'];

/** 序章期间锁闭的干扰房间门，聚焦主线动线 */
export const PROLOGUE_LOCKED_DISTRACTION_DOORS: readonly string[] = ['door-6f-601'];

/** 打开 404 铁门瞬间怨灵在西廊 [3,3] 现身追捕的坐标 */
export const PROLOGUE_GHOST_PURSUIT_SPAWN = { x: -6.4, z: -6.4 } as const;

export type PrologueStepId =
  | 'wake_briefing'
  | 'water_normal'
  | 'fire_anomaly_key'
  | 'unlock_404_hide'
  | 'inspect_404_climax'
  | 'climax'
  | 'completed';

export interface PrologueState {
  step: PrologueStepId;
  movedOrLit: boolean;
  clipboardSeen: boolean;
  waterDoorOpened: boolean;
  waterMeterChecked: boolean;
  breakerPulled: boolean;
  fireDoorOpened: boolean;
  fireMeterChecked: boolean;
  key404Collected: boolean;
  door404Opened: boolean;
  pursuitGhostSpawned: boolean;
  /** 404 开门后是否已至少目击过一次怨灵进入追捕/现身态 */
  pursuitGhostActiveOnce: boolean;
  /** 怨灵追逐结束后退回 hidden，而玩家尚未完成铁柜屏息教学（用于提示与防卡关重召） */
  pursuitGhostMissed: boolean;
  hidInCorridorWardrobe: boolean;
  hidingInCorridorWardrobe: boolean;
  witnessedWardrobeStalk: boolean;
  survivedWardrobeStalk: boolean;
  /** 仅在打开 door-6f-404 或铁柜重召触发追捕怨灵的当帧为 true */
  shouldSpawnPursuitGhost: boolean;
  /** 仅在玩家躲进任意 6F 衣柜且女鬼已隐去时，通知场景立即将女鬼重召至该柜前进入 wardrobe_stalk */
  shouldRespawnWardrobeStalkGhost: boolean;
  /** 内部防抖标记：本次躲柜已发出过重召请求，待女鬼现身或玩家出柜后清零 */
  wardrobeRespawnPending: boolean;
}

export interface PrologueAdvanceContext {
  /** 第 1 步：玩家移动过或开关过手电 */
  movedOrToggledFlashlight?: boolean;
  /** 第 1 步：玩家翻看过夹板守则 */
  clipboardSeen?: boolean;
  /** 当前处于打开状态的门 ID 集合 */
  openDoorIds?: ReadonlySet<string> | readonly string[];
  /** 已完成查验（签字/标异常）的电表 ID 集合 */
  checkedMeterIds?: ReadonlySet<string> | readonly string[];
  /** 6F 水表控制室总闸是否已拉合 */
  powerRestored?: boolean;
  /** 已拾取的钥匙 ID 集合 */
  collectedKeyIds?: ReadonlySet<string> | readonly string[];
  /** 当前躲藏的衣柜 ID（未躲藏为 null） */
  hidingWardrobeId?: string | null;
  /** 当前怨灵行为模式 */
  ghostMode?: GhostBehaviorMode | string;
  /** 当前正在打开查看的电表箱 ID */
  inspectingMeterId?: string | null;
  /** 高潮过场结束标记 */
  climaxFinished?: boolean;
}

export interface PrologueWaypoint {
  x: number;
  y: number;
  z: number;
  label: string;
  keyHint?: string;
  urgent?: boolean;
}

export interface PrologueGuidance {
  stepIndex: number;
  totalSteps: 8;
  speaker: '老周 · 11月24日夜';
  title: string;
  body: string;
  waypoint: PrologueWaypoint | null;
}

export interface ViewportProjectionResult {
  normX: number;
  normY: number;
  distanceM: number;
  isBehind: boolean;
  clampedX: number;
  clampedY: number;
  edgeAngleRad: number;
}

const AUTOMATION_PARAMS = ['autostart', 'skipboot', 'notriggers', 'noghost', 'intro', 'floor'] as const;
const CAMERA_EYE_HEIGHT_M = 1.56;
const VIEWPORT_CLAMP_MARGIN = 0.06;

function hasId(
  collection: ReadonlySet<string> | readonly string[] | undefined,
  id: string
): boolean {
  if (!collection) return false;
  return Array.isArray(collection)
    ? collection.includes(id)
    : (collection as ReadonlySet<string>).has(id);
}

export function loadPrologueCompleted(storage?: Pick<Storage, 'getItem'>): boolean {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    if (!store) return false;
    return store.getItem(PROLOGUE_STORAGE_KEY) === 'done';
  } catch {
    return false;
  }
}

export function savePrologueCompleted(storage?: Pick<Storage, 'setItem'>): void {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    store?.setItem(PROLOGUE_STORAGE_KEY, 'done');
  } catch {
    // Ignore private-mode storage quota failures
  }
}

/**
 * 入口分流：
 * - URL 含 `?prologue=1` 强制返回 true
 * - URL 含 autostart / skipboot / notriggers / intro / floor 任一自动化参数或已完成过序章则返回 false
 * - 其余（新玩家正常进入）返回 true
 */
export function shouldAutoStartPrologue(search: string, completedBefore: boolean): boolean {
  const normalized = search.startsWith('?') ? search.slice(1) : search;
  const params = new URLSearchParams(normalized);

  if (params.get('prologue') === '1') {
    return true;
  }
  if (completedBefore) {
    return false;
  }
  for (const key of AUTOMATION_PARAMS) {
    if (params.has(key)) {
      return false;
    }
  }
  return true;
}

export function createInitialPrologueState(): PrologueState {
  return {
    step: 'wake_briefing',
    movedOrLit: false,
    clipboardSeen: false,
    waterDoorOpened: false,
    waterMeterChecked: false,
    breakerPulled: false,
    fireDoorOpened: false,
    fireMeterChecked: false,
    key404Collected: false,
    door404Opened: false,
    pursuitGhostSpawned: false,
    pursuitGhostActiveOnce: false,
    pursuitGhostMissed: false,
    hidInCorridorWardrobe: false,
    hidingInCorridorWardrobe: false,
    witnessedWardrobeStalk: false,
    survivedWardrobeStalk: false,
    shouldSpawnPursuitGhost: false,
    shouldRespawnWardrobeStalkGhost: false,
    wardrobeRespawnPending: false,
  };
}

/**
 * 推进 5 步老周序章状态机（纯函数、幂等、零死锁）。
 * - `shouldSpawnPursuitGhost` 在打开 door-6f-404 触发追捕或铁柜重召的当帧为 true；
 * - `shouldRespawnWardrobeStalkGhost` 在玩家躲进任意 6F 衣柜而女鬼已退场消失的当帧为 true，
 *   确保即便玩家先走进 404 导致女鬼退回 hidden，回到铁柜也能 100% 重启柜前嗅探教学，绝不卡关。
 */
export function advancePrologueState(
  state: PrologueState,
  ctx: PrologueAdvanceContext
): PrologueState {
  if (state.step === 'completed') {
    return state.shouldSpawnPursuitGhost || state.shouldRespawnWardrobeStalkGhost
      ? {
          ...state,
          shouldSpawnPursuitGhost: false,
          shouldRespawnWardrobeStalkGhost: false,
          wardrobeRespawnPending: false,
        }
      : state;
  }

  const movedOrLit = state.movedOrLit || Boolean(ctx.movedOrToggledFlashlight);
  const clipboardSeen = state.clipboardSeen || Boolean(ctx.clipboardSeen);
  const waterDoorOpened = state.waterDoorOpened || hasId(ctx.openDoorIds, 'door-6f-water');
  const waterMeterChecked =
    state.waterMeterChecked || hasId(ctx.checkedMeterIds, 'meter-6f-water');
  const breakerPulled = state.breakerPulled || Boolean(ctx.powerRestored);
  const fireDoorOpened = state.fireDoorOpened || hasId(ctx.openDoorIds, 'door-6f-603');
  const fireMeterChecked =
    state.fireMeterChecked || hasId(ctx.checkedMeterIds, 'meter-6f-603');
  const key404Collected = state.key404Collected || hasId(ctx.collectedKeyIds, 'key-6f-404');
  const door404Opened = state.door404Opened || hasId(ctx.openDoorIds, 'door-6f-404');
  const hidingInAnyWardrobe = Boolean(ctx.hidingWardrobeId);
  const hidingInCorridorWardrobe = hidingInAnyWardrobe;
  const activeGhostMode =
    ctx.ghostMode === 'pursuing' ||
    ctx.ghostMode === 'wardrobe_stalk' ||
    ctx.ghostMode === 'corner_peek' ||
    ctx.ghostMode === 'flicker_approach';
  const ghostGone = ctx.ghostMode === 'hidden' || ctx.ghostMode === 'retreating';

  let step: PrologueStepId = state.step;
  let pursuitGhostSpawned = state.pursuitGhostSpawned;
  let pursuitGhostActiveOnce = state.pursuitGhostActiveOnce;
  let pursuitGhostMissed = state.pursuitGhostMissed;
  let shouldSpawnPursuitGhost = false;
  let shouldRespawnWardrobeStalkGhost = false;
  let wardrobeRespawnPending = state.wardrobeRespawnPending;
  let hidInCorridorWardrobe = state.hidInCorridorWardrobe;
  let witnessedWardrobeStalk = state.witnessedWardrobeStalk;
  let survivedWardrobeStalk = state.survivedWardrobeStalk;

  if (step === 'wake_briefing') {
    if (movedOrLit && clipboardSeen) {
      step = 'water_normal';
    }
  } else if (step === 'water_normal') {
    if (waterDoorOpened && waterMeterChecked && breakerPulled) {
      step = 'fire_anomaly_key';
    }
  } else if (step === 'fire_anomaly_key') {
    if (fireDoorOpened && fireMeterChecked && key404Collected) {
      step = 'unlock_404_hide';
    }
  } else if (step === 'unlock_404_hide') {
    const alreadySpawnedBefore = pursuitGhostSpawned;
    if (door404Opened && !pursuitGhostSpawned) {
      pursuitGhostSpawned = true;
      shouldSpawnPursuitGhost = true;
    }
    if (door404Opened) {
      if (activeGhostMode) {
        pursuitGhostActiveOnce = true;
        pursuitGhostMissed = false;
        wardrobeRespawnPending = false;
      }

      if (hidingInAnyWardrobe) {
        hidInCorridorWardrobe = true;
      } else {
        wardrobeRespawnPending = false;
      }

      // 女鬼追逐结束退回 hidden/retreating，但玩家未躲进铁柜完成嗅探 → 标记 missed 并明确引导回铁柜
      if (
        !survivedWardrobeStalk &&
        !witnessedWardrobeStalk &&
        pursuitGhostActiveOnce &&
        ghostGone &&
        !hidingInAnyWardrobe
      ) {
        pursuitGhostMissed = true;
      }

      // 零死锁保障 1：玩家在未完成屏息教学前躲进任意 6F 衣柜，若此时女鬼已隐去（hidden / retreating），
      // 立即重召女鬼到该衣柜门外进入 wardrobe_stalk 屏息教学！
      if (
        alreadySpawnedBefore &&
        !survivedWardrobeStalk &&
        !witnessedWardrobeStalk &&
        hidingInAnyWardrobe &&
        ghostGone &&
        !wardrobeRespawnPending
      ) {
        shouldRespawnWardrobeStalkGhost = true;
        shouldSpawnPursuitGhost = true;
        wardrobeRespawnPending = true;
        pursuitGhostMissed = false;
      }

      if (hidInCorridorWardrobe && ctx.ghostMode === 'wardrobe_stalk') {
        witnessedWardrobeStalk = true;
        pursuitGhostActiveOnce = true;
        pursuitGhostMissed = false;
        wardrobeRespawnPending = false;
      }
      if (
        witnessedWardrobeStalk &&
        (ctx.ghostMode === 'retreating' || ctx.ghostMode === 'hidden')
      ) {
        survivedWardrobeStalk = true;
        pursuitGhostMissed = false;
      }
      if (survivedWardrobeStalk && !hidingInAnyWardrobe) {
        step = 'inspect_404_climax';
      }

      // 零死锁保障 2：若玩家在追捕退场后执意直接进 404 查总电表（或已完成查表），平滑推进至终幕，绝不永久卡关
      if (
        step === 'unlock_404_hide' &&
        (hasId(ctx.checkedMeterIds, 'meter-6f-404') ||
          (ctx.inspectingMeterId === 'meter-6f-404' &&
            (pursuitGhostMissed || (pursuitGhostActiveOnce && ghostGone))))
      ) {
        survivedWardrobeStalk = true;
        pursuitGhostMissed = false;
        wardrobeRespawnPending = false;
        step = 'climax';
      }
    }
  } else if (step === 'inspect_404_climax') {
    if (
      ctx.inspectingMeterId === 'meter-6f-404' ||
      hasId(ctx.checkedMeterIds, 'meter-6f-404')
    ) {
      step = 'climax';
    }
  } else if (step === 'climax') {
    if (ctx.climaxFinished) {
      step = 'completed';
    }
  }

  return {
    step,
    movedOrLit,
    clipboardSeen,
    waterDoorOpened,
    waterMeterChecked,
    breakerPulled,
    fireDoorOpened,
    fireMeterChecked,
    key404Collected,
    door404Opened,
    pursuitGhostSpawned,
    pursuitGhostActiveOnce,
    pursuitGhostMissed,
    hidInCorridorWardrobe,
    hidingInCorridorWardrobe,
    witnessedWardrobeStalk,
    survivedWardrobeStalk,
    shouldSpawnPursuitGhost,
    shouldRespawnWardrobeStalkGhost,
    wardrobeRespawnPending,
  };
}

/**
 * 序章电表防呆纠偏：
 * - 水表室正常表（meter-6f-water）只许签字（'sign'）
 * - 603 狂转起火表（meter-6f-603）只许标记异常（'flag'）
 */
export function validatePrologueMeterDecision(
  step: PrologueStepId,
  meterId: string,
  decision: 'sign' | 'flag'
): { allowed: boolean; blockReason: string | null } {
  if (step === 'completed') {
    return { allowed: true, blockReason: null };
  }
  if (meterId === 'meter-6f-water' && decision !== 'sign') {
    return {
      allowed: false,
      blockReason:
        '别瞎标——水表室这块铝盘慢悠悠正转着，是规规矩矩的正常表，按守则签字画勾就行。',
    };
  }
  if (meterId === 'meter-6f-603' && decision !== 'flag') {
    return {
      allowed: false,
      blockReason:
        '手收回去！表盘转得直冒火星、读数都飙到 0404.4 了——签字就是认账，签了人就回不去了！按守则标记异常拒签！',
    };
  }
  return { allowed: true, blockReason: null };
}

/**
 * 603 的假死亡演练只在玩家第一次真的对异常表落笔签字时触发；
 * 打开表箱、标记异常或已经演练过都不应再触发。
 */
export function shouldTriggerPrologueFakeDeath(input: {
  step: PrologueStepId;
  meterId: string | null;
  decision: 'sign' | 'flag';
  alreadyPlayed: boolean;
}): boolean {
  return (
    !input.alreadyPlayed &&
    input.step === 'fire_anomaly_key' &&
    input.meterId === 'meter-6f-603' &&
    input.decision === 'sign'
  );
}

/**
 * 根据当前序章状态与 6F 编译数据返回老周指引文案与 3D 路标坐标。
 */
export function getPrologueGuidance(
  state: PrologueState,
  floor6: CompiledFloorData,
  openDoorIds: readonly string[]
): PrologueGuidance {
  const speaker = '老周 · 11月24日夜' as const;
  const isDoorOpen = (id: string) => openDoorIds.includes(id);
  const findDoor = (id: string) => floor6.doors.find((d) => d.id === id) ?? null;
  const findMeter = (id: string) => floor6.meters.find((m) => m.id === id) ?? null;
  const findKey = (id: string) => floor6.keys.find((k) => k.id === id) ?? null;
  const findWardrobe = (id: string) => floor6.wardrobes.find((w) => w.id === id) ?? null;

  if (state.step === 'wake_briefing') {
    return {
      stepIndex: 1,
      totalSteps: 8,
      speaker,
      title: '按 Tab 看守则',
      body: 'WASD 移动 · [F] 手电 · 按 [Tab] 翻一遍手头守则',
      waypoint: null,
    };
  }

  if (state.step === 'water_normal') {
    const waterDoor = findDoor('door-6f-water');
    const waterMeter = findMeter('meter-6f-water');
    const breaker = floor6.breaker;

    if (!state.waterDoorOpened && !isDoorOpen('door-6f-water') && waterDoor) {
      return {
        stepIndex: 2,
        totalSteps: 8,
        speaker,
        title: '去水表控制室',
        body: '东边是水表控制室，对准铁门按 [E] 推开',
        waypoint: {
          x: waterDoor.interactX,
          y: 1.45,
          z: waterDoor.interactZ,
          label: '水表控制室铁门',
          keyHint: 'E',
        },
      };
    }
    if (!state.waterMeterChecked && waterMeter) {
      return {
        stepIndex: 3,
        totalSteps: 8,
        speaker,
        title: '查水表房电表',
        body: '按 [E] 开表箱，这块稳稳正转，按 [E] 签字',
        waypoint: {
          x: waterMeter.interactX,
          y: waterMeter.y,
          z: waterMeter.interactZ,
          label: waterMeter.label,
          keyHint: 'E / Q',
        },
      };
    }

    return {
      stepIndex: 4,
      totalSteps: 8,
      speaker,
      title: '拉总配电闸',
      body: '转身按 [E] 拉合总配电闸，把走廊灯合上',
      waypoint: breaker
        ? {
            x: breaker.interactX,
            y: breaker.y,
            z: breaker.interactZ,
            label: breaker.label,
            keyHint: 'E',
          }
        : null,
    };
  }

  if (state.step === 'fire_anomaly_key') {
    const fireDoor = findDoor('door-6f-603');
    const fireMeter = findMeter('meter-6f-603');
    const key404 = findKey('key-6f-404');

    if (!isDoorOpen('door-6f-603') && fireDoor) {
      return {
        stepIndex: 5,
        totalSteps: 8,
        speaker,
        title: '去 603 查电表',
        body: '推开 603 厨房门，里头那块表一直在冒火星',
        waypoint: {
          x: fireDoor.interactX,
          y: 1.45,
          z: fireDoor.interactZ,
          label: '603 焦黑厨房门',
          keyHint: 'E',
        },
      };
    }

    if (!state.fireMeterChecked && fireMeter) {
      return {
        stepIndex: 5,
        totalSteps: 8,
        speaker,
        title: '按 Q 拒签 603 表',
        body: '这表直冒电弧，千万别签字！按 [Q] 标记异常',
        waypoint: {
          x: fireMeter.interactX,
          y: fireMeter.y,
          z: fireMeter.interactZ,
          label: fireMeter.label,
          keyHint: 'Q',
        },
      };
    }

    return {
      stepIndex: 6,
      totalSteps: 8,
      speaker,
      title: '拿 404 铜钥匙',
      body: '线槽底下压着 404 的焦黑铜钥匙，按 [E] 拿上',
      waypoint: key404
        ? {
            x: key404.x,
            y: key404.y,
            z: key404.z,
            label: key404.label,
            keyHint: 'E',
          }
        : null,
    };
  }

  if (state.step === 'unlock_404_hide') {
    const door404 = findDoor('door-6f-404');
    const corridorWardrobe = findWardrobe('wardrobe-6f-corridor');
    const opened404 = state.door404Opened || isDoorOpen('door-6f-404');

    if (!opened404 && door404) {
      return {
        stepIndex: 7,
        totalSteps: 8,
        speaker,
        title: '开 404 铁门',
        body: '去北廊按 [E] 拧开 404 铁门，西头好像有动静',
        waypoint: {
          x: door404.interactX,
          y: 1.45,
          z: door404.interactZ,
          label: '404 室防盗铁门',
          keyHint: 'E',
        },
      };
    }

    if (!state.survivedWardrobeStalk) {
      const missedBody =
        '女鬼暂时隐入暗处，但戏腔未散——去 404 门外右手边铁柜按 [E] 躲避（或再次靠近走廊将重新惊动她）';
      return {
        stepIndex: 7,
        totalSteps: 8,
        speaker,
        title: state.hidingInCorridorWardrobe
          ? '按住 Space 屏息'
          : state.pursuitGhostMissed
            ? '回铁柜躲避'
            : '快躲进走廊铁柜',
        body: state.hidingInCorridorWardrobe
          ? '别出声！死死按住 [Space] 屏息，等她走远'
          : state.pursuitGhostMissed
            ? missedBody
            : '别回头！快按 [E] 躲进 404 门旁的储物铁柜',
        waypoint: corridorWardrobe
          ? {
              x: corridorWardrobe.interactX,
              y: 1.35,
              z: corridorWardrobe.interactZ,
              label: corridorWardrobe.label,
              keyHint: state.hidingInCorridorWardrobe ? '按住 Space' : 'E',
              urgent: true,
            }
          : null,
      };
    }

    return {
      stepIndex: 7,
      totalSteps: 8,
      speaker,
      title: '推门出柜',
      body: '脚步声退远了，按 [E] 推开柜门出来',
      waypoint: corridorWardrobe
        ? {
            x: corridorWardrobe.interactX,
            y: 1.35,
            z: corridorWardrobe.interactZ,
            label: '推开柜门离开',
            keyHint: 'E',
          }
        : null,
    };
  }

  if (state.step === 'inspect_404_climax') {
    const door404 = findDoor('door-6f-404');
    const meter404 = findMeter('meter-6f-404');
    if (!isDoorOpen('door-6f-404') && door404) {
      return {
        stepIndex: 8,
        totalSteps: 8,
        speaker,
        title: '进 404 室',
        body: '按 [E] 推开 404 铁门，查完最后那块表',
        waypoint: {
          x: door404.interactX,
          y: 1.45,
          z: door404.interactZ,
          label: '404 室防盗铁门',
          keyHint: 'E',
        },
      };
    }
    return {
      stepIndex: 8,
      totalSteps: 8,
      speaker,
      title: '查 404 总电表',
      body: '北墙那块焦黑表箱一直在倒转，按 [E] 拉开看看',
      waypoint: meter404
        ? {
            x: meter404.interactX,
            y: meter404.y,
            z: meter404.interactZ,
            label: meter404.label,
            keyHint: 'E',
          }
        : null,
    };
  }

  return {
    stepIndex: 8,
    totalSteps: 8,
    speaker,
    title: '箱门里全是我的名字',
    body: '箱门里写满了「老周」……这栋楼是认纸的。',
    waypoint: null,
  };
}

/**
 * 纯数学 3D→2D 屏幕路标投影（相机眼高 1.56m）。
 * 遵循项目相机约定：yaw=0 朝 -Z，yaw=-PI/2 朝 +X，pitch>0 抬头。
 * 返回归一化屏幕坐标 normX/normY（[0..1]，原点左上）与贴边钳制坐标及边缘箭头角。
 */
export function projectWorldTargetToViewport(
  pose: { x: number; z: number; yaw: number; pitch?: number; fov?: number },
  target: { x: number; y?: number; z: number },
  aspect: number
): ViewportProjectionResult {
  const yaw = Number.isFinite(pose.yaw) ? pose.yaw : 0;
  const pitch = Number.isFinite(pose.pitch) ? (pose.pitch as number) : 0;
  const rawFov = Number.isFinite(pose.fov) && (pose.fov as number) > 0 ? (pose.fov as number) : 68;
  const fovRad = rawFov > Math.PI ? (rawFov * Math.PI) / 180 : rawFov;
  const safeAspect = Number.isFinite(aspect) && aspect > 0.05 ? aspect : 16 / 9;

  const targetY = Number.isFinite(target.y) ? (target.y as number) : 1.4;
  const dx = target.x - pose.x;
  const dy = targetY - CAMERA_EYE_HEIGHT_M;
  const dz = target.z - pose.z;
  const distanceM = Number(Math.hypot(dx, dy, dz).toFixed(3));

  const sinYaw = Math.sin(yaw);
  const cosYaw = Math.cos(yaw);
  const sinPitch = Math.sin(pitch);
  const cosPitch = Math.cos(pitch);

  // Camera basis vectors (right-handed Y-up, Euler YXZ):
  // Horizontal forward F_h = (-sinYaw, 0, -cosYaw), Right R = (cosYaw, 0, -sinYaw)
  const rightX = cosYaw;
  const rightZ = -sinYaw;

  const fwdX = -sinYaw * cosPitch;
  const fwdY = sinPitch;
  const fwdZ = -cosYaw * cosPitch;

  // Up = Right x Forward = (sinYaw * sinPitch, cosPitch, cosYaw * sinPitch)
  const upX = sinYaw * sinPitch;
  const upY = cosPitch;
  const upZ = cosYaw * sinPitch;

  const camRight = dx * rightX + dz * rightZ;
  const camUp = dx * upX + dy * upY + dz * upZ;
  const camForward = dx * fwdX + dy * fwdY + dz * fwdZ;

  const tanHalfV = Math.max(1e-4, Math.tan(fovRad * 0.5));
  const tanHalfH = tanHalfV * safeAspect;

  const isBehind = camForward <= 0.05;
  const denom = Math.max(0.05, Math.abs(camForward));
  const ndcX = camRight / (denom * tanHalfH);
  const ndcY = camUp / (denom * tanHalfV);

  const normX = Number((0.5 + ndcX * 0.5).toFixed(4));
  const normY = Number((0.5 - ndcY * 0.5).toFixed(4));

  const maxOffset = 0.5 - VIEWPORT_CLAMP_MARGIN;
  let clampedX = normX;
  let clampedY = normY;

  if (isBehind) {
    let dirX = camRight / tanHalfH;
    let dirY = -camUp / tanHalfV;
    const maxAbs = Math.max(Math.abs(dirX), Math.abs(dirY));
    if (maxAbs < 1e-4) {
      // Directly behind camera: anchor at bottom center edge
      dirX = 0;
      dirY = 1;
    }
    const scale = maxOffset / Math.max(Math.abs(dirX), Math.abs(dirY));
    clampedX = Number((0.5 + dirX * scale).toFixed(4));
    clampedY = Number((0.5 + dirY * scale).toFixed(4));
  } else {
    const offX = normX - 0.5;
    const offY = normY - 0.5;
    const maxAbs = Math.max(Math.abs(offX), Math.abs(offY));
    if (maxAbs > maxOffset) {
      const scale = maxOffset / maxAbs;
      clampedX = Number((0.5 + offX * scale).toFixed(4));
      clampedY = Number((0.5 + offY * scale).toFixed(4));
    }
  }

  const edgeAngleRad = Number(Math.atan2(clampedY - 0.5, clampedX - 0.5).toFixed(4));

  return {
    normX,
    normY,
    distanceM,
    isBehind,
    clampedX,
    clampedY,
    edgeAngleRad,
  };
}
