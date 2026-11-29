import { FLOOR_METER_BOXES, type MeterBoxSpec } from './floorLayout';
import type { CompiledDoorSpec } from './buildingLayouts';
import {
  formatDoorLabel,
  RESIDENT_DOOR_ANCHORS,
  type ResidentDoorAnchor,
} from '../data/storyClues';
import type { EndingKind } from './archiveStore';

/**
 * Core gameplay rule & anomaly judgment engine for 《幸福里 404：夜间抄表守则》.
 * Bridges the 6 lead-printed clipboard rules directly into interactive 3D gameplay:
 * - Rule 1 & 2: Meter inspection (normal slow-forward vs fast-spark 0404.4 vs reverse ash)
 * - Rule 3: Red-light freeze taboo (turn off flashlight + hold still 4s, then stomp Space)
 * - Rule 4: Opera radio taboo (look down at floor pitch <= -0.26 rad for 4.5s)
 * - Rule 5: Blackout verification (read glowing red LED unit in meter box, knock R on that door)
 * - Rule 6: Forged black-stamp notice warning & archive discovery -> True Ending («404 结案»)
 */

export type MeterAnomalyMode = 'normal' | 'fast_spark' | 'reverse_ash' | 'blackout_red';

export interface MeterUnitDial {
  unitCode: string; // e.g. '101', '203', '404'
  kwhReading: string;
  /** Positive = normal forward, large positive = manic spin, negative = eerie reverse, 0 = dead */
  discSpeed: number;
  ledState: 'normal' | 'red_alert' | 'off';
  sparking: boolean;
  ashStained: boolean;
}

export interface MeterInspectionManifest {
  meterId: string;
  label: string;
  floorNumber: number;
  mode: MeterAnomalyMode;
  isAnomalous: boolean;
  /** Related anomaly ID from ANOMALIES (7 = meter_arc, 8 = meter_reverse, 12 = blackout_knock) */
  anomalyId: number | null;
  /** Inside-door handwritten red warning (visible on reverse_ash) */
  doorNote: string | null;
  /** For blackout_red mode: which resident door suffix ('01'..'07') must be knocked with R */
  blackoutTargetUnit: ResidentDoorAnchor['unitSuffix'] | null;
  dials: readonly MeterUnitDial[];
  inspectorHint: string;
}

export interface FloorRuleScenario {
  floorNumber: number;
  meters: Record<string, MeterInspectionManifest>;
  /** Floor-wide blackout knock target (set on 3F 断电层 or when a blackout_red box spawns) */
  blackoutTargetUnit: ResidentDoorAnchor['unitSuffix'] | null;
  /** Whether a forged black-stamp notice is active on this floor (floors 5-6) */
  hasForgedNotice: boolean;
  forgedNoticeText: string | null;
}

const FORGED_NOTICES = [
  '【补充通知·黑章】今晚凡见电表数字跳为 0404.4 或铝盘倒转者，均属表计自检，须照常签字确认。',
  '【补充通知·黑章】若楼道响起戏曲声，请即刻抬头向四〇四方向致意，不必低头避让。',
];

function createSeededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

