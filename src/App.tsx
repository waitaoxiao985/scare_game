/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ambientAudio } from './audio/ambientAudio';
import { ArchiveModal } from './components/ArchiveModal';
import { ClipboardModal, type ClipboardPatrolSummary } from './components/ClipboardModal';
import { CorridorPreview } from './components/CorridorPreview';
import { CoverStage } from './components/CoverStage';
import { OfflineIndicator } from './components/DesktopClientModal';
import { MinimalTitleScreen } from './components/MinimalTitleScreen';
import { OpeningIntroOverlay } from './components/OpeningIntroOverlay';
import { PrologueBriefingOverlay } from './components/PrologueBriefingOverlay';
import { SettingsModal } from './components/SettingsModal';
import { TapeDeskOverlay } from './components/TapeDeskOverlay';
import { UpdatePromptModal } from './components/UpdatePromptModal';
import { UpdateProgressBar } from './components/UpdateProgressBar';
import { TitleBootLoader } from './components/TitleBootLoader';
import { COVER_PRESETS, LIGHTING_MOODS } from './data/gameData';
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
} from './utils/prologueEngine';
import { parseCorruptIntroFromUrl } from './utils/corridorUrlParams';
import { resolvePrimaryTitleAction } from './utils/titleMenuNav';
import {
  resolveTitleAudioSync,
  shouldTriggerTitleGestureAudio,
} from './utils/titleAudioState';
import type { TapeDeskMode } from './utils/tapeDeskEngine';

type GamePhase = 'title' | 'intro' | 'tape_desk' | 'playing' | 'paused' | 'gameover';
type RunMode = 'patrol' | 'prologue';

interface TapeDeskSessionState {
  mode: TapeDeskMode;
  activeFloor: number;
  previousFloor?: number;
  clearedFloors: number[];
  deathLabel?: string;
  pendingCheckpoint?: RunCheckpoint | null;
}

function buildClearedFloorsUpTo(maxClearedFloor: number): number[] {
  const out: number[] = [];
  const capped = Math.min(7, Math.max(0, Math.floor(maxClearedFloor)));
  for (let f = 1; f <= capped; f++) {
    out.push(f);
  }
  return out;
}

