import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Download,
  ExternalLink,
  FileWarning,
  FolderOpen,
  Maximize2,
  Minimize2,
  Play,
  Power,
  RefreshCw,
  RotateCw,
  ShieldCheck,
} from 'lucide-react';
import { UpdateProgressBar } from './components/UpdateProgressBar';
import { UpdatePromptModal } from './components/UpdatePromptModal';
import {
  DEFAULT_UE5_SIZE_FALLBACK,
  formatUe5Bytes,
  formatUe5Eta,
  formatUe5InstallSource,
  formatUe5ProgressLabel,
  formatUe5Speed,
  formatUe5VersionTag,
  getDesktopUe5Api,
  resolveUe5PrimaryAction,
  resolveUe5ProgressPercent,
  shouldAutoLaunchUe5OnBoot,
  type Ue5RuntimeState,
} from './utils/desktopUe5Bridge';
import {
  getDesktopUpdater,
  isUpdateVisible,
  markBootHealthy,
  requestUpdatePanel,
  useUpdaterView,
} from './utils/desktopUpdater';
import {
  APP_VERSION,
  getDesktopBridge,
  LATEST_PORTABLE_ZIP_URL,
  LATEST_SETUP_DOWNLOAD_URL,
  REPO_RELEASES_URL,
} from './utils/launcherEnv';

