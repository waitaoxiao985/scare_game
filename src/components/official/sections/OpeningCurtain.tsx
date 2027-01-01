import { useEffect, useRef, useState } from 'react';
import { gsap } from 'gsap';

const SESSION_KEY = 'xfl404_curtain_seen_v1';

interface OpeningCurtainProps {
  reducedMotion: boolean;
}

function shouldShowCurtainInitially(reducedMotion: boolean): boolean {
  if (typeof window === 'undefined') return false;
  if (reducedMotion) return false;
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('nocurtain') === '1') return false;
    if (window.sessionStorage.getItem(SESSION_KEY) === '1') return false;
  } catch {
    return false;
  }
  return true;
}

export function OpeningCurtain({ reducedMotion }: OpeningCurtainProps) {
  const [visible, setVisible] = useState<boolean>(() => shouldShowCurtainInitially(reducedMotion));
  const rootRef = useRef<HTMLDivElement | null>(null);
  const lineRef = useRef<HTMLDivElement | null>(null);
  const stampRef = useRef<HTMLDivElement | null>(null);
  const topShutterRef = useRef<HTMLDivElement | null>(null);
  const bottomShutterRef = useRef<HTMLDivElement | null>(null);
  const tlRef = useRef<gsap.core.Timeline | null>(null);

  const markDone = () => {
    try {
      window.sessionStorage.setItem(SESSION_KEY, '1');
    } catch {
      // ignore storage failures in private browsing
    }
    setVisible(false);
  };

  useEffect(() => {
    if (reducedMotion && visible) {
      markDone();
      return;
    }
    if (!visible || !rootRef.current) return;

    const ctx = gsap.context(() => {
      const tl = gsap.timeline({
        onComplete: markDone,
      });
      tlRef.current = tl;

      tl.fromTo(
        lineRef.current,
        { scaleX: 0, opacity: 0.4 },
        { scaleX: 1, opacity: 1, duration: 0.36, ease: 'power3.out' }
      )
        .fromTo(
          stampRef.current,
          { opacity: 0, y: 6 },
          { opacity: 1, y: 0, duration: 0.28, ease: 'power3.out' },
          0.12
        )
        .to(
          [lineRef.current, stampRef.current],
          { opacity: 0, duration: 0.22, ease: 'power2.out' },
          0.74
        )
        .to(
          topShutterRef.current,
          { yPercent: -100, duration: 0.56, ease: 'expo.inOut' },
          0.76
        )
        .to(
          bottomShutterRef.current,
          { yPercent: 100, duration: 0.56, ease: 'expo.inOut' },
          0.76
        );
    }, rootRef);

    return () => {
      tlRef.current = null;
      ctx.revert();
    };
  }, [visible, reducedMotion]);

  if (!visible) return null;

  const handleSkip = () => {
    tlRef.current?.kill();
    markDone();
  };

  return (
    <div
      ref={rootRef}
      role="presentation"
      aria-hidden="true"
      className="fixed inset-0 z-50 overflow-hidden select-none"
    >
      {/* Top & bottom cinema shutters that split apart on tungsten ignition */}
      <div
        ref={topShutterRef}
        className="absolute inset-x-0 top-0 h-1/2 bg-[#070908]"
      />
      <div
        ref={bottomShutterRef}
        className="absolute inset-x-0 bottom-0 h-1/2 bg-[#070908]"
      />

      {/* Tungsten filament horizontal strike */}
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-6">
        <div
          ref={lineRef}
          className="h-[1px] w-full max-w-[540px] origin-center bg-gradient-to-r from-transparent via-[#dfc284] to-transparent shadow-[0_0_24px_rgba(223,194,132,0.85)]"
        />
        <div
          ref={stampRef}
          className="mt-4 flex flex-col items-center gap-1 text-center"
        >
          <span className="font-mono-meter text-[13px] tracking-[0.3em] text-[#dfc284]">
            1999.11.27 · 00:05
          </span>
          <span className="font-kaiti-cn text-[13px] tracking-[0.38em] text-[#efe6d2]/75">
            合闸通电 · 幸福里四号楼
          </span>
        </div>
      </div>

      {/* Skip control so impatient visitors are never delayed */}
      <button
        type="button"
        onClick={handleSkip}
        className="cine-btn pointer-events-auto absolute top-5 right-6 z-10 cursor-pointer border border-[#efe6d2]/20 bg-[#090b0a]/75 px-3 py-1.5 text-[12px] tracking-[0.18em] text-[#efe6d2]/75 hover:border-[#dfc284]/60 hover:text-[#efe6d2]"
      >
        跳过开场
      </button>
    </div>
  );
}
