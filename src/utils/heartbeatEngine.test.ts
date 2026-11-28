import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canPlayHeartbeat,
  computeHeartbeatState,
  HEARTBEAT_CONFIG,
} from './heartbeatEngine';

test('heartbeat starts calm with resting BPM and low volume at patrol entry', () => {
  const state = computeHeartbeatState({
    corridorElapsedSec: 0,
    triggerTimestampsMs: [],
    nowMs: 100_000,
  });
  assert.equal(state.bpm, HEARTBEAT_CONFIG.minBpm);
  assert.equal(state.volume, HEARTBEAT_CONFIG.minVolume);
  assert.equal(state.level, 'calm');
  assert.equal(state.intervalMs, Math.round(60_000 / HEARTBEAT_CONFIG.minBpm));
});

test('staying longer in the corridor monotonically increases BPM and volume while shortening interval', () => {
  const t0 = computeHeartbeatState({ corridorElapsedSec: 0, triggerTimestampsMs: [], nowMs: 100_000 });
  const t30 = computeHeartbeatState({ corridorElapsedSec: 30, triggerTimestampsMs: [], nowMs: 130_000 });
  const t90 = computeHeartbeatState({ corridorElapsedSec: 90, triggerTimestampsMs: [], nowMs: 190_000 });

  assert.ok(t30.bpm > t0.bpm, `Expected t30 BPM (${t30.bpm}) > t0 BPM (${t0.bpm})`);
  assert.ok(t90.bpm > t30.bpm, `Expected t90 BPM (${t90.bpm}) > t30 BPM (${t30.bpm})`);
  assert.ok(t30.volume > t0.volume);
  assert.ok(t90.volume > t30.volume);
  assert.ok(t90.intervalMs < t30.intervalMs && t30.intervalMs < t0.intervalMs);
});

test('frequent random horror triggers spike heartbeat speed and volume and decay as events age', () => {
  const now = 200_000;
  const baseline = computeHeartbeatState({
    corridorElapsedSec: 15,
    triggerTimestampsMs: [],
    nowMs: now,
  });
  const oneEvent = computeHeartbeatState({
    corridorElapsedSec: 15,
    triggerTimestampsMs: [now - 2_000],
    nowMs: now,
  });
  const rapidBurst = computeHeartbeatState({
    corridorElapsedSec: 15,
    triggerTimestampsMs: [now - 14_000, now - 7_000, now - 1_500],
    nowMs: now,
    activeTriggerBoost: 1,
  });
  const agedOut = computeHeartbeatState({
    corridorElapsedSec: 15,
    triggerTimestampsMs: [now - 60_000],
    nowMs: now,
  });

  assert.ok(oneEvent.bpm > baseline.bpm);
  assert.ok(oneEvent.volume > baseline.volume);
  assert.ok(rapidBurst.bpm > oneEvent.bpm);
  assert.ok(rapidBurst.volume > oneEvent.volume);
  assert.equal(rapidBurst.level, 'panic');
  assert.ok(oneEvent.bpm > agedOut.bpm, 'Fresh trigger should elevate BPM more than an aged-out trigger');
  assert.ok(rapidBurst.lubDubGapMs >= 115 && rapidBurst.lubDubGapMs <= 240);
});

test('canPlayHeartbeat permits playback only during unobstructed playing phase', () => {
  assert.equal(canPlayHeartbeat('playing', false, false), true);
  assert.equal(canPlayHeartbeat('title', false, false), false);
  assert.equal(canPlayHeartbeat('paused', false, false), false);
  assert.equal(canPlayHeartbeat('playing', true, false), false);
  assert.equal(canPlayHeartbeat('playing', false, true), false);
});