export default function App() {
  const desktopBridge = useMemo(() => getDesktopBridge(), []);
  const ue5Api = useMemo(() => getDesktopUe5Api(), []);
  const updater = useMemo(() => getDesktopUpdater(), []);
  const updaterView = useUpdaterView();
  const isDesktop = Boolean(desktopBridge && ue5Api);

  const [ue5State, setUe5State] = useState<Ue5RuntimeState | null>(null);
  const [launchError, setLaunchError] = useState<string | null>(null);
  const [launcherFeedback, setLauncherFeedback] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [bootHealthyReported, setBootHealthyReported] = useState(false);
  const autoLaunchAttemptedRef = useRef(false);

  // Desktop lifecycle: confirm healthy boot with Electron rollback guard before auto-launch.
  useEffect(() => {
    if (!desktopBridge) return;
    let alive = true;
    void (async () => {
      try {
        await markBootHealthy();
      } finally {
        if (alive) setBootHealthyReported(true);
      }
    })();

    if (desktopBridge.isFullscreen) {
      void desktopBridge.isFullscreen().then((val) => {
        if (alive) setIsFullscreen(Boolean(val));
      });
    }
    const unsubFs = desktopBridge.onFullscreenChanged?.((val) => {
      setIsFullscreen(Boolean(val));
    });
    return () => {
      alive = false;
      unsubFs?.();
    };
  }, [desktopBridge]);

  // Subscribe to UE 5.9 runtime state from Electron main process.
  useEffect(() => {
    if (!ue5Api) return;
    let alive = true;
    void ue5Api
      .getState()
      .then((initial) => {
        if (alive && initial) setUe5State(initial);
      })
      .catch(() => {});
    const unsub = ue5Api.onState((next) => {
      if (alive) {
        setUe5State(next);
        if (next.stage !== 'error') setLaunchError(null);
      }
    });
    return () => {
      alive = false;
      unsub();
    };
  }, [ue5Api]);

  const handleLaunchUe5 = useCallback(async () => {
    if (!ue5Api) return;
    setLaunchError(null);
    try {
      const res = await ue5Api.launch();
      if (!res.ok) {
        setLaunchError(res.error || '启动虚幻 5 客户端失败，请检查文件完整性后重试。');
      }
    } catch (err) {
      setLaunchError(err instanceof Error ? err.message : '启动虚幻 5 客户端时发生未知错误。');
    }
  }, [ue5Api]);

  // Honor user's "auto-launch UE5 on startup" toggle safely once boot health IPC finishes.
  useEffect(() => {
    if (!isDesktop || !ue5State) return;
    const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
    const suppress = params?.get('noue5auto') === '1';
    if (
      shouldAutoLaunchUe5OnBoot(ue5State, autoLaunchAttemptedRef.current, {
        bootHealthyReported,
        suppressFromUrl: suppress,
      })
    ) {
      autoLaunchAttemptedRef.current = true;
      void handleLaunchUe5();
    }
  }, [isDesktop, ue5State, bootHealthyReported, handleLaunchUe5]);

  const primaryAction = resolveUe5PrimaryAction(ue5State);

  // Global keyboard shortcut: Enter launches ready client when no modal or control holds focus.
  useEffect(() => {
    if (!isDesktop) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Enter' || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
        return;
      }
      if (primaryAction !== 'launch') return;
      if (isUpdateVisible(updaterView.state)) return;
      const active = document.activeElement;
      if (
        active &&
        active !== document.body &&
        ['BUTTON', 'A', 'INPUT', 'SELECT', 'TEXTAREA'].includes(active.tagName)
      ) {
        return;
      }
      event.preventDefault();
      void handleLaunchUe5();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isDesktop, primaryAction, updaterView.state, handleLaunchUe5]);

  // Auto-clear transient "launcher is up-to-date" inline notice.
  useEffect(() => {
    if (!launcherFeedback) return;
    const timer = window.setTimeout(() => setLauncherFeedback(null), 5000);
    return () => window.clearTimeout(timer);
  }, [launcherFeedback]);

  const handleCheckUe5 = useCallback(() => {
    setLaunchError(null);
    void ue5Api?.check();
  }, [ue5Api]);

  const handleDownloadUe5 = useCallback(() => {
    setLaunchError(null);
    void ue5Api?.download();
  }, [ue5Api]);

  const handleCancelUe5 = useCallback(() => {
    void ue5Api?.cancel();
  }, [ue5Api]);

  const handleToggleAutoLaunch = useCallback(
    (enabled: boolean) => {
      void ue5Api?.setAutoLaunch(enabled);
    },
    [ue5Api]
  );

  const handleOpenFolder = useCallback(() => {
    void ue5Api?.openFolder();
  }, [ue5Api]);

  const handleOpenLogs = useCallback(() => {
    if (ue5Api?.openLogs) {
      void ue5Api.openLogs();
    } else {
      void ue5Api?.openFolder();
    }
  }, [ue5Api]);

  const handleToggleFullscreen = useCallback(() => {
    void desktopBridge?.toggleFullscreen?.();
  }, [desktopBridge]);

  const handleCheckLauncherUpdate = useCallback(async () => {
    if (!updater) return;
    const current = updaterView.state;
    if (current && (current.stage === 'available' || current.stage === 'ready' || current.stage === 'rollback')) {
      requestUpdatePanel();
      return;
    }
    setLauncherFeedback('正在检查启动器更新…');
    try {
      const next = await updater.check();
      if (next.stage === 'up-to-date') {
        setLauncherFeedback(`启动器已是最新 v${next.currentVersion || APP_VERSION}`);
      } else if (next.stage === 'idle') {
        setLauncherFeedback(`当前版本 v${next.currentVersion || APP_VERSION}`);
      } else {
        setLauncherFeedback(null);
      }
    } catch {
      setLauncherFeedback('启动器更新检查失败，请稍后重试。');
    }
  }, [updater, updaterView.state]);

  const stage = ue5State?.stage ?? 'checking';
  const percent = resolveUe5ProgressPercent(ue5State);
  const installedTag = formatUe5VersionTag(ue5State?.installedVersion);
  const remoteTag = formatUe5VersionTag(ue5State?.remoteVersion, `v${APP_VERSION}`);
  const sizeLabel =
    ue5State && ue5State.totalBytes > 0
      ? formatUe5Bytes(ue5State.totalBytes)
      : DEFAULT_UE5_SIZE_FALLBACK;
  const isTransferring = stage === 'downloading' || stage === 'verifying' || stage === 'extracting';
  const isIndeterminate = stage === 'verifying' || stage === 'extracting';
  const remainingBytes =
    ue5State && ue5State.totalBytes > ue5State.downloadedBytes
      ? ue5State.totalBytes - ue5State.downloadedBytes
      : 0;
  const canOpenFolder = Boolean(
    ue5State && (ue5State.isReady || ue5State.installDir || stage === 'running')
  );
  const errorText =
    launchError ||
    (stage === 'error'
      ? ue5State?.error?.trim() || '未能连接或启动虚幻 5 客户端，请检查网络或磁盘空间后重试。'
      : '');
  const updaterStage = updaterView.state?.stage;
  const launcherUpdateLabel =
    updaterStage === 'checking'
      ? '检查中…'
      : updaterStage === 'available'
        ? `启动器新版 v${updaterView.state?.latestVersion || ''}`
        : updaterStage === 'ready'
          ? '重启安装启动器'
          : '启动器更新';

  return (
    <div className="relative flex min-h-screen w-full flex-col justify-between overflow-x-hidden overflow-y-auto bg-[#0c0e0d] text-[#f2ead8] select-none">
      {/* Full-bleed RTX 4060 Millennium Dream UE5 backdrop (Lin Suqiu & wet terrazzo reflection on right third) */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-cover bg-[position:68%_center] bg-no-repeat opacity-80 sm:bg-center"
        style={{ backgroundImage: "url('./assets/ue5-hero.webp')" }}
      />
      {/* Desktop: left-side warm charcoal veil keeping right 55% corridor clear; Mobile: deeper vertical legibility scrim */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 hidden sm:block"
        style={{
          background:
            'linear-gradient(100deg, rgba(11, 13, 12, 0.95) 0%, rgba(13, 15, 14, 0.84) 39%, rgba(14, 17, 15, 0.36) 66%, rgba(12, 14, 13, 0.16) 100%), radial-gradient(ellipse 70% 75% at 75% 48%, rgba(226, 198, 138, 0.06) 0%, rgba(8, 10, 9, 0.52) 100%)',
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 sm:hidden"
        style={{
          background:
            'linear-gradient(180deg, rgba(11, 13, 12, 0.78) 0%, rgba(12, 14, 13, 0.88) 48%, rgba(11, 13, 12, 0.96) 100%)',
        }}
      />

      {/* Quiet Top Bar matching UE5 L_MainMenu */}
      <header className="relative z-10 flex flex-wrap items-center justify-between gap-3 px-6 pt-5 sm:px-14 sm:pt-7">
        <div className="flex items-center gap-3 text-[12px] tracking-[0.22em] text-[#d3cab6]/85">
          <span>一九九九 · 十一月廿七 · 幸福里四号楼</span>
        </div>

        <div className="flex items-center gap-2.5">
          <span className="font-mono-meter hidden text-[11px] tracking-[0.22em] text-[#bfb6a1]/75 md:inline">
            UNREAL ENGINE 5.9
          </span>
          {isDesktop && (
            <>
              <button
                type="button"
                onClick={handleToggleFullscreen}
                aria-label={isFullscreen ? '切换窗口模式' : '切换全屏模式'}
                title={isFullscreen ? '窗口模式 (F11)' : '全屏模式 (F11)'}
                className="flex h-8 w-8 cursor-pointer items-center justify-center border border-[#ebe4d4]/16 bg-[#121614]/70 text-[#cfc5ae] backdrop-blur-sm transition-colors hover:border-[#dfc284]/55 hover:text-[#f8f3e6]"
              >
                {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => desktopBridge?.quit()}
                aria-label="退出启动器"
                className="flex h-8 cursor-pointer items-center gap-1.5 border border-[#ebe4d4]/16 bg-[#121614]/70 px-3 text-[12px] tracking-[0.16em] text-[#cfc5ae] backdrop-blur-sm transition-colors hover:border-[#b84a3e]/60 hover:text-[#f8d0ca]"
              >
                <Power className="h-3.5 w-3.5" />
                <span>退出</span>
              </button>
            </>
          )}
        </div>
      </header>

      {/* Main Content */}
      <main className="relative z-10 mx-auto flex w-full max-w-[1260px] flex-1 items-center px-6 py-5 sm:px-14 sm:py-6">
        <div className="w-full max-w-[500px] space-y-5">
          {/* Millennium Dream KaiTi Title Lockup with Cinnabar Seal */}
          <div className="space-y-2.5">
            <div className="flex items-start gap-3">
              <h1 className="font-kaiti-cn text-[42px] leading-[1.08] font-normal tracking-[0.16em] text-[#f7f0e1] sm:text-[54px]">
                幸福里 404
              </h1>
              <span
                aria-hidden="true"
                className="font-seal-cn mt-1 inline-flex shrink-0 -rotate-3 flex-col items-center justify-center border border-[#a83c32]/70 bg-[#2b100d]/55 px-1.5 py-1 text-[13px] leading-[1.15] text-[#cf5548]"
              >
                <span>封</span>
                <span>存</span>
              </span>
            </div>

            <div className="space-y-1">
              <p className="font-kaiti-cn text-[16.5px] tracking-[0.34em] text-[#dfd6c2]/90">
                夜间抄表守则
              </p>
              <p className="text-[13px] tracking-[0.14em] text-[#d5c39a]/85">
                “照着木夹板上写的做，别自己拿主意。”
              </p>
            </div>

            <p className="pt-0.5 text-[13.5px] leading-[1.82] tracking-[0.04em] text-[#cdc5b2]/85">
              1999 年 11 月 27 日 00:05。雨夜封存待拆的幸福里 4 号楼空无一人，却处处留着刚有人住过的余温。拎起铁壳手电与老周的木夹板，走过泛黄墙皮与墨绿墙裙的长廊，查清每一户电表与 404 室的旧账。
            </p>
          </div>

          {/* Interactive Launcher Panel (Electron Desktop) OR Pure UE5 Download Panel (Public Web) */}
          {isDesktop ? (
            <section
              data-testid="ue5-launcher-panel"
              aria-label="虚幻 5 客户端启动器"
              className="space-y-4 border-t border-[#ebe4d4]/16 pt-5"
            >
              {/* Status summary line */}
              <div
                aria-live="polite"
                className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-[#d7ceb9]"
              >
                <span className="inline-flex items-center gap-2.5 tracking-[0.08em]">
                  <span
                    aria-hidden="true"
                    className={`h-3.5 w-[2px] shrink-0 ${
                      errorText
                        ? 'bg-[#c9574a]'
                        : stage === 'ready' || stage === 'running'
                          ? 'bg-[#dfc284]'
                          : 'bg-[#ebe4d4]/45'
                    }`}
                  />
                  <span>
                    {errorText
                      ? ue5State?.isReady
                        ? '网络检查异常 · 本地客户端仍可直接启动'
                        : '检测或安装遇到问题'
                      : formatUe5ProgressLabel(ue5State)}
                  </span>
                </span>
                <span className="font-mono-meter text-[11.5px] text-[#a9a18f]">
                  {installedTag
                    ? `${installedTag} · ${formatUe5InstallSource(ue5State?.installSource)}`
                    : `最新 ${remoteTag}`}
                </span>
              </div>

              {/* Release notes excerpt when an update is available */}
              {stage === 'update-available' && ue5State?.notes?.trim() && (
                <div className="border-l-2 border-[#dfc284]/55 bg-[#121614]/75 px-3.5 py-2.5 text-[12.5px] leading-6 text-[#d2cab7] backdrop-blur-sm">
                  {ue5State.notes.trim()}
                </div>
              )}

              {/* Error banner with direct diagnostic recovery actions */}
              {errorText && (
                <div
                  role="alert"
                  data-testid="ue5-error-banner"
                  className="space-y-1.5 border-l-2 border-[#c9574a] bg-[#21100e]/88 px-4 py-2.5 text-[12.5px] leading-5 text-[#f2c6be] backdrop-blur-sm"
                >
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#e06a5c]" aria-hidden="true" />
                    <span>{errorText}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-4 pl-6 text-[12px] text-[#e7b5ac]">
                    <button
                      type="button"
                      onClick={handleCheckUe5}
                      className="cursor-pointer underline decoration-[#e7b5ac]/45 underline-offset-4 transition-colors hover:text-[#fff1ee]"
                    >
                      重新检查
                    </button>
                    {canOpenFolder && (
                      <button
                        type="button"
                        onClick={handleOpenLogs}
                        className="cursor-pointer underline decoration-[#e7b5ac]/45 underline-offset-4 transition-colors hover:text-[#fff1ee]"
                      >
                        打开日志目录
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Download / Verify / Extract Progress */}
              {isTransferring && (
                <div className="space-y-3 border border-[#ebe4d4]/16 bg-[#121614]/85 p-4 backdrop-blur-sm">
                  <div className="flex items-center justify-between gap-2 text-[13px] text-[#f2ead8]">
                    <span className="inline-flex items-center gap-2 tracking-[0.08em]">
                      <RotateCw className="h-3.5 w-3.5 animate-spin text-[#dfc284]" aria-hidden="true" />
                      <span>
                        {stage === 'verifying'
                          ? '正在校验安装包 SHA-256…'
                          : stage === 'extracting'
                            ? '校验通过，正在解压安装…'
                            : '正在下载虚幻 5.9 独立客户端…'}
                      </span>
                      {stage === 'downloading' && ue5State?.resumed && (
                        <span className="border border-[#dfc284]/45 bg-[#dfc284]/10 px-1.5 py-0.5 text-[10px] tracking-[0.08em] text-[#efe0b8]">
                          断点续传
                        </span>
                      )}
                    </span>
                    <span className="font-mono-meter tabular-nums text-[#dfc284]">
                      {isIndeterminate ? '处理中' : `${percent}%`}
                    </span>
                  </div>

                  <div
                    className="h-[3px] w-full overflow-hidden bg-[#ebe4d4]/14"
                    role="progressbar"
                    aria-label="虚幻 5 客户端安装进度"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={isIndeterminate ? undefined : percent}
                  >
                    <div
                      className={
                        isIndeterminate
                          ? 'dream-indeterminate-bar h-full bg-[#dfc284]'
                          : 'h-full bg-[#dfc284] transition-[width] duration-200'
                      }
                      style={isIndeterminate ? undefined : { width: `${Math.max(2, percent)}%` }}
                    />
                  </div>

                  <div className="font-mono-meter flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[#b4ab97]">
                    <span>
                      {stage === 'verifying'
                        ? '正在核对 64 位 SHA-256 摘要，请稍候'
                        : stage === 'extracting'
                          ? '正在原子部署文件，请勿关闭启动器'
                          : `${formatUe5Bytes(ue5State?.downloadedBytes)} / ${sizeLabel} · ${formatUe5Speed(
                              ue5State?.bytesPerSec
                            )} · 剩余 ${formatUe5Eta(remainingBytes, ue5State?.bytesPerSec)}`}
                    </span>
                    {stage === 'downloading' && (
                      <button
                        type="button"
                        onClick={handleCancelUe5}
                        className="cursor-pointer text-[#e6a69c] underline-offset-4 hover:underline"
                      >
                        取消下载
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Running indicator */}
              {stage === 'running' && (
                <div className="flex items-center gap-3 border-l-2 border-[#dfc284] bg-[#141916]/85 px-4 py-3.5 text-[13.5px] tracking-[0.08em] text-[#f2ead8] backdrop-blur-sm">
                  <span className="h-2 w-2 animate-pulse rounded-full bg-[#dfc284]" aria-hidden="true" />
                  <span>《幸福里 404》正在运行中，退出游戏后将自动回到此界面。</span>
                </div>
              )}

              {/* Primary CTA row — installed players ALWAYS retain Launch button even on offline error */}
              {primaryAction !== 'busy' && (
                <div className="flex flex-wrap items-center gap-3">
                  {primaryAction === 'launch' || primaryAction === 'launching' ? (
                    <>
                      <button
                        type="button"
                        data-testid="ue5-launch-btn"
                        disabled={primaryAction === 'launching'}
                        onClick={handleLaunchUe5}
                        className="group inline-flex min-w-[230px] flex-1 cursor-pointer items-center justify-center gap-2.5 border border-[#dfc284]/75 bg-[#eee5d1] px-7 py-3.5 font-kaiti-cn text-[17px] font-semibold tracking-[0.26em] text-[#111412] transition-colors hover:bg-[#faf3e4] disabled:cursor-not-allowed disabled:opacity-70"
                      >
                        {primaryAction === 'launching' ? (
                          <RotateCw className="h-4 w-4 animate-spin" aria-hidden="true" />
                        ) : (
                          <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                        )}
                        <span>{primaryAction === 'launching' ? '正在进入…' : '进入幸福里 404'}</span>
                      </button>
                      {stage === 'error' && (
                        <button
                          type="button"
                          data-testid="ue5-retry-btn"
                          onClick={handleCheckUe5}
                          className="inline-flex cursor-pointer items-center justify-center gap-2 border border-[#ebe4d4]/22 bg-[#141816]/80 px-5 py-3.5 text-[13.5px] tracking-[0.14em] text-[#ebe4d4] backdrop-blur-sm transition-colors hover:border-[#dfc284]/60"
                        >
                          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>重试检查</span>
                        </button>
                      )}
                    </>
                  ) : primaryAction === 'update' ? (
                    <>
                      <button
                        type="button"
                        data-testid="ue5-update-btn"
                        onClick={handleDownloadUe5}
                        className="inline-flex min-w-[220px] flex-1 cursor-pointer items-center justify-center gap-2 border border-[#dfc284]/75 bg-[#eee5d1] px-6 py-3.5 font-kaiti-cn text-[16px] font-semibold tracking-[0.22em] text-[#111412] transition-colors hover:bg-[#faf3e4]"
                      >
                        <Download className="h-4 w-4" aria-hidden="true" />
                        <span>更新至 {remoteTag}</span>
                      </button>
                      <button
                        type="button"
                        data-testid="ue5-launch-installed-btn"
                        onClick={handleLaunchUe5}
                        className="inline-flex cursor-pointer items-center justify-center gap-2 border border-[#ebe4d4]/25 bg-[#141816]/80 px-5 py-3.5 text-[13.5px] tracking-[0.16em] text-[#ebe4d4] backdrop-blur-sm transition-colors hover:border-[#dfc284]/60"
                      >
                        <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                        <span>启动当前版</span>
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      data-testid="ue5-download-btn"
                      disabled={primaryAction === 'checking'}
                      onClick={handleDownloadUe5}
                      className="inline-flex min-w-[240px] flex-1 cursor-pointer items-center justify-center gap-2.5 border border-[#dfc284]/75 bg-[#eee5d1] px-7 py-3.5 font-kaiti-cn text-[16px] font-semibold tracking-[0.2em] text-[#111412] transition-colors hover:bg-[#faf3e4] disabled:cursor-not-allowed disabled:opacity-65"
                    >
                      {primaryAction === 'checking' ? (
                        <RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <Download className="h-4 w-4" aria-hidden="true" />
                      )}
                      <span>
                        {primaryAction === 'checking'
                          ? '正在检查版本…'
                          : stage === 'error'
                            ? `重试下载虚幻 5 版（${sizeLabel}）`
                            : `下载并安装虚幻 5 版（${sizeLabel}）`}
                      </span>
                    </button>
                  )}
                </div>
              )}

              {/* Quiet Secondary Controls */}
              <div className="space-y-2.5 pt-1 text-[12.5px] text-[#bfb6a1]">
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                  <label className="inline-flex cursor-pointer items-center gap-2 transition-colors hover:text-[#f2ead8]">
                    <input
                      type="checkbox"
                      checked={Boolean(ue5State?.autoLaunchUe5)}
                      onChange={(e) => handleToggleAutoLaunch(e.target.checked)}
                      className="h-3.5 w-3.5 cursor-pointer accent-[#dfc284]"
                    />
                    <span className="tracking-[0.06em]">下次启动自动直进游戏</span>
                  </label>

                  <div className="flex flex-wrap items-center gap-4">
                    <button
                      type="button"
                      onClick={handleCheckUe5}
                      className="inline-flex cursor-pointer items-center gap-1.5 transition-colors hover:text-[#f2ead8]"
                    >
                      <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>检查游戏更新</span>
                    </button>
                    {canOpenFolder && (
                      <>
                        <button
                          type="button"
                          onClick={handleOpenFolder}
                          className="inline-flex cursor-pointer items-center gap-1.5 transition-colors hover:text-[#f2ead8]"
                        >
                          <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>安装目录</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleOpenLogs}
                          className="inline-flex cursor-pointer items-center gap-1.5 transition-colors hover:text-[#f2ead8]"
                        >
                          <FileWarning className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>日志目录</span>
                        </button>
                      </>
                    )}
                    {updater && (
                      <button
                        type="button"
                        onClick={() => void handleCheckLauncherUpdate()}
                        className={`inline-flex cursor-pointer items-center gap-1.5 transition-colors ${
                          updaterStage === 'available' || updaterStage === 'ready'
                            ? 'text-[#dfc284] hover:text-[#f5e3b6]'
                            : 'hover:text-[#f2ead8]'
                        }`}
                      >
                        <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{launcherUpdateLabel}</span>
                      </button>
                    )}
                  </div>
                </div>

                {launcherFeedback && (
                  <p aria-live="polite" className="text-[12px] tracking-[0.06em] text-[#dfc284]/90">
                    {launcherFeedback}
                  </p>
                )}
              </div>
            </section>
          ) : (
            /* Public Web Download-Only Landing Page (UE5 Exclusive) */
            <section
              data-testid="web-download-panel"
              aria-label="Windows 客户端下载"
              className="space-y-4 border-t border-[#ebe4d4]/16 pt-5"
            >
              <div className="flex flex-wrap items-center gap-3">
                <a
                  href={LATEST_SETUP_DOWNLOAD_URL}
                  className="inline-flex min-w-[260px] flex-1 items-center justify-center gap-2 whitespace-nowrap border border-[#dfc284]/75 bg-[#eee5d1] px-5 py-3.5 font-kaiti-cn text-[15.5px] font-semibold tracking-[0.12em] text-[#111412] transition-colors hover:bg-[#faf3e4]"
                >
                  <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>下载 Windows 安装程序 (.exe)</span>
                </a>
                <a
                  href={LATEST_PORTABLE_ZIP_URL}
                  className="inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap border border-[#dfc284]/45 bg-[#141816]/80 px-4 py-3.5 text-[13.5px] tracking-[0.1em] text-[#f2ead8] backdrop-blur-sm transition-colors hover:border-[#dfc284]/80"
                >
                  <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>绿色免安装版 (.zip)</span>
                </a>
                <a
                  href={REPO_RELEASES_URL}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap border border-[#ebe4d4]/24 bg-[#141816]/75 px-4 py-3.5 text-[13.5px] tracking-[0.12em] text-[#f2ead8] backdrop-blur-sm transition-colors hover:border-[#dfc284]/60"
                >
                  <span>全部发行版</span>
                  <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                </a>
              </div>

              <div className="space-y-1.5 text-[12.5px] leading-6 tracking-[0.04em] text-[#bfb6a1]">
                <p>· 安装版（推荐）：运行安装向导创建桌面图标，内置自动更新与断点续传；绿色版解压后直接双击 Xingfuli404.exe 开玩（免装虚幻引擎、无 CMD 黑框）。</p>
                <p>· 推荐环境：Windows 10/11 64-bit · DirectX 12 · RTX 4060 或同级独显（8 GB 显存）。</p>
                <p>· 如遇 Windows SmartScreen 提示未知发布者，选择「更多信息 → 仍要运行」即可安装。</p>
              </div>
            </section>
          )}
        </div>
      </main>

      {/* Quiet Footer */}
      <footer className="relative z-10 flex flex-wrap items-center justify-between gap-3 px-6 pb-5 text-[11.5px] tracking-[0.14em] text-[#a9a18f]/85 sm:px-14 sm:pb-6">
        <span>供南字第 044 号 · v{APP_VERSION} · 虚幻引擎 5.9 唯一版</span>
        {isDesktop ? (
          <span className="font-mono-meter text-[#a9a18f]/75">
            [Enter] 进入游戏 · [F11] 全屏 · [F2] 局内千禧滤镜 · [C] 拍照
          </span>
        ) : (
          <span>历史旧版（Web / Godot）已封存于 GitHub Releases</span>
        )}
      </footer>

      <UpdatePromptModal />
      <UpdateProgressBar />
    </div>
  );
}
