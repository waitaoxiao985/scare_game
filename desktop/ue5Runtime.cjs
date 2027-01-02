'use strict';

/**
 * 《幸福里 404》UE 5.9 独立客户端运行时管理与热更新桥接层。
 *
 * 设计目标：
 * - 零新增 npm 依赖：仅使用 Node.js 内置模块 + 惰性加载 Electron API，
 *   纯函数与控制器均可在无 Electron 环境下通过 `node --test` 直接测试。
 * - 完整向后兼容：不改动既有 Electron NSIS 自更新与启动守护（updater.cjs），
 *   旧版桌面端平滑升级到新版 Electron 启动器后，由本模块独立管理 UE 5.9
 *   Shipping 运行时的清单检查、流式下载、SHA-256 校验、原子解压替换与启动回切。
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { once } = require('node:events');
const { spawn } = require('node:child_process');
const { normalizeVersion, compareVersions } = require('./updateManifest.cjs');
const { readDisplayModePreference } = require('./displayMode.cjs');

const DEFAULT_FEED_URL =
  'https://github.com/waitaoxiao985/scare_game/releases/download/latest/ue5-runtime.json';
const UE5_STATE_CHANNEL = 'ue5:state';
const UE5_PREFS_FILE = 'ue5-preferences.json';
const UE5_RUNTIME_DIR_NAME = 'ue5-runtime';
const UE5_STAGING_DIR_NAME = 'ue5-runtime.staging';
const UE5_BACKUP_DIR_NAME = 'ue5-runtime.prev';
const UE5_DOWNLOADS_DIR_NAME = 'ue5-downloads';
const UE5_INSTALLED_META_FILE = 'installed.json';
const UE5_MANIFEST_FILE = 'ue5-runtime.json';
const PRIMARY_EXE_REL_PATH = 'Xingfuli404.exe';
const DEFAULT_EXE_REL_PATH = 'Xingfuli404Demo.exe';
const DEFAULT_DEV_BUILD_DIR = 'E:\\UE_Builds\\Xingfuli404_UE5\\Windows';
const DEFAULT_CHECK_DELAY_MS = 400;
const RETURN_RECHECK_MIN_INTERVAL_MS = 30 * 60 * 1000;
const DEFAULT_REQUEST_TIMEOUT_MS = 15000;
const DEFAULT_STREAM_IDLE_TIMEOUT_MS = 30000;
const DEFAULT_DOWNLOAD_MAX_RETRIES = 2;
const DEFAULT_RETRY_DELAY_MS = 800;
const PROGRESS_THROTTLE_MS = 150;

const VALID_ACTIVE_STAGES = new Set([
  'checking',
  'downloading',
  'verifying',
  'extracting',
  'launching',
  'running',
  'error',
]);

const BUSY_STAGES = new Set(['downloading', 'verifying', 'extracting', 'launching', 'running']);

function loadElectron() {
  try {
    const mod = require('electron');
    if (mod && typeof mod === 'object' && mod.app) {
      return mod;
    }
  } catch {
    /* Running outside Electron (e.g. node --test) */
  }
  return null;
}

