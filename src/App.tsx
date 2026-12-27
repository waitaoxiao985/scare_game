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
import { MultiplayerArena3D } from './components/MultiplayerArena3D';
import { MultiplayerHud } from './components/MultiplayerHud';
import { MultiplayerLobbyModal } from './components/MultiplayerLobbyModal';
import { OpeningIntroOverlay } from './components/OpeningIntroOverlay';
import { PrologueBriefingOverlay } from './components/PrologueBriefingOverlay';
import { SettingsModal } from './components/SettingsModal';
import { TapeDeskOverlay } from './components/TapeDeskOverlay';
import { Ue5EditionModal } from './components/Ue5EditionModal';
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
import {
  getDesktopUe5Api,
  shouldAutoLaunchUe5OnBoot,
  shouldDirectLaunchUe5OnTitleClick,
  type Ue5RuntimeState,
} from './utils/desktopUe5Bridge';
import { getDesktopUpdater, markBootHealthy, maybeCheckForUpdates } from './utils/desktopUpdater';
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
import {
  loadOpeningCinemaSeen,
  saveOpeningCinemaSeen,
  shouldAutoPlayOpeningCinema,
} from './utils/openingCinemaEngine';
import { parseCorruptIntroFromUrl } from './utils/corridorUrlParams';
import { resolvePrimaryTitleAction } from './utils/titleMenuNav';
import {
  resolveTitleAudioSync,
  shouldTriggerTitleGestureAudio,
} from './utils/titleAudioState';
import { TAPE_PROLOGUE_FLOOR, type TapeDeskMode } from './utils/tapeDeskEngine';
import { mpClientStore } from './multiplayer/mpClientStore';
import { mpWsClient } from './multiplayer/mpWsClient';

type GamePhase =
  | 'title'
  | 'intro'
  | 'tape_desk'
  | 'playing'
  | 'paused'
  | 'gameover'
  | 'multiplayer_lobby'
  | 'multiplayer_playing';
type RunMode = 'patrol' | 'prologue';

interface TapeDeskSessionState {
  mode: TapeDeskMode;
  activeFloor: number;
  previousFloor?: number;
  clearedFloors: number[];
  deathLabel?: string;
  skipRoomIntro?: boolean;
  pendingCheckpoint?: RunCheckpoint | null;
}

