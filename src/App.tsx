/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  FileText,
  Flashlight,
  LogOut,
  Settings,
  SlidersHorizontal,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { ambientAudio } from './audio/ambientAudio';
import { ArchiveModal } from './components/ArchiveModal';
import { ClipboardModal } from './components/ClipboardModal';
import { CorridorPreview } from './components/CorridorPreview';
import { CoverStage } from './components/CoverStage';
import { CoverStudioDrawer } from './components/CoverStudioDrawer';
import {
  DesktopClientModal,
  OfflineIndicator,
  PWAInstallButton,
} from './components/DesktopClientModal';
import { OpeningIntroOverlay } from './components/OpeningIntroOverlay';
import { SettingsModal } from './components/SettingsModal';
import { TitleBootLoader } from './components/TitleBootLoader';
import { TitleEmblem } from './components/TitleEmblem';
import { COVER_PRESETS, GAME_META, LIGHTING_MOODS } from './data/gameData';
import { useFullscreenState } from './hooks/usePWAInstall';
import type { CoverConfig } from './utils/coverRenderer';
import {
  getDesktopBridge,
  loadGameSettings,
  saveGameSettings,
  type GameSettings,
} from './utils/gameSettings';

type GamePhase = 'title' | 'intro' | 'playing' | 'paused' | 'gameover';

const DEFAULT_CONFIG: CoverConfig = {
  presetId: 'corridor',
  moodId: 'amber',
  framing: 'title',
  pixelStrength: 42,
  crtStrength: 55,
  flashlightEnabled: true,
  showLogline: true,
};