function readJsonSafe(filePath, fsImpl = fs) {
  try {
    return JSON.parse(fsImpl.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function writeJsonSafe(filePath, value, fsImpl = fs) {
  try {
    fsImpl.mkdirSync(path.dirname(filePath), { recursive: true });
    fsImpl.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
    return true;
  } catch {
    return false;
  }
}

function removePathSafe(targetPath, fsImpl = fs) {
  if (!targetPath) return;
  try {
    fsImpl.rmSync(targetPath, { recursive: true, force: true });
  } catch {
    /* best effort */
  }
}

function isFileSafe(filePath, fsImpl = fs) {
  if (!filePath) return false;
  try {
    return fsImpl.existsSync(filePath) && fsImpl.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

/**
 * 校验并规范化安全文件名（禁止路径分隔符、..、控制字符与 Windows 非法字符）。
 */
function normalizeSafeAssetName(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes('\0') || /[\r\n]/.test(trimmed)) return null;
  if (trimmed === '.' || trimmed === '..' || trimmed.includes('..')) return null;
  if (trimmed.includes('/') || trimmed.includes('\\')) return null;
  if (/[<>:"|?*]/.test(trimmed)) return null;
  if (trimmed.length > 180) return null;
  return trimmed;
}

/**
 * 校验并规范化相对可执行文件路径（拒绝绝对路径、盘符、UNC、.. 穿越及非 .exe 目标）。
 */
function normalizeSafeRelPath(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes('\0') || /[\r\n]/.test(trimmed)) return null;
  if (/^[a-zA-Z]:/.test(trimmed) || trimmed.startsWith('/') || trimmed.startsWith('\\')) {
    return null;
  }
  const segments = trimmed.split(/[\\/]+/);
  if (segments.length === 0) return null;
  for (const seg of segments) {
    if (!seg || seg === '.' || seg === '..' || seg.includes('..')) {
      return null;
    }
    if (/[<>:"|?*]/.test(seg)) return null;
  }
  const normalized = segments.join('/');
  if (!/\.exe$/i.test(normalized)) return null;
  return normalized;
}

/**
 * 在 baseDir 内严格解析相对路径，防止任何目录穿越。
 */
function resolveContainedPath(baseDir, relPath) {
  const safeRel = normalizeSafeRelPath(relPath);
  if (!safeRel || !baseDir) return null;
  const root = path.resolve(baseDir);
  const resolved = path.resolve(root, ...safeRel.split('/'));
  const rel = path.relative(root, resolved);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return null;
  return resolved;
}

/**
 * 由 update-config.json 的 feedUrl 推导 ue5-runtime.json 地址。
 */
function deriveUe5FeedUrl(feedUrlOrConfig) {
  const rawUrl =
    typeof feedUrlOrConfig === 'string'
      ? feedUrlOrConfig
      : feedUrlOrConfig && typeof feedUrlOrConfig.feedUrl === 'string'
        ? feedUrlOrConfig.feedUrl
        : '';
  const trimmed = rawUrl.trim();
  if (!trimmed) return DEFAULT_FEED_URL;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return DEFAULT_FEED_URL;
    }
    if (/\/latest\.json$/i.test(parsed.pathname)) {
      parsed.pathname = parsed.pathname.replace(/\/latest\.json$/i, '/ue5-runtime.json');
    } else if (parsed.pathname.endsWith('/')) {
      parsed.pathname = `${parsed.pathname}ue5-runtime.json`;
    } else {
      const idx = parsed.pathname.lastIndexOf('/');
      parsed.pathname = idx >= 0
        ? `${parsed.pathname.slice(0, idx + 1)}ue5-runtime.json`
        : '/ue5-runtime.json';
    }
    parsed.search = '';
    parsed.hash = '';
    return parsed.toString();
  } catch {
    return DEFAULT_FEED_URL;
  }
}

function loadUe5FeedUrl(options = {}) {
  const env = options.env || process.env;
  const fsImpl = options.fsImpl || fs;
  const explicit = typeof env.XFL_UE5_FEED_URL === 'string' ? env.XFL_UE5_FEED_URL.trim() : '';
  if (explicit) {
    try {
      const parsed = new URL(explicit);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.toString();
      }
    } catch {
      /* ignore invalid override */
    }
  }

  const candidates = [];
  if (env.XINGFULI_UPDATE_CONFIG) candidates.push(env.XINGFULI_UPDATE_CONFIG);
  if (env.PORTABLE_EXECUTABLE_DIR) {
    candidates.push(path.join(env.PORTABLE_EXECUTABLE_DIR, 'update-config.json'));
  }
  if (options.isPackaged && options.exePath) {
    candidates.push(path.join(path.dirname(options.exePath), 'update-config.json'));
  }
  candidates.push(path.join(__dirname, 'update-config.json'));

  for (const candidate of candidates) {
    if (!candidate) continue;
    const parsed = readJsonSafe(candidate, fsImpl);
    if (parsed && typeof parsed === 'object' && typeof parsed.feedUrl === 'string' && parsed.feedUrl.trim()) {
      return deriveUe5FeedUrl(parsed.feedUrl);
    }
  }
  return DEFAULT_FEED_URL;
}

/**
 * 严格校验 `ue5-runtime.json` 清单。
 * @returns {{ ok: true, manifest: object } | { ok: false, error: string }}
 */
function validateUe5Manifest(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: '清单内容不是有效的 JSON 对象。' };
  }
  if (raw.schemaVersion !== 1) {
    return { ok: false, error: '不支持的 UE 5 运行时清单版本（需要 schemaVersion = 1）。' };
  }

  const version = normalizeVersion(raw.version);
  if (!/^\d+\.\d+(\.\d+)?$/.test(version)) {
    return { ok: false, error: '清单缺少有效的语义化版本号。' };
  }

  const engineVersion = typeof raw.engineVersion === 'string' ? raw.engineVersion.trim() : '';
  if (!engineVersion) {
    return { ok: false, error: '清单缺少有效的 engineVersion。' };
  }

  const assetName = normalizeSafeAssetName(raw.assetName);
  if (!assetName) {
    return { ok: false, error: '清单 assetName 非法或包含路径穿越字符。' };
  }

  const rawUrl = typeof raw.url === 'string' ? raw.url.trim() : '';
  if (!rawUrl) {
    return { ok: false, error: '清单缺少下载地址 url。' };
  }
  let parsedUrl;
  try {
    parsedUrl = new URL(rawUrl);
  } catch {
    return { ok: false, error: '清单下载地址 url 格式无效。' };
  }
  if (parsedUrl.protocol !== 'https:') {
    return { ok: false, error: '清单下载地址必须使用 HTTPS 协议。' };
  }

  const size = typeof raw.size === 'number' ? raw.size : Number(raw.size);
  if (!Number.isSafeInteger(size) || size <= 0) {
    return { ok: false, error: '清单文件大小 size 必须为正整数。' };
  }

  const sha256 = typeof raw.sha256 === 'string' ? raw.sha256.trim().toLowerCase() : '';
  if (!/^[0-9a-f]{64}$/.test(sha256)) {
    return { ok: false, error: '清单缺少合法的 64 位 SHA-256 校验值。' };
  }

  const exeRelPath = normalizeSafeRelPath(raw.exeRelPath);
  if (!exeRelPath) {
    return { ok: false, error: '清单 exeRelPath 非法或包含路径穿越字符。' };
  }

  const minLauncherVersion = normalizeVersion(raw.minLauncherVersion);
  const publishedAt = typeof raw.publishedAt === 'string' ? raw.publishedAt.trim() : '';
  const notes = Array.isArray(raw.notes)
    ? raw.notes.filter((line) => typeof line === 'string' && line.trim()).join('\n')
    : typeof raw.notes === 'string'
      ? raw.notes.trim()
      : '';

  const mirrors = [];
  if (Array.isArray(raw.mirrors)) {
    for (const entry of raw.mirrors) {
      if (typeof entry !== 'string') continue;
      const trimmedMirror = entry.trim();
      if (!trimmedMirror) continue;
      try {
        const parsedMirror = new URL(trimmedMirror);
        if (parsedMirror.protocol === 'https:' && parsedMirror.toString() !== parsedUrl.toString()) {
          mirrors.push(parsedMirror.toString());
        }
      } catch {
        /* ignore malformed optional mirror */
      }
    }
  }

  return {
    ok: true,
    manifest: {
      schemaVersion: 1,
      version,
      engineVersion,
      assetName,
      url: parsedUrl.toString(),
      mirrors,
      size,
      sha256,
      exeRelPath,
      minLauncherVersion,
      publishedAt,
      notes,
    },
  };
}

/**
 * 纯函数解析 `ue5-runtime.json`；非法时返回 null。
 */
function parseUe5Manifest(raw) {
  const result = validateUe5Manifest(raw);
  return result.ok ? result.manifest : null;
}

function ue5PreferencesFile(userDataDir) {
  return path.join(userDataDir, UE5_PREFS_FILE);
}

/**
 * 读取用户偏好：
 * - autoLaunchUe5（默认 false）：打开客户端时默认先进入启动器，不跳过启动器直进游戏；
 * - autoUpdateUe5（默认 true）：启动器启动后自动检查并下载/更新 UE 5.9 游戏本体。
 */
function readUe5Preferences(userDataDir, fsImpl = fs) {
  if (!userDataDir) return { autoLaunchUe5: false, autoUpdateUe5: true };
  const parsed = readJsonSafe(ue5PreferencesFile(userDataDir), fsImpl);
  return {
    autoLaunchUe5: Boolean(parsed && parsed.autoLaunchUe5 === true),
    autoUpdateUe5:
      parsed && typeof parsed.autoUpdateUe5 === 'boolean' ? parsed.autoUpdateUe5 : true,
  };
}

/**
 * 持久化 UE 5 偏好设置（支持局部字段更新，保留另一项既有偏好）。
 */
function writeUe5Preferences(userDataDir, prefs, fsImpl = fs, now = new Date()) {
  if (!userDataDir) return false;
  const existing = readUe5Preferences(userDataDir, fsImpl);
  const autoLaunchUe5 =
    prefs && typeof prefs.autoLaunchUe5 === 'boolean'
      ? prefs.autoLaunchUe5
      : existing.autoLaunchUe5;
  const autoUpdateUe5 =
    prefs && typeof prefs.autoUpdateUe5 === 'boolean'
      ? prefs.autoUpdateUe5
      : existing.autoUpdateUe5;
  return writeJsonSafe(
    ue5PreferencesFile(userDataDir),
    {
      autoLaunchUe5,
      autoUpdateUe5,
      updatedAt: now.toISOString(),
    },
    fsImpl,
  );
}

function inspectUserDataRuntime(userDataDir, fsImpl = fs) {
  if (!userDataDir) return null;
  const runtimeDir = path.join(userDataDir, UE5_RUNTIME_DIR_NAME);
  const metaPath = path.join(runtimeDir, UE5_INSTALLED_META_FILE);
  const meta = readJsonSafe(metaPath, fsImpl);
  if (!meta || typeof meta !== 'object') return null;

  const version = normalizeVersion(meta.version);
  if (!/^\d+\.\d+(\.\d+)?$/.test(version)) return null;

  const exeRelPath = normalizeSafeRelPath(meta.exeRelPath || DEFAULT_EXE_REL_PATH);
  if (!exeRelPath) return null;

  const exePath = resolveContainedPath(runtimeDir, exeRelPath);
  if (!isFileSafe(exePath, fsImpl)) return null;

  return {
    source: 'userData',
    version,
    engineVersion: typeof meta.engineVersion === 'string' && meta.engineVersion.trim()
      ? meta.engineVersion.trim()
      : '5.9',
    installDir: path.resolve(runtimeDir),
    exeRelPath,
    exePath,
    notes: typeof meta.notes === 'string' ? meta.notes.trim() : '',
    installedAt: typeof meta.installedAt === 'string' ? meta.installedAt : '',
    sha256: typeof meta.sha256 === 'string' ? meta.sha256.trim().toLowerCase() : '',
  };
}

function inspectStaticRuntimeDir(baseDir, source, options = {}) {
  const fsImpl = options.fsImpl || fs;
  if (!baseDir) return null;
  const resolvedBase = path.resolve(baseDir);
  if (!fsImpl.existsSync(resolvedBase)) return null;

  const metaCandidates = [
    path.join(resolvedBase, UE5_INSTALLED_META_FILE),
    path.join(resolvedBase, UE5_MANIFEST_FILE),
  ];
  if (source === 'dev') {
    metaCandidates.push(
      path.join(resolvedBase, '..', UE5_MANIFEST_FILE),
      path.join(resolvedBase, '..', '..', UE5_MANIFEST_FILE),
    );
  }

  let meta = null;
  for (const candidate of metaCandidates) {
    const parsed = readJsonSafe(candidate, fsImpl);
    if (parsed && typeof parsed === 'object') {
      meta = parsed;
      break;
    }
  }

  const candidateRelPaths = [];
  if (meta && typeof meta.exeRelPath === 'string') {
    const safe = normalizeSafeRelPath(meta.exeRelPath);
    if (safe) candidateRelPaths.push(safe);
  }
  candidateRelPaths.push(
    PRIMARY_EXE_REL_PATH,
    `Windows/${PRIMARY_EXE_REL_PATH}`,
    DEFAULT_EXE_REL_PATH,
    `Windows/${DEFAULT_EXE_REL_PATH}`,
  );

  let matchedExePath = null;
  let matchedRelPath = null;
  for (const rel of candidateRelPaths) {
    const candidatePath = resolveContainedPath(resolvedBase, rel);
    if (isFileSafe(candidatePath, fsImpl)) {
      matchedExePath = candidatePath;
      matchedRelPath = rel;
      break;
    }
  }
  if (!matchedExePath || !matchedRelPath) return null;

  const version =
    normalizeVersion(meta && meta.version) ||
    normalizeVersion(options.fallbackVersion) ||
    '0.0.0';
  const engineVersion =
    meta && typeof meta.engineVersion === 'string' && meta.engineVersion.trim()
      ? meta.engineVersion.trim()
      : '5.9';
  const notes = meta && typeof meta.notes === 'string' ? meta.notes.trim() : '';

  return {
    source,
    version,
    engineVersion,
    installDir: path.dirname(matchedExePath),
    exeRelPath: matchedRelPath,
    exePath: matchedExePath,
    notes,
    installedAt: meta && typeof meta.installedAt === 'string' ? meta.installedAt : '',
    sha256: meta && typeof meta.sha256 === 'string' ? meta.sha256.trim().toLowerCase() : '',
  };
}

/**
 * 按优先级解析本地已安装的 UE 5.9 运行时：
 * 1. `<userData>/ue5-runtime/installed.json` + exe 存在（版本 >= bundled 时胜出）
 * 2. `<resourcesPath>/ue5/`（离线随包内置运行时）
 * 3. 可选本地开发者打包目录（仅当设置 `XFL_UE5_LOCAL_DIR` 或未打包开发模式，或调用方显式传入 devBuildDir 且非打包态）
 */
function resolveInstalledRuntime(options = {}) {
  const fsImpl = options.fsImpl || fs;
  const env = options.env || process.env;
  const userDataRuntime = inspectUserDataRuntime(options.userDataDir, fsImpl);
  const bundledRuntime = inspectStaticRuntimeDir(options.bundledDir, 'bundled', {
    fsImpl,
    fallbackVersion: options.bundledFallbackVersion,
  });

  if (userDataRuntime && bundledRuntime) {
    if (compareVersions(userDataRuntime.version, bundledRuntime.version) >= 0) {
      return userDataRuntime;
    }
    return bundledRuntime;
  }
  if (userDataRuntime) return userDataRuntime;
  if (bundledRuntime) return bundledRuntime;

  const envLocalDir =
    typeof env.XFL_UE5_LOCAL_DIR === 'string' ? env.XFL_UE5_LOCAL_DIR.trim() : '';
  let effectiveDevDir = '';
  if (envLocalDir) {
    effectiveDevDir = envLocalDir;
  } else if (options.isPackaged === true) {
    effectiveDevDir = '';
  } else if (typeof options.devBuildDir === 'string' && options.devBuildDir.trim()) {
    effectiveDevDir = options.devBuildDir.trim();
  } else if (options.isPackaged === false) {
    effectiveDevDir = DEFAULT_DEV_BUILD_DIR;
  }

  if (effectiveDevDir) {
    return inspectStaticRuntimeDir(effectiveDevDir, 'dev', {
      fsImpl,
      fallbackVersion: options.devFallbackVersion,
    });
  }
  return null;
}

/**
 * 纯函数计算前端展示的完整 `Ue5RuntimeState`。
 */
function computeRuntimeStatus({ installed = null, remote = null, preference = null, transient = null } = {}) {
  const installedVersion = installed && installed.version ? String(installed.version) : '';
  const remoteVersion = remote && remote.version ? String(remote.version) : '';
  const engineVersion =
    (remote && remote.engineVersion) ||
    (installed && installed.engineVersion) ||
    '5.9';
  const hasUpdate = Boolean(
    installed &&
    remote &&
    remoteVersion &&
    compareVersions(remoteVersion, installedVersion) > 0,
  );
  const restingStage = !installed
    ? 'not-installed'
    : hasUpdate
      ? 'update-available'
      : 'ready';

  const stage =
    transient && VALID_ACTIVE_STAGES.has(transient.stage)
      ? transient.stage
      : restingStage;

  const isReady = Boolean(installed && installed.exePath) && !BUSY_STAGES.has(stage);

  const transientTotal =
    transient && typeof transient.totalBytes === 'number' && Number.isFinite(transient.totalBytes) && transient.totalBytes > 0
      ? transient.totalBytes
      : 0;
  const totalBytes = transientTotal || (remote && remote.size > 0 ? remote.size : 0);

  const downloadedBytes =
    stage === 'downloading' || stage === 'verifying' || stage === 'extracting'
      ? Math.max(0, Number(transient && transient.downloadedBytes) || 0)
      : 0;
  const rawProgress = Number(transient && transient.progress);
  const progress =
    stage === 'downloading' || stage === 'verifying' || stage === 'extracting'
      ? Math.max(0, Math.min(1, Number.isFinite(rawProgress) ? rawProgress : 0))
      : 0;
  const bytesPerSec =
    stage === 'downloading'
      ? Math.max(0, Number(transient && transient.bytesPerSec) || 0)
      : 0;
  const resumed = stage === 'downloading' && Boolean(transient && transient.resumed === true);
  const lastExitCode =
    transient && typeof transient.lastExitCode === 'number' && Number.isFinite(transient.lastExitCode)
      ? transient.lastExitCode
      : null;
  const checkingUpdate = Boolean(transient && transient.checkingUpdate === true);
  const initialCheckDone = Boolean(transient && transient.initialCheckDone === true);
  const autoDownloading =
    (stage === 'downloading' || stage === 'verifying' || stage === 'extracting') &&
    Boolean(transient && transient.autoDownloading === true);
  const lastUpdatedVersion = String((transient && transient.lastUpdatedVersion) || '');

  return {
    stage,
    installedVersion,
    remoteVersion,
    engineVersion,
    progress,
    downloadedBytes,
    totalBytes,
    bytesPerSec,
    resumed,
    lastExitCode,
    checkingUpdate,
    initialCheckDone,
    autoDownloading,
    lastUpdatedVersion,
    notes: (remote && remote.notes) || (installed && installed.notes) || '',
    error: stage === 'error' ? String((transient && transient.error) || '操作失败，请稍后重试。') : '',
    autoLaunchUe5: Boolean(preference && preference.autoLaunchUe5 === true),
    autoUpdateUe5:
      preference && typeof preference.autoUpdateUe5 === 'boolean' ? preference.autoUpdateUe5 : true,
    installSource: installed && installed.source ? installed.source : 'none',
    hasUpdate,
    isReady,
    installDir: (installed && installed.installDir) || '',
    exePath: (installed && installed.exePath) || '',
    publishedAt: (remote && remote.publishedAt) || '',
    lastCheckAt: String((transient && transient.lastCheckAt) || ''),
  };
}

/**
 * 按玩家显示偏好构造 UE 5.9 启动参数：窗口模式传入 1280x720 窗口参数，否则全屏。
 */
function buildUe5LaunchArgs({ fullscreen = true } = {}) {
  if (fullscreen === false) {
    return ['-windowed', '-ResX=1280', '-ResY=720'];
  }
  return ['-fullscreen'];
}

/**
 * 流式计算文件 SHA-256（小写 64 位十六进制）。
 */
function computeFileSha256(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex').toLowerCase()));
  });
}

