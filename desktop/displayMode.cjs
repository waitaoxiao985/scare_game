'use strict';

const fs = require('node:fs');
const path = require('node:path');

const DISPLAY_MODE_FILE = 'display-mode.json';
const FORCE_FULLSCREEN_MARKER = 'force-fullscreen-on-next-launch';
const LAST_RUN_VERSION_FILE = 'last-run-version.json';

function displayModeFile(userDataDir) {
  return path.join(userDataDir, DISPLAY_MODE_FILE);
}

function forceFullscreenMarkerFile(userDataDir) {
  return path.join(userDataDir, FORCE_FULLSCREEN_MARKER);
}

function lastRunVersionFile(userDataDir) {
  return path.join(userDataDir, LAST_RUN_VERSION_FILE);
}

/**
 * 缺省、损坏或旧版字段一律回落到全屏；只有当前 schema 明确写 window 才窗口启动。
 */
function readDisplayModePreference(userDataDir, fsImpl = fs) {
  try {
    const raw = JSON.parse(fsImpl.readFileSync(displayModeFile(userDataDir), 'utf8'));
    return raw?.mode === 'window' ? 'window' : 'fullscreen';
  } catch {
    return 'fullscreen';
  }
}

function writeDisplayModePreference(userDataDir, mode, fsImpl = fs, now = new Date()) {
  const normalized = mode === 'window' ? 'window' : 'fullscreen';
  try {
    fsImpl.mkdirSync(userDataDir, { recursive: true });
    fsImpl.writeFileSync(
      displayModeFile(userDataDir),
      JSON.stringify({ mode: normalized, updatedAt: now.toISOString() }, null, 2)
    );
    return true;
  } catch {
    return false;
  }
}

function readLastRunVersion(userDataDir, fsImpl = fs) {
  try {
    const raw = JSON.parse(fsImpl.readFileSync(lastRunVersionFile(userDataDir), 'utf8'));
    return typeof raw?.version === 'string' ? raw.version : null;
  } catch {
    return null;
  }
}

function writeLastRunVersion(userDataDir, version, fsImpl = fs, now = new Date()) {
  try {
    fsImpl.mkdirSync(userDataDir, { recursive: true });
    fsImpl.writeFileSync(
      lastRunVersionFile(userDataDir),
      JSON.stringify({ version: String(version ?? ''), updatedAt: now.toISOString() }, null, 2)
    );
    return true;
  } catch {
    return false;
  }
}

/** 安装器写入的一次性标记：消费成功即代表“本次安装后的首启”强制全屏。 */
function consumeForceFullscreenMarker(userDataDir, fsImpl = fs) {
  const marker = forceFullscreenMarkerFile(userDataDir);
  try {
    fsImpl.accessSync(marker);
    fsImpl.unlinkSync(marker);
    return true;
  } catch {
    return false;
  }
}

function resolveStartupDisplayMode(userDataDir, currentVersion, fsImpl = fs) {
  const version = String(currentVersion ?? '');
  const forcedByInstall = consumeForceFullscreenMarker(userDataDir, fsImpl);
  const previousVersion = readLastRunVersion(userDataDir, fsImpl);
  // 首次运行、升级后的首次运行、或安装器标记：都强制全屏一次。
  // 同版本正常重启才允许沿用玩家主动选择的窗口模式。
  const forcedByVersion = previousVersion !== version;

  if (forcedByInstall || forcedByVersion) {
    writeDisplayModePreference(userDataDir, 'fullscreen', fsImpl);
    writeLastRunVersion(userDataDir, version, fsImpl);
    return {
      fullscreen: true,
      forcedByInstall,
      forcedByVersion,
    };
  }
  return {
    fullscreen: readDisplayModePreference(userDataDir, fsImpl) === 'fullscreen',
    forcedByInstall: false,
    forcedByVersion: false,
  };
}

module.exports = {
  DISPLAY_MODE_FILE,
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
};
