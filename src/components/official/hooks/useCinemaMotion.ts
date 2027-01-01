import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';
import 'lenis/dist/lenis.css';

gsap.registerPlugin(ScrollTrigger);

export interface CinemaMotionHandle {
  scrollVelocityRef: React.MutableRefObject<number>;
  scrollToTarget: (target: string | HTMLElement) => void;
  reducedMotion: boolean;
}

function readReducedMotionPreference(): boolean {
  if (typeof window === 'undefined') return false;
  const override = document.documentElement.dataset.motion;
  if (override === 'reduced') return true;
  if (override === 'full') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function expoOutCinema(t: number): number {
  return t >= 1 ? 1 : 1 - Math.pow(2, -10 * t);
}

/**
 * 电影级滚动与单时钟同步引擎：
 * - 统一以唯一 gsap.ticker + lagSmoothing(0) 驱动 Lenis({ lerp: 0.08, smoothWheel: true }) 与 ScrollTrigger.update
 * - 实时平滑写入 scrollVelocityRef 供 WebGL 宽银幕图面与雨丝倾角共享
 * - reducedMotion === true 或 enabled === false 时不启 Lenis，降级原生平滑滚动
 */
export function useCinemaMotion(enabled: boolean): CinemaMotionHandle {
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => readReducedMotionPreference());
  const scrollVelocityRef = useRef<number>(0);
  const lenisRef = useRef<Lenis | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setReducedMotion(readReducedMotionPreference());
    mediaQuery.addEventListener('change', onChange);
    return () => mediaQuery.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    if (!enabled || reducedMotion) {
      scrollVelocityRef.current = 0;
      lenisRef.current = null;
      return;
    }

    const lenis = new Lenis({
      lerp: 0.08,
      smoothWheel: true,
      wheelMultiplier: 0.9,
      autoRaf: false,
    });
    lenisRef.current = lenis;

    const unsubscribeScroll = lenis.on('scroll', () => {
      ScrollTrigger.update();
      const rawVel = Number.isFinite(lenis.velocity) ? lenis.velocity : 0;
      scrollVelocityRef.current += (rawVel - scrollVelocityRef.current) * 0.35;
    });

    const onTick = (time: number) => {
      lenis.raf(time * 1000);
      // 停止滚动后柔和衰减速度引用至 0，确保 WebGL 波浪彻底回平
      if (Math.abs(lenis.velocity) < 0.02) {
        scrollVelocityRef.current *= 0.84;
        if (Math.abs(scrollVelocityRef.current) < 0.005) {
          scrollVelocityRef.current = 0;
        }
      }
    };

    // 置顶优先级：每帧最先推进 Lenis 滚动，确保下游 ScrollTrigger 与 WebGL getBoundingClientRect 零帧滞后
    gsap.ticker.add(onTick, false, true);
    gsap.ticker.lagSmoothing(0);

    const onRefresh = () => ScrollTrigger.refresh();
    window.addEventListener('load', onRefresh);
    let cancelled = false;
    if (document.fonts?.ready) {
      document.fonts.ready.then(() => {
        if (!cancelled) ScrollTrigger.refresh();
      });
    }

    return () => {
      cancelled = true;
      window.removeEventListener('load', onRefresh);
      gsap.ticker.remove(onTick);
      gsap.ticker.lagSmoothing(500, 33);
      unsubscribeScroll();
      lenis.destroy();
      if (lenisRef.current === lenis) {
        lenisRef.current = null;
      }
      scrollVelocityRef.current = 0;
    };
  }, [enabled, reducedMotion]);

  const scrollToTarget = useCallback(
    (target: string | HTMLElement) => {
      if (typeof window === 'undefined') return;

      if (typeof target === 'string' && (target === '#top' || target === 'top')) {
        if (lenisRef.current) {
          lenisRef.current.scrollTo(0, { duration: 1.1, easing: expoOutCinema });
        } else {
          window.scrollTo({ top: 0, behavior: reducedMotion ? 'auto' : 'smooth' });
        }
        return;
      }

      const element =
        typeof target === 'string' ? document.querySelector<HTMLElement>(target) : target;
      if (!element) return;

      if (lenisRef.current) {
        lenisRef.current.scrollTo(element, {
          duration: 1.15,
          easing: expoOutCinema,
        });
      } else {
        element.scrollIntoView({
          behavior: reducedMotion ? 'auto' : 'smooth',
          block: 'start',
        });
      }
    },
    [reducedMotion],
  );

  return {
    scrollVelocityRef,
    scrollToTarget,
    reducedMotion,
  };
}
