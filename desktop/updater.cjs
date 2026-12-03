'use strict';

/**
 * 《幸福里 404》免安装版自更新器。
 *
 * 流程：启动后静默拉取 latest.json → 版本比对 → 用户点“立即更新” →
 * 下载到 %APPDATA%/<app>/updates/ → 校验 sha256 → 写 PowerShell 替换脚本 →
 * 退出本进程，脚本把新 exe 覆盖到 PORTABLE_EXECUTABLE_FILE 并重新拉起。
 *
 * 之所以不用 electron-updater：它不支持 electron-builder 的 portable 目标
 * （单文件 exe 运行在临时解压目录里，没有可替换的安装目录）。
 */

const { app, net, shell, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { parseManifest, isNewer, formatBytes } = require('./updateManifest.cjs');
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

let config = { ...DEFAULT_CONFIG };
let state = { stage: 'idle', currentVersion: '0.0.0', progress: 0 };
let pending = null; // { version, notes, mandatory, asset }
let downloadedPath = '';
let checkPromise = null;
let downloadPromise = null;
let autoCheckTimer = null;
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

      if (!isNewer(manifest.version, app.getVersion())) {
        pending = null;
        return setState({
          stage: 'up-to-date',
          latestVersion: manifest.version,
          notes: '',
          progress: 0,
          receivedBytes: 0,
          totalBytes: 0,
          message: '',
        });
      }

      pending = manifest;
      downloadedPath = '';
      const available = setState({
        stage: 'available',
        latestVersion: manifest.version,
        notes: manifest.notes,
        pubDate: manifest.pubDate,
        mandatory: manifest.mandatory,
        releaseUrl: manifest.releaseUrl || '',
        progress: 0,
        receivedBytes: 0,
        totalBytes: manifest.asset.size,
        message: '',
      });
      if (config.autoDownload) void downloadUpdate();
      return available;
    } catch (error) {
      pending = null;
      // 启动时的静默检测失败不打扰玩家（离线、被墙、服务器 502 都算常见）。
      if (silent) return setState({ stage: 'idle', message: '' });
      return setState({ stage: 'error', message: describeError(error), progress: 0 });
    } finally {
      checkPromise = null;
    }
  })();

  return checkPromise;
}

function updatesDir() {
  const dir = path.join(app.getPath('userData'), 'updates');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

async function fetchToFile(url, asset, temp, onBytes) {
  const controller = new AbortController();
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

async function downloadUpdate() {
  if (downloadPromise) return downloadPromise;
  if (!pending) {
    await checkUpdate();
    if (!pending) return snapshot();
  }

  const { asset } = pending;
  const target = path.join(updatesDir(), asset.fileName);
  const temp = `${target}.part`;
  // 主地址失败时依次尝试镜像（大陆访问 GitHub 经常超时）。
  const candidates = [asset.url, ...(Array.isArray(asset.mirrors) ? asset.mirrors : [])];

  setState({
    stage: 'downloading',
    progress: 0,
    receivedBytes: 0,
    totalBytes: asset.size,
    message: '',
  });

  downloadPromise = (async () => {
    let lastError = null;

    for (let index = 0; index < candidates.length; index += 1) {
      const url = candidates[index];
      let lastEmit = 0;
      try {
        const { received, digest } = await fetchToFile(url, asset, temp, (bytes, total) => {
          const now = Date.now();
          if (now - lastEmit < 180 && (total <= 0 || bytes < total)) return;
          lastEmit = now;
          setState({
            progress: total > 0 ? Math.min(1, bytes / total) : 0,
            receivedBytes: bytes,
            totalBytes: total,
          });
        });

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
        if (index < candidates.length - 1) {
          setState({ progress: 0, receivedBytes: 0 });
        }
      }
    }

    downloadedPath = '';
    return setState({ stage: 'error', message: describeError(lastError) });
  })().finally(() => {
    downloadPromise = null;
  });

  return downloadPromise;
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

function runInstallerSilentAndRelaunch(installerExe, targetExe) {
  const dir = path.dirname(installerExe);
  const scriptPath = path.join(dir, 'apply-installer-update.ps1');
  const logPath = path.join(dir, 'update.log');
  fs.writeFileSync(
    scriptPath,
    buildInstallerUpgradeScript({
      installerExe,
      targetExe,
      logPath,
      waitPid: process.pid,
      relaunch: true,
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
  setState({ stage: 'idle', message: '' });
  return snapshot();
}

function registerIpc() {
  const { ipcMain } = require('electron');
  ipcMain.handle('update:get-state', () => snapshot());
  ipcMain.handle('update:check', () => checkUpdate());
  ipcMain.handle('update:download', () => downloadUpdate());
  ipcMain.handle('update:apply', () => applyUpdate());
  ipcMain.handle('update:dismiss', () => dismiss());
  ipcMain.handle('update:reveal', () => {
    if (downloadedPath && fs.existsSync(downloadedPath)) shell.showItemInFolder(downloadedPath);
    return snapshot();
  });
  ipcMain.handle('update:open-release', () => {
    const target = (pending && pending.releaseUrl) || '';
    if (/^https?:\/\//i.test(target)) void shell.openExternal(target);
    else if (/^https?:\/\//i.test(config.feedUrl)) void shell.openExternal(config.feedUrl);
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
