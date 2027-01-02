/**
 * 桌面客户端虚幻 5.9 次世代版运行时的渲染层类型契约与纯函数辅助工具。
 * ------------------------------------------------------------------------
 * 严格保持零 React / 零 Three.js 依赖，供 `tsx --test` 直接单测。
 * 与 `desktop/ue5Runtime.cjs` + `desktop/preload.cjs` 的 `window.desktopGame.ue5` 契约严格对齐。
 */

import type { DesktopGameBridge } from './launcherEnv';

export type Ue5RuntimeStage =
  | 'not-installed'
  | 'checking'
  | 'ready'
  | 'update-available'
  | 'downloading'
  | 'verifying'
  | 'extracting'
  | 'launching'
  | 'running'
  | 'error';

export type Ue5InstallSource = 'none' | 'userData' | 'bundled' | 'dev';

export const DEFAULT_UE5_SIZE_FALLBACK = '~705 MB';

export interface Ue5RuntimeState {
  stage: Ue5RuntimeStage;
  installedVersion: string;
  remoteVersion: string;
  engineVersion: string;
  /** 0..1 */
  progress: number;
  downloadedBytes: number;
  totalBytes: number;
  bytesPerSec: number;
  resumed?: boolean;
  lastExitCode?: number | null;
  /** 启动器是否正在静默或手动检查游戏更新 */
  checkingUpdate?: boolean;
  /** 启动后的首轮远端版本检查是否已完成 */
  initialCheckDone?: boolean;
  /** 当前下载/校验/解压是否由游戏自动更新触发 */
  autoDownloading?: boolean;
  /** 本次会话刚自动更新完成的游戏版本号 */
  lastUpdatedVersion?: string;
  notes: string;
  error: string;
  autoLaunchUe5: boolean;
  /** 默认 true：打开启动器时自动拉取并更新 UE 5.9 游戏本体 */
  autoUpdateUe5?: boolean;
  installSource: Ue5InstallSource;
  hasUpdate: boolean;
  isReady: boolean;
  installDir: string;
  exePath: string;
  publishedAt: string;
  lastCheckAt: string;
}

export interface Ue5LaunchResult {
  ok: boolean;
  error?: string;
}

export interface DesktopUe5Api {
  getState: () => Promise<Ue5RuntimeState>;
  check: () => Promise<Ue5RuntimeState>;
  download: () => Promise<Ue5RuntimeState>;
  cancel: () => Promise<Ue5RuntimeState>;
  launch: () => Promise<Ue5LaunchResult>;
  setAutoLaunch: (enabled: boolean) => Promise<Ue5RuntimeState>;
  setAutoUpdate?: (enabled: boolean) => Promise<Ue5RuntimeState>;
  openFolder: () => Promise<boolean>;
  openLogs?: () => Promise<boolean>;
  onState: (cb: (state: Ue5RuntimeState) => void) => () => void;
}

export type Ue5TitlePillTone = 'neutral' | 'ready' | 'update' | 'active' | 'error';

export interface Ue5TitlePill {
  readonly text: string;
  readonly tone: Ue5TitlePillTone;
}

export interface Ue5AutoLaunchOptions {
  /** 是否已完成 Electron 更新器健康启动上报 (`markBootHealthy()`)。默认 true，仅在显式为 false 时阻塞。 */
  bootHealthyReported?: boolean;
  /** 调试/直达 URL 参数（如 `?autostart=1`、`?mp=1`、`?noue5auto=1`）时跳过自动直进。 */
  suppressFromUrl?: boolean;
  /** 启动器自身是否正有待处理/下载中的更新，有则留在启动器界面不自动跳过。 */
  hasActiveLauncherUpdate?: boolean;
}

interface DesktopWindowLike {
  desktopGame?: Pick<DesktopGameBridge, 'ue5'>;
}

/**
 * 读取桌面端 `window.desktopGame.ue5` 桥接对象；浏览器或旧版无 UE5 桥时返回 null。
 */
export function getDesktopUe5Api(win?: DesktopWindowLike | null): DesktopUe5Api | null {
  const target: DesktopWindowLike | undefined =
    win === undefined ? (typeof window !== 'undefined' ? window : undefined) : (win ?? undefined);
  const api = target?.desktopGame?.ue5;
  if (
    !api ||
    typeof api.getState !== 'function' ||
    typeof api.launch !== 'function' ||
    typeof api.onState !== 'function'
  ) {
    return null;
  }
  return api;
}

/**
 * 格式化字节容量（KB / MB / GB）。
 */
export function formatUe5Bytes(bytes: number | undefined): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) {
    return '0 MB';
  }
  const gb = 1024 * 1024 * 1024;
  const mb = 1024 * 1024;
  const kb = 1024;
  if (bytes >= gb) {
    return `${(bytes / gb).toFixed(2)} GB`;
  }
  if (bytes >= mb) {
    return `${(bytes / mb).toFixed(1)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / kb))} KB`;
}

/**
 * 格式化下载传输速度（B/s / KB/s / MB/s）。
 */
