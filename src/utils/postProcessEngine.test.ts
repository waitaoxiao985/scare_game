import test from 'node:test';
import assert from 'node:assert/strict';
import { computeHorrorPostParams } from './postProcessEngine';

test('computeHorrorPostParams stays subtle and crisp at calm resting exploration', () => {
  const calm = computeHorrorPostParams({
    heartbeatTension: 0.02,
    ghostGazeIntensity: 0,
    beamHitIntensity: 0,
    triggerIntensity: 0,
    lowBatterySeverity: 0,
    cardiacOverloadRatio: 0,
  });

  assert.ok(calm.grainAmount >= 0.025 && calm.grainAmount <= 0.045);
  assert.ok(calm.chromaShift > 0 && calm.chromaShift <= 0.0015);
  assert.ok(calm.bloomStrength >= 0.3 && calm.bloomStrength <= 0.42);
  assert.equal(calm.lensWarp, 0);
});

test('computeHorrorPostParams escalates RGB chroma shift, grain, and lens warp smoothly under panic and ghost gaze', () => {
  const calm = computeHorrorPostParams({
    heartbeatTension: 0.1,
    ghostGazeIntensity: 0,
    beamHitIntensity: 0,
    triggerIntensity: 0,
    lowBatterySeverity: 0,
    cardiacOverloadRatio: 0,
  });

  const tense = computeHorrorPostParams({
    heartbeatTension: 0.65,
    ghostGazeIntensity: 0.55,
    beamHitIntensity: 0.7,
    triggerIntensity: 0,
    lowBatterySeverity: 0,
    cardiacOverloadRatio: 0,
  });

  const critical = computeHorrorPostParams({
    heartbeatTension: 0.98,
    ghostGazeIntensity: 0.95,
    beamHitIntensity: 1.0,
    triggerIntensity: 0.85,
    lowBatterySeverity: 0.7,
    cardiacOverloadRatio: 0.9,
  });

  assert.ok(tense.chromaShift > calm.chromaShift * 3);
  assert.ok(critical.chromaShift > tense.chromaShift);
  assert.ok(critical.grainAmount > tense.grainAmount);
  assert.ok(critical.lensWarp > tense.lensWarp);
  assert.ok(critical.bloomStrength > calm.bloomStrength);

  // Safe upper bounds so the frame stays readable even at 196 BPM
  assert.ok(critical.chromaShift <= 0.012);
  assert.ok(critical.grainAmount <= 0.115);
  assert.ok(critical.vignetteStrength <= 0.64);
  assert.ok(critical.lensWarp <= 0.042);
});

test('computeHorrorPostParams safely clamps out-of-range and NaN inputs', () => {
  const safe = computeHorrorPostParams({
    heartbeatTension: Number.NaN,
    ghostGazeIntensity: 99,
    beamHitIntensity: -5,
    triggerIntensity: Infinity,
    lowBatterySeverity: -1,
    cardiacOverloadRatio: 5,
  });

  assert.ok(Number.isFinite(safe.chromaShift) && safe.chromaShift <= 0.012);
  assert.ok(Number.isFinite(safe.grainAmount) && safe.grainAmount <= 0.115);
  assert.ok(Number.isFinite(safe.bloomStrength) && safe.bloomStrength <= 0.72);
});
