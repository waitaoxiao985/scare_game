const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktopGame', {
  isDesktop: true,
  platform: process.platform,
  version: process.env.npm_package_version || '2.4.2',
  isFullscreen: () => ipcRenderer.invoke('game:is-fullscreen'),
  setFullscreen: (fullscreen) => ipcRenderer.invoke('game:set-fullscreen', Boolean(fullscreen)),
  toggleFullscreen: () => ipcRenderer.invoke('game:toggle-fullscreen'),
  quit: () => ipcRenderer.send('game:quit'),
});
