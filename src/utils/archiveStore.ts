/**
 * Persistent localStorage archive store for 《幸福里 404：夜间抄表守则》.
 * Tracks discovered folklore anomalies (IDs 2..13), collected Lao Zhou story notes,
 * patrol run statistics, and unlocked endings ('normal' | 'true' | 'hidden').
 *
 * 图鉴（异常 / 笔记 / 结局）跨周目累计；但结局怎么判定只看**本周目**拿到的线索，
 * 见 ruleEngine.evaluateEnding。
 */

export const ARCHIVE_STORAGE_KEY = 'xingfuli404.archive.v2';

/**
 * - normal：侥幸下班（没带齐六页就下了楼）
 * - true：404 结案（标记全楼总表，并把老周六页纸带出楼）
 * - hidden：顶替（在全楼总表上签了字）
 */
export type EndingKind = 'normal' | 'true' | 'hidden';

export const ENDING_KINDS: readonly EndingKind[] = ['normal', 'true', 'hidden'];

function isEndingKind(value: unknown): value is EndingKind {
  return value === 'normal' || value === 'true' || value === 'hidden';
}

export interface PersistentArchiveState {
  unlockedAnomalyIds: number[];
  collectedNoteIds: string[];
  runs: number;
  deaths: number;
  maxFloorReached: number;
  endingsUnlocked: EndingKind[];
}

export const EMPTY_ARCHIVE_STATE: PersistentArchiveState = {
  unlockedAnomalyIds: [],
  collectedNoteIds: [],
  runs: 0,
  deaths: 0,
  maxFloorReached: 1,
  endingsUnlocked: [],
};

function sanitizeArchive(raw: unknown): PersistentArchiveState {
  if (!raw || typeof raw !== 'object') return { ...EMPTY_ARCHIVE_STATE };
  const obj = raw as Record<string, unknown>;
  const anomalyIds = Array.isArray(obj.unlockedAnomalyIds)
    ? Array.from(
        new Set(
          obj.unlockedAnomalyIds
            .map(Number)
            .filter((n) => Number.isInteger(n) && n >= 2 && n <= 13)
        )
      ).sort((a, b) => a - b)
    : [];
  const noteIds = Array.isArray(obj.collectedNoteIds)
    ? Array.from(new Set(obj.collectedNoteIds.filter((s): s is string => typeof s === 'string')))
    : [];
  const endings = Array.isArray(obj.endingsUnlocked)
    ? Array.from(
        new Set(obj.endingsUnlocked.filter((e): e is EndingKind => isEndingKind(e)))
      )
    : [];

  return {
    unlockedAnomalyIds: anomalyIds,
    collectedNoteIds: noteIds,
    runs: typeof obj.runs === 'number' && Number.isFinite(obj.runs) ? Math.max(0, Math.floor(obj.runs)) : 0,
    deaths:
      typeof obj.deaths === 'number' && Number.isFinite(obj.deaths) ? Math.max(0, Math.floor(obj.deaths)) : 0,
    maxFloorReached:
      typeof obj.maxFloorReached === 'number' && Number.isFinite(obj.maxFloorReached)
        ? Math.max(1, Math.min(7, Math.floor(obj.maxFloorReached)))
        : 1,
    endingsUnlocked: endings,
  };
}

export function loadArchiveState(storage?: Pick<Storage, 'getItem'>): PersistentArchiveState {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    if (!store) return { ...EMPTY_ARCHIVE_STATE };
    const raw = store.getItem(ARCHIVE_STORAGE_KEY);
    if (!raw) return { ...EMPTY_ARCHIVE_STATE };
    return sanitizeArchive(JSON.parse(raw));
  } catch {
    return { ...EMPTY_ARCHIVE_STATE };
  }
}

export function saveArchiveState(
  state: PersistentArchiveState,
  storage?: Pick<Storage, 'setItem'>
): PersistentArchiveState {
  const clean = sanitizeArchive(state);
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    store?.setItem(ARCHIVE_STORAGE_KEY, JSON.stringify(clean));
  } catch {
    // Ignore quota or private-browsing storage errors
  }
  return clean;
}

export function unlockAnomalyInArchive(
  current: PersistentArchiveState,
  anomalyId: number
): { next: PersistentArchiveState; isNew: boolean } {
  if (!Number.isInteger(anomalyId) || anomalyId < 2 || anomalyId > 13) {
    return { next: current, isNew: false };
  }
  if (current.unlockedAnomalyIds.includes(anomalyId)) {
    return { next: current, isNew: false };
  }
  const next: PersistentArchiveState = {
    ...current,
    unlockedAnomalyIds: [...current.unlockedAnomalyIds, anomalyId].sort((a, b) => a - b),
  };
  return { next, isNew: true };
}