function parseInitialTapeDeskFromUrl(): TapeDeskSessionState | null {
  if (typeof window === 'undefined' || isWebDownloadOnlyMode()) return null;
  const params = new URLSearchParams(window.location.search);
  if (params.get('autostart') === '1' || params.get('prologue') === '1') return null;
  if (params.get('desk') !== '1') return null;
  const rawMode = params.get('deskmode');
  const mode: TapeDeskMode =
    rawMode === 'death_retry' || rawMode === 'floor_advance' || rawMode === 'start'
      ? rawMode
      : 'start';
  const rawFloor = Number(params.get('floor'));
  const defaultFloor = mode === 'floor_advance' ? 2 : 1;
  const activeFloor = Number.isFinite(rawFloor)
    ? Math.max(1, Math.min(7, Math.round(rawFloor)))
    : defaultFloor;

  if (mode === 'floor_advance') {
    const prevFloor = Math.max(1, activeFloor - 1);
    return {
      mode,
      activeFloor,
      previousFloor: prevFloor,
      clearedFloors: buildClearedFloorsUpTo(prevFloor),
      pendingCheckpoint: null,
    };
  }
  if (mode === 'death_retry') {
    return {
      mode,
      activeFloor,
      clearedFloors: buildClearedFloorsUpTo(activeFloor - 1),
      deathLabel: `${activeFloor}F 录像带走带卡滞`,
      pendingCheckpoint: null,
    };
  }
  return {
    mode: 'start',
    activeFloor,
    clearedFloors: buildClearedFloorsUpTo(activeFloor - 1),
    pendingCheckpoint: null,
  };
}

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
      if (params.get('desk') === '1') {
        return 'tape_desk';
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
        params.get('desk') === '1' ||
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
  const [tapeDeskState, setTapeDeskState] = useState<TapeDeskSessionState | null>(() =>
    parseInitialTapeDeskFromUrl()
  );
  const [targetFloorOverride, setTargetFloorOverride] = useState<number | null>(null);
  const [prologueDone, setPrologueDone] = useState<boolean>(() => loadPrologueCompleted());
  const [playTapeCorruptIntro, setPlayTapeCorruptIntro] = useState<boolean>(() =>
    parseCorruptIntroFromUrl()
  );
  const [tapeIntroNonce, setTapeIntroNonce] = useState<number>(() =>
    parseCorruptIntroFromUrl() ? 1 : 0
  );
  const [slideIndex, setSlideIndex] = useState(0);
  const [voltageCutTick, setVoltageCutTick] = useState(0);
  const [carouselCycleKey, setCarouselCycleKey] = useState(0);
  const cutSwapTimerRef = useRef<number | null>(null);
  const [clipboardOpen, setClipboardOpen] = useState(false);
  const [patrolSummary, setPatrolSummary] = useState<ClipboardPatrolSummary | null>(null);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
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
    const wantsCorruptIntro = parseCorruptIntroFromUrl();
    setPlayTapeCorruptIntro(wantsCorruptIntro);
    if (wantsCorruptIntro) {
      setTapeIntroNonce((n) => n + 1);
    }
    setClipboardOpen(false);
    setArchiveOpen(false);
    setSettingsOpen(false);
    setTapeDeskState(null);
    setTargetFloorOverride(null);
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

  const openTapeDesk = useCallback((next: TapeDeskSessionState) => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    if (typeof document !== 'undefined' && document.pointerLockElement) {
      document.exitPointerLock?.();
    }
    // 进入暗室台灯录像带桌时务必停掉楼道底噪、空间音与首页音乐，避免与 VCR 机械音打架
    ambientAudio.stopTitleBgm(0.35);
    ambientAudio.stop();
    setAudioOn(false);
    setClipboardOpen(false);
    setArchiveOpen(false);
    setSettingsOpen(false);
    setRunMode('patrol');
    setTapeDeskState(next);
    setPhase('tape_desk');
    document.body.dataset.state = 'tape_desk';
    document.body.dataset.mode = 'patrol';
  }, []);

  const enterFloorFromTapeDesk = useCallback(
    (floor: number) => {
      const currentDesk = tapeDeskState;
      const clampedFloor = Math.max(1, Math.min(7, Math.round(floor)));
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      if (typeof window !== 'undefined') {
        const url = new URL(window.location.href);
        if (
          url.searchParams.has('desk') ||
          url.searchParams.has('deskmode') ||
          url.searchParams.has('stress') ||
          url.searchParams.has('ghost') ||
          url.searchParams.has('intro') ||
          url.searchParams.has('prologue')
        ) {
          url.searchParams.delete('desk');
          url.searchParams.delete('deskmode');
          url.searchParams.delete('stress');
          url.searchParams.delete('ghost');
          url.searchParams.delete('intro');
          url.searchParams.delete('prologue');
          window.history.replaceState({}, '', url.toString());
        }
      }

      let nextCheckpoint: RunCheckpoint | null = currentDesk?.pendingCheckpoint ?? null;
      if (nextCheckpoint && nextCheckpoint.floorNumber !== clampedFloor) {
        nextCheckpoint = null;
      }
      if (!nextCheckpoint && currentDesk?.mode === 'death_retry') {
        const latestCp = loadRunCheckpoint();
        if (latestCp && latestCp.floorNumber === clampedFloor) {
          nextCheckpoint = latestCp;
        }
      }

      setTapeDeskState(null);
      setClipboardOpen(false);
      setArchiveOpen(false);
      setSettingsOpen(false);
      setFlashlightOn(true);
      setSavedCheckpoint(loadRunCheckpoint());
      setResumeCheckpoint(nextCheckpoint);
      setTargetFloorOverride(clampedFloor);
      setPlayTapeCorruptIntro(true);
      setTapeIntroNonce((n) => n + 1);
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
    },
    [tapeDeskState]
  );

  const continueFromCheckpoint = useCallback(
    (cp?: RunCheckpoint | null) => {
      const targetCp = cp ?? loadRunCheckpoint();
      if (!targetCp) return;
      setSavedCheckpoint(targetCp);
      openTapeDesk({
        mode: 'start',
        activeFloor: targetCp.floorNumber,
        clearedFloors: buildClearedFloorsUpTo(targetCp.floorNumber - 1),
        pendingCheckpoint: targetCp,
      });
    },
    [openTapeDesk]
  );

  const startPrologueTutorial = useCallback((withBriefing = true) => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    setClipboardOpen(false);
    setArchiveOpen(false);
    setSettingsOpen(false);
    setFlashlightOn(true);
    setPlayTapeCorruptIntro(false);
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
    setPrologueDone(loadPrologueCompleted());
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
    clearRunCheckpoint();
    setSavedCheckpoint(null);
    setResumeCheckpoint(null);
    setClipboardOpen(false);
    setArchiveOpen(false);
    setSettingsOpen(false);
    setFlashlightOn(true);
    setRunMode('patrol');
    setSessionKey((k) => k + 1);
    setPhase('intro');
    document.body.dataset.state = 'intro';
    document.body.dataset.mode = 'patrol';
    ambientAudio.unlock();
    ambientAudio.playPaperFlip();
  }, []);

  const handleBootComplete = useCallback(() => {
    setBootComplete(true);
    if (
      ambientAudio.isTitleBgmActive() &&
      ambientAudio.isUnlocked() &&
      !titleAudioDismissed
    ) {
      setAudioOn(true);
    }
  }, [titleAudioDismissed]);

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
      const inTapeIntro = Boolean(document.body.dataset.tapeIntroPhase);

      if (e.key === 'F11' && !isDesktopExe) {
        e.preventDefault();
        void toggleFullscreen();
        return;
      }

      if (
        e.key.toLowerCase() === 'f' &&
        !inTapeIntro &&
        phase !== 'gameover' &&
        phase !== 'intro' &&
        phase !== 'tape_desk' &&
        bootComplete &&
        !settingsOpen
      ) {
        e.preventDefault();
        toggleFlashlight();
        return;
      }

      if (
        e.key === 'Tab' &&
        !inTapeIntro &&
        !archiveOpen &&
        !settingsOpen &&
        bootComplete &&
        phase !== 'intro' &&
        phase !== 'tape_desk' &&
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

      if (phase === 'title' && bootComplete && !clipboardOpen && !archiveOpen && !settingsOpen) {
        if (e.key === 'Enter' || e.key === ' ') {
          // 焦点在按钮/链接上时交给原生激活，避免一次回车同时触发多项。
          if (target?.closest('button, a, [role="button"], summary')) return;
          e.preventDefault();
          const primaryAction = resolvePrimaryTitleAction({
            showTutorial: !prologueDone,
            checkpointFloor: savedCheckpoint?.floorNumber ?? null,
            isDesktop: isDesktopExe,
            hasContinueHandler: Boolean(savedCheckpoint),
          });
          if (primaryAction === 'tutorial') {
            startPrologueTutorial(true);
          } else if (primaryAction === 'continue' && savedCheckpoint) {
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
    isDesktopExe,
    webDownloadOnly,
    prologueDone,
    savedCheckpoint,
    startPrologueTutorial,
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
    if (
      phase === 'title' &&
      bootComplete &&
      !titleAudioDismissed &&
      ambientAudio.isTitleBgmActive() &&
      ambientAudio.isUnlocked()
    ) {
      if (!audioOn) {
        setAudioOn(true);
      }
      return;
    }

    const plan = resolveTitleAudioSync({
      phase: phase === 'tape_desk' ? 'playing' : phase,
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

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-[#050706] select-none">
      {/* 1999 Archival Film Darkroom Mandatory Startup Preloader (first entry only) */}
      {phase === 'title' && !bootComplete && (
        <TitleBootLoader
          coverImageUrl={activePreset.imageUrl}
          coverImageUrls={CAROUSEL_IMAGE_URLS}
          onComplete={handleBootComplete}
        />
      )}

      {/* Opening Story (Patrol -> 270p Buckshot Tape Desk) or 2-Act Bold Prologue Briefing */}
      {phase === 'intro' &&
        (runMode === 'prologue' ? (
          <PrologueBriefingOverlay onComplete={completePrologueBriefing} />
        ) : (
          <OpeningIntroOverlay
            onComplete={() =>
              openTapeDesk({
                mode: 'start',
                activeFloor: 1,
                clearedFloors: [],
                pendingCheckpoint: null,
              })
            }
          />
        ))}

      {/* Buckshot-Style 270p Darkroom Lamp VHS Desk Hub (start / floor_advance / death_retry) */}
      {phase === 'tape_desk' && tapeDeskState && (
        <TapeDeskOverlay
          mode={tapeDeskState.mode}
          activeFloor={tapeDeskState.activeFloor}
          previousFloor={tapeDeskState.previousFloor}
          clearedFloors={tapeDeskState.clearedFloors}
          deathLabel={tapeDeskState.deathLabel}
          onReadyToPlayFloor={enterFloorFromTapeDesk}
          onBackToTitle={() => {
            if (typeof window !== 'undefined') {
              const url = new URL(window.location.href);
              if (url.searchParams.has('desk') || url.searchParams.has('deskmode')) {
                url.searchParams.delete('desk');
                url.searchParams.delete('deskmode');
                window.history.replaceState({}, '', url.toString());
              }
            }
            ambientAudio.stop();
            setTapeDeskState(null);
            setTargetFloorOverride(null);
            setSavedCheckpoint(loadRunCheckpoint());
            setPrologueDone(loadPrologueCompleted());
            setPatrolSummary(null);
            setPhase('title');
            document.body.dataset.state = 'title';
            document.body.dataset.mode = 'title';
          }}
        />
      )}

      {/* ================= MINIMAL TITLE SCREEN (BUCKSHOT / INSCRYPTION STYLE) ================= */}
      {phase === 'title' && (
        <MinimalTitleScreen
          showTutorial={!prologueDone}
          checkpointFloor={savedCheckpoint?.floorNumber ?? null}
          isDesktop={isDesktopExe}
          webDownloadOnly={webDownloadOnly}
          autoFocusPrimary={bootComplete && !archiveOpen && !settingsOpen && !clipboardOpen}
          downloadUrl={WINDOWS_SETUP_EXE_URL}
          releasesUrl={WINDOWS_RELEASES_URL}
          versionLabel={APP_DISPLAY_VERSION}
          accentHex={activeMood.accentHex}
          logoVariant={titleLogoVariant}
          sceneLabel={activePreset.shortLabel}
          activeSlideIndex={slideIndex}
          totalSlides={COVER_PRESETS.length}
          backdrop={
            <CoverStage
              preset={activePreset}
              mood={activeMood}
              config={coverConfig}
              flashlightOn={flashlightOn}
              stompTimestamp={stompTimestamp}
              voltageCutTick={voltageCutTick}
              preloadUrls={CAROUSEL_IMAGE_URLS}
            />
          }
          onStartTutorial={() => startPrologueTutorial(true)}
          onStartPatrol={startPatrol}
          onContinueCheckpoint={
            savedCheckpoint ? () => continueFromCheckpoint(savedCheckpoint) : undefined
          }
          onOpenArchive={() => {
            ambientAudio.playPaperFlip();
            setArchiveOpen(true);
          }}
          onOpenSettings={() => {
            ambientAudio.playPaperFlip();
            setSettingsOpen(true);
          }}
          onQuit={isDesktopExe ? handleQuitDesktop : undefined}
        />
      )}

      {/* ================= PLAYING / PAUSED / GAMEOVER 1F–7F 3D CORRIDOR ================= */}
      {/* Unmounted while inside HD 3D `tape_desk` so only one WebGL context & audio bed runs at a time;
          still pre-mounted during `intro` for `prologue` so briefing hands off straight into 6F. */}
      {(phase === 'playing' ||
        phase === 'paused' ||
        phase === 'gameover' ||
        (phase === 'intro' && runMode === 'prologue')) && (
        <CorridorPreview
          key={sessionKey}
          mode={runMode}
          initialCheckpoint={runMode === 'patrol' ? resumeCheckpoint : null}
          initialFloor={runMode === 'patrol' ? (targetFloorOverride ?? undefined) : undefined}
          playTapeCorruptIntro={runMode === 'patrol' ? playTapeCorruptIntro : false}
          tapeIntroNonce={tapeIntroNonce}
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
          onRequestFloorAdvanceTapeDesk={(fromFloor, nextFloor, nextCheckpoint) => {
            setSavedCheckpoint(nextCheckpoint);
            openTapeDesk({
              mode: 'floor_advance',
              activeFloor: nextFloor,
              previousFloor: fromFloor,
              clearedFloors: buildClearedFloorsUpTo(fromFloor),
              pendingCheckpoint: nextCheckpoint,
            });
          }}
          onRequestDeathRetryTapeDesk={(floor, deathLabel) => {
            const latestCp = loadRunCheckpoint();
            const matchingCp = latestCp && latestCp.floorNumber === floor ? latestCp : null;
            setSavedCheckpoint(latestCp);
            openTapeDesk({
              mode: 'death_retry',
              activeFloor: floor,
              clearedFloors: buildClearedFloorsUpTo(floor - 1),
              deathLabel,
              pendingCheckpoint: matchingCp,
            });
          }}
          onCheckpointChange={setSavedCheckpoint}
          onPatrolSummaryChange={setPatrolSummary}
          onCompletePrologue={finishPrologueIntoMainIntro}
          onSkipPrologue={finishPrologueIntoMainIntro}
          onReturnTitle={() => {
            setClipboardOpen(false);
            setArchiveOpen(false);
            setSettingsOpen(false);
            setTapeDeskState(null);
            setTargetFloorOverride(null);
            setSavedCheckpoint(loadRunCheckpoint());
            setPrologueDone(loadPrologueCompleted());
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
      <UpdateProgressBar />
      <UpdatePromptModal />
      <OfflineIndicator />
    </main>
  );
}
