import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BUCKSHOT_PIXEL_DEFAULTS,
  TAPE_PIXEL_TARGET_HEIGHT,
  computeTapePixelBufferSize,
  computeVhsRetroUniforms,
  createDeskVhsRetroUniforms,
  formatVcrTapeCode,
} from './pixelRetroEngine';

test('computeTapePixelBufferSize locks vertical height to 270p (480x270 on 16:9) for Buckshot pixel look', () => {
  assert.equal(TAPE_PIXEL_TARGET_HEIGHT, 270);
  assert.equal(BUCKSHOT_PIXEL_DEFAULTS.width, 480);
  assert.equal(BUCKSHOT_PIXEL_DEFAULTS.height, 270);
  assert.equal(BUCKSHOT_PIXEL_DEFAULTS.colorLevels, 12.0);
  assert.equal(BUCKSHOT_PIXEL_DEFAULTS.minRoughness, 0.78);

  const hd = computeTapePixelBufferSize(1920, 1080);
  assert.equal(hd.width, 480);
  assert.equal(hd.height, 270);
  assert.ok(Math.abs(hd.dprScale - 270 / 1080) < 0.001);

  const laptop = computeTapePixelBufferSize(1280, 720);
  assert.equal(laptop.width, 480);
  assert.equal(laptop.height, 270);
  assert.ok(Math.abs(laptop.dprScale - 270 / 720) < 0.001);

  const qhd = computeTapePixelBufferSize(2560, 1440);
  assert.equal(qhd.width, 480);
  assert.equal(qhd.height, 270);
  assert.ok(qhd.dprScale < hd.dprScale);
  assert.ok(qhd.dprScale >= 0.1 && qhd.dprScale <= 1);
});

test('computeTapePixelBufferSize clamps width [320,640], height [200,300], and invalid inputs safely', () => {
  const ultrawide = computeTapePixelBufferSize(4000, 800, 270);
  assert.equal(ultrawide.width, 640);
  assert.equal(ultrawide.height, 270);

  const narrow = computeTapePixelBufferSize(300, 900, 270);
  assert.equal(narrow.width, 320);
  assert.equal(narrow.height, 270);

  const clampedLow = computeTapePixelBufferSize(1280, 720, 100);
  assert.equal(clampedLow.height, 200);

  const clampedHigh = computeTapePixelBufferSize(1280, 720, 999);
  assert.equal(clampedHigh.height, 300);

  const tinyViewport = computeTapePixelBufferSize(320, 180, 270);
  assert.equal(tinyViewport.dprScale, 1);

  const invalid = computeTapePixelBufferSize(Number.NaN, -10, Number.NaN);
  assert.equal(invalid.width, 480);
  assert.equal(invalid.height, 270);
  assert.ok(Number.isFinite(invalid.dprScale));
});

test('computeVhsRetroUniforms delivers coarse 10-14 colorLevels and strong 0.95-1.15 Bayer dither', () => {
  const calm = computeVhsRetroUniforms({
    width: 480,
    height: 270,
    tension: 0.02,
    triggerIntensity: 0,
    ghostGazeIntensity: 0,
    overloadRatio: 0,
  });

  const panic = computeVhsRetroUniforms({
    width: 480,
    height: 270,
    tension: 0.9,
    triggerIntensity: 0.85,
    ghostGazeIntensity: 0.8,
    overloadRatio: 0.75,
  });

  assert.equal(calm.pixelResolutionX, 480);
  assert.equal(calm.pixelResolutionY, 270);
  assert.ok(calm.colorLevels >= 12 && calm.colorLevels <= 14);
  assert.ok(panic.colorLevels >= 10 && panic.colorLevels < calm.colorLevels);
  assert.ok(calm.ditherStrength >= 0.95 && calm.ditherStrength <= 1.02);
  assert.ok(panic.ditherStrength > calm.ditherStrength && panic.ditherStrength <= 1.15);
  assert.ok(calm.vhsTracking >= 0.1 && calm.vhsTracking <= 0.15);
  assert.ok(panic.vhsTracking > calm.vhsTracking * 4);
  assert.ok(panic.scanlineStrength >= calm.scanlineStrength && panic.scanlineStrength <= 0.18);
  assert.ok(panic.crtCurvature >= calm.crtCurvature && panic.crtCurvature <= 0.064);
});

test('createDeskVhsRetroUniforms matches Buckshot pixel universe with restrained desk tracking', () => {
  const desk = createDeskVhsRetroUniforms(480, 270);
  assert.equal(desk.pixelResolutionX, 480);
  assert.equal(desk.pixelResolutionY, 270);
  assert.equal(desk.colorLevels, 12.0);
  assert.ok(desk.ditherStrength >= 0.95 && desk.ditherStrength <= 1.15);
  assert.ok(desk.vhsTracking > 0 && desk.vhsTracking <= 0.08);
});

test('computeVhsRetroUniforms safely clamps NaN and out-of-range inputs', () => {
  const safe = computeVhsRetroUniforms({
    width: -100,
    height: Infinity,
    tension: Number.NaN,
    triggerIntensity: 99,
    ghostGazeIntensity: -5,
    overloadRatio: Infinity,
  });

  assert.equal(safe.pixelResolutionX, 480);
  assert.equal(safe.pixelResolutionY, 270);
  assert.ok(Number.isFinite(safe.colorLevels) && safe.colorLevels >= 10 && safe.colorLevels <= 14);
  assert.ok(Number.isFinite(safe.ditherStrength) && safe.ditherStrength >= 0.95 && safe.ditherStrength <= 1.15);
  assert.ok(Number.isFinite(safe.vhsTracking) && safe.vhsTracking <= 0.88);
  assert.ok(Number.isFinite(safe.scanlineStrength) && safe.scanlineStrength <= 0.18);
  assert.ok(Number.isFinite(safe.crtCurvature) && safe.crtCurvature <= 0.064);
});

test('formatVcrTapeCode formats regular floors and prologue consistently', () => {
  assert.equal(formatVcrTapeCode(1), 'TAPE-01 · 1F');
  assert.equal(formatVcrTapeCode(7), 'TAPE-07 · 7F');
  assert.equal(formatVcrTapeCode(12), 'TAPE-12 · 12F');
  assert.equal(formatVcrTapeCode(6, true), 'TAPE-00 · 序章');
  assert.equal(formatVcrTapeCode(0), 'TAPE-00 · 序章');
});
