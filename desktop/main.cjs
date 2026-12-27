const { app, BrowserWindow, ipcMain, Menu, protocol, net, session } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { initUpdater } = require('./updater.cjs');
const { initUe5Runtime, disposeUe5Runtime } = require('./ue5Runtime.cjs');
const {
  resolveStartupDisplayMode,
  writeDisplayModePreference,
} = require('./displayMode.cjs');

const APP_SCHEME = 'app';
const APP_HOST = 'xingfuli404';
const APP_DIST_DIR = path.join(__dirname, 'app');

// Unlock discrete GPU & native D3D11 ANGLE WebGL2 performance for standalone PC client.
// Pass --software-gl only for headless diagnostics.
if (!process.argv.includes('--software-gl')) {
  app.commandLine.appendSwitch('ignore-gpu-blocklist');
  app.commandLine.appendSwitch('enable-gpu-rasterization');
  app.commandLine.appendSwitch('enable-zero-copy');
  app.commandLine.appendSwitch('force_high_performance_gpu');
  app.commandLine.appendSwitch('disable-renderer-backgrounding');
  app.commandLine.appendSwitch('disable-background-timer-throttling');
  if (process.platform === 'win32') {
    app.commandLine.appendSwitch('use-gl', 'angle');
    app.commandLine.appendSwitch('use-angle', 'd3d11');
  }
}

// Allow first-frame Web Audio playback (title BGM & boot audio) immediately on standalone launch without a click.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