function buildDialsForBox(
  meterId: string,
  floorNumber: number,
  mode: MeterAnomalyMode,
  blackoutUnitSuffix: ResidentDoorAnchor['unitSuffix'] | null,
  rng: () => number
): MeterUnitDial[] {
  const unitLists: Record<string, readonly ('01' | '02' | '03' | '04' | '05' | '06' | '07' | '404')[]> = {
    'meter-main': ['01', '02', '03', '404'],
    'meter-west': ['01', '02', '04', '05'],
    'meter-east': ['03', '04', '06', '07'],
    'meter-ne': ['05', '06', '07', '404'],
  };
  const suffixes = unitLists[meterId] ?? ['01', '02', '03', '04'];

  return suffixes.map((suf, idx) => {
    const unitCode = suf === '404' ? '404' : `${floorNumber}${suf}`;
    const baseKwh = (1020 + floorNumber * 118 + idx * 47 + Math.floor(rng() * 60)).toFixed(1);

    if (mode === 'fast_spark' && (suf === '03' || idx === 2)) {
      return {
        unitCode,
        kwhReading: '0404.4',
        discSpeed: 11.5,
        ledState: 'red_alert',
        sparking: true,
        ashStained: false,
      };
    }
    if (mode === 'reverse_ash') {
      return {
        unitCode,
        kwhReading: idx === 3 ? '0404.0' : (404.0 - idx * 11.1).toFixed(1).padStart(6, '0'),
        discSpeed: -3.2 - idx * 0.4,
        ledState: idx === 3 ? 'red_alert' : 'off',
        sparking: false,
        ashStained: true,
      };
    }
    if (mode === 'blackout_red') {
      const isTarget = suf === blackoutUnitSuffix;
      return {
        unitCode,
        kwhReading: isTarget ? '0404.1' : '0000.0',
        discSpeed: 0,
        ledState: isTarget ? 'red_alert' : 'off',
        sparking: false,
        ashStained: false,
      };
    }
    return {
      unitCode,
      kwhReading: baseKwh.padStart(6, '0'),
      discSpeed: 1.0 + idx * 0.14,
      ledState: 'normal',
      sparking: false,
      ashStained: false,
    };
  });
}

/**
 * Generates a cohesive, playable rule scenario for the given floor (1F..7F).
 * - 1F: All 4 boxes normal (baseline teaching floor).
 * - 2F: 1 anomalous box (fast_spark 0404.4).
 * - 3F (断电层): 1 blackout_red box (reveals the unit to knock with R) + 1 reverse_ash box.
 * - 4F (中元折返层): 2 anomalous boxes (fast_spark + reverse_ash).
 * - 5F–6F (白事 / 404 回廊): 2 anomalous boxes + forged black-stamp notice.
 * - 7F (顶层天台): 1 final reverse_ash anomaly on main-404 box + 3 steady boxes.
 */
