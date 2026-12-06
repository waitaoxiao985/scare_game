import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_GAME_SETTINGS,
  getGraphicsQualityPreset,
  isWebDownloadOnlyMode,
  loadGameSettings,
  sanitizeGameSettings,
  saveGameSettings,
  type GameSettings,
} from './gameSettings';

test('sanitizeGameSettings clamps out-of-range numeric fields and recovers invalid enums', () => {
  const cleaned = sanitizeGameSettings({
    graphicsQuality: 'ultra-fake' as unknown as GameSettings['graphicsQuality'],
    fov: 150,
    mouseSensitivity: -2,
    invertY: true,
    masterVolume: 999,
  });

  assert.equal(cleaned.graphicsQuality, DEFAULT_GAME_SETTINGS.graphicsQuality);
  assert.equal(DEFAULT_GAME_SETTINGS.graphicsQuality, 'medium');
  assert.equal(cleaned.fov, 88);
  assert.equal(cleaned.mouseSensitivity, 0.3);
  assert.equal(cleaned.invertY, true);
  assert.equal(cleaned.masterVolume, 100);
  assert.equal(cleaned.showFps, false);

  const lowBounds = sanitizeGameSettings({
    graphicsQuality: 'low',
    fov: 20,
    mouseSensitivity: 8.5,
    masterVolume: -15,
  });
  assert.equal(lowBounds.graphicsQuality, 'low');
  assert.equal(lowBounds.fov, 60);
  assert.equal(lowBounds.mouseSensitivity, 2.5);
  assert.equal(lowBounds.masterVolume, 0);
});

test('getGraphicsQualityPreset orders pixel ratio monotonically from low to high', () => {
  const low = getGraphicsQualityPreset('low');
  const medium = getGraphicsQualityPreset('medium');
  const high = getGraphicsQualityPreset('high');

  assert.equal(low.enablePostProcessing, false);
  assert.equal(medium.enablePostProcessing, true);
  assert.equal(high.enablePostProcessing, true);
  assert.ok(low.maxPixelRatio < medium.maxPixelRatio);
  assert.ok(medium.maxPixelRatio < high.maxPixelRatio);
  assert.ok(low.shadowMapSize < medium.shadowMapSize && medium.shadowMapSize < high.shadowMapSize);
  assert.ok(low.wetnessQuality < medium.wetnessQuality && medium.wetnessQuality < high.wetnessQuality);
  assert.ok(low.dustDrawRatio < medium.dustDrawRatio && medium.dustDrawRatio < high.dustDrawRatio);
  assert.ok(low.bloomScale < medium.bloomScale && medium.bloomScale < high.bloomScale);
});

test('saveGameSettings and loadGameSettings round-trip cleanly with storage fallback', () => {
  const memory = new Map<string, string>();
  const mockStorage = {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => {
      memory.set(key, value);
    },
  };

  const saved = saveGameSettings(
    {
      graphicsQuality: 'medium',
      fov: 76,
      mouseSensitivity: 1.45,
      invertY: true,
      masterVolume: 62,
      showFps: true,
      crosshairEnabled: true,
      crosshairStyle: 'ring',
      crosshairSize: 5,
      crosshairColor: 'amber',
      crosshairOpacity: 0.7,
      mouseDeadzone: 0.4,
      mouseSmoothing: 0.25,
      mouseAcceleration: 0.15,
      hudTextSize: 'large',
    },
    mockStorage
  );

  const loaded = loadGameSettings(mockStorage);
  assert.deepEqual(loaded, saved);
  assert.equal(loaded.fov, 76);
  assert.equal(loaded.mouseSensitivity, 1.45);
  assert.equal(loaded.invertY, true);
  assert.equal(loaded.masterVolume, 62);
  assert.equal(loaded.showFps, true);
  assert.equal(loaded.crosshairStyle, 'ring');
  assert.equal(loaded.crosshairColor, 'amber');
  assert.equal(loaded.crosshairOpacity, 0.7);
  assert.equal(loaded.mouseDeadzone, 0.4);
  assert.equal(loaded.mouseSmoothing, 0.25);
  assert.equal(loaded.mouseAcceleration, 0.15);
  assert.equal(loaded.hudTextSize, 'large');
});

test('sanitizeGameSettings clamps crosshair and mouse-feel fields to safe defaults', () => {
  const cleaned = sanitizeGameSettings({
    crosshairEnabled: 'yes' as unknown as boolean,
    crosshairStyle: 'triangle' as unknown as GameSettings['crosshairStyle'],
    crosshairSize: 99,
    crosshairColor: 'rainbow' as unknown as GameSettings['crosshairColor'],
    crosshairOpacity: -1,
    mouseDeadzone: 9,
    mouseSmoothing: 2,
    mouseAcceleration: -3,
  });

  assert.equal(cleaned.crosshairEnabled, DEFAULT_GAME_SETTINGS.crosshairEnabled);
  assert.equal(cleaned.crosshairStyle, 'dot');
  assert.equal(cleaned.crosshairSize, 12);
  assert.equal(cleaned.crosshairColor, 'bone');
  assert.equal(cleaned.crosshairOpacity, 0.05);
  assert.equal(cleaned.mouseDeadzone, 4);
  assert.equal(cleaned.mouseSmoothing, 0.9);
  assert.equal(cleaned.mouseAcceleration, 0);
  assert.equal(cleaned.hudTextSize, 'standard');

  const legacy = sanitizeGameSettings({ fov: 70, mouseSensitivity: 1 });
  assert.equal(legacy.crosshairStyle, 'dot');
  assert.equal(legacy.crosshairSize, 4);
  assert.equal(legacy.crosshairOpacity, 0.6);
  assert.equal(legacy.mouseDeadzone, 0);
  assert.equal(DEFAULT_GAME_SETTINGS.hudTextSize, 'standard');
});

test('isWebDownloadOnlyMode restricts public web hosts while allowing Electron and localhost dev', () => {
  assert.equal(
    isWebDownloadOnlyMode({ isDesktop: true, hostname: 'waitaoxiao985.github.io', search: '' }),
    false
  );
  assert.equal(
    isWebDownloadOnlyMode({ isDesktop: false, hostname: 'waitaoxiao985.github.io', search: '' }),
    true
  );
  assert.equal(
    isWebDownloadOnlyMode({ isDesktop: false, hostname: 'localhost', search: '' }),
    false
  );
  assert.equal(
    isWebDownloadOnlyMode({ isDesktop: false, hostname: '127.0.0.1', search: '?downloadOnly=1' }),
    true
  );
  assert.equal(
    isWebDownloadOnlyMode({ isDesktop: false, hostname: 'waitaoxiao985.github.io', search: '?play=1' }),
    false
  );
});