/**
 * 校验已下载归档文件的精确字节大小与 SHA-256。
 */
async function verifyDownloadedArchive(filePath, expected) {
  if (!expected || typeof expected !== 'object') {
    return { ok: false, actualSize: 0, actualSha256: '', error: '缺少校验元数据。' };
  }
  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch {
    return { ok: false, actualSize: 0, actualSha256: '', error: '下载文件不存在。' };
  }
  if (!stat.isFile()) {
    return { ok: false, actualSize: 0, actualSha256: '', error: '下载目标不是有效文件。' };
  }
  if (typeof expected.size === 'number' && expected.size > 0 && stat.size !== expected.size) {
    return {
      ok: false,
      actualSize: stat.size,
      actualSha256: '',
      error: `安装包大小不匹配（期望 ${expected.size} 字节，实际 ${stat.size} 字节）。`,
    };
  }
  const actualSha256 = await computeFileSha256(filePath);
  const expectedSha256 = String(expected.sha256 || '').trim().toLowerCase();
  if (!expectedSha256 || actualSha256 !== expectedSha256) {
    return {
      ok: false,
      actualSize: stat.size,
      actualSha256,
      error: '安装包 SHA-256 完整性校验失败，文件可能已损坏。',
    };
  }
  return { ok: true, actualSize: stat.size, actualSha256, error: '' };
}

