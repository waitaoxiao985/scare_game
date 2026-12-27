import React, { useCallback, useMemo, useRef } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Settings2 } from 'lucide-react';
import { GAME_META } from '../data/gameData';
import { TitleEmblem } from './TitleEmblem';
import {
  resolveUe5TitlePill,
  shouldDirectLaunchUe5OnTitleClick,
  type Ue5RuntimeState,
  type Ue5TitlePillTone,
} from '../utils/desktopUe5Bridge';
import {
  buildTitleMenuItems,
  nextMenuFocusIndex,
  shouldShowOpeningReplayEntry,
  shouldShowVeteranTutorialPanel,
  type TitleMenuItem,
} from '../utils/titleMenuNav';

function ue5MenuPillClass(tone: Ue5TitlePillTone): string {
  switch (tone) {
    case 'ready':
      return 'border-[#6da378]/65 bg-[#0d2215]/85 text-[#bfe5c6] group-hover:border-[#8bd199] group-hover:text-[#e6f9ea]';
    case 'update':
      return 'border-[#e2b857]/75 bg-[#2a1d08]/85 text-[#f7d98b] group-hover:border-[#ffe29a] group-hover:text-[#fff1c7]';
    case 'active':
      return 'border-[#e04034]/75 bg-[#2f0d0a]/85 text-[#ffb4a8] group-hover:border-[#ff6a5e] group-hover:text-white';
    case 'error':
      return 'border-[#e04034]/80 bg-[#3a0d0a]/90 text-[#ff9a90]';
    case 'neutral':
    default:
      return 'border-[#c93c32]/55 bg-[#2a0a08]/75 text-[#ef9a8f]/95 group-hover:border-[#f05448] group-hover:text-[#ffd2cb]';
  }
}

export interface MinimalTitleScreenProps {
  /**
   * True when the player has not yet completed the 6F prologue tutorial (`xingfuli404.prologue.v2`).
   * Places「新手教程」at index 0 as the primary highlighted entry; moves it to a bottom-right
   * archival duty-slip once completed so returning players can replay it anytime.
   */
  showTutorial?: boolean;
  /** Saved floor checkpoint (1–7); when present, shows `继续巡楼 · XF` above `开始巡楼`. */
  checkpointFloor?: number | null;
  /** True inside standalone Electron desktop client (shows `退出游戏`). */
  isDesktop?: boolean;
  /** True on public GitHub Pages where only the Windows installer download is exposed. */
  webDownloadOnly?: boolean;
  /** Retained for API compatibility; keyboard Enter/Space in App.tsx handles quick-launch cleanly. */
  autoFocusPrimary?: boolean;
  /** Windows Setup.exe installer URL (used when `webDownloadOnly` is true). */
  downloadUrl?: string;
  /** Optional GitHub Releases URL (used when `webDownloadOnly` is true). */
  releasesUrl?: string;
  /** Quiet corner version label (e.g. `v2.24.0`). */
  versionLabel?: string;
  /** Optional accent color forwarded to `TitleEmblem`. */
  accentHex?: string;
  /** Optional `TitleEmblem` ink variant (`ember` default). */
  logoVariant?: 'ink' | 'ember';
  /** Optional active surveillance reel label (e.g. `404 门廊`) for top-right VHS OSD. */
  sceneLabel?: string;
  /** Optional active carousel index (0-based) for subtle surveillance reel counter. */
  activeSlideIndex?: number;
  /** Optional total carousel slide count. */
  totalSlides?: number;
  /** Optional background stage element (e.g. `<CoverStage />`); defaults to darkroom CRT void. */
  backdrop?: React.ReactNode;
  onStartTutorial?: () => void;
  onStartPatrol: () => void;
  /** Desktop-only UE 5.9 runtime snapshot (`window.desktopGame.ue5`). */
  ue5State?: Ue5RuntimeState | null;
  /** True only inside desktop builds exposing `window.desktopGame.ue5`. */
  hasUe5Edition?: boolean;
  /** Main click handler for `虚幻 5 次世代版` (1-click launch when ready, else opens modal). */
  onUe5PrimaryAction?: () => void;
  /** Opens `Ue5EditionModal` directly (used by gear/manage icon when installed). */
  onOpenUe5Modal?: () => void;
  onOpenMultiplayer?: () => void;
  onContinueCheckpoint?: () => void;
  onReplayOpening?: () => void;
  onOpenArchive: () => void;
  onOpenSettings: () => void;
  onQuit?: () => void;
}

