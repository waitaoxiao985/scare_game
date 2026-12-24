import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { TitleEmblem } from './TitleEmblem';
import {
  buildTitleMenuItems,
  nextMenuFocusIndex,
  type TitleMenuItem,
} from '../utils/titleMenuNav';

export interface MinimalTitleScreenProps {
  /**
   * True when the player has not yet completed the 6F prologue tutorial (`xingfuli404.prologue.v2`).
   * Places「新手教程」at index 0 as the primary highlighted entry; hides it completely once false.
   */
  showTutorial?: boolean;
  /** Saved floor checkpoint (1–7); when present, shows `继续巡楼 · XF` above `开始巡楼`. */
  checkpointFloor?: number | null;
  /** True inside standalone Electron desktop client (shows `退出游戏`). */
  isDesktop?: boolean;
  /** True on public GitHub Pages where only the Windows installer download is exposed. */
  webDownloadOnly?: boolean;
  /**
   * When true (e.g. boot loader dismissed & no modal open), moves keyboard focus onto the
   * primary first menu item so Enter/Space activates it immediately.
   */
  autoFocusPrimary?: boolean;
  /** Windows Setup.exe installer URL (used when `webDownloadOnly` is true). */
  downloadUrl?: string;
  /** Optional GitHub Releases URL (used when `webDownloadOnly` is true). */
  releasesUrl?: string;
  /** Quiet corner version label (e.g. `v2.22.0`). */
  versionLabel?: string;
  /** Optional accent color forwarded to `TitleEmblem`. */
  accentHex?: string;
  /** Optional `TitleEmblem` ink variant (`ember` default). */
  logoVariant?: 'ink' | 'ember';
  /** Optional background stage element (e.g. `<CoverStage />`); defaults to darkroom CRT void. */
  backdrop?: React.ReactNode;
  onStartTutorial?: () => void;
  onStartPatrol: () => void;
  onContinueCheckpoint?: () => void;
  onOpenArchive: () => void;
  onOpenSettings: () => void;
  onQuit?: () => void;
}

/**
 * Ultra-minimal Buckshot Roulette / Inscryption inspired title screen for 《幸福里 404》.
 *
 * Strips away all peripheral toolbars, carousel dots, badges, and status chrome so the player
 * faces only the dark archival backdrop, weathered hand-brushed title lockup, and 3–6 crisp
 * keyboard-navigable text commands driven by `buildTitleMenuItems`.
 */