// Register secure custom protocol before app ready so WebGL2, ES Modules,
// Web Audio, and localStorage persist cleanly without file:// CORS restrictions.
protocol.registerSchemesAsPrivileged([
  {
    scheme: APP_SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

// Prevent multiple instances from fighting over local save state & audio
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
}

let mainWindow = null;
let displayModeReady = false;
let startupFullscreenPending = false;
let multiplayerServerMod = null;

function getMultiplayerServerMod() {
  if (!multiplayerServerMod) {
    multiplayerServerMod = require('./multiplayerServer.cjs');
  }
  return multiplayerServerMod;
}

// ---------- 显示模式（全屏 / 窗口）偏好：默认全屏，选择持久化到 userData ----------
function persistDisplayMode(fullscreen) {
  const saved = writeDisplayModePreference(
    app.getPath('userData'),
    fullscreen ? 'fullscreen' : 'window'
  );
  if (!saved) {
    console.warn('[display] persist display mode failed');
  }
}

function broadcastFullscreenState() {
  if (!mainWindow) return;
  mainWindow.webContents.send('game:fullscreen-changed', mainWindow.isFullScreen());
}

/** 应用全屏状态并持久化偏好（UI 切换、F11、系统级变化统一走这里）。 */
function applyFullscreen(flag) {
  if (!mainWindow) return false;
  const next = Boolean(flag);
  if (!displayModeReady) startupFullscreenPending = false;
  if (mainWindow.isFullScreen() !== next) {
    mainWindow.setFullScreen(next);
  }
  persistDisplayMode(next);
  return next;
}

function resolveAssetPath(requestUrl) {
  const parsed = new URL(requestUrl);
  let pathname = decodeURIComponent(parsed.pathname);
  if (!pathname || pathname === '/') {
    pathname = '/index.html';
  }
  const normalized = path.normalize(path.join(APP_DIST_DIR, pathname));
  // Strict path traversal containment check
  if (!normalized.startsWith(APP_DIST_DIR)) {
    return path.join(APP_DIST_DIR, 'index.html');
  }
  if (fs.existsSync(normalized) && fs.statSync(normalized).isFile()) {
    return normalized;
  }
  return path.join(APP_DIST_DIR, 'index.html');
}

function createGameWindow() {
  Menu.setApplicationMenu(null);
  const startupDisplay = resolveStartupDisplayMode(
    app.getPath('userData'),
    app.getVersion()
  );
  startupFullscreenPending = startupDisplay.fullscreen;
  displayModeReady = false;

  const iconCandidate =
    process.platform === 'win32'
      ? path.join(__dirname, 'build', 'icon.ico')
      : path.join(__dirname, 'build', 'icon.png');

  mainWindow = new BrowserWindow({
    width: 1366,
    height: 768,
    minWidth: 1024,
    minHeight: 600,
    title: '幸福里 404：夜间抄表守则',
    backgroundColor: '#050706',
    show: false,
    autoHideMenuBar: true,
    // 玩家未选择过时默认全屏启动；安装/升级后的首启由一次性标记强制全屏。
    fullscreen: startupFullscreenPending,
    icon: fs.existsSync(iconCandidate) ? iconCandidate : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
      spellcheck: false,
      additionalArguments: [`--app-version=${app.getVersion()}`],
    },
  });

  // Native PC game keyboard shortcuts (F11 / Alt+Enter fullscreen toggle)
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11' || (input.alt && input.key === 'Enter')) {
      event.preventDefault();
      applyFullscreen(!mainWindow.isFullScreen());
    }
    if (process.argv.includes('--debug') && input.key === 'F12') {
      mainWindow?.webContents.toggleDevTools();
    }
  });

  // 系统级全屏变化（Win+Up / 显示器事件等）同样写回偏好并同步渲染层。
  mainWindow.on('enter-full-screen', () => {
    if (!displayModeReady) return;
    persistDisplayMode(true);
    broadcastFullscreenState();
  });
  mainWindow.on('leave-full-screen', () => {
    if (!displayModeReady) return;
    persistDisplayMode(false);
    broadcastFullscreenState();
  });

  // Block untrusted external popups inside the standalone game client
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  mainWindow.once('ready-to-show', () => {
    if (startupFullscreenPending && !mainWindow?.isFullScreen()) {
      mainWindow?.setFullScreen(true);
    }
    mainWindow?.show();
    mainWindow?.focus();
    if (startupFullscreenPending && !mainWindow?.isFullScreen()) {
      mainWindow?.setFullScreen(true);
    }
    if (startupFullscreenPending) {
      persistDisplayMode(true);
    }
    displayModeReady = true;
    broadcastFullscreenState();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  const devUrl = process.env.ELECTRON_START_URL;
  if (devUrl) {
    void mainWindow.loadURL(devUrl);
  } else {
    void mainWindow.loadURL(`${APP_SCHEME}://${APP_HOST}/index.html`);
  }
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (!mainWindow.isVisible()) mainWindow.show();
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

app.whenReady().then(() => {
  // 允许联机空间语音所需的麦克风 / 媒体权限
  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    callback(permission === 'media' || permission === 'mediaKeySystem');
  });
  session.defaultSession.setPermissionCheckHandler((_webContents, permission) => {
    return permission === 'media' || permission === 'mediaKeySystem';
  });

  protocol.handle(APP_SCHEME, (request) => {
    const filePath = resolveAssetPath(request.url);
    return net.fetch(pathToFileURL(filePath).toString());
  });

  ipcMain.handle('game:is-fullscreen', () => {
    return mainWindow ? mainWindow.isFullScreen() : false;
  });

  ipcMain.handle('game:set-fullscreen', (_event, flag) => {
    return applyFullscreen(flag);
  });

  ipcMain.handle('game:toggle-fullscreen', () => {
    if (!mainWindow) return false;
    return applyFullscreen(!mainWindow.isFullScreen());
  });

  ipcMain.on('game:quit', () => {
    app.quit();
  });

  ipcMain.on('game:app-version', (event) => {
    event.returnValue = app.getVersion();
  });

  // 联机模式：房主一键开房、停服、状态与云端 LLM API 连通性校验
  ipcMain.handle('mp:verify-llm', async (_event, config) => {
    try {
      const mp = getMultiplayerServerMod();
      return await mp.verifyLlmConfig(config);
    } catch (err) {
      return { ok: false, latencyMs: 0, model: config?.model || '', error: String(err?.message || err) };
    }
  });

  ipcMain.handle('mp:start-host', async (_event, options) => {
    const mp = getMultiplayerServerMod();
    return mp.startHostServer(options);
  });

  ipcMain.handle('mp:stop-host', async () => {
    if (!multiplayerServerMod) return { ok: true, running: false };
    return multiplayerServerMod.stopHostServer();
  });

  ipcMain.handle('mp:host-status', () => {
    if (!multiplayerServerMod) {
      return { running: false, port: 0, roomCode: '', wsUrl: '', lanUrls: [], playerCount: 0, phase: 'idle' };
    }
    return multiplayerServerMod.getHostStatus();
  });

  // Self-updater: silent check on launch, renderer drives download/apply over IPC.
  initUpdater();

  // UE 5.9 runtime bridge: local install detection + 4.5s silent check (never blocks boot-guard).
  initUe5Runtime({ getMainWindow: () => mainWindow });

  createGameWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createGameWindow();
    }
  });
});

app.on('before-quit', () => {
  disposeUe5Runtime();
  if (multiplayerServerMod) {
    void multiplayerServerMod.stopHostServer();
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
