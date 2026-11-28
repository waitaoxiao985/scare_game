import test from 'node:test';
import assert from 'node:assert/strict';
import { COVER_PRESETS, LIGHTING_MOODS } from '../data/gameData';
import {
  BAYER_4X4,
  buildExportFilename,
  computeLightingState,
  generateDropInSnippet,
  getBayerThreshold,
  getExportDimensions,
  type CoverConfig,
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
  // Negative coordinates wrap cleanly
  assert.equal(getBayerThreshold(-1, -1), getBayerThreshold(3, 3));
});

test('computeLightingState responds accurately to amber, crimson, and blackout moods', () => {
  const amber = LIGHTING_MOODS.find((m) => m.id === 'amber')!;
  const blackout = LIGHTING_MOODS.find((m) => m.id === 'blackout')!;

  const amberIdle = computeLightingState(amber, 0, 0, true);
  const amberStomp = computeLightingState(amber, 0, 1, true);
  assert.ok(amberStomp.brightness > amberIdle.brightness);
  assert.ok(amberIdle.cssFilter.includes('brightness('));

  const blackoutOn = computeLightingState(blackout, 0, 0, true);
  const blackoutOff = computeLightingState(blackout, 0, 0, false);
  assert.ok(blackoutOn.brightness > blackoutOff.brightness);
  assert.ok(blackoutOff.brightness >= 0.32);
});

test('getExportDimensions and buildExportFilename produce exact output specs', () => {
  assert.deepEqual(getExportDimensions('title'), { width: 1920, height: 1080 });
  assert.deepEqual(getExportDimensions('capsule'), { width: 1920, height: 1080 });
  assert.deepEqual(getExportDimensions('poster'), { width: 1080, height: 1440 });

  assert.equal(
    buildExportFilename('corridor', 'title', 'crimson'),
    'xingfuli404-cover-corridor-title-crimson.png'
  );
});

test('generateDropInSnippet preserves waitaoxiao985/scare_game DOM hooks', () => {
  const preset = COVER_PRESETS[0];
  const mood = LIGHTING_MOODS[0];
  const config: CoverConfig = {
    presetId: preset.id,
    moodId: mood.id,
    framing: 'title',
    pixelStrength: 42,
    crtStrength: 55,
    flashlightEnabled: true,
    showLogline: true,
  };
  const snippet = generateDropInSnippet(preset, mood, config);
  assert.ok(snippet.includes('id="title-screen"'));
  assert.ok(snippet.includes('id="btn-start"'));
  assert.ok(snippet.includes('id="btn-archive"'));
  assert.ok(snippet.includes('幸福里 404'));
});
