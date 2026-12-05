'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const {
  FORCE_FULLSCREEN_MARKER,
  LAST_RUN_VERSION_FILE,
  consumeForceFullscreenMarker,
  displayModeFile,
  forceFullscreenMarkerFile,
  lastRunVersionFile,
  readDisplayModePreference,
  readLastRunVersion,
  resolveStartupDisplayMode,
  writeDisplayModePreference,
  writeLastRunVersion,
} = require('./displayMode.cjs');

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'xfl-display-mode-'));
}

function writeJson(file, value) {
  fs.writeFileSync(file, JSON.stringify(value), 'utf8');
}

test('missing preference defaults to fullscreen', (t) => {
  const dir = makeTempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  assert.equal(readDisplayModePreference(dir), 'fullscreen');
});

test('legacy or malformed preference defaults to fullscreen', (t) => {
  const dir = makeTempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  writeJson(displayModeFile(dir), { displayMode: 'window' });
  assert.equal(readDisplayModePreference(dir), 'fullscreen');

  fs.writeFileSync(displayModeFile(dir), '{not json', 'utf8');
  assert.equal(readDisplayModePreference(dir), 'fullscreen');
});

test('explicit current-schema window preference is honored', (t) => {
  const dir = makeTempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  writeJson(displayModeFile(dir), { mode: 'window' });
  assert.equal(readDisplayModePreference(dir), 'window');
});

test('install marker forces fullscreen once and is consumed', (t) => {
  const dir = makeTempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  writeJson(displayModeFile(dir), { mode: 'window' });
  writeLastRunVersion(dir, '2.13.0');
  fs.writeFileSync(forceFullscreenMarkerFile(dir), '1', 'utf8');

  assert.deepEqual(resolveStartupDisplayMode(dir, '2.13.0'), {
    fullscreen: true,
    forcedByInstall: true,
    forcedByVersion: false,
  });
  assert.equal(fs.existsSync(forceFullscreenMarkerFile(dir)), false);
  assert.equal(readDisplayModePreference(dir), 'fullscreen');
  assert.equal(readLastRunVersion(dir), '2.13.0');
  writeDisplayModePreference(dir, 'window');
  assert.deepEqual(resolveStartupDisplayMode(dir, '2.13.0'), {
    fullscreen: false,
    forcedByInstall: false,
    forcedByVersion: false,
  });
});

test('window preference survives a normal restart without install marker', (t) => {
  const dir = makeTempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  writeJson(displayModeFile(dir), { mode: 'window' });
  writeLastRunVersion(dir, '2.13.0');
  assert.deepEqual(resolveStartupDisplayMode(dir, '2.13.0'), {
    fullscreen: false,
    forcedByInstall: false,
    forcedByVersion: false,
  });
});

test('first launch and version upgrades force fullscreen once', (t) => {
  const dir = makeTempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  assert.deepEqual(resolveStartupDisplayMode(dir, '2.13.0'), {
    fullscreen: true,
    forcedByInstall: false,
    forcedByVersion: true,
  });
  assert.equal(readLastRunVersion(dir), '2.13.0');
  assert.equal(readDisplayModePreference(dir), 'fullscreen');

  writeDisplayModePreference(dir, 'window');
  assert.deepEqual(resolveStartupDisplayMode(dir, '2.13.0'), {
    fullscreen: false,
    forcedByInstall: false,
    forcedByVersion: false,
  });

  assert.deepEqual(resolveStartupDisplayMode(dir, '2.13.1'), {
    fullscreen: true,
    forcedByInstall: false,
    forcedByVersion: true,
  });
  assert.equal(readLastRunVersion(dir), '2.13.1');
  assert.equal(readDisplayModePreference(dir), 'fullscreen');
});

test('malformed last-run version is treated as an upgrade', (t) => {
  const dir = makeTempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  fs.writeFileSync(lastRunVersionFile(dir), '{broken', 'utf8');
  writeDisplayModePreference(dir, 'window');
  assert.deepEqual(resolveStartupDisplayMode(dir, '2.13.0'), {
    fullscreen: true,
    forcedByInstall: false,
    forcedByVersion: true,
  });
});

test('preference round-trips and marker helper is idempotent', (t) => {
  const dir = makeTempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  assert.equal(writeDisplayModePreference(dir, 'window'), true);
  assert.equal(readDisplayModePreference(dir), 'window');
  assert.equal(fs.existsSync(path.join(dir, FORCE_FULLSCREEN_MARKER)), false);
  assert.equal(consumeForceFullscreenMarker(dir), false);
  assert.equal(fs.existsSync(path.join(dir, LAST_RUN_VERSION_FILE)), false);
});