export function formatUe5Speed(bytesPerSec: number | undefined): string {
  if (typeof bytesPerSec !== 'number' || !Number.isFinite(bytesPerSec) || bytesPerSec <= 0) {
    return '—';
  }
  const mb = 1024 * 1024;
  if (bytesPerSec >= mb) {
    return `${(bytesPerSec / mb).toFixed(1)} MB/s`;
  }
  if (bytesPerSec >= 1024) {
    return `${Math.max(1, Math.round(bytesPerSec / 1024))} KB/s`;
  }
  return `${Math.round(bytesPerSec)} B/s`;
}

/**
 * 格式化下载剩余时间估算。
 */
export function formatUe5Eta(
  remainingBytes: number | undefined,
  bytesPerSec: number | undefined
): string {
  if (
    typeof remainingBytes !== 'number' ||
    typeof bytesPerSec !== 'number' ||
    !Number.isFinite(remainingBytes) ||
    !Number.isFinite(bytesPerSec) ||
    remainingBytes <= 0 ||
    bytesPerSec < 1024
  ) {
    return '—';
  }
  const seconds = remainingBytes / bytesPerSec;
  if (seconds < 60) return `${Math.max(1, Math.ceil(seconds))} 秒`;
  const minutes = Math.floor(seconds / 60);
  const rest = Math.round(seconds % 60);
  return rest > 0 ? `${minutes} 分 ${rest} 秒` : `${minutes} 分`;
}

/**
 * 计算安全的 0..100 整数百分比进度。
 */
export function resolveUe5ProgressPercent(
  state: Pick<Ue5RuntimeState, 'progress' | 'downloadedBytes' | 'totalBytes'> | null | undefined
): number {
  if (!state) return 0;
  if (typeof state.progress === 'number' && Number.isFinite(state.progress) && state.progress > 0) {
    return Math.round(Math.min(1, Math.max(0, state.progress)) * 100);
  }
  if (
    typeof state.totalBytes === 'number' &&
    Number.isFinite(state.totalBytes) &&
    state.totalBytes > 0 &&
    typeof state.downloadedBytes === 'number' &&
    Number.isFinite(state.downloadedBytes) &&
    state.downloadedBytes > 0
  ) {
    return Math.round(Math.min(1, Math.max(0, state.downloadedBytes / state.totalBytes)) * 100);
  }
  return 0;
}

/**
 * 规范化版本标签（确保带 `v` 前缀）。
 */
export function formatUe5VersionTag(version: string | undefined, fallback = ''): string {
  const trimmed = (version ?? '').trim();
  if (!trimmed) return fallback;
  return trimmed.startsWith('v') || trimmed.startsWith('V') ? `v${trimmed.slice(1)}` : `v${trimmed}`;
}

/**
 * 格式化安装来源说明。
 */
export function formatUe5InstallSource(source: Ue5InstallSource | undefined): string {
  switch (source) {
    case 'bundled':
      return '内置离线包';
    case 'userData':
      return '独立运行目录';
    case 'dev':
      return '本地开发构建';
    default:
      return '未安装';
  }
}

/**
 * 生成各阶段状态与进度的中文可读摘要。
 */
export function formatUe5ProgressLabel(state: Ue5RuntimeState | null | undefined): string {
  if (!state) return 'UE 5.9 次世代重制版';

  if (state.checkingUpdate && state.stage === 'ready') {
    return '正在检查游戏更新…';
  }
  if (state.checkingUpdate && state.stage === 'not-installed') {
    return '正在获取游戏最新版本…';
  }

  switch (state.stage) {
    case 'checking':
      return '正在检查虚幻 5 版远端版本…';
    case 'downloading': {
      const percent = resolveUe5ProgressPercent(state);
      const speedText = state.bytesPerSec > 0 ? ` · ${formatUe5Speed(state.bytesPerSec)}` : '';
      const prefix = state.autoDownloading
        ? state.installedVersion
          ? '自动更新中'
          : '自动下载中'
        : '下载中';
      if (state.totalBytes > 0) {
        return `${prefix} ${percent}% · ${formatUe5Bytes(state.downloadedBytes)} / ${formatUe5Bytes(
          state.totalBytes
        )}${speedText}`;
      }
      return `${prefix} ${percent}%${speedText}`;
    }
    case 'verifying':
      return '正在校验安装包 SHA-256 完整性…';
    case 'extracting': {
      const percent = resolveUe5ProgressPercent(state);
      return percent > 0 && percent < 100
        ? `SHA-256 校验通过 · 解压安装中 ${percent}%`
        : state.autoDownloading
          ? 'SHA-256 校验通过 · 正在自动安装更新…'
          : 'SHA-256 校验通过 · 正在解压安装…';
    }
    case 'launching':
      return '正在启动虚幻 5 次世代客户端…';
    case 'running':
      return '虚幻 5 客户端运行中… 关闭游戏后自动返回启动器';
    case 'update-available': {
      const remoteTag = formatUe5VersionTag(state.remoteVersion);
      return remoteTag ? `可更新至新版 ${remoteTag}` : '发现虚幻 5 新版本';
    }
    case 'ready': {
      if (state.lastUpdatedVersion) {
        return `已自动更新至 ${formatUe5VersionTag(state.lastUpdatedVersion)} · 可进入游戏`;
      }
      const installedTag = formatUe5VersionTag(state.installedVersion);
      return installedTag ? `已就绪 · ${installedTag}` : '已就绪 · 可一键启动';
    }
    case 'error':
      return state.error?.trim() || '操作未能完成，请检查网络或磁盘空间后重试。';
    case 'not-installed':
    default: {
      const sizeText = state.totalBytes > 0 ? formatUe5Bytes(state.totalBytes) : DEFAULT_UE5_SIZE_FALLBACK;
      return `未安装 · 下载体积约 ${sizeText}`;
    }
  }
}

