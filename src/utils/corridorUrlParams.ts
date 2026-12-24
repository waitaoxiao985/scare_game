/**
 * @module corridorUrlParams
 * Pure URL debug-query parsers and floor clock formatter used by `CorridorPreview`.
 * Zero React/DOM dependencies (pass an explicit `search` string in unit tests).
 */

import { FLOOR_THEMES } from '../scene/floorTheme';
import { BATTERY_CONFIG } from './batteryEngine';
import { createRuleTaboo, type ActiveRuleTaboo } from './ruleEngine';

export type DoorTransitionCause = 'entry' | 'floor_swap';

const MAX_FLOOR = FLOOR_THEMES.length;

function getSearchParams(search?: string): URLSearchParams | null {
  if (typeof search === 'string') {
    return new URLSearchParams(search);
  }
  if (typeof window === 'undefined') return null;
  return new URLSearchParams(window.location.search);
}

/** ?battery=0..100 — overrides initial flashlight battery percentage. */
export function parseInitialBatteryFromUrl(search?: string): number {
  const raw = getSearchParams(search)?.get('battery');
  if (!raw) return BATTERY_CONFIG.maxPercent;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return BATTERY_CONFIG.maxPercent;
  return Number(Math.max(0, Math.min(BATTERY_CONFIG.maxPercent, parsed)).toFixed(2));
}

/** ?stress=0..1 — overrides initial acute stress level. */
export function parseInitialStressFromUrl(search?: string): number {
  const raw = getSearchParams(search)?.get('stress');
  if (!raw) return 0;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return 0;
  return Math.max(0, Math.min(1, parsed));
}

/** ?floor=1..7 — jump straight to a floor's theme (debug / screenshot friendly). */
export function parseInitialFloorFromUrl(search?: string): number {
  const raw = getSearchParams(search)?.get('floor');
  if (!raw) return 1;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return 1;
  return Math.max(1, Math.min(MAX_FLOOR, Math.round(parsed)));
}

/** ?taboo=red | ?taboo=opera — start directly inside an active Rule 3/4 taboo (test/demo helper). */
export function parseInitialTabooFromUrl(search?: string): ActiveRuleTaboo | null {
  const raw = getSearchParams(search)?.get('taboo');
  if (raw === 'red') return createRuleTaboo('red_light_freeze');
  if (raw === 'opera') return createRuleTaboo('opera_look_down');
  return null;
}

/**
 * ?debugmeters=1 — 自动化验收用：开局把当前楼层电表全部标记为已核验，
 * 让 CDP 脚本不必先跑完整巡表流程即可测「上楼 → 换层演出」动线。
 */
export function parseDebugAllMetersFromUrl(search?: string): boolean {
  return getSearchParams(search)?.get('debugmeters') === '1';
}

/**
 * ?notriggers=1 — 关闭随机恐怖事件调度（性能验收 / 截图用）。
 * 只影响"随机触发"，不影响玩家主动交互，默认行为不变。
 */
export function parseDisableRandomTriggersFromUrl(search?: string): boolean {
  return getSearchParams(search)?.get('notriggers') === '1';
}

/**
 * ?doortransition=0 — 关闭进楼 / 换层的「推开防火门」演出（回归调试与无障碍验证用）。
 * skipboot=1 属自动化参数，同样跳过开场过场，避免旧回归脚本被 2.3s 演出吞键。
 */
export function isDoorTransitionDisabledFromUrl(search?: string): boolean {
  const params = getSearchParams(search);
  if (!params) return false;
  return params.get('doortransition') === '0' || params.get('skipboot') === '1';
}

/** ?doortransition=swap — 自动化验证用：首帧就绪后按「换层」档位重放同一段推门演出。 */
export function parseDoorTransitionForcedCauseFromUrl(search?: string): DoorTransitionCause | null {
  return getSearchParams(search)?.get('doortransition') === 'swap' ? 'floor_swap' : null;
}

/**
 * ?corruptintro=1 — 强制触发「受损磁带倒地马赛克 → 3D 缓慢站起」入层过场（用于独立验收）。
 * 常规从暗室插带进入楼层默认触发；`?autostart=1` 且未带本参数时跳过以兼容既有脚本。
 */
export function parseCorruptIntroFromUrl(search?: string): boolean {
  return getSearchParams(search)?.get('corruptintro') === '1';
}

/** Maps floor number (1F–7F) onto the patrol timeline (1999-11-27 00:05 → 05:55). */
export function formatClockForFloor(floor: number): string {
  const totalMin = 5 + Math.round(((floor - 1) / (MAX_FLOOR - 1)) * 350);
  const hh = Math.floor(totalMin / 60) % 24;
  const mm = totalMin % 60;
  return `1999-11-27 ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}