function runSpawnPromise(command, args, spawnOptions, spawnImpl = spawn) {
  return new Promise((resolve) => {
    let stderr = '';
    let child;
    try {
      child = spawnImpl(command, args, spawnOptions);
    } catch (err) {
      resolve({ ok: false, code: -1, error: String(err && err.message ? err.message : err) });
      return;
    }
    if (child.stderr && typeof child.stderr.on === 'function') {
      child.stderr.on('data', (chunk) => {
        if (stderr.length < 2048) stderr += String(chunk);
      });
    }
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };
    child.once('error', (err) => {
      finish({ ok: false, code: -1, error: String(err && err.message ? err.message : err) });
    });
    child.once('close', (code) => {
      finish({
        ok: code === 0,
        code: typeof code === 'number' ? code : -1,
        error: stderr.trim(),
      });
    });
  });
}

function resolveWindowsBinary(relPath, fallbackName, fsImpl = fs) {
  const sysRoot = process.env.SystemRoot || 'C:\\Windows';
  const full = path.join(sysRoot, relPath);
  return fsImpl.existsSync(full) ? full : fallbackName;
}

/**
 * 解压 .zip 到目标暂存目录：Windows 优先调用系统内置 tar.exe，失败时回退 PowerShell Expand-Archive。
 */
async function extractZipArchive(zipPath, destDir, options = {}) {
  const platform = options.platform || process.platform;
  const spawnImpl = options.spawnImpl || spawn;
  const fsImpl = options.fsImpl || fs;

  fsImpl.rmSync(destDir, { recursive: true, force: true });
  fsImpl.mkdirSync(destDir, { recursive: true });

  if (platform === 'win32') {
    const tarBin = resolveWindowsBinary(path.join('System32', 'tar.exe'), 'tar.exe', fsImpl);
    const tarRes = await runSpawnPromise(
      tarBin,
      ['-xf', zipPath, '-C', destDir],
      { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] },
      spawnImpl,
    );
    if (tarRes.ok) return { ok: true, method: 'tar' };

    // Clean partial extraction before PowerShell fallback
    fsImpl.rmSync(destDir, { recursive: true, force: true });
    fsImpl.mkdirSync(destDir, { recursive: true });

    const psBin = resolveWindowsBinary(
      path.join('System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
      'powershell.exe',
      fsImpl,
    );
    const psRes = await runSpawnPromise(
      psBin,
      [
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-Command',
        'Expand-Archive -LiteralPath $env:XFL_UE5_ZIP_SRC -DestinationPath $env:XFL_UE5_ZIP_DST -Force',
      ],
      {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: {
          ...process.env,
          XFL_UE5_ZIP_SRC: zipPath,
          XFL_UE5_ZIP_DST: destDir,
        },
      },
      spawnImpl,
    );
    if (psRes.ok) return { ok: true, method: 'powershell' };
    throw new Error(
      `解压虚幻 5 客户端失败（tar: ${tarRes.error || tarRes.code}；Expand-Archive: ${psRes.error || psRes.code}）。`,
    );
  }

  const tarRes = await runSpawnPromise(
    'tar',
    ['-xf', zipPath, '-C', destDir],
    { stdio: ['ignore', 'pipe', 'pipe'] },
    spawnImpl,
  );
  if (tarRes.ok) return { ok: true, method: 'tar' };
  throw new Error(`解压虚幻 5 客户端失败（${tarRes.error || tarRes.code}）。`);
}

/**
 * 原子切换暂存目录到正式运行时目录，异常时自动回滚旧版本。
 */
function swapDirectoryAtomic(stagingDir, targetDir, backupDir, fsImpl = fs) {
  removePathSafe(backupDir, fsImpl);
  let movedExisting = false;
  if (fsImpl.existsSync(targetDir)) {
    fsImpl.renameSync(targetDir, backupDir);
    movedExisting = true;
  }
  try {
    fsImpl.renameSync(stagingDir, targetDir);
  } catch (err) {
    if (movedExisting && fsImpl.existsSync(backupDir) && !fsImpl.existsSync(targetDir)) {
      try {
        fsImpl.renameSync(backupDir, targetDir);
      } catch {
        /* rollback best effort */
      }
    }
    throw err;
  }
  removePathSafe(backupDir, fsImpl);
}

/**
 * 解析 HTTP Content-Range 头的起始字节偏移（如 `bytes 1024-2047/2048` -> 1024）。
 */
function parseContentRangeStart(headerValue) {
  if (typeof headerValue !== 'string') return -1;
  const match = headerValue.trim().match(/^bytes\s+(\d+)-(\d+)\/(\d+|\*)$/i);
  if (!match) return -1;
  const start = Number(match[1]);
  return Number.isSafeInteger(start) && start >= 0 ? start : -1;
}

function formatGiBOrMiB(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  const gb = 1024 * 1024 * 1024;
  if (bytes >= gb) return `${(bytes / gb).toFixed(2)} GB`;
  return `${Math.ceil(bytes / (1024 * 1024))} MB`;
}

/**
 * 预检安装磁盘可用空间（仅在 fs.statfsSync 可用时执行；不可用时保守放行）。
 */
function checkFreeDiskSpace(targetDir, requiredBytes, fsImpl = fs) {
  if (!targetDir || !Number.isFinite(requiredBytes) || requiredBytes <= 0) {
    return { ok: true, freeBytes: null };
  }
  if (typeof fsImpl.statfsSync !== 'function') {
    return { ok: true, freeBytes: null };
  }
  try {
    fsImpl.mkdirSync(targetDir, { recursive: true });
    const statfs = fsImpl.statfsSync(targetDir);
    const blockSize = Number(statfs && statfs.bsize);
    const availBlocks = Number(statfs && statfs.bavail);
    if (!Number.isFinite(blockSize) || !Number.isFinite(availBlocks) || blockSize <= 0) {
      return { ok: true, freeBytes: null };
    }
    const freeBytes = blockSize * availBlocks;
    if (freeBytes < requiredBytes) {
      return {
        ok: false,
        freeBytes,
        error: `磁盘可用空间不足（需要约 ${formatGiBOrMiB(requiredBytes)}，当前剩余 ${formatGiBOrMiB(freeBytes)}），请清理空间后重试。`,
      };
    }
    return { ok: true, freeBytes };
  } catch {
    return { ok: true, freeBytes: null };
  }
}

function resolveUe5LogsDir(installDir, fsImpl = fs) {
  if (!installDir) return '';
  const candidates = [
    path.join(installDir, 'Xingfuli404Demo', 'Saved', 'Logs'),
    path.join(installDir, 'Saved', 'Logs'),
    path.join(installDir, 'Xingfuli404Demo', 'Saved', 'Crashes'),
    path.join(installDir, 'Saved', 'Crashes'),
    installDir,
  ];
  for (const dir of candidates) {
    try {
      if (fsImpl.existsSync(dir)) return dir;
    } catch {
      /* ignore */
    }
  }
  return '';
}

function describeNetworkError(error) {
  const message = error && error.message ? String(error.message) : '';
  if (!message) return '无法连接虚幻 5 更新服务器，请稍后重试。';
  if (/stall/i.test(message)) return '虚幻 5 客户端下载长时间无响应，请点击重试继续断点续传。';
  if (/abort|timeout/i.test(message)) return '连接虚幻 5 更新服务器超时，请检查网络后重试。';
  if (/ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ERR_INTERNET_DISCONNECTED|fetch failed/i.test(message)) {
    return '无法连接虚幻 5 更新服务器，请检查网络连接。';
  }
  return message;
}

/**
 * 可注入依赖的 UE 5.9 运行时状态机控制器（既服务 Electron 主进程，也便于单元测试全链路验证）。
 */
