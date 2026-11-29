/**
 * Persistent localStorage archive store for 《幸福里 404：夜间抄表守则》.
 * Tracks discovered folklore anomalies (IDs 2..13), collected Lao Zhou story notes,
 * patrol run statistics, and unlocked endings ('normal' | 'true').
 */

export const ARCHIVE_STORAGE_KEY = 'xingfuli404.archive.v2';

export type EndingKind = 'normal' | 'true';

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
        new Set(
          obj.endingsUnlocked.filter((e): e is EndingKind => e === 'normal' || e === 'true')
        )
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
