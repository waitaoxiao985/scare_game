import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ambientAudio } from '../audio/ambientAudio';
import { mountTapeDeskScene, type TapeDeskSceneController } from '../scene/tapeDeskScene';
import {
  TAPE_DESK_ANIMATION_MS,
  advanceTapeDeskAnimation,
  createTapeDeskState,
  formatTapeCode,
  handleTapeDeskClick,
  triggerPrimaryTapeDeskAction,
  type TapeDeskClickTarget,
  type TapeDeskMode,
  type TapeDeskSfxCue,
  type TapeDeskState,
} from '../utils/tapeDeskEngine';

export interface TapeDeskOverlayProps {
  mode: TapeDeskMode;
  activeFloor: number;
  clearedFloors: number[];
  /** Optional override for the tape currently inside the VCR during `floor_advance`. */
  previousFloor?: number;
  deathLabel?: string;
  /** When true, skips the dark walk-in animation (player arrives already seated with lamp ON). */
  skipRoomIntro?: boolean;
  onReadyToPlayFloor: (floor: number) => void;
  onBackToTitle?: () => void;
}

const MODE_HEADER_LABEL: Record<TapeDeskMode, string> = {
  start: '档案暗室 · 启封播放',
  death_retry: '录像带卡带 · 倒带重来',
  floor_advance: '档案封存 · 更换下层录像带',
};

function playCueAudio(cue: TapeDeskSfxCue): void {
  if (!cue) return;
  ambientAudio.unlock();
  switch (cue) {
    case 'vcr_eject':
      ambientAudio.playVcrEject();
      break;
    case 'vcr_wrap_case':
      ambientAudio.playVcrWrapCase();
      break;
    case 'vcr_rewind_and_wrap':
      ambientAudio.playVcrRewind();
      break;
    case 'vcr_insert':
      ambientAudio.playVcrInsert();
      break;
  }
}