export function buildFloorScenario(
  floorNumber: number,
  seedOffset = 0,
  customMeterSpecs?: readonly MeterBoxSpec[]
): FloorRuleScenario {
  const f = Math.max(1, Math.min(7, Math.round(floorNumber)));
  const rng = createSeededRng(19991127 + f * 7919 + seedOffset * 131);
  const meterSpecs = customMeterSpecs && customMeterSpecs.length > 0 ? customMeterSpecs : FLOOR_METER_BOXES;

  const modeByMeterId: Record<string, MeterAnomalyMode> = {
    'meter-main': 'normal',
    'meter-west': 'normal',
    'meter-east': 'normal',
    'meter-ne': 'normal',
  };

  let blackoutTargetUnit: ResidentDoorAnchor['unitSuffix'] | null = null;

  if (f === 2) {
    // 2F introduces Rule 2 meter arc anomaly
    modeByMeterId['meter-main'] = 'fast_spark';
    modeByMeterId['meter-2f-203'] = 'fast_spark';
  } else if (f === 3) {
    // 3F blackout floor introduces Rule 5 blackout knock verification + reverse ash
    blackoutTargetUnit = '03';
    modeByMeterId['meter-east'] = 'blackout_red';
    modeByMeterId['meter-ne'] = 'reverse_ash';
    modeByMeterId['meter-3f-elec'] = 'blackout_red';
    modeByMeterId['meter-3f-303'] = 'reverse_ash';
  } else if (f === 4) {
    modeByMeterId['meter-west'] = 'fast_spark';
    modeByMeterId['meter-main'] = 'reverse_ash';
    modeByMeterId['meter-4f-weak'] = 'fast_spark';
    modeByMeterId['meter-4f-obs'] = 'reverse_ash';
  } else if (f === 5) {
    modeByMeterId['meter-main'] = 'reverse_ash';
    modeByMeterId['meter-ne'] = 'fast_spark';
    modeByMeterId['meter-5f-hall'] = 'reverse_ash';
    modeByMeterId['meter-5f-pump'] = 'fast_spark';
  } else if (f === 6) {
    blackoutTargetUnit = '01';
    modeByMeterId['meter-west'] = 'blackout_red';
    modeByMeterId['meter-main'] = 'fast_spark';
    modeByMeterId['meter-east'] = 'reverse_ash';
    modeByMeterId['meter-6f-601'] = 'blackout_red';
    modeByMeterId['meter-6f-603'] = 'fast_spark';
    modeByMeterId['meter-6f-404'] = 'reverse_ash';
  } else if (f === 7) {
    modeByMeterId['meter-main'] = 'reverse_ash';
    modeByMeterId['meter-7f-master'] = 'reverse_ash';
  }

  const meters: Record<string, MeterInspectionManifest> = {};
  for (const spec of meterSpecs) {
    const mode = modeByMeterId[spec.id] ?? 'normal';
    const isAnomalous = mode !== 'normal';
    const anomalyId =
      mode === 'fast_spark' ? 7 : mode === 'reverse_ash' ? 8 : mode === 'blackout_red' ? 12 : null;
    const doorNote =
      mode === 'reverse_ash'
        ? '箱门内侧歪扭红笔字：「老周已经签过名了，轮到你了」'
        : mode === 'blackout_red' && blackoutTargetUnit
          ? `第五条提示：仅 ${formatDoorLabel(blackoutTargetUnit, f)} 亮红灯，拒签后可前往敲门三下 [R] 核验`
          : null;
    const inspectorHint =
      mode === 'fast_spark'
        ? '箱内传出高频电流嘶鸣与刺鼻臭氧味，有块铝盘转速明显不对劲……'
        : mode === 'reverse_ash'
          ? '拉开门便扑来一股焦纸灰味，表罩内侧蒙着黑灰，铝盘走势诡异……'
          : mode === 'blackout_red'
            ? '整只表箱寂静无声，唯独一盏电源红灯在暗处渗着微光——记下户号！'
            : '四块老式胶木电表匀速轻响，铝盘顺时针平稳转动，无异响或渗灰。';

    meters[spec.id] = {
      meterId: spec.id,
      label: spec.label,
      floorNumber: f,
      mode,
      isAnomalous,
      anomalyId,
      doorNote,
      blackoutTargetUnit: mode === 'blackout_red' ? blackoutTargetUnit : null,
      dials: buildDialsForBox(spec.id, f, mode, blackoutTargetUnit, rng),
      inspectorHint,
    };
  }

  const hasForgedNotice = f === 5 || f === 6;
  const forgedNoticeText = hasForgedNotice ? FORGED_NOTICES[f === 5 ? 0 : 1] : null;

  return {
    floorNumber: f,
    meters,
    blackoutTargetUnit,
    hasForgedNotice,
    forgedNoticeText,
  };
}

export type MeterDecision = 'sign' | 'flag';

export interface MeterJudgmentResult {
  correct: boolean;
  /** Whether the meter checkpoint should now be marked completed */
  completed: boolean;
  /** Delta applied to acuteStress (0..1 scale) */
  stressDelta: number;
  /** Anomaly ID unlocked in the persistent archive (if any) */
  anomalyIdToUnlock: number | null;
  message: string;
  severity: 'ok' | 'warn' | 'violation';
}

/**
 * Evaluates the player's judgment inside the Meter Inspection Modal.
 * - Normal meter + 'sign' -> Correct, calms slight tension, completes meter.
 * - Anomalous meter + 'flag' -> Correct, unlocks anomaly in archive, completes meter!
 * - Anomalous meter + 'sign' -> RULE 2 VIOLATION ("签字即认账") -> heavy stress spike, unlocks anomaly as warning, does NOT complete cleanly until re-flagged (or marks compromised).
 * - Normal meter + 'flag' -> False alarm -> gentle warning + slight stress, asks player to re-check and sign.
 */
