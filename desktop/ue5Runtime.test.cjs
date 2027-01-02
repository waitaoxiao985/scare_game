'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const {
  DEFAULT_FEED_URL,
  UE5_INSTALLED_META_FILE,
  UE5_RUNTIME_DIR_NAME,
  buildUe5LaunchArgs,
  checkFreeDiskSpace,
  computeFileSha256,
  computeRuntimeStatus,
  createUe5RuntimeController,
  deriveUe5FeedUrl,
  extractZipArchive,
  loadUe5FeedUrl,
  parseContentRangeStart,
  parseUe5Manifest,
  readUe5Preferences,
  resolveInstalledRuntime,
  resolveUe5LogsDir,
  swapDirectoryAtomic,
  validateUe5Manifest,
  verifyDownloadedArchive,
  writeUe5Preferences,
} = require('./ue5Runtime.cjs');

const VALID_SHA = 'a'.repeat(64);

function makeTempDir(prefix = 'xfl-ue5-test-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function sha256Hex(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex').toLowerCase();
}

function makeValidRawManifest(overrides = {}) {
  return {
    schemaVersion: 1,
    version: '3.1.0',
    engineVersion: '5.9',
    assetName: 'Xingfuli404-UE5-Win64-3.1.0.zip',
    url: 'https://github.com/waitaoxiao985/scare_game/releases/download/latest/Xingfuli404-UE5-Win64-3.1.0.zip',
    size: 471859200,
    sha256: VALID_SHA,
    exeRelPath: 'Xingfuli404Demo.exe',
    minLauncherVersion: '3.1.0',
    publishedAt: '2026-12-27T10:00:00Z',
    notes: 'UE 5.9 次世代重制版',
    ...overrides,
  };
}

function writeFakeRuntime(dir, { version = '3.1.0', exeRelPath = 'Xingfuli404Demo.exe', writeMeta = true, metaFile = UE5_INSTALLED_META_FILE } = {}) {
  fs.mkdirSync(dir, { recursive: true });
  const exeFull = path.join(dir, ...exeRelPath.split('/'));
  fs.mkdirSync(path.dirname(exeFull), { recursive: true });
  fs.writeFileSync(exeFull, 'MZ-FAKE-UE5-EXE', 'utf8');
  if (writeMeta) {
    fs.writeFileSync(
      path.join(dir, metaFile),
      JSON.stringify({
        schemaVersion: 1,
        version,
        engineVersion: '5.9',
        exeRelPath,
        notes: `Runtime v${version}`,
      }),
      'utf8',
    );
  }
  return exeFull;
}

