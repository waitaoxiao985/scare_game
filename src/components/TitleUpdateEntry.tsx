import { AlertTriangle, Download, RotateCw } from 'lucide-react';
import { requestUpdatePanel, useUpdaterView } from '../utils/desktopUpdater';

/**
 * 标题页底部的更新状态入口：
 * 发现新版本 / 下载中 / 更新就绪 / 更新失败 时出现，点击可重新打开更新面板
 * （关掉“重启并安装”提示后，这里仍能再次进入）。
 */
export const TitleUpdateEntry: React.FC = () => {
  const { state } = useUpdaterView();
  if (!state) return null;

  if (state.stage === 'downloading') {
    const percent = Math.round(
      Math.max(0, Math.min(1, typeof state.progress === 'number' ? state.progress : 0)) * 100,
    );
    return (
      <span
        className="flex items-center gap-1.5 text-[#8fa08a]"
        data-testid="title-update-progress"
      >
        <RotateCw className="h-3 w-3 shrink-0 animate-spin text-[#e2b857]" aria-hidden="true" />
        {state.rollbackVersion ? `回滚包 ${percent}%` : `更新 ${percent}%`}
      </span>
    );
  }

  if (state.stage === 'rollback') {
    return (
      <button
        type="button"
        onClick={requestUpdatePanel}
        data-testid="title-update-rollback-entry"
        className="flex cursor-pointer items-center gap-1.5 text-[#d99a8f] transition-colors hover:text-[#f3c2b5] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#e2b857]/70"
      >
        <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
        启动异常 · 可回滚
      </button>
    );
  }

  if (state.stage === 'available') {
    return (
      <button
        type="button"
        onClick={requestUpdatePanel}
        data-testid="title-update-entry"
        className="flex cursor-pointer items-center gap-1.5 text-[#e2b857] transition-colors hover:text-[#f5e2a8] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#e2b857]/70"
      >
        <Download className="h-3 w-3 shrink-0" aria-hidden="true" />
        {state.latestVersion ? `发现新版 v${state.latestVersion}` : '发现新版本'}
      </button>
    );
  }

  if (state.stage === 'ready') {
    return (
      <button
        type="button"
        onClick={requestUpdatePanel}
        data-testid="title-update-entry"
        className="flex cursor-pointer items-center gap-1.5 text-[#e2b857] transition-colors hover:text-[#f5e2a8] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#e2b857]/70"
      >
        <Download className="h-3 w-3 shrink-0" aria-hidden="true" />
        {state.rollbackVersion ? '回滚就绪 · 重启安装' : '更新就绪 · 重启安装'}
      </button>
    );
  }

  if (state.stage === 'error') {
    return (
      <button
        type="button"
        onClick={requestUpdatePanel}
        data-testid="title-update-entry"
        className="flex cursor-pointer items-center gap-1.5 text-[#b98f86] transition-colors hover:text-[#e8b4a8] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#e2b857]/70"
      >
        <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
        {state.rollbackVersion ? '回滚失败 · 查看' : '更新失败 · 查看'}
      </button>
    );
  }

  return null;
};