export const TapeDeskOverlay: React.FC<TapeDeskOverlayProps> = ({
  mode,
  activeFloor,
  clearedFloors,
  previousFloor,
  deathLabel,
  skipRoomIntro = false,
  onReadyToPlayFloor,
  onBackToTitle,
}) => {
  const clearedKey = clearedFloors.join(',');
  const [deskState, setDeskState] = useState<TapeDeskState>(() =>
    createTapeDeskState({
      mode,
      activeFloor,
      clearedFloors,
      previousFloor,
      deathLabel,
      skipRoomIntro,
    })
  );
  const [webglFallback, setWebglFallback] = useState(false);

  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const controllerRef = useRef<TapeDeskSceneController | null>(null);
  const stateRef = useRef<TapeDeskState>(deskState);
  const readyDispatchedRef = useRef(false);
  const fallbackTimerRef = useRef<number | null>(null);
  const onReadyRef = useRef(onReadyToPlayFloor);
  onReadyRef.current = onReadyToPlayFloor;

  stateRef.current = deskState;

  // Reset state if props change to a new ritual invocation
  useEffect(() => {
    readyDispatchedRef.current = false;
    const fresh = createTapeDeskState({
      mode,
      activeFloor,
      clearedFloors,
      previousFloor,
      deathLabel,
      skipRoomIntro,
    });
    stateRef.current = fresh;
    setDeskState(fresh);
    controllerRef.current?.syncState(fresh);
  }, [mode, activeFloor, clearedKey, previousFloor, deathLabel, skipRoomIntro]);

  // Publish read-only DOM probes for automated verification
  useEffect(() => {
    document.body.dataset.tapeDeskPhase = deskState.step;
    document.body.dataset.tapeDeskMode = deskState.mode;
    document.body.dataset.tapeDeskLamp = deskState.lampOn ? 'on' : 'off';
    return () => {
      delete document.body.dataset.tapeDeskPhase;
      delete document.body.dataset.tapeDeskMode;
      delete document.body.dataset.tapeDeskLamp;
    };
  }, [deskState.step, deskState.mode, deskState.lampOn]);

  const applyTransition = useCallback(
    (result: ReturnType<typeof handleTapeDeskClick> | ReturnType<typeof advanceTapeDeskAnimation>) => {
      stateRef.current = result.state;
      setDeskState(result.state);
      controllerRef.current?.syncState(result.state);
      if (result.sfxCue) {
        playCueAudio(result.sfxCue);
      }
      if (result.readyFloor !== null && !readyDispatchedRef.current) {
        readyDispatchedRef.current = true;
        onReadyRef.current(result.readyFloor);
      }
    },
    []
  );

  const handleTargetClick = useCallback(
    (target: TapeDeskClickTarget) => {
      const res = handleTapeDeskClick(stateRef.current, target);
      applyTransition(res);
    },
    [applyTransition]
  );

  const handleAnimComplete = useCallback(
    (completedStep: TapeDeskState['step']) => {
      if (stateRef.current.step !== completedStep) return;
      const res = advanceTapeDeskAnimation(stateRef.current);
      applyTransition(res);
    },
    [applyTransition]
  );

  const handlePrimaryShortcut = useCallback(() => {
    if (stateRef.current.step === 'entering_room') {
      ambientAudio.unlock();
      if (controllerRef.current) {
        controllerRef.current.accelerateEntry();
      } else {
        ambientAudio.playFlashlightClick(true);
        handleAnimComplete('entering_room');
      }
      return;
    }
    const res = triggerPrimaryTapeDeskAction(stateRef.current);
    applyTransition(res);
  }, [applyTransition, handleAnimComplete]);

  // Mount Buckshot-Roulette coarse-pixel 3D darkroom desk scene
  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) return;

    let ctrl: TapeDeskSceneController | null = null;
    try {
      ctrl = mountTapeDeskScene(host, stateRef.current, {
        onClickTarget: handleTargetClick,
        onAnimationComplete: handleAnimComplete,
        onRewrapPhaseWrap: () => {
          ambientAudio.unlock();
          ambientAudio.playVcrWrapCase();
        },
        onLampSwitchOn: () => {
          ambientAudio.unlock();
          ambientAudio.playFlashlightClick(true);
        },
      });
      controllerRef.current = ctrl;
      setWebglFallback(false);
    } catch {
      controllerRef.current = null;
      setWebglFallback(true);
    }

    return () => {
      controllerRef.current = null;
      ctrl?.dispose();
    };
  }, [handleTargetClick, handleAnimComplete]);

  // Fallback animation timer when WebGL is unavailable (e.g. headless CPU-only test runners)
  useEffect(() => {
    if (!webglFallback) return;
    if (fallbackTimerRef.current !== null) {
      window.clearTimeout(fallbackTimerRef.current);
      fallbackTimerRef.current = null;
    }
    const step = deskState.step;
    if (
      step === 'entering_room' ||
      step === 'animating_eject' ||
      step === 'animating_store' ||
      step === 'animating_rewrap' ||
      step === 'animating_insert' ||
      step === 'zoom_into_tv'
    ) {
      const ms = Math.round(TAPE_DESK_ANIMATION_MS[step] * 0.45);
      fallbackTimerRef.current = window.setTimeout(() => {
        if (step === 'entering_room') {
          ambientAudio.playFlashlightClick(true);
        } else if (step === 'animating_rewrap') {
          ambientAudio.playVcrWrapCase();
        }
        handleAnimComplete(step);
      }, ms);
    }
    return () => {
      if (fallbackTimerRef.current !== null) {
        window.clearTimeout(fallbackTimerRef.current);
        fallbackTimerRef.current = null;
      }
    };
  }, [webglFallback, deskState.step, handleAnimComplete]);

  // Keyboard accessibility & automation shortcut (`Enter` / `Space` accelerates entry or advances highlighted step)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (e.key === 'Enter' || e.key === ' ') {
        const activeTag = (document.activeElement?.tagName ?? '').toLowerCase();
        if (activeTag === 'button' && document.activeElement?.getAttribute('data-testid') === 'tape-desk-back-btn') {
          return;
        }
        e.preventDefault();
        handlePrimaryShortcut();
      } else if (e.key === 'Escape' && onBackToTitle && stateRef.current.step !== 'zoom_into_tv') {
        e.preventDefault();
        onBackToTitle();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handlePrimaryShortcut, onBackToTitle]);

  const isEntering = deskState.step === 'entering_room';
  const isZooming = deskState.step === 'zoom_into_tv' || deskState.step === 'done';
  const isFault = deskState.mode === 'death_retry' && (deskState.step === 'eject_old' || deskState.step === 'rewrap_failed');
  const canQuickSkipToFloor1 =
    !deskState.isAnimating &&
    deskState.step === 'pick_target' &&
    deskState.alternateTargets.some((t) => t.kind === 'tape' && t.floor === 1);

  return (
    <div
      data-testid="tape-desk-overlay"
      data-tape-desk-phase={deskState.step}
      className="fixed inset-0 z-40 select-none overflow-hidden bg-[#030305] text-[#e8dfc9]"
    >
      {/* 960x540 crisp pixel-retro 3D darkroom canvas */}
      <div
        ref={canvasHostRef}
        className="absolute inset-0 h-full w-full"
        aria-label="1999 暗室录像带桌 3D 交互场景"
      />

      {/* Graceful fallback card only if WebGL fails to initialize */}
      {webglFallback && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#090807] p-6">
          <div className="max-w-md border border-amber-500/30 bg-[#14110e]/95 p-6 text-center shadow-2xl">
            <p className="font-mono-meter text-xs tracking-[0.22em] text-amber-300/80">
              {formatTapeCode(deskState.targetFloor)} · 1999 ARCHIVE DESK
            </p>
            <p className="mt-3 text-base text-[#f0e5cc]">{deskState.promptText}</p>
            {(isEntering || (!deskState.isAnimating && deskState.expectedTarget)) && (
              <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={handlePrimaryShortcut}
                  className="border border-amber-400/60 bg-amber-500/15 px-5 py-2 text-sm text-amber-100 transition hover:bg-amber-500/25"
                >
                  {isEntering ? '落座并开灯' : '执行当前动作'}
                </button>
                {canQuickSkipToFloor1 && (
                  <button
                    type="button"
                    data-testid="tape-desk-skip-to-1f-fallback"
                    onClick={() => handleTargetClick({ kind: 'tape', floor: 1 })}
                    className="border border-stone-500/45 bg-stone-900/70 px-4 py-2 text-xs text-stone-200 transition hover:border-amber-300/60 hover:text-amber-100"
                  >
                    直接插入 01 · 1F（跳过教程）
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Smooth phosphor flash veil right as camera crosses the CRT glass */}
      <div
        className={`pointer-events-none absolute inset-0 bg-[#040706] transition-opacity duration-700 ${
          isZooming ? 'opacity-70' : 'opacity-0'
        }`}
        aria-hidden="true"
      />

      {/* Top HUD bar: restrained left archive tag + right back-to-title button */}
      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between px-6 py-5">
        <div className="flex flex-col gap-1.5">
          <div className="inline-flex items-center gap-2.5 border border-amber-200/15 bg-black/60 px-3.5 py-1.5 backdrop-blur-sm">
            <span
              className={`h-2 w-2 rounded-full ${
                isEntering
                  ? 'bg-stone-500'
                  : isFault
                    ? 'animate-pulse bg-red-500 shadow-[0_0_8px_rgba(239,68,68,0.9)]'
                    : 'bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.8)]'
              }`}
            />
            <span className="font-mono-meter text-xs tracking-[0.2em] text-amber-100/90">
              {MODE_HEADER_LABEL[deskState.mode]}
            </span>
            {deskState.totalSteps > 1 && (
              <span className="font-mono-meter border-l border-amber-200/20 pl-2.5 text-[11px] text-amber-200/65">
                {deskState.stepIndex} / {deskState.totalSteps}
              </span>
            )}
          </div>

          {deskState.deathLabel && deskState.mode === 'death_retry' && (
            <div className="inline-flex max-w-md items-center gap-2 border border-red-500/25 bg-red-950/55 px-3 py-1 text-xs text-red-200/90 backdrop-blur-sm">
              <span className="font-mono-meter text-[10px] tracking-widest text-red-400">JAM</span>
              <span className="truncate">{deskState.deathLabel}</span>
            </div>
          )}
        </div>

        {onBackToTitle && !isZooming && (
          <button
            type="button"
            data-testid="tape-desk-back-btn"
            onClick={onBackToTitle}
            className="pointer-events-auto border border-stone-500/35 bg-black/60 px-3.5 py-1.5 text-xs tracking-[0.16em] text-stone-300 backdrop-blur-sm transition hover:border-amber-300/50 hover:bg-black/80 hover:text-amber-100"
          >
            返回首页
          </button>
        )}
      </div>

      {/* Bottom-center cinematic 1-line interactive guide */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col items-center gap-1.5 px-4 pb-3.5">
        {deskState.feedbackHint && !deskState.isAnimating && (
          <div
            role="alert"
            className="border border-amber-400/35 bg-black/75 px-3.5 py-1 text-xs tracking-wide text-amber-200/95 backdrop-blur-sm"
          >
            {deskState.feedbackHint}
          </div>
        )}

        <div
          data-testid="tape-desk-prompt"
          role="status"
          aria-live="polite"
          className="flex items-center gap-3 border border-amber-100/20 bg-black/75 px-5 py-2 shadow-[0_10px_32px_rgba(0,0,0,0.65)] backdrop-blur-md"
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              isEntering
                ? 'animate-pulse bg-amber-200/70'
                : deskState.isAnimating
                  ? 'animate-ping bg-emerald-400'
                  : isFault
                    ? 'animate-pulse bg-red-400'
                    : 'bg-amber-300'
            }`}
          />
          <span className="text-sm tracking-[0.08em] text-[#f3ead4] sm:text-[15px]">
            {deskState.promptText}
          </span>
          {isEntering && (
            <span className="font-mono-meter hidden border border-amber-200/20 bg-amber-200/5 px-1.5 py-0.5 text-[10px] tracking-wider text-amber-200/65 sm:inline-block">
              点击 / 空格 加速
            </span>
          )}
          {!deskState.isAnimating && deskState.expectedTarget && (
            <span className="font-mono-meter hidden border border-amber-200/20 bg-amber-200/5 px-1.5 py-0.5 text-[10px] tracking-wider text-amber-200/70 sm:inline-block">
              Enter / 鼠标点击
            </span>
          )}
          {canQuickSkipToFloor1 && (
            <button
              type="button"
              data-testid="tape-desk-skip-to-1f-btn"
              onClick={() => handleTargetClick({ kind: 'tape', floor: 1 })}
              className="pointer-events-auto cursor-pointer border border-stone-400/35 bg-stone-900/70 px-2.5 py-0.5 text-[11px] tracking-[0.08em] text-stone-200/90 transition hover:border-amber-300/65 hover:bg-amber-500/15 hover:text-amber-100"
            >
              也可直点 01 · 1F 跳过教程
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
