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

test('computeTapePixelBufferSize locks vertical height to 540p (960x540 on 16:9) for crisp pixel legibility', () => {
  assert.equal(TAPE_PIXEL_TARGET_HEIGHT, 540);
  assert.equal(BUCKSHOT_PIXEL_DEFAULTS.width, 960);
  assert.equal(BUCKSHOT_PIXEL_DEFAULTS.height, 540);
  assert.equal(BUCKSHOT_PIXEL_DEFAULTS.colorLevels, 16.0);
  assert.equal(BUCKSHOT_PIXEL_DEFAULTS.ditherStrength, 0.78);
  assert.equal(BUCKSHOT_PIXEL_DEFAULTS.scanlineStrength, 0.085);
  assert.equal(BUCKSHOT_PIXEL_DEFAULTS.crtCurvature, 0.038);
  assert.equal(BUCKSHOT_PIXEL_DEFAULTS.minRoughness, 0.78);

  const hd = computeTapePixelBufferSize(1920, 1080);
  assert.equal(hd.width, 960);
  assert.equal(hd.height, 540);
  assert.ok(Math.abs(hd.dprScale - 540 / 1080) < 0.001);

  const laptop = computeTapePixelBufferSize(1280, 720);
  assert.equal(laptop.width, 960);
  assert.equal(laptop.height, 540);
  assert.ok(Math.abs(laptop.dprScale - 540 / 720) < 0.001);

  const qhd = computeTapePixelBufferSize(2560, 1440);
  assert.equal(qhd.width, 960);
  assert.equal(qhd.height, 540);
  assert.ok(qhd.dprScale < hd.dprScale);
  assert.ok(qhd.dprScale >= 0.1 && qhd.dprScale <= 1);
});

test('computeTapePixelBufferSize clamps width [640,1024], height [450,560], and invalid inputs safely', () => {
  const ultrawide = computeTapePixelBufferSize(4000, 800, 540);
  assert.equal(ultrawide.width, 1024);
  assert.equal(ultrawide.height, 540);

  const narrow = computeTapePixelBufferSize(300, 900, 540);
  assert.equal(narrow.width, 640);
  assert.equal(narrow.height, 540);

  const clampedLow = computeTapePixelBufferSize(1280, 720, 100);
  assert.equal(clampedLow.height, 450);

  const clampedHigh = computeTapePixelBufferSize(1280, 720, 999);
  assert.equal(clampedHigh.height, 560);

  const tinyViewport = computeTapePixelBufferSize(640, 360, 540);
  assert.equal(tinyViewport.dprScale, 1);

  const invalid = computeTapePixelBufferSize(Number.NaN, -10, Number.NaN);
  assert.equal(invalid.width, 960);
  assert.equal(invalid.height, 540);
  assert.ok(Number.isFinite(invalid.dprScale));
});

test('computeVhsRetroUniforms maps calm -> terror across colorLevels 17->12, dither 0.74->0.94, scanline 0.075->0.125', () => {
  const calm = computeVhsRetroUniforms({
    width: 960,
    height: 540,
    tension: 0,
    triggerIntensity: 0,
    ghostGazeIntensity: 0,
    overloadRatio: 0,
  });

  const panic = computeVhsRetroUniforms({
    width: 960,
    height: 540,
    tension: 0.9,
    triggerIntensity: 0.85,
    ghostGazeIntensity: 0.8,
    overloadRatio: 0.75,
  });

  assert.equal(calm.pixelResolutionX, 960);
  assert.equal(calm.pixelResolutionY, 540);
  assert.equal(calm.colorLevels, 17.0);
  assert.equal(panic.colorLevels, 12.0);
  assert.equal(calm.ditherStrength, 0.74);
  assert.equal(panic.ditherStrength, 0.94);
  assert.equal(calm.scanlineStrength, 0.075);
  assert.equal(panic.scanlineStrength, 0.125);
  assert.ok(calm.vhsTracking >= 0.09 && calm.vhsTracking <= 0.13);
  assert.ok(panic.vhsTracking > calm.vhsTracking * 4);
  assert.ok(calm.crtCurvature >= 0.036 && calm.crtCurvature <= 0.04);
  assert.ok(panic.crtCurvature >= calm.crtCurvature && panic.crtCurvature <= 0.054);
});

test('createDeskVhsRetroUniforms matches 540p pixel defaults with restrained desk tracking', () => {
  const desk = createDeskVhsRetroUniforms(960, 540);
  assert.equal(desk.pixelResolutionX, 960);
  assert.equal(desk.pixelResolutionY, 540);
  assert.equal(desk.colorLevels, 16.0);
  assert.equal(desk.ditherStrength, 0.78);
  assert.ok(desk.vhsTracking > 0 && desk.vhsTracking <= 0.06);
  assert.ok(desk.scanlineStrength <= 0.085);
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

  assert.equal(safe.pixelResolutionX, 960);
  assert.equal(safe.pixelResolutionY, 540);
  assert.ok(Number.isFinite(safe.colorLevels) && safe.colorLevels >= 12 && safe.colorLevels <= 18);
  assert.ok(Number.isFinite(safe.ditherStrength) && safe.ditherStrength >= 0.72 && safe.ditherStrength <= 0.96);
  assert.ok(Number.isFinite(safe.vhsTracking) && safe.vhsTracking <= 0.84);
  assert.ok(Number.isFinite(safe.scanlineStrength) && safe.scanlineStrength >= 0.075 && safe.scanlineStrength <= 0.125);
  assert.ok(Number.isFinite(safe.crtCurvature) && safe.crtCurvature <= 0.054);
});

test('formatVcrTapeCode formats regular floors and prologue consistently', () => {
  assert.equal(formatVcrTapeCode(1), 'TAPE-01 · 1F');
  assert.equal(formatVcrTapeCode(7), 'TAPE-07 · 7F');
  assert.equal(formatVcrTapeCode(12), 'TAPE-12 · 12F');
  assert.equal(formatVcrTapeCode(6, true), 'TAPE-00 · 序章');
  assert.equal(formatVcrTapeCode(0), 'TAPE-00 · 序章');
});
