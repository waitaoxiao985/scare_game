'use strict';

/**
 * 《幸福里 404》桌面客户端自更新器。
 *
 * 当前安装形态为 NSIS Setup（per-user，静默 /S 覆盖升级）。流程：
 * 启动后静默拉取 latest.json → 版本比对 → 用户点“立即更新” →
 * 优先复用 updates/ 中已校验的安装包，否则流式下载并校验 sha256 →
 * 退出本进程，cmd 助手等待 PID 退出后静默运行安装器并重启游戏。
 * 安装失败会写入结果文件并自动拉起旧版 exe，避免玩家停在黑屏。
 *
 * 阶段 C 起支持 blockmap 差量更新：
 * - 发布侧同时产出 latest.json（老客户端）与 latest.yml/.blockmap（标准协议）；
 * - 客户端复用上次更新保留下来的安装包 + .blockmap 作为基线，只下载变动区间；
 * - 不用 electron-updater 是为了保留阶段 A 的后台浮条、取消、缓存复用与失败回拉状态机，
 *   避免双状态机冲突；差分协议本身与 electron-updater 的 blockmap 格式兼容。
 * - 首次更新没有基线时自动全量；安装成功后保留本次安装包，供下一次差分。
 */

const { app, net, shell, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const {
  parseManifest,
  isNewer,
  compareVersions,
  requiresMandatoryUpdate,
  formatBytes,
} = require('./updateManifest.cjs');
const {
  buildSwapScript,
  buildInstallerWshScript,
  buildInstallerProgressHta,
} = require('./updateSwapScript.cjs');
const {
  parseBlockmapBuffer,
  downloadDifferential,
  DiffUnavailableError,
} = require('./updateDiff.cjs');

const DEFAULT_CONFIG = {
  feedUrl: '',
  autoCheckOnLaunch: true,
  checkDelayMs: 3000,
  autoDownload: false,
  applyMode: 'auto', // auto | replace | installer | open
  requestTimeoutMs: 15000,
  /** 差量下载：关闭后始终全量（诊断/不支持 Range 的源可用）。 */
  differential: true,
};

const CHANNEL = 'update:state';
const APPLY_INTENT_FILE = 'apply-intent.json';
const APPLY_RESULT_FILE = 'apply-result.txt';
const APPLY_FAILURES_FILE = 'apply-failures.json';
const BASELINE_FILE = 'baseline.json';
const BOOT_GUARD_FILE = 'boot-guard.json';
const LAST_GOOD_FILE = 'last-good.json';
const SKIP_VERSIONS_FILE = 'skip-versions.json';
/** 安装脚本已拉起但迟迟没有结果时，等这么久再判定失败（脚本可能仍在等旧进程退出/装机）。 */
const APPLY_RESULT_GRACE_MS = 45_000;
/** 更新后首次启动：等标题页健康信号这么久仍未到，才提示回滚（避免加载慢误报）。 */
const BOOT_PROMPT_DELAY_MS = 15_000;
/** 连续启动异常次数达到该值后提示回滚。 */
const BOOT_ATTEMPTS_BEFORE_ROLLBACK = 2;
const MAX_SKIP_VERSIONS = 5;

let config = { ...DEFAULT_CONFIG };
let state = {
  stage: 'idle',
  currentVersion: '0.0.0',
  progress: 0,
  lastCheckAt: '',
  lastCheckError: '',
  failureCount: 0,
  manualReinstall: false,
  differential: false,
  packageBytes: 0,
  downloadBytes: 0,
  rollbackVersion: '',
  bootAttempts: 0,
};
let pending = null; // parseManifest 结果
let downloadedPath = '';
let checkPromise = null;
let downloadPromise = null;
let rollbackPromise = null;
let downloadController = null;
let downloadCancelled = false;
let autoCheckTimer = null;
let recoveryTimer = null;
let rollbackPromptTimer = null;
let initialized = false;

function snapshot() {
  return { ...state };
}

function setState(patch) {
  state = { ...state, ...patch };
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(CHANNEL, snapshot());
  }
  return snapshot();
}

function readJsonFile(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function writeJsonFile(file, value) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(value, null, 2), 'utf8');
    return true;
  } catch (error) {
    console.warn('[update] write json failed:', file, error && error.message);
    return false;
  }
}

function removeFileSafe(file) {
  try {
    fs.rmSync(file, { force: true });
  } catch {
    /* ignore */
  }
}

function readBaseline() {
  const dir = updatesDir();
  const baseline = readJsonFile(path.join(dir, BASELINE_FILE));
  if (!baseline || typeof baseline !== 'object') return null;
  const installerFile = String(baseline.installerFile || '');
  if (!installerFile) return null;
  const installerPath = path.join(dir, installerFile);
  const blockmapPath = `${installerPath}.blockmap`;
  if (!fs.existsSync(installerPath) || !fs.existsSync(blockmapPath)) return null;
  return {
    version: String(baseline.version || ''),
    installerFile,
    installerPath,
    blockmapPath,
    size: Number(baseline.size) || 0,
    sha256: String(baseline.sha256 || ''),
  };
}

/** 当前安装版本自己的安装包基线（用于下一次差量）。 */
function readDifferentialBaseline() {
  const baseline = readBaseline();
  if (!baseline) return null;
  if (compareVersions(baseline.version, app.getVersion()) !== 0) return null;
  try {
    const stat = fs.statSync(baseline.installerPath);
    if (!stat.isFile() || stat.size <= 0) return null;
    const blockmapBuffer = fs.readFileSync(baseline.blockmapPath);
    if (blockmapBuffer.length === 0) return null;
    return { ...baseline, blockmapBuffer };
  } catch {
    return null;
  }
}

function saveBaseline({ version, installerFile, blockmapFile, size, sha256 }) {
  if (!version || !installerFile) return null;
  const dir = updatesDir();
  const installerPath = path.join(dir, installerFile);
  const blockmapPath = path.join(dir, blockmapFile || `${installerFile}.blockmap`);
  if (!fs.existsSync(installerPath) || !fs.existsSync(blockmapPath)) return null;
  writeJsonFile(path.join(dir, BASELINE_FILE), {
    version: String(version),
    installerFile,
    blockmapFile: path.basename(blockmapPath),
    size: Number(size) || 0,
    sha256: String(sha256 || ''),
    savedAt: new Date().toISOString(),
  });
  return { installerPath, blockmapPath };
}

function readBootGuard() {
  const guard = readJsonFile(path.join(updatesDir(), BOOT_GUARD_FILE));
  if (!guard || typeof guard !== 'object') return null;
  const previous = guard.previous && typeof guard.previous === 'object' ? guard.previous : null;
  return {
    version: String(guard.version || ''),
    targetVersion: String(guard.targetVersion || guard.version || ''),
    attempts: Math.max(0, Number(guard.attempts) || 0),
    firstLaunchAt: String(guard.firstLaunchAt || ''),
    updatedAt: String(guard.updatedAt || ''),
    previous: previous
      ? {
          version: String(previous.version || ''),
          url: String(previous.url || ''),
          mirrors: Array.isArray(previous.mirrors) ? previous.mirrors.filter((item) => typeof item === 'string') : [],
          size: Math.max(0, Number(previous.size) || 0),
          sha256: String(previous.sha256 || ''),
          fileName: String(previous.fileName || ''),
          blockmapUrl: String(previous.blockmapUrl || ''),
          blockmapMirrors: Array.isArray(previous.blockmapMirrors)
            ? previous.blockmapMirrors.filter((item) => typeof item === 'string')
            : [],
        }
      : null,
  };
}

