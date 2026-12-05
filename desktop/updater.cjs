'use strict';

/**
 * 《幸福里 404》桌面客户端自更新器。
 *
 * 当前安装形态为 NSIS Setup（per-user，静默 /S 覆盖升级）。流程：
 * 启动后静默拉取 latest.json → 版本比对 → 用户点“立即更新” →
 * 优先复用 updates/ 中已校验的安装包，否则流式下载并校验 sha256 →
 * 退出本进程，PowerShell 等待 PID 退出后静默运行安装器并重启游戏。
 * 安装失败会写入结果文件并自动拉起旧版 exe，避免玩家停在黑屏。
 *
 * 之所以不用 electron-updater：当前发布资产是滚动 latest 标签下的全量 Setup，
 * 没有 blockmap / 版本化资产；自研状态机便于控制中文路径、镜像与失败回退，
 * 后续阶段再评估差分更新。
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
const { buildSwapScript, buildInstallerUpgradeScript } = require('./updateSwapScript.cjs');

const DEFAULT_CONFIG = {
  feedUrl: '',
  autoCheckOnLaunch: true,
  checkDelayMs: 3000,
  autoDownload: false,
  applyMode: 'auto', // auto | replace | installer | open
  requestTimeoutMs: 15000,
};

const CHANNEL = 'update:state';
const APPLY_INTENT_FILE = 'apply-intent.json';
const APPLY_RESULT_FILE = 'apply-result.txt';
const APPLY_FAILURES_FILE = 'apply-failures.json';
/** 安装脚本已拉起但迟迟没有结果时，等这么久再判定失败（脚本可能仍在等旧进程退出/装机）。 */
const APPLY_RESULT_GRACE_MS = 45_000;

let config = { ...DEFAULT_CONFIG };
let state = {
  stage: 'idle',
  currentVersion: '0.0.0',
  progress: 0,
  lastCheckAt: '',
  lastCheckError: '',
  failureCount: 0,
  manualReinstall: false,
};
let pending = null; // parseManifest 结果
let downloadedPath = '';
let checkPromise = null;
let downloadPromise = null;
let downloadController = null;
let downloadCancelled = false;
let autoCheckTimer = null;
let recoveryTimer = null;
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

function clearUpdatesCache() {
  const dir = updatesDir();
  let entries = [];
  try {
    entries = fs.readdirSync(dir);
  } catch {
    return;
  }
  for (const name of entries) {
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
  return {
    ok: okMatch ? okMatch[1] === '1' : false,
    message: messageMatch ? messageMatch[1].trim() : '',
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
  try {
    fs.writeFileSync(
      path.join(updatesDir(), APPLY_INTENT_FILE),
      JSON.stringify(
        {
          version: String(info.version || ''),
          releaseUrl: String(info.releaseUrl || ''),
          notes: String(info.notes || ''),
          startedAt: new Date().toISOString(),
        },
        null,
        2,
      ),
      'utf8',
    );
  } catch (error) {
    console.warn('[update] write apply intent failed:', error && error.message);
  }
}

function finishSuccessfulUpdate(targetVersion) {
  clearUpdatesCache();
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
    message: `已更新到 v${app.getVersion()}`,
    lastCheckError: '',
    failureCount: 0,
    manualReinstall: false,
  });
}