export function evaluateMeterJudgment(
  manifest: MeterInspectionManifest,
  decision: MeterDecision
): MeterJudgmentResult {
  if (!manifest.isAnomalous) {
    if (decision === 'sign') {
      return {
        correct: true,
        completed: true,
        stressDelta: -0.06,
        anomalyIdToUnlock: null,
        message: `已签字核对「${manifest.label}」——四表慢转正常，记录入账。`,
        severity: 'ok',
      };
    }
    return {
      correct: false,
      completed: false,
      stressDelta: 0.12,
      anomalyIdToUnlock: null,
      message: `误判！「${manifest.label}」铝盘缓慢正转属正常表计，请按第一条守则签字画勾。`,
      severity: 'warn',
    };
  }

  // Anomalous meter
  if (decision === 'flag') {
    const extraKnockHint =
      manifest.mode === 'blackout_red' && manifest.blackoutTargetUnit
        ? ` 请前往 ${formatDoorLabel(manifest.blackoutTargetUnit, manifest.floorNumber)} 敲门三下 [R] 核验。`
        : '';
    return {
      correct: true,
      completed: true,
      stressDelta: -0.04,
      anomalyIdToUnlock: manifest.anomalyId,
      message: `处置正确！已识破「${manifest.label}」异常并拒绝签字，已收录至异常档案簿。${extraKnockHint}`,
      severity: 'ok',
    };
  }

  // Signed an anomalous meter -> Rule 2 violation!
  return {
    correct: false,
    completed: false,
    stressDelta: 0.48,
    anomalyIdToUnlock: manifest.anomalyId,
    message: `违背第二条【退避原则】！签字即认账——异常电表骤然震鸣，心率剧烈飙升！请立即按 Q 标记异常拒签！`,
    severity: 'violation',
  };
}

export interface DoorKnockResult {
  kind: 'cough_verified' | 'slam_404' | 'peephole_stare' | 'scratching' | 'silence';
  doorLabel: string;
  message: string;
  stressDelta: number;
  anomalyIdToUnlock: number | null;
  verifiedBlackout: boolean;
}

/**
 * Evaluates pressing [R] to knock on a nearby resident door (X01..X07 or 404).
 */
export function evaluateDoorKnock(
  unitSuffix: ResidentDoorAnchor['unitSuffix'],
  floorNumber: number,
  blackoutTargetUnit: ResidentDoorAnchor['unitSuffix'] | null,
  alreadyVerifiedBlackout: boolean
): DoorKnockResult {
  const doorLabel = formatDoorLabel(unitSuffix, floorNumber);

  if (unitSuffix === '404') {
    return {
      kind: 'slam_404',
      doorLabel,
      message: '你敲响了 404 铁门——门缝骤然剧烈震响，几根青灰手指死死扣住了铁框！快退开！',
      stressDelta: 0.34,
      anomalyIdToUnlock: 4,
      verifiedBlackout: false,
    };
  }

  if (blackoutTargetUnit && unitSuffix === blackoutTargetUnit && !alreadyVerifiedBlackout) {
    return {
      kind: 'cough_verified',
      doorLabel,
      message: `叩门三声后，${doorLabel} 门内传来两声苍老干咳——第五条【断电核验】通过，心神稍安！`,
      stressDelta: -0.18,
      anomalyIdToUnlock: 12,
      verifiedBlackout: true,
    };
  }

  if (unitSuffix === '01' && floorNumber >= 2) {
    return {
      kind: 'peephole_stare',
      doorLabel,
      message: `敲门声落，${doorLabel} 黄铜猫眼骤然泛白——有一只不眨眼的瞳孔正隔着门板死死盯着你。`,
      stressDelta: 0.22,
      anomalyIdToUnlock: 3,
      verifiedBlackout: false,
    };
  }

  if (unitSuffix === '02' || unitSuffix === '05') {
    return {
      kind: 'scratching',
      doorLabel,
      message: `${doorLabel} 门后无人应声，只传来指甲缓缓刮过木门的沙沙声……`,
      stressDelta: 0.1,
      anomalyIdToUnlock: null,
      verifiedBlackout: false,
    };
  }

  return {
    kind: 'silence',
    doorLabel,
    message: `你轻叩了三下 ${doorLabel} 防盗门，铁栅回响空洞，门内死寂无声。`,
    stressDelta: 0.02,
    anomalyIdToUnlock: null,
    verifiedBlackout: false,
  };
}

/**
 * Finds nearest interactive resident door within horizontal reach.
 */