function writeBootGuard(guard) {
  writeJsonFile(path.join(updatesDir(), BOOT_GUARD_FILE), guard);
}

function clearBootGuard() {
  removeFileSafe(path.join(updatesDir(), BOOT_GUARD_FILE));
  if (rollbackPromptTimer) {
    clearTimeout(rollbackPromptTimer);
    rollbackPromptTimer = null;
  }
}

function readSkipVersions() {
  const data = readJsonFile(path.join(updatesDir(), SKIP_VERSIONS_FILE));
  if (!data || !Array.isArray(data.versions)) return [];
  return data.versions.map((value) => String(value || '')).filter(Boolean).slice(0, MAX_SKIP_VERSIONS);
}

function addSkipVersion(version, reason) {
  const normalized = String(version || '').trim();
  if (!normalized) return;
  const versions = [normalized, ...readSkipVersions().filter((item) => item !== normalized)].slice(
    0,
    MAX_SKIP_VERSIONS,
  );
  writeJsonFile(path.join(updatesDir(), SKIP_VERSIONS_FILE), {
    versions,
    reason: String(reason || ''),
    updatedAt: new Date().toISOString(),
  });
}

function pruneSkipVersionsBelow(version) {
  const versions = readSkipVersions().filter((item) => compareVersions(item, version) > 0);
  if (versions.length === 0) removeFileSafe(path.join(updatesDir(), SKIP_VERSIONS_FILE));
  else {
    writeJsonFile(path.join(updatesDir(), SKIP_VERSIONS_FILE), {
      versions,
      updatedAt: new Date().toISOString(),
    });
  }
}

function isSkippedVersion(version) {
  return readSkipVersions().includes(String(version || ''));
}

function loadConfig() {
  const candidates = [];
  if (process.env.XINGFULI_UPDATE_CONFIG) candidates.push(process.env.XINGFULI_UPDATE_CONFIG);
  if (process.env.PORTABLE_EXECUTABLE_DIR) {
    candidates.push(path.join(process.env.PORTABLE_EXECUTABLE_DIR, 'update-config.json'));
  }
  if (app.isPackaged) candidates.push(path.join(path.dirname(app.getPath('exe')), 'update-config.json'));
  candidates.push(path.join(__dirname, 'update-config.json'));

  for (const candidate of candidates) {
    if (!candidate) continue;
    const parsed = readJsonFile(candidate);
    if (parsed && typeof parsed === 'object') {
      config = { ...config, ...parsed };
      break;
    }
  }
  if (typeof process.env.XINGFULI_UPDATE_FEED === 'string' && process.env.XINGFULI_UPDATE_FEED.trim()) {
    config.feedUrl = process.env.XINGFULI_UPDATE_FEED.trim();
  }
  if (typeof config.checkDelayMs !== 'number' || !Number.isFinite(config.checkDelayMs)) {
    config.checkDelayMs = DEFAULT_CONFIG.checkDelayMs;
  }
  if (typeof config.requestTimeoutMs !== 'number' || !Number.isFinite(config.requestTimeoutMs)) {
    config.requestTimeoutMs = DEFAULT_CONFIG.requestTimeoutMs;
  }
  config.feedUrl = typeof config.feedUrl === 'string' ? config.feedUrl.trim() : '';
}

function describeError(error) {
  const message = error && error.message ? String(error.message) : '';
  if (!message) return '更新检查失败，请稍后重试。';
  if (/abort|timeout/i.test(message)) return '连接更新服务器超时，请检查网络后重试。';
  if (/ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ERR_INTERNET_DISCONNECTED/i.test(message)) return '无法连接更新服务器，请检查网络。';
  return message;
}

function withCacheBuster(url) {
  try {
    const parsed = new URL(url);
    // GitHub 的 release 下载地址会 302 到带签名的对象存储，附加查询参数有风险，跳过。
    if (/(^|\.)github\.com$|(^|\.)githubusercontent\.com$/.test(parsed.hostname)) return url;
    parsed.searchParams.set('_t', String(Date.now()));
    return parsed.toString();
  } catch {
    return url;
  }
}

