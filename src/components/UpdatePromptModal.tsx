import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Download, RefreshCw, RotateCcw, X } from 'lucide-react';
import {
  formatMegabytes,
  getDesktopUpdater,
  isUpdateVisible,
  type UpdateState,
} from '../utils/desktopUpdater';

const STAGE_TITLE: Record<string, string> = {
  available: '发现新版本',
  downloading: '正在下载更新',
  ready: '更新已就绪',
  restarting: '正在重启',
  error: '更新失败',
};

const STAGE_HINT: Record<string, string> = {
  available: '检测到新的程序版本，安装包将在本机校验后覆盖旧版。',
  downloading: '请保持网络连接，下载期间可以继续游戏。',
  ready: '更新包已下载完成，重启游戏即可生效。',
  restarting: '游戏即将关闭并自动重新启动，请勿手动结束进程。',
  error: '可以稍后重试，或前往发布页手动下载最新版本。',
};

/**
 * 桌面客户端启动时的更新提示。
 * 由主进程静默检测，本组件只负责把状态画出来并把点击转成 IPC。
 */
export const UpdatePromptModal: React.FC = () => {
  const [state, setState] = useState<UpdateState | null>(null);
  const [busy, setBusy] = useState(false);
  const updater = useMemo(() => getDesktopUpdater(), []);

  useEffect(() => {
    if (!updater) return;
    let alive = true;

    void updater
      .getState()
      .then((next) => {
        if (alive) setState(next);
      })
      .catch(() => {
        /* 主进程尚未注册 IPC 时忽略 */
      });

    const unsubscribe = updater.onState((next) => {
      if (alive) setState(next);
    });

    return () => {
      alive = false;
      unsubscribe();
    };
  }, [updater]);

  const running = state?.stage === 'downloading' || state?.stage === 'restarting';
  const closable = Boolean(state) && !running;

  const handleDismiss = useCallback(() => {
    if (!closable) return;
    void updater?.dismiss();
  }, [closable, updater]);

  useEffect(() => {
    if (!isUpdateVisible(state)) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      handleDismiss();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [state, handleDismiss]);

  if (!updater || !isUpdateVisible(state) || !state) return null;

  const percent = Math.round(Math.min(1, Math.max(0, state.progress ?? 0)) * 100);
  const stage = state.stage;

  const runAction = async (action: () => Promise<UpdateState>) => {
    if (busy) return;
    setBusy(true);
    try {
      const next = await action();
      if (next) setState(next);
    } catch {
      /* 主进程异常时保留当前界面 */
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-[#020504]/92 p-4 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="update-prompt-title"
      data-testid="update-prompt-modal"
      onClick={(event) => {
        if (event.target === event.currentTarget) handleDismiss();
      }}
    >
      <div className="relative w-full max-w-[560px] overflow-hidden border border-[#c9a24a]/45 bg-[#0b0f0c] shadow-[0_24px_80px_rgba(0,0,0,0.85)]">
        <div className="pointer-events-none absolute inset-0 bg-[repeating-linear-gradient(180deg,rgba(255,255,255,0.028)_0px,rgba(255,255,255,0.028)_1px,transparent_1px,transparent_4px)]" />

        <div className="relative flex items-start justify-between gap-4 border-b border-[#c9a24a]/25 bg-[#0f1510] px-6 py-4">
          <div>
            <p className="font-mono-meter text-[10px] uppercase tracking-[0.42em] text-[#c9a24a]/75">
              XINGFULI 404 · CLIENT UPDATE
            </p>
            <h2
              id="update-prompt-title"
              className="font-serif-cn mt-1 text-xl tracking-[0.22em] text-[#efe7cf]"
            >
              {STAGE_TITLE[stage] ?? '程序更新'}
            </h2>
          </div>
          {closable && (
            <button
              type="button"
              onClick={handleDismiss}
              aria-label="关闭更新提示"
              className="cursor-pointer border border-transparent p-1 text-[#9aa08c] transition-colors hover:border-[#c9a24a]/35 hover:text-[#e9dfc2]"
            >
              <X size={17} />
            </button>
          )}
        </div>

        <div className="relative px-6 py-5">
          <div className="flex items-baseline justify-between font-mono-meter text-xs tracking-[0.14em] text-[#a9b09a]">
            <span>当前版本 v{state.currentVersion}</span>
            {state.latestVersion && (
              <span className="text-[#e2b857]">最新版本 v{state.latestVersion}</span>
            )}
          </div>

          <p className="font-serif-cn mt-3 text-sm leading-relaxed tracking-[0.06em] text-[#cfd6c0]/92">
            {STAGE_HINT[stage] ?? ''}
          </p>

          {stage === 'available' && state.notes && (
            <div className="mt-4 max-h-52 overflow-y-auto border border-[#2a332a] bg-[#080b09] px-4 py-3">
              <p className="font-mono-meter mb-2 text-[10px] tracking-[0.3em] text-[#7f8a76]">
                更新说明
              </p>
              <div className="space-y-1.5">
                {state.notes
                  .split('\n')
                  .filter((line) => line.trim())
                  .map((line, index) => (
                    <p
                      key={index}
                      className="font-serif-cn text-[13px] leading-relaxed tracking-[0.04em] text-[#c3cbb4]"
                    >
                      {line}
                    </p>
                  ))}
              </div>
            </div>
          )}

          {stage === 'downloading' && (
            <div className="mt-5">
              <div className="h-2 w-full overflow-hidden border border-[#3a4536] bg-[#060907]">
                <div
                  className="h-full bg-[#c9a24a] transition-[width] duration-200"
                  style={{ width: `${percent}%` }}
                />
              </div>
              <div className="font-mono-meter mt-2 flex justify-between text-[11px] tracking-[0.16em] text-[#8f9a86]">
                <span>{percent}%</span>
                <span>
                  {formatMegabytes(state.receivedBytes)}
                  {state.totalBytes ? ` / ${formatMegabytes(state.totalBytes)}` : ''}
                </span>
              </div>
            </div>
          )}

          {stage === 'error' && state.message && (
            <div className="mt-4 flex items-start gap-2 border border-[#8c3a30]/60 bg-[#1a0d0a]/80 px-4 py-3">
              <AlertTriangle size={15} className="mt-0.5 shrink-0 text-[#e08a76]" />
              <p className="font-serif-cn text-[13px] leading-relaxed text-[#e7c3b6]">
                {state.message}
              </p>
            </div>
          )}

          {stage === 'ready' && state.message && (
            <p className="font-mono-meter mt-3 text-[11px] tracking-[0.16em] text-[#8f9a86]">
              {state.message}
            </p>
          )}

          <div className="mt-6 flex flex-wrap items-center justify-end gap-3">
            {stage === 'available' && (
              <>
                {!state.mandatory && (
                  <button
                    type="button"
                    onClick={handleDismiss}
                    className="cursor-pointer border border-[#3a4536] px-5 py-2.5 text-xs tracking-[0.24em] text-[#a9b09a] transition-colors hover:border-[#59694f] hover:text-[#d8e0c9]"
                  >
                    稍后再说
                  </button>
                )}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void runAction(() => updater.download())}
                  className="flex cursor-pointer items-center gap-2 border border-[#6ca879] bg-[#142b1c]/90 px-6 py-2.5 text-xs font-semibold tracking-[0.24em] text-[#eef8ef] transition-colors hover:bg-[#1d3e28] disabled:cursor-wait disabled:opacity-60"
                >
                  <Download size={14} />
                  立即更新
                </button>
              </>
            )}

            {stage === 'downloading' && (
              <span className="font-mono-meter text-[11px] tracking-[0.2em] text-[#7f8a76]">
                下载中，请稍候…
              </span>
            )}

            {stage === 'ready' && (
              <>
                <button
                  type="button"
                  onClick={handleDismiss}
                  className="cursor-pointer border border-[#3a4536] px-5 py-2.5 text-xs tracking-[0.24em] text-[#a9b09a] transition-colors hover:border-[#59694f] hover:text-[#d8e0c9]"
                >
                  稍后
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void runAction(() => updater.apply())}
                  className="flex cursor-pointer items-center gap-2 border border-[#c9a24a] bg-[#241c08]/85 px-6 py-2.5 text-xs font-semibold tracking-[0.24em] text-[#f6e6b8] transition-colors hover:bg-[#3a2c0d] disabled:cursor-wait disabled:opacity-60"
                >
                  <RotateCcw size={14} />
                  重启并安装
                </button>
              </>
            )}

            {stage === 'error' && (
              <>
                <button
                  type="button"
                  onClick={handleDismiss}
                  className="cursor-pointer border border-[#3a4536] px-5 py-2.5 text-xs tracking-[0.24em] text-[#a9b09a] transition-colors hover:border-[#59694f] hover:text-[#d8e0c9]"
                >
                  关闭
                </button>
                {state.releaseUrl && (
                  <button
                    type="button"
                    onClick={() => void runAction(() => updater.openRelease())}
                    className="cursor-pointer border border-[#c9a24a]/60 px-5 py-2.5 text-xs tracking-[0.24em] text-[#e9d9ac] transition-colors hover:border-[#e2b857] hover:text-[#fff0cc]"
                  >
                    浏览器下载
                  </button>
                )}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void runAction(() => updater.check())}
                  className="flex cursor-pointer items-center gap-2 border border-[#6ca879] bg-[#142b1c]/90 px-6 py-2.5 text-xs font-semibold tracking-[0.24em] text-[#eef8ef] transition-colors hover:bg-[#1d3e28] disabled:cursor-wait disabled:opacity-60"
                >
                  <RefreshCw size={14} />
                  重新检测
                </button>
              </>
            )}

            {stage === 'restarting' && (
              <span className="font-mono-meter text-[11px] tracking-[0.2em] text-[#c9a24a]">
                正在重启…
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
