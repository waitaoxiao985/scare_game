import {
  AlertTriangle,
  Download,
  ExternalLink,
  FileText,
  RefreshCw,
  RotateCw,
} from 'lucide-react';
import {
  formatMegabytes,
  formatUpdateDate,
  formatUpdateTime,
  getDesktopUpdater,
  suppressAvailablePrompt,
  useUpdaterView,
} from '../utils/desktopUpdater';

/**
 * 设置面板里的“客户端更新”：
 * 当前版本、上次检查时间与结果、手动检查、下载/取消、就绪后重启安装、
 * 安装失败摘要与手动重装入口。网页版不存在桌面桥时不渲染。
 */
export const UpdateSettingsSection: React.FC = () => {
  const { state } = useUpdaterView();
  const updater = getDesktopUpdater();
  if (!updater) return null;

  const stage = state?.stage || 'idle';
  const busy = stage === 'checking' || stage === 'downloading' || stage === 'restarting';
  const checkDisabled = busy || stage === 'ready';
  const rollback = Boolean(state?.rollbackVersion);
  const progress =
    typeof state?.progress === 'number' && Number.isFinite(state.progress)
      ? Math.max(0, Math.min(1, state.progress))
      : 0;
  const percent = Math.round(progress * 100);
  const lastCheckText = state?.lastCheckAt
    ? `${formatUpdateTime(state.lastCheckAt)} · ${
        state.lastCheckError ? `失败（${state.lastCheckError}）` : '成功'
      }`
    : '尚未检查';

  return (
    <section className="space-y-2.5" data-testid="settings-update-section">
      <div className="flex items-center gap-2 border-b border-[#588060]/20 pb-1.5 text-xs font-semibold tracking-[0.2em] text-[#e2b857]">
        <RefreshCw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>客户端更新</span>
        {state?.mandatory && (stage === 'available' || stage === 'ready') && (
          <span className="border border-[#d94136]/60 bg-[#3a100d] px-1.5 py-0.5 text-[9px] font-semibold tracking-[0.14em] text-[#ffb9ad]">
            强制更新
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <div className="min-w-0">
          <span className="font-medium text-[#ede6ce]">
            当前版本 {state?.currentVersion ? `v${state.currentVersion}` : '—'}
          </span>
          <p className="mt-0.5 text-[11px] leading-5 text-[#7c9078]" data-testid="update-last-check">
            上次检查：{lastCheckText}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void updater.check()}
          disabled={checkDisabled}
          data-testid="settings-update-check-btn"
          className="flex shrink-0 cursor-pointer items-center gap-1.5 border border-[#588060]/40 bg-[#0f1c14] px-3 py-1.5 text-[11px] text-[#d5dec9] transition-colors hover:border-[#e2b857]/70 disabled:cursor-not-allowed disabled:opacity-45"
        >
          {stage === 'checking' ? (
            <RotateCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          {stage === 'checking' ? '检查中…' : '立即检查'}
        </button>
      </div>

      {stage === 'available' && (
        <div className="space-y-2 border border-[#e2b857]/35 bg-[#151307] px-3 py-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm text-[#f0e6c8]">
              发现新版本 {state?.latestVersion ? `v${state.latestVersion}` : ''}
            </span>
            <span className="font-mono-meter text-[10px] text-[#a89a72]">
              安装包 {formatMegabytes(state?.packageBytes || state?.totalBytes)}
              {formatUpdateDate(state?.pubDate) ? ` · 发布于 ${formatUpdateDate(state?.pubDate)}` : ''}
            </span>
          </div>
          {state?.message && (
            <div className="border border-[#d94136]/35 bg-[#1d0b09] px-2.5 py-1.5 text-[11px] leading-5 text-[#e7b6ad]">
              {state.message}
            </div>
          )}
          {state?.notes && (
            <div className="max-h-28 overflow-y-auto whitespace-pre-line border border-[#588060]/20 bg-[#0a0f08] px-2.5 py-1.5 text-[11px] leading-5 text-[#aebba4]">
              {state.notes}
            </div>
          )}
          <button
            type="button"
            onClick={() => void updater.download()}
            data-testid="settings-update-download-btn"
            className="cursor-pointer border border-[#d94136] bg-[#9c241e]/88 px-4 py-1.5 text-[11px] font-semibold tracking-[0.14em] text-[#fff4ea] transition-colors hover:bg-[#b82c25]"
          >
            立即后台下载
          </button>
        </div>
      )}

      {stage === 'downloading' && (
        <div className="space-y-2 border border-[#588060]/35 bg-[#0b160e] px-3 py-2.5">
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="text-[#c9d2bf]">
              {state?.message && state.message.includes('校验')
                ? '正在校验本机安装包…'
                : rollback
                  ? `正在下载回滚包 v${state?.rollbackVersion || ''}`
                  : state?.differential
                    ? '差量下载中'
                    : '后台下载中'}
            </span>
            <span className="font-mono-meter tabular-nums text-[#e2b857]">{percent}%</span>
          </div>
          <div className="h-1.5 overflow-hidden bg-[#1b2a20]">
            <div className="h-full bg-[#d94136]" style={{ width: `${percent}%` }} />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono-meter text-[10px] text-[#93a38c]">
              {formatMegabytes(state?.receivedBytes)}
              {state?.totalBytes ? ` / ${formatMegabytes(state.totalBytes)}` : ''} · 可继续游戏
            </span>
            {!state?.mandatory && (
              <button
                type="button"
                onClick={() => {
                  suppressAvailablePrompt(state?.latestVersion);
                  void updater.cancel();
                }}
                data-testid="settings-update-cancel-btn"
                className="cursor-pointer border border-[#588060]/35 px-2.5 py-1 text-[10px] text-[#9fb19b] transition-colors hover:border-[#e2b857]/60 hover:text-[#eee6cc]"
              >
                取消下载
              </button>
            )}
          </div>
        </div>
      )}

      {stage === 'rollback' && (
        <div className="space-y-2 border border-[#d94136]/40 bg-[#1d0b09] px-3 py-2.5">
          <div className="flex items-start gap-2 text-[11px] leading-5 text-[#e7b6ad]">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>
              {state?.message ||
                '更新后连续启动异常，可以回滚到上一个稳定版本；回滚会重新下载上一版安装包。'}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void updater.rollback()}
              data-testid="settings-update-rollback-btn"
              className="cursor-pointer border border-[#d94136] bg-[#9c241e]/88 px-4 py-1.5 text-[11px] font-semibold tracking-[0.14em] text-[#fff4ea] transition-colors hover:bg-[#b82c25]"
            >
              回滚到 {state?.rollbackVersion ? `v${state.rollbackVersion}` : '上一版本'}
            </button>
            <button
              type="button"
              onClick={() => void updater.dismiss()}
              data-testid="settings-update-rollback-later-btn"
              className="cursor-pointer border border-[#588060]/35 px-3 py-1.5 text-[10px] text-[#9fb19b] transition-colors hover:border-[#e2b857]/60 hover:text-[#eee6cc]"
            >
              暂不回滚
            </button>
          </div>
        </div>
      )}

      {stage === 'ready' && (
        <div className="space-y-2 border border-[#588060]/40 bg-[#0e1c13] px-3 py-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm text-[#e8e1c8]">
              {rollback ? '回滚包已就绪' : '更新已就绪'}{' '}
              {rollback
                ? state?.rollbackVersion
                  ? `v${state.rollbackVersion}`
                  : ''
                : state?.latestVersion
                  ? `v${state.latestVersion}`
                  : ''}
            </span>
            {state?.message && (
              <span className="text-[10px] text-[#93a38c]">{state.message}</span>
            )}
          </div>
          {state?.notes && (
            <details className="text-[11px] text-[#aebba4]">
              <summary className="cursor-pointer select-none text-[#93a38c]">查看更新说明</summary>
              <div className="mt-1 max-h-28 overflow-y-auto whitespace-pre-line border border-[#588060]/20 bg-[#07100b] px-2.5 py-1.5 leading-5">
                {state.notes}
              </div>
            </details>
          )}
          <button
            type="button"
            onClick={() => void updater.apply()}
            data-testid={rollback ? 'settings-update-rollback-apply-btn' : 'settings-update-apply-btn'}
            className="cursor-pointer border border-[#d94136] bg-[#9c241e]/88 px-4 py-1.5 text-[11px] font-semibold tracking-[0.14em] text-[#fff4ea] transition-colors hover:bg-[#b82c25]"
          >
            {rollback ? '重启并回滚' : '重启并安装'}
          </button>
        </div>
      )}

      {stage === 'error' && (
        <div className="space-y-2 border border-[#d94136]/35 bg-[#1d0b09] px-3 py-2.5">
          <div className="flex items-start gap-2 text-[11px] leading-5 text-[#e7b6ad]">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{state?.message || '更新未能完成，请稍后重试。'}</span>
          </div>
          {state?.failureCount ? (
            <p className="text-[10px] leading-5 text-[#b79a8f]">
              已连续失败 {state.failureCount} 次。
              {state.manualReinstall
                ? '建议关闭游戏后，从官网重新下载最新安装包覆盖安装。'
                : '可重新检查更新后重试；如果仍然失败，再手动重新下载安装包。'}
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            {rollback && (
              <button
                type="button"
                onClick={() => void updater.rollback()}
                data-testid="settings-update-rollback-retry-btn"
                className="flex cursor-pointer items-center gap-1.5 border border-[#d94136]/55 bg-[#2a0d0a] px-3 py-1.5 text-[10px] text-[#ffb9ad] transition-colors hover:bg-[#3a100d]"
              >
                <RotateCw className="h-3 w-3" aria-hidden="true" />
                重试回滚{state?.rollbackVersion ? `到 v${state.rollbackVersion}` : ''}
              </button>
            )}
            <button
              type="button"
              onClick={() => void updater.check()}
              data-testid="settings-update-retry-btn"
              className="flex cursor-pointer items-center gap-1.5 border border-[#e2b857]/55 bg-[#1a1608] px-3 py-1.5 text-[10px] text-[#f0dfae] transition-colors hover:bg-[#26200c]"
            >
              <RefreshCw className="h-3 w-3" aria-hidden="true" />
              重新检测
            </button>
            {state?.releaseUrl && (
              <button
                type="button"
                onClick={() => void updater.openRelease()}
                className="flex cursor-pointer items-center gap-1.5 border border-[#588060]/35 px-3 py-1.5 text-[10px] text-[#9fb19b] transition-colors hover:border-[#e2b857]/60 hover:text-[#eee6cc]"
              >
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
                浏览器下载
              </button>
            )}
            <button
              type="button"
              onClick={() => void updater.openLog()}
              data-testid="settings-update-log-btn"
              className="flex cursor-pointer items-center gap-1.5 border border-[#588060]/35 px-3 py-1.5 text-[10px] text-[#9fb19b] transition-colors hover:border-[#e2b857]/60 hover:text-[#eee6cc]"
            >
              <FileText className="h-3 w-3" aria-hidden="true" />
              更新日志
            </button>
          </div>
        </div>
      )}

      {stage === 'up-to-date' && (
        <p className="text-[11px] leading-5 text-[#8fa08a]" data-testid="update-up-to-date">
          {state?.message ? `${state.message} · ` : ''}
          已是最新版本，网页版与桌面版共用同一发布渠道。
        </p>
      )}

      {stage === 'idle' && state?.lastCheckError && (
        <p className="text-[11px] leading-5 text-[#b79a8f]">
          上次自动检查失败：{state.lastCheckError}
        </p>
      )}

      {stage !== 'available' &&
        stage !== 'ready' &&
        stage !== 'error' &&
        stage !== 'rollback' && (
        <p className="flex items-center gap-1.5 text-[10px] leading-4 text-[#5f7059]">
          <Download className="h-3 w-3 shrink-0" aria-hidden="true" />
          下载在后台进行，不会打断游戏；安装完成后自动重启。
        </p>
      )}
    </section>
  );
};
