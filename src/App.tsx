/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import {
  BookOpen,
  Compass,
  Download,
  FileText,
  Flashlight,
  LogOut,
  Play,
  Settings,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { ambientAudio } from './audio/ambientAudio';
import { ArchiveModal } from './components/ArchiveModal';
import { ClipboardModal, type ClipboardPatrolSummary } from './components/ClipboardModal';
import { CorridorPreview } from './components/CorridorPreview';
import { CoverStage } from './components/CoverStage';
import {
  DesktopClientModal,
  OfflineIndicator,
  PWAInstallButton,
} from './components/DesktopClientModal';
import { OpeningIntroOverlay } from './components/OpeningIntroOverlay';
import { PrologueBriefingOverlay } from './components/PrologueBriefingOverlay';
import { SettingsModal } from './components/SettingsModal';
import { TitleUpdateEntry } from './components/TitleUpdateEntry';
import { UpdatePromptModal } from './components/UpdatePromptModal';
import { UpdateProgressBar } from './components/UpdateProgressBar';
import { TitleBootLoader } from './components/TitleBootLoader';
import { TitleEmblem } from './components/TitleEmblem';
import { COVER_PRESETS, GAME_META, LIGHTING_MOODS } from './data/gameData';
import { useFullscreenState } from './hooks/usePWAInstall';
import {
  clearRunCheckpoint,
  loadRunCheckpoint,
  type RunCheckpoint,
} from './utils/archiveStore';
import {
  COVER_CAROUSEL_INTERVAL_MS,
  COVER_VOLTAGE_SWAP_MS,
  nextCoverSlideIndex,
  type CoverConfig,
} from './utils/coverRenderer';
import { markBootHealthy, maybeCheckForUpdates } from './utils/desktopUpdater';
import {
  getDesktopBridge,
  isWebDownloadOnlyMode,
  loadGameSettings,
  saveGameSettings,
  type GameSettings,
} from './utils/gameSettings';
import {
  loadPrologueCompleted,
  savePrologueCompleted,
  shouldAutoStartPrologue,
} from './utils/prologueEngine';
import { nextMenuFocusIndex } from './utils/titleMenuNav';
import {
  resolveTitleAudioSync,
  shouldTriggerTitleGestureAudio,
} from './utils/titleAudioState';

type GamePhase = 'title' | 'intro' | 'playing' | 'paused' | 'gameover';
type RunMode = 'patrol' | 'prologue';

const WINDOWS_SETUP_EXE_URL =
  'https://github.com/waitaoxiao985/scare_game/releases/download/latest/Xingfuli404-Setup-latest.exe';
const WINDOWS_RELEASES_URL = 'https://github.com/waitaoxiao985/scare_game/releases/latest';
/** 版本徽章与 package.json 单一来源，随发版自动同步，避免再次漂移。 */
const APP_DISPLAY_VERSION = `v${__APP_VERSION__}`;

const BASE_COVER_VISUALS: Omit<CoverConfig, 'presetId' | 'moodId'> = {
  pixelStrength: 42,
  crtStrength: 55,
  flashlightEnabled: true,
};

const CAROUSEL_IMAGE_URLS = COVER_PRESETS.map((p) => p.imageUrl);

export default function App() {
  const webDownloadOnly = useMemo(() => isWebDownloadOnlyMode(), []);

  // 标题字内部候选（定稿）：默认「旧门牌红漆 404」；?logo=ink 切换全篇骨白浓墨的备选方案。
  const titleLogoVariant = useMemo<'ink' | 'ember'>(() => {
    if (typeof window === 'undefined') return 'ember';
    return new URLSearchParams(window.location.search).get('logo') === 'ink' ? 'ink' : 'ember';
  }, []);

  const [phase, setPhase] = useState<GamePhase>(() => {
    if (isWebDownloadOnlyMode()) return 'title';
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('prologue') === '1') {
        return params.get('skipboot') === '1' ? 'playing' : 'intro';
      }
      if (params.get('autostart') === '1') {
        return 'playing';
      }
      if (params.get('intro') === '1') {
        return 'intro';
      }
    }
    return 'title';
  });

  const [runMode, setRunMode] = useState<RunMode>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('prologue') === '1') {
        return 'prologue';
      }
    }
    return 'patrol';
  });

  const [bootComplete, setBootComplete] = useState<boolean>(() => {
    if (isWebDownloadOnlyMode()) return true;
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (
        params.get('autostart') === '1' ||
        params.get('prologue') === '1' ||
        params.get('intro') === '1' ||
        params.get('skipboot') === '1'
      ) {
        return true;
      }
    }
    return false;
  });

  const [sessionKey, setSessionKey] = useState(0);
  const [savedCheckpoint, setSavedCheckpoint] = useState<RunCheckpoint | null>(() =>
    loadRunCheckpoint()
  );
  const [resumeCheckpoint, setResumeCheckpoint] = useState<RunCheckpoint | null>(null);
  const [slideIndex, setSlideIndex] = useState(0);
  const [voltageCutTick, setVoltageCutTick] = useState(0);
  const [carouselCycleKey, setCarouselCycleKey] = useState(0);
  const cutSwapTimerRef = useRef<number | null>(null);
  const [clipboardOpen, setClipboardOpen] = useState(false);
  const [patrolSummary, setPatrolSummary] = useState<ClipboardPatrolSummary | null>(null);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [desktopModalOpen, setDesktopModalOpen] = useState(false);
  const [gameSettings, setGameSettings] = useState<GameSettings>(() => loadGameSettings());
  const [audioOn, setAudioOn] = useState(false);
  const [hasTitleGesture, setHasTitleGesture] = useState(false);
  const [titleAudioDismissed, setTitleAudioDismissed] = useState(false);
  const [muted, setMuted] = useState(() => ambientAudio.isMuted());
  const [flashlightOn, setFlashlightOn] = useState(true);
  const [stompTimestamp, setStompTimestamp] = useState(0);

  const desktopBridge = useMemo(() => getDesktopBridge(), []);
  const isDesktopExe = desktopBridge !== null;
  const { isFullscreen, toggleFullscreen, setFullscreen } = useFullscreenState();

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
    ambientAudio.stopTitleBgm(0.1);
    ambientAudio.stop();
    desktopBridge?.quit();
  }, [desktopBridge]);

  const activePreset = COVER_PRESETS[slideIndex] ?? COVER_PRESETS[0];

  const activeMood = useMemo(
    () => LIGHTING_MOODS.find((m) => m.id === activePreset.recommendedMood) ?? LIGHTING_MOODS[0],
    [activePreset.recommendedMood]
  );

  const coverConfig = useMemo<CoverConfig>(
    () => ({
      ...BASE_COVER_VISUALS,
      presetId: activePreset.id,
      moodId: activeMood.id,
    }),
    [activePreset.id, activeMood.id]
  );

  const transitionToSlide = useCallback((targetIndex: number) => {
    const normalized = nextCoverSlideIndex(targetIndex, COVER_PRESETS.length, 0);
    if (cutSwapTimerRef.current !== null) {
      window.clearTimeout(cutSwapTimerRef.current);
      cutSwapTimerRef.current = null;
    }
    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    setCarouselCycleKey((k) => k + 1);
    if (reducedMotion) {
      setSlideIndex(normalized);
      return;
    }
    setVoltageCutTick((t) => t + 1);
    cutSwapTimerRef.current = window.setTimeout(() => {
      cutSwapTimerRef.current = null;
      setSlideIndex(normalized);
    }, COVER_VOLTAGE_SWAP_MS);
  }, []);

  // Auto-advance the 4-scene 16:9 background carousel every 10s while on the title screen.
  useEffect(() => {
    if (phase !== 'title' || !bootComplete || COVER_PRESETS.length <= 1) return;
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      transitionToSlide(nextCoverSlideIndex(slideIndex, COVER_PRESETS.length, 1));
    }, COVER_CAROUSEL_INTERVAL_MS);
    return () => {
      window.clearInterval(timer);
    };
  }, [phase, bootComplete, slideIndex, carouselCycleKey, transitionToSlide]);

  useEffect(() => {
    return () => {
      if (cutSwapTimerRef.current !== null) {
        window.clearTimeout(cutSwapTimerRef.current);
      }
    };
  }, []);

  // Mirror game shell state onto document.body.dataset.state & dataset.mode
  useEffect(() => {
    document.body.dataset.state = phase;
    document.body.dataset.mode = phase === 'title' ? 'title' : runMode;
  }, [phase, runMode]);

  // 回到标题页时按 ≥30 分钟节流复查一次更新；离开/进入巡楼不会反复打接口。
  const previousPhaseRef = useRef<GamePhase | null>(null);
  useEffect(() => {
    const previous = previousPhaseRef.current;
    previousPhaseRef.current = phase;
    if (previous === null || previous === 'title' || phase !== 'title') return;
    if (!isDesktopExe) return;
    maybeCheckForUpdates(30 * 60 * 1000);
  }, [phase, isDesktopExe]);

  // 更新后首次启动：标题页加载完成才视为“启动健康”，主进程据此取消回滚提示。
  const bootHealthyReportedRef = useRef(false);
  useEffect(() => {
    if (!isDesktopExe || bootHealthyReportedRef.current) return;
    if (phase !== 'title' || !bootComplete) return;
    bootHealthyReportedRef.current = true;
    markBootHealthy();
  }, [phase, bootComplete, isDesktopExe]);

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
        url.searchParams.has('intro') ||
        url.searchParams.has('prologue')
      ) {
        url.searchParams.delete('stress');
        url.searchParams.delete('ghost');
        url.searchParams.delete('intro');
        url.searchParams.delete('prologue');
        window.history.replaceState({}, '', url.toString());
      }
    }
    setClipboardOpen(false);
    setArchiveOpen(false);
    setSettingsOpen(false);
    setDesktopModalOpen(false);
    setFlashlightOn(true);
    setRunMode('patrol');
    if (!reuseWarmScene) {
      clearRunCheckpoint();
      setSavedCheckpoint(null);
      setResumeCheckpoint(null);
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

  const continueFromCheckpoint = useCallback((cp?: RunCheckpoint | null) => {
    const targetCp = cp ?? loadRunCheckpoint();
    if (!targetCp) return;
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    setClipboardOpen(false);
    setArchiveOpen(false);
    setSettingsOpen(false);
    setDesktopModalOpen(false);
    setFlashlightOn(true);
    setSavedCheckpoint(targetCp);
    setResumeCheckpoint(targetCp);
    setRunMode('patrol');
    setSessionKey((k) => k + 1);
    setPhase('playing');
    document.body.dataset.state = 'playing';
    document.body.dataset.mode = 'patrol';
    ambientAudio.unlock();
    if (!ambientAudio.isRunning()) {
      ambientAudio.start();
      setAudioOn(true);
    }
  }, []);

  const startPrologueTutorial = useCallback((withBriefing = true) => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    setClipboardOpen(false);
    setArchiveOpen(false);
    setSettingsOpen(false);
    setDesktopModalOpen(false);
    setFlashlightOn(true);
    clearRunCheckpoint();
    setSavedCheckpoint(null);
    setResumeCheckpoint(null);
    const nextPhase: GamePhase = withBriefing ? 'intro' : 'playing';
    setRunMode('prologue');
    setSessionKey((k) => k + 1);
    setPhase(nextPhase);
    document.body.dataset.state = nextPhase;
    document.body.dataset.mode = 'prologue';
    ambientAudio.unlock();
    if (!ambientAudio.isRunning()) {
      ambientAudio.start();
      setAudioOn(true);
    }
  }, []);

  const completePrologueBriefing = useCallback(() => {
    setPhase('playing');
    document.body.dataset.state = 'playing';
    document.body.dataset.mode = 'prologue';
    ambientAudio.unlock();
    if (!ambientAudio.isRunning()) {
      ambientAudio.start();
      setAudioOn(true);
    }
  }, []);

  const finishPrologueIntoMainIntro = useCallback(() => {
    savePrologueCompleted();
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (url.searchParams.has('prologue')) {
        url.searchParams.delete('prologue');
        window.history.replaceState({}, '', url.toString());
      }
    }
    setClipboardOpen(false);
    setArchiveOpen(false);
    setSettingsOpen(false);
    setDesktopModalOpen(false);
    setFlashlightOn(true);
    // 序章是「新的一夜」：旧的每层自动存档必须一并作废，否则正篇会在 1F
    // 却仍持有旧楼层的 checkpoint，死亡后可从旧档带着旧笔记跳回去。
    clearRunCheckpoint();
    setSavedCheckpoint(null);
    setResumeCheckpoint(null);
    setRunMode('patrol');
    setSessionKey((k) => k + 1);
    setPhase('intro');
    document.body.dataset.state = 'intro';
    document.body.dataset.mode = 'patrol';
    ambientAudio.unlock();
    ambientAudio.playPaperFlip();
  }, []);

  const startPatrol = useCallback(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    const search = typeof window !== 'undefined' ? window.location.search : '';
    if (shouldAutoStartPrologue(search, loadPrologueCompleted())) {
      startPrologueTutorial(true);
      return;
    }
    clearRunCheckpoint();
    setSavedCheckpoint(null);
    setResumeCheckpoint(null);
    setClipboardOpen(false);
    setArchiveOpen(false);
    setSettingsOpen(false);
    setDesktopModalOpen(false);
    setFlashlightOn(true);
    setRunMode('patrol');
    setSessionKey((k) => k + 1);
    setPhase('intro');
    document.body.dataset.state = 'intro';
    document.body.dataset.mode = 'patrol';
    ambientAudio.unlock();
    ambientAudio.playPaperFlip();
  }, [startPrologueTutorial]);

  const handleBootComplete = useCallback(() => {
    setBootComplete(true);
  }, []);

  const toggleAudio = useCallback(() => {
    if (phase === 'title') {
      if (audioOn || ambientAudio.isTitleBgmActive()) {
        ambientAudio.stopTitleBgm(0.35);
        ambientAudio.stop();
        setTitleAudioDismissed(true);
        setAudioOn(false);
      } else {
        ambientAudio.unlock();
        ambientAudio.stop();
        ambientAudio.startTitleBgm(0.6);
        setTitleAudioDismissed(false);
        setHasTitleGesture(true);
        setAudioOn(true);
      }
      return;
    }

    if (ambientAudio.isRunning()) {
      ambientAudio.stop();
      setTitleAudioDismissed(true);
      setAudioOn(false);
    } else {
      ambientAudio.stopTitleBgm(0.3);
      ambientAudio.start();
      setTitleAudioDismissed(false);
      setAudioOn(true);
    }
  }, [phase, audioOn]);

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
      // 结算幕布由 CorridorPreview 自行渲染，但 App 的全局快捷键仍在：
      // 用 dataset 标记冻结 F/Tab/标题快捷键，也顺手挡掉长按 repeat。
      if (e.repeat || document.body.dataset.runComplete === '1') return;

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

      if (webDownloadOnly) return;

      if (phase === 'title' && bootComplete && !clipboardOpen && !archiveOpen && !settingsOpen && !desktopModalOpen) {
        if (e.key === 'Enter' || e.key === ' ') {
          // 焦点在按钮/链接上时交给原生激活，避免一次回车同时触发「继续」与「新开」。
          if (target?.closest('button, a, [role="button"], summary')) return;
          e.preventDefault();
          if (savedCheckpoint) {
            continueFromCheckpoint(savedCheckpoint);
          } else {
            startPatrol();
          }
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    phase,
    bootComplete,
    clipboardOpen,
    archiveOpen,
    settingsOpen,
    desktopModalOpen,
    isDesktopExe,
    webDownloadOnly,
    savedCheckpoint,
    startPatrol,
    continueFromCheckpoint,
    toggleFlashlight,
    toggleFullscreen,
  ]);

  // 首页首次有效交互解锁 Web Audio，并由纯状态机驱动首页恐怖背景音乐与局内 50Hz 底噪平滑切换
  useEffect(() => {
    if (phase !== 'title' || hasTitleGesture || titleAudioDismissed) return;
    const handleFirstGesture = (target: EventTarget | null, key?: string) => {
      const el = target instanceof Element ? target : null;
      const shouldStart = shouldTriggerTitleGestureAudio({
        isAudioToggleTarget: Boolean(el?.closest('[data-title-audio-toggle="true"]')),
        isStartActionTarget: Boolean(
          el?.closest('[data-start="true"], [data-title-nav-start="true"]')
        ),
        key,
        targetIsInteractiveControl: Boolean(
          el?.closest('button, a, [role="button"], summary')
        ),
      });
      if (!shouldStart) return;
      ambientAudio.unlock();
      setHasTitleGesture(true);
    };

    const onPointerDown = (e: PointerEvent) => {
      handleFirstGesture(e.target);
    };
    const onKeyDownGesture = (e: KeyboardEvent) => {
      if (e.repeat) return;
      handleFirstGesture(e.target, e.key);
    };

    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDownGesture, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDownGesture, true);
    };
  }, [phase, hasTitleGesture, titleAudioDismissed]);

  useEffect(() => {
    const plan = resolveTitleAudioSync({
      phase,
      bootComplete,
      hasUserGesture: hasTitleGesture,
      titleAudioDismissed,
      audioOn,
      contextUnlocked: ambientAudio.isUnlocked(),
    });
    if (plan.titleBgmAction === 'start') {
      ambientAudio.stop();
      ambientAudio.startTitleBgm(1.4);
    } else if (plan.titleBgmAction === 'stop') {
      ambientAudio.stopTitleBgm(phase === 'title' ? 0.35 : 1.4);
      if (phase === 'title') {
        ambientAudio.stop();
      }
    }
    if (plan.nextAudioOn !== null && plan.nextAudioOn !== audioOn) {
      setAudioOn(plan.nextAudioOn);
    }
  }, [phase, bootComplete, hasTitleGesture, titleAudioDismissed, audioOn]);

  // Clean up procedural audio on unmount
  useEffect(() => {
    return () => {
      ambientAudio.stopTitleBgm(0.1);
      ambientAudio.stop();
    };
  }, []);

  // 标题页菜单：方向键在「主行动 + 次级入口」之间环绕移动焦点；Tab 顺序仍由浏览器接管。
  const handleTitleMenuKeyDown = useCallback((event: ReactKeyboardEvent<HTMLElement>) => {
    if (!['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
      return;
    }
    const items = Array.from(
      event.currentTarget.querySelectorAll<HTMLElement>('[data-title-focusable="true"]')
    ).filter((el) => el.offsetParent !== null);
    if (items.length === 0) return;
    const active = document.activeElement;
    const index = active instanceof HTMLElement ? items.indexOf(active) : -1;
    const next = nextMenuFocusIndex(index >= 0 ? index : null, items.length, event.key);
    if (next === null) return;
    event.preventDefault();
    items[next]?.focus();
  }, []);

  /**
   * 首屏唯一一组醒目动作：
   * - 有存档：「继续巡楼」为主，新开降级为一行小字（仍带 data-start，供既有验证脚本使用）。
   * - 无存档：「开始巡楼」为主。
   * 序章 / 守则 / 档案收进同一横排的次级小入口。
   */
  const renderTitleMenu = (align: 'left' | 'poster') => {
    const centered = align === 'poster';
    return (
      <nav
        aria-label="夜间巡楼主菜单"
        onKeyDown={handleTitleMenuKeyDown}
        className={`flex flex-col ${centered ? 'items-center' : 'items-start'}`}
      >
        {savedCheckpoint ? (
          <div className={`flex flex-col ${centered ? 'items-center text-center' : 'items-start'}`}>
            <button
              type="button"
              data-testid="continue-checkpoint-btn"
              data-title-nav-start="true"
              data-title-focusable="true"
              onClick={() => continueFromCheckpoint(savedCheckpoint)}
              className={`title-rise group flex w-full max-w-[330px] cursor-pointer items-center gap-6 border-2 border-[#6ca879]/70 bg-[#10241a]/88 px-6 py-4 text-left shadow-[0_16px_44px_rgba(0,0,0,0.78)] transition-colors duration-150 hover:border-[#8be09d] hover:bg-[#183826] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#e2b857] ${
                centered ? 'justify-center' : 'justify-between'
              }`}
              style={{ animationDelay: '300ms' }}
            >
              <span className="flex flex-col gap-1.5">
                <span className="flex items-center gap-2.5 text-[17px] font-semibold tracking-[0.3em] text-[#eef8ef]">
                  <Play className="h-4 w-4 shrink-0 text-[#8be09d]" aria-hidden="true" />
                  继续巡楼
                </span>
                <span className="font-mono-meter text-[10px] tracking-[0.16em] text-[#8fb397]/80">
                  回到上次断电的那一层
                </span>
              </span>
              <span className="flex shrink-0 flex-col items-end gap-0.5">
                <span className="font-mono-meter text-sm text-[#b5ebc0]">
                  {savedCheckpoint.floorNumber}F 存档点
                </span>
                <span className="font-mono-meter text-[10px] text-[#87a98c]/80">
                  电量 {savedCheckpoint.batteryPercent}%
                </span>
              </span>
            </button>

            <button
              type="button"
              data-start="true"
              data-title-focusable="true"
              onClick={startPatrol}
              title={`从 1F 重新开始一夜（会覆盖 ${savedCheckpoint.floorNumber}F 存档）`}
              className="title-rise mt-4 flex cursor-pointer items-center gap-2 text-[12px] tracking-[0.22em] text-[#a9a790] transition-colors hover:text-[#f3e6c2] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#e2b857]/80"
              style={{ animationDelay: '380ms' }}
            >
              <span aria-hidden="true" className="h-px w-4 bg-current opacity-50" />
              从 1F 新开巡楼
              <span className="font-mono-meter text-[10px] tracking-normal text-[#777460]">
                （覆盖 {savedCheckpoint.floorNumber}F 存档）
              </span>
            </button>
          </div>
        ) : (
          <button
            type="button"
            data-start="true"
            data-title-focusable="true"
            onClick={startPatrol}
            className="title-rise group flex w-full max-w-[330px] cursor-pointer items-center justify-between gap-6 border border-[#d94136] bg-[#9c241e]/88 px-6 py-4 text-left shadow-[0_16px_46px_rgba(0,0,0,0.78)] transition-colors duration-150 hover:border-[#f06458] hover:bg-[#b82c25] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#e2b857]"
            style={{ animationDelay: '300ms' }}
          >
            <span className="flex flex-col gap-1.5">
              <span className="flex items-center gap-2.5 text-[17px] font-semibold tracking-[0.3em] text-[#fff5eb]">
                <Play className="h-4 w-4 shrink-0 text-[#ffd7a8]" aria-hidden="true" />
                开始巡楼
              </span>
              <span className="font-mono-meter text-[10px] tracking-[0.16em] text-[#f5cbbd]/75">
                自 1F 门厅领取木夹板与手电
              </span>
            </span>
            <span className="font-mono-meter shrink-0 text-xs tracking-normal text-[#f7d4c8]/85 transition-transform duration-150 group-hover:translate-x-1">
              1F→7F
            </span>
          </button>
        )}

        {!centered && (
          <div
            className="title-rise mt-8 flex flex-wrap items-center gap-x-2 gap-y-2"
            style={{ animationDelay: '560ms' }}
          >
            <button
              type="button"
              data-testid="start-prologue-btn"
              data-title-nav-start="true"
              data-title-focusable="true"
              onClick={() => startPrologueTutorial(true)}
              title="失联之夜 · 新手序章（老周 · 6F）"
              className="flex cursor-pointer items-center gap-1.5 px-1 py-1 text-[12px] tracking-[0.2em] text-[#b3ae97] transition-colors hover:text-[#fff6dc] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#e2b857]/70"
            >
              <Compass className="h-3.5 w-3.5 text-[#e2b857]" aria-hidden="true" />
              序章 · 失联之夜
            </button>

            <span aria-hidden="true" className="h-3 w-px bg-[#588060]/40" />

            <button
              type="button"
              data-title-focusable="true"
              onClick={() => {
                ambientAudio.playPaperFlip();
                setClipboardOpen(true);
              }}
              className="flex cursor-pointer items-center gap-1.5 px-1 py-1 text-[12px] tracking-[0.2em] text-[#b3ae97] transition-colors hover:text-[#f8efd2] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#e2b857]/70"
            >
              <FileText className="h-3.5 w-3.5 text-[#8fb894]" aria-hidden="true" />
              抄表守则
            </button>

            <span aria-hidden="true" className="h-3 w-px bg-[#588060]/40" />

            <button
              type="button"
              data-title-focusable="true"
              onClick={() => {
                ambientAudio.playPaperFlip();
                setArchiveOpen(true);
              }}
              className="flex cursor-pointer items-center gap-1.5 px-1 py-1 text-[12px] tracking-[0.2em] text-[#b3ae97] transition-colors hover:text-[#f8efd2] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#e2b857]/70"
            >
              <BookOpen className="h-3.5 w-3.5 text-[#d94136]" aria-hidden="true" />
              异常档案
            </button>
          </div>
        )}
      </nav>
    );
  };

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-[#050706] select-none">
      {/* 1999 CRT Green-Phosphor Homepage Boot Self-Check Loader (first entry only) */}
      {phase === 'title' && !bootComplete && (
        <TitleBootLoader coverImageUrl={activePreset.imageUrl} onComplete={handleBootComplete} />
      )}

      {/* Opening Story (Patrol) or 2-Act Bold Prologue Briefing */}
      {phase === 'intro' &&
        (runMode === 'prologue' ? (
          <PrologueBriefingOverlay onComplete={completePrologueBriefing} />
        ) : (
          <OpeningIntroOverlay onComplete={() => beginDirectPatrol(true)} />
        ))}

      {/* Full-Viewport Live Pixel-Horror Key-Art Stage (Title Cover Carousel) */}
      {phase === 'title' && (
        <CoverStage
          preset={activePreset}
          mood={activeMood}
          config={coverConfig}
          flashlightOn={flashlightOn}
          stompTimestamp={stompTimestamp}
          voltageCutTick={voltageCutTick}
          preloadUrls={CAROUSEL_IMAGE_URLS}
        />
      )}

      {/* ================= TITLE SCREEN (GAME COVER) ================= */}
      {phase === 'title' && (
        <div
          className="relative z-10 flex h-full w-full flex-col justify-between"
          data-testid="title-overlay"
        >
          {/* 首屏不保留任何常驻 chrome：手电 / 环境音 / 设置 / 桌面端
              全部收进底部工具条（页脚小字），主视觉只留给标题、标语与一个主行动。 */}

          {/* 16:9 Asymmetric Negative-Space Cover Framing (Left Third Lockup / Right Focal Carousel) */}
          <div className="flex flex-1 items-center px-6 sm:px-14 lg:px-20">
            <div className="w-full max-w-[520px]">
              <div className="title-rise">
                <TitleEmblem
                  layout="left"
                  accentHex={activeMood.accentHex}
                  variant={titleLogoVariant}
                />
              </div>

              <p
                className="title-rise font-serif-cn mt-7 max-w-[400px] border-l-2 pl-4 text-[15px] leading-[1.9] tracking-[0.12em] text-[#d5dac4]/85 transition-colors duration-300"
                style={{
                  animationDelay: '160ms',
                  borderColor: `${activeMood.accentHex}80`,
                }}
              >
                {GAME_META.logline}
              </p>

              {/* Public GitHub Pages renders a pure Windows Installer download landing page;
                  Electron desktop & localhost dev show full gameplay menu */}
              {webDownloadOnly ? (
                <div
                  data-testid="web-download-only-panel"
                  className="mt-7 flex w-full max-w-[400px] flex-col gap-3.5 border border-[#588060]/45 bg-[#08120c]/88 p-5 shadow-[0_18px_50px_rgba(0,0,0,0.82)] backdrop-blur-xs"
                >
                  <div className="flex items-center justify-between gap-2 border-b border-[#588060]/25 pb-2.5">
                    <span className="font-mono-meter text-[11px] tracking-[0.2em] text-[#e2b857]">
                      {APP_DISPLAY_VERSION} · WINDOWS 独立客户端
                    </span>
                    <span className="font-mono-meter border border-[#6ca879]/45 bg-[#122619] px-1.5 py-0.5 text-[10px] text-[#9ed6a6]">
                      仅限程序安装
                    </span>
                  </div>

                  <p className="text-xs leading-relaxed tracking-[0.06em] text-[#d5dac4]/88">
                    因 1F–7F 3D 实体墙皮外壳与动态光影已超出网页浏览器承载上限，本作仅通过 Windows 独立安装程序提供完整流畅体验。
                  </p>

                  <a
                    href={WINDOWS_SETUP_EXE_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="download-windows-setup-cta"
                    className="group flex w-full cursor-pointer items-center justify-between whitespace-nowrap border border-[#d94136] bg-[#9c241e]/90 px-5 py-3.5 text-sm font-semibold tracking-[0.2em] text-[#fff5eb] shadow-[0_10px_28px_rgba(0,0,0,0.75)] transition-colors hover:border-[#f06458] hover:bg-[#b82c25]"
                  >
                    <span className="flex items-center gap-2.5">
                      <Download className="h-4 w-4 shrink-0 text-[#ffd7a8]" />
                      <span>下载 Windows 安装程序</span>
                    </span>
                    <span className="font-mono-meter text-[11px] tracking-normal text-[#f7c8b8]">
                      Setup.exe
                    </span>
                  </a>

                  <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 font-mono-meter text-[11px] text-[#9cb299]">
                    <span>· 中文向导 · 自选安装盘</span>
                    <span>· 独显 D3D11 硬件加速</span>
                    <span>· 桌面快捷方式一键启动</span>
                    <span>· 启动检测 · 静默自动升级</span>
                  </div>

                  <div className="flex items-center justify-between border-t border-[#588060]/25 pt-2.5 font-mono-meter text-[10px] text-[#8ba087]">
                    <span>Windows 10 / 11 (x64) · 免费单机</span>
                    <a
                      href={WINDOWS_RELEASES_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[#d9c890] underline decoration-[#e2b857]/50 underline-offset-2 hover:text-[#fff2c6]"
                    >
                      更新日志与 Release 页 →
                    </a>
                  </div>
                </div>
              ) : (
                <div className="mt-9">{renderTitleMenu('left')}</div>
              )}
            </div>
          </div>

          {/* 底部静默工具条 + 右下角 4 格胶片监测进度条 */}
          <footer
            aria-label="系统与工具"
            className="flex flex-col gap-2 px-6 pb-5 pt-2 sm:px-14 lg:px-20"
          >
            {/* 右下角极淡 4 条短横线胶片监测进度条（点击可立即电压跳切至对应画面） */}
            <div
              data-testid="cover-carousel-indicator"
              className="flex items-center justify-end gap-3"
            >
              <span
                className="font-mono-meter text-[10px] tracking-[0.18em] text-[#a5b09f]/55 transition-colors duration-300"
                data-testid="cover-carousel-label"
              >
                {String(slideIndex + 1).padStart(2, '0')}/{String(COVER_PRESETS.length).padStart(2, '0')} ·{' '}
                {activePreset.shortLabel}
              </span>
              <div
                role="tablist"
                aria-label="首页背景轮播画面"
                className="flex items-center gap-1.5"
              >
                {COVER_PRESETS.map((preset, idx) => {
                  const isActive = idx === slideIndex;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      aria-label={`切换到画面 ${String(idx + 1).padStart(2, '0')}：${preset.name}`}
                      title={`${String(idx + 1).padStart(2, '0')} · ${preset.name}`}
                      data-testid={`cover-slide-bar-${idx}`}
                      onClick={() => {
                        if (idx === slideIndex) {
                          setCarouselCycleKey((k) => k + 1);
                        } else {
                          transitionToSlide(idx);
                        }
                      }}
                      className="group flex cursor-pointer items-center py-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#e2b857]/70"
                    >
                      <span className="relative block h-[2px] w-7 overflow-hidden bg-[#d5dac4]/20 transition-colors group-hover:bg-[#d5dac4]/40">
                        {isActive && (
                          <span
                            key={`${slideIndex}-${carouselCycleKey}`}
                            className="cover-bar-fill absolute inset-0 block"
                            style={{ backgroundColor: activeMood.accentHex }}
                          />
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
              <p className="font-mono-meter text-[11px] tracking-[0.12em] text-[#8f9c8a]/75">
                {webDownloadOnly
                  ? 'Windows 10 / 11 (x64) · 下载安装后双击桌面图标进入幸福里 4 号楼'
                  : 'ENTER 进入巡楼 · TAB 抄表守则 · F 开关手电'}
              </p>

              <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-2 font-mono-meter text-[11px] tracking-[0.1em] text-[#8fa08a]">
                <button
                  type="button"
                  onClick={() => {
                    setFlashlightOn((prev) => {
                      const next = !prev;
                      ambientAudio.playFlashlightClick(next);
                      return next;
                    });
                  }}
                  aria-pressed={flashlightOn}
                  aria-label={flashlightOn ? '关闭铁壳手电' : '打开铁壳手电'}
                  title="开关铁壳手电 (F)"
                  className="flex cursor-pointer items-center gap-1.5 transition-colors hover:text-[#e8dfc0] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#e2b857]/70"
                >
                  <Flashlight className="h-3 w-3 shrink-0" aria-hidden="true" />
                  手电 {flashlightOn ? '开' : '关'}
                </button>

                <button
                  type="button"
                  data-title-audio-toggle="true"
                  onClick={toggleAudio}
                  aria-pressed={audioOn}
                  aria-label={audioOn ? '关闭首页背景音乐与环境音' : '开启首页背景音乐与环境音'}
                  title="开关首页背景音乐 / 1999 楼道环境音"
                  className="flex cursor-pointer items-center gap-1.5 transition-colors hover:text-[#e8dfc0] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#e2b857]/70"
                >
                  {audioOn ? (
                    <Volume2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                  ) : (
                    <VolumeX className="h-3 w-3 shrink-0" aria-hidden="true" />
                  )}
                  环境音 {audioOn ? '开' : '关'}
                </button>

                {!webDownloadOnly && (
                  <>
                    {isDesktopExe && <TitleUpdateEntry />}

                    <span aria-hidden="true" className="h-3 w-px bg-[#588060]/40" />

                    <button
                      type="button"
                      data-testid="title-settings-btn"
                      onClick={() => setSettingsOpen(true)}
                      aria-label="打开系统设置"
                      title="系统设置（画质、灵敏度、全屏、音量）"
                      className="flex cursor-pointer items-center gap-1.5 transition-colors hover:text-[#f2ead0] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#e2b857]/70"
                    >
                      <Settings className="h-3 w-3 shrink-0 text-[#a8b89a]" aria-hidden="true" />
                      设置
                    </button>

                    <PWAInstallButton compact onOpenDesktopGuide={() => setDesktopModalOpen(true)} />

                    {isDesktopExe && (
                      <button
                        type="button"
                        onClick={handleQuitDesktop}
                        className="flex cursor-pointer items-center gap-1.5 text-[#a58a86] transition-colors hover:text-[#e8a49c] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#e2b857]/70"
                      >
                        <LogOut className="h-3 w-3 shrink-0" aria-hidden="true" />
                        退出
                      </button>
                    )}

                    <span aria-hidden="true" className="h-3 w-px bg-[#588060]/40" />
                    <span className="text-[10px] text-[#66735f]" title="当前版本">
                      {APP_DISPLAY_VERSION}
                    </span>
                  </>
                )}
              </div>
            </div>
          </footer>
        </div>
      )}

      {/* ================= PLAYING / PAUSED / GAMEOVER 1F 3D CORRIDOR ================= */}
      {/* Mounted during 'intro' too: the 3D floor, PBR textures and shader programs pre-warm
          silently behind the cinematic so entering the patrol is instant instead of a 68% stall. */}
      {(phase === 'intro' || phase === 'playing' || phase === 'paused' || phase === 'gameover') && (
        <CorridorPreview
          key={sessionKey}
          mode={runMode}
          initialCheckpoint={runMode === 'patrol' ? resumeCheckpoint : null}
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
            setSavedCheckpoint(loadRunCheckpoint());
            setPhase('gameover');
          }}
          onRestartPatrol={() =>
            runMode === 'prologue' ? startPrologueTutorial(false) : beginDirectPatrol(false)
          }
          onRetryCheckpoint={() => continueFromCheckpoint(loadRunCheckpoint())}
          onCheckpointChange={setSavedCheckpoint}
          onPatrolSummaryChange={setPatrolSummary}
          onCompletePrologue={finishPrologueIntoMainIntro}
          onSkipPrologue={finishPrologueIntoMainIntro}
          onReturnTitle={() => {
            setClipboardOpen(false);
            setArchiveOpen(false);
            setSettingsOpen(false);
            setSavedCheckpoint(loadRunCheckpoint());
            setPatrolSummary(null);
            setPhase('title');
          }}
        />
      )}

      {/* ================= AUTHENTIC GAME MODALS ================= */}
      <ClipboardModal
        open={clipboardOpen}
        onClose={() => setClipboardOpen(false)}
        isPrologue={runMode === 'prologue' && phase !== 'title'}
        patrolSummary={phase !== 'title' ? patrolSummary : null}
      />
      <ArchiveModal open={archiveOpen} onClose={() => setArchiveOpen(false)} />
      <SettingsModal
        open={settingsOpen}
        settings={gameSettings}
        isFullscreen={isFullscreen}
        muted={muted}
        isDesktopExe={isDesktopExe}
        onChangeSettings={setGameSettings}
        onSetFullscreen={(flag) => void setFullscreen(flag)}
        onToggleMute={handleToggleMute}
        onClose={() => setSettingsOpen(false)}
      />
      <DesktopClientModal open={desktopModalOpen} onClose={() => setDesktopModalOpen(false)} />
      <UpdateProgressBar />
      <UpdatePromptModal />
      <OfflineIndicator />
    </main>
  );
}
