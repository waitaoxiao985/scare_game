import React, { useEffect } from 'react';
import {
  AlertTriangle,
  Download,
  FolderOpen,
  Play,
  RefreshCw,
  RotateCw,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import {
  formatUe5Bytes,
  formatUe5InstallSource,
  formatUe5ProgressLabel,
  formatUe5Speed,
  formatUe5VersionTag,
  resolveUe5ProgressPercent,
  resolveUe5TitlePill,
  type Ue5RuntimeState,
} from '../utils/desktopUe5Bridge';

export interface Ue5EditionModalProps {
  open: boolean;
  state: Ue5RuntimeState | null;
  launchError?: string | null;
  onClose: () => void;
  onCheck: () => void;
  onDownload: () => void;
  onCancel: () => void;
  onLaunch: () => void;
  onToggleAutoLaunch: (enabled: boolean) => void;
  onOpenFolder: () => void;
}

const DEFAULT_RELEASE_HIGHLIGHTS =
  '1999 实景主菜单 · 1F 六室全机制 · 5 步零弹窗实景教程 · 540p/高清 F2 瞬切';

function pillClasses(tone: ReturnType<typeof resolveUe5TitlePill>['tone']): string {
  switch (tone) {
    case 'ready':
      return 'border-[#6da378]/60 bg-[#0d2215] text-[#bfe5c6]';
    case 'update':
      return 'border-[#e2b857]/70 bg-[#2a1d08] text-[#f7d98b]';
    case 'active':
      return 'border-[#e04034]/70 bg-[#2f0d0a] text-[#ffb4a8]';
    case 'error':
      return 'border-[#e04034]/80 bg-[#3a0d0a] text-[#ff9a90]';
    case 'neutral':
    default:
      return 'border-[#a58e63]/50 bg-[#1a140d] text-[#dfd1b2]';
  }
}

/**
 * 1999《幸福里 404》虚幻 5 次世代重制版（UE 5.9 Lumen + Nanite）桌面启动器管理弹窗。
 * 视觉语汇对齐 SettingsModal / ArchiveModal / MinimalTitleScreen：暗室胶片黑绿底、朱砂红漆主行动、
 * VHS 等宽遥测字与泛黄公文衬线，并清晰保留经典版 1F–7F 与《百鬼夜签》联机切换说明。
 */
export const Ue5EditionModal: React.FC<Ue5EditionModalProps> = ({
  open,
  state,
  launchError = null,
  onClose,
  onCheck,
  onDownload,
  onCancel,
  onLaunch,
  onToggleAutoLaunch,
  onOpenFolder,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, onClose]);

  if (!open) return null;

  const stage = state?.stage ?? 'not-installed';
  const pill = resolveUe5TitlePill(state);
  const percent = resolveUe5ProgressPercent(state);
  const engineLabel = state?.engineVersion ? `UE ${state.engineVersion}` : 'UE 5.9';
  const installedVersionTag = formatUe5VersionTag(state?.installedVersion);
  const remoteVersionTag = formatUe5VersionTag(state?.remoteVersion, 'v3.1.0');
  const displaySize =
    state && state.totalBytes > 0 ? formatUe5Bytes(state.totalBytes) : '~450 MB';
  const isBusyDownload = stage === 'downloading' || stage === 'extracting';
  const isInstalledView =
    stage === 'ready' || stage === 'update-available' || stage === 'launching';
  const canOpenFolder = Boolean(state && (state.isReady || state.installDir || stage === 'running'));
  const notesText = state?.notes?.trim() || '';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#020504]/88 p-4 backdrop-blur-[2px] sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ue5-edition-modal-title"
      data-testid="ue5-edition-modal"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="relative flex max-h-[90vh] w-full max-w-[640px] flex-col overflow-hidden border border-[#588060]/45 bg-[#09110c] text-[#e8e1cc] shadow-[0_28px_84px_rgba(0,0,0,0.95)]"
        onClick={(event) => event.stopPropagation()}
      >
        {/* Subtle crimson darkroom glow wash across header */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-28"
          style={{
            background:
              'radial-gradient(ellipse 68% 90% at 16% 0%, rgba(186, 40, 32, 0.18) 0%, rgba(9, 17, 12, 0) 76%)',
          }}
        />

        {/* Diegetic 1999 CRT viewfinder corner brackets */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-2 left-2 h-3 w-3 border-t border-l border-[#d8cfb8]/25"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-2 right-2 h-3 w-3 border-t border-r border-[#d8cfb8]/25"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute bottom-2 left-2 h-3 w-3 border-b border-l border-[#d8cfb8]/25"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute right-2 bottom-2 h-3 w-3 border-r border-b border-[#d8cfb8]/25"
        />

        {/* Header */}
        <div className="relative z-10 flex items-start justify-between gap-4 border-b border-[#588060]/30 px-6 py-4">
          <div className="min-w-0">
            <div className="font-mono-meter flex flex-wrap items-center gap-2 text-[10px] tracking-[0.22em] text-[#9bb095]">
              <span>幸福里 404 · 次世代客户端卷宗</span>
              <span aria-hidden="true" className="text-[#5d735b]">
                |
              </span>
              <span className="text-[#e2b857]/90">{engineLabel} · LUMEN + NANITE</span>
              <span
                data-testid="ue5-modal-status-pill"
                className={`border px-1.5 py-0.5 text-[9.5px] font-semibold tracking-[0.16em] ${pillClasses(
                  pill.tone
                )}`}
              >
                {pill.text}
              </span>
            </div>
            <h2
              id="ue5-edition-modal-title"
              className="font-serif-cn mt-1.5 flex items-start gap-2 text-[16px] leading-snug font-bold tracking-[0.12em] text-[#f5eed8] sm:text-[17px]"
            >
              <Sparkles className="mt-[3px] h-4 w-4 shrink-0 text-[#e04034]" aria-hidden="true" />
              <span>《幸福里 404》虚幻 5 次世代重制版（UE 5.9 Lumen + Nanite）</span>
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="关闭虚幻 5 次世代版面板"
            data-testid="ue5-modal-close-btn"
            className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center border border-[#588060]/35 bg-[#0f1b14] text-[#9fb29a] transition-colors hover:border-[#e2b857]/60 hover:text-[#f5edd4]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="relative z-10 space-y-4 overflow-y-auto px-6 py-5">
          {launchError && stage !== 'error' && (
            <div
              data-testid="ue5-launch-error-banner"
              className="flex items-start gap-2.5 border border-[#d94136]/55 bg-[#240b09] px-4 py-2.5 text-xs leading-5 text-[#f2bdb4]"
            >
              <AlertTriangle
                className="mt-0.5 h-4 w-4 shrink-0 text-[#ef574b]"
                aria-hidden="true"
              />
              <span>{launchError}</span>
            </div>
          )}

          {/* Release highlights dossier block */}
          <div className="border border-[#a58e63]/30 bg-[#0d1510]/90 px-4 py-3">
            <div className="font-mono-meter flex flex-wrap items-center justify-between gap-2 text-[10px] tracking-[0.2em] text-[#b5a37e]">
              <span>REMASTERED ARCHIVE · 1999 实景重制特性</span>
              <span className="text-[#9bb095]">
                {installedVersionTag
                  ? `已装 ${installedVersionTag} · ${formatUe5InstallSource(state?.installSource)}`
                  : `版本 ${remoteVersionTag} · 约 ${displaySize}`}
              </span>
            </div>
            <p className="font-serif-cn mt-1.5 text-[13px] leading-relaxed tracking-[0.1em] text-[#ece3ca]">
              {notesText || DEFAULT_RELEASE_HIGHLIGHTS}
            </p>
          </div>

          {/* Stage: Not Installed / Initial Checking */}
          {(stage === 'not-installed' || stage === 'checking') && (
            <div className="space-y-4" data-testid="ue5-stage-not-installed">
              <div className="flex flex-wrap items-center justify-between gap-2 border border-[#588060]/25 bg-[#070f0a] px-4 py-3 text-xs">
                <span className="text-[#c5d1be]">
                  {stage === 'checking'
                    ? '正在连接发行源核对最新版本…'
                    : `独立运行包 ${remoteVersionTag}（约 ${displaySize}）`}
                </span>
                <span className="font-mono-meter inline-flex items-center gap-1.5 text-[11px] text-[#8ba588]">
                  <ShieldCheck className="h-3.5 w-3.5 text-[#75b583]" aria-hidden="true" />
                  <span>SHA-256 完整性校验</span>
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  data-testid="ue5-download-btn"
                  disabled={stage === 'checking'}
                  onClick={onDownload}
                  className="inline-flex flex-1 cursor-pointer items-center justify-center gap-2 border border-[#e04034] bg-[#841d17] px-5 py-2.5 font-serif-cn text-[15px] font-semibold tracking-[0.2em] text-[#fff6ea] shadow-[0_6px_22px_rgba(166,30,22,0.4)] transition-colors hover:bg-[#a1241c] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>下载并安装虚幻 5 版</span>
                </button>

                <button
                  type="button"
                  data-testid="ue5-check-btn"
                  disabled={stage === 'checking'}
                  onClick={onCheck}
                  className="inline-flex cursor-pointer items-center gap-1.5 border border-[#588060]/40 bg-[#0e1a13] px-3.5 py-2.5 text-xs tracking-[0.14em] text-[#b8c8b3] transition-colors hover:border-[#e2b857]/60 hover:text-[#f5edd4] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${stage === 'checking' ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  <span>{stage === 'checking' ? '检查中…' : '刷新版本'}</span>
                </button>
              </div>
            </div>
          )}

          {/* Stage: Downloading / Extracting */}
          {isBusyDownload && (
            <div className="space-y-3.5" data-testid="ue5-stage-progress">
              <div className="border border-[#588060]/30 bg-[#070f0a] px-4 py-3.5">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-xs font-medium tracking-[0.14em] text-[#f0dfae]">
                    <RotateCw className="h-3.5 w-3.5 animate-spin text-[#e04034]" aria-hidden="true" />
                    <span>{stage === 'extracting' ? '正在解压安装虚幻 5 运行时…' : '正在下载虚幻 5 运行包…'}</span>
                  </div>
                  <span
                    data-testid="ue5-progress-percent"
                    className="font-mono-meter text-sm font-semibold tabular-nums text-[#f5eed8]"
                  >
                    {percent}%
                  </span>
                </div>

                {/* 1999 VHS crimson progress bar */}
                <div className="mt-2.5 h-2 w-full overflow-hidden border border-[#588060]/30 bg-[#132018]">
                  <div
                    className="h-full bg-gradient-to-r from-[#9e221a] via-[#d94136] to-[#f05c4f] shadow-[0_0_12px_rgba(224,64,52,0.65)] transition-[width] duration-200"
                    style={{ width: `${Math.max(stage === 'extracting' ? 100 : 2, percent)}%` }}
                  />
                </div>

                <div className="font-mono-meter mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] tabular-nums text-[#96a990]">
                  <span>
                    {stage === 'extracting'
                      ? '包体写入与启动校验进行中'
                      : `${formatUe5Bytes(state?.downloadedBytes)} / ${displaySize}`}
                  </span>
                  <span>
                    {stage === 'extracting' ? '请勿关闭客户端' : formatUe5Speed(state?.bytesPerSec)}
                  </span>
                </div>

                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-[#588060]/20 pt-2.5">
                  <span className="inline-flex items-center gap-1.5 font-mono-meter text-[10.5px] tracking-[0.08em] text-[#8ec99a]">
                    <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>
                      {stage === 'extracting'
                        ? 'SHA-256 校验通过 · 原子替换安装'
                        : 'SHA-256 校验保护 · 校验通过后自动解压'}
                    </span>
                  </span>

                  {stage === 'downloading' && (
                    <button
                      type="button"
                      data-testid="ue5-cancel-btn"
                      onClick={onCancel}
                      className="cursor-pointer border border-[#d94136]/55 bg-[#2a0c09] px-3 py-1 text-[11px] tracking-[0.14em] text-[#f3b5ac] transition-colors hover:border-[#f05c4f] hover:bg-[#3f120e] hover:text-white"
                    >
                      取消下载
                    </button>
                  )}
                </div>
              </div>
              <p className="text-[11px] leading-5 text-[#889b84]">
                可关闭本窗口继续浏览主菜单，下载将在后台持续进行并实时显示在主菜单标签上。
              </p>
            </div>
          )}

          {/* Stage: Ready / Update Available / Launching */}
          {isInstalledView && (
            <div className="space-y-4" data-testid="ue5-stage-ready">
              {stage === 'update-available' && (
                <div className="flex flex-wrap items-center justify-between gap-2 border border-[#e2b857]/45 bg-[#221908]/80 px-4 py-2.5 text-xs text-[#f3d997]">
                  <span>
                    检测到新版虚幻 5 运行时 {remoteVersionTag}
                    {installedVersionTag ? `（当前 ${installedVersionTag}）` : ''}
                  </span>
                  <span className="font-mono-meter text-[11px] text-[#d9bd78]">约 {displaySize}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  data-testid="ue5-launch-btn"
                  disabled={stage === 'launching'}
                  onClick={onLaunch}
                  className="inline-flex flex-1 cursor-pointer items-center justify-center gap-2 border border-[#e04034] bg-[#841d17] px-5 py-2.5 font-serif-cn text-[15px] font-semibold tracking-[0.22em] text-[#fff6ea] shadow-[0_6px_22px_rgba(166,30,22,0.42)] transition-colors hover:bg-[#a1241c] disabled:cursor-not-allowed disabled:opacity-70"
                >
                  {stage === 'launching' ? (
                    <RotateCw className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
                  ) : (
                    <Play className="h-4 w-4 shrink-0 fill-current" aria-hidden="true" />
                  )}
                  <span>{stage === 'launching' ? '正在启动虚幻 5 版…' : '立刻启动虚幻 5 版'}</span>
                </button>

                {stage === 'update-available' && (
                  <button
                    type="button"
                    data-testid="ue5-update-btn"
                    onClick={onDownload}
                    className="inline-flex cursor-pointer items-center gap-1.5 border border-[#e2b857]/70 bg-[#2a1f09] px-4 py-2.5 text-xs font-medium tracking-[0.14em] text-[#f7dda0] transition-colors hover:border-[#f5d57e] hover:bg-[#3a2a0c] hover:text-white"
                  >
                    <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>更新至新版 {remoteVersionTag}</span>
                  </button>
                )}
              </div>

              {/* Auto-launch preference toggle */}
              <label className="flex cursor-pointer items-center justify-between gap-3 border border-[#588060]/30 bg-[#070f0a] px-4 py-2.5 text-xs text-[#d6decb] transition-colors hover:border-[#588060]/55">
                <span className="flex items-center gap-2.5">
                  <input
                    type="checkbox"
                    data-testid="ue5-autolaunch-toggle"
                    checked={Boolean(state?.autoLaunchUe5)}
                    onChange={(event) => onToggleAutoLaunch(event.target.checked)}
                    className="h-4 w-4 cursor-pointer accent-[#d94136]"
                  />
                  <span className="tracking-[0.08em]">下次打开客户端自动直进虚幻 5 版</span>
                </span>
                <span className="font-mono-meter text-[10px] tracking-[0.12em] text-[#849980]">
                  {state?.autoLaunchUe5 ? '已启用' : '默认关闭'}
                </span>
              </label>

              {/* Secondary utilities */}
              <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-4">
                  {canOpenFolder && (
                    <button
                      type="button"
                      data-testid="ue5-open-folder-btn"
                      onClick={onOpenFolder}
                      className="inline-flex cursor-pointer items-center gap-1.5 text-[#9eb299] underline-offset-4 transition-colors hover:text-[#f2e8cf] hover:underline"
                    >
                      <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>打开安装目录</span>
                    </button>
                  )}
                  <button
                    type="button"
                    data-testid="ue5-check-btn"
                    onClick={onCheck}
                    className="inline-flex cursor-pointer items-center gap-1.5 text-[#8da189] transition-colors hover:text-[#e2b857]"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>检查更新</span>
                  </button>
                </div>
                <span className="font-mono-meter text-[10.5px] text-[#788c75]">
                  {formatUe5ProgressLabel(state)}
                </span>
              </div>
            </div>
          )}

          {/* Stage: Running */}
          {stage === 'running' && (
            <div className="space-y-4" data-testid="ue5-stage-running">
              <div className="flex items-center gap-3 border border-[#6da378]/45 bg-[#0c1d13] px-4 py-3.5">
                <span
                  aria-hidden="true"
                  className="inline-block h-2.5 w-2.5 shrink-0 animate-pulse rounded-full bg-[#7fd491] shadow-[0_0_10px_rgba(127,212,145,0.9)]"
                />
                <div className="min-w-0">
                  <div className="font-serif-cn text-sm font-semibold tracking-[0.14em] text-[#e7f4e9]">
                    虚幻 5 客户端运行中… 关闭游戏后自动返回启动器
                  </div>
                  <div className="font-mono-meter mt-0.5 text-[11px] text-[#93b59a]">
                    {installedVersionTag ? `运行版本 ${installedVersionTag}` : engineLabel}
                  </div>
                </div>
              </div>

              <label className="flex cursor-pointer items-center justify-between gap-3 border border-[#588060]/30 bg-[#070f0a] px-4 py-2.5 text-xs text-[#d6decb]">
                <span className="flex items-center gap-2.5">
                  <input
                    type="checkbox"
                    data-testid="ue5-autolaunch-toggle"
                    checked={Boolean(state?.autoLaunchUe5)}
                    onChange={(event) => onToggleAutoLaunch(event.target.checked)}
                    className="h-4 w-4 cursor-pointer accent-[#d94136]"
                  />
                  <span className="tracking-[0.08em]">下次打开客户端自动直进虚幻 5 版</span>
                </span>
                <span className="font-mono-meter text-[10px] text-[#849980]">
                  {state?.autoLaunchUe5 ? '已启用' : '默认关闭'}
                </span>
              </label>

              {canOpenFolder && (
                <button
                  type="button"
                  data-testid="ue5-open-folder-btn"
                  onClick={onOpenFolder}
                  className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-[#9eb299] underline-offset-4 transition-colors hover:text-[#f2e8cf] hover:underline"
                >
                  <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>打开安装目录</span>
                </button>
              )}
            </div>
          )}

          {/* Stage: Error */}
          {stage === 'error' && (
            <div className="space-y-4" data-testid="ue5-stage-error">
              <div
                data-testid="ue5-error-message"
                className="flex items-start gap-2.5 border border-[#d94136]/55 bg-[#240b09] px-4 py-3 text-xs leading-6 text-[#f2bdb4]"
              >
                <AlertTriangle
                  className="mt-0.5 h-4 w-4 shrink-0 text-[#ef574b]"
                  aria-hidden="true"
                />
                <span>{state?.error?.trim() || '虚幻 5 版操作未能完成，请检查网络或磁盘空间后重试。'}</span>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  data-testid="ue5-retry-btn"
                  onClick={state?.isReady && !state?.hasUpdate ? onLaunch : onDownload}
                  className="inline-flex flex-1 cursor-pointer items-center justify-center gap-2 border border-[#e04034] bg-[#841d17] px-5 py-2.5 font-serif-cn text-sm font-semibold tracking-[0.2em] text-[#fff6ea] transition-colors hover:bg-[#a1241c]"
                >
                  <RefreshCw className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>重试</span>
                </button>

                {state?.isReady && state?.hasUpdate && (
                  <button
                    type="button"
                    data-testid="ue5-launch-installed-btn"
                    onClick={onLaunch}
                    className="inline-flex cursor-pointer items-center gap-1.5 border border-[#6da378]/55 bg-[#0e2015] px-4 py-2.5 text-xs tracking-[0.14em] text-[#cde9d2] transition-colors hover:border-[#8bd199] hover:text-white"
                  >
                    <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                    <span>启动已装版本</span>
                  </button>
                )}

                <button
                  type="button"
                  data-testid="ue5-check-btn"
                  onClick={onCheck}
                  className="inline-flex cursor-pointer items-center gap-1.5 border border-[#588060]/40 bg-[#0e1a13] px-4 py-2.5 text-xs tracking-[0.14em] text-[#b8c8b3] transition-colors hover:border-[#e2b857]/60 hover:text-[#f5edd4]"
                >
                  <span>重新检查版本</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Footer reassurance note */}
        <div className="relative z-10 border-t border-[#588060]/25 bg-[#060c08] px-6 py-3">
          <p className="font-serif-cn text-[11.5px] leading-relaxed tracking-[0.1em] text-[#98a993]">
            经典版 1F–7F 完整剧情与《百鬼夜签》联机仍完整保留，随时可在主菜单自由切换。
          </p>
        </div>
      </div>
    </div>
  );
};