function createUe5RuntimeController(options = {}) {
  const fsImpl = options.fsImpl || fs;
  const env = options.env || process.env;
  const getUserDataDir =
    typeof options.getUserDataDir === 'function'
      ? options.getUserDataDir
      : () => String(options.userDataDir || '');
  const getBundledDir =
    typeof options.getBundledDir === 'function'
      ? options.getBundledDir
      : () => String(options.bundledDir || '');
  const getLauncherVersion =
    typeof options.getLauncherVersion === 'function'
      ? options.getLauncherVersion
      : () => String(options.launcherVersion || '0.0.0');
  const isPackaged = Boolean(options.isPackaged);
  const devBuildDir = options.devBuildDir;
  const fetchImpl = options.fetchImpl;
  const spawnImpl = options.spawnImpl || spawn;
  const extractImpl = options.extractImpl || extractZipArchive;
  const shellImpl = options.shellImpl || null;
  const getMainWindow = typeof options.getMainWindow === 'function' ? options.getMainWindow : () => null;
  const onBroadcast = typeof options.onBroadcast === 'function' ? options.onBroadcast : () => {};
  const requestTimeoutMs = Number.isFinite(options.requestTimeoutMs)
    ? options.requestTimeoutMs
    : DEFAULT_REQUEST_TIMEOUT_MS;
  const streamIdleTimeoutMs = Number.isFinite(options.streamIdleTimeoutMs)
    ? Math.max(10, options.streamIdleTimeoutMs)
    : DEFAULT_STREAM_IDLE_TIMEOUT_MS;
  const maxDownloadRetries = Number.isInteger(options.maxDownloadRetries) && options.maxDownloadRetries >= 0
    ? options.maxDownloadRetries
    : DEFAULT_DOWNLOAD_MAX_RETRIES;
  const retryDelayMs = Number.isFinite(options.retryDelayMs)
    ? Math.max(0, options.retryDelayMs)
    : DEFAULT_RETRY_DELAY_MS;
  const feedUrl = options.feedUrl || loadUe5FeedUrl({
    env,
    fsImpl,
    isPackaged,
    exePath: options.exePath || '',
  });
  const parseManifestFn = options.parseManifestFn || validateUe5Manifest;

  let installed = null;
  let remote = null;
  let preference = { autoLaunchUe5: false, autoUpdateUe5: true };
  let transient = {
    lastCheckAt: '',
    checkingUpdate: false,
    initialCheckDone: false,
    autoDownloading: false,
    lastUpdatedVersion: '',
  };
  let currentState = null;

  let checkPromise = null;
  let downloadPromise = null;
  let downloadController = null;
  let downloadCancelled = false;
  let autoDownloadSuppressed = false;
  let runningChild = null;
  let silentCheckTimer = null;

  function refreshLocalMetadata() {
    const userDataDir = getUserDataDir();
    preference = readUe5Preferences(userDataDir, fsImpl);
    installed = resolveInstalledRuntime({
      userDataDir,
      bundledDir: getBundledDir(),
      devBuildDir,
      isPackaged,
      env,
      fsImpl,
      bundledFallbackVersion: getLauncherVersion(),
      devFallbackVersion: getLauncherVersion(),
    });
  }

  function recompute(nextTransient, shouldBroadcast = true) {
    if (nextTransient !== undefined) {
      transient = {
        lastCheckAt: transient.lastCheckAt || '',
        initialCheckDone: Boolean(transient.initialCheckDone),
        lastUpdatedVersion: transient.lastUpdatedVersion || '',
        checkingUpdate: false,
        autoDownloading: false,
        ...nextTransient,
      };
    }
    currentState = computeRuntimeStatus({ installed, remote, preference, transient });
    if (shouldBroadcast) {
      onBroadcast({ ...currentState });
    }
    return { ...currentState };
  }

  // 初始化时立即同步扫描本地安装，确保启动页第一帧就能拿到准确状态
  refreshLocalMetadata();
  recompute({}, false);

  function getState() {
    if (!BUSY_STAGES.has(currentState.stage) && currentState.stage !== 'checking') {
      refreshLocalMetadata();
      currentState = computeRuntimeStatus({ installed, remote, preference, transient });
    }
    return { ...currentState };
  }

  async function check(checkOptions = {}) {
    const silent = checkOptions.silent === true;
    const autoDownload = checkOptions.autoDownload === true;
    if (checkPromise) return checkPromise;
    if (BUSY_STAGES.has(currentState.stage)) {
      return getState();
    }

    refreshLocalMetadata();
    if (!silent) {
      recompute({ stage: 'checking', checkingUpdate: true, error: '' }, true);
    } else {
      recompute({ stage: null, checkingUpdate: true, error: '' }, true);
    }

    checkPromise = (async () => {
      try {
        if (typeof fetchImpl !== 'function') {
          throw new Error('网络请求引擎不可用。');
        }
        const response = await fetchImpl(feedUrl, {
          cache: 'no-store',
          headers: { 'Cache-Control': 'no-cache', Pragma: 'no-cache' },
          signal: AbortSignal.timeout(requestTimeoutMs),
        });
        if (!response.ok) {
          throw new Error(`虚幻 5 清单请求失败（HTTP ${response.status}）。`);
        }
        const raw = await response.json();
        const validated = parseManifestFn(raw);
        if (!validated || !validated.ok || !validated.manifest) {
          throw new Error(
            (validated && validated.error) || '虚幻 5 运行时清单格式不正确。',
          );
        }
        remote = validated.manifest;
        refreshLocalMetadata();
        const nextState = recompute(
          {
            stage: null,
            checkingUpdate: false,
            initialCheckDone: true,
            error: '',
            lastCheckAt: new Date().toISOString(),
          },
          true,
        );
        const launcherVersion = getLauncherVersion();
        const launcherCompatible =
          !remote.minLauncherVersion ||
          compareVersions(launcherVersion, remote.minLauncherVersion) >= 0;
        const shouldAutoDownload =
          autoDownload &&
          preference.autoUpdateUe5 !== false &&
          !autoDownloadSuppressed &&
          launcherCompatible &&
          (nextState.stage === 'update-available' || nextState.stage === 'not-installed');
        if (shouldAutoDownload) {
          void downloadAndInstall({ auto: true });
        }
        return nextState;
      } catch (err) {
        if (silent) {
          return recompute(
            { stage: null, checkingUpdate: false, initialCheckDone: true, error: '' },
            true,
          );
        }
        return recompute(
          {
            stage: 'error',
            checkingUpdate: false,
            initialCheckDone: true,
            error: describeNetworkError(err),
          },
          true,
        );
      } finally {
        checkPromise = null;
      }
    })();

    return checkPromise;
  }

  async function downloadAndInstall(downloadOptions = {}) {
    const isAuto = Boolean(downloadOptions && downloadOptions.auto === true);
    if (downloadPromise) return downloadPromise;
    if (currentState.stage === 'launching' || currentState.stage === 'running') {
      return getState();
    }
    if (!isAuto) {
      autoDownloadSuppressed = false;
    }

    downloadPromise = (async () => {
      downloadCancelled = false;
      const hadInstalledBefore = Boolean(installed && installed.exePath);
      if (!remote) {
        await check({ silent: false });
        if (!remote) {
          if (currentState.stage !== 'error') {
            return recompute(
              { stage: 'error', error: '未获取到虚幻 5 客户端清单，请检查网络后重试。' },
              true,
            );
          }
          return getState();
        }
      }

      const launcherVersion = getLauncherVersion();
      if (
        remote.minLauncherVersion &&
        compareVersions(launcherVersion, remote.minLauncherVersion) < 0
      ) {
        return recompute(
          {
            stage: 'error',
            error: `当前启动器版本（v${launcherVersion}）过旧，请先更新主程序至 v${remote.minLauncherVersion}。`,
          },
          true,
        );
      }

      const userDataDir = getUserDataDir();
      const downloadsDir = path.join(userDataDir, UE5_DOWNLOADS_DIR_NAME);
      const partPath = path.join(downloadsDir, `${remote.assetName}.part`);
      const zipPath = path.join(downloadsDir, remote.assetName);
      const runtimeDir = path.join(userDataDir, UE5_RUNTIME_DIR_NAME);
      const stagingDir = path.join(userDataDir, UE5_STAGING_DIR_NAME);
      const backupDir = path.join(userDataDir, UE5_BACKUP_DIR_NAME);

      fsImpl.mkdirSync(downloadsDir, { recursive: true });

      const waitBackoff = (ms) => new Promise((resolve) => {
        if (ms <= 0) {
          resolve();
          return;
        }
        setTimeout(resolve, ms);
      });

      let zipVerified = false;
      try {
        // 1. Reuse an already-downloaded verified archive if present (e.g. retrying after transient extract failure)
        if (isFileSafe(zipPath, fsImpl)) {
          const cachedStat = fsImpl.statSync(zipPath);
          if (cachedStat.size === remote.size) {
            recompute(
              {
                stage: 'verifying',
                progress: 1,
                downloadedBytes: remote.size,
                totalBytes: remote.size,
                bytesPerSec: 0,
                autoDownloading: isAuto,
                error: '',
              },
              true,
            );
            const cachedCheck = await verifyDownloadedArchive(zipPath, remote);
            if (cachedCheck.ok) {
              zipVerified = true;
            } else {
              removePathSafe(zipPath, fsImpl);
            }
          } else {
            removePathSafe(zipPath, fsImpl);
          }
        }

        if (downloadCancelled) {
          throw Object.assign(new Error('下载已取消'), { name: 'AbortError' });
        }

        // 2. Check available disk space before downloading/extracting
        let existingPartSize = 0;
        if (!zipVerified && isFileSafe(partPath, fsImpl)) {
          try {
            const pStat = fsImpl.statSync(partPath);
            if (pStat.size > 0 && pStat.size <= remote.size) {
              existingPartSize = pStat.size;
            } else {
              removePathSafe(partPath, fsImpl);
            }
          } catch {
            removePathSafe(partPath, fsImpl);
          }
        }
        const remainingDownloadBytes = zipVerified ? 0 : Math.max(0, remote.size - existingPartSize);
        const estimatedExtractBytes = Math.ceil(remote.size * 1.45);
        const spaceCheck = checkFreeDiskSpace(
          userDataDir,
          remainingDownloadBytes + estimatedExtractBytes,
          fsImpl,
        );
        if (!spaceCheck.ok) {
          throw new Error(spaceCheck.error);
        }

        // 3. Stream download with HTTP Range resume, mirror fallback, idle-stall timeout, and bounded retries
        if (!zipVerified) {
          if (typeof fetchImpl !== 'function') {
            throw new Error('网络下载引擎不可用。');
          }
          const candidateUrls = [
            remote.url,
            ...(Array.isArray(remote.mirrors) ? remote.mirrors : []),
          ];

          let downloadedOk = false;
          let lastDownloadError = null;
          let urlIndex = 0;

          for (let attempt = 0; attempt <= maxDownloadRetries && !downloadedOk; attempt += 1) {
            if (downloadCancelled) {
              throw Object.assign(new Error('下载已取消'), { name: 'AbortError' });
            }
            if (attempt > 0) {
              await waitBackoff(retryDelayMs * attempt);
              if (downloadCancelled) {
                throw Object.assign(new Error('下载已取消'), { name: 'AbortError' });
              }
            }

            // Re-inspect partial file before every attempt so retries resume cleanly
            let resumeOffset = 0;
            if (isFileSafe(partPath, fsImpl)) {
              try {
                const st = fsImpl.statSync(partPath);
                if (st.size > 0 && st.size < remote.size) {
                  resumeOffset = st.size;
                } else if (st.size === remote.size) {
                  // Partial already holds full byte count — verify directly without re-downloading!
                  recompute(
                    {
                      stage: 'verifying',
                      progress: 1,
                      downloadedBytes: remote.size,
                      totalBytes: remote.size,
                      bytesPerSec: 0,
                      autoDownloading: isAuto,
                      error: '',
                    },
                    true,
                  );
                  const partCheck = await verifyDownloadedArchive(partPath, remote);
                  if (partCheck.ok) {
                    fsImpl.renameSync(partPath, zipPath);
                    downloadedOk = true;
                    zipVerified = true;
                    break;
                  }
                  removePathSafe(partPath, fsImpl);
                  resumeOffset = 0;
                } else {
                  removePathSafe(partPath, fsImpl);
                }
              } catch {
                removePathSafe(partPath, fsImpl);
              }
            }

            const targetUrl = candidateUrls[urlIndex % candidateUrls.length];
            const attemptController = new AbortController();
            downloadController = attemptController;
            let idleTimedOut = false;
            let idleTimer = null;
            const armIdleTimer = () => {
              if (idleTimer) clearTimeout(idleTimer);
              idleTimer = setTimeout(() => {
                idleTimedOut = true;
                try {
                  attemptController.abort();
                } catch {
                  /* ignore */
                }
              }, streamIdleTimeoutMs);
            };
            const clearIdleTimer = () => {
              if (idleTimer) {
                clearTimeout(idleTimer);
                idleTimer = null;
              }
            };

            let writeStream = null;
            let reader = null;
            try {
              const reqHeaders = {};
              if (resumeOffset > 0) {
                reqHeaders.Range = `bytes=${resumeOffset}-`;
              }

              recompute(
                {
                  stage: 'downloading',
                  progress: remote.size > 0 ? Math.min(0.99, resumeOffset / remote.size) : 0,
                  downloadedBytes: resumeOffset,
                  totalBytes: remote.size,
                  bytesPerSec: 0,
                  resumed: resumeOffset > 0,
                  autoDownloading: isAuto,
                  error: '',
                },
                true,
              );

              armIdleTimer();
              const response = await fetchImpl(targetUrl, {
                cache: 'no-store',
                headers: reqHeaders,
                signal: attemptController.signal,
              });

              if (response.status === 416 && resumeOffset > 0) {
                clearIdleTimer();
                removePathSafe(partPath, fsImpl);
                lastDownloadError = new Error('断点续传范围失效，正在重新下载。');
                continue;
              }

              if ((!response.ok && response.status !== 206) || !response.body) {
                clearIdleTimer();
                urlIndex += 1;
                throw new Error(`虚幻 5 安装包下载失败（HTTP ${response.status}）。`);
              }

              const contentRange =
                response.headers && typeof response.headers.get === 'function'
                  ? response.headers.get('content-range')
                  : null;
              const acceptedResume =
                resumeOffset > 0 &&
                response.status === 206 &&
                (contentRange ? parseContentRangeStart(contentRange) === resumeOffset : true);

              let downloadedBytes = acceptedResume ? resumeOffset : 0;
              if (!acceptedResume && resumeOffset > 0) {
                removePathSafe(partPath, fsImpl);
              }

              const headerTotal = Number(
                response.headers && typeof response.headers.get === 'function'
                  ? response.headers.get('content-length')
                  : 0,
              );
              const expectedTotal = remote.size > 0
                ? remote.size
                : Number.isFinite(headerTotal) && headerTotal > 0
                  ? downloadedBytes + headerTotal
                  : 0;

              writeStream = fsImpl.createWriteStream(partPath, {
                flags: acceptedResume ? 'a' : 'w',
              });
              const inlineHash = acceptedResume ? null : crypto.createHash('sha256');
              reader = response.body.getReader();

              let lastBroadcastAt = Date.now();
              let speedWindowStart = lastBroadcastAt;
              let speedWindowBytes = 0;
              let smoothedSpeed = 0;

              while (true) {
                if (downloadCancelled) {
                  throw Object.assign(new Error('下载已取消'), { name: 'AbortError' });
                }
                armIdleTimer();
                const { done, value } = await reader.read();
                if (done) break;
                if (!value || value.byteLength === 0) continue;

                const chunk = Buffer.isBuffer(value)
                  ? value
                  : Buffer.from(value.buffer, value.byteOffset, value.byteLength);
                if (inlineHash) inlineHash.update(chunk);
                if (!writeStream.write(chunk)) {
                  await once(writeStream, 'drain');
                }

                downloadedBytes += chunk.byteLength;
                speedWindowBytes += chunk.byteLength;

                const now = Date.now();
                const dtBroadcast = now - lastBroadcastAt;
                if (dtBroadcast >= PROGRESS_THROTTLE_MS) {
                  const dtSpeed = Math.max(1, now - speedWindowStart);
                  const instantSpeed = (speedWindowBytes * 1000) / dtSpeed;
                  smoothedSpeed =
                    smoothedSpeed > 0 ? smoothedSpeed * 0.65 + instantSpeed * 0.35 : instantSpeed;
                  if (dtSpeed >= 500) {
                    speedWindowStart = now;
                    speedWindowBytes = 0;
                  }
                  lastBroadcastAt = now;
                  recompute(
                    {
                      stage: 'downloading',
                      progress: expectedTotal > 0 ? Math.min(0.99, downloadedBytes / expectedTotal) : 0,
                      downloadedBytes,
                      totalBytes: expectedTotal,
                      bytesPerSec: Math.round(smoothedSpeed),
                      resumed: acceptedResume,
                      autoDownloading: isAuto,
                      error: '',
                    },
                    true,
                  );
                }
              }

              clearIdleTimer();
              writeStream.end();
              await once(writeStream, 'finish');
              writeStream = null;
              reader = null;

              if (downloadCancelled) {
                throw Object.assign(new Error('下载已取消'), { name: 'AbortError' });
              }

              // Exact size & SHA-256 verification before renaming or extracting
              recompute(
                {
                  stage: 'verifying',
                  progress: 1,
                  downloadedBytes: remote.size,
                  totalBytes: remote.size,
                  bytesPerSec: 0,
                  autoDownloading: isAuto,
                  error: '',
                },
                true,
              );

              const stat = fsImpl.statSync(partPath);
              const computedSha = inlineHash
                ? inlineHash.digest('hex').toLowerCase()
                : await computeFileSha256(partPath);

              if (stat.size !== remote.size || computedSha !== remote.sha256) {
                removePathSafe(partPath, fsImpl);
                const corruptErr = new Error(
                  stat.size !== remote.size
                    ? `安装包大小校验失败（期望 ${remote.size} 字节，实际 ${stat.size} 字节），已清理损坏文件。`
                    : '安装包 SHA-256 校验失败，已清理损坏文件，请重新下载。',
                );
                corruptErr.noRetry = true;
                throw corruptErr;
              }

              fsImpl.renameSync(partPath, zipPath);
              downloadedOk = true;
              zipVerified = true;
            } catch (attemptErr) {
              clearIdleTimer();
              if (reader) {
                try {
                  await reader.cancel();
                } catch {
                  /* ignore */
                }
              }
              if (writeStream) {
                try {
                  writeStream.destroy();
                } catch {
                  /* ignore */
                }
              }

              if (downloadCancelled) {
                removePathSafe(partPath, fsImpl);
                throw Object.assign(new Error('下载已取消'), { name: 'AbortError' });
              }
              if (attemptErr && attemptErr.noRetry) {
                throw attemptErr;
              }
              lastDownloadError = idleTimedOut
                ? new Error('download stream stalled timeout')
                : attemptErr;
              urlIndex += 1;
              // Keep .part intact across transient drops so next retry resumes via Range!
            } finally {
              clearIdleTimer();
              if (downloadController === attemptController) {
                downloadController = null;
              }
            }
          }

          if (!downloadedOk) {
            throw lastDownloadError || new Error('虚幻 5 安装包下载失败，请稍后重试。');
          }
        }

        // 4. Atomic extract + exe containment check + directory swap
        recompute(
          {
            stage: 'extracting',
            progress: 0,
            downloadedBytes: remote.size,
            totalBytes: remote.size,
            bytesPerSec: 0,
            autoDownloading: isAuto,
            error: '',
          },
          true,
        );

        await extractImpl(zipPath, stagingDir, { fsImpl, spawnImpl });

        const stagedExe = resolveContainedPath(stagingDir, remote.exeRelPath);
        if (!isFileSafe(stagedExe, fsImpl)) {
          throw new Error(`解压完成后未找到可执行文件：${remote.exeRelPath}`);
        }

        writeJsonSafe(
          path.join(stagingDir, UE5_INSTALLED_META_FILE),
          {
            schemaVersion: 1,
            version: remote.version,
            engineVersion: remote.engineVersion,
            exeRelPath: remote.exeRelPath,
            sha256: remote.sha256,
            size: remote.size,
            notes: remote.notes,
            publishedAt: remote.publishedAt,
            installedAt: new Date().toISOString(),
          },
          fsImpl,
        );

        swapDirectoryAtomic(stagingDir, runtimeDir, backupDir, fsImpl);
        removePathSafe(zipPath, fsImpl);
        removePathSafe(partPath, fsImpl);

        const updatedVersion = hadInstalledBefore ? remote.version : '';
        refreshLocalMetadata();
        return recompute(
          {
            stage: null,
            error: '',
            progress: 0,
            downloadedBytes: 0,
            bytesPerSec: 0,
            autoDownloading: false,
            lastUpdatedVersion: updatedVersion,
          },
          true,
        );
      } catch (err) {
        removePathSafe(stagingDir, fsImpl);
        if (!zipVerified) {
          removePathSafe(zipPath, fsImpl);
        }

        if (downloadCancelled || (err && err.name === 'AbortError')) {
          removePathSafe(partPath, fsImpl);
          refreshLocalMetadata();
          return recompute(
            { stage: null, error: '', progress: 0, downloadedBytes: 0, bytesPerSec: 0, autoDownloading: false },
            true,
          );
        }
        refreshLocalMetadata();
        return recompute(
          {
            stage: 'error',
            error: describeNetworkError(err),
            progress: 0,
            downloadedBytes: 0,
            bytesPerSec: 0,
            autoDownloading: false,
          },
          true,
        );
      } finally {
        downloadController = null;
        downloadPromise = null;
      }
    })();

    return downloadPromise;
  }

  async function cancel() {
    autoDownloadSuppressed = true;
    if (downloadController) {
      downloadCancelled = true;
      try {
        downloadController.abort();
      } catch {
        /* ignore */
      }
    }
    if (downloadPromise) {
      await downloadPromise.catch(() => {});
    }
    return getState();
  }

  function setAutoLaunch(enabled) {
    const userDataDir = getUserDataDir();
    writeUe5Preferences(userDataDir, { autoLaunchUe5: Boolean(enabled) }, fsImpl);
    preference = readUe5Preferences(userDataDir, fsImpl);
    return recompute(undefined, true);
  }

  function setAutoUpdate(enabled) {
    const nextEnabled = Boolean(enabled);
    const userDataDir = getUserDataDir();
    writeUe5Preferences(userDataDir, { autoUpdateUe5: nextEnabled }, fsImpl);
    preference = readUe5Preferences(userDataDir, fsImpl);
    if (nextEnabled) {
      autoDownloadSuppressed = false;
    }
    const nextState = recompute(undefined, true);
    if (
      nextEnabled &&
      !BUSY_STAGES.has(nextState.stage) &&
      (nextState.stage === 'update-available' || nextState.stage === 'not-installed') &&
      remote &&
      (!remote.minLauncherVersion ||
        compareVersions(getLauncherVersion(), remote.minLauncherVersion) >= 0)
    ) {
      void downloadAndInstall({ auto: true });
    }
    return nextState;
  }

  async function openFolder() {
    refreshLocalMetadata();
    if (!installed) return false;
    if (shellImpl && typeof shellImpl.showItemInFolder === 'function' && isFileSafe(installed.exePath, fsImpl)) {
      shellImpl.showItemInFolder(installed.exePath);
      return true;
    }
    if (shellImpl && typeof shellImpl.openPath === 'function' && installed.installDir && fsImpl.existsSync(installed.installDir)) {
      await shellImpl.openPath(installed.installDir);
      return true;
    }
    return false;
  }

  async function openLogs() {
    refreshLocalMetadata();
    if (!installed) return false;
    const logsDir = resolveUe5LogsDir(installed.installDir, fsImpl);
    if (!logsDir) return false;
    if (shellImpl && typeof shellImpl.openPath === 'function') {
      await shellImpl.openPath(logsDir);
      return true;
    }
    return false;
  }

  async function launch(explicitWindow) {
    if (runningChild || currentState.stage === 'launching' || currentState.stage === 'running') {
      return { ok: false, error: '虚幻 5 客户端已在运行中。' };
    }
    if (currentState.stage === 'downloading' || currentState.stage === 'verifying' || currentState.stage === 'extracting') {
      return { ok: false, error: '正在下载、校验或解压虚幻 5 客户端，请稍候。' };
    }

    refreshLocalMetadata();
    if (!installed || !isFileSafe(installed.exePath, fsImpl)) {
      recompute({ stage: null, error: '' }, true);
      return { ok: false, error: '未检测到已安装的虚幻 5 客户端，请先下载并安装。' };
    }

    const win = explicitWindow || getMainWindow();
    const winAlive = () => Boolean(win && (typeof win.isDestroyed !== 'function' || !win.isDestroyed()));
    const userDataDir = getUserDataDir();
    const fullscreen = winAlive() && typeof win.isFullScreen === 'function'
      ? Boolean(win.isFullScreen())
      : readDisplayModePreference(userDataDir, fsImpl) === 'fullscreen';
    const launchArgs = buildUe5LaunchArgs({ fullscreen });

    recompute({ stage: 'launching', error: '' }, true);

    const restoreLauncherWindow = (wasFullscreen) => {
      if (!winAlive()) return;
      try {
        if (typeof win.show === 'function') win.show();
        if (typeof win.isMinimized === 'function' && win.isMinimized() && typeof win.restore === 'function') {
          win.restore();
        }
        if (
          wasFullscreen &&
          typeof win.isFullScreen === 'function' &&
          !win.isFullScreen() &&
          typeof win.setFullScreen === 'function'
        ) {
          win.setFullScreen(true);
        }
        if (typeof win.focus === 'function') win.focus();
      } catch {
        /* ignore window restore errors */
      }
    };

    const hideLauncherWindow = () => {
      if (!winAlive()) return;
      try {
        if (fullscreen && typeof win.hide === 'function') {
          win.hide();
        } else if (typeof win.minimize === 'function') {
          win.minimize();
        } else if (typeof win.hide === 'function') {
          win.hide();
        }
      } catch {
        /* ignore window hide errors */
      }
    };

    return new Promise((resolve) => {
      let child;
      try {
        child = spawnImpl(installed.exePath, launchArgs, {
          cwd: path.dirname(installed.exePath),
          detached: true,
          stdio: 'ignore',
          windowsHide: false,
        });
      } catch (err) {
        const message = `启动虚幻 5 客户端失败：${String(err && err.message ? err.message : err)}`;
        recompute({ stage: 'error', error: message }, true);
        resolve({ ok: false, error: message });
        return;
      }

      let resolved = false;
      let launchedAt = 0;
      const done = (result) => {
        if (resolved) return;
        resolved = true;
        resolve(result);
      };

      const onSpawned = () => {
        launchedAt = Date.now();
        runningChild = child;
        recompute({ stage: 'running', error: '', lastExitCode: null }, true);
        hideLauncherWindow();
        done({ ok: true });
      };

      child.once('spawn', onSpawned);

      child.once('error', (err) => {
        runningChild = null;
        restoreLauncherWindow(fullscreen);
        const message = `启动虚幻 5 客户端失败：${String(err && err.message ? err.message : err)}`;
        recompute({ stage: 'error', error: message, lastExitCode: null }, true);
        done({ ok: false, error: message });
      });

      child.once('exit', (code, signal) => {
        if (runningChild === child) {
          runningChild = null;
        }
        refreshLocalMetadata();
        restoreLauncherWindow(fullscreen);
        const abnormal = (typeof code === 'number' && code !== 0) || Boolean(signal);
        if (abnormal) {
          const elapsedSec = launchedAt > 0 ? Math.round((Date.now() - launchedAt) / 1000) : 0;
          const exitDetail = signal
            ? `信号 ${signal}`
            : `退出码 ${code}${elapsedSec <= 15 ? '，启动阶段异常中断' : ''}`;
          const message = `《幸福里 404》异常退出（${exitDetail}）。请确认显卡支持 DirectX 12，或点击「日志目录」排查。`;
          recompute(
            {
              stage: 'error',
              error: message,
              lastExitCode: typeof code === 'number' ? code : null,
            },
            true,
          );
          done({ ok: false, error: message });
          return;
        }
        recompute({ stage: null, error: '', lastExitCode: 0 }, true);
        const lastCheckMs = transient.lastCheckAt ? Date.parse(transient.lastCheckAt) : 0;
        if (!Number.isFinite(lastCheckMs) || Date.now() - lastCheckMs >= RETURN_RECHECK_MIN_INTERVAL_MS) {
          scheduleSilentCheck(1500);
        }
        done({ ok: true });
      });

      // 兼容不支持 'spawn' 事件的精简 mock
      if (typeof child.pid === 'number' && child.pid > 0 && !resolved && options.assumeImmediateSpawn) {
        onSpawned();
      }
    });
  }

  function scheduleSilentCheck(delayMs = DEFAULT_CHECK_DELAY_MS) {
    if (silentCheckTimer) clearTimeout(silentCheckTimer);
    silentCheckTimer = setTimeout(() => {
      silentCheckTimer = null;
      void check({ silent: true, autoDownload: true });
    }, Math.max(0, Number(delayMs) || 0));
    if (typeof silentCheckTimer.unref === 'function') {
      silentCheckTimer.unref();
    }
  }

  function dispose() {
    if (silentCheckTimer) {
      clearTimeout(silentCheckTimer);
      silentCheckTimer = null;
    }
    if (downloadController) {
      downloadCancelled = true;
      try {
        downloadController.abort();
      } catch {
        /* ignore */
      }
    }
  }

  return {
    getState,
    check,
    downloadAndInstall,
    cancel,
    launch,
    setAutoLaunch,
    setAutoUpdate,
    openFolder,
    openLogs,
    scheduleSilentCheck,
    dispose,
    feedUrl,
  };
}

