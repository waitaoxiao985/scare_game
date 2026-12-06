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
  hidInCorridorWardrobe: boolean;
  hidingInCorridorWardrobe: boolean;
  witnessedWardrobeStalk: boolean;
  survivedWardrobeStalk: boolean;
  /** 仅在打开 door-6f-404 触发追捕怨灵的当帧为 true */
  shouldSpawnPursuitGhost: boolean;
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
    hidInCorridorWardrobe: false,
    hidingInCorridorWardrobe: false,
    witnessedWardrobeStalk: false,
    survivedWardrobeStalk: false,
    shouldSpawnPursuitGhost: false,
  };
}

/**
 * 推进 5 步老周序章状态机（纯函数、幂等）。
 * `shouldSpawnPursuitGhost` 仅在打开 door-6f-404 触发怨灵追捕的那一拍为 true。
 */
export function advancePrologueState(
  state: PrologueState,
  ctx: PrologueAdvanceContext
): PrologueState {
  if (state.step === 'completed') {
    return state.shouldSpawnPursuitGhost
      ? { ...state, shouldSpawnPursuitGhost: false }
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
  const hidingInCorridorWardrobe = ctx.hidingWardrobeId === 'wardrobe-6f-corridor';

  let step: PrologueStepId = state.step;
  let pursuitGhostSpawned = state.pursuitGhostSpawned;
  let shouldSpawnPursuitGhost = false;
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
    if (door404Opened && !pursuitGhostSpawned) {
      pursuitGhostSpawned = true;
      shouldSpawnPursuitGhost = true;
    }
    if (door404Opened) {
      if (hidingInCorridorWardrobe) {
        hidInCorridorWardrobe = true;
      }
      if (hidInCorridorWardrobe && ctx.ghostMode === 'wardrobe_stalk') {
        witnessedWardrobeStalk = true;
      }
      if (
        witnessedWardrobeStalk &&
        (ctx.ghostMode === 'retreating' || ctx.ghostMode === 'hidden')
      ) {
        survivedWardrobeStalk = true;
      }
      if (survivedWardrobeStalk && !hidingInCorridorWardrobe) {
        step = 'inspect_404_climax';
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
    hidInCorridorWardrobe,
    hidingInCorridorWardrobe,
    witnessedWardrobeStalk,
    survivedWardrobeStalk,
    shouldSpawnPursuitGhost,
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
      title: '请玩家多注意UI提示 · 基础操作',
      body: '请玩家多注意UI提示。大字横幅与第一张卡片都会盯住你：[W A S D] 移动、按住 [Shift] 疾走、鼠标环顾；[F] 开关手电，盯住电量；中心准星可在「系统设置」里改样式、大小与颜色。再按 [Tab] 翻一遍铅印守则。',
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
        title: 'E 推门与开门扫掠区',
        body: '走到东边水表控制室铁门前按 [E] 推门。门扇会往一侧扫开，别贴着门板站；若站在扫掠区，UI 会先把你推开或拒绝开门。防火门也一样，约 3.4 秒自动回弹，别停门缝。',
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
        title: 'E 开表箱 · 读铝盘与读数',
        body: '走近表箱按 [E] 打开，先看铝盘是否稳稳正转、读数是否合理。正常表在弹窗里按 [E] 签字画勾；异常表按 [Q] 标记异常拒签。序章这块是正常表。',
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
      title: 'E 配电闸 · 正常签字规则',
      body: '表核完，转身按 [E] 拉合总配电闸。记住：给异常表签字＝当场判死；稍后在 603 会做一次不计存档的假死亡演练，正篇没有重试。',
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
        title: 'Q 标记异常 · 假死亡演练',
        body: '推开 603 厨房门后，走到冒火星的狂转表前按 [E] 查验。这次先做「故意落笔」演练：黑屏鬼脸后会退回，不写死亡存档；重来后必须按 [Q] 标记异常。正篇里签错/查错会真的死。',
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
        title: '按 Q 标记 603 异常狂转电表',
        body: '这箱子直冒电弧，千万别签字！按 [E] 查验后按 [Q] 标记异常拒签；刚才的假死亡演练说明正篇没有第二次机会。',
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
      title: '拾取焦黑 404 铜钥匙',
      body: '线槽底下压着一把烧黑的铜钥匙——按 [E] 拿上，404 的铁门得靠它开。钥匙、纸条、柜门都用 [E]；住户门核验用 [R] 敲门三下。',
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
        title: '开锁推开 404 防盗铁门',
        body: '钥匙到手了，去北廊正中按 [E] 拧开 404 铁门——当心点，走廊西头总觉得有东西跟着。楼梯/防火门也是 [E] 推开，别站门缝。',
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
      return {
        stepIndex: 7,
        totalSteps: 8,
        speaker,
        title: state.hidingInCorridorWardrobe ? '屏住呼吸，等她走远！' : '快躲进走廊储物铁柜！',
        body: state.hidingInCorridorWardrobe
          ? '别出声！她在百叶缝外嗅探，死死按住 [Space] 屏息，撑到她退走再出来！头顶灯若转暗红，按 [F] 关手电、站定不动，红光退去再按 [Space] 跺脚。'
          : '西廊有东西冲过来了！别回头，立刻冲进 404 门旁储物铁柜按 [E] 藏身；若头顶灯转暗红，先 [F] 关手电站定，红光退去 [Space] 跺脚，再按 [E] 入柜、[Space] 屏息！',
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
      title: '外头静了，推门出柜',
      body: '脚步声退远了……按 [E] 推开柜门出来，进 404 室查完最后这块表。防火门推开后约 3.4 秒回弹，别夹在门缝；上楼同样按 [E]。',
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
        title: '进入 404 室内部',
        body: '按 [E] 推开 404 室铁门，里头北墙挂着总电表箱。之后若见绿色「安全出口」灯箱，先 [E] 推防火门、走进楼梯间再 [E] 上楼。',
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
      title: '查验 404 室内部总电表箱',
      body: '北墙那块焦黑表箱一直在倒转……走近按 [E] 拉开箱门，看看里头到底写了什么。本层左上「查表」只算可达的 3 块，601 锁门不算。',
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
    title: '箱门内侧全是我的名字',
    body: '箱门里密密麻麻写着「老周」……这栋楼是认纸的。天亮前我得把记事撕开藏进楼里，提醒下一个接班的年轻人。',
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
