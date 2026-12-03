/**
 * 桌面客户端自更新的渲染层适配器。
 *
 * 浏览器 / PWA 环境下 `window.desktopGame` 不存在，所有方法都是 no-op，
 * 因此这里不需要在调用处到处判断平台。
 */

export type UpdateStage =
  | 'idle'
  | 'checking'
  | 'available'
  | 'downloading'
  | 'ready'
  | 'restarting'
  | 'error'
  | 'up-to-date';

export interface UpdateState {
  stage: UpdateStage;
  currentVersion: string;
  latestVersion?: string;
  notes?: string;
  pubDate?: string;
  mandatory?: boolean;
  /** 浏览器打开的手动下载页（GitHub Release 等） */
  releaseUrl?: string;
  /** 0..1 */
  progress?: number;
  receivedBytes?: number;
  totalBytes?: number;
  message?: string;
}

export interface DesktopUpdaterBridge {
  getState: () => Promise<UpdateState>;
  check: () => Promise<UpdateState>;
  download: () => Promise<UpdateState>;
  apply: () => Promise<UpdateState>;
  dismiss: () => Promise<UpdateState>;
  reveal: () => Promise<UpdateState>;
  openRelease: () => Promise<UpdateState>;
  onState: (callback: (state: UpdateState) => void) => () => void;
}

export function getDesktopUpdater(): DesktopUpdaterBridge | null {
  if (typeof window === 'undefined') return null;
  const updater = window.desktopGame?.updater;
  return updater ?? null;
}

export function isUpdateVisible(state: UpdateState | null): boolean {
  if (!state) return false;
  return (
    state.stage === 'available' ||
    state.stage === 'downloading' ||
    state.stage === 'ready' ||
    state.stage === 'restarting' ||
    state.stage === 'error'
  );
}

export function formatMegabytes(bytes: number | undefined): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