/**
 * 1999 Chinese Folk-Horror × Haunted VHS Surveillance Title Screen for 《幸福里 404》.
 *
 * Balances stark darkroom typography on the left against the vivid chiaroscuro 1999 corridor
 * scene on the right, framed by diegetic VHS camcorder telemetry (`REC · CH-04`), creeping
 * crimson aura, and a tactile aged-paper duty slip in the bottom-right corner for veteran
 * players wishing to revisit the 6F prologue tutorial.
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
  sceneLabel = '404 门廊',
  activeSlideIndex = 0,
  totalSlides = 4,
  backdrop,
  onStartTutorial,
  onStartPatrol,
  ue5State = null,
  hasUe5Edition = false,
  onUe5PrimaryAction,
  onOpenUe5Modal,
  onOpenMultiplayer,
  onContinueCheckpoint,
  onReplayOpening,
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
        hasUe5Handler: Boolean(hasUe5Edition && (onUe5PrimaryAction || onOpenUe5Modal)),
        hasMultiplayerHandler: Boolean(onOpenMultiplayer),
        hasQuitHandler: Boolean(onQuit),
      }),
    [
      showTutorial,
      checkpointFloor,
      isDesktop,
      hasUe5Edition,
      onContinueCheckpoint,
      onUe5PrimaryAction,
      onOpenUe5Modal,
      onOpenMultiplayer,
      onQuit,
    ]
  );

  const ue5Pill = useMemo(() => resolveUe5TitlePill(ue5State), [ue5State]);
  const ue5DirectLaunch = shouldDirectLaunchUe5OnTitleClick(ue5State);
  const showUe5SettingsGear = Boolean(
    hasUe5Edition && onOpenUe5Modal && (ue5State?.isReady || ue5State?.stage === 'running')
  );
  const isCompactMenu = menuItems.length >= 6 || hasUe5Edition;

  const primaryItemId = menuItems[0]?.id ?? 'start';
  const primaryButtonRef = useRef<HTMLButtonElement | null>(null);
  const showVeteranTutorialCard = shouldShowVeteranTutorialPanel({
    showTutorial,
    webDownloadOnly,
    hasTutorialHandler: Boolean(onStartTutorial),
  });
  const showOpeningReplay = shouldShowOpeningReplayEntry({
    webDownloadOnly,
    hasReplayOpeningHandler: Boolean(onReplayOpening),
  });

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
        case 'ue5':
          if (onUe5PrimaryAction) {
            onUe5PrimaryAction();
          } else {
            onOpenUe5Modal?.();
          }
          return;
        case 'multiplayer':
          onOpenMultiplayer?.();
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
    [
      onStartTutorial,
      onContinueCheckpoint,
      onStartPatrol,
      onUe5PrimaryAction,
      onOpenUe5Modal,
      onOpenMultiplayer,
      onOpenArchive,
      onOpenSettings,
      onQuit,
    ]
  );

  void autoFocusPrimary;
  void primaryItemId;

  const safeSlideNo = String(Math.max(1, activeSlideIndex + 1)).padStart(2, '0');
  const safeSlideTotal = String(Math.max(1, totalSlides)).padStart(2, '0');

  return (
    <div
      data-testid="title-overlay"
      onKeyDown={handleMenuKeyDown}
      className="relative h-full w-full overflow-hidden bg-[#040404] text-[#ece6d8] select-none"
    >
      {/* Live 1999 haunting corridor / meterbox / parlor / rooftop stage */}
      {backdrop && <div className="pointer-events-none absolute inset-0 z-0">{backdrop}</div>}

      {/* Selective left-side darkroom ink gradient ONLY (preserves vivid haunting right-side artwork!) */}
      <div
        className="pointer-events-none absolute inset-0 z-[1]"
        aria-hidden="true"
        style={{
          background:
            'linear-gradient(96deg, rgba(3, 3, 3, 0.88) 0%, rgba(4, 4, 4, 0.56) 28%, rgba(5, 4, 4, 0.12) 52%, rgba(0, 0, 0, 0) 76%, rgba(3, 2, 2, 0.36) 100%)',
        }}
      />

      {/* Creeping blood-crimson mist bleeding softly behind 404 emblem & corridor doorway */}
      <div
        className="title-crimson-breath pointer-events-none absolute inset-0 z-[1]"
        aria-hidden="true"
        style={{
          background:
            'radial-gradient(ellipse 36% 42% at 28% 42%, rgba(164, 28, 22, 0.16) 0%, rgba(110, 14, 12, 0.06) 48%, rgba(0, 0, 0, 0) 100%), radial-gradient(ellipse 28% 36% at 74% 38%, rgba(178, 34, 24, 0.11) 0%, rgba(0, 0, 0, 0) 72%)',
        }}
      />

      {/* Deep cinema CRT perimeter vignette */}
      <div
        className="pointer-events-none absolute inset-0 z-[1]"
        aria-hidden="true"
        style={{
          background:
            'radial-gradient(ellipse 84% 82% at 58% 48%, rgba(0, 0, 0, 0) 48%, rgba(2, 2, 2, 0.78) 100%)',
        }}
      />

      {/* Slow drifting VHS surveillance tracking shimmer line (compositor-only, zero GPU load) */}
      <div
        className="title-vhs-scan pointer-events-none absolute inset-x-0 top-0 z-[2] h-14"
        aria-hidden="true"
        style={{
          background:
            'linear-gradient(180deg, transparent 0%, rgba(212, 228, 214, 0.08) 46%, rgba(216, 62, 52, 0.12) 52%, transparent 100%)',
        }}
      />

      {/* Diegetic 1999 CRT viewfinder corner brackets (mirrors in-game VhsTapeFrameOverlay) */}
      <div
        className="pointer-events-none absolute inset-4 z-[3] sm:inset-6"
        aria-hidden="true"
      >
        <span className="absolute top-0 left-0 h-4 w-4 border-t border-l border-[#d8cfb8]/22" />
        <span className="absolute top-0 right-0 h-4 w-4 border-t border-r border-[#d8cfb8]/22" />
        <span className="absolute bottom-0 left-0 h-4 w-4 border-b border-l border-[#d8cfb8]/22" />
        <span className="absolute right-0 bottom-0 h-4 w-4 border-r border-b border-[#d8cfb8]/22" />
      </div>

      {/* Main full-height horror poster grid: Top VHS bar + Mid-Lower Left Hero/Menu + Bottom-Right Dossier Slip */}
      <div
        className={`relative z-10 flex h-full w-full flex-col justify-between px-8 sm:px-14 lg:px-20 ${
          isCompactMenu
            ? 'py-4 sm:py-5 lg:py-5 [@media(min-height:840px)]:py-9'
            : 'py-7 sm:py-9 lg:py-11'
        }`}
      >
        {/* Top Diegetic 1999 Surveillance Telemetry Header */}
        <header className="flex items-center justify-between gap-4 font-mono-meter text-[10px] tracking-[0.24em] text-[#cfc7b2]/75 sm:text-[11px]">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-2 text-[#e8d9c4]/90">
              <span
                className="title-rec-blink inline-block h-2 w-2 rounded-full bg-[#e03a30] shadow-[0_0_8px_rgba(224,58,48,0.95)]"
                aria-hidden="true"
              />
              <span className="font-semibold text-[#f15e54]">REC</span>
            </span>
            <span className="text-[#8f8877]/65" aria-hidden="true">
              |
            </span>
            <span>VHS-SP · CH-04</span>
            <span className="hidden text-[#9c9482]/75 md:inline">1999-11-27 00:00</span>
          </div>

          <div className="flex items-center gap-3 text-right">
            <span className="hidden border border-[#c93c32]/38 bg-[#220908]/65 px-2 py-0.5 text-[10px] tracking-[0.22em] text-[#e78d84]/90 sm:inline-block">
              封存待拆 · 夜间禁入
            </span>
            <span className="text-[#b8b09d]/70">
              CAM {safeSlideNo}/{safeSlideTotal} · {sceneLabel}
            </span>
          </div>
        </header>

        {/* Center-Lower Split Composition: Left Hero & Sculptural Horror Menu */}
        <div
          className={`my-auto flex w-full max-w-[560px] flex-col items-start ${
            isCompactMenu ? 'py-1' : 'pt-4 pb-2'
          }`}
        >
          <div
            className={`title-rise w-full ${
              isCompactMenu
                ? 'max-w-[360px] [@media(max-height:760px)]:max-w-[310px] [@media(max-height:660px)]:max-w-[255px] [@media(min-height:860px)]:max-w-[460px]'
                : 'max-w-[500px]'
            }`}
          >
            <TitleEmblem layout="left" accentHex={accentHex} variant={logoVariant} />
          </div>

          {/* Atmospheric lead-print horror motto with blood-ink vertical bar */}
          <div
            className={`title-rise flex items-center gap-3.5 border-l-2 border-[#b93229]/80 pl-3.5 ${
              isCompactMenu
                ? 'mt-2.5 mb-3 [@media(max-height:660px)]:mt-1.5 [@media(max-height:660px)]:mb-2 [@media(min-height:860px)]:mt-4 [@media(min-height:860px)]:mb-6'
                : 'mt-5 mb-8'
            }`}
            style={{ animationDelay: '100ms' }}
          >
            <p
              className={`font-serif-cn leading-relaxed tracking-[0.18em] text-[#c9bfa8]/85 [text-shadow:0_2px_10px_rgba(0,0,0,0.95)] ${
                isCompactMenu ? 'text-[12.5px] sm:text-[13px]' : 'text-[13px] sm:text-sm'
              }`}
            >
              “{GAME_META.logline}”
            </p>
          </div>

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
                className="group inline-flex cursor-pointer items-center gap-3 border-b border-[#c93c32] pb-1.5 font-serif-cn text-xl font-semibold tracking-[0.26em] text-[#f5efe2] transition-colors hover:border-[#eb5a4f] hover:text-white focus-visible:outline-none focus-visible:border-[#eb5a4f]"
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
              className={`title-rise flex w-full flex-col items-start ${
                isCompactMenu ? 'gap-0.5' : 'gap-1'
              } ${onOpenMultiplayer || hasUe5Edition ? 'max-w-[420px]' : 'max-w-[300px]'}`}
              style={{ animationDelay: '180ms' }}
            >
              {menuItems.map((item, idx) => {
                const isFirst = idx === 0;
                const isPrimary = item.isPrimary;
                const isUe5 = item.id === 'ue5';
                const wrapUe5Row = isUe5 && showUe5SettingsGear;
                const padClass = isCompactMenu
                  ? item.subtle
                    ? 'py-1'
                    : 'py-1.5'
                  : 'py-2.5';

                const buttonEl = (
                  <button
                    key={wrapUe5Row ? undefined : item.id}
                    ref={isFirst ? primaryButtonRef : undefined}
                    type="button"
                    data-testid={item.testId}
                    data-start={item.dataStart ? 'true' : undefined}
                    data-title-nav-start={
                      item.navStart || (isUe5 && ue5DirectLaunch) ? 'true' : undefined
                    }
                    data-title-focusable="true"
                    title={
                      isUe5
                        ? ue5DirectLaunch
                          ? '一键启动虚幻 5 次世代重制版（UE 5.9）'
                          : '下载或管理虚幻 5 次世代重制版（UE 5.9）'
                        : undefined
                    }
                    onClick={() => handleItemClick(item)}
                    className={`group relative flex cursor-pointer items-center gap-3.5 overflow-hidden ${padClass} pl-1 text-left font-serif-cn leading-snug transition-all duration-200 outline-none focus-visible:outline-none ${
                      wrapUe5Row ? 'min-w-0 flex-1 pr-3' : 'w-full pr-6'
                    } ${
                      isPrimary
                        ? isCompactMenu
                          ? 'mb-0.5 text-[21px] font-semibold tracking-[0.28em] text-[#f7f0e0] [text-shadow:0_2px_14px_rgba(0,0,0,0.95)] hover:text-white sm:text-[23px]'
                          : 'mb-1 text-[23px] font-semibold tracking-[0.3em] text-[#f7f0e0] [text-shadow:0_2px_14px_rgba(0,0,0,0.95)] hover:text-white sm:text-[26px]'
                        : item.subtle
                          ? isCompactMenu
                            ? 'mt-0.5 text-[14px] tracking-[0.24em] text-[#8f897b]/80 hover:text-[#eb9087]'
                            : 'mt-1.5 text-[15px] tracking-[0.26em] text-[#8f897b]/80 hover:text-[#eb9087]'
                          : isUe5
                            ? isCompactMenu
                              ? 'text-[15.5px] font-medium tracking-[0.22em] text-[#eadfcb] [text-shadow:0_1px_12px_rgba(0,0,0,0.95)] hover:text-white'
                              : 'text-[17px] font-medium tracking-[0.24em] text-[#eadfcb] [text-shadow:0_1px_12px_rgba(0,0,0,0.95)] hover:text-white'
                            : isCompactMenu
                              ? 'text-[15.5px] tracking-[0.24em] text-[#c5bca8]/85 [text-shadow:0_1px_10px_rgba(0,0,0,0.95)] hover:text-[#fcf6e8]'
                              : 'text-[17px] tracking-[0.26em] text-[#c5bca8]/85 [text-shadow:0_1px_10px_rgba(0,0,0,0.95)] hover:text-[#fcf6e8]'
                    }`}
                  >
                    {/* Blood-ink atmospheric sweep on hover / focus (zero hard borders!) */}
                    <span
                      aria-hidden="true"
                      className={`pointer-events-none absolute inset-0 transition-opacity duration-200 ${
                        isPrimary
                          ? 'bg-gradient-to-r from-[#9e1f18]/32 via-[#6c1410]/14 to-transparent opacity-60 group-hover:opacity-100 group-focus-visible:opacity-100'
                          : isUe5
                            ? 'bg-gradient-to-r from-[#a6221a]/26 via-[#4d130e]/12 to-transparent opacity-45 group-hover:opacity-100 group-focus-visible:opacity-100'
                            : 'bg-gradient-to-r from-[#8c1d17]/24 via-[#45110e]/10 to-transparent opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100'
                      }`}
                    />

                    {/* Vertical crimson lacquer indicator bar */}
                    <span
                      aria-hidden="true"
                      className={`relative z-10 inline-block shrink-0 transition-all duration-200 ${
                        isPrimary
                          ? 'h-6 w-[3px] bg-[#e04034] shadow-[0_0_12px_rgba(224,64,52,0.9)] group-hover:h-7 group-hover:bg-[#ff5649]'
                          : isUe5
                            ? 'h-4 w-[2.5px] bg-[#e04034]/85 shadow-[0_0_8px_rgba(224,64,52,0.55)] group-hover:h-5 group-hover:bg-[#ff5c4f]'
                            : 'h-3.5 w-[2px] bg-[#c93c32]/75 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100'
                      }`}
                    />

                    <span className="relative z-10 whitespace-nowrap transition-transform duration-200 group-hover:translate-x-1.5 group-focus-visible:translate-x-1.5">
                      {item.label}
                    </span>

                    {isPrimary && (
                      <span
                        aria-hidden="true"
                        className="relative z-10 ml-auto shrink-0 whitespace-nowrap font-mono-meter text-[10px] tracking-[0.22em] text-[#e07a6e]/80 opacity-75 transition-all duration-200 group-hover:translate-x-1 group-hover:opacity-100"
                      >
                        {item.id === 'start' && onOpenMultiplayer ? '单机 · ENTER ▸' : 'ENTER ▸'}
                      </span>
                    )}

                    {!isPrimary && item.id === 'start' && onOpenMultiplayer && (
                      <span
                        aria-hidden="true"
                        className="relative z-10 ml-auto shrink-0 whitespace-nowrap font-mono-meter text-[10px] tracking-[0.18em] text-[#b8ae99]/65 transition-colors group-hover:text-[#e2d8c3]"
                      >
                        单机
                      </span>
                    )}

                    {isUe5 && (
                      <span
                        data-testid="ue5-title-pill"
                        className={`relative z-10 ml-auto inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap border px-1.5 py-0.5 font-mono-meter text-[9.5px] tracking-[0.16em] transition-colors ${ue5MenuPillClass(
                          ue5Pill.tone
                        )}`}
                      >
                        {ue5Pill.tone === 'active' && (
                          <span
                            aria-hidden="true"
                            className="inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-[#ff695d]"
                          />
                        )}
                        <span>{ue5Pill.text}</span>
                      </span>
                    )}

                    {item.id === 'multiplayer' && (
                      <span
                        aria-hidden="true"
                        className="relative z-10 ml-auto shrink-0 whitespace-nowrap border border-[#c93c32]/55 bg-[#2a0a08]/75 px-1.5 py-0.5 font-mono-meter text-[9.5px] tracking-[0.18em] text-[#ef7b70]/90 transition-colors group-hover:border-[#f05448] group-hover:text-[#ffb0a8]"
                      >
                        ONLINE
                      </span>
                    )}
                  </button>
                );

                if (wrapUe5Row) {
                  return (
                    <div key={item.id} className="flex w-full items-center gap-1.5">
                      {buttonEl}
                      <button
                        type="button"
                        data-testid="ue5-edition-settings-btn"
                        aria-label="管理虚幻 5 次世代版"
                        title="虚幻 5 版设置与目录管理"
                        onClick={() => onOpenUe5Modal?.()}
                        className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center border border-[#a58e63]/35 bg-[#120e0b]/75 text-[#b5a37e] transition-colors hover:border-[#e2b857]/70 hover:bg-[#1c140e] hover:text-[#f7ecd2]"
                      >
                        <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  );
                }

                return buttonEl;
              })}
            </nav>
          )}

          {showOpeningReplay && (
            <div
              className={`title-rise border-t border-[#d8cfb8]/14 ${
                isCompactMenu ? 'mt-2 pt-2' : 'mt-4 pt-3'
              }`}
              style={{ animationDelay: '240ms' }}
            >
              <button
                type="button"
                data-testid="replay-opening-btn"
                data-title-nav-start="true"
                data-title-focusable="true"
                onClick={() => onReplayOpening?.()}
                className="group inline-flex cursor-pointer items-center gap-2.5 py-1 font-serif-cn text-[13px] tracking-[0.22em] text-[#a79f8d]/80 transition-colors outline-none hover:text-[#f2e8d4] focus-visible:text-[#f7f0e0]"
              >
                <span
                  aria-hidden="true"
                  className="inline-block h-1.5 w-1.5 rounded-full bg-[#c93c32]/70 transition-all duration-200 group-hover:scale-125 group-hover:bg-[#f05448] group-hover:shadow-[0_0_8px_rgba(240,84,72,0.85)]"
                />
                <span>重温开场电影</span>
                <span className="font-mono-meter text-[10px] tracking-[0.18em] text-[#8d8576]/70 transition-colors group-hover:text-[#d8c49b]">
                  1999 FILM ▸
                </span>
              </button>
            </div>
          )}
        </div>

        {/* Bottom Baseline: Quiet Archival Footer on Left + Tactile Pinned 1999 Duty-Slip Tutorial on Bottom-Right */}
        <footer className="flex items-end justify-between gap-6">
          <div className="font-mono-meter flex items-center gap-3 text-[10px] tracking-[0.2em] text-[#9b9380]/58">
            <span>{GAME_META.docNo}</span>
            {versionLabel && (
              <>
                <span aria-hidden="true">·</span>
                <span>{versionLabel}</span>
              </>
            )}
          </div>

          {/* Veteran player tutorial replay: authentic pinned 1999 archival duty-slip tucked
              harmoniously in the bottom-right corner — never floating awkwardly beside the menu! */}
          {showVeteranTutorialCard && (
            <aside
              aria-label="新手教程复训档案签条"
              data-testid="veteran-tutorial-panel"
              className="title-rise"
              style={{ animationDelay: '260ms' }}
            >
              <button
                type="button"
                data-testid="replay-tutorial-btn"
                data-title-nav-start="true"
                data-title-focusable="true"
                onClick={() => onStartTutorial?.()}
                className="group relative flex w-[236px] -rotate-[1.4deg] cursor-pointer flex-col items-start gap-1 border border-[#a58e63]/32 bg-[#120e0b]/82 px-4 py-3 text-left shadow-[0_14px_34px_rgba(0,0,0,0.88)] backdrop-blur-[2px] transition-all duration-200 outline-none hover:rotate-0 hover:border-[#d94136]/68 hover:bg-[#1a110e]/92 hover:shadow-[0_16px_40px_rgba(0,0,0,0.95),0_0_24px_rgba(196,42,34,0.22)] focus-visible:rotate-0 focus-visible:border-[#e2b857]/75"
              >
                {/* Aged red masking-tape strip pinning top-left edge */}
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute -top-[5px] left-5 h-[9px] w-11 -rotate-[2deg] bg-[#8f241d]/75 shadow-[0_1px_4px_rgba(0,0,0,0.75)]"
                />

                {/* Tilted red-ink rubber stamp "复训" */}
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute right-3 top-2.5 rotate-[9deg] border border-[#c93c32]/70 px-1.5 py-0.5 font-serif-cn text-[10px] font-bold tracking-[0.18em] text-[#d94a3f]/88 transition-colors group-hover:border-[#ef574b] group-hover:text-[#ff6b5e]"
                >
                  复训
                </span>

                <div className="font-mono-meter text-[9.5px] tracking-[0.22em] text-[#b5a37e]/75">
                  TAPE-00 · 老周留档
                </div>

                <div className="mt-0.5 flex items-center gap-2 font-serif-cn text-[15px] font-semibold tracking-[0.22em] text-[#ebe1c8] transition-colors group-hover:text-white">
                  <span>重温新手教程</span>
                  <span
                    aria-hidden="true"
                    className="text-xs text-[#d94136] transition-transform duration-200 group-hover:translate-x-1"
                  >
                    ▸
                  </span>
                </div>

                <div className="font-serif-cn text-[11px] tracking-[0.12em] text-[#9b9079]/85 transition-colors group-hover:text-[#cfc2a6]">
                  6F 失联夜 · 守则与抄表演练
                </div>
              </button>
            </aside>
          )}
        </footer>
      </div>
    </div>
  );
};
