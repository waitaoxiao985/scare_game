import type { DesktopUpdaterBridge } from './desktopUpdater';
import type { DesktopUe5Api } from './desktopUe5Bridge';

export interface DesktopGameBridge {
  isDesktop: boolean;
  platform: string;
  version: string;
  isFullscreen?: () => Promise<boolean>;
  setFullscreen?: (fullscreen: boolean) => Promise<boolean>;
  toggleFullscreen?: () => Promise<boolean>;
  onFullscreenChanged?: (callback: (fullscreen: boolean) => void) => () => void;
  quit: () => void;
  updater?: DesktopUpdaterBridge;
  ue5?: DesktopUe5Api;
}

declare global {
  interface Window {
    desktopGame?: DesktopGameBridge;
  }
}

export const APP_VERSION: string =
  typeof __APP_VERSION__ === 'string' && __APP_VERSION__.trim() ? __APP_VERSION__.trim() : '3.3.0';

export const REPO_RELEASES_URL = 'https://github.com/waitaoxiao985/scare_game/releases';
export const LATEST_SETUP_DOWNLOAD_URL =
  'https://github.com/waitaoxiao985/scare_game/releases/download/latest/Xingfuli404-Setup-latest.exe';
export const LATEST_PORTABLE_ZIP_URL =
  `https://github.com/waitaoxiao985/scare_game/releases/download/latest/Xingfuli404-UE5-Win64-${APP_VERSION}.zip`;

export function getDesktopBridge(): DesktopGameBridge | null {
  if (typeof window === 'undefined') return null;
  const bridge = window.desktopGame;
  return bridge && bridge.isDesktop ? bridge : null;
}

export function isDesktopLauncher(): boolean {
  return getDesktopBridge() !== null;
}
