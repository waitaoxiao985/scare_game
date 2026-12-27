const { contextBridge, ipcRenderer } = require('electron');

const versionArg = process.argv.find((arg) => arg.startsWith('--app-version='));
let appVersion = versionArg
  ? versionArg.slice('--app-version='.length)
  : process.env.npm_package_version || '2.4.2';
try {
  const fromMain = ipcRenderer.sendSync('game:app-version');
  if (typeof fromMain === 'string' && fromMain) appVersion = fromMain;
} catch {
  /* 保留 argv / 环境变量兜底 */
}

const UPDATE_STATE_CHANNEL = 'update:state';
const UE5_STATE_CHANNEL = 'ue5:state';

contextBridge.exposeInMainWorld('desktopGame', {
  isDesktop: true,
  platform: process.platform,
  version: appVersion,
  isFullscreen: () => ipcRenderer.invoke('game:is-fullscreen'),
  setFullscreen: (fullscreen) => ipcRenderer.invoke('game:set-fullscreen', Boolean(fullscreen)),
  toggleFullscreen: () => ipcRenderer.invoke('game:toggle-fullscreen'),
  onFullscreenChanged: (callback) => {
    const handler = (_event, val) => {
      try {
        callback(Boolean(val));
      } catch {
        /* 渲染层回调异常不影响主进程 */
      }
    };
    ipcRenderer.on('game:fullscreen-changed', handler);
    return () => ipcRenderer.removeListener('game:fullscreen-changed', handler);
  },
  quit: () => ipcRenderer.send('game:quit'),
  // 联机模式：房主一键开房、停服、状态查询与云端 LLM 连通性校验
  multiplayer: {
    startHost: (options) => ipcRenderer.invoke('mp:start-host', options),
    stopHost: () => ipcRenderer.invoke('mp:stop-host'),
    getHostStatus: () => ipcRenderer.invoke('mp:host-status'),
    verifyLlm: (config) => ipcRenderer.invoke('mp:verify-llm', config),
  },
  // 自更新：主进程负责联网与替换 exe，渲染层只做展示与点击
  updater: {
    getState: () => ipcRenderer.invoke('update:get-state'),
    check: () => ipcRenderer.invoke('update:check'),
    download: () => ipcRenderer.invoke('update:download'),
    cancel: () => ipcRenderer.invoke('update:cancel'),
    apply: () => ipcRenderer.invoke('update:apply'),
    dismiss: () => ipcRenderer.invoke('update:dismiss'),
    rollback: () => ipcRenderer.invoke('update:rollback'),
    markBootHealthy: () => ipcRenderer.invoke('update:boot-healthy'),
    reveal: () => ipcRenderer.invoke('update:reveal'),
    openLog: () => ipcRenderer.invoke('update:open-log'),
    openRelease: () => ipcRenderer.invoke('update:open-release'),
    onState: (callback) => {
      const handler = (_event, nextState) => {
        try {
          callback(nextState);
        } catch {
          /* 渲染层异常不应影响主进程更新状态机 */
        }
      };
      ipcRenderer.on(UPDATE_STATE_CHANNEL, handler);
      return () => ipcRenderer.removeListener(UPDATE_STATE_CHANNEL, handler);
    },
  },
  // UE 5.9 独立客户端：检测、下载校验、热更新与无缝启动回切
  ue5: {
    getState: () => ipcRenderer.invoke('ue5:get-state'),
    check: () => ipcRenderer.invoke('ue5:check'),
    download: () => ipcRenderer.invoke('ue5:download'),
    cancel: () => ipcRenderer.invoke('ue5:cancel'),
    launch: () => ipcRenderer.invoke('ue5:launch'),
    setAutoLaunch: (enabled) => ipcRenderer.invoke('ue5:set-auto-launch', Boolean(enabled)),
    openFolder: () => ipcRenderer.invoke('ue5:open-folder'),
    onState: (callback) => {
      const handler = (_event, nextState) => {
        try {
          callback(nextState);
        } catch {
          /* 渲染层异常不应影响主进程 UE 5 运行时状态机 */
        }
      };
      ipcRenderer.on(UE5_STATE_CHANNEL, handler);
      return () => ipcRenderer.removeListener(UE5_STATE_CHANNEL, handler);
    },
  },
});