let singletonController = null;
let ipcRegistered = false;

/**
 * 在 Electron 主进程中初始化 UE 5.9 运行时桥接与 IPC 处理器。
 */
function initUe5Runtime(options = {}) {
  const electron = loadElectron();
  if (!electron) {
    throw new Error('initUe5Runtime() requires an Electron main process environment.');
  }
  const { app, net, shell, BrowserWindow, ipcMain } = electron;

  if (!singletonController) {
    singletonController = createUe5RuntimeController({
      getUserDataDir: () => app.getPath('userData'),
      getBundledDir: () =>
        process.resourcesPath ? path.join(process.resourcesPath, 'ue5') : '',
      getLauncherVersion: () => app.getVersion(),
      isPackaged: Boolean(app.isPackaged),
      exePath: app.getPath('exe'),
      fetchImpl: (url, init) => net.fetch(url, init),
      shellImpl: shell,
      getMainWindow: options.getMainWindow,
      onBroadcast: (nextState) => {
        for (const win of BrowserWindow.getAllWindows()) {
          if (!win.isDestroyed()) {
            win.webContents.send(UE5_STATE_CHANNEL, nextState);
          }
        }
      },
    });
  }

  if (!ipcRegistered && ipcMain && typeof ipcMain.handle === 'function') {
    ipcRegistered = true;
    ipcMain.handle('ue5:get-state', () => singletonController.getState());
    ipcMain.handle('ue5:check', () => singletonController.check({ silent: false }));
    ipcMain.handle('ue5:download', () => singletonController.downloadAndInstall());
    ipcMain.handle('ue5:cancel', () => singletonController.cancel());
    ipcMain.handle('ue5:launch', () => singletonController.launch());
    ipcMain.handle('ue5:set-auto-launch', (_event, enabled) =>
      singletonController.setAutoLaunch(Boolean(enabled)),
    );
    ipcMain.handle('ue5:set-auto-update', (_event, enabled) =>
      singletonController.setAutoUpdate(Boolean(enabled)),
    );
    ipcMain.handle('ue5:open-folder', () => singletonController.openFolder());
    ipcMain.handle('ue5:open-logs', () => singletonController.openLogs());
  }

  if (options.autoCheck !== false && process.env.XFL_UE5_DISABLE_AUTO_CHECK !== '1') {
    singletonController.scheduleSilentCheck(
      typeof options.checkDelayMs === 'number' ? options.checkDelayMs : DEFAULT_CHECK_DELAY_MS,
    );
  }

  return singletonController;
}

function disposeUe5Runtime() {
  if (singletonController) {
    singletonController.dispose();
  }
}

module.exports = {
  DEFAULT_FEED_URL,
  DEFAULT_DEV_BUILD_DIR,
  DEFAULT_EXE_REL_PATH,
  UE5_STATE_CHANNEL,
  UE5_PREFS_FILE,
  UE5_RUNTIME_DIR_NAME,
  UE5_INSTALLED_META_FILE,
  deriveUe5FeedUrl,
  loadUe5FeedUrl,
  normalizeSafeAssetName,
  normalizeSafeRelPath,
  resolveContainedPath,
  validateUe5Manifest,
  parseUe5Manifest,
  parseContentRangeStart,
  checkFreeDiskSpace,
  resolveUe5LogsDir,
  readUe5Preferences,
  writeUe5Preferences,
  resolveInstalledRuntime,
  computeRuntimeStatus,
  buildUe5LaunchArgs,
  computeFileSha256,
  verifyDownloadedArchive,
  extractZipArchive,
  swapDirectoryAtomic,
  createUe5RuntimeController,
  initUe5Runtime,
  disposeUe5Runtime,
};
