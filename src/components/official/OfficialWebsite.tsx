import {
  Component,
  type ErrorInfo,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { Camera, Flashlight, FlashlightOff, Volume2, VolumeX } from 'lucide-react';
import {
  CINEMA_ACTS,
  SITE_META,
  type CinemaActId,
} from '../../data/officialSiteData';
import { CinemaStageCanvas } from './webgl/CinemaStageCanvas';
import { useCinemaMotion } from './hooks/useCinemaMotion';
import { useCinemaAudio } from './hooks/useCinemaAudio';
import { OpeningCurtain } from './sections/OpeningCurtain';
import { ActHeroStage } from './sections/ActHeroStage';
import { ActPatrolRules } from './sections/ActPatrolRules';
import { ActStub044 } from './sections/ActStub044';
import { ActTapeVault } from './sections/ActTapeVault';
import { ActDarkroomGallery } from './sections/ActDarkroomGallery';
import { ActDownloadFinale } from './sections/ActDownloadFinale';
import { PatrolGadgets } from './widgets/PatrolGadgets';

gsap.registerPlugin(ScrollTrigger);

const SHORT_NAV_LABELS: Record<CinemaActId, string> = {
  'act-1-rain-gate': 'I 雨夜',
  'act-2-patrol-rules': 'II 守则',
  'act-3-stub-044': 'III 存根',
  'act-4-tape-desk': 'IV 选带',
  'act-5-darkroom-gallery': 'V 底片',
  'act-6-client-dispatch': 'VI 领单',
};

function formatPatrolClock(progress: number): string {
  const clamped = Math.max(0, Math.min(1, progress));
  // 00:05 (5 min) -> 05:55 (355 min) = 350 minutes = 21000 seconds
  const totalMin = Math.round(5 + clamped * 350);
  const hh = String(Math.floor(totalMin / 60)).padStart(2, '0');
  const mm = String(totalMin % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

interface StageBoundaryProps {
  children: ReactNode;
}
interface StageBoundaryState {
  failed: boolean;
}

class StageErrorBoundary extends Component<StageBoundaryProps, StageBoundaryState> {
  state: StageBoundaryState = { failed: false };

  static getDerivedStateFromError(): StageBoundaryState {
    return { failed: true };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo) {
    // Graceful DOM-only fallback when WebGL stage encounters an unexpected error.
  }

  render() {
    if (this.state.failed) return null;
    return this.props.children;
  }
}

export default function OfficialWebsite() {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const headerRef = useRef<HTMLElement | null>(null);
  const timecodeRef = useRef<HTMLSpanElement | null>(null);
  const ccdClockRef = useRef<HTMLSpanElement | null>(null);

  const { scrollVelocityRef, scrollToTarget, reducedMotion } = useCinemaMotion(true);
  const { ambientEnabled, toggleAmbient, playSfx } = useCinemaAudio();

  const [ccdMode, setCcdMode] = useState(false);
  const [flashlightOn, setFlashlightOn] = useState(true);
  const [activeAct, setActiveAct] = useState<CinemaActId>('act-1-rain-gate');
  const [glitchPulse, setGlitchPulse] = useState(0);
  const [trailerTrigger, setTrailerTrigger] = useState(0);
  const [photoTrigger, setPhotoTrigger] = useState(0);
  const [knockTrigger, setKnockTrigger] = useState(0);

  const toggleCcd = useCallback(() => {
    setCcdMode((prev) => !prev);
    playSfx('flashlight');
  }, [playSfx]);

  const toggleFlashlight = useCallback(() => {
    setFlashlightOn((prev) => !prev);
    playSfx('flashlight');
  }, [playSfx]);

  const triggerPhoto = useCallback(() => {
    setPhotoTrigger((n) => n + 1);
  }, []);

  const triggerKnock = useCallback(() => {
    setKnockTrigger((n) => n + 1);
  }, []);

  const getCurrentTimecode = useCallback(
    () => timecodeRef.current?.textContent?.trim() || '00:05',
    [],
  );

  // Global patrol shortcuts: [F2] CCD filter, [F] Flashlight toggle, [C] 1999 Polaroid capture, [R] Door knock
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;

      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === 'F2') {
        e.preventDefault();
        toggleCcd();
        return;
      }

      const key = e.key.toLowerCase();
      if (key === 'f') {
        e.preventDefault();
        toggleFlashlight();
        return;
      }

      if (document.querySelector('[role="dialog"][data-open="true"]')) {
        return;
      }

      if (key === 'c') {
        e.preventDefault();
        triggerPhoto();
        return;
      }

      if (key === 'r') {
        e.preventDefault();
        triggerKnock();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [toggleCcd, toggleFlashlight, triggerPhoto, triggerKnock]);

  // Track active act, frosted HUD state (>24px), and 00:05 -> 05:55 patrol clock with zero per-frame React rerenders
  useEffect(() => {
    if (!rootRef.current) return;

    const syncHeaderState = () => {
      if (headerRef.current) {
        headerRef.current.dataset.scrolled = window.scrollY > 24 ? 'true' : 'false';
      }
    };
    syncHeaderState();

    const ctx = gsap.context(() => {
      ScrollTrigger.create({
        trigger: rootRef.current,
        start: 'top top',
        end: 'bottom bottom',
        onUpdate: (self) => {
          const clock = formatPatrolClock(self.progress);
          if (timecodeRef.current) timecodeRef.current.textContent = clock;
          if (ccdClockRef.current) ccdClockRef.current.textContent = `1999 11 27  ${clock}`;
          syncHeaderState();
        },
      });

      const sections = gsap.utils.toArray<HTMLElement>('[data-act]', rootRef.current);
      sections.forEach((sec) => {
        const id = sec.dataset.act as CinemaActId | undefined;
        if (!id) return;
        ScrollTrigger.create({
          trigger: sec,
          start: 'top 52%',
          end: 'bottom 48%',
          onEnter: () => setActiveAct(id),
          onEnterBack: () => setActiveAct(id),
        });
      });
    }, rootRef);

    // Refresh ScrollTrigger once fonts / hero assets settle
    const onLoad = () => ScrollTrigger.refresh();
    window.addEventListener('load', onLoad);
    window.addEventListener('scroll', syncHeaderState, { passive: true });
    const refreshTimer = window.setTimeout(() => ScrollTrigger.refresh(), 400);

    return () => {
      window.removeEventListener('load', onLoad);
      window.removeEventListener('scroll', syncHeaderState);
      window.clearTimeout(refreshTimer);
      ctx.revert();
    };
  }, []);

  const handleGlitchPulse = useCallback(() => {
    setGlitchPulse((n) => n + 1);
  }, []);

  const handleWatchTrailer = useCallback(() => {
    scrollToTarget('#act-tape-desk');
    setTrailerTrigger((n) => n + 1);
  }, [scrollToTarget]);

  const handleScrollNext = useCallback(() => {
    scrollToTarget('#act-patrol-rules');
  }, [scrollToTarget]);

  const handleScrollTop = useCallback(() => {
    scrollToTarget('#act-rain-gate');
  }, [scrollToTarget]);

  return (
    <div
      ref={rootRef}
      data-ccd={ccdMode ? 'on' : 'off'}
      className="cine-root min-h-screen w-full"
    >
      {/* One-time tungsten shutter opening curtain (z-50, never blocks LCP) */}
      <OpeningCurtain reducedMotion={reducedMotion} />

      {/* Shared OGL WebGL stage (fixed z-20: flashlight beam, rain smear, CCD post, gallery planes) */}
      <StageErrorBoundary>
        <CinemaStageCanvas
          ccdMode={ccdMode}
          flashlightOn={flashlightOn}
          activeAct={activeAct}
          glitchPulse={glitchPulse}
          scrollVelocityRef={scrollVelocityRef}
          reducedMotion={reducedMotion}
        />
      </StageErrorBoundary>

      {/* Always-mounted 1999 Millennium CCD scanline & timestamp overlay (z-32, opacity-only toggle) */}
      <div
        aria-hidden="true"
        className="cine-ccd-layer pointer-events-none fixed inset-0 z-32"
      >
        <div className="cine-ccd-stamp font-mono-meter absolute right-6 bottom-6 text-[15px] font-bold sm:right-10 sm:bottom-8 sm:text-[18px]">
          <span ref={ccdClockRef}>1999 11 27  00:05</span>
        </div>
      </div>

      {/* Subtle 4-corner cinema viewfinder reticles (tucked cleanly below fixed HUD) */}
      <div aria-hidden="true" className="cine-corner top-[66px] left-4 border-t border-l hidden sm:block" />
      <div aria-hidden="true" className="cine-corner top-[66px] right-4 border-t border-r hidden sm:block" />
      <div aria-hidden="true" className="cine-corner bottom-4 left-4 border-b border-l hidden sm:block" />
      <div aria-hidden="true" className="cine-corner bottom-4 right-4 border-b border-r hidden sm:block" />

      {/* Persistent Restrained Viewfinder HUD (z-40 above WebGL, frosted darkroom backing on scroll) */}
      <header
        ref={headerRef}
        data-scrolled="false"
        className="cine-hud fixed inset-x-0 top-0 z-40 px-4 py-3 sm:px-8 sm:py-3.5 lg:px-12"
      >
        <div className="mx-auto flex max-w-[1380px] items-center justify-between gap-4">
          {/* Left: archive number & live patrol timecode */}
          <div className="flex items-center gap-3.5">
            <button
              type="button"
              onClick={handleScrollTop}
              className="cine-btn cursor-pointer text-left text-[13px] tracking-[0.2em] text-[#efe6d2]/92 hover:text-[#dfc284]"
            >
              {SITE_META.docNo}
            </button>
            <span aria-hidden="true" className="h-3.5 w-[1px] bg-[#efe6d2]/20" />
            <div
              aria-label="巡楼实时时间"
              className="font-mono-meter flex items-center gap-2 text-[12px] tracking-[0.16em] text-[#dfc284]"
            >
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 rounded-full bg-[#b83b31]"
              />
              <span ref={timecodeRef}>00:05</span>
              <span className="hidden text-[#9d9582] sm:inline">/ 05:55</span>
            </div>
          </div>

          {/* Center: 6-act quick navigation */}
          <nav aria-label="官网六幕章节导航" className="hidden items-center gap-5 xl:flex">
            {CINEMA_ACTS.map((act) => {
              const isCurrent = activeAct === act.id;
              return (
                <button
                  key={act.id}
                  type="button"
                  aria-current={isCurrent ? 'true' : undefined}
                  onClick={() => scrollToTarget(act.anchor)}
                  className="cine-hud-nav-btn relative cursor-pointer py-1 text-[12.5px] tracking-[0.14em] text-[#b4ab97] hover:text-[#efe6d2]"
                >
                  <span>{SHORT_NAV_LABELS[act.id]}</span>
                  <span
                    aria-hidden="true"
                    className="cine-hud-nav-tick absolute inset-x-0 -bottom-0.5 block h-[1px] bg-[#dfc284]"
                  />
                </button>
              );
            })}
          </nav>

          {/* Right: [F] Flashlight, [F2] CCD filter & Rain ambient sound switch */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleFlashlight}
              aria-pressed={flashlightOn}
              aria-label={flashlightOn ? '关闭铁壳手电筒' : '开启铁壳手电筒'}
              title={flashlightOn ? '关闭铁壳手电筒 (快捷键 F)' : '开启铁壳手电筒 (快捷键 F)'}
              className={`cine-btn hidden h-8 cursor-pointer items-center gap-1.5 border px-2.5 text-[12px] tracking-[0.1em] backdrop-blur-sm md:inline-flex ${
                flashlightOn
                  ? 'border-[#dfc284]/70 bg-[#dfc284]/14 text-[#f5e3b6]'
                  : 'border-[#9e2f28]/55 bg-[#1b0c0a]/78 text-[#df8c84] hover:border-[#dfc284]/60 hover:text-[#efe6d2]'
              }`}
            >
              {flashlightOn ? (
                <Flashlight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <FlashlightOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              )}
              <span className="font-mono-meter text-[11px] opacity-80">[F]</span>
              <span className="hidden lg:inline">{flashlightOn ? '手电开' : '手电关'}</span>
            </button>

            <button
              type="button"
              onClick={toggleCcd}
              aria-pressed={ccdMode}
              title="切换 1999 千禧 CCD 滤镜 (快捷键 F2)"
              className={`cine-btn inline-flex h-8 cursor-pointer items-center gap-1.5 border px-2.5 text-[12px] tracking-[0.1em] backdrop-blur-sm ${
                ccdMode
                  ? 'border-[#dfc284] bg-[#dfc284]/18 text-[#f7e7bf]'
                  : 'border-[#efe6d2]/20 bg-[#090b0a]/65 text-[#cbc2ad] hover:border-[#dfc284]/60 hover:text-[#efe6d2]'
              }`}
            >
              <Camera className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="font-mono-meter text-[11px] opacity-80">[F2]</span>
              <span className="hidden sm:inline">千禧滤镜</span>
            </button>

            <button
              type="button"
              onClick={toggleAmbient}
              aria-pressed={ambientEnabled}
              aria-label={ambientEnabled ? '关闭雨夜环境音' : '开启雨夜环境音'}
              title={ambientEnabled ? '关闭雨夜环境音' : '开启雨夜环境音（默认静音）'}
              className={`cine-btn inline-flex h-8 cursor-pointer items-center gap-1.5 border px-2.5 text-[12px] tracking-[0.1em] backdrop-blur-sm ${
                ambientEnabled
                  ? 'border-[#dfc284]/75 bg-[#151c18]/85 text-[#dfc284]'
                  : 'border-[#efe6d2]/20 bg-[#090b0a]/65 text-[#b4ab97] hover:border-[#efe6d2]/50 hover:text-[#efe6d2]'
              }`}
            >
              {ambientEnabled ? (
                <Volume2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <VolumeX className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              )}
              <span className="hidden sm:inline">{ambientEnabled ? '雨夜声开' : '雨夜静音'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Six Cinematic Acts */}
      <main>
        <ActHeroStage
          reducedMotion={reducedMotion}
          onWatchTrailer={handleWatchTrailer}
          onScrollNext={handleScrollNext}
        />
        <ActPatrolRules reducedMotion={reducedMotion} />
        <ActStub044 reducedMotion={reducedMotion} playSfx={playSfx} />
        <ActTapeVault
          reducedMotion={reducedMotion}
          trailerTrigger={trailerTrigger}
          playSfx={playSfx}
          onGlitchPulse={handleGlitchPulse}
        />
        <ActDarkroomGallery playSfx={playSfx} />
        <ActDownloadFinale onScrollTop={handleScrollTop} />
      </main>

      {/* Interactive 1999 patrol gadgets: [F] lights-off cue, [C] Polaroid capture, [R] door knock */}
      <PatrolGadgets
        activeAct={activeAct}
        flashlightOn={flashlightOn}
        ccdMode={ccdMode}
        reducedMotion={reducedMotion}
        photoTrigger={photoTrigger}
        knockTrigger={knockTrigger}
        getTimecode={getCurrentTimecode}
        onToggleFlashlight={toggleFlashlight}
        onTriggerPhoto={triggerPhoto}
        onTriggerKnock={triggerKnock}
        onGlitchPulse={handleGlitchPulse}
        playSfx={playSfx}
      />
    </div>
  );
}