export function findNearestResidentDoor(
  playerX: number,
  playerZ: number,
  maxRadius = 2.05
): { anchor: ResidentDoorAnchor; distance: number } | null {
  let best: { anchor: ResidentDoorAnchor; distance: number } | null = null;
  for (const anchor of RESIDENT_DOOR_ANCHORS) {
    const dist = Math.hypot(anchor.x - playerX, anchor.z - playerZ);
    if (dist <= maxRadius && (!best || dist < best.distance)) {
      best = { anchor, distance: Number(dist.toFixed(3)) };
    }
  }
  return best;
}

// ================= ACTIVE RULE-TABOO STATE MACHINE (RULE 3 & RULE 4) =================

export type ActiveTabooType = 'red_light_freeze' | 'opera_look_down';
export type TabooPhase = 'grace' | 'enforce' | 'await_stomp' | 'resolved';

export interface ActiveRuleTaboo {
  type: ActiveTabooType;
  phase: TabooPhase;
  elapsedSec: number;
  holdProgressSec: number;
  requiredHoldSec: number;
  graceSec: number;
  isViolating: boolean;
  violationReason: string | null;
}

export function createRuleTaboo(type: ActiveTabooType): ActiveRuleTaboo {
  if (type === 'red_light_freeze') {
    return {
      type,
      phase: 'grace',
      elapsedSec: 0,
      holdProgressSec: 0,
      requiredHoldSec: 3.6,
      graceSec: 1.7,
      isViolating: false,
      violationReason: null,
    };
  }
  return {
    type,
    phase: 'grace',
    elapsedSec: 0,
    holdProgressSec: 0,
    requiredHoldSec: 4.0,
    graceSec: 1.8,
    isViolating: false,
    violationReason: null,
  };
}

export interface TabooStepInput {
  dtSec: number;
  flashlightOn: boolean;
  isStationary: boolean;
  /** Camera pitch in radians (negative = looking down at floor) */
  cameraPitchRad: number;
  justStomped: boolean;
}

export interface TabooStepResult {
  taboo: ActiveRuleTaboo;
  stressDelta: number;
  justResolved: boolean;
  anomalyIdToUnlock: number | null;
  statusMessage: string | null;
}

export const OPERA_LOOK_DOWN_PITCH_RAD = -0.24;

export function stepRuleTaboo(current: ActiveRuleTaboo, input: TabooStepInput): TabooStepResult {
  const dt = Math.max(0, Math.min(0.5, input.dtSec));
  if (current.phase === 'resolved') {
    return {
      taboo: current,
      stressDelta: 0,
      justResolved: false,
      anomalyIdToUnlock: null,
      statusMessage: null,
    };
  }

  const nextElapsed = current.elapsedSec + dt;

  // Rule 3 Phase 2: Red light extinguished — waiting for Space stomp to restore amber light
  if (current.type === 'red_light_freeze' && current.phase === 'await_stomp') {
    if (input.justStomped) {
      return {
        taboo: {
          ...current,
          phase: 'resolved',
          elapsedSec: nextElapsed,
          isViolating: false,
          violationReason: null,
        },
        stressDelta: -0.22,
        justResolved: true,
        anomalyIdToUnlock: 10,
        statusMessage: '跺脚声震亮昏黄声控灯！第三条【红灯屏息】安然度过，已记入异常档案簿。',
      };
    }
    return {
      taboo: {
        ...current,
        elapsedSec: nextElapsed,
        isViolating: false,
        violationReason: null,
      },
      stressDelta: 0,
      justResolved: false,
      anomalyIdToUnlock: null,
      statusMessage: null,
    };
  }

  const inGrace = nextElapsed < current.graceSec;
  let compliant = true;
  let violationReason: string | null = null;

  if (current.type === 'red_light_freeze') {
    if (input.flashlightOn && !input.isStationary) {
      compliant = false;
      violationReason = '立刻按 [F] 关手电并停下脚步！';
    } else if (input.flashlightOn) {
      compliant = false;
      violationReason = '手电仍亮着——立刻按 [F] 关灯！';
    } else if (!input.isStationary) {
      compliant = false;
      violationReason = '红光之下切勿走动——站定不动！';
    }
  } else {
    // opera_look_down: must tilt camera pitch downward
    if (input.cameraPitchRad > OPERA_LOOK_DOWN_PITCH_RAD) {
      compliant = false;
      violationReason = '快压低鼠标视角盯死脚下地砖（低头）！';
    }
  }

  const isViolating = !inGrace && !compliant;
  const nextHold = compliant
    ? Math.min(current.requiredHoldSec, current.holdProgressSec + dt)
    : Math.max(0, current.holdProgressSec - dt * 0.45);
  const stressDelta = isViolating ? dt * 0.24 : compliant ? -dt * 0.03 : 0;

  if (nextHold >= current.requiredHoldSec) {
    if (current.type === 'red_light_freeze') {
      return {
        taboo: {
          ...current,
          phase: 'await_stomp',
          elapsedSec: nextElapsed,
          holdProgressSec: current.requiredHoldSec,
          isViolating: false,
          violationReason: null,
        },
        stressDelta: -0.08,
        justResolved: false,
        anomalyIdToUnlock: null,
        statusMessage: '血红灯光已自行熄灭——现在按 [Space] 用力跺脚震亮黄灯！',
      };
    }

    return {
      taboo: {
        ...current,
        phase: 'resolved',
        elapsedSec: nextElapsed,
        holdProgressSec: current.requiredHoldSec,
        isViolating: false,
        violationReason: null,
      },
      stressDelta: -0.2,
      justResolved: true,
      anomalyIdToUnlock: 11,
      statusMessage: '戏曲唱腔渐行渐远……第四条【非礼勿视】安然度过，已记入异常档案簿。',
    };
  }

  return {
    taboo: {
      ...current,
      phase: inGrace ? 'grace' : 'enforce',
      elapsedSec: nextElapsed,
      holdProgressSec: Number(nextHold.toFixed(3)),
      isViolating,
      violationReason: compliant ? null : violationReason,
    },
    stressDelta,
    justResolved: false,
    anomalyIdToUnlock: null,
    statusMessage: null,
  };
}

