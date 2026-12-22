/**
 * @module hudObjective
 * Pure-function minimalist horror HUD objective & crosshair-prompt generator.
 * Enforces short, scannable action verbs (≤ 12 chars) so players never read
 * paragraphs while exploring dark corridors. Zero React / Three.js dependencies.
 */

import type { PrologueStepId } from './prologueEngine';

export interface PrimaryObjectiveInput {
  isPrologue: boolean;
  prologueStep?: PrologueStepId;
  prologueTitle?: string | null;
  prologueUrgent?: boolean;
  floorNumber: number;
  maxFloor: number;
  checkedMeters: number;
  totalMeters: number;
  collectedKeys: number;
  totalKeys: number;
  hasBreaker: boolean;
  powerRestored: boolean;
  hasBlackoutTarget: boolean;
  blackoutVerified: boolean;
  ascendAllowed: boolean;
  isHiding: boolean;
}

export interface PrimaryObjective {
  /** Single crisp action line shown in top-left (no paragraph, no framing chrome). */
  text: string;
  /** Highlights urgent danger goals (e.g. hide in wardrobe). */
  urgent?: boolean;
  /** Marks floor clear / ready to ascend. */
  done?: boolean;
}

export interface ShortInteractPromptInput {
  hidingWardrobe: boolean;
  nearbyNote: boolean;
  nearbyKey: boolean;
  nearbyBattery: boolean;
  nearbyBreakerUnpulled: boolean;
  nearbyMeter: boolean;
  nearbyDoorState: 'none' | 'open' | 'closed' | 'unlockable' | 'locked' | 'fake_disguised' | 'fake_locked';
  nearbyDoorRequiredKey?: string | null;
  nearbyWardrobe: boolean;
  nearbyStairDoor: boolean;
  /** True when the stairwell fire door is already pushed open (E re-holds it). */
  nearbyStairDoorOpen?: boolean;
  nearbyEntranceDoor?: boolean;
  /** True when the 1F unit entrance door is already pushed open (E re-holds it). */
  nearbyEntranceDoorOpen?: boolean;
  isAtStairwell: boolean;
  ascendAllowed: boolean;
  floorNumber: number;
  maxFloor: number;
}

export interface ShortInteractPrompt {
  key: 'E' | 'R';
  verb: string;
  /** Optional ultra-short hint (≤ 8 chars), e.g. missing key name. */
  note?: string;
  /** Combined compact label for accessibility and button text. */
  label: string;
}

/**
 * Derives the SINGLE highest-priority objective for the minimalist top-left HUD.
 */
export function computePrimaryObjective(input: PrimaryObjectiveInput): PrimaryObjective {
  if (input.isHiding) {
    return { text: '屏息躲避', urgent: input.prologueUrgent };
  }

  if (input.isPrologue) {
    const title = (input.prologueTitle ?? '').trim();
    if (title) {
      return { text: title, urgent: Boolean(input.prologueUrgent) };
    }
    return { text: '巡查六楼' };
  }

  if (input.checkedMeters < input.totalMeters) {
    return { text: `查电表 ${input.checkedMeters}/${input.totalMeters}` };
  }

  if (input.totalKeys > 0 && input.collectedKeys < input.totalKeys && !input.ascendAllowed) {
    return { text: `找钥匙 ${input.collectedKeys}/${input.totalKeys}` };
  }

  if (input.hasBreaker && !input.powerRestored) {
    return { text: '拉配电闸' };
  }

  if (input.hasBlackoutTarget && !input.blackoutVerified) {
    return { text: '敲红灯户门' };
  }

  if (input.ascendAllowed) {
    return {
      text: input.floorNumber >= input.maxFloor ? '去天台出口' : `上 ${input.floorNumber + 1}F`,
      done: true,
    };
  }

  return { text: `查电表 ${input.checkedMeters}/${input.totalMeters}` };
}

/**
 * Formats the primary contextual interaction shown directly beneath the center crosshair.
 * Deliberately kept to 2–4 characters so players react by reflex instead of reading.
 */
export function formatShortInteractPrompt(
  input: ShortInteractPromptInput
): ShortInteractPrompt | null {
  if (input.hidingWardrobe) {
    return { key: 'E', verb: '出柜', label: '[E] 出柜' };
  }
  if (input.nearbyNote) {
    return { key: 'E', verb: '拾取笔记', label: '[E] 拾取笔记' };
  }
  if (input.nearbyKey) {
    return { key: 'E', verb: '拿钥匙', label: '[E] 拿钥匙' };
  }
  if (input.nearbyBattery) {
    return { key: 'E', verb: '拿电池', label: '[E] 拿电池' };
  }
  if (input.nearbyBreakerUnpulled) {
    return { key: 'E', verb: '拉闸', label: '[E] 拉闸' };
  }
  if (input.nearbyMeter) {
    return { key: 'E', verb: '查表', label: '[E] 查表' };
  }
  if (input.nearbyDoorState === 'open') {
    return { key: 'E', verb: '关门', label: '[E] 关门' };
  }
  if (input.nearbyDoorState === 'unlockable') {
    return { key: 'E', verb: '开锁', label: '[E] 开锁' };
  }
  if (input.nearbyDoorState === 'locked') {
    const note = input.nearbyDoorRequiredKey ? `需${input.nearbyDoorRequiredKey}` : '需钥匙';
    return { key: 'E', verb: '已上锁', note, label: `[E] 已上锁 · ${note}` };
  }
  if (input.nearbyDoorState === 'closed' || input.nearbyDoorState === 'fake_disguised') {
    return { key: 'E', verb: '推门', label: '[E] 推门' };
  }
  if (input.nearbyDoorState === 'fake_locked') {
    return { key: 'E', verb: '已反锁', note: '按 R 敲门', label: '[E] 已反锁 · 按 R 敲门' };
  }
  if (input.nearbyWardrobe) {
    return { key: 'E', verb: '躲入', label: '[E] 躲入' };
  }
  if (input.nearbyStairDoor) {
    if (input.nearbyStairDoorOpen) {
      return { key: 'E', verb: '撑住门', label: '[E] 撑住门' };
    }
    return { key: 'E', verb: '推防火门', label: '[E] 推防火门' };
  }
  if (input.nearbyEntranceDoor) {
    if (input.nearbyEntranceDoorOpen) {
      return { key: 'E', verb: '撑住门', label: '[E] 撑住门' };
    }
    return { key: 'E', verb: '推单元门', label: '[E] 推单元门' };
  }
  if (input.isAtStairwell) {
    if (input.ascendAllowed) {
      const verb = input.floorNumber >= input.maxFloor ? '结束巡楼' : `上 ${input.floorNumber + 1}F`;
      return { key: 'E', verb, label: `[E] ${verb}` };
    }
    return { key: 'E', verb: '未查完', note: '按 Tab 看进度', label: '[E] 未查完' };
  }
  return null;
}