export default function App() {
  const [phase, setPhase] = useState<GamePhase>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('autostart') === '1') {
        return 'playing';
      }
      if (params.get('intro') === '1') {
        return 'intro';
      }
    }
    return 'title';
  });

  const [bootComplete, setBootComplete] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (
        params.get('autostart') === '1' ||
        params.get('intro') === '1' ||
        params.get('skipboot') === '1'
      ) {
        return true;
      }
    }
    return false;
  });

  const [sessionKey, setSessionKey] = useState(0);
  const [config, setConfig] = useState<CoverConfig>(DEFAULT_CONFIG);
  const [studioOpen, setStudioOpen] = useState(false);
  const [clipboardOpen, setClipboardOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [desktopModalOpen, setDesktopModalOpen] = useState(false);
  const [gameSettings, setGameSettings] = useState<GameSettings>(() => loadGameSettings());
  const [audioOn, setAudioOn] = useState(false);
  const [muted, setMuted] = useState(() => ambientAudio.isMuted());
  const [flashlightOn, setFlashlightOn] = useState(true);
  const [stompTimestamp, setStompTimestamp] = useState(0);

  const desktopBridge = useMemo(() => getDesktopBridge(), []);
  const isDesktopExe = desktopBridge !== null;
  const { isFullscreen, toggleFullscreen } = useFullscreenState();

  // Keep Web Audio master volume & localStorage in sync with PC client settings
  useEffect(() => {
    saveGameSettings(gameSettings);
    ambientAudio.setMasterVolume(gameSettings.masterVolume);
  }, [gameSettings]);

  const handleToggleMute = useCallback(() => {
    const nextMuted = !ambientAudio.isMuted();
    ambientAudio.setMuted(nextMuted);
    setMuted(nextMuted);
  }, []);

  const handleQuitDesktop = useCallback(() => {
    ambientAudio.stop();
    desktopBridge?.quit();
  }, [desktopBridge]);

  const activePreset = useMemo(
    () => COVER_PRESETS.find((p) => p.id === config.presetId) ?? COVER_PRESETS[0],
    [config.presetId]
  );

  const activeMood = useMemo(
    () => LIGHTING_MOODS.find((m) => m.id === config.moodId) ?? LIGHTING_MOODS[0],
    [config.moodId]
  );

  // Mirror game shell state onto document.body.dataset.state
  useEffect(() => {
    document.body.dataset.state = phase;
  }, [phase]);

  // `reuseWarmScene` is true when arriving from the opening cinematic: the 3D floor was already
  // pre-warmed behind the intro, so remounting it (sessionKey bump) would throw that work away and
  // re-introduce the load stall. Only an explicit restart rebuilds the scene from scratch.
  const beginDirectPatrol = useCallback((reuseWarmScene = false) => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (
        url.searchParams.has('stress') ||
        url.searchParams.has('ghost') ||
        url.searchParams.has('intro')
      ) {
        url.searchParams.delete('stress');
        url.searchParams.delete('ghost');
        url.searchParams.delete('intro');
        window.history.replaceState({}, '', url.toString());
      }
    }
    setStudioOpen(false);
    setClipboardOpen(false);
    setArchiveOpen(false);
    setSettingsOpen(false);
    setDesktopModalOpen(false);
    setFlashlightOn(true);
    if (!reuseWarmScene) {
      setSessionKey((k) => k + 1);
    }
    setPhase('playing');
    document.body.dataset.state = 'playing';
    ambientAudio.unlock();
    // Begin the corridor bed noise immediately so the patrol does not start in silence.
    if (!ambientAudio.isRunning()) {
      ambientAudio.start();
      setAudioOn(true);
    }
  }, []);

  const startPatrol = useCallback(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    setStudioOpen(false);
    setClipboardOpen(false);
    setArchiveOpen(false);
    setSettingsOpen(false);
    setDesktopModalOpen(false);
    setFlashlightOn(true);
    setPhase('intro');
    document.body.dataset.state = 'intro';
    ambientAudio.unlock();
    ambientAudio.playPaperFlip();
  }, []);

  const handleBootComplete = useCallback(() => {
    setBootComplete(true);
  }, []);

  const toggleAudio = useCallback(() => {
    if (ambientAudio.isRunning()) {
      ambientAudio.stop();
      setAudioOn(false);
    } else {
      ambientAudio.start();
      setAudioOn(true);
    }
  }, []);

  const toggleFlashlight = useCallback(() => {
    setFlashlightOn((prev) => {
      const next = !prev;
      ambientAudio.playFlashlightClick(next);
      return next;
    });
  }, []);

  const triggerStomp = useCallback(() => {
    setStompTimestamp(Date.now());
  }, []);

  // Global keyboard shortcuts (Title Enter/Space start handshake, F flashlight, Tab clipboard)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');
      if (inInput) return;

      if (e.key === 'F11' && !isDesktopExe) {
        e.preventDefault();
        void toggleFullscreen();
        return;
      }

      if (e.key.toLowerCase() === 'f' && phase !== 'gameover' && phase !== 'intro' && bootComplete && !settingsOpen && !desktopModalOpen) {
        e.preventDefault();
        toggleFlashlight();
        return;
      }

      if (
        e.key === 'Tab' &&
        !archiveOpen &&
        !studioOpen &&
        !settingsOpen &&
        !desktopModalOpen &&
        bootComplete &&
        phase !== 'intro' &&
        phase !== 'paused' &&
        phase !== 'gameover'
      ) {
        e.preventDefault();
        setClipboardOpen((prev) => {
          ambientAudio.playPaperFlip();
          return !prev;
        });
        return;
      }

      if (phase === 'title' && bootComplete && !studioOpen && !clipboardOpen && !archiveOpen && !settingsOpen && !desktopModalOpen) {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          startPatrol();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    phase,
    bootComplete,
    studioOpen,
    clipboardOpen,
    archiveOpen,
    settingsOpen,
    desktopModalOpen,
    isDesktopExe,
    startPatrol,
    toggleFlashlight,
    toggleFullscreen,
  ]);

  // Clean up procedural audio on unmount
  useEffect(() => {
    return () => {
      ambientAudio.stop();
    };
  }, []);

  const isPoster = config.framing === 'poster';
  const isCapsule = config.framing === 'capsule';

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-[#050706] select-none">
      {/* 1999 CRT Green-Phosphor Homepage Boot Self-Check Loader (first entry only) */}
      {phase === 'title' && !bootComplete && (
        <TitleBootLoader coverImageUrl={activePreset.imageUrl} onComplete={handleBootComplete} />
      )}

      {/* 10.5s 4-Act Cinematic Story Opening Sequence */}
      {phase === 'intro' && (
        <OpeningIntroOverlay
          onComplete={() => beginDirectPatrol(true)}
        />
      )}

      {/* Full-Viewport Live Pixel-Horror Key-Art Stage (Title Cover Phase) */}
      {phase === 'title' && (
        <CoverStage
          preset={activePreset}
          mood={activeMood}
          config={config}
          flashlightOn={flashlightOn}
          stompTimestamp={stompTimestamp}
        />
      )}

      {/* ================= TITLE SCREEN (GAME COVER) ================= */}
      {phase === 'title' && (
        <div
          className="relative z-10 flex h-full w-full flex-col justify-between"
          data-testid="title-overlay"
        >
          {/* Compact Top-Right Utility Controls (No website navbar chrome) */}
          <div className="flex items-center justify-end gap-2 px-5 pt-5 sm:px-8 sm:pt-6">
            <button
              type="button"
              onClick={() => {
                setFlashlightOn((prev) => {
                  const next = !prev;
                  ambientAudio.playFlashlightClick(next);
                  return next;
                });
              }}
              aria-label={flashlightOn ? '关闭铁壳手电' : '打开铁壳手电'}
              title="开关铁壳手电 (F)"
              className={`flex h-10 w-10 cursor-pointer items-center justify-center border transition-colors ${
                flashlightOn
                  ? 'border-[#e2b857]/45 bg-[#121e17]/85 text-[#f0dfab] hover:border-[#e2b857]'
                  : 'border-[#588060]/30 bg-[#080d0a]/80 text-[#7d8d78] hover:text-[#cbd3be]'
              }`}
            >
              <Flashlight className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={toggleAudio}
              aria-label={audioOn ? '关闭楼道环境音' : '开启楼道环境音'}
              title="开关 1999 楼道环境底噪"
              className={`flex h-10 w-10 cursor-pointer items-center justify-center border transition-colors ${
                audioOn
                  ? 'border-[#e2b857]/50 bg-[#1a2c20]/88 text-[#f0dfab]'
                  : 'border-[#588060]/30 bg-[#080d0a]/80 text-[#96a691] hover:border-[#e2b857]/50 hover:text-[#e7e1cb]'
              }`}
            >
              {audioOn ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
            </button>

            <button
              type="button"
              data-testid="title-settings-btn"
              onClick={() => setSettingsOpen(true)}
              aria-label="打开系统设置"
              title="系统设置（画质、灵敏度、全屏、音量）"
              className="flex h-10 w-10 cursor-pointer items-center justify-center border border-[#588060]/35 bg-[#080d0a]/80 text-[#a5b5a0] transition-colors hover:border-[#e2b857]/65 hover:text-[#f2ead0]"
            >
              <Settings className="h-4 w-4" />
            </button>

            <PWAInstallButton onOpenDesktopGuide={() => setDesktopModalOpen(true)} />

            <button
              type="button"
              onClick={() => setStudioOpen((v) => !v)}
              aria-expanded={studioOpen}
              className={`flex h-10 cursor-pointer items-center gap-2 whitespace-nowrap border px-3.5 text-xs font-medium tracking-[0.16em] transition-colors ${
                studioOpen
                  ? 'border-[#d94136] bg-[#3a1614]/90 text-[#ffece6]'
                  : 'border-[#e2b857]/45 bg-[#0c1510]/85 text-[#ede4c8] hover:border-[#e2b857] hover:bg-[#17281e]'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
              <span>封面工坊</span>
            </button>
          </div>

          {/* Focal Title Lockup & Menu Actions */}
          {isPoster ? (
            /* 3:4 Vertical Poster Framing */
            <div className="pointer-events-none flex flex-1 flex-col items-center justify-between px-6 py-4 sm:py-8">
              <div className="pointer-events-auto mt-2">
                <TitleEmblem layout="poster" accentHex={activeMood.accentHex} />
              </div>

              <div className="pointer-events-auto mb-4 flex flex-col items-center gap-3 text-center">
                {config.showLogline && (
                  <p className="font-serif-cn max-w-md text-sm tracking-[0.18em] text-[#e7e2cc]/90">
                    「{GAME_META.logline}」
                  </p>
                )}
                <button
                  type="button"
                  data-start="true"
                  onClick={startPatrol}
                  className="cursor-pointer whitespace-nowrap border border-[#d94136] bg-[#9c241e]/85 px-9 py-3 text-sm font-semibold tracking-[0.35em] text-[#fff4ea] shadow-[0_8px_28px_rgba(0,0,0,0.75)] transition-colors hover:bg-[#b52a24]"
                >
                  开始巡楼
                </button>
              </div>
            </div>
          ) : (
            /* 16:9 Asymmetric Negative-Space Cover Framing (Left Third Lockup / Right Corridor Focal) */
            <div className="flex flex-1 items-center px-6 sm:px-14 lg:px-20">
              <div className="w-full max-w-[500px]">
                <TitleEmblem layout="left" accentHex={activeMood.accentHex} />

                {config.showLogline && (
                  <p className="font-serif-cn mt-6 max-w-[400px] text-[15px] leading-relaxed tracking-[0.1em] text-[#d9dec9]/88">
                    {GAME_META.logline}
                  </p>
                )}

                {/* Capsule mode shows pure promotional key art without in-game menu buttons */}
                {!isCapsule && (
                  <div className="mt-8 flex flex-col items-start gap-3">
                    <button
                      type="button"
                      data-start="true"
                      onClick={startPatrol}
                      className="group flex w-full max-w-[270px] cursor-pointer items-center justify-between whitespace-nowrap border border-[#d94136] bg-[#9c241e]/82 px-6 py-3.5 text-[15px] font-semibold tracking-[0.32em] text-[#fff5eb] shadow-[0_10px_30px_rgba(0,0,0,0.72)] transition-all duration-150 hover:border-[#f06458] hover:bg-[#b82c25] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#e2b857]"
                    >
                      <span>开始巡楼</span>
                      <span className="font-mono-meter text-xs tracking-normal text-[#f5cbbd]/80 transition-transform duration-150 group-hover:translate-x-1">
                        1F→7F
                      </span>
                    </button>

                    <div className="flex w-full max-w-[270px] items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          ambientAudio.playPaperFlip();
                          setClipboardOpen(true);
                        }}
                        className="flex flex-1 cursor-pointer items-center justify-center gap-2 whitespace-nowrap border border-[#588060]/45 bg-[#0e1a13]/82 px-3 py-2.5 text-xs font-medium tracking-[0.2em] text-[#e2dfca] transition-colors hover:border-[#e2b857]/70 hover:bg-[#182c20] hover:text-[#f8efd2]"
                      >
                        <FileText className="h-3.5 w-3.5 shrink-0 text-[#e2b857]" />
                        <span>抄表守则</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          ambientAudio.playPaperFlip();
                          setArchiveOpen(true);
                        }}
                        className="flex flex-1 cursor-pointer items-center justify-center gap-2 whitespace-nowrap border border-[#588060]/45 bg-[#0e1a13]/82 px-3 py-2.5 text-xs font-medium tracking-[0.2em] text-[#e2dfca] transition-colors hover:border-[#e2b857]/70 hover:bg-[#182c20] hover:text-[#f8efd2]"
                      >
                        <BookOpen className="h-3.5 w-3.5 shrink-0 text-[#d94136]" />
                        <span>异常档案</span>
                      </button>
                    </div>

                    <div className="flex w-full max-w-[270px] items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => setSettingsOpen(true)}
                        className="flex flex-1 cursor-pointer items-center justify-center gap-2 whitespace-nowrap border border-[#588060]/35 bg-[#0a130e]/80 px-3 py-2 text-xs font-medium tracking-[0.2em] text-[#cbd4c0] transition-colors hover:border-[#e2b857]/60 hover:bg-[#15241b] hover:text-[#f4ebd0]"
                      >
                        <Settings className="h-3.5 w-3.5 shrink-0 text-[#8fb894]" />
                        <span>系统设置</span>
                      </button>

                      {isDesktopExe && (
                        <button
                          type="button"
                          onClick={handleQuitDesktop}
                          className="flex flex-1 cursor-pointer items-center justify-center gap-2 whitespace-nowrap border border-[#7c2e2a]/55 bg-[#1b0908]/85 px-3 py-2 text-xs font-medium tracking-[0.2em] text-[#ebbdb7] transition-colors hover:border-[#d94136] hover:bg-[#31100e]"
                        >
                          <LogOut className="h-3.5 w-3.5 shrink-0 text-[#d94136]" />
                          <span>退出游戏</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {isCapsule && (
                  <p className="font-mono-meter mt-7 text-xs tracking-[0.18em] text-[#98a892]">
                    第一人称复古 3D 像素 · 中式民俗规则怪谈恐怖
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Single Flat Borderless Control Hint & Quick Cover Switcher in Bottom Safe Margin */}
          <div className="flex flex-wrap items-center justify-between gap-4 px-6 pb-5 sm:px-14 lg:px-20">
            <div className="font-mono-meter text-[11px] tracking-[0.12em] text-[#9aa894]/80">
              Enter 开始巡楼 · Tab 守则夹板 · F 开关手电
            </div>

            {/* Quiet inline variant switcher so user can preview all 3 covers right away */}
            <div
              className="flex items-center gap-4 text-xs"
              role="group"
              aria-label="快速切换封面视觉方案"
            >
              {COVER_PRESETS.map((preset, index) => {
                const active = config.presetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() =>
                      setConfig((prev) => ({
                        ...prev,
                        presetId: preset.id,
                        moodId: preset.recommendedMood,
                        framing:
                          preset.aspect === '3:4'
                            ? 'poster'
                            : prev.framing === 'poster'
                              ? 'title'
                              : prev.framing,
                      }))
                    }
                    className={`cursor-pointer whitespace-nowrap border-b pb-0.5 tracking-wider transition-colors ${
                      active
                        ? 'border-[#d94136] text-[#f4ecd4]'
                        : 'border-transparent text-[#889882] hover:text-[#d5dcc8]'
                    }`}
                  >
                    0{index + 1} {preset.shortLabel}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ================= PLAYING / PAUSED / GAMEOVER 1F 3D CORRIDOR ================= */}
      {/* Mounted during 'intro' too: the 3D floor, PBR textures and shader programs pre-warm
          silently behind the cinematic so entering the patrol is instant instead of a 68% stall. */}
      {(phase === 'intro' || phase === 'playing' || phase === 'paused' || phase === 'gameover') && (
        <CorridorPreview
          key={sessionKey}
          paused={phase === 'intro' || phase === 'paused'}
          introCovering={phase === 'intro'}
          gameOver={phase === 'gameover'}
          clipboardOpen={clipboardOpen}
          archiveOpen={archiveOpen}
          settingsOpen={settingsOpen}
          gameSettings={gameSettings}
          isDesktopExe={isDesktopExe}
          flashlightOn={flashlightOn}
          stompTimestamp={stompTimestamp}
          audioOn={audioOn}
          onToggleFlashlight={toggleFlashlight}
          onSetFlashlight={setFlashlightOn}
          onToggleAudio={toggleAudio}
          onStomp={triggerStomp}
          onOpenClipboard={() => {
            ambientAudio.playPaperFlip();
            setClipboardOpen(true);
          }}
          onOpenSettings={() => setSettingsOpen(true)}
          onQuitDesktop={handleQuitDesktop}
          onPause={() => setPhase('paused')}
          onResume={() => setPhase('playing')}
          onCardiacArrest={() => {
            setClipboardOpen(false);
            setArchiveOpen(false);
            setSettingsOpen(false);
            setPhase('gameover');
          }}
          onRestartPatrol={() => beginDirectPatrol(false)}
          onReturnTitle={() => {
            setClipboardOpen(false);
            setArchiveOpen(false);
            setSettingsOpen(false);
            setPhase('title');
          }}
        />
      )}

      {/* ================= COVER STUDIO & EXPORT DRAWER ================= */}
      <CoverStudioDrawer
        open={studioOpen}
        onClose={() => setStudioOpen(false)}
        config={config}
        onChangeConfig={setConfig}
        activePreset={activePreset}
        activeMood={activeMood}
      />

      {/* ================= AUTHENTIC GAME MODALS ================= */}
      <ClipboardModal open={clipboardOpen} onClose={() => setClipboardOpen(false)} />
      <ArchiveModal open={archiveOpen} onClose={() => setArchiveOpen(false)} />
      <SettingsModal
        open={settingsOpen}
        settings={gameSettings}
        isFullscreen={isFullscreen}
        muted={muted}
        isDesktopExe={isDesktopExe}
        onChangeSettings={setGameSettings}
        onToggleFullscreen={() => void toggleFullscreen()}
        onToggleMute={handleToggleMute}
        onClose={() => setSettingsOpen(false)}
      />
      <DesktopClientModal open={desktopModalOpen} onClose={() => setDesktopModalOpen(false)} />
      <OfflineIndicator />
    </main>
  );
}