function updatesDir() {
  const dir = path.join(app.getPath('userData'), 'updates');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/**
 * 清理 updates/。默认全清；传 keep 可保留安装包/blockmap（作为下一次差量基线）。
 * update.log 始终保留，方便失败后排查。
 */
function clearUpdatesCache(keep = []) {
  const dir = updatesDir();
  const keepSet = new Set(keep.filter(Boolean));
  keepSet.add('update.log');
  keepSet.add(SKIP_VERSIONS_FILE);
  keepSet.add(LAST_GOOD_FILE);
  let entries = [];
  try {
    entries = fs.readdirSync(dir);
  } catch {
    return;
  }
  for (const name of entries) {
    if (keepSet.has(name)) continue;
    try {
      fs.rmSync(path.join(dir, name), { recursive: true, force: true });
    } catch {
      /* 安装器/日志可能仍被占用，下次启动再清 */
    }
  }
}

function parseApplyResult(text) {
  const value = String(text || '').replace(/^\uFEFF/, '');
  const okMatch = value.match(/^ok=([01])/m);
  const messageMatch = value.match(/^message=(.*)$/m);
  const codeMatch = value.match(/^code=(-?\d+)$/m);
  return {
    ok: okMatch ? okMatch[1] === '1' : false,
    message: messageMatch ? messageMatch[1].trim() : '',
    code: codeMatch ? Number(codeMatch[1]) : null,
  };
}

function rememberApplyFailure(version, message) {
  const dir = updatesDir();
  const file = path.join(dir, APPLY_FAILURES_FILE);
  const previous = readJsonFile(file);
  const count = Math.max(0, Number(previous && previous.count) || 0) + 1;
  try {
    fs.writeFileSync(
      file,
      JSON.stringify(
        {
          count,
          version: String(version || ''),
          message: String(message || ''),
          updatedAt: new Date().toISOString(),
        },
        null,
        2,
      ),
      'utf8',
    );
  } catch (error) {
    console.warn('[update] persist apply failure failed:', error && error.message);
  }
  return count;
}

function writeApplyIntent(info) {
  writeJsonFile(path.join(updatesDir(), APPLY_INTENT_FILE), {
    version: String(info.version || ''),
    direction: info.direction === 'rollback' ? 'rollback' : 'upgrade',
    brokenVersion: String(info.brokenVersion || ''),
    releaseUrl: String(info.releaseUrl || ''),
    notes: String(info.notes || ''),
    previous: info.previous || null,
    asset: info.asset || null,
    startedAt: new Date().toISOString(),
  });
}

function finishSuccessfulUpdate(targetVersion, intent = null) {
  const dir = updatesDir();
  const asset = intent && intent.asset && typeof intent.asset === 'object' ? intent.asset : null;
  const installerFile = asset ? String(asset.fileName || '') : '';
  const blockmapFile = asset ? String(asset.blockmapFileName || (installerFile ? `${installerFile}.blockmap` : '')) : '';
  const keep = [];
  if (installerFile && blockmapFile) {
    const installerPath = path.join(dir, installerFile);
    const blockmapPath = path.join(dir, blockmapFile);
    if (fs.existsSync(installerPath) && fs.existsSync(blockmapPath)) {
      keep.push(installerFile, blockmapFile);
    }
  }

  clearUpdatesCache(keep);
  if (keep.length === 2) {
    saveBaseline({
      version: targetVersion || app.getVersion(),
      installerFile,
      blockmapFile,
      size: asset.size,
      sha256: asset.sha256,
    });
  }
  pruneSkipVersionsBelow(app.getVersion());

  // 更新后的首次启动：记录 guard；标题页健康后再删除。
  let bootAttempts = 0;
  if (
    intent &&
    intent.direction !== 'rollback' &&
    intent.previous &&
    targetVersion &&
    compareVersions(app.getVersion(), targetVersion) === 0
  ) {
    const existing = readBootGuard();
    if (existing && existing.targetVersion === targetVersion) {
      bootAttempts = existing.attempts;
    } else {
      const now = new Date().toISOString();
      writeBootGuard({
        version: app.getVersion(),
        targetVersion,
        attempts: 1,
        firstLaunchAt: now,
        updatedAt: now,
        previous: intent.previous,
      });
      bootAttempts = 1;
    }
  } else {
    clearBootGuard();
  }

  pending = null;
  downloadedPath = '';
  setState({
    stage: 'up-to-date',
    currentVersion: app.getVersion(),
    latestVersion: targetVersion || app.getVersion(),
    notes: '',
    pubDate: '',
    mandatory: false,
    releaseUrl: '',
    progress: 0,
    receivedBytes: 0,
    totalBytes: 0,
    packageBytes: 0,
    differential: false,
    downloadBytes: 0,
    rollbackVersion: '',
    bootAttempts,
    message: `已更新到 v${app.getVersion()}`,
    lastCheckError: '',
    failureCount: 0,
    manualReinstall: false,
  });
}

/** 回滚成功：清 guard、记录问题版本，保留回滚包作为后续差量基线。 */
function finalizeRollbackSuccess(intent) {
  const dir = updatesDir();
  const brokenVersion = String((intent && intent.brokenVersion) || '');
  const asset = intent && intent.asset && typeof intent.asset === 'object' ? intent.asset : null;
  const installerFile = asset ? String(asset.fileName || '') : '';
  const blockmapFile = asset ? String(asset.blockmapFileName || (installerFile ? `${installerFile}.blockmap` : '')) : '';
  const keep = [];
  if (installerFile && blockmapFile) {
    const installerPath = path.join(dir, installerFile);
    const blockmapPath = path.join(dir, blockmapFile);
    if (fs.existsSync(installerPath) && fs.existsSync(blockmapPath)) {
      keep.push(installerFile, blockmapFile);
    }
  }
  clearUpdatesCache(keep);
  if (keep.length === 2) {
    saveBaseline({
      version: app.getVersion(),
      installerFile,
      blockmapFile,
      size: asset.size,
      sha256: asset.sha256,
    });
  }
  clearBootGuard();
  removeFileSafe(path.join(dir, APPLY_INTENT_FILE));
  removeFileSafe(path.join(dir, APPLY_RESULT_FILE));
  if (brokenVersion) addSkipVersion(brokenVersion, '回滚后跳过曾启动异常的版本');

  pending = null;
  downloadedPath = '';
  setState({
    stage: 'up-to-date',
    currentVersion: app.getVersion(),
    latestVersion: app.getVersion(),
    notes: '',
    pubDate: '',
    mandatory: false,
    releaseUrl: '',
    progress: 0,
    receivedBytes: 0,
    totalBytes: 0,
    packageBytes: 0,
    differential: false,
    downloadBytes: 0,
    rollbackVersion: '',
    bootAttempts: 0,
    message: brokenVersion
      ? `已回滚到 v${app.getVersion()}，并暂停自动更新到 v${brokenVersion}。`
      : `已回滚到 v${app.getVersion()}。`,
    lastCheckError: '',
    failureCount: 0,
    manualReinstall: false,
  });
}

function failApplyOutcome(intent, message) {
  const count = rememberApplyFailure(intent && intent.version, message);
  const dir = updatesDir();
  const rollback = Boolean(intent && intent.direction === 'rollback');
  removeFileSafe(path.join(dir, APPLY_INTENT_FILE));
  removeFileSafe(path.join(dir, APPLY_RESULT_FILE));
  // 安装失败不删已下载的安装包：下次点“重新安装”可直接复用，不用再下一遍。
  const cachedInstaller = intent && intent.asset && intent.asset.fileName
    ? path.join(dir, path.basename(intent.asset.fileName))
    : '';
  if (cachedInstaller && fs.existsSync(cachedInstaller)) {
    const expectedSize = Number(intent.asset.size) || 0;
    const stat = fs.statSync(cachedInstaller);
    if (stat.isFile() && stat.size > 0 && (!expectedSize || stat.size === expectedSize)) {
      downloadedPath = cachedInstaller;
    } else {
      downloadedPath = '';
    }
  } else {
    downloadedPath = '';
  }
  pending = null;
  setState({
    stage: 'error',
    currentVersion: app.getVersion(),
    latestVersion: (intent && intent.version) || '',
    notes: (intent && intent.notes) || '',
    pubDate: '',
    mandatory: false,
    releaseUrl: (intent && intent.releaseUrl) || '',
    progress: downloadedPath ? 1 : 0,
    receivedBytes: 0,
    totalBytes: 0,
    packageBytes: 0,
    differential: false,
    downloadBytes: 0,
    rollbackVersion: rollback ? (intent && intent.version) || '' : '',
    bootAttempts: 0,
    message: rollback
      ? `上次回滚安装失败：${message}`
      : `上次更新安装失败：${message}`,
    failureCount: count,
    manualReinstall: count >= 2,
  });
}

/**
 * 上次退出安装后，新启动（或安装失败被旧版拉起）时读取结果：
 * - 版本已经达到目标版本 → 清理 updates/ 缓存（安装成功）；
 * - 脚本返回失败 → 写入失败计数并展示摘要，连续失败引导手动重装；
 * - 结果文件尚未写出 → 宽限 45s 轮询，避免和安装脚本竞态。
 */
function recoverApplyOutcome() {
  const dir = updatesDir();
  const intentPath = path.join(dir, APPLY_INTENT_FILE);
  const resultPath = path.join(dir, APPLY_RESULT_FILE);
  const intent = readJsonFile(intentPath);

  if (!intent) {
    removeFileSafe(resultPath);
    // 玩家手动重装成功（版本已追上失败记录里的目标版本）时，清掉旧失败计数；
    // 不动 baseline，避免丢了下一次差分需要的安装包。
    const failures = readJsonFile(path.join(dir, APPLY_FAILURES_FILE));
    if (
      failures &&
      failures.version &&
      compareVersions(app.getVersion(), failures.version) >= 0
    ) {
      removeFileSafe(path.join(dir, APPLY_FAILURES_FILE));
      removeFileSafe(resultPath);
    }
    return;
  }

  const targetVersion = String(intent.version || '');
  if (targetVersion && compareVersions(app.getVersion(), targetVersion) >= 0) {
    if (intent.direction === 'rollback') finalizeRollbackSuccess(intent);
    else finishSuccessfulUpdate(targetVersion, intent);
    return;
  }

  let result = null;
  if (fs.existsSync(resultPath)) {
    try {
      result = parseApplyResult(fs.readFileSync(resultPath, 'utf8'));
    } catch {
      result = null;
    }
  }

  if (!result) {
    const startedAt = Date.parse(intent.startedAt || '');
    const age = Number.isFinite(startedAt) ? Date.now() - startedAt : Number.POSITIVE_INFINITY;
    if (age < APPLY_RESULT_GRACE_MS) {
      if (!recoveryTimer) {
        recoveryTimer = setTimeout(() => {
          recoveryTimer = null;
          recoverApplyOutcome();
        }, 2000);
      }
      return;
    }
    failApplyOutcome(intent, '更新安装器未返回结果（可能被安全软件拦截或安装被取消）。');
    return;
  }

  if (result.ok) {
    failApplyOutcome(
      intent,
      `安装程序报告成功，但当前版本仍为 v${app.getVersion()}，请手动重新安装。`,
    );
    return;
  }
  failApplyOutcome(
    intent,
    result.message ||
      (Number.isFinite(result.code)
        ? `安装程序退出码：${result.code}`
        : '安装程序未能完成升级。'),
  );
}

/**
 * 更新后启动守护：上一次启动没等到标题页健康信号时，本次启动累计次数；
 * 达到阈值后延迟 15s 仍无健康信号才弹回滚提示（给慢机器/加载器留余量）。
 */
function handleBootGuardOnLaunch() {
  const guard = readBootGuard();
  if (!guard) return;
  if (!guard.targetVersion || compareVersions(app.getVersion(), guard.targetVersion) !== 0) {
    clearBootGuard();
    return;
  }
  const attempts = guard.attempts + 1;
  const next = { ...guard, attempts, updatedAt: new Date().toISOString() };
  writeBootGuard(next);
  state = { ...state, bootAttempts: attempts };

  if (
    attempts >= BOOT_ATTEMPTS_BEFORE_ROLLBACK &&
    guard.previous &&
    guard.previous.version &&
    guard.previous.url
  ) {
    if (rollbackPromptTimer) clearTimeout(rollbackPromptTimer);
    rollbackPromptTimer = setTimeout(() => {
      rollbackPromptTimer = null;
      showRollbackPrompt(next);
    }, BOOT_PROMPT_DELAY_MS);
  }
}

function showRollbackPrompt(guard) {
  if (!guard || !guard.previous) return snapshot();
  if (state.stage === 'downloading' || state.stage === 'ready' || state.stage === 'restarting') {
    return snapshot();
  }
  const previous = guard.previous;
  return setState({
    stage: 'rollback',
    latestVersion: guard.targetVersion || app.getVersion(),
    currentVersion: app.getVersion(),
    rollbackVersion: previous.version || '',
    bootAttempts: guard.attempts,
    mandatory: false,
    notes: '',
    pubDate: '',
    releaseUrl: '',
    progress: 0,
    receivedBytes: 0,
    totalBytes: previous.size || 0,
    packageBytes: previous.size || 0,
    differential: false,
    downloadBytes: 0,
    message: `新版本 v${guard.targetVersion} 已连续 ${guard.attempts} 次启动未到达标题页。可回滚到 v${previous.version}。`,
  });
}

/** 渲染层标题页加载完成：记录 last-good，删除启动守护（正在回滚时保留）。 */
function markBootHealthy() {
  const now = new Date().toISOString();
  writeJsonFile(path.join(updatesDir(), LAST_GOOD_FILE), { version: app.getVersion(), at: now });
  if (rollbackPromptTimer) {
    clearTimeout(rollbackPromptTimer);
    rollbackPromptTimer = null;
  }
  const rollingBack =
    state.rollbackVersion &&
    (state.stage === 'downloading' || state.stage === 'ready' || state.stage === 'restarting');
  if (!rollingBack) {
    clearBootGuard();
  }
  if (state.stage === 'rollback') {
    setState({
      stage: 'idle',
      message: '',
      rollbackVersion: '',
      bootAttempts: 0,
      progress: 0,
      receivedBytes: 0,
      totalBytes: 0,
      packageBytes: 0,
    });
  }
  return snapshot();
}

function deriveReleasePage() {
  if (!config.feedUrl) return '';
  try {
    const parsed = new URL(config.feedUrl);
    const match = parsed.pathname.match(/^\/([^/]+)\/([^/]+)\/releases\//);
    if (match) return `${parsed.origin}/${match[1]}/${match[2]}/releases/latest`;
  } catch {
    /* ignore */
  }
  return '';
}

function currentReleaseUrl() {
  if (pending && pending.releaseUrl) return pending.releaseUrl;
  if (state.releaseUrl) return state.releaseUrl;
  return deriveReleasePage();
}

async function fetchJson(url) {
  const response = await net.fetch(url, {
    cache: 'no-store',
    headers: { 'Cache-Control': 'no-cache', Pragma: 'no-cache' },
    signal: AbortSignal.timeout(config.requestTimeoutMs),
  });
  if (!response.ok) throw new Error(`更新清单请求失败（HTTP ${response.status}）`);
  return response.json();
}

async function checkUpdate(options = {}) {
  const silent = options.silent === true;
  const manual = options.manual === true && !silent;
  if (!config.feedUrl) {
    return setState({ stage: 'idle', message: '' });
  }
  if (checkPromise) return checkPromise;
  if (state.stage === 'downloading' || state.stage === 'ready' || state.stage === 'restarting') {
    return snapshot();
  }

  setState({ stage: 'checking', message: '', progress: 0 });
  checkPromise = (async () => {
    try {
      const manifestUrl = withCacheBuster(config.feedUrl);
      const raw = await fetchJson(manifestUrl);
      const manifest = parseManifest(raw, {
        manifestUrl,
        platform: process.platform,
        arch: process.arch,
      });
      if (!manifest) throw new Error('更新清单格式不正确（缺少 version 或下载地址）。');

      const checkedAt = new Date().toISOString();
      if (!isNewer(manifest.version, app.getVersion())) {
        pending = null;
        return setState({
          stage: 'up-to-date',
          latestVersion: manifest.version,
          notes: '',
          pubDate: '',
          mandatory: false,
          releaseUrl: '',
          progress: 0,
          receivedBytes: 0,
          totalBytes: 0,
          packageBytes: 0,
          differential: false,
          downloadBytes: 0,
          rollbackVersion: '',
          bootAttempts: state.bootAttempts,
          message: '',
          lastCheckAt: checkedAt,
          lastCheckError: '',
        });
      }

      // 回滚过的“问题版本”：自动检查直接跳过；设置面板手动检查时仍允许重试。
      if (isSkippedVersion(manifest.version) && !manual) {
        pending = null;
        return setState({
          stage: 'up-to-date',
          latestVersion: manifest.version,
          notes: '',
          pubDate: '',
          mandatory: false,
          releaseUrl: '',
          progress: 0,
          receivedBytes: 0,
          totalBytes: 0,
          packageBytes: 0,
          differential: false,
          downloadBytes: 0,
          rollbackVersion: '',
          bootAttempts: state.bootAttempts,
          message: `已跳过曾启动异常的 v${manifest.version}，发布更新版本后会自动恢复检查。`,
          lastCheckAt: checkedAt,
          lastCheckError: '',
        });
      }

      pending = manifest;
      downloadedPath = '';
      const available = setState({
        stage: 'available',
        latestVersion: manifest.version,
        notes: manifest.notes,
        pubDate: manifest.pubDate,
        mandatory: requiresMandatoryUpdate(manifest, app.getVersion()),
        releaseUrl: manifest.releaseUrl || '',
        progress: 0,
        receivedBytes: 0,
        totalBytes: manifest.asset.size,
        packageBytes: manifest.asset.size,
        differential: false,
        downloadBytes: 0,
        rollbackVersion: '',
        bootAttempts: state.bootAttempts,
        message: manual && isSkippedVersion(manifest.version)
          ? `v${manifest.version} 曾启动异常并被回滚，确认要再次尝试更新吗？`
          : '',
        lastCheckAt: checkedAt,
        lastCheckError: '',
      });
      if (config.autoDownload) void downloadUpdate();
      return available;
    } catch (error) {
      pending = null;
      const message = describeError(error);
      const checkedAt = new Date().toISOString();
      // 启动时的静默检测失败不弹窗打扰玩家，但结果会记录在设置面板里。
      if (silent) {
        return setState({
          stage: 'idle',
          message: '',
          progress: 0,
          lastCheckAt: checkedAt,
          lastCheckError: message,
        });
      }
      return setState({
        stage: 'error',
        message,
        progress: 0,
        lastCheckAt: checkedAt,
        lastCheckError: message,
      });
    } finally {
      checkPromise = null;
    }
  })();

  return checkPromise;
}

function combineAbortSignals(controller, timeoutMs) {
  const timeout = AbortSignal.timeout(timeoutMs);
  if (!controller) return timeout;
  if (typeof AbortSignal.any === 'function') {
    return AbortSignal.any([controller.signal, timeout]);
  }
  return controller.signal;
}

/** 拉取目标安装包的 blockmap（小文件）；失败返回 null，不阻断更新。 */
async function fetchBlockmapForAsset(asset, controller) {
  if (!asset || !asset.blockmapUrl) return null;
  const candidates = [asset.blockmapUrl, ...(Array.isArray(asset.blockmapMirrors) ? asset.blockmapMirrors : [])];
  let lastError = null;
  for (const url of candidates) {
    try {
      const response = await net.fetch(url, {
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache', Pragma: 'no-cache' },
        signal: combineAbortSignals(controller, 20000),
      });
      if (!response.ok) throw new Error(`blockmap HTTP ${response.status}`);
      const buffer = Buffer.from(await response.arrayBuffer());
      if (buffer.length === 0 || buffer.length > 16 * 1024 * 1024) {
        throw new Error('blockmap 体积异常');
      }
      parseBlockmapBuffer(buffer); // 提前校验 gzip/JSON/版本
      return { buffer, url };
    } catch (error) {
      if (error && (error.name === 'AbortError' || error.code === 'ABORT_ERR')) throw error;
      lastError = error;
    }
  }
  console.warn('[update] blockmap 获取失败，将无法做下一次差分：', lastError && lastError.message);
  return null;
}

function storeBlockmap(targetInstaller, blockmap) {
  if (!blockmap || !blockmap.buffer) return false;
  try {
    fs.writeFileSync(`${targetInstaller}.blockmap`, blockmap.buffer);
    return true;
  } catch (error) {
    console.warn('[update] 保存 blockmap 失败：', error && error.message);
    return false;
  }
}

async function hashFile(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(file);
    stream.on('error', reject);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

/** 已下载但尚未安装的安装包：size + sha256 与清单一致才复用。 */
async function findReusableInstaller(asset, target) {
  try {
    const stat = fs.statSync(target);
    if (!stat.isFile() || stat.size <= 0) return '';
    if (asset.size > 0 && stat.size !== asset.size) return '';
    if (asset.sha256) {
      const digest = await hashFile(target);
      if (digest !== asset.sha256) return '';
    }
    return target;
  } catch {
    return '';
  }
}

async function fetchToFile(url, asset, temp, onBytes, controller) {
  // 总时长不设限（安装包可能几百 MB），改为 30 秒无数据即判超时。
  let idleTimer = setTimeout(() => controller.abort(), 30000);
  let stream = null;
  let received = 0;

  try {
    const response = await net.fetch(url, { cache: 'no-store', signal: controller.signal });
    if (!response.ok) throw new Error(`下载失败（HTTP ${response.status}）`);
    if (!response.body) throw new Error('下载失败（响应流为空）');

    const headerSize = Number(response.headers.get('content-length'));
    const total = Number.isFinite(headerSize) && headerSize > 0 ? headerSize : asset.size;

    const hash = crypto.createHash('sha256');
    stream = fs.createWriteStream(temp);
    let streamError = null;
    stream.on('error', (error) => {
      streamError = error;
    });

    for await (const chunk of response.body) {
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => controller.abort(), 30000);

      hash.update(chunk);
      received += chunk.length;
      await new Promise((resolve, reject) => {
        stream.write(chunk, (error) => (error ? reject(error) : resolve()));
      });
      if (streamError) throw streamError;
      if (typeof onBytes === 'function') onBytes(received, total);
    }

    await new Promise((resolve, reject) => {
      stream.once('error', reject);
      stream.end(() => resolve());
    });
    stream = null;
    return { received, digest: hash.digest('hex') };
  } finally {
    clearTimeout(idleTimer);
    if (stream) {
      try {
        stream.destroy();
      } catch {
        /* ignore */
      }
    }
  }
}

function cancelledDownloadState(asset) {
  downloadedPath = '';
  return setState({
    stage: 'available',
    progress: 0,
    receivedBytes: 0,
    totalBytes: asset.size,
    packageBytes: asset.size,
    differential: false,
    downloadBytes: 0,
    message: '下载已取消，可稍后重新下载。',
  });
}

async function startDownload() {
  if (!pending) {
    await checkUpdate();
    if (!pending) return snapshot();
  }

  const { asset } = pending;
  const target = path.join(updatesDir(), asset.fileName);
  const temp = `${target}.part`;
  // 主地址失败时依次尝试镜像（大陆访问 GitHub 经常超时）。
  const candidates = [asset.url, ...(Array.isArray(asset.mirrors) ? asset.mirrors : [])];

  downloadCancelled = false;
  downloadController = null;
  setState({
    stage: 'downloading',
    progress: 0,
    receivedBytes: 0,
    totalBytes: asset.size,
    packageBytes: asset.size,
    differential: false,
    downloadBytes: 0,
    message: '正在校验本机安装包缓存…',
  });

  const run = (async () => {
    try {
      const reusable = await findReusableInstaller(asset, target);
      if (downloadCancelled) return cancelledDownloadState(asset);
      if (reusable) {
        downloadedPath = reusable;
        const size = fs.statSync(reusable).size;
        // 旧缓存可能没有 blockmap：补拉一次，保证下一次还能差分。
        if (config.differential !== false && asset.blockmapUrl && !fs.existsSync(`${reusable}.blockmap`)) {
          const controller = new AbortController();
          downloadController = controller;
          try {
            const blockmap = await fetchBlockmapForAsset(asset, controller);
            if (blockmap) storeBlockmap(reusable, blockmap);
          } catch {
            /* 取消或超时都不影响“已下载包可直接安装” */
          } finally {
            if (downloadController === controller) downloadController = null;
          }
        }
        if (downloadCancelled) return cancelledDownloadState(asset);
        return setState({
          stage: 'ready',
          progress: 1,
          receivedBytes: size,
          totalBytes: size,
          packageBytes: size,
          differential: false,
          downloadBytes: 0,
          message: '已找到校验通过的本机安装包，无需重新下载。',
        });
      }
    } catch {
      /* 校验失败按未缓存处理 */
    }

    try {
      fs.rmSync(temp, { force: true });
    } catch {
      /* ignore */
    }

    let newBlockmap = null;
    const baseline = config.differential !== false ? readDifferentialBaseline() : null;
    if (baseline && asset.blockmapUrl) {
      const controller = new AbortController();
      downloadController = controller;
      try {
        setState({ message: '正在获取差分清单…' });
        newBlockmap = await fetchBlockmapForAsset(asset, controller);
        if (newBlockmap && !downloadCancelled) {
          setState({
            message: '正在计算差量…',
            differential: true,
            packageBytes: asset.size,
            downloadBytes: 0,
            totalBytes: 0,
            progress: 0,
            receivedBytes: 0,
          });
        }
      } catch (error) {
        if (downloadCancelled) return cancelledDownloadState(asset);
        console.warn('[update] 差分准备失败，改用全量：', error && error.message);
        newBlockmap = null;
      } finally {
        if (downloadController === controller) downloadController = null;
      }
    }

    if (newBlockmap && baseline && !downloadCancelled) {
      for (const url of candidates) {
        if (downloadCancelled) break;
        const controller = new AbortController();
        downloadController = controller;
        let lastEmit = 0;
        try {
          const result = await downloadDifferential({
            fetchImpl: net.fetch,
            newUrl: url,
            blockmapCandidates: [asset.blockmapUrl],
            newBlockmapBuffer: newBlockmap.buffer,
            oldFilePath: baseline.installerPath,
            oldBlockmapBuffer: baseline.blockmapBuffer,
            outputPath: temp,
            tempDir: updatesDir(),
            signal: controller.signal,
            expectedSize: asset.size || undefined,
            expectedSha256: asset.sha256 || '',
            logger: (message) => console.log('[update]', message),
            onPhase: (phase) => {
              if (phase === 'assemble') {
                setState({ message: '正在拼装并校验差量更新…' });
              }
            },
            onProgress: (received, total) => {
              const now = Date.now();
              if (now - lastEmit < 180 && received < total) return;
              lastEmit = now;
              setState({
                progress: total > 0 ? Math.min(1, received / total) : 0,
                receivedBytes: received,
                totalBytes: total,
                packageBytes: asset.size,
                differential: true,
                downloadBytes: total,
                message: `差量下载：仅需 ${formatBytes(total)}（完整包 ${formatBytes(asset.size)}）`,
              });
            },
          });

          if (downloadCancelled) {
            removeFileSafe(temp);
            break;
          }
          await new Promise((resolve, reject) => {
            try {
              fs.rmSync(target, { force: true });
              fs.renameSync(temp, target);
              resolve();
            } catch (error) {
              reject(error);
            }
          });
          storeBlockmap(target, newBlockmap);
          downloadedPath = target;
          return setState({
            stage: 'ready',
            progress: 1,
            receivedBytes: asset.size || result.totalBytes,
            totalBytes: asset.size || result.totalBytes,
            packageBytes: asset.size || result.totalBytes,
            differential: true,
            downloadBytes: result.downloadBytes,
            message: `差量更新完成：本次仅下载 ${formatBytes(result.downloadBytes)}（完整包 ${formatBytes(
              asset.size || result.totalBytes,
            )}）`,
          });
        } catch (error) {
          removeFileSafe(temp);
          if (downloadCancelled) break;
          console.warn('[update] 差量下载失败，尝试回退：', error && error.message);
        } finally {
          if (downloadController === controller) downloadController = null;
        }
      }
    }

    if (downloadCancelled) return cancelledDownloadState(asset);
    setState({
      message: newBlockmap ? '差分不可用，已切换为全量下载…' : '',
      progress: 0,
      receivedBytes: 0,
      totalBytes: asset.size,
      packageBytes: asset.size,
      differential: false,
      downloadBytes: 0,
    });
    removeFileSafe(temp);
    let lastError = null;

    for (let index = 0; index < candidates.length; index += 1) {
      if (downloadCancelled) break;
      const url = candidates[index];
      const controller = new AbortController();
      downloadController = controller;
      let lastEmit = 0;
      try {
        const { received, digest } = await fetchToFile(
          url,
          asset,
          temp,
          (bytes, total) => {
            const now = Date.now();
            if (now - lastEmit < 180 && (total <= 0 || bytes < total)) return;
            lastEmit = now;
            setState({
              progress: total > 0 ? Math.min(1, bytes / total) : 0,
              receivedBytes: bytes,
              totalBytes: total,
              packageBytes: asset.size,
              differential: false,
            });
          },
          controller,
        );

        if (downloadCancelled) {
          removeFileSafe(temp);
          break;
        }
        if (asset.sha256 && digest !== asset.sha256) {
          throw new Error('安装包校验失败，文件可能已损坏，请重试。');
        }

        fs.rmSync(target, { force: true });
        fs.renameSync(temp, target);
        downloadedPath = target;

        if (!newBlockmap && config.differential !== false && asset.blockmapUrl) {
          try {
            newBlockmap = await fetchBlockmapForAsset(asset, controller);
          } catch {
            newBlockmap = null;
          }
        }
        if (newBlockmap) storeBlockmap(target, newBlockmap);

        return setState({
          stage: 'ready',
          progress: 1,
          receivedBytes: received,
          totalBytes: received,
          packageBytes: received,
          differential: false,
          downloadBytes: received,
          message: `${formatBytes(received)} 已下载完成`,
        });
      } catch (error) {
        lastError = error;
        removeFileSafe(temp);
        if (downloadCancelled) break;
        if (index < candidates.length - 1) {
          setState({ progress: 0, receivedBytes: 0 });
        }
      } finally {
        if (downloadController === controller) downloadController = null;
      }
    }

    if (downloadCancelled) return cancelledDownloadState(asset);
    downloadedPath = '';
    return setState({ stage: 'error', message: describeError(lastError), progress: 0 });
  })();

  downloadPromise = run.finally(() => {
    downloadPromise = null;
    downloadController = null;
  });

  return downloadPromise;
}

async function downloadUpdate() {
  if (rollbackPromise) return snapshot();
  if (downloadPromise) {
    await downloadPromise.catch(() => {});
    if (!downloadCancelled) return snapshot();
    return startDownload();
  }
  return startDownload();
}

function cancelledRollbackState(previous) {
  downloadedPath = '';
  return setState({
    stage: 'rollback',
    progress: 0,
    receivedBytes: 0,
    totalBytes: previous.size || 0,
    packageBytes: previous.size || 0,
    differential: false,
    downloadBytes: 0,
    rollbackVersion: previous.version || '',
    message: '已取消回滚下载，可稍后再试。',
  });
}

/** 回滚下载：使用上一版本清单里的全量安装包（不做差分，避免再引入旧 blockmap 依赖）。 */
async function startRollbackDownload() {
  const guard = readBootGuard();
  const previous = guard && guard.previous;
  if (!previous || !previous.url) {
    return setState({ stage: 'error', message: '回滚信息缺失，请从官网重新下载上一版本安装包。' });
  }
  if (state.stage === 'downloading' || state.stage === 'restarting') return snapshot();
  if (rollbackPromise) return rollbackPromise;

  const fileName = path.basename(previous.fileName || 'Xingfuli404-Setup-rollback.exe');
  const target = path.join(updatesDir(), fileName);
  const temp = `${target}.part`;
  const asset = {
    url: previous.url,
    mirrors: previous.mirrors || [],
    size: previous.size || 0,
    sha256: previous.sha256 || '',
    fileName,
  };
  const candidates = [asset.url, ...(asset.mirrors || [])];

  downloadCancelled = false;
  downloadController = null;
  setState({
    stage: 'downloading',
    latestVersion: guard.targetVersion,
    rollbackVersion: previous.version,
    bootAttempts: guard.attempts,
    mandatory: false,
    notes: '',
    pubDate: '',
    releaseUrl: '',
    progress: 0,
    receivedBytes: 0,
    totalBytes: previous.size || 0,
    packageBytes: previous.size || 0,
    differential: false,
    downloadBytes: 0,
    message: '正在准备回滚安装包…',
  });

  rollbackPromise = (async () => {
    try {
      const reusable = await findReusableInstaller(asset, target);
      if (downloadCancelled) return cancelledRollbackState(previous);
      if (reusable) {
        downloadedPath = reusable;
        const size = fs.statSync(reusable).size;
        if (previous.blockmapUrl && !fs.existsSync(`${reusable}.blockmap`)) {
          const controller = new AbortController();
          downloadController = controller;
          try {
            const blockmap = await fetchBlockmapForAsset(
              { blockmapUrl: previous.blockmapUrl, blockmapMirrors: previous.blockmapMirrors },
              controller,
            );
            if (blockmap) storeBlockmap(reusable, blockmap);
          } catch {
            /* 回滚包没有 blockmap 也能安装 */
          } finally {
            if (downloadController === controller) downloadController = null;
          }
        }
        if (downloadCancelled) return cancelledRollbackState(previous);
        return setState({
          stage: 'ready',
          progress: 1,
          receivedBytes: size,
          totalBytes: size,
          packageBytes: size,
          differential: false,
          downloadBytes: 0,
          rollbackVersion: previous.version,
          message: '已找到上一版本安装包，无需重新下载。',
        });
      }
    } catch {
      /* 按未缓存处理 */
    }

    removeFileSafe(temp);
    let lastError = null;
    for (const url of candidates) {
      if (downloadCancelled) break;
      const controller = new AbortController();
      downloadController = controller;
      let lastEmit = 0;
      try {
        const { received, digest } = await fetchToFile(
          url,
          asset,
          temp,
          (bytes, total) => {
            const now = Date.now();
            if (now - lastEmit < 180 && (total <= 0 || bytes < total)) return;
            lastEmit = now;
            setState({
              progress: total > 0 ? Math.min(1, bytes / total) : 0,
              receivedBytes: bytes,
              totalBytes: total,
              packageBytes: previous.size || total,
              differential: false,
              rollbackVersion: previous.version,
              message: `正在下载回滚安装包 v${previous.version}…`,
            });
          },
          controller,
        );
        if (downloadCancelled) {
          removeFileSafe(temp);
          break;
        }
        if (asset.sha256 && digest !== asset.sha256) {
          throw new Error('回滚安装包校验失败，请重试。');
        }
        fs.rmSync(target, { force: true });
        fs.renameSync(temp, target);
        downloadedPath = target;

        if (previous.blockmapUrl) {
          try {
            const blockmap = await fetchBlockmapForAsset(
              { blockmapUrl: previous.blockmapUrl, blockmapMirrors: previous.blockmapMirrors },
              controller,
            );
            if (blockmap) storeBlockmap(target, blockmap);
          } catch {
            /* ignore */
          }
        }
        return setState({
          stage: 'ready',
          progress: 1,
          receivedBytes: received,
          totalBytes: received,
          packageBytes: received,
          differential: false,
          downloadBytes: 0,
          rollbackVersion: previous.version,
          message: `回滚包 v${previous.version} 已下载完成`,
        });
      } catch (error) {
        lastError = error;
        removeFileSafe(temp);
        if (downloadCancelled) break;
      } finally {
        if (downloadController === controller) downloadController = null;
      }
    }

    if (downloadCancelled) return cancelledRollbackState(previous);
    downloadedPath = '';
    return setState({
      stage: 'error',
      rollbackVersion: previous.version,
      message: `回滚包下载失败：${describeError(lastError)}`,
    });
  })().finally(() => {
    rollbackPromise = null;
    downloadController = null;
  });

  return rollbackPromise;
}

async function rollbackUpdate() {
  return startRollbackDownload();
}

function cancelDownload() {
  if (state.stage !== 'downloading') return snapshot();
  downloadCancelled = true;
  try {
    if (downloadController) downloadController.abort();
  } catch {
    /* ignore */
  }
  return snapshot();
}

/**
 * 生成一个替换脚本：等主进程退出 → 用新 exe 覆盖原 exe → 重新启动。
 * 用 UTF-8 BOM 写 .ps1，PowerShell 5.1 才能正确读出中文路径。
 */
function writeSwapScript(targetExe, newExe) {
  const dir = path.dirname(newExe);
  const scriptPath = path.join(dir, 'apply-update.ps1');
  const logPath = path.join(dir, 'update.log');
  fs.writeFileSync(scriptPath, buildSwapScript({ targetExe, newExe, logPath }), 'utf8');
  return scriptPath;
}

function relaunchViaScript(targetExe, newExe) {
  const scriptPath = writeSwapScript(targetExe, newExe);
  const child = spawn(
    'powershell.exe',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', scriptPath],
    { detached: true, stdio: 'ignore', windowsHide: true },
  );
  child.unref();
}

function runInstallerSilentAndRelaunch(installerExe, targetExe, meta = {}) {
  const dir = path.dirname(installerExe);
  const scriptName = 'apply-installer-update.js';
  const scriptPath = path.join(dir, scriptName);
  const progressPath = path.join(dir, 'update-progress.txt');
  const progressHtaPath = path.join(dir, 'update-progress.hta');
  const logPath = path.join(dir, 'update.log');
  const resultPath = path.join(dir, APPLY_RESULT_FILE);
  try {
    fs.rmSync(resultPath, { force: true });
    fs.rmSync(progressPath, { force: true });
  } catch {
    /* ignore */
  }
  removeFileSafe(path.join(dir, 'apply-installer-update.ps1'));
  removeFileSafe(path.join(dir, 'apply-installer-update.cmd'));
  try {
    fs.writeFileSync(scriptPath, buildInstallerWshScript(), 'ascii');
    fs.writeFileSync(
      progressHtaPath,
      buildInstallerProgressHta({
        progressFilePath: progressPath,
        targetVersion: meta.version || '',
        direction: meta.direction === 'rollback' ? 'rollback' : 'upgrade',
      }),
      'utf8',
    );
    const wscriptExe = path.join(
      process.env.SystemRoot || 'C:\\Windows',
      'System32',
      'wscript.exe',
    );
    const child = spawn(
      wscriptExe,
      ['//B', '//NoLogo', '//E:JScript', scriptPath],
      {
        cwd: dir,
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
        env: {
          ...process.env,
          XFL_PARENT_PID: String(process.pid),
          XFL_INSTALLER: installerExe,
          XFL_TARGET: targetExe,
          XFL_LOG: logPath,
          XFL_RESULT: resultPath,
          XFL_PROGRESS_FILE: progressPath,
          XFL_PROGRESS_HTA: progressHtaPath,
          XFL_SHOW_PROGRESS: '1',
          XFL_RELAUNCH: '1',
          XINGFULI_INSTALL_DIR: path.dirname(targetExe),
        },
      },
    );
    child.unref();
    return true;
  } catch (error) {
    console.warn('[update] failed to launch installer helper:', error && error.message);
    return false;
  }
}

function finishQuit(message = '正在重启游戏完成更新…') {
  setState({ stage: 'restarting', message });
  setTimeout(() => app.quit(), 400);
}

function applyRollback() {
  if (!downloadedPath || !fs.existsSync(downloadedPath)) {
    return setState({ stage: 'error', message: '回滚包不存在，请重新下载。' });
  }
  const guard = readBootGuard();
  const previous = guard && guard.previous;
  if (!previous || !previous.version) {
    return setState({ stage: 'error', message: '回滚信息已失效，请重启后重试或从官网安装上一版本。' });
  }
  if (process.platform !== 'win32') {
    shell.showItemInFolder(downloadedPath);
    return setState({ stage: 'rollback', message: '请手动运行已下载的上一版本安装包。' });
  }

  writeApplyIntent({
    version: previous.version,
    direction: 'rollback',
    brokenVersion: app.getVersion(),
    releaseUrl: '',
    notes: '',
    previous: null,
    asset: {
      fileName: path.basename(downloadedPath),
      blockmapFileName: `${path.basename(downloadedPath)}.blockmap`,
      size: fs.statSync(downloadedPath).size,
      sha256: previous.sha256 || '',
    },
  });
  if (
    !runInstallerSilentAndRelaunch(downloadedPath, process.execPath, {
      version: previous.version,
      direction: 'rollback',
    })
  ) {
    removeFileSafe(path.join(updatesDir(), APPLY_INTENT_FILE));
    return setState({
      stage: 'error',
      message: '无法启动回滚安装器，请检查安全软件后重试，或从官网手动安装上一版本。',
    });
  }
  finishQuit(`正在回滚到 v${previous.version}，完成后会自动重新打开…`);
  return snapshot();
}

function applyUpdate() {
  if (!downloadedPath || !fs.existsSync(downloadedPath)) {
    return setState({ stage: 'error', message: '更新包不存在，请重新下载。' });
  }
  if (state.rollbackVersion) return applyRollback();

  const portableExe = process.env.PORTABLE_EXECUTABLE_FILE || '';
  const mode = config.applyMode || 'auto';
  const kind = (pending && pending.asset && pending.asset.kind) || '';

  if (process.platform === 'win32') {
    if (mode === 'open') {
      shell.showItemInFolder(downloadedPath);
      return snapshot();
    }
    if (kind === 'installer' || mode === 'installer' || (mode === 'auto' && !portableExe && kind !== 'portable')) {
      if (portableExe) {
        // 旧版便携版首次迁移到正式安装程序：打开中文安装向导，让玩家自选安装目录。
        spawn(downloadedPath, [], { detached: true, stdio: 'ignore' }).unref();
      } else {
        // 已安装桌面客户端：静默执行 NSIS /S 覆盖升级，完成后自动拉起新版游戏。
        writeApplyIntent({
          version: pending && pending.version,
          direction: 'upgrade',
          releaseUrl: pending && pending.releaseUrl,
          notes: pending && pending.notes,
          previous: pending && pending.previous,
          asset: {
            fileName: path.basename(downloadedPath),
            blockmapFileName: `${path.basename(downloadedPath)}.blockmap`,
            size: fs.statSync(downloadedPath).size,
            sha256: (pending && pending.asset && pending.asset.sha256) || '',
          },
        });
        if (
          !runInstallerSilentAndRelaunch(downloadedPath, process.execPath, {
            version: pending && pending.version,
            direction: 'upgrade',
          })
        ) {
          removeFileSafe(path.join(updatesDir(), APPLY_INTENT_FILE));
          return setState({
            stage: 'error',
            message: '无法启动更新安装器，请检查安全软件后重试，或从官网下载安装包手动安装。',
          });
        }
      }
      finishQuit();
      return snapshot();
    }
    if (portableExe && fs.existsSync(portableExe)) {
      relaunchViaScript(portableExe, downloadedPath);
      finishQuit();
      return snapshot();
    }
    // 免安装但拿不到原始 exe 路径：退化为“打开所在文件夹”，让玩家手动替换。
    shell.showItemInFolder(downloadedPath);
    return setState({
      stage: 'ready',
      message: '已下载完成，请用同名文件替换旧的游戏 exe。',
    });
  }

  if (process.platform === 'darwin') {
    void shell.openPath(downloadedPath);
    finishQuit();
    return snapshot();
  }

  shell.showItemInFolder(downloadedPath);
  return setState({ stage: 'ready', message: '已下载完成，请替换旧的 AppImage 后重新启动。' });
}

function dismiss() {
  setState({
    stage: 'idle',
    message: '',
    progress: 0,
    receivedBytes: 0,
    totalBytes: 0,
    packageBytes: 0,
    differential: false,
    downloadBytes: 0,
    rollbackVersion: '',
  });
  return snapshot();
}

function registerIpc() {
  const { ipcMain } = require('electron');
  ipcMain.handle('update:get-state', () => snapshot());
  ipcMain.handle('update:check', () => checkUpdate({ manual: true }));
  ipcMain.handle('update:download', () => downloadUpdate());
  ipcMain.handle('update:cancel', () => cancelDownload());
  ipcMain.handle('update:apply', () => applyUpdate());
  ipcMain.handle('update:dismiss', () => dismiss());
  ipcMain.handle('update:rollback', () => rollbackUpdate());
  ipcMain.handle('update:boot-healthy', () => markBootHealthy());
  ipcMain.handle('update:reveal', () => {
    if (downloadedPath && fs.existsSync(downloadedPath)) shell.showItemInFolder(downloadedPath);
    return snapshot();
  });
  ipcMain.handle('update:open-log', () => {
    const dir = updatesDir();
    const logPath = path.join(dir, 'update.log');
    if (fs.existsSync(logPath)) void shell.openPath(logPath);
    else void shell.openPath(dir);
    return snapshot();
  });
  ipcMain.handle('update:open-release', () => {
    const target = currentReleaseUrl();
    if (/^https?:\/\//i.test(target)) void shell.openExternal(target);
    return snapshot();
  });
}

function initUpdater() {
  if (initialized) return;
  initialized = true;
  loadConfig();
  state = { ...state, currentVersion: app.getVersion() };

  if (process.env.XINGFULI_UPDATE_DISABLE === '1') return;

  // IPC 始终注册，方便设置面板手动点“检查更新”和本地联调。
  registerIpc();

  // 先累计启动守护次数（上一次启动是否到达标题页），再处理上次安装结果：
  // 首次安装成功会在 recover 里创建 attempts=1 的 guard，本次不重复计数。
  handleBootGuardOnLaunch();
  recoverApplyOutcome();

  // 开发态默认不自动联网，避免每次热更新都打远端清单。
  if (!app.isPackaged && process.env.XINGFULI_UPDATE_DEV !== '1') return;
  if (!config.feedUrl) return;

  if (config.autoCheckOnLaunch) {
    const delay = Math.max(0, config.checkDelayMs);
    autoCheckTimer = setTimeout(() => {
      autoCheckTimer = null;
      void checkUpdate({ silent: true });
    }, delay);
  }
}

function getUpdaterState() {
  return snapshot();
}

module.exports = {
  initUpdater,
  getUpdaterState,
  checkUpdate,
  downloadUpdate,
  applyUpdate,
  /** 供 Node 冒烟测试（mock electron）使用的内部入口，不暴露给渲染层。 */
  _internals: {
    recoverApplyOutcome,
    handleBootGuardOnLaunch,
    showRollbackPrompt,
    markBootHealthy,
    rollbackUpdate,
    dismiss,
    cancelDownload,
    readBootGuard,
    readSkipVersions,
    readBaseline,
    updatesDir,
  },
};
