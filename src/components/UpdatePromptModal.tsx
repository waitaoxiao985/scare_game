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
 * 启动器更新弹窗（千禧梦楷体风格）：
 * - available / ready / error / rollback / restarting 才显示；下载中交给右下角浮条。
 * - 强制更新（manifest.mandatory 或当前版本 < minVersion）禁用 Esc / 点遮罩 / 右上角关闭。
 * - 关闭 available / ready 后仍可通过启动器底部「启动器更新」重新进入。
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
    } else if (state.stage === 'error') {
      suppressErrorPrompt(state.rollbackVersion || state.latestVersion);
    }
  }, [state, updater]);

  useEffect(() => {
    if (!visible) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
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
      ? `发现启动器新版 ${versionLabel}`
      : stage === 'ready'
        ? state.rollbackVersion
          ? '回滚安装包已就绪'
          : '启动器更新已下载完成'
        : stage === 'rollback'
          ? '新版本启动异常'
          : stage === 'error'
            ? state.rollbackVersion
              ? '回滚遇到问题'
              : '更新遇到问题'
            : state.rollbackVersion
              ? '正在重启完成回滚…'
              : '正在重启完成更新…';

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-[#080a09]/85 p-4 backdrop-blur-[3px] sm:p-6"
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
        className="w-full max-w-[540px] border border-[#ebe4d4]/20 bg-[#121513] text-[#f2ead8] shadow-[0_28px_80px_rgba(0,0,0,0.88)]"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between border-b border-[#ebe4d4]/14 px-6 py-4">
          <div className="border-l-2 border-[#dfc284]/75 pl-3">
            <div className="font-mono-meter text-[11px] tracking-[0.2em] text-[#a79f8d]">
              幸福里 404 · 启动器更新
            </div>
            <h2
              id="update-modal-title"
              className="font-serif-cn mt-0.5 flex flex-wrap items-center gap-2 text-[19px] font-normal tracking-[0.14em] text-[#f6efe0]"
            >
              {stage === 'error' ? (
                <AlertTriangle className="h-4 w-4 shrink-0 text-[#d86b5e]" aria-hidden="true" />
              ) : stage === 'restarting' ? (
                <RotateCw className="h-4 w-4 shrink-0 animate-spin text-[#dfc284]" aria-hidden="true" />
              ) : (
                <Download className="h-4 w-4 shrink-0 text-[#dfc284]" aria-hidden="true" />
              )}
              <span>{title}</span>
              {mandatory && (
                <span className="border border-[#b84a3e]/60 bg-[#2a1210] px-2 py-0.5 text-[10px] tracking-[0.14em] text-[#f2bfb8]">
                  必选更新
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
              className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center border border-[#ebe4d4]/16 bg-[#171b18] text-[#bfb6a1] transition-colors hover:border-[#dfc284]/60 hover:text-[#f2ead8]"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="space-y-4 px-6 py-5">
          {stage !== 'error' && stage !== 'restarting' && stage !== 'rollback' && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-[13.5px]">
              <span className="text-[#dfd7c5]">
                {state.currentVersion ? `当前 v${state.currentVersion}` : '当前版本'}
                {stage === 'ready' && state.rollbackVersion
                  ? ` → 回滚至 v${state.rollbackVersion}`
                  : state.latestVersion
                    ? ` → 最新 v${state.latestVersion}`
                    : ''}
              </span>
              <span className="font-mono-meter text-[12px] text-[#a79f8d]">
                安装包 {sizeLabel}
                {publishedAt ? ` · ${publishedAt}` : ''}
              </span>
            </div>
          )}

          {stage === 'available' && (
            <>
              {state.message && (
                <div className="border-l-2 border-[#b84a3e] bg-[#21110f] px-3.5 py-2.5 text-[12.5px] leading-6 text-[#f0c7c0]">
                  {state.message}
                </div>
              )}
              {state.notes && (
                <div>
                  <div className="mb-1.5 flex items-center gap-1.5 text-[12px] tracking-[0.16em] text-[#dfc284]">
                    <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>更新说明</span>
                  </div>
                  <div className="max-h-44 overflow-y-auto whitespace-pre-line border border-[#ebe4d4]/14 bg-[#0d100e] px-3.5 py-2.5 text-[12.5px] leading-6 text-[#d2cab7]">
                    {state.notes}
                  </div>
                </div>
              )}
              <p className="text-[12px] leading-5 text-[#a79f8d]">
                下载在后台进行，右下角浮条会实时显示进度与速度，下载期间可继续留在启动器界面。
              </p>
            </>
          )}

          {stage === 'rollback' && (
            <>
              <div className="border-l-2 border-[#b84a3e] bg-[#21110f] px-3.5 py-2.5 text-[12.5px] leading-6 text-[#f0c7c0]">
                {state.message ||
                  `新版本 v${state.latestVersion || ''} 连续启动失败，可回滚到 ${rollbackTitle}。`}
              </div>
              <p className="text-[12px] leading-5 text-[#bfb6a1]">
                回滚会重新安装 {rollbackTitle} 的完整安装包（{sizeLabel}），完成后自动重新打开启动器并跳过问题版本。
              </p>
            </>
          )}

          {stage === 'ready' && (
            <>
              {state.message && (
                <div className="border-l-2 border-[#dfc284]/65 bg-[#181c19] px-3.5 py-2.5 text-[12.5px] text-[#e6dec9]">
                  {state.message}
                </div>
              )}
              {state.notes && (
                <div>
                  <div className="mb-1.5 flex items-center gap-1.5 text-[12px] tracking-[0.16em] text-[#dfc284]">
                    <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>更新说明</span>
                  </div>
                  <div className="max-h-40 overflow-y-auto whitespace-pre-line border border-[#ebe4d4]/14 bg-[#0d100e] px-3.5 py-2.5 text-[12.5px] leading-6 text-[#d2cab7]">
                    {state.notes}
                  </div>
                </div>
              )}
              <p className="text-[12px] leading-5 text-[#a79f8d]">
                {state.rollbackVersion
                  ? `点击「重启并回滚」将重新安装 ${rollbackTitle}，完成后自动重新打开启动器。`
                  : '重启后会自动覆盖安装并重新打开启动器；关闭提示后仍可通过底部「启动器更新」随时重新打开。'}
              </p>
            </>
          )}

          {stage === 'error' && (
            <>
              <div className="border-l-2 border-[#b84a3e] bg-[#21110f] px-3.5 py-2.5 text-[12.5px] leading-6 text-[#f0c7c0]">
                {state.message || '更新未能完成，请稍后重试。'}
              </div>
              {state.failureCount ? (
                <p className="text-[12px] leading-5 text-[#bfb6a1]">
                  已连续失败 {state.failureCount} 次。
                  {state.manualReinstall
                    ? '建议关闭启动器后，从官网重新下载最新安装包覆盖安装。'
                    : '可重新检测后重试；若仍失败，可通过浏览器下载最新安装包。'}
                </p>
              ) : state.lastCheckError ? (
                <p className="text-[12px] leading-5 text-[#bfb6a1]">
                  上次检查失败：{state.lastCheckError}
                </p>
              ) : null}
            </>
          )}

          {stage === 'restarting' && (
            <p className="text-[14px] leading-6 text-[#d8d0be]">
              {state.message || '正在退出启动器并完成静默安装，完成后将自动重新打开。'}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#ebe4d4]/14 bg-[#0d100e] px-6 py-3.5">
          <div className="flex flex-wrap items-center gap-2">
            {stage === 'error' && (
              <>
                <button
                  type="button"
                  onClick={() => void updater.openLog()}
                  data-testid="update-open-log-btn"
                  className="cursor-pointer border border-[#ebe4d4]/18 px-3 py-2 text-[12px] text-[#bfb6a1] transition-colors hover:border-[#dfc284]/60 hover:text-[#f2ead8]"
                >
                  查看更新日志
                </button>
                {state.releaseUrl && (
                  <button
                    type="button"
                    onClick={() => void updater.openRelease()}
                    data-testid="update-open-release-btn"
                    className="flex cursor-pointer items-center gap-1.5 border border-[#ebe4d4]/18 px-3 py-2 text-[12px] text-[#bfb6a1] transition-colors hover:border-[#dfc284]/60 hover:text-[#f2ead8]"
                  >
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>浏览器下载</span>
                  </button>
                )}
              </>
            )}
          </div>

          <div className="ml-auto flex flex-wrap items-center gap-2.5">
            {stage === 'available' && (
              <>
                {!mandatory && (
                  <button
                    type="button"
                    onClick={closePrompt}
                    data-testid="update-later-btn"
                    className="cursor-pointer border border-[#ebe4d4]/18 px-4 py-2 text-[12.5px] text-[#bfb6a1] transition-colors hover:border-[#dfc284]/60 hover:text-[#f2ead8]"
                  >
                    稍后再说
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void updater.download()}
                  data-testid="update-download-btn"
                  className="cursor-pointer border border-[#dfc284]/75 bg-[#ebe2cc] px-5 py-2 text-[13px] font-semibold tracking-[0.16em] text-[#111412] transition-colors hover:bg-[#f7f0df]"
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
                  className="cursor-pointer border border-[#ebe4d4]/18 px-4 py-2 text-[12.5px] text-[#bfb6a1] transition-colors hover:border-[#dfc284]/60 hover:text-[#f2ead8]"
                >
                  暂不回滚
                </button>
                <button
                  type="button"
                  onClick={() => void updater.rollback()}
                  data-testid="update-rollback-btn"
                  className="cursor-pointer border border-[#b84a3e] bg-[#8f2e26] px-5 py-2 text-[13px] font-semibold tracking-[0.16em] text-[#fbf3ea] transition-colors hover:bg-[#a6372e]"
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
                    className="cursor-pointer border border-[#ebe4d4]/18 px-4 py-2 text-[12.5px] text-[#bfb6a1] transition-colors hover:border-[#dfc284]/60 hover:text-[#f2ead8]"
                  >
                    稍后
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void updater.apply()}
                  data-testid={state.rollbackVersion ? 'update-rollback-apply-btn' : 'update-apply-btn'}
                  className="cursor-pointer border border-[#dfc284]/75 bg-[#ebe2cc] px-5 py-2 text-[13px] font-semibold tracking-[0.16em] text-[#111412] transition-colors hover:bg-[#f7f0df]"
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
                  className="cursor-pointer border border-[#ebe4d4]/18 px-4 py-2 text-[12.5px] text-[#bfb6a1] transition-colors hover:border-[#dfc284]/60 hover:text-[#f2ead8]"
                >
                  关闭
                </button>
                {state.rollbackVersion ? (
                  <button
                    type="button"
                    onClick={() => void updater.rollback()}
                    data-testid="update-rollback-retry-btn"
                    className="flex cursor-pointer items-center gap-1.5 border border-[#dfc284]/60 bg-[#1c1a13] px-4 py-2 text-[12.5px] tracking-[0.12em] text-[#efe0b8] transition-colors hover:bg-[#272319]"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>重新下载回滚包</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void updater.check()}
                    data-testid="update-retry-check-btn"
                    className="flex cursor-pointer items-center gap-1.5 border border-[#dfc284]/60 bg-[#1c1a13] px-4 py-2 text-[12.5px] tracking-[0.12em] text-[#efe0b8] transition-colors hover:bg-[#272319]"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>重新检测</span>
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
