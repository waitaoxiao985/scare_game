import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canScheduleHorrorTrigger,
  computeNextTriggerDelay,
  evaluateHorrorEnvelope,
  HORROR_TRIGGER_EVENTS,
  pickNextHorrorEvent,
} from './horrorTriggers';

test('computeNextTriggerDelay stays strictly within [minMs, maxMs]', () => {
  assert.equal(computeNextTriggerDelay(6000, 12000, () => 0), 6000);
  assert.equal(computeNextTriggerDelay(6000, 12000, () => 0.5), 9000);
  const nearMax = computeNextTriggerDelay(6000, 12000, () => 0.999999);
  assert.ok(nearMax >= 6000 && nearMax <= 12000);
  // Clamps inverted or sub-500 bounds safely
  assert.equal(computeNextTriggerDelay(100, 200, () => 0), 500);
});

test('pickNextHorrorEvent never immediately repeats the previous event', () => {
  for (const evt of HORROR_TRIGGER_EVENTS) {
    for (const sample of [0, 0.25, 0.5, 0.75, 0.99]) {
      const picked = pickNextHorrorEvent(evt.id, () => sample);
      assert.notEqual(picked.id, evt.id);
    }
  }
});

test('canScheduleHorrorTrigger only permits scheduling during unobstructed playing phase', () => {
  assert.equal(canScheduleHorrorTrigger('playing', false, false), true);
  assert.equal(canScheduleHorrorTrigger('title', false, false), false);
  assert.equal(canScheduleHorrorTrigger('paused', false, false), false);
  assert.equal(canScheduleHorrorTrigger('playing', true, false), false);
  assert.equal(canScheduleHorrorTrigger('playing', false, true), false);
});

test('evaluateHorrorEnvelope rises quickly, peaks, and decays cleanly to zero', () => {
  const start = evaluateHorrorEnvelope(0, 0.9);
  const peak = evaluateHorrorEnvelope(0.08, 0.9);
  const mid = evaluateHorrorEnvelope(0.5, 0.9);
  const end = evaluateHorrorEnvelope(1, 0.9);

  assert.equal(start.intensity, 0);
  assert.equal(end.intensity, 0);
  assert.ok(peak.intensity > 0.95);
  assert.ok(peak.trauma > mid.trauma && mid.trauma > 0);
});
