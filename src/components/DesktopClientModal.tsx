import React, { useEffect, useState } from 'react';
import { Check, Copy, Download, Laptop, Terminal, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

interface DesktopClientModalProps {
  open: boolean;
  onClose: () => void;
}

const BUILD_COMMANDS = `npm install
npm run dist:win`;

export const DesktopClientModal: React.FC<DesktopClientModalProps> = ({ open, onClose }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [copied, setCopied] = useState(false);
  const [installNotice, setInstallNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, onClose]);

  if (!open) return null;

  const handleCopyCommand = async () => {
    try {
      await navigator.clipboard.writeText(BUILD_COMMANDS);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const handlePwaInstall = async () => {
    const accepted = await install();
    if (accepted) {
      setInstallNotice('已安装为离线桌面客户端，现在可从电脑桌面直接双击图标进入！');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#020504]/90 p-4 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="desktop-client-modal-title"
      data-testid="desktop-client-modal"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[600px] border border-[#588060]/45 bg-[#0a130e] text-[#e6e1cc] shadow-[0_28px_80px_rgba(0,0,0,0.92)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header with 1999 App Icon Preview */}
        <div className="flex items-center justify-between gap-4 border-b border-[#588060]/30 px-6 py-4">
          <div className="flex items-center gap-3.5">
            <img
              src="./pwa-192x192.png"
              alt="幸福里 404 软件图标"
              className="h-12 w-12 shrink-0 border border-[#588060]/45 bg-[#070e0a] object-cover"
            />
            <div>
              <div className="font-mono-meter text-[11px] tracking-[0.18em] text-[#8ba087]">
                WINDOWS .EXE 单机打包 · 离线独立客户端
              </div>
              <h2
                id="desktop-client-modal-title"
                className="font-serif-cn mt-0.5 text-lg font-bold tracking-[0.16em] text-[#f3ecd2]"
              >
                桌面版安装与 .exe 导出指南
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭窗口"
            className="flex h-9 w-9 cursor-pointer items-center justify-center border border-[#588060]/35 bg-[#0f1c14] text-[#9fb29a] transition-colors hover:border-[#e2b857]/60 hover:text-[#f5edd4]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[72vh] space-y-5 overflow-y-auto px-6 py-5 text-sm">
          {/* Method 1: GitHub Cloud Auto-Build .exe (Zero local tools needed) */}
          <section className="border border-[#588060]/30 bg-[#0d1912] p-4">
            <div className="flex items-center gap-2 text-xs font-semibold tracking-[0.18em] text-[#e2b857]">
              <Download className="h-3.5 w-3.5 shrink-0" />
              <span>方式一：GitHub 云端一键生成 Windows .exe（推荐 · 零本机配置）</span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-[#c9d3c2]">
              项目已内置自动化 Windows 构建流水线。将代码推送到 GitHub 后，无需在自己电脑安装打包环境，即可免费生成玩家下载双击就能玩的单机成品：
            </p>
            <ol className="mt-2.5 space-y-1.5 text-xs text-[#dfd8c2]">
              <li>1. 在 GitHub 仓库顶部进入 <strong>Actions</strong> → 选择 <strong>Build Windows EXE (幸福里 404)</strong>。</li>
              <li>2. 点击右侧 <strong>Run workflow</strong>，等待约 3 分钟完成自动封装。</li>
              <li>
                3. 直接下载最新置顶 Release 中的 <strong className="text-[#f0c76a]">Xingfuli404-Setup-latest.exe</strong>（中文向导安装程序，可自选安装盘并自动创建桌面快捷方式，内置静默自动升级）。
              </li>
            </ol>
          </section>

          {/* Method 2: Local Windows One-Command .exe */}
          <section className="border border-[#588060]/30 bg-[#0d1912] p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold tracking-[0.18em] text-[#e2b857]">
                <Terminal className="h-3.5 w-3.5 shrink-0" />
                <span>方式二：Windows 本机一条命令导出 .exe</span>
              </div>
              <button
                type="button"
                onClick={handleCopyCommand}
                className="flex cursor-pointer items-center gap-1.5 whitespace-nowrap border border-[#588060]/40 bg-[#12241a] px-2.5 py-1 text-[11px] text-[#dce4d4] transition-colors hover:border-[#e2b857]/70"
              >
                {copied ? <Check className="h-3 w-3 text-[#8ad992]" /> : <Copy className="h-3 w-3" />}
                <span>{copied ? '已复制' : '复制命令'}</span>
              </button>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-[#c9d3c2]">
              在装有 Node.js (20+) 的 Windows 电脑解压源码目录，打开终端运行下方命令，成品{' '}
              <span className="font-mono-meter text-[#e2b857]">.exe</span> 会自动输出到{' '}
              <span className="font-mono-meter text-[#e2b857]">release/</span> 目录：
            </p>
            <pre className="font-mono-meter mt-2.5 overflow-x-auto border border-[#588060]/25 bg-[#060b08] px-3.5 py-2.5 text-xs text-[#9ce0a4]">
              {BUILD_COMMANDS}
            </pre>
          </section>

          {/* Method 3: Instant Offline Desktop PWA Install */}
          {!isInstalled && (
            <section className="border border-[#588060]/30 bg-[#0d1912] p-4">
              <div className="flex items-center gap-2 text-xs font-semibold tracking-[0.18em] text-[#e2b857]">
                <Laptop className="h-3.5 w-3.5 shrink-0" />
                <span>方式三：立即安装当前离线桌面独立窗口（免打包试用）</span>
              </div>

              {isInstallable ? (
                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-3">
                  <p className="text-xs text-[#c9d3c2]">
                    支持无浏览器地址栏独立运行与断网离线缓存，带 1999 404 桌面图标。
                  </p>
                  <button
                    type="button"
                    onClick={handlePwaInstall}
                    data-testid="pwa-install-action"
                    className="flex cursor-pointer items-center gap-2 whitespace-nowrap border border-[#d94136] bg-[#9c241e]/85 px-4 py-2 text-xs font-semibold tracking-[0.18em] text-[#fff4ea] transition-colors hover:bg-[#b82c25]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>立即安装到桌面</span>
                  </button>
                </div>
              ) : isIOS ? (
                <p className="mt-2 text-xs leading-relaxed text-[#c9d3c2]">
                  iPhone / iPad 请在 Safari 底部点击 <strong>共享</strong> 按钮，然后选择{' '}
                  <strong>添加到主屏幕</strong>，即可全屏离线游玩。
                </p>
              ) : (
                <p className="mt-2 text-xs leading-relaxed text-[#c9d3c2]">
                  在独立浏览器标签页打开本项目链接（Chrome / Edge），点击地址栏右侧的{' '}
                  <strong>安装应用图标</strong>，即可立即生成带桌面图标的离线独立窗口。
                </p>
              )}

              {installNotice && (
                <p className="mt-2 text-xs text-[#8ad992]">{installNotice}</p>
              )}
            </section>
          )}
        </div>

        <div className="flex items-center justify-end border-t border-[#588060]/30 bg-[#070e0a] px-6 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer whitespace-nowrap border border-[#588060]/45 bg-[#122218] px-5 py-2 text-xs font-medium tracking-[0.2em] text-[#f0e8cc] transition-colors hover:border-[#e2b857]/70"
          >
            知道了
          </button>
        </div>
      </div>
    </div>
  );
};

/**
 * Mandatory in-app PWA install prompt trigger:
 * - Automatically hides when running inside Electron .exe or installed standalone PWA
 * - Triggers native Chromium install prompt when available, or opens the Desktop Client modal
 */
export const PWAInstallButton: React.FC<{
  onOpenDesktopGuide: () => void;
  /** 标题页页脚使用的静默文字样式（默认保留旧的大按钮，供游戏内使用） */
  compact?: boolean;
}> = ({ onOpenDesktopGuide, compact = false }) => {
  const { isInstallable, isInstalled, install } = usePWAInstall();

  if (isInstalled) {
    return null;
  }

  const label = isInstallable ? '安装桌面版' : '桌面版 / .exe';

  if (compact) {
    return (
      <button
        type="button"
        data-testid="desktop-client-btn"
        onClick={async () => {
          if (isInstallable) {
            const installed = await install();
            if (!installed) {
              onOpenDesktopGuide();
            }
          } else {
            onOpenDesktopGuide();
          }
        }}
        className="flex cursor-pointer items-center gap-1.5 whitespace-nowrap font-mono-meter text-[11px] tracking-[0.1em] text-[#8fa08a] transition-colors hover:text-[#f2ead0] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#e2b857]/70"
        title={isInstallable ? '安装为离线独立桌面软件' : '查看 Windows .exe 打包与桌面安装'}
      >
        <Download className="h-3 w-3 shrink-0 text-[#a8b89a]" aria-hidden="true" />
        <span>{label}</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      data-testid="desktop-client-btn"
      onClick={async () => {
        if (isInstallable) {
          const installed = await install();
          if (!installed) {
            onOpenDesktopGuide();
          }
        } else {
          onOpenDesktopGuide();
        }
      }}
      className="flex h-10 cursor-pointer items-center gap-2 whitespace-nowrap border border-[#588060]/45 bg-[#0c1510]/85 px-3.5 text-xs font-medium tracking-[0.16em] text-[#dce3cf] transition-colors hover:border-[#e2b857] hover:bg-[#17281e] hover:text-[#f8efd2]"
      title={isInstallable ? '安装为离线独立桌面软件' : '查看 Windows .exe 打包与桌面安装'}
    >
      <Download className="h-3.5 w-3.5 shrink-0 text-[#e2b857]" />
      <span>{label}</span>
    </button>
  );
};

/** Quiet offline indicator shown only when network drops (game runs 100% offline from cache) */
export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      className="pointer-events-none fixed bottom-4 left-4 z-50 flex items-center gap-2 border border-[#e2b857]/45 bg-[#0c1610]/95 px-3 py-1.5 font-mono-meter text-[11px] tracking-wider text-[#e8d28e] shadow-lg"
      role="status"
      aria-live="polite"
    >
      <WifiOff className="h-3.5 w-3.5 shrink-0 text-[#e2b857]" />
      <span>离线单机模式 · 本地缓存运行中</span>
    </div>
  );
};