function makeWebReadableStream(chunks, { delayMs = 0, signal = null } = {}) {
  let index = 0;
  return new ReadableStream({
    async pull(controller) {
      if (signal && signal.aborted) {
        controller.error(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
        return;
      }
      if (index >= chunks.length) {
        controller.close();
        return;
      }
      if (delayMs > 0) {
        await new Promise((resolve, reject) => {
          const timer = setTimeout(resolve, delayMs);
          if (signal) {
            signal.addEventListener(
              'abort',
              () => {
                clearTimeout(timer);
                reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
              },
              { once: true },
            );
          }
        });
      }
      controller.enqueue(new Uint8Array(chunks[index]));
      index += 1;
    },
  });
}

// ---------------------------------------------------------------------------
// 1. Feed URL derivation
// ---------------------------------------------------------------------------
test('deriveUe5FeedUrl replaces latest.json with ue5-runtime.json and falls back safely', () => {
  assert.equal(
    deriveUe5FeedUrl('https://github.com/waitaoxiao985/scare_game/releases/download/latest/latest.json'),
    'https://github.com/waitaoxiao985/scare_game/releases/download/latest/ue5-runtime.json',
  );
  assert.equal(
    deriveUe5FeedUrl({ feedUrl: 'https://cdn.example.com/game/feed/latest.json?cache=1' }),
    'https://cdn.example.com/game/feed/ue5-runtime.json',
  );
  assert.equal(
    deriveUe5FeedUrl('https://cdn.example.com/game/'),
    'https://cdn.example.com/game/ue5-runtime.json',
  );
  assert.equal(deriveUe5FeedUrl(''), DEFAULT_FEED_URL);
  assert.equal(deriveUe5FeedUrl('not-a-url'), DEFAULT_FEED_URL);
  assert.equal(deriveUe5FeedUrl('file:///C:/latest.json'), DEFAULT_FEED_URL);
});

test('loadUe5FeedUrl reads desktop/update-config.json and honors XFL_UE5_FEED_URL', () => {
  assert.equal(
    loadUe5FeedUrl({ env: {} }),
    'https://github.com/waitaoxiao985/scare_game/releases/download/latest/ue5-runtime.json',
  );
  assert.equal(
    loadUe5FeedUrl({ env: { XFL_UE5_FEED_URL: 'https://mirror.example.com/ue5-runtime.json' } }),
    'https://mirror.example.com/ue5-runtime.json',
  );
});

// ---------------------------------------------------------------------------
// 2. Manifest parsing & security validation
// ---------------------------------------------------------------------------
test('parseUe5Manifest normalizes valid manifest fields', () => {
  const manifest = parseUe5Manifest(
    makeValidRawManifest({
      version: 'v3.1.2',
      sha256: `  ${'AB'.repeat(32)}  `,
      exeRelPath: 'Windows\\Xingfuli404Demo.exe',
      minLauncherVersion: 'v3.1.0',
      notes: ['第一行说明', '第二行说明'],
    }),
  );
  assert.ok(manifest);
  assert.equal(manifest.schemaVersion, 1);
  assert.equal(manifest.version, '3.1.2');
  assert.equal(manifest.sha256, 'ab'.repeat(32));
  assert.equal(manifest.exeRelPath, 'Windows/Xingfuli404Demo.exe');
  assert.equal(manifest.minLauncherVersion, '3.1.0');
  assert.equal(manifest.notes, '第一行说明\n第二行说明');
});

test('parseUe5Manifest rejects non-https URLs', () => {
  for (const badUrl of [
    'http://github.com/waitaoxiao985/scare_game/releases/download/latest/ue5.zip',
    'file:///C:/ue5.zip',
    'javascript:alert(1)',
    '/relative/ue5.zip',
    '',
  ]) {
    assert.equal(parseUe5Manifest(makeValidRawManifest({ url: badUrl })), null, `should reject ${badUrl}`);
  }
});

test('parseUe5Manifest rejects path traversal in exeRelPath and assetName', () => {
  for (const badExe of [
    '../Xingfuli404Demo.exe',
    '..\\Xingfuli404Demo.exe',
    'Windows/../../cmd.exe',
    'C:\\Windows\\System32\\cmd.exe',
    '/usr/bin/sh.exe',
    '\\\\server\\share\\evil.exe',
    'foo..bar.exe',
    'run.bat',
    'run.ps1',
    '',
  ]) {
    assert.equal(parseUe5Manifest(makeValidRawManifest({ exeRelPath: badExe })), null, `should reject exeRelPath ${badExe}`);
  }

  for (const badAsset of [
    '../evil.zip',
    'sub/evil.zip',
    'sub\\evil.zip',
    'foo..bar.zip',
    'bad:name.zip',
    '',
  ]) {
    assert.equal(parseUe5Manifest(makeValidRawManifest({ assetName: badAsset })), null, `should reject assetName ${badAsset}`);
  }
});

test('validateUe5Manifest rejects missing/malformed required fields', () => {
  assert.equal(validateUe5Manifest(null).ok, false);
  assert.equal(validateUe5Manifest(makeValidRawManifest({ schemaVersion: 2 })).ok, false);
  assert.equal(validateUe5Manifest(makeValidRawManifest({ version: 'invalid' })).ok, false);
  assert.equal(validateUe5Manifest(makeValidRawManifest({ engineVersion: '' })).ok, false);
  assert.equal(validateUe5Manifest(makeValidRawManifest({ size: 0 })).ok, false);
  assert.equal(validateUe5Manifest(makeValidRawManifest({ size: -10 })).ok, false);
  assert.equal(validateUe5Manifest(makeValidRawManifest({ size: 12.5 })).ok, false);
  assert.equal(validateUe5Manifest(makeValidRawManifest({ sha256: 'deadbeef' })).ok, false);
  assert.equal(validateUe5Manifest(makeValidRawManifest({ sha256: 'z'.repeat(64) })).ok, false);
});

// ---------------------------------------------------------------------------
// 3. Installed runtime resolution priority
// ---------------------------------------------------------------------------
test('resolveInstalledRuntime prioritizes userData when version >= bundled, else bundled', (t) => {
  const root = makeTempDir();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const userDataDir = path.join(root, 'userData');
  const bundledDir = path.join(root, 'resources', 'ue5');

  assert.equal(resolveInstalledRuntime({ userDataDir, bundledDir, isPackaged: true, env: {} }), null);

  // Only bundled present
  writeFakeRuntime(bundledDir, { version: '3.1.0' });
  const onlyBundled = resolveInstalledRuntime({ userDataDir, bundledDir, isPackaged: true, env: {} });
  assert.equal(onlyBundled?.source, 'bundled');
  assert.equal(onlyBundled?.version, '3.1.0');

  // userData has EQUAL version -> userData wins (>= bundled)
  const userRuntimeDir = path.join(userDataDir, UE5_RUNTIME_DIR_NAME);
  writeFakeRuntime(userRuntimeDir, { version: '3.1.0' });
  const eqResult = resolveInstalledRuntime({ userDataDir, bundledDir, isPackaged: true, env: {} });
  assert.equal(eqResult?.source, 'userData');
  assert.equal(eqResult?.version, '3.1.0');

  // userData has NEWER version -> userData wins
  writeFakeRuntime(userRuntimeDir, { version: '3.2.0' });
  const newerUser = resolveInstalledRuntime({ userDataDir, bundledDir, isPackaged: true, env: {} });
  assert.equal(newerUser?.source, 'userData');
  assert.equal(newerUser?.version, '3.2.0');

  // bundled has NEWER version than userData -> bundled wins (also detects Xingfuli404.exe without installed.json)
  const bundledModernDir = path.join(root, 'resources', 'ue5-modern');
  writeFakeRuntime(bundledModernDir, { version: '3.3.0', exeRelPath: 'Xingfuli404.exe', writeMeta: false });
  const bundledNoMeta = resolveInstalledRuntime({
    userDataDir: path.join(root, 'emptyUserData'),
    bundledDir: bundledModernDir,
    isPackaged: true,
    env: {},
    bundledFallbackVersion: '3.3.0',
  });
  assert.equal(bundledNoMeta?.source, 'bundled');
  assert.equal(bundledNoMeta?.exeRelPath, 'Xingfuli404.exe');

  writeFakeRuntime(bundledDir, { version: '3.3.0', exeRelPath: 'Xingfuli404.exe' });
  const newerBundled = resolveInstalledRuntime({ userDataDir, bundledDir, isPackaged: true, env: {} });
  assert.equal(newerBundled?.source, 'bundled');
  assert.equal(newerBundled?.version, '3.3.0');
  assert.equal(newerBundled?.exeRelPath, 'Xingfuli404.exe');
});

test('resolveInstalledRuntime rejects tampered installed.json or missing exe and gates devBuildDir', (t) => {
  const root = makeTempDir();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const userDataDir = path.join(root, 'userData');
  const devDir = path.join(root, 'devBuild');
  writeFakeRuntime(devDir, { version: '3.1.0', writeMeta: false });

  // Tampered installed.json with path traversal is ignored
  const userRuntimeDir = path.join(userDataDir, UE5_RUNTIME_DIR_NAME);
  fs.mkdirSync(userRuntimeDir, { recursive: true });
  fs.writeFileSync(path.join(root, 'escape.exe'), 'EVIL', 'utf8');
  fs.writeFileSync(
    path.join(userRuntimeDir, UE5_INSTALLED_META_FILE),
    JSON.stringify({ version: '9.9.9', exeRelPath: '../../escape.exe' }),
    'utf8',
  );

  // Packaged mode without XFL_UE5_LOCAL_DIR must NOT pick up devBuildDir
  assert.equal(
    resolveInstalledRuntime({ userDataDir, devBuildDir: devDir, isPackaged: true, env: {} }),
    null,
  );

  // Packaged mode WITH XFL_UE5_LOCAL_DIR picks up dev build
  const viaEnv = resolveInstalledRuntime({
    userDataDir,
    isPackaged: true,
    env: { XFL_UE5_LOCAL_DIR: devDir },
    devFallbackVersion: '3.1.0',
  });
  assert.equal(viaEnv?.source, 'dev');
  assert.equal(viaEnv?.version, '3.1.0');

  // Unpacked dev mode picks up devBuildDir
  const viaDevMode = resolveInstalledRuntime({
    userDataDir,
    devBuildDir: devDir,
    isPackaged: false,
    env: {},
    devFallbackVersion: '3.1.0',
  });
  assert.equal(viaDevMode?.source, 'dev');
});

// ---------------------------------------------------------------------------
// 4. Preferences persistence
// ---------------------------------------------------------------------------
test('readUe5Preferences and writeUe5Preferences persist safely and handle corruption', (t) => {
  const dir = makeTempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  assert.deepEqual(readUe5Preferences(dir), { autoLaunchUe5: false, autoUpdateUe5: true });
  assert.equal(writeUe5Preferences(dir, { autoLaunchUe5: true }), true);
  assert.deepEqual(readUe5Preferences(dir), { autoLaunchUe5: true, autoUpdateUe5: true });
  assert.equal(writeUe5Preferences(dir, { autoUpdateUe5: false }), true);
  assert.deepEqual(readUe5Preferences(dir), { autoLaunchUe5: true, autoUpdateUe5: false });
  assert.equal(writeUe5Preferences(dir, { autoLaunchUe5: false }), true);
  assert.deepEqual(readUe5Preferences(dir), { autoLaunchUe5: false, autoUpdateUe5: false });

  // Legacy preferences file without autoUpdateUe5 defaults autoUpdateUe5 to true
  fs.writeFileSync(path.join(dir, 'ue5-preferences.json'), JSON.stringify({ autoLaunchUe5: false }), 'utf8');
  assert.deepEqual(readUe5Preferences(dir), { autoLaunchUe5: false, autoUpdateUe5: true });

  fs.writeFileSync(path.join(dir, 'ue5-preferences.json'), '{corrupted', 'utf8');
  assert.deepEqual(readUe5Preferences(dir), { autoLaunchUe5: false, autoUpdateUe5: true });
});

// ---------------------------------------------------------------------------
// 5. Status computation & state transitions
// ---------------------------------------------------------------------------
test('computeRuntimeStatus computes accurate stages, flags, and clamped metrics', () => {
  const remote = parseUe5Manifest(makeValidRawManifest({ version: '3.2.0', size: 1000 }));
  const installedSame = {
    source: 'userData',
    version: '3.2.0',
    engineVersion: '5.9',
    installDir: 'C:\\ue5',
    exePath: 'C:\\ue5\\Xingfuli404Demo.exe',
    notes: 'local notes',
  };
  const installedOlder = { ...installedSame, version: '3.1.0' };

  const notInstalled = computeRuntimeStatus({ installed: null, remote, preference: { autoLaunchUe5: false } });
  assert.equal(notInstalled.stage, 'not-installed');
  assert.equal(notInstalled.isReady, false);
  assert.equal(notInstalled.hasUpdate, false);
  assert.equal(notInstalled.totalBytes, 1000);
  assert.equal(notInstalled.installSource, 'none');

  const ready = computeRuntimeStatus({ installed: installedSame, remote, preference: { autoLaunchUe5: true } });
  assert.equal(ready.stage, 'ready');
  assert.equal(ready.isReady, true);
  assert.equal(ready.hasUpdate, false);
  assert.equal(ready.autoLaunchUe5, true);

  const updateAvail = computeRuntimeStatus({ installed: installedOlder, remote });
  assert.equal(updateAvail.stage, 'update-available');
  assert.equal(updateAvail.isReady, true);
  assert.equal(updateAvail.hasUpdate, true);

  const downloading = computeRuntimeStatus({
    installed: installedOlder,
    remote,
    transient: { stage: 'downloading', progress: 1.5, downloadedBytes: 500, totalBytes: 1000, bytesPerSec: 250000 },
  });
  assert.equal(downloading.stage, 'downloading');
  assert.equal(downloading.progress, 1);
  assert.equal(downloading.downloadedBytes, 500);
  assert.equal(downloading.bytesPerSec, 250000);
  assert.equal(downloading.isReady, false);

  const running = computeRuntimeStatus({
    installed: installedSame,
    remote,
    transient: { stage: 'running' },
  });
  assert.equal(running.stage, 'running');
  assert.equal(running.isReady, false);

  const errState = computeRuntimeStatus({
    installed: installedSame,
    remote,
    transient: { stage: 'error', error: '网络超时' },
  });
  assert.equal(errState.stage, 'error');
  assert.equal(errState.error, '网络超时');
  assert.equal(errState.isReady, true);
});

// ---------------------------------------------------------------------------
// 6. SHA-256 verification, launch args, atomic swap, extractor fallback
// ---------------------------------------------------------------------------
test('verifyDownloadedArchive checks exact byte size and SHA-256', async (t) => {
  const dir = makeTempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const payload = Buffer.from('XINGFULI-404-UE5-PAYLOAD', 'utf8');
  const filePath = path.join(dir, 'test.zip');
  fs.writeFileSync(filePath, payload);
  const digest = sha256Hex(payload);

  assert.equal(await computeFileSha256(filePath), digest);

  const ok = await verifyDownloadedArchive(filePath, { size: payload.length, sha256: digest.toUpperCase() });
  assert.equal(ok.ok, true);

  const badSize = await verifyDownloadedArchive(filePath, { size: payload.length + 1, sha256: digest });
  assert.equal(badSize.ok, false);

  const badSha = await verifyDownloadedArchive(filePath, { size: payload.length, sha256: '0'.repeat(64) });
  assert.equal(badSha.ok, false);
});

test('buildUe5LaunchArgs honors fullscreen vs windowed preference', () => {
  assert.deepEqual(buildUe5LaunchArgs({ fullscreen: true }), ['-fullscreen']);
  assert.deepEqual(buildUe5LaunchArgs({ fullscreen: false }), ['-windowed', '-ResX=1280', '-ResY=720']);
});

test('swapDirectoryAtomic swaps cleanly and rolls back on failure', (t) => {
  const root = makeTempDir();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const target = path.join(root, 'ue5-runtime');
  const staging = path.join(root, 'ue5-runtime.staging');
  const backup = path.join(root, 'ue5-runtime.prev');

  fs.mkdirSync(target, { recursive: true });
  fs.writeFileSync(path.join(target, 'ver.txt'), 'old', 'utf8');
  fs.mkdirSync(staging, { recursive: true });
  fs.writeFileSync(path.join(staging, 'ver.txt'), 'new', 'utf8');

  swapDirectoryAtomic(staging, target, backup);
  assert.equal(fs.readFileSync(path.join(target, 'ver.txt'), 'utf8'), 'new');
  assert.equal(fs.existsSync(backup), false);
  assert.equal(fs.existsSync(staging), false);

  // Rollback when second rename throws
  fs.mkdirSync(staging, { recursive: true });
  fs.writeFileSync(path.join(staging, 'ver.txt'), 'broken', 'utf8');
  let renameCount = 0;
  const flakyFs = {
    ...fs,
    renameSync(src, dst) {
      renameCount += 1;
      if (renameCount === 2) throw new Error('EPERM simulated lock');
      return fs.renameSync(src, dst);
    },
  };
  assert.throws(() => swapDirectoryAtomic(staging, target, backup, flakyFs), /EPERM/);
  assert.equal(fs.readFileSync(path.join(target, 'ver.txt'), 'utf8'), 'new');
});

test('extractZipArchive extracts a real zip archive via Windows tar.exe', async (t) => {
  if (process.platform !== 'win32') return;
  const { spawnSync } = require('node:child_process');
  const root = makeTempDir();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const srcDir = path.join(root, 'src');
  const outDir = path.join(root, 'out');
  const zipPath = path.join(root, 'real-runtime.zip');
  fs.mkdirSync(srcDir, { recursive: true });
  fs.writeFileSync(path.join(srcDir, 'Xingfuli404Demo.exe'), 'MZ-REAL-ZIP-EXE', 'utf8');

  const tarBin = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
  const pack = spawnSync(tarBin, ['-a', '-cf', zipPath, '-C', srcDir, '.'], { windowsHide: true });
  assert.equal(pack.status, 0, 'tar.exe should create test zip');

  const res = await extractZipArchive(zipPath, outDir);
  assert.equal(res.ok, true);
  assert.equal(res.method, 'tar');
  assert.equal(fs.readFileSync(path.join(outDir, 'Xingfuli404Demo.exe'), 'utf8'), 'MZ-REAL-ZIP-EXE');
});

test('extractZipArchive falls back to PowerShell Expand-Archive when tar.exe fails on Windows', async (t) => {
  const dir = makeTempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const calls = [];
  const fakeSpawn = (cmd, args, opts) => {
    calls.push({ cmd, args, opts });
    const emitter = new EventEmitter();
    emitter.stderr = new EventEmitter();
    process.nextTick(() => {
      if (calls.length === 1) {
        emitter.stderr.emit('data', 'tar error');
        emitter.emit('close', 1);
      } else {
        emitter.emit('close', 0);
      }
    });
    return emitter;
  };

  const result = await extractZipArchive(path.join(dir, 'pkg.zip'), path.join(dir, 'out'), {
    platform: 'win32',
    spawnImpl: fakeSpawn,
  });
  assert.equal(result.ok, true);
  assert.equal(result.method, 'powershell');
  assert.equal(calls.length, 2);
  assert.match(calls[0].cmd, /tar\.exe$/i);
  assert.match(calls[1].cmd, /powershell\.exe$/i);
  assert.equal(calls[1].opts.env.XFL_UE5_ZIP_SRC, path.join(dir, 'pkg.zip'));
});

// ---------------------------------------------------------------------------
// 7. Full controller end-to-end tests (download, SHA mismatch, cancel, launch)
// ---------------------------------------------------------------------------
test('controller end-to-end: check, SHA mismatch cleanup, full install, cancel, and launch window lifecycle', async (t) => {
  const root = makeTempDir();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const userDataDir = path.join(root, 'userData');
  fs.mkdirSync(userDataDir, { recursive: true });

  const zipBytes = Buffer.from('FAKE-ZIP-BINARY-STREAM-CONTENT-1234567890', 'utf8');
  const validSha = sha256Hex(zipBytes);
  let manifestPayload = makeValidRawManifest({
    version: '3.1.0',
    size: zipBytes.length,
    sha256: validSha,
  });
  let downloadMode = 'ok';
  const broadcasts = [];

  const mockFetch = async (url, init = {}) => {
    if (String(url).endsWith('ue5-runtime.json')) {
      if (downloadMode === 'offline') throw new Error('ENOTFOUND');
      return {
        ok: true,
        status: 200,
        json: async () => manifestPayload,
      };
    }
    if (downloadMode === 'corrupt') {
      const bad = Buffer.from('CORRUPTED-CONTENT-SAME-LEN-00000000000000', 'utf8').subarray(0, zipBytes.length);
      return {
        ok: true,
        status: 200,
        headers: { get: () => String(bad.length) },
        body: makeWebReadableStream([bad]),
      };
    }
    if (downloadMode === 'slow') {
      const half = Math.floor(zipBytes.length / 2);
      return {
        ok: true,
        status: 200,
        headers: { get: () => String(zipBytes.length) },
        body: makeWebReadableStream(
          [zipBytes.subarray(0, half), zipBytes.subarray(half)],
          { delayMs: 250, signal: init.signal },
        ),
      };
    }
    return {
      ok: true,
      status: 200,
      headers: { get: () => String(zipBytes.length) },
      body: makeWebReadableStream([zipBytes]),
    };
  };

  const mockExtract = async (_zipPath, destDir) => {
    fs.mkdirSync(destDir, { recursive: true });
    fs.writeFileSync(path.join(destDir, 'Xingfuli404Demo.exe'), 'MZ-UNPACKED-UE5', 'utf8');
    return { ok: true, method: 'mock' };
  };

  const spawnLog = [];
  let activeFakeChild = null;
  const mockSpawn = (cmd, args, opts) => {
    spawnLog.push({ cmd, args, opts });
    const child = new EventEmitter();
    activeFakeChild = child;
    process.nextTick(() => child.emit('spawn'));
    return child;
  };

  const winEvents = [];
  let winFullScreen = false;
  let winMinimized = false;
  let winVisible = true;
  const mockWindow = {
    isDestroyed: () => false,
    isFullScreen: () => winFullScreen,
    setFullScreen: (flag) => {
      winFullScreen = Boolean(flag);
      winEvents.push(`setFullScreen:${winFullScreen}`);
    },
    isMinimized: () => winMinimized,
    isVisible: () => winVisible,
    minimize: () => {
      winMinimized = true;
      winEvents.push('minimize');
    },
    hide: () => {
      winVisible = false;
      winEvents.push('hide');
    },
    restore: () => {
      winMinimized = false;
      winEvents.push('restore');
    },
    show: () => {
      winVisible = true;
      winEvents.push('show');
    },
    focus: () => {
      winEvents.push('focus');
    },
  };

  const controller = createUe5RuntimeController({
    userDataDir,
    bundledDir: '',
    launcherVersion: '3.1.0',
    isPackaged: true,
    env: {},
    fetchImpl: mockFetch,
    extractImpl: mockExtract,
    spawnImpl: mockSpawn,
    getMainWindow: () => mockWindow,
    onBroadcast: (s) => broadcasts.push(s),
  });

  // 1. Initial resting state
  assert.equal(controller.getState().stage, 'not-installed');

  // 2. Silent check failure does NOT clobber stage into error
  downloadMode = 'offline';
  const silentOffline = await controller.check({ silent: true });
  assert.equal(silentOffline.stage, 'not-installed');
  assert.equal(silentOffline.error, '');

  // Manual check failure DOES surface error
  const manualOffline = await controller.check({ silent: false });
  assert.equal(manualOffline.stage, 'error');
  assert.match(manualOffline.error, /无法连接/);

  // 3. Successful check
  downloadMode = 'ok';
  const checked = await controller.check({ silent: false });
  assert.equal(checked.stage, 'not-installed');
  assert.equal(checked.remoteVersion, '3.1.0');
  assert.equal(checked.totalBytes, zipBytes.length);

  // 4. SHA mismatch deletes .part and sets error
  downloadMode = 'corrupt';
  const failedSha = await controller.downloadAndInstall();
  assert.equal(failedSha.stage, 'error');
  assert.match(failedSha.error, /SHA-256/);
  const partFile = path.join(userDataDir, 'ue5-downloads', `${manifestPayload.assetName}.part`);
  assert.equal(fs.existsSync(partFile), false, '.part must be deleted on SHA mismatch');

  // 5. Cancel aborts in-flight download cleanly and returns resting stage (never error)
  downloadMode = 'slow';
  const dlPromise = controller.downloadAndInstall();
  await new Promise((r) => setTimeout(r, 30));
  const cancelledState = await controller.cancel();
  await dlPromise;
  assert.equal(cancelledState.stage, 'not-installed');
  assert.equal(cancelledState.error, '');
  assert.equal(fs.existsSync(partFile), false, '.part must be deleted on cancel');

  // 6. Valid download + atomic extract + swap + zip cleanup -> ready
  downloadMode = 'ok';
  const installedState = await controller.downloadAndInstall();
  assert.equal(installedState.stage, 'ready');
  assert.equal(installedState.installedVersion, '3.1.0');
  assert.equal(installedState.installSource, 'userData');
  assert.equal(installedState.isReady, true);
  assert.equal(
    fs.existsSync(path.join(userDataDir, 'ue5-downloads', manifestPayload.assetName)),
    false,
    'downloaded zip must be deleted after install to save disk space',
  );
  assert.equal(
    fs.existsSync(path.join(userDataDir, UE5_RUNTIME_DIR_NAME, 'Xingfuli404Demo.exe')),
    true,
  );

  // 7. Auto-launch preference persists via controller (preserving autoUpdateUe5 default)
  const prefOn = controller.setAutoLaunch(true);
  assert.equal(prefOn.autoLaunchUe5, true);
  assert.deepEqual(readUe5Preferences(userDataDir), { autoLaunchUe5: true, autoUpdateUe5: true });

  // 8. Launch in windowed mode -> minimizes launcher, restores & focuses on exit
  winFullScreen = false;
  const launchRes = await controller.launch();
  assert.equal(launchRes.ok, true);
  assert.equal(controller.getState().stage, 'running');
  assert.deepEqual(spawnLog[0].args, ['-windowed', '-ResX=1280', '-ResY=720']);
  assert.ok(winEvents.includes('minimize'));

  // Simulate UE 5.9 exit
  activeFakeChild.emit('exit', 0);
  assert.equal(controller.getState().stage, 'ready');
  assert.ok(winEvents.includes('restore'));
  assert.ok(winEvents.includes('focus'));

  // 9. Launch in fullscreen mode -> hides without breaking fullscreen, passes -fullscreen
  winEvents.length = 0;
  winFullScreen = true;
  const fsLaunch = await controller.launch();
  assert.equal(fsLaunch.ok, true);
  assert.deepEqual(spawnLog[1].args, ['-fullscreen']);
  assert.ok(winEvents.includes('hide'));
  assert.ok(!winEvents.includes('minimize'));
  activeFakeChild.emit('exit', 0);
  assert.ok(winEvents.includes('show'));
  assert.ok(winEvents.includes('focus'));
  assert.equal(controller.getState().stage, 'ready');

  // 10. minLauncherVersion guard
  manifestPayload = makeValidRawManifest({
    version: '3.2.0',
    minLauncherVersion: '3.5.0',
    size: zipBytes.length,
    sha256: validSha,
  });
  const checkedNew = await controller.check({ silent: false });
  assert.equal(checkedNew.stage, 'update-available');
  assert.equal(checkedNew.hasUpdate, true);
  const blocked = await controller.downloadAndInstall();
  assert.equal(blocked.stage, 'error');
  assert.match(blocked.error, /过旧/);
});

// ---------------------------------------------------------------------------
// 8. Download resilience: Range 206 resume, idle stall retry, mirror fallback,
//    cached zip reuse on extract retry, disk-space guard, and crash exit diagnostics
// ---------------------------------------------------------------------------
test('parseContentRangeStart, checkFreeDiskSpace, resolveUe5LogsDir, and manifest mirrors', (t) => {
  const root = makeTempDir();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  assert.equal(parseContentRangeStart('bytes 1024-2047/2048'), 1024);
  assert.equal(parseContentRangeStart('bytes 0-99/*'), 0);
  assert.equal(parseContentRangeStart('invalid'), -1);

  const manifest = parseUe5Manifest(
    makeValidRawManifest({
      mirrors: [
        'https://mirror1.example.com/ue5.zip',
        'http://insecure.example.com/ue5.zip',
        'https://github.com/waitaoxiao985/scare_game/releases/download/latest/Xingfuli404-UE5-Win64-3.1.0.zip',
      ],
    }),
  );
  assert.deepEqual(manifest.mirrors, ['https://mirror1.example.com/ue5.zip']);

  const lowDisk = checkFreeDiskSpace(root, 1024 * 1024 * 500, {
    mkdirSync: () => {},
    statfsSync: () => ({ bsize: 4096, bavail: 10 }),
  });
  assert.equal(lowDisk.ok, false);
  assert.match(lowDisk.error, /磁盘可用空间不足/);

  const logsDir = path.join(root, 'Xingfuli404Demo', 'Saved', 'Logs');
  fs.mkdirSync(logsDir, { recursive: true });
  assert.equal(resolveUe5LogsDir(root), logsDir);
});

test('controller resumes via HTTP 206 after stream idle-stall, falls back to mirror, and reuses cached zip on extract retry', async (t) => {
  const root = makeTempDir();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const userDataDir = path.join(root, 'userData');
  fs.mkdirSync(userDataDir, { recursive: true });

  const zipBytes = Buffer.from('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-UE5-RESUME-PAYLOAD', 'utf8');
  const splitAt = 20;
  const validSha = sha256Hex(zipBytes);
  const mirrorUrl = 'https://mirror.example.com/Xingfuli404-UE5-Win64-3.1.0.zip';
  const manifestPayload = makeValidRawManifest({
    version: '3.1.0',
    size: zipBytes.length,
    sha256: validSha,
    mirrors: [mirrorUrl],
  });

  const downloadRequests = [];
  const seenStages = [];
  let downloadAttempt = 0;

  const mockFetch = async (url, init = {}) => {
    if (String(url).endsWith('ue5-runtime.json')) {
      return { ok: true, status: 200, json: async () => manifestPayload };
    }
    downloadAttempt += 1;
    downloadRequests.push({ url: String(url), range: init.headers && init.headers.Range });

    // Attempt 1: deliver first `splitAt` bytes then stall forever -> triggers idle timeout
    if (downloadAttempt === 1) {
      let sent = false;
      return {
        ok: true,
        status: 200,
        headers: { get: (k) => (k.toLowerCase() === 'content-length' ? String(zipBytes.length) : null) },
        body: new ReadableStream({
          pull(controller) {
            if (!sent) {
              sent = true;
              controller.enqueue(new Uint8Array(zipBytes.subarray(0, splitAt)));
              return;
            }
            return new Promise((_resolve, reject) => {
              if (init.signal) {
                init.signal.addEventListener(
                  'abort',
                  () => reject(Object.assign(new Error('Aborted'), { name: 'AbortError' })),
                  { once: true },
                );
              }
            });
          },
        }),
      };
    }

    // Attempt 2 (mirror URL with Range header): return 206 Partial Content for remaining bytes
    const rest = zipBytes.subarray(splitAt);
    return {
      ok: true,
      status: 206,
      headers: {
        get: (k) => {
          const lower = k.toLowerCase();
          if (lower === 'content-range') return `bytes ${splitAt}-${zipBytes.length - 1}/${zipBytes.length}`;
          if (lower === 'content-length') return String(rest.length);
          return null;
        },
      },
      body: makeWebReadableStream([rest]),
    };
  };

  let extractAttempts = 0;
  const mockExtract = async (_zipPath, destDir) => {
    extractAttempts += 1;
    if (extractAttempts === 1) {
      throw new Error('AV temporarily locked staging dir');
    }
    fs.mkdirSync(destDir, { recursive: true });
    fs.writeFileSync(path.join(destDir, 'Xingfuli404Demo.exe'), 'MZ-RESUMED-UE5', 'utf8');
    return { ok: true, method: 'mock' };
  };

  const controller = createUe5RuntimeController({
    userDataDir,
    bundledDir: '',
    launcherVersion: '3.1.0',
    isPackaged: true,
    env: {},
    fetchImpl: mockFetch,
    extractImpl: mockExtract,
    streamIdleTimeoutMs: 40,
    maxDownloadRetries: 2,
    retryDelayMs: 5,
    onBroadcast: (s) => seenStages.push(s.stage),
  });

  await controller.check({ silent: false });

  // First downloadAndInstall: stalls on attempt 1 -> retries via mirror + Range 206 -> verifies -> fails extract (keeps verified zip!)
  const firstRun = await controller.downloadAndInstall();
  assert.equal(firstRun.stage, 'error');
  assert.match(firstRun.error, /AV temporarily locked/);
  assert.equal(downloadRequests.length, 2);
  assert.equal(downloadRequests[1].url, mirrorUrl);
  assert.equal(downloadRequests[1].range, `bytes=${splitAt}-`);
  assert.ok(seenStages.includes('verifying'));

  const cachedZip = path.join(userDataDir, 'ue5-downloads', manifestPayload.assetName);
  assert.equal(fs.existsSync(cachedZip), true, 'verified zip must be retained on extract error for zero-redownload retry');

  // Second downloadAndInstall: reuses cached verified zip with ZERO extra HTTP calls!
  const secondRun = await controller.downloadAndInstall();
  assert.equal(secondRun.stage, 'ready');
  assert.equal(downloadRequests.length, 2, 'must not re-download verified zip on extract retry');
  assert.equal(fs.existsSync(cachedZip), false, 'zip cleaned up after successful install');
});

test('controller surfaces crash diagnostics on non-zero UE5 exit code while keeping isReady=true, and opens logs dir', async (t) => {
  const root = makeTempDir();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const userDataDir = path.join(root, 'userData');
  const runtimeDir = path.join(userDataDir, UE5_RUNTIME_DIR_NAME);
  writeFakeRuntime(runtimeDir, { version: '3.1.0' });
  const logsDir = path.join(runtimeDir, 'Xingfuli404Demo', 'Saved', 'Logs');
  fs.mkdirSync(logsDir, { recursive: true });

  let activeChild = null;
  const openedPaths = [];
  const controller = createUe5RuntimeController({
    userDataDir,
    bundledDir: '',
    launcherVersion: '3.1.0',
    isPackaged: true,
    env: {},
    shellImpl: {
      openPath: async (p) => {
        openedPaths.push(p);
        return '';
      },
      showItemInFolder: () => {},
    },
    spawnImpl: () => {
      const child = new EventEmitter();
      activeChild = child;
      process.nextTick(() => child.emit('spawn'));
      return child;
    },
  });

  const launchRes = await controller.launch();
  assert.equal(launchRes.ok, true);
  assert.equal(controller.getState().stage, 'running');

  // Simulate immediate DX12 crash (exit code 3)
  activeChild.emit('exit', 3, null);
  const crashedState = controller.getState();
  assert.equal(crashedState.stage, 'error');
  assert.equal(crashedState.isReady, true, 'installed client must remain launchable after crash');
  assert.equal(crashedState.lastExitCode, 3);
  assert.match(crashedState.error, /退出码 3/);

  const opened = await controller.openLogs();
  assert.equal(opened, true);
  assert.deepEqual(openedPaths, [logsDir]);
});

// ---------------------------------------------------------------------------
// 9. Game auto-update flow (startup check -> auto-download -> atomic swap)
// ---------------------------------------------------------------------------
test('controller auto-updates existing UE5 install and auto-downloads fresh install when autoUpdateUe5 is enabled', async (t) => {
  const root = makeTempDir();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const zipBytes = Buffer.from('AUTO-UPDATE-UE5-PAYLOAD-3.4.0-CONTENT', 'utf8');
  const validSha = sha256Hex(zipBytes);
  let manifestPayload = makeValidRawManifest({
    version: '3.4.0',
    assetName: 'Xingfuli404-UE5-Win64-3.4.0.zip',
    url: 'https://github.com/waitaoxiao985/scare_game/releases/download/latest/Xingfuli404-UE5-Win64-3.4.0.zip',
    size: zipBytes.length,
    sha256: validSha,
    exeRelPath: 'Xingfuli404.exe',
    minLauncherVersion: '3.3.0',
  });

  const makeFetch = ({ delayMs = 0 } = {}) => async (url, init = {}) => {
    if (String(url).endsWith('ue5-runtime.json')) {
      return { ok: true, status: 200, json: async () => manifestPayload };
    }
    return {
      ok: true,
      status: 200,
      headers: { get: () => String(zipBytes.length) },
      body: makeWebReadableStream([zipBytes], { delayMs, signal: init.signal }),
    };
  };

  const mockExtract = async (_zipPath, destDir) => {
    fs.mkdirSync(destDir, { recursive: true });
    fs.writeFileSync(path.join(destDir, 'Xingfuli404.exe'), 'MZ-UE5-3.4.0', 'utf8');
    return { ok: true, method: 'mock' };
  };

  const waitForStage = (getCurrent, predicate, timeoutMs = 3000) =>
    new Promise((resolve, reject) => {
      const start = Date.now();
      const poll = () => {
        const cur = getCurrent();
        if (predicate(cur)) {
          resolve(cur);
          return;
        }
        if (Date.now() - start > timeoutMs) {
          reject(new Error(`Timed out waiting for stage; last=${JSON.stringify(cur)}`));
          return;
        }
        setTimeout(poll, 10);
      };
      poll();
    });

  // Case A: Existing v3.3.0 install auto-updates to v3.4.0 on silent startup check
  const userDataA = path.join(root, 'userDataA');
  writeFakeRuntime(path.join(userDataA, UE5_RUNTIME_DIR_NAME), {
    version: '3.3.0',
    exeRelPath: 'Xingfuli404.exe',
  });
  const seenA = [];
  const ctrlA = createUe5RuntimeController({
    userDataDir: userDataA,
    bundledDir: '',
    launcherVersion: '3.4.0',
    isPackaged: true,
    env: {},
    fetchImpl: makeFetch(),
    extractImpl: mockExtract,
    onBroadcast: (s) => seenA.push(s),
  });

  assert.equal(ctrlA.getState().autoLaunchUe5, false, 'default must open launcher first');
  assert.equal(ctrlA.getState().autoUpdateUe5, true, 'default must enable game auto-update');
  assert.equal(ctrlA.getState().initialCheckDone, false);

  await ctrlA.check({ silent: true, autoDownload: true });
  const updatedA = await waitForStage(
    () => ctrlA.getState(),
    (s) => s.stage === 'ready' && s.installedVersion === '3.4.0',
  );
  assert.equal(updatedA.lastUpdatedVersion, '3.4.0');
  assert.equal(updatedA.initialCheckDone, true);
  assert.equal(updatedA.checkingUpdate, false);
  assert.ok(seenA.some((s) => s.stage === 'downloading' && s.autoDownloading === true));

  // Case B: Fresh install (not-installed) auto-downloads game runtime on startup check
  const userDataB = path.join(root, 'userDataB');
  fs.mkdirSync(userDataB, { recursive: true });
  const ctrlB = createUe5RuntimeController({
    userDataDir: userDataB,
    bundledDir: '',
    launcherVersion: '3.4.0',
    isPackaged: true,
    env: {},
    fetchImpl: makeFetch(),
    extractImpl: mockExtract,
  });
  await ctrlB.check({ silent: true, autoDownload: true });
  const installedB = await waitForStage(
    () => ctrlB.getState(),
    (s) => s.stage === 'ready' && s.installedVersion === '3.4.0',
  );
  assert.equal(installedB.isReady, true);
  assert.equal(installedB.lastUpdatedVersion, '', 'fresh install does not mark upgrade badge');

  // Case C: autoUpdateUe5=false stops at update-available; re-enabling triggers auto-update immediately
  const userDataC = path.join(root, 'userDataC');
  writeFakeRuntime(path.join(userDataC, UE5_RUNTIME_DIR_NAME), {
    version: '3.3.0',
    exeRelPath: 'Xingfuli404.exe',
  });
  writeUe5Preferences(userDataC, { autoUpdateUe5: false });
  const ctrlC = createUe5RuntimeController({
    userDataDir: userDataC,
    bundledDir: '',
    launcherVersion: '3.4.0',
    isPackaged: true,
    env: {},
    fetchImpl: makeFetch(),
    extractImpl: mockExtract,
  });
  const checkedC = await ctrlC.check({ silent: true, autoDownload: true });
  assert.equal(checkedC.stage, 'update-available');
  assert.equal(ctrlC.getState().stage, 'update-available');

  ctrlC.setAutoUpdate(true);
  const upgradedC = await waitForStage(
    () => ctrlC.getState(),
    (s) => s.stage === 'ready' && s.installedVersion === '3.4.0',
  );
  assert.equal(upgradedC.lastUpdatedVersion, '3.4.0');

  // Case D: User cancels auto-download -> suppressed on next silent check in same session
  const userDataD = path.join(root, 'userDataD');
  writeFakeRuntime(path.join(userDataD, UE5_RUNTIME_DIR_NAME), {
    version: '3.3.0',
    exeRelPath: 'Xingfuli404.exe',
  });
  const ctrlD = createUe5RuntimeController({
    userDataDir: userDataD,
    bundledDir: '',
    launcherVersion: '3.4.0',
    isPackaged: true,
    env: {},
    fetchImpl: makeFetch({ delayMs: 120 }),
    extractImpl: mockExtract,
  });
  await ctrlD.check({ silent: true, autoDownload: true });
  await waitForStage(() => ctrlD.getState(), (s) => s.stage === 'downloading');
  const afterCancel = await ctrlD.cancel();
  assert.equal(afterCancel.stage, 'update-available');
  const secondSilent = await ctrlD.check({ silent: true, autoDownload: true });
  assert.equal(secondSilent.stage, 'update-available');
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(ctrlD.getState().stage, 'update-available', 'must stay suppressed after cancel');

  // Case E: Launcher older than minLauncherVersion stays update-available silently without error
  manifestPayload = makeValidRawManifest({
    ...manifestPayload,
    minLauncherVersion: '3.9.0',
  });
  const userDataE = path.join(root, 'userDataE');
  writeFakeRuntime(path.join(userDataE, UE5_RUNTIME_DIR_NAME), {
    version: '3.3.0',
    exeRelPath: 'Xingfuli404.exe',
  });
  const ctrlE = createUe5RuntimeController({
    userDataDir: userDataE,
    bundledDir: '',
    launcherVersion: '3.4.0',
    isPackaged: true,
    env: {},
    fetchImpl: makeFetch(),
    extractImpl: mockExtract,
  });
  const checkedE = await ctrlE.check({ silent: true, autoDownload: true });
  assert.equal(checkedE.stage, 'update-available');
  assert.equal(ctrlE.getState().stage, 'update-available');
});