export const MinimalTitleScreen: React.FC<MinimalTitleScreenProps> = ({
  showTutorial = false,
  checkpointFloor = null,
  isDesktop = false,
  webDownloadOnly = false,
  autoFocusPrimary = false,
  downloadUrl = '',
  releasesUrl = '',
  versionLabel,
  accentHex = '#c93c32',
  logoVariant = 'ember',
  backdrop,
  onStartTutorial,
  onStartPatrol,
  onContinueCheckpoint,
  onOpenArchive,
  onOpenSettings,
  onQuit,
}) => {
  const menuItems = useMemo(
    () =>
      buildTitleMenuItems({
        showTutorial,
        checkpointFloor,
        isDesktop,
        hasContinueHandler: Boolean(onContinueCheckpoint),
        hasQuitHandler: Boolean(onQuit),
      }),
    [showTutorial, checkpointFloor, isDesktop, onContinueCheckpoint, onQuit]
  );

  const primaryItemId = menuItems[0]?.id ?? 'start';
  const primaryButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (webDownloadOnly || !autoFocusPrimary) return;
    primaryButtonRef.current?.focus({ preventScroll: true });
  }, [webDownloadOnly, autoFocusPrimary, primaryItemId]);

  const handleMenuKeyDown = useCallback((event: ReactKeyboardEvent<HTMLElement>) => {
    if (!['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
      return;
    }
    const items = Array.from(
      event.currentTarget.querySelectorAll<HTMLElement>('[data-title-focusable="true"]')
    ).filter((el) => el.offsetParent !== null);
    if (items.length === 0) return;

    const active = document.activeElement;
    const currentIndex = active instanceof HTMLElement ? items.indexOf(active) : -1;
    const nextIndex = nextMenuFocusIndex(
      currentIndex >= 0 ? currentIndex : null,
      items.length,
      event.key
    );
    if (nextIndex === null) return;
    event.preventDefault();
    items[nextIndex]?.focus();
  }, []);

  const handleItemClick = useCallback(
    (item: TitleMenuItem) => {
      switch (item.id) {
        case 'tutorial':
          onStartTutorial?.();
          return;
        case 'continue':
          onContinueCheckpoint?.();
          return;
        case 'start':
          onStartPatrol();
          return;
        case 'archive':
          onOpenArchive();
          return;
        case 'settings':
          onOpenSettings();
          return;
        case 'quit':
          onQuit?.();
          return;
      }
    },
    [onStartTutorial, onContinueCheckpoint, onStartPatrol, onOpenArchive, onOpenSettings, onQuit]
  );

  const itemBaseClass =
    'group relative flex w-fit cursor-pointer items-center gap-3.5 py-2 text-left transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-6 focus-visible:outline-[#d9bd82]/75';

  return (
    <div
      data-testid="title-overlay"
      className="relative h-full w-full overflow-hidden bg-[#050504] text-[#ece6d8] select-none"
    >
      {/* Optional live backdrop (e.g. CoverStage) */}
      {backdrop && <div className="pointer-events-none absolute inset-0 z-0">{backdrop}</div>}

      {/* Deep charcoal darkroom scrim & CRT vignette keeping left-lower typography razor-sharp */}
      <div
        className="pointer-events-none absolute inset-0 z-[1]"
        aria-hidden="true"
        style={{
          background:
            'linear-gradient(98deg, rgba(4, 4, 3, 0.94) 0%, rgba(6, 6, 5, 0.78) 42%, rgba(6, 6, 5, 0.36) 76%, rgba(4, 4, 3, 0.72) 100%)',
        }}
      />
      <div
        className="pointer-events-none absolute inset-0 z-[1]"
        aria-hidden="true"
        style={{
          background:
            'radial-gradient(ellipse 80% 75% at 62% 45%, rgba(0, 0, 0, 0) 35%, rgba(2, 2, 2, 0.88) 100%)',
        }}
      />
      <div
        className="pointer-events-none absolute inset-0 z-[1] opacity-[0.14]"
        aria-hidden="true"
        style={{
          backgroundImage:
            'repeating-linear-gradient(0deg, rgba(232, 224, 206, 0.08) 0px, rgba(232, 224, 206, 0.08) 1px, transparent 1px, transparent 3px)',
        }}
      />

      {/* Foreground stark left-anchored composition */}
      <div className="relative z-10 flex h-full w-full flex-col justify-end px-8 pb-14 sm:px-16 sm:pb-20 lg:px-24 lg:pb-24">
        <div className="w-full max-w-[480px]">
          <div className="title-rise">
            <TitleEmblem layout="left" accentHex={accentHex} variant={logoVariant} />
          </div>

          <div
            className="mt-6 mb-8 h-px w-20 bg-[#c93c32]/55"
            aria-hidden="true"
          />

          {webDownloadOnly ? (
            <div
              data-testid="web-download-only-panel"
              className="title-rise flex flex-col items-start gap-4"
              style={{ animationDelay: '180ms' }}
            >
              <p className="font-serif-cn max-w-[380px] text-sm leading-[1.9] tracking-[0.12em] text-[#b4aea0]">
                本作为 Windows 独立桌面程序，下载安装后可直接开启完整夜间巡楼。
              </p>

              <a
                href={downloadUrl}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="download-windows-setup-cta"
                className="group inline-flex cursor-pointer items-center gap-3 border-b border-[#c93c32] pb-1.5 font-serif-cn text-xl font-semibold tracking-[0.26em] text-[#f5efe2] transition-colors hover:border-[#eb5a4f] hover:text-white focus-visible:outline-2 focus-visible:outline-offset-6 focus-visible:outline-[#d9bd82]/80"
              >
                <span className="text-sm text-[#d94136] transition-transform duration-150 group-hover:translate-x-1">
                  ▸
                </span>
                <span>下载 Windows 安装程序</span>
              </a>

              {releasesUrl && (
                <a
                  href={releasesUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-mono-meter text-[11px] tracking-[0.2em] text-[#8d887a] transition-colors hover:text-[#dcd6c6]"
                >
                  查看全部发行版本 ↗
                </a>
              )}
            </div>
          ) : (
            <nav
              aria-label="主菜单"
              onKeyDown={handleMenuKeyDown}
              className="title-rise flex flex-col items-start gap-1.5"
              style={{ animationDelay: '180ms' }}
            >
              {menuItems.map((item, idx) => {
                const isFirst = idx === 0;
                const typographyClass = item.isPrimary
                  ? 'text-[22px] font-semibold tracking-[0.28em] text-[#f5efe0] hover:text-white sm:text-2xl'
                  : item.subtle
                    ? 'mt-1 text-[16px] tracking-[0.26em] text-[#837e72] hover:text-[#e28c83]'
                    : item.id === 'start' || item.id === 'continue'
                      ? 'text-[17px] tracking-[0.26em] text-[#b8b2a2] hover:text-[#f5efe0]'
                      : 'text-[17px] tracking-[0.26em] text-[#a7a192] hover:text-[#f5efe0]';

                const indicatorClass = item.isPrimary
                  ? 'text-[#d94136] opacity-100'
                  : 'text-[#c93c32] opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100';

                return (
                  <button
                    key={item.id}
                    ref={isFirst ? primaryButtonRef : undefined}
                    type="button"
                    data-testid={item.testId}
                    data-start={item.dataStart ? 'true' : undefined}
                    data-title-nav-start={item.navStart ? 'true' : undefined}
                    data-title-focusable="true"
                    onClick={() => handleItemClick(item)}
                    className={`${itemBaseClass} font-serif-cn ${typographyClass}`}
                  >
                    <span
                      aria-hidden="true"
                      className={`inline-block w-3 text-sm transition-all duration-150 group-hover:translate-x-1 group-focus-visible:translate-x-1 ${indicatorClass}`}
                    >
                      ▸
                    </span>
                    <span className="transition-transform duration-150 group-hover:translate-x-1 group-focus-visible:translate-x-1">
                      {item.label}
                    </span>
                  </button>
                );
              })}
            </nav>
          )}
        </div>
      </div>

      {/* Ultra-quiet archival version stamp (no chrome, no buttons) */}
      {versionLabel && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute right-7 bottom-6 z-10 font-mono-meter text-[10px] tracking-[0.22em] text-[#7a7568]/55"
        >
          {versionLabel}
        </div>
      )}
    </div>
  );
};
