import { useCallback, useEffect, useMemo } from 'react';
import {
  AlertTriangle,
  Download,
  ExternalLink,
  FileText,
  RefreshCw,
  RotateCw,
  X,
} from 'lucide-react';
import {
  formatMegabytes,
  formatUpdateDate,
  getDesktopUpdater,
  suppressAvailablePrompt,
  suppressErrorPrompt,
  suppressReadyPrompt,
  useUpdaterView,
} from '../utils/desktopUpdater';

/**
 * 更新弹窗：
 * - available / ready / error / restarting 才显示；下载中交给右下角浮条，绝不遮挡游戏。
 * - 强制更新（manifest.mandatory 或当前版本 < minVersion）禁用 Esc / 点遮罩 / 右上角关闭。
 * - 关闭 available / ready 后仍可通过标题页徽标与设置面板重新进入“重启并安装”。
 */
export const UpdatePromptModal: React.FC = () => {
  const updater = useMemo(() => getDesktopUpdater(), []);
  const view = useUpdaterView();
  const state = view.state;
  const stage = state?.stage;
  const versionKey =
    state?.rollbackVersion && (state.stage === 'ready' || state.stage === 'error')
      ? state.rollbackVersion
      : state?.latestVersion || '';

  const suppressed =
    (stage === 'available' &&
      view.suppressAvailableFor !== null &&
      view.suppressAvailableFor === versionKey) ||
    (stage === 'ready' &&
      view.suppressReadyFor !== null &&
      view.suppressReadyFor === versionKey) ||
    (stage === 'error' &&
      view.suppressErrorFor !== null &&
      view.suppressErrorFor === versionKey);

  const visible =
    Boolean(updater) &&
    Boolean(state) &&
    !suppressed &&
    (stage === 'available' ||
      stage === 'ready' ||
      stage === 'restarting' ||
      stage === 'rollback' ||
      stage === 'error');
  const mandatory =
    Boolean(state?.mandatory) && (stage === 'available' || stage === 'ready');

  const closePrompt = useCallback(() => {
    if (!state || state.stage === 'restarting') return;
    if (state.mandatory && (state.stage === 'available' || state.stage === 'ready')) return;
    if (state.stage === 'available') suppressAvailablePrompt(state.latestVersion);
    else if (state.stage === 'ready') {
      suppressReadyPrompt(state.rollbackVersion || state.latestVersion);
    } else if (state.stage === 'rollback') {
      void updater?.dismiss();
    } else if (state.stage === 'error') suppressErrorPrompt(state.rollbackVersion || state.latestVersion);
  }, [state, updater]);

  useEffect(() => {
    if (!visible) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      // 弹窗在最上层：无论能否关闭都拦住 Esc，避免连带关闭设置面板或触发暂停菜单。
      event.preventDefault();
      event.stopImmediatePropagation();
      if (mandatory || stage === 'restarting') return;
      closePrompt();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [visible, mandatory, stage, closePrompt]);

  if (!visible || !state || !updater) return null;

  const versionLabel = state.latestVersion ? `v${state.latestVersion}` : '新版本';
  const sizeLabel = formatMegabytes(state.packageBytes || state.totalBytes || state.receivedBytes);
  const publishedAt = formatUpdateDate(state.pubDate);
  const rollbackTitle = state.rollbackVersion ? `v${state.rollbackVersion}` : '上一版本';
  const title =
    stage === 'available'
      ? `发现新版本 ${versionLabel}`
      : stage === 'ready'
        ? state.rollbackVersion
          ? '回滚包已下载完成'
          : '更新已下载完成'
        : stage === 'rollback'
          ? '新版本启动异常'
          : stage === 'error'
            ? state.rollbackVersion
              ? '回滚遇到问题'
              : '更新遇到问题'
            : state.rollbackVersion
              ? '正在回滚…'
              : '正在重启完成更新…';

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-[#020504]/88 p-4 backdrop-blur-[2px] sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="update-modal-title"
      data-testid="update-modal"
      onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        if (mandatory || stage === 'restarting') return;
        closePrompt();
      }}
    >
      <div
        className="w-full max-w-[560px] border border-[#588060]/50 bg-[#0a130e] text-[#e6e1cc] shadow-[0_28px_80px_rgba(0,0,0,0.92)]"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between border-b border-[#588060]/30 px-6 py-3.5">
          <div>
            <div className="font-mono-meter text-[11px] tracking-[0.2em] text-[#8ba087]">
              幸福里 404 · 客户端更新
            </div>
            <h2
              id="update-modal-title"
              className="font-serif-cn mt-0.5 flex flex-wrap items-center gap-2 text-lg font-bold tracking-[0.16em] text-[#f3ecd2]"
            >
              {stage === 'error' ? (
                <AlertTriangle className="h-4 w-4 shrink-0 text-[#d94136]" aria-hidden="true" />
              ) : stage === 'restarting' ? (
                <RotateCw className="h-4 w-4 shrink-0 animate-spin text-[#e2b857]" aria-hidden="true" />
              ) : (
                <Download className="h-4 w-4 shrink-0 text-[#e2b857]" aria-hidden="true" />
              )}
              <span>{title}</span>
              {mandatory && (
                <span className="border border-[#d94136]/60 bg-[#3a100d] px-2 py-0.5 text-[10px] font-semibold tracking-[0.16em] text-[#ffb9ad]">
                  强制更新
                </span>
              )}
            </h2>
          </div>
          {!mandatory && stage !== 'restarting' && (
            <button
              type="button"
              onClick={closePrompt}
              aria-label="关闭更新提示"
              data-testid="update-close-btn"
              className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center border border-[#588060]/35 bg-[#0f1c14] text-[#9fb29a] transition-colors hover:border-[#e2b857]/60 hover:text-[#f5edd4]"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="space-y-3.5 px-6 py-4">
          {stage !== 'error' && stage !== 'restarting' && stage !== 'rollback' && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="text-[#c9d2bf]">
                {state.currentVersion ? `当前 v${state.currentVersion}` : '当前版本'}
                {stage === 'ready' && state.rollbackVersion
                  ? ` → 回滚包 v${state.rollbackVersion}`
                  : state.latestVersion
                    ? ` → 最新 v${state.latestVersion}`
                    : ''}
              </span>
              <span className="font-mono-meter text-xs text-[#9aa98f]">
                安装包 {sizeLabel}
                {publishedAt ? ` · 发布于 ${publishedAt}` : ''}
              </span>
            </div>
          )}

          {stage === 'available' && (
            <>
              {state.message && (
                <div className="border border-[#d94136]/40 bg-[#1d0b09] px-3 py-2 text-[12px] leading-6 text-[#e7b6ad]">
                  {state.message}
                </div>
              )}
              {state.notes && (
                <div>
                  <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold tracking-[0.18em] text-[#e2b857]">
                    <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                    更新说明
                  </div>
                  <div className="max-h-44 overflow-y-auto whitespace-pre-line border border-[#588060]/25 bg-[#07100b] px-3 py-2 text-[12px] leading-6 text-[#b9c6b0]">
                    {state.notes}
                  </div>
                </div>
              )}
              <p className="text-[11px] leading-5 text-[#8fa08a]">
                下载会在后台进行，右下角浮条显示进度与速度，游戏可以继续玩。
              </p>
            </>
          )}

          {stage === 'rollback' && (
            <>
              <div className="border border-[#d94136]/40 bg-[#1d0b09] px-3 py-2.5 text-[12px] leading-6 text-[#e7b6ad]">
                {state.message ||
                  `新版本 v${state.latestVersion || ''} 连续启动失败，可回滚到 ${rollbackTitle}。`}
              </div>
              <p className="text-[11px] leading-5 text-[#b79a8f]">
                回滚会重新安装 {rollbackTitle} 的完整安装包（{sizeLabel}），
                完成后自动重新打开游戏。回滚后会自动跳过问题版本，等下一版再更新。
              </p>
            </>
          )}

          {stage === 'ready' && (
            <>
              {state.message && (
                <div className="border border-[#588060]/30 bg-[#0d1a12] px-3 py-2 text-[12px] text-[#bcd0b4]">
                  {state.message}
                </div>
              )}
              {state.notes && (
                <div>
                  <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold tracking-[0.18em] text-[#e2b857]">
                    <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                    更新说明
                  </div>
                  <div className="max-h-40 overflow-y-auto whitespace-pre-line border border-[#588060]/25 bg-[#07100b] px-3 py-2 text-[12px] leading-6 text-[#b9c6b0]">
                    {state.notes}
                  </div>
                </div>
              )}
              <p className="text-[11px] leading-5 text-[#8fa08a]">
                {state.rollbackVersion
                  ? `点“重启并回滚”会重新安装 ${rollbackTitle}，完成后自动重新打开游戏。`
                  : '重启后会自动安装并重新打开游戏。关掉提示也没关系，标题页与设置面板仍可重新进入。'}
              </p>
            </>
          )}

          {stage === 'error' && (
            <>
              <div className="border border-[#d94136]/35 bg-[#1d0b09] px-3 py-2.5 text-[12px] leading-6 text-[#e7b6ad]">
                {state.message || '更新未能完成，请稍后重试。'}
              </div>
              {state.failureCount ? (
                <p className="text-[11px] leading-5 text-[#b79a8f]">
                  已失败 {state.failureCount} 次。
                  {state.manualReinstall
                    ? '建议关闭游戏后，从官网重新下载最新安装包覆盖安装。'
                    : '可重新检查更新后重试；如果仍然失败，再手动重新下载安装包。'}
                </p>
              ) : state.lastCheckError ? (
                <p className="text-[11px] leading-5 text-[#b79a8f]">
                  上次检查失败：{state.lastCheckError}
                </p>
              ) : null}
            </>
          )}

          {stage === 'restarting' && (
            <p className="text-sm leading-6 text-[#b9c6b0]">
              {state.message || '正在退出游戏并完成安装，完成后会自动重新打开。'}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#588060]/30 bg-[#070e0a] px-6 py-3.5">
          <div className="flex flex-wrap items-center gap-2">
            {stage === 'error' && (
              <>
                <button
                  type="button"
                  onClick={() => void updater.openLog()}
                  data-testid="update-open-log-btn"
                  className="cursor-pointer border border-[#588060]/35 px-3 py-2 text-[11px] text-[#9fb19b] transition-colors hover:border-[#e2b857]/60 hover:text-[#eee6cc]"
                >
                  查看更新日志
                </button>
                {state.releaseUrl && (
                  <button
                    type="button"
                    onClick={() => void updater.openRelease()}
                    data-testid="update-open-release-btn"
                    className="flex cursor-pointer items-center gap-1.5 border border-[#588060]/35 px-3 py-2 text-[11px] text-[#9fb19b] transition-colors hover:border-[#e2b857]/60 hover:text-[#eee6cc]"
                  >
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    浏览器下载
                  </button>
                )}
              </>
            )}
          </div>

          <div className="ml-auto flex flex-wrap items-center gap-2">
            {stage === 'available' && (
              <>
                {!mandatory && (
                  <button
                    type="button"
                    onClick={closePrompt}
                    data-testid="update-later-btn"
                    className="cursor-pointer border border-[#588060]/35 px-3.5 py-2 text-xs text-[#9fb19b] transition-colors hover:border-[#e2b857]/60 hover:text-[#eee6cc]"
                  >
                    稍后再说
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void updater.download()}
                  data-testid="update-download-btn"
                  className="cursor-pointer border border-[#d94136] bg-[#9c241e]/88 px-5 py-2 text-xs font-semibold tracking-[0.18em] text-[#fff4ea] transition-colors hover:bg-[#b82c25]"
                >
                  立即更新
                </button>
              </>
            )}

            {stage === 'rollback' && (
              <>
                <button
                  type="button"
                  onClick={closePrompt}
                  data-testid="update-rollback-later-btn"
                  className="cursor-pointer border border-[#588060]/35 px-3.5 py-2 text-xs text-[#9fb19b] transition-colors hover:border-[#e2b857]/60 hover:text-[#eee6cc]"
                >
                  暂不回滚
                </button>
                <button
                  type="button"
                  onClick={() => void updater.rollback()}
                  data-testid="update-rollback-btn"
                  className="cursor-pointer border border-[#d94136] bg-[#9c241e]/88 px-5 py-2 text-xs font-semibold tracking-[0.18em] text-[#fff4ea] transition-colors hover:bg-[#b82c25]"
                >
                  回滚到 {rollbackTitle}
                </button>
              </>
            )}

            {stage === 'ready' && (
              <>
                {!mandatory && (
                  <button
                    type="button"
                    onClick={closePrompt}
                    data-testid="update-later-btn"
                    className="cursor-pointer border border-[#588060]/35 px-3.5 py-2 text-xs text-[#9fb19b] transition-colors hover:border-[#e2b857]/60 hover:text-[#eee6cc]"
                  >
                    稍后
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void updater.apply()}
                  data-testid={state.rollbackVersion ? 'update-rollback-apply-btn' : 'update-apply-btn'}
                  className="cursor-pointer border border-[#d94136] bg-[#9c241e]/88 px-5 py-2 text-xs font-semibold tracking-[0.18em] text-[#fff4ea] transition-colors hover:bg-[#b82c25]"
                >
                  {state.rollbackVersion ? '重启并回滚' : '重启并安装'}
                </button>
              </>
            )}

            {stage === 'error' && (
              <>
                <button
                  type="button"
                  onClick={closePrompt}
                  className="cursor-pointer border border-[#588060]/35 px-3.5 py-2 text-xs text-[#9fb19b] transition-colors hover:border-[#e2b857]/60 hover:text-[#eee6cc]"
                >
                  关闭
                </button>
                {state.rollbackVersion ? (
                  <button
                    type="button"
                    onClick={() => void updater.rollback()}
                    data-testid="update-rollback-retry-btn"
                    className="flex cursor-pointer items-center gap-1.5 border border-[#e2b857]/60 bg-[#1a1608] px-4 py-2 text-xs font-semibold tracking-[0.16em] text-[#f0dfae] transition-colors hover:bg-[#26200c]"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    重新下载回滚包
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void updater.check()}
                    data-testid="update-retry-check-btn"
                    className="flex cursor-pointer items-center gap-1.5 border border-[#e2b857]/60 bg-[#1a1608] px-4 py-2 text-xs font-semibold tracking-[0.16em] text-[#f0dfae] transition-colors hover:bg-[#26200c]"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    重新检测
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