export function unlockNoteInArchive(
  current: PersistentArchiveState,
  noteId: string
): { next: PersistentArchiveState; isNew: boolean } {
  if (!noteId || current.collectedNoteIds.includes(noteId)) {
    return { next: current, isNew: false };
  }
  const next: PersistentArchiveState = {
    ...current,
    collectedNoteIds: [...current.collectedNoteIds, noteId],
  };
  return { next, isNew: true };
}

export function recordRunCompletionInArchive(
  current: PersistentArchiveState,
  ending: EndingKind,
  floorReached: number
): PersistentArchiveState {
  const endings = current.endingsUnlocked.includes(ending)
    ? current.endingsUnlocked
    : [...current.endingsUnlocked, ending];
  return {
    ...current,
    runs: current.runs + 1,
    maxFloorReached: Math.max(current.maxFloorReached, Math.min(7, floorReached)),
    endingsUnlocked: endings,
  };
}

export function recordDeathInArchive(
  current: PersistentArchiveState,
  floorReached: number
): PersistentArchiveState {
  return {
    ...current,
    deaths: current.deaths + 1,
    maxFloorReached: Math.max(current.maxFloorReached, Math.min(7, floorReached)),
  };
}

export function clearArchiveState(storage?: Pick<Storage, 'removeItem'>): PersistentArchiveState {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    store?.removeItem(ARCHIVE_STORAGE_KEY);
  } catch {
    // Ignore storage removal errors
  }
  return { ...EMPTY_ARCHIVE_STATE };
}

// ================= PER-FLOOR AUTO-CHECKPOINT =================

export const RUN_CHECKPOINT_STORAGE_KEY = 'xingfuli404.checkpoint.v1';

export interface RunCheckpoint {
  floorNumber: number;
  thisRunNoteIds: string[];
  batteryPercent: number;
  walkiePlayedBeatIds: string[];
  walkieStanceCounts: { probe: number; comply: number; defy: number; silent: number };
  savedAt: number;
}

function sanitizeNonNegInt(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
}

function sanitizeStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return Array.from(
    new Set(value.filter((item): item is string => typeof item === 'string' && item.length > 0))
  );
}

function sanitizeRunCheckpoint(raw: unknown): RunCheckpoint | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.floorNumber !== 'number' || !Number.isFinite(obj.floorNumber)) {
    return null;
  }
  const floorNumber = Math.max(2, Math.min(7, Math.floor(obj.floorNumber)));
  const rawBattery =
    typeof obj.batteryPercent === 'number' && Number.isFinite(obj.batteryPercent)
      ? obj.batteryPercent
      : 55;
  const batteryPercent = Math.max(55, Math.min(100, Math.round(rawBattery)));
  const rawStances =
    obj.walkieStanceCounts && typeof obj.walkieStanceCounts === 'object'
      ? (obj.walkieStanceCounts as Record<string, unknown>)
      : {};
  const savedAt =
    typeof obj.savedAt === 'number' && Number.isFinite(obj.savedAt)
      ? Math.max(0, Math.floor(obj.savedAt))
      : 0;

  return {
    floorNumber,
    thisRunNoteIds: sanitizeStringArray(obj.thisRunNoteIds),
    batteryPercent,
    walkiePlayedBeatIds: sanitizeStringArray(obj.walkiePlayedBeatIds),
    walkieStanceCounts: {
      probe: sanitizeNonNegInt(rawStances.probe),
      comply: sanitizeNonNegInt(rawStances.comply),
      defy: sanitizeNonNegInt(rawStances.defy),
      silent: sanitizeNonNegInt(rawStances.silent),
    },
    savedAt,
  };
}

export function saveRunCheckpoint(
  cp: RunCheckpoint,
  storage?: Pick<Storage, 'setItem'>
): RunCheckpoint {
  const clean = sanitizeRunCheckpoint(cp) ?? {
    floorNumber: 2,
    thisRunNoteIds: [],
    batteryPercent: 55,
    walkiePlayedBeatIds: [],
    walkieStanceCounts: { probe: 0, comply: 0, defy: 0, silent: 0 },
    savedAt: 0,
  };
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    store?.setItem(RUN_CHECKPOINT_STORAGE_KEY, JSON.stringify(clean));
  } catch {
    // Ignore quota or private-browsing storage errors
  }
  return clean;
}

export function loadRunCheckpoint(storage?: Pick<Storage, 'getItem'>): RunCheckpoint | null {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    if (!store) return null;
    const raw = store.getItem(RUN_CHECKPOINT_STORAGE_KEY);
    if (!raw) return null;
    return sanitizeRunCheckpoint(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function clearRunCheckpoint(storage?: Pick<Storage, 'removeItem'>): void {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    store?.removeItem(RUN_CHECKPOINT_STORAGE_KEY);
  } catch {
    // Ignore storage removal errors
  }
}
