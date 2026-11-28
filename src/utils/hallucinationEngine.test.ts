import test from 'node:test';
import assert from 'node:assert/strict';
import {
  advanceDarknessExposure,
  canTriggerHallucination,
  computeNextHallucinationDelay,
  HALLUCINATION_CONFIG,
  HALLUCINATION_EFFECTS,
  pickNextHallucinationEffect,
} from './hallucinationEngine';

test('advanceDarknessExposure accumulates in darkness and recovers faster in light', () => {
  const afterDark = advanceDarknessExposure(0, true, 4);
  assert.equal(afterDark, 4);

  const deeperDark = advanceDarknessExposure(afterDark, true, 3);
  assert.equal(deeperDark, 7);

  const recovering = advanceDarknessExposure(deeperDark, false, 2);
  assert.equal(recovering, 2);

  const clampedFloor = advanceDarknessExposure(recovering, false, 5);
  assert.equal(clampedFloor, 0);
});

test('canTriggerHallucination enforces unobstructed playing phase, darkness, and threshold', () => {
  const threshold = HALLUCINATION_CONFIG.darknessThresholdSec;
  assert.equal(canTriggerHallucination('playing', false, false, true, threshold), true);
  assert.equal(canTriggerHallucination('playing', false, false, true, threshold - 0.1), false);
  assert.equal(canTriggerHallucination('playing', false, false, false, threshold + 10), false);
  assert.equal(canTriggerHallucination('paused', false, false, true, threshold + 10), false);
  assert.equal(canTriggerHallucination('title', false, false, true, threshold + 10), false);
  assert.equal(canTriggerHallucination('playing', true, false, true, threshold + 10), false);
});

test('computeNextHallucinationDelay tightens as darkness duration deepens', () => {
  const earlyMid = computeNextHallucinationDelay(HALLUCINATION_CONFIG.darknessThresholdSec, () => 0.5);
  const deepMid = computeNextHallucinationDelay(HALLUCINATION_CONFIG.maxDarknessSec, () => 0.5);

  assert.ok(earlyMid >= HALLUCINATION_CONFIG.minDelayMs && earlyMid <= HALLUCINATION_CONFIG.maxDelayMs);
  assert.ok(deepMid >= HALLUCINATION_CONFIG.minDelayMs && deepMid <= HALLUCINATION_CONFIG.maxDelayMs);
  assert.ok(deepMid < earlyMid, `Expected deep darkness delay (${deepMid}) < early delay (${earlyMid})`);
});

test('pickNextHallucinationEffect avoids repeating the previous effect and returns valid CSS filters', () => {
  for (const effect of HALLUCINATION_EFFECTS) {
    assert.ok(effect.cssFilter.length > 0);
    assert.ok(effect.noiseOpacity > 0 && effect.noiseOpacity <= 1);
    const next = pickNextHallucinationEffect(effect.id, () => 0.35);
    assert.notEqual(next.id, effect.id);
  }
});