export type Ue5PrimaryActionKind =
  | 'checking'
  | 'launch'
  | 'launching'
  | 'update'
  | 'download'
  | 'busy';

/**
 * 决定主按钮簇状态：已安装就绪时即使遇到网络检查错误（stage === 'error' 且 isReady === true），
 * 仍必须保留「进入幸福里 404」主按钮，绝不退化成“下载并安装”。
 */
export function resolveUe5PrimaryAction(
  state: Pick<Ue5RuntimeState, 'stage' | 'isReady' | 'hasUpdate'> | null | undefined
): Ue5PrimaryActionKind {
  if (!state || state.stage === 'checking') return 'checking';
  if (
    state.stage === 'downloading' ||
    state.stage === 'verifying' ||
    state.stage === 'extracting' ||
    state.stage === 'running'
  ) {
    return 'busy';
  }
  if (state.stage === 'launching') return 'launching';
  if (state.stage === 'update-available') return 'update';
  if (state.stage === 'ready' || state.isReady) return 'launch';
  return 'download';
}

/**
 * 标题页「虚幻 5 次世代版」菜单项右侧的实时状态胶囊。
 */
export function resolveUe5TitlePill(state: Ue5RuntimeState | null | undefined): Ue5TitlePill {
  if (!state) {
    return { text: 'UE 5.9', tone: 'neutral' };
  }
  switch (state.stage) {
    case 'checking':
      return { text: '检查中', tone: 'neutral' };
    case 'downloading':
      return { text: `下载中 ${resolveUe5ProgressPercent(state)}%`, tone: 'active' };
    case 'verifying':
      return { text: '校验中', tone: 'active' };
    case 'extracting':
      return { text: '解压中', tone: 'active' };
    case 'launching':
      return { text: '启动中', tone: 'active' };
    case 'running':
      return { text: '运行中', tone: 'active' };
    case 'update-available':
      return { text: '可更新', tone: 'update' };
    case 'ready':
      return { text: '已就绪', tone: 'ready' };
    case 'error':
      return { text: '异常', tone: 'error' };
    case 'not-installed':
    default: {
      const eng = (state.engineVersion || '').trim();
      return { text: eng ? `UE ${eng}` : 'UE 5.9', tone: 'neutral' };
    }
  }
}

/**
 * 判断点击主菜单「虚幻 5 次世代版」时是否直接一键启动。
 * 仅在已安装就绪且无待处理更新时直接启动；其余状态（未安装/可更新/下载中/运行中/报错）统一打开管理弹窗。
 */
export function shouldDirectLaunchUe5OnTitleClick(
  state: Ue5RuntimeState | null | undefined
): boolean {
  if (!state) return false;
  return state.stage === 'ready' && state.isReady === true && state.hasUpdate !== true;
}

/**
 * 判断桌面启动器开机到达标题页后，是否应自动直进虚幻 5 版。
 * 严格防护：
 * 1. `alreadyAttempted` 为 true 时永不二次触发（防止 UE5 退出或启动失败后死循环）；
 * 2. 必须已开启 `autoLaunchUe5` 且处于健康 `ready` + `isReady` 且无报错；
 * 3. 若显式传入 `bootHealthyReported === false`（尚未完成 `markBootHealthy()`）或调试 URL 抑制，则等待/跳过。
 */
export function shouldAutoLaunchUe5OnBoot(
  state: Ue5RuntimeState | null | undefined,
  alreadyAttempted: boolean,
  options?: Ue5AutoLaunchOptions
): boolean {
  if (alreadyAttempted) return false;
  if (!state) return false;
  if (options?.bootHealthyReported === false) return false;
  if (options?.suppressFromUrl === true) return false;
  if (options?.hasActiveLauncherUpdate === true) return false;
  if (state.autoLaunchUe5 !== true) return false;
  if (state.initialCheckDone === false) return false;
  if (state.checkingUpdate === true) return false;
  if (state.hasUpdate === true) return false;
  if (state.stage !== 'ready') return false;
  if (state.isReady !== true) return false;
  if (state.error && state.error.trim().length > 0) return false;
  return true;
}