function buildClearedFloorsUpTo(maxClearedFloor: number, includePrologue = false): number[] {
  const out: number[] = [];
  if (includePrologue) {
    out.push(TAPE_PROLOGUE_FLOOR);
  }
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
  const rawFloorParam = params.get('floor');
  const rawFloor = rawFloorParam !== null ? Number(rawFloorParam) : Number.NaN;
  const defaultFloor = mode === 'floor_advance' ? 2 : 1;
  const activeFloor = Number.isFinite(rawFloor)
    ? Math.max(TAPE_PROLOGUE_FLOOR, Math.min(7, Math.round(rawFloor)))
    : defaultFloor;
  const skipRoomIntro = params.get('skiproom') === '1';

  if (mode === 'floor_advance') {
    const prevFloor = Math.max(TAPE_PROLOGUE_FLOOR, activeFloor - 1);
    return {
      mode,
      activeFloor,
      previousFloor: prevFloor,
      clearedFloors:
        prevFloor === TAPE_PROLOGUE_FLOOR
          ? [TAPE_PROLOGUE_FLOOR]
          : buildClearedFloorsUpTo(prevFloor, loadPrologueCompleted()),
      skipRoomIntro,
      pendingCheckpoint: null,
    };
  }
  if (mode === 'death_retry') {
    return {
      mode,
      activeFloor,
      clearedFloors: buildClearedFloorsUpTo(activeFloor - 1, loadPrologueCompleted()),
      deathLabel:
        activeFloor === TAPE_PROLOGUE_FLOOR
          ? '00 · 序章 录像带走带卡滞'
          : `${activeFloor}F 录像带走带卡滞`,
      skipRoomIntro,
      pendingCheckpoint: null,
    };
  }
  return {
    mode: 'start',
    activeFloor,
    clearedFloors:
      activeFloor === TAPE_PROLOGUE_FLOOR
        ? []
        : buildClearedFloorsUpTo(activeFloor - 1, loadPrologueCompleted()),
    skipRoomIntro,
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
  const willAutoPlayOpeningAfterBoot = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return shouldAutoPlayOpeningCinema({
      search: window.location.search,
      openingSeenBefore: loadOpeningCinemaSeen(),
      webDownloadOnly,
    });
  }, [webDownloadOnly]);

  // 标题字内部候选（定稿）：默认「旧门牌红漆 404」；?logo=ink 切换全篇骨白浓墨的备选方案。
  const titleLogoVariant = useMemo<'ink' | 'ember'>(() => {
    if (typeof window === 'undefined') return 'ember';
    return new URLSearchParams(window.location.search).get('logo') === 'ink' ? 'ink' : 'ember';
  }, []);

  const [phase, setPhase] = useState<GamePhase>(() => {
    if (isWebDownloadOnlyMode()) return 'title';
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('mp') === '1') {
        return 'multiplayer_lobby';
      }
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
      if (
        params.get('skipboot') === '1' &&
        shouldAutoPlayOpeningCinema({
          search: window.location.search,
          openingSeenBefore: loadOpeningCinemaSeen(),
          webDownloadOnly: false,
        })
      ) {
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
        params.get('mp') === '1' ||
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
  const [ue5ModalOpen, setUe5ModalOpen] = useState(false);
  const [ue5State, setUe5State] = useState<Ue5RuntimeState | null>(null);
  const [ue5LaunchError, setUe5LaunchError] = useState<string | null>(null);
  const [bootHealthyDone, setBootHealthyDone] = useState(false);
  const [gameSettings, setGameSettings] = useState<GameSettings>(() => loadGameSettings());
  const [audioOn, setAudioOn] = useState(false);
  const [hasTitleGesture, setHasTitleGesture] = useState(false);
  const [titleAudioDismissed, setTitleAudioDismissed] = useState(false);
  const [muted, setMuted] = useState(() => ambientAudio.isMuted());
  const [flashlightOn, setFlashlightOn] = useState(true);
  const [stompTimestamp, setStompTimestamp] = useState(0);

  const desktopBridge = useMemo(() => getDesktopBridge(), []);
  const isDesktopExe = desktopBridge !== null;
  const ue5Api = useMemo(() => getDesktopUe5Api(), []);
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
    document.body.dataset.mode =
      phase === 'title'
        ? 'title'
        : phase === 'multiplayer_lobby' || phase === 'multiplayer_playing'
          ? 'multiplayer'
          : runMode;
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

  // 更新后首次启动：预载完成即视为“启动健康”（兼容首次自动进开场电影与直接进标题页）。
  // 先完成 markBootHealthy() 确保 Electron 自更新启动保护恒通过，随后才允许 UE 5.9 自动直进。
  const bootHealthyReportedRef = useRef(false);
  useEffect(() => {
    if (!isDesktopExe || bootHealthyReportedRef.current) return;
    if (!bootComplete) return;
    bootHealthyReportedRef.current = true;
    const updater = getDesktopUpdater();
    if (updater) {
      void updater
        .markBootHealthy()
        .catch(() => {})
        .finally(() => {
          setBootHealthyDone(true);
        });
    } else {
      markBootHealthy();
      setBootHealthyDone(true);
    }
  }, [bootComplete, isDesktopExe]);

  // 订阅桌面端 UE 5.9 运行时状态（仅 Electron 桌面端存在）
  useEffect(() => {
    if (!ue5Api) return;
    let cancelled = false;
    const unsubscribe = ue5Api.onState((next) => {
      if (!cancelled) {
        setUe5State(next);
        if (next.stage !== 'ready') {
          setUe5LaunchError(null);
        }
      }
    });
    void ue5Api
      .getState()
      .then((next) => {
        if (!cancelled) setUe5State(next);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [ue5Api]);

  const handleLaunchUe5 = useCallback(async () => {
    if (!ue5Api) return;
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    setUe5LaunchError(null);
    ambientAudio.stopTitleBgm(0.15);
    ambientAudio.stop();
    setAudioOn(false);
    try {
      const result = await ue5Api.launch();
      if (result && !result.ok) {
        setUe5LaunchError(result.error || '虚幻 5 客户端启动失败，请重试。');
        setUe5ModalOpen(true);
      }
    } catch (err) {
      setUe5LaunchError(
        err instanceof Error && err.message ? err.message : '虚幻 5 客户端启动失败，请重试。'
      );
      setUe5ModalOpen(true);
    }
  }, [ue5Api]);

  const handleUe5PrimaryAction = useCallback(() => {
    if (!ue5Api) return;
    if (shouldDirectLaunchUe5OnTitleClick(ue5State)) {
      void handleLaunchUe5();
      return;
    }
    ambientAudio.playPaperFlip();
    setUe5ModalOpen(true);
  }, [ue5Api, ue5State, handleLaunchUe5]);

  // 当用户启用「下次打开客户端自动直进虚幻 5 版」且 markBootHealthy() 已完成后，仅在本次启动自动拉起一次 UE 5.9
  const ue5AutoLaunchAttemptedRef = useRef(false);
  useEffect(() => {
    if (!ue5Api || !bootHealthyDone || phase !== 'title' || webDownloadOnly) return;
    const suppressFromUrl =
      typeof window !== 'undefined' &&
      (() => {
        const params = new URLSearchParams(window.location.search);
        return (
          params.get('autostart') === '1' ||
          params.get('prologue') === '1' ||
          params.get('desk') === '1' ||
          params.get('intro') === '1' ||
          params.get('mp') === '1' ||
          params.get('noue5auto') === '1'
        );
      })();
    if (
      !shouldAutoLaunchUe5OnBoot(ue5State, ue5AutoLaunchAttemptedRef.current, {
        bootHealthyReported: bootHealthyDone,
        suppressFromUrl,
      })
    ) {
      return;
    }
    ue5AutoLaunchAttemptedRef.current = true;
    void handleLaunchUe5();
  }, [ue5Api, ue5State, bootHealthyDone, phase, webDownloadOnly, handleLaunchUe5]);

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
    setUe5ModalOpen(false);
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
    setUe5ModalOpen(false);
    setRunMode('patrol');
    setTapeDeskState(next);
    setPhase('tape_desk');
    document.body.dataset.state = 'tape_desk';
    document.body.dataset.mode = 'patrol';
  }, []);

  const startPrologueTutorial = useCallback((withBriefing = true) => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    setTapeDeskState(null);
    setTargetFloorOverride(null);
    setClipboardOpen(false);
    setArchiveOpen(false);
    setSettingsOpen(false);
    setUe5ModalOpen(false);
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

  const enterFloorFromTapeDesk = useCallback(
    (floor: number) => {
      const currentDesk = tapeDeskState;
      const roundedFloor = Math.round(floor);
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      if (typeof window !== 'undefined') {
        const url = new URL(window.location.href);
        if (
          url.searchParams.has('desk') ||
          url.searchParams.has('deskmode') ||
          url.searchParams.has('skiproom') ||
          url.searchParams.has('stress') ||
          url.searchParams.has('ghost') ||
          url.searchParams.has('intro') ||
          url.searchParams.has('prologue')
        ) {
          url.searchParams.delete('desk');
          url.searchParams.delete('deskmode');
          url.searchParams.delete('skiproom');
          url.searchParams.delete('stress');
          url.searchParams.delete('ghost');
          url.searchParams.delete('intro');
          url.searchParams.delete('prologue');
          window.history.replaceState({}, '', url.toString());
        }
      }

      // 方案 A：桌面插入「00 · 老周 11.24 失联实录」直接切入 6F 序章（跳过冗余文字简报）
      if (roundedFloor === TAPE_PROLOGUE_FLOOR) {
        startPrologueTutorial(false);
        return;
      }

      const clampedFloor = Math.max(1, Math.min(7, roundedFloor));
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
    [tapeDeskState, startPrologueTutorial]
  );

  const continueFromCheckpoint = useCallback(
    (cp?: RunCheckpoint | null) => {
      const targetCp = cp ?? loadRunCheckpoint();
      if (!targetCp) return;
      const donePrologue = loadPrologueCompleted();
      setPrologueDone(donePrologue);
      setSavedCheckpoint(targetCp);
      openTapeDesk({
        mode: 'start',
        activeFloor: targetCp.floorNumber,
        clearedFloors: buildClearedFloorsUpTo(targetCp.floorNumber - 1, donePrologue),
        pendingCheckpoint: targetCp,
      });
    },
    [openTapeDesk]
  );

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

  const finishPrologueToTapeDesk = useCallback(() => {
    savePrologueCompleted();
    setPrologueDone(true);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (url.searchParams.has('prologue')) {
        url.searchParams.delete('prologue');
        window.history.replaceState({}, '', url.toString());
      }
    }
    // 序章完成后作废旧楼层存档，直接回到已落座开灯的暗室录像带桌：
    // 亲手拔出「00 · 序章」封存入托盘，再拿起「01 · 1F」开始陈默正篇巡楼。
    clearRunCheckpoint();
    setSavedCheckpoint(null);
    setResumeCheckpoint(null);
    setTargetFloorOverride(null);
    openTapeDesk({
      mode: 'floor_advance',
      previousFloor: TAPE_PROLOGUE_FLOOR,
      activeFloor: 1,
      clearedFloors: [TAPE_PROLOGUE_FLOOR],
      skipRoomIntro: true,
      pendingCheckpoint: null,
    });
  }, [openTapeDesk]);

  const handleOpeningCinemaComplete = useCallback(() => {
    saveOpeningCinemaSeen();
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (url.searchParams.has('intro')) {
        url.searchParams.delete('intro');
        window.history.replaceState({}, '', url.toString());
      }
    }
    const donePrologue = loadPrologueCompleted();
    setPrologueDone(donePrologue);
    // 开场电影第 4 幕已经完成第一人称入暗室落座并开台灯，直接无缝衔接已亮灯桌面，绝不重复落座！
    openTapeDesk({
      mode: 'start',
      activeFloor: donePrologue ? 1 : TAPE_PROLOGUE_FLOOR,
      clearedFloors: donePrologue ? [TAPE_PROLOGUE_FLOOR] : [],
      skipRoomIntro: true,
      pendingCheckpoint: null,
    });
  }, [openTapeDesk]);

  const replayOpeningCinema = useCallback(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    ambientAudio.stopTitleBgm(0.25);
    ambientAudio.stop();
    setAudioOn(false);
    setClipboardOpen(false);
    setArchiveOpen(false);
    setSettingsOpen(false);
    setUe5ModalOpen(false);
    setTapeDeskState(null);
    setTargetFloorOverride(null);
    setRunMode('patrol');
    setPhase('intro');
    document.body.dataset.state = 'intro';
    document.body.dataset.mode = 'patrol';
  }, []);

  const openMultiplayerLobby = useCallback(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    if (typeof document !== 'undefined' && document.pointerLockElement) {
      document.exitPointerLock?.();
    }
    ambientAudio.stopTitleBgm(0.3);
    ambientAudio.stop();
    setAudioOn(false);
    setClipboardOpen(false);
    setArchiveOpen(false);
    setSettingsOpen(false);
    setUe5ModalOpen(false);
    setTapeDeskState(null);
    setTargetFloorOverride(null);
    setPhase('multiplayer_lobby');
    document.body.dataset.state = 'multiplayer_lobby';
    document.body.dataset.mode = 'multiplayer';
  }, []);

  const enterMultiplayerArena = useCallback(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    ambientAudio.stopTitleBgm(0.2);
    ambientAudio.stop();
    setAudioOn(false);
    setClipboardOpen(false);
    setArchiveOpen(false);
    setSettingsOpen(false);
    setPhase('multiplayer_playing');
    document.body.dataset.state = 'multiplayer_playing';
    document.body.dataset.mode = 'multiplayer';
  }, []);

  const returnToTitleFromMultiplayer = useCallback(() => {
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (url.searchParams.has('mp')) {
        url.searchParams.delete('mp');
        window.history.replaceState({}, '', url.toString());
      }
    }
    mpWsClient.disconnect();
    void window.desktopGame?.multiplayer?.stopHost().catch(() => {});
    mpClientStore.resetAll();
    ambientAudio.stop();
    setSavedCheckpoint(loadRunCheckpoint());
    setPrologueDone(loadPrologueCompleted());
    setPatrolSummary(null);
    setPhase('title');
    document.body.dataset.state = 'title';
    document.body.dataset.mode = 'title';
  }, []);

  const returnToLobbyFromMultiplayer = useCallback(() => {
    mpClientStore.resetMatchState();
    openMultiplayerLobby();
  }, [openMultiplayerLobby]);

  const startPatrol = useCallback(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    clearRunCheckpoint();
    setSavedCheckpoint(null);
    setResumeCheckpoint(null);
    const donePrologue = loadPrologueCompleted();
    setPrologueDone(donePrologue);
    openTapeDesk({
      mode: 'start',
      activeFloor: donePrologue ? 1 : TAPE_PROLOGUE_FLOOR,
      clearedFloors: donePrologue ? [TAPE_PROLOGUE_FLOOR] : [],
      skipRoomIntro: false,
      pendingCheckpoint: null,
    });
  }, [openTapeDesk]);

  const handleBootComplete = useCallback(() => {
    setBootComplete(true);
    const search = typeof window !== 'undefined' ? window.location.search : '';
    const autoPlayOpening = shouldAutoPlayOpeningCinema({
      search,
      openingSeenBefore: loadOpeningCinemaSeen(),
      webDownloadOnly,
    });
    if (autoPlayOpening) {
      ambientAudio.stopTitleBgm(0.25);
      ambientAudio.stop();
      setAudioOn(false);
      setRunMode('patrol');
      setPhase('intro');
      document.body.dataset.state = 'intro';
      document.body.dataset.mode = 'patrol';
      return;
    }
    if (
      ambientAudio.isTitleBgmActive() &&
      ambientAudio.isUnlocked() &&
      !titleAudioDismissed
    ) {
      setAudioOn(true);
    }
  }, [titleAudioDismissed, webDownloadOnly]);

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
        phase !== 'multiplayer_lobby' &&
        phase !== 'multiplayer_playing' &&
        bootComplete &&
        !settingsOpen &&
        !ue5ModalOpen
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
        !ue5ModalOpen &&
        bootComplete &&
        phase !== 'intro' &&
        phase !== 'tape_desk' &&
        phase !== 'multiplayer_lobby' &&
        phase !== 'multiplayer_playing' &&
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

      if (
        phase === 'title' &&
        bootComplete &&
        !clipboardOpen &&
        !archiveOpen &&
        !settingsOpen &&
        !ue5ModalOpen
      ) {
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
    ue5ModalOpen,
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
      phase:
        phase === 'tape_desk' ||
        phase === 'multiplayer_lobby' ||
        phase === 'multiplayer_playing'
          ? 'playing'
          : phase,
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
      ambientAudio.stopTitleBgm(phase === 'intro' ? 0.25 : phase === 'title' ? 0.35 : 1.4);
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

      {/* Opening Cinema (1080p 1999 Film -> Seated Lit Tape Desk) or 2-Act Prologue Briefing */}
      {phase === 'intro' &&
        (runMode === 'prologue' ? (
          <PrologueBriefingOverlay onComplete={completePrologueBriefing} />
        ) : (
          <OpeningIntroOverlay
            masterVolume={gameSettings.masterVolume}
            muted={muted}
            onComplete={handleOpeningCinemaComplete}
          />
        ))}

      {/* Buckshot-Style 540p Darkroom Lamp VHS Desk Hub (start / floor_advance / death_retry) */}
      {phase === 'tape_desk' && tapeDeskState && (
        <TapeDeskOverlay
          mode={tapeDeskState.mode}
          activeFloor={tapeDeskState.activeFloor}
          previousFloor={tapeDeskState.previousFloor}
          clearedFloors={tapeDeskState.clearedFloors}
          deathLabel={tapeDeskState.deathLabel}
          skipRoomIntro={tapeDeskState.skipRoomIntro}
          onReadyToPlayFloor={enterFloorFromTapeDesk}
          onBackToTitle={() => {
            if (typeof window !== 'undefined') {
              const url = new URL(window.location.href);
              if (
                url.searchParams.has('desk') ||
                url.searchParams.has('deskmode') ||
                url.searchParams.has('skiproom')
              ) {
                url.searchParams.delete('desk');
                url.searchParams.delete('deskmode');
                url.searchParams.delete('skiproom');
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
      {/* Avoid mounting MinimalTitleScreen behind TitleBootLoader on first launch so its 380ms
          fade-out transitions cleanly through pure cinema black straight into OpeningIntroOverlay. */}
      {phase === 'title' && (bootComplete || !willAutoPlayOpeningAfterBoot) && (
        <MinimalTitleScreen
          showTutorial={!prologueDone}
          checkpointFloor={savedCheckpoint?.floorNumber ?? null}
          isDesktop={isDesktopExe}
          webDownloadOnly={webDownloadOnly}
          autoFocusPrimary={
            bootComplete && !archiveOpen && !settingsOpen && !clipboardOpen && !ue5ModalOpen
          }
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
          ue5State={ue5State}
          hasUe5Edition={ue5Api !== null}
          onUe5PrimaryAction={ue5Api ? handleUe5PrimaryAction : undefined}
          onOpenUe5Modal={
            ue5Api
              ? () => {
                  ambientAudio.playPaperFlip();
                  setUe5ModalOpen(true);
                }
              : undefined
          }
          onOpenMultiplayer={openMultiplayerLobby}
          onContinueCheckpoint={
            savedCheckpoint ? () => continueFromCheckpoint(savedCheckpoint) : undefined
          }
          onReplayOpening={replayOpeningCinema}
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
            const donePrologue = loadPrologueCompleted();
            setSavedCheckpoint(nextCheckpoint);
            openTapeDesk({
              mode: 'floor_advance',
              activeFloor: nextFloor,
              previousFloor: fromFloor,
              clearedFloors: buildClearedFloorsUpTo(fromFloor, donePrologue),
              pendingCheckpoint: nextCheckpoint,
            });
          }}
          onRequestDeathRetryTapeDesk={(floor, deathLabel) => {
            const donePrologue = loadPrologueCompleted();
            const latestCp = loadRunCheckpoint();
            const matchingCp = latestCp && latestCp.floorNumber === floor ? latestCp : null;
            setSavedCheckpoint(latestCp);
            openTapeDesk({
              mode: 'death_retry',
              activeFloor: floor,
              clearedFloors: buildClearedFloorsUpTo(floor - 1, donePrologue),
              deathLabel,
              pendingCheckpoint: matchingCp,
            });
          }}
          onCheckpointChange={setSavedCheckpoint}
          onPatrolSummaryChange={setPatrolSummary}
          onCompletePrologue={finishPrologueToTapeDesk}
          onSkipPrologue={finishPrologueToTapeDesk}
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

      {/* ================= MULTIPLAYER LOBBY & 540P TOP-DOWN ARENA ================= */}
      {phase === 'multiplayer_lobby' && (
        <MultiplayerLobbyModal
          onClose={returnToTitleFromMultiplayer}
          onEnterArena={enterMultiplayerArena}
        />
      )}

      {phase === 'multiplayer_playing' && (
        <div className="relative h-full w-full overflow-hidden bg-[#050506]">
          <MultiplayerArena3D className="absolute inset-0 h-full w-full" />
          <MultiplayerHud
            onLeaveToTitle={returnToTitleFromMultiplayer}
            onReturnToLobby={returnToLobbyFromMultiplayer}
          />
        </div>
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
      {ue5Api && (
        <Ue5EditionModal
          open={ue5ModalOpen}
          state={ue5State}
          launchError={ue5LaunchError}
          onClose={() => {
            setUe5LaunchError(null);
            setUe5ModalOpen(false);
          }}
          onCheck={() => {
            setUe5LaunchError(null);
            void ue5Api
              .check()
              .then(setUe5State)
              .catch(() => {});
          }}
          onDownload={() => {
            setUe5LaunchError(null);
            void ue5Api
              .download()
              .then(setUe5State)
              .catch(() => {});
          }}
          onCancel={() => {
            void ue5Api
              .cancel()
              .then(setUe5State)
              .catch(() => {});
          }}
          onLaunch={() => {
            void handleLaunchUe5();
          }}
          onToggleAutoLaunch={(enabled) => {
            void ue5Api
              .setAutoLaunch(enabled)
              .then(setUe5State)
              .catch(() => {});
          }}
          onOpenFolder={() => {
            void ue5Api.openFolder().catch(() => {});
          }}
        />
      )}
      <UpdateProgressBar />
      <UpdatePromptModal />
      <OfflineIndicator />
    </main>
  );
}