/**
 * Determines whether the player earns the True Ending («404 结案») or Normal Ending («侥幸下班»)
 * upon completing 7F rooftop patrol.
 */
export function evaluateEnding(
  discoveredAnomalyCount: number,
  collectedNoteCount: number
): EndingKind {
  if (collectedNoteCount >= 3 || discoveredAnomalyCount >= 4) {
    return 'true';
  }
  return 'normal';
}

export interface DoorInteractEvaluation {
  action: 'close' | 'open' | 'unlock_and_open' | 'locked';
  message: string;
}

/**
 * Pure rule evaluator for pressing [E] on any interactive room/iron/404 door.
 */
export function evaluateDoorInteract(
  door: CompiledDoorSpec,
  isOpen: boolean,
  isUnlocked: boolean,
  hasRequiredKey: boolean
): DoorInteractEvaluation {
  if (isOpen) {
    return {
      action: 'close',
      message: `反手掩上了「${door.label}」。`,
    };
  }
  if (door.lockedByKeyId && !isUnlocked) {
    if (hasRequiredKey) {
      return {
        action: 'unlock_and_open',
        message: `用「${door.requiredKeyLabel ?? '钥匙'}」拧开了锈蚀挂锁，推开「${door.label}」。`,
      };
    }
    return {
      action: 'locked',
      message: `「${door.label}」挂着生锈大铁锁——需先在同层房间搜寻「${door.requiredKeyLabel ?? '钥匙'}」。`,
    };
  }
  return {
    action: 'open',
    message: `吱呀一声推开了「${door.label}」。`,
  };
}

/**
 * Pure gate determining whether the stairwell ascent / final rooftop signoff is unlocked.
 */
export function canAscendFloor(
  checkedMeterCount: number,
  totalMeterCount: number,
  hasBreaker: boolean,
  powerRestored: boolean
): { allowed: boolean; reason: string | null } {
  if (checkedMeterCount < totalMeterCount) {
    return {
      allowed: false,
      reason: `本层尚有 ${totalMeterCount - checkedMeterCount} 处电表未核验，请继续搜寻各房间电表箱。`,
    };
  }
  if (hasBreaker && !powerRestored) {
    return {
      allowed: false,
      reason: '本层安全出口铁门断电闭锁——请先进入配电房拉合总配电闸！',
    };
  }
  return { allowed: true, reason: null };
}

