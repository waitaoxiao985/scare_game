import { useEffect, useRef, useState } from 'react';
import { DownloadCloud, X } from 'lucide-react';
import {
  formatMegabytes,
  getDesktopUpdater,
  suppressAvailablePrompt,
  useUpdaterView,
} from '../utils/desktopUpdater';

function formatSpeed(bytesPerSecond: number): string {
  if (!Number.isFinite(bytesPerSecond) || bytesPerSecond <= 0) return '—';
  if (bytesPerSecond >= 1024 * 1024) return `${(bytesPerSecond / 1024 / 1024).toFixed(1)} MB/s`;
  return `${Math.max(1, Math.round(bytesPerSecond / 1024))} KB/s`;
}

function formatEta(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '—';
  if (seconds < 60) return `${Math.ceil(seconds)} 秒`;
  const minutes = Math.floor(seconds / 60);
  const rest = Math.round(seconds % 60);
  return rest > 0 ? `${minutes} 分 ${rest} 秒` : `${minutes} 分`;
}

/**
 * 后台下载浮条：只占右下角一小块，不覆盖遮罩，游戏照常可玩。
 * 显示百分比、速度、剩余时间与取消按钮；强制更新时隐藏取消。
 */
export const UpdateProgressBar: React.FC = () => {
  const view = useUpdaterView();
  const state = view.state;
  const updater = getDesktopUpdater();
  const stage = state?.stage;
  const downloaded = state?.receivedBytes || 0;
  const total = state?.totalBytes || 0;
  const [speed, setSpeed] = useState(0);
  const tracker = useRef({ time: 0, bytes: 0, speed: 0 });

  useEffect(() => {
    if (stage !== 'downloading') {
      tracker.current = { time: 0, bytes: 0, speed: 0 };
      setSpeed(0);
      return;
    }
    const now = Date.now();
    const previous = tracker.current;
    if (!previous.time) {
      tracker.current = { time: now, bytes: downloaded, speed: 0 };
      return;
    }
    const elapsed = (now - previous.time) / 1000;
    const delta = downloaded - previous.bytes;
    if (elapsed < 0.25 || delta < 0) return;
    const instant = delta / elapsed;
    const smoothed = previous.speed > 0 ? previous.speed * 0.65 + instant * 0.35 : instant;
    tracker.current = { time: now, bytes: downloaded, speed: smoothed };
    setSpeed(smoothed);
  }, [stage, downloaded]);

  if (!state || !updater || stage !== 'downloading') return null;

  const progress =
    typeof state.progress === 'number' && Number.isFinite(state.progress) && state.progress > 0
      ? Math.min(1, state.progress)
      : total > 0
        ? Math.min(1, downloaded / total)
        : 0;
  const percent = Math.round(progress * 100);
  const eta = speed > 1024 && total > downloaded ? (total - downloaded) / speed : 0;
  const mandatory = Boolean(state.mandatory);
  const verifying = Boolean(state.message && state.message.includes('校验'));
  const rollback = Boolean(state.rollbackVersion);
  const differential = Boolean(state.differential);

  const cancelDownload = () => {
    if (mandatory) return;
    if (!rollback) suppressAvailablePrompt(state.latestVersion);
    void updater.cancel();
  };

  return (
    <div
      className="fixed bottom-5 right-5 z-[58] w-[min(92vw,340px)] border border-[#588060]/50 bg-[#07110b]/95 px-4 py-3 text-[#dfe5d4] shadow-[0_18px_50px_rgba(0,0,0,0.75)] backdrop-blur-sm"
      role="status"
      aria-label="更新下载进度"
      data-testid="update-progress-bar"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5 text-[11px] font-semibold tracking-[0.16em] text-[#e2b857]">
          <DownloadCloud className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">
            {verifying ? '正校验更新包' : rollback ? '回滚包下载中' : '更新下载中'}
          </span>
          {differential && !verifying && (
            <span className="shrink-0 border border-[#e2b857]/60 bg-[#1a1608] px-1.5 py-0.5 text-[9px] tracking-[0.12em] text-[#f0dfae]">
              差量
            </span>
          )}
          {mandatory && (
            <span className="shrink-0 border border-[#d94136]/60 bg-[#3a100d] px-1.5 py-0.5 text-[9px] tracking-[0.12em] text-[#ffb9ad]">
              强制
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <span
            className="font-mono-meter text-xs tabular-nums text-[#f1e7c8]"
            data-testid="update-progress-percent"
          >
            {percent}%
          </span>
          {!mandatory && (
            <button
              type="button"
              onClick={cancelDownload}
              aria-label="取消更新下载"
              title="取消下载"
              data-testid="update-cancel-btn"
              className="flex h-6 w-6 cursor-pointer items-center justify-center border border-[#588060]/35 text-[#9fb19b] transition-colors hover:border-[#e2b857]/60 hover:text-[#f5edd4]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      <div className="mt-2 h-1.5 overflow-hidden bg-[#1b2a20]">
        <div
          className="h-full bg-[#d94136] transition-[width] duration-200"
          style={{ width: `${percent}%` }}
        />
      </div>

      <div className="font-mono-meter mt-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-[10px] tracking-[0.06em] text-[#93a38c]">
        <span>
          {formatMegabytes(downloaded)}
          {total > 0 ? ` / ${formatMegabytes(total)}` : ''}
        </span>
        <span data-testid="update-progress-speed">
          {verifying ? '校验中…' : `${formatSpeed(speed)} · 剩余 ${formatEta(eta)}`}
        </span>
      </div>
      {state.message && !verifying && (
        <p className="mt-1 text-[10px] leading-4 text-[#7f9179]">{state.message}</p>
      )}
    </div>
  );
};
