/**
 * 桌面客户端自更新的渲染层适配器与共享状态。
 *
 * 浏览器 / PWA 环境下 `window.desktopGame` 不存在，所有方法都是 no-op，
 * 因此这里不需要在调用处到处判断平台。更新状态由主进程通过 IPC 推送，
 * 这里用一个极小的 external store 共享给弹窗、浮条、设置面板与标题页。
 */

import { useSyncExternalStore } from 'react';

export type UpdateStage =
  | 'idle'
  | 'checking'
  | 'available'
  | 'downloading'
  | 'ready'
  | 'restarting'
  | 'rollback'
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
  /** 安装包完整大小（差量下载时 totalBytes 只是本次网络下载量） */
  packageBytes?: number;
  /** 本次是否走 blockmap 差量下载 */
  differential?: boolean;
  /** 差量下载的网络字节数 */
  downloadBytes?: number;
  /** 可回滚的上一版本（更新后启动异常时） */
  rollbackVersion?: string;
  /** 更新后连续未到达标题页的启动次数 */
  bootAttempts?: number;
  message?: string;
  /** 最近一次检查完成时间（ISO），静默失败也会记录 */
  lastCheckAt?: string;
  /** 最近一次检查失败摘要；成功后清空 */
  lastCheckError?: string;
  /** 连续安装失败次数（读自 updates/apply-failures.json） */
  failureCount?: number;
  /** 连续失败 ≥2 次，建议手动重新下载安装 */
  manualReinstall?: boolean;
}

export interface DesktopUpdaterBridge {
  getState: () => Promise<UpdateState>;
  check: () => Promise<UpdateState>;
  download: () => Promise<UpdateState>;
  cancel: () => Promise<UpdateState>;
  apply: () => Promise<UpdateState>;
  dismiss: () => Promise<UpdateState>;
  rollback: () => Promise<UpdateState>;
  markBootHealthy: () => Promise<UpdateState>;
  reveal: () => Promise<UpdateState>;
  openLog: () => Promise<UpdateState>;
  openRelease: () => Promise<UpdateState>;
  onState: (callback: (state: UpdateState) => void) => () => void;
}

export function getDesktopUpdater(): DesktopUpdaterBridge | null {
  if (typeof window === 'undefined') return null;
  const updater = window.desktopGame?.updater;
  return updater ?? null;
}

// ---------- 共享状态（external store） ----------

let stateSnapshot: UpdateState | null = null;
let revision = 0;
let started = false;
let panelEpoch = 0;
let suppressAvailableFor: string | null = null;
let suppressReadyFor: string | null = null;
let suppressErrorFor: string | null = null;
const listeners = new Set<() => void>();

function notify() {
  revision += 1;
  for (const listener of [...listeners]) {
    try {
      listener();
    } catch {
      /* 单个订阅者异常不应影响其他 UI */
    }
  }
}

function applyState(next: UpdateState) {
  if (!next || typeof next !== 'object') return;
  stateSnapshot = next;
  // 新一轮检查/下载开始时清掉旧的“已关闭”抑制，避免新结果被误藏。
  if (next.stage === 'checking' || next.stage === 'downloading') {
    suppressAvailableFor = null;
    suppressReadyFor = null;
    suppressErrorFor = null;
  } else if (next.stage !== 'error') {
    suppressErrorFor = null;
  }
  notify();
}

function ensureStarted() {
  if (started || typeof window === 'undefined') return;
  const updater = getDesktopUpdater();
  if (!updater) return;
  started = true;
  void updater.getState().then(applyState).catch(() => {});
  updater.onState(applyState);
}

function subscribe(listener: () => void): () => void {
  ensureStarted();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getRevision() {
  return revision;
}

export interface UpdaterView {
  state: UpdateState | null;
  suppressAvailableFor: string | null;
  suppressReadyFor: string | null;
  suppressErrorFor: string | null;
  panelEpoch: number;
}

/** 订阅更新状态；返回原始快照 + 各类提示的抑制标记。 */
export function useUpdaterView(): UpdaterView {
  useSyncExternalStore(subscribe, getRevision, () => 0);
  return {
    state: stateSnapshot,
    suppressAvailableFor,
    suppressReadyFor,
    suppressErrorFor,
    panelEpoch,
  };
}

/** 打开更新面板：清除“稍后/关闭”抑制，让标题页与设置面板都能重新进入。 */
export function requestUpdatePanel() {
  suppressAvailableFor = null;
  suppressReadyFor = null;
  suppressErrorFor = null;
  panelEpoch += 1;
  notify();
}

export function suppressAvailablePrompt(version: string | undefined) {
  suppressAvailableFor = version || '';
  notify();
}

export function suppressReadyPrompt(version: string | undefined) {
  suppressReadyFor = version || '';
  notify();
}

export function suppressErrorPrompt(version: string | undefined) {
  suppressErrorFor = version || '';
  notify();
}

/**
 * 回到标题页时限频复查（默认 30 分钟）：只对静默/手动检查的结果做节流，
 * 下载中、已就绪等状态不打扰；避免每次进出巡楼都打 GitHub。
 */
export function maybeCheckForUpdates(minIntervalMs = 30 * 60 * 1000) {
  ensureStarted();
  const updater = getDesktopUpdater();
  if (!updater || !stateSnapshot) return;
  const stage = stateSnapshot.stage;
  if (
    stage === 'checking' ||
    stage === 'downloading' ||
    stage === 'available' ||
    stage === 'ready' ||
    stage === 'restarting' ||
    stage === 'rollback'
  ) {
    return;
  }
  const last = stateSnapshot.lastCheckAt ? Date.parse(stateSnapshot.lastCheckAt) : 0;
  if (Number.isFinite(last) && last > 0 && Date.now() - last < minIntervalMs) return;
  void updater.check().catch(() => {});
}

export function isUpdateVisible(state: UpdateState | null): boolean {
  if (!state) return false;
  return (
    state.stage === 'downloading' ||
    state.stage === 'available' ||
    state.stage === 'ready' ||
    state.stage === 'restarting' ||
    state.stage === 'rollback' ||
    state.stage === 'error'
  );
}

/** 标题页加载完成 → 告诉主进程“本次启动健康”，用于更新后启动异常检测/回滚。 */
export async function markBootHealthy(): Promise<void> {
  const updater = getDesktopUpdater();
  if (!updater) return;
  try {
    await updater.markBootHealthy();
  } catch {
    /* 容错：上报失败不阻塞启动器交互 */
  }
}

export function formatMegabytes(bytes: number | undefined): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** 设置面板里的“上次检查”：月-日 时:分 */
export function formatUpdateTime(value: string | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

/** 弹窗里的发布日期：年-月-日 */
export function formatUpdateDate(value: string | undefined): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}