function failApplyOutcome(intent, message) {
  const count = rememberApplyFailure(intent && intent.version, message);
  const dir = updatesDir();
  try {
    fs.rmSync(path.join(dir, APPLY_INTENT_FILE), { force: true });
    fs.rmSync(path.join(dir, APPLY_RESULT_FILE), { force: true });
  } catch {
    /* ignore */
  }
  pending = null;
  downloadedPath = '';
  setState({
    stage: 'error',
    currentVersion: app.getVersion(),
    latestVersion: (intent && intent.version) || '',
    notes: (intent && intent.notes) || '',
    pubDate: '',
    mandatory: false,
    releaseUrl: (intent && intent.releaseUrl) || '',
    progress: 0,
    receivedBytes: 0,
    totalBytes: 0,
    message: `上次更新安装失败：${message}`,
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
    try {
      fs.rmSync(resultPath, { force: true });
    } catch {
      /* ignore */
    }
    // 玩家手动重装成功（版本已追上失败记录里的目标版本）时，清掉旧失败计数。
    const failures = readJsonFile(path.join(dir, APPLY_FAILURES_FILE));
    if (
      failures &&
      failures.version &&
      compareVersions(app.getVersion(), failures.version) >= 0
    ) {
      clearUpdatesCache();
    }
    return;
  }

  const targetVersion = String(intent.version || '');
  if (targetVersion && compareVersions(app.getVersion(), targetVersion) >= 0) {
    finishSuccessfulUpdate(targetVersion);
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
    failApplyOutcome(intent, '更新脚本未返回安装结果（可能被安全软件拦截）。');
    return;
  }

  if (result.ok) {
    failApplyOutcome(
      intent,
      `安装程序报告成功，但当前版本仍为 v${app.getVersion()}，请手动重新安装。`,
    );
    return;
  }
  failApplyOutcome(intent, result.message || '安装程序未能完成升级。');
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
          message: '',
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
        message: '',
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
    message: '正在校验本机安装包缓存…',
  });

  const run = (async () => {
    try {
      const reusable = await findReusableInstaller(asset, target);
      if (downloadCancelled) return cancelledDownloadState(asset);
      if (reusable) {
        downloadedPath = reusable;
        const size = fs.statSync(reusable).size;
        return setState({
          stage: 'ready',
          progress: 1,
          receivedBytes: size,
          totalBytes: size,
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
    setState({ message: '' });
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
            });
          },
          controller,
        );

        if (downloadCancelled) {
          try {
            fs.rmSync(temp, { force: true });
          } catch {
            /* ignore */
          }
          break;
        }
        if (asset.sha256 && digest !== asset.sha256) {
          throw new Error('安装包校验失败，文件可能已损坏，请重试。');
        }

        fs.rmSync(target, { force: true });
        fs.renameSync(temp, target);
        downloadedPath = target;

        return setState({
          stage: 'ready',
          progress: 1,
          receivedBytes: received,
          totalBytes: received,
          message: `${formatBytes(received)} 已下载完成`,
        });
      } catch (error) {
        lastError = error;
        try {
          fs.rmSync(temp, { force: true });
        } catch {
          /* ignore */
        }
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
  if (downloadPromise) {
    await downloadPromise.catch(() => {});
    if (!downloadCancelled) return snapshot();
    return startDownload();
  }
  return startDownload();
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

/** 开发态重启需要带上 app 目录与调试参数；安装版直接重启 exe 本身。 */
function computeRelaunchArgs() {
  if (!app.isPackaged) {
    return [app.getAppPath(), ...process.argv.slice(2)];
  }
  return process.argv.slice(1);
}

function runInstallerSilentAndRelaunch(installerExe, targetExe) {
  const dir = path.dirname(installerExe);
  const scriptPath = path.join(dir, 'apply-installer-update.ps1');
  const logPath = path.join(dir, 'update.log');
  const resultPath = path.join(dir, APPLY_RESULT_FILE);
  try {
    fs.rmSync(resultPath, { force: true });
  } catch {
    /* ignore */
  }
  fs.writeFileSync(
    scriptPath,
    buildInstallerUpgradeScript({
      installerExe,
      targetExe,
      logPath,
      waitPid: process.pid,
      relaunch: true,
      resultPath,
      relaunchArgs: computeRelaunchArgs(),
    }),
    'utf8',
  );
  const child = spawn(
    'powershell.exe',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', scriptPath],
    { detached: true, stdio: 'ignore', windowsHide: true },
  );
  child.unref();
}

function finishQuit() {
  setState({ stage: 'restarting', message: '正在重启游戏完成更新…' });
  setTimeout(() => app.quit(), 400);
}

function applyUpdate() {
  if (!downloadedPath || !fs.existsSync(downloadedPath)) {
    return setState({ stage: 'error', message: '更新包不存在，请重新下载。' });
  }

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
          releaseUrl: pending && pending.releaseUrl,
          notes: pending && pending.notes,
        });
        runInstallerSilentAndRelaunch(downloadedPath, process.execPath);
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
  setState({ stage: 'idle', message: '', progress: 0, receivedBytes: 0 });
  return snapshot();
}

function registerIpc() {
  const { ipcMain } = require('electron');
  ipcMain.handle('update:get-state', () => snapshot());
  ipcMain.handle('update:check', () => checkUpdate());
  ipcMain.handle('update:download', () => downloadUpdate());
  ipcMain.handle('update:cancel', () => cancelDownload());
  ipcMain.handle('update:apply', () => applyUpdate());
  ipcMain.handle('update:dismiss', () => dismiss());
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

  // 先处理上次安装的结果（失败回拉旧版 / 成功后清缓存），再考虑自动检查。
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

module.exports = { initUpdater, getUpdaterState, checkUpdate, downloadUpdate, applyUpdate };
