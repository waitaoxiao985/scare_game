import test from 'node:test';
import assert from 'node:assert/strict';
import { COVER_PRESETS, LIGHTING_MOODS } from '../data/gameData';
import {
  BAYER_4X4,
  COVER_CAROUSEL_INTERVAL_MS,
  COVER_VOLTAGE_CUT_MS,
  computeLightingState,
  evaluateVoltageCutVeil,
  getBayerThreshold,
  nextCoverSlideIndex,
} from './coverRenderer';

test('BAYER_4X4 matrix contains all 16 unique values 0..15 and normalizes into [-0.5, 0.5)', () => {
  const flat = BAYER_4X4.flat();
  assert.equal(flat.length, 16);
  assert.equal(new Set(flat).size, 16);
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const t = getBayerThreshold(x, y);
      assert.ok(t >= -0.5 && t < 0.5, `threshold out of range at (${x},${y}): ${t}`);
    }
  }
  assert.equal(getBayerThreshold(-1, -1), getBayerThreshold(3, 3));
});

test('COVER_PRESETS contains 4 pure 16:9 slides each mapped to a valid LIGHTING_MOODS entry', () => {
  assert.equal(COVER_PRESETS.length, 4);
  const moodIds = new Set(LIGHTING_MOODS.map((m) => m.id));
  for (const preset of COVER_PRESETS) {
    assert.equal(preset.aspect, '16:9');
    assert.ok(moodIds.has(preset.recommendedMood), `missing mood ${preset.recommendedMood}`);
    assert.ok(preset.lampOrigin.x >= 0 && preset.lampOrigin.x <= 1);
    assert.ok(preset.lampOrigin.y >= 0 && preset.lampOrigin.y <= 1);
  }
});

test('computeLightingState responds accurately to amber, blackout, crimson, and rainstorm moods', () => {
  const amber = LIGHTING_MOODS.find((m) => m.id === 'amber')!;
  const blackout = LIGHTING_MOODS.find((m) => m.id === 'blackout')!;
  const crimson = LIGHTING_MOODS.find((m) => m.id === 'crimson')!;
  const rainstorm = LIGHTING_MOODS.find((m) => m.id === 'rainstorm')!;

  const amberIdle = computeLightingState(amber, 0, 0, true);
  const amberStomp = computeLightingState(amber, 0, 1, true);
  assert.ok(amberStomp.brightness > amberIdle.brightness);
  assert.ok(amberIdle.cssFilter.includes('brightness('));

  const blackoutOn = computeLightingState(blackout, 0, 0, true);
  const blackoutOff = computeLightingState(blackout, 0, 0, false);
  assert.ok(blackoutOn.brightness > blackoutOff.brightness);
  assert.ok(blackoutOff.brightness >= 0.32);

  const crimsonIdle = computeLightingState(crimson, 0, 0, true);
  const rainstormIdle = computeLightingState(rainstorm, 0, 0, true);
  assert.ok(crimsonIdle.brightness > 0.7 && rainstormIdle.brightness > 0.7);
});

test('nextCoverSlideIndex wraps cyclically across 4 carousel slides', () => {
  assert.equal(COVER_CAROUSEL_INTERVAL_MS, 10_000);
  assert.equal(nextCoverSlideIndex(0, 4), 1);
  assert.equal(nextCoverSlideIndex(3, 4), 0);
  assert.equal(nextCoverSlideIndex(0, 4, -1), 3);
  assert.equal(nextCoverSlideIndex(2, 0), 0);
});

test('evaluateVoltageCutVeil reaches dark blackout trough at midpoint and recovers to 0', () => {
  assert.equal(COVER_VOLTAGE_CUT_MS, 350);
  const start = evaluateVoltageCutVeil(0);
  assert.equal(start.darkness, 0);
  assert.equal(start.pastMidpoint, false);
  assert.equal(start.complete, false);

  const mid = evaluateVoltageCutVeil(COVER_VOLTAGE_CUT_MS / 2);
  assert.ok(mid.darkness >= 0.95, `expected deep blackout at midpoint, got ${mid.darkness}`);
  assert.equal(mid.pastMidpoint, true);
  assert.equal(mid.complete, false);

  const end = evaluateVoltageCutVeil(COVER_VOLTAGE_CUT_MS);
  assert.equal(end.darkness, 0);
  assert.equal(end.pastMidpoint, true);
  assert.equal(end.complete, true);
});
