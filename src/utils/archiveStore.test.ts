import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearRunCheckpoint,
  loadRunCheckpoint,
  RUN_CHECKPOINT_STORAGE_KEY,
  saveRunCheckpoint,
  type RunCheckpoint,
} from './archiveStore';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    map,
    storage: {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => void map.set(k, v),
      removeItem: (k: string) => void map.delete(k),
    } as unknown as Storage,
  };
}

test('run checkpoint round-trips cleanly and clamps floorNumber (2..7) and batteryPercent (55..100)', () => {
  assert.equal(RUN_CHECKPOINT_STORAGE_KEY, 'xingfuli404.checkpoint.v1');
  const { storage } = createMemoryStorage();
  assert.equal(loadRunCheckpoint(storage), null);

  // Low floor + critically low battery are safely clamped to prevent softlock / dead-battery reload
  const lowCp: RunCheckpoint = {
    floorNumber: 1,
    thisRunNoteIds: ['note-1f', 'note-1f', 'note-2f'],
    batteryPercent: 12.4,
    walkiePlayedBeatIds: ['beat-1', 'beat-1'],
    walkieStanceCounts: { probe: 2, comply: -1, defy: 1, silent: 0 },
    savedAt: 1700000000000,
  };
  const saved = saveRunCheckpoint(lowCp, storage);
  assert.equal(saved.floorNumber, 2);
  assert.equal(saved.batteryPercent, 55);
  assert.deepEqual(saved.thisRunNoteIds, ['note-1f', 'note-2f']);
  assert.deepEqual(saved.walkiePlayedBeatIds, ['beat-1']);
  assert.deepEqual(saved.walkieStanceCounts, { probe: 2, comply: 0, defy: 1, silent: 0 });

  const reloaded = loadRunCheckpoint(storage);
  assert.deepEqual(reloaded, saved);

  // High out-of-range floor & battery clamp to 7 and 100
  const highSaved = saveRunCheckpoint(
    {
      ...lowCp,
      floorNumber: 9,
      batteryPercent: 145.6,
    },
    storage
  );
  assert.equal(highSaved.floorNumber, 7);
  assert.equal(highSaved.batteryPercent, 100);

  clearRunCheckpoint(storage);
  assert.equal(loadRunCheckpoint(storage), null);
});

test('loadRunCheckpoint tolerates malformed JSON and invalid payloads', () => {
  const { map, storage } = createMemoryStorage();
  map.set(RUN_CHECKPOINT_STORAGE_KEY, '{not-json');
  assert.equal(loadRunCheckpoint(storage), null);

  map.set(RUN_CHECKPOINT_STORAGE_KEY, JSON.stringify({ batteryPercent: 80 }));
  assert.equal(loadRunCheckpoint(storage), null);
});
