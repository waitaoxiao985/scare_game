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

    let snapLockUntil = 0;

    const tryHeroAct2Snap = (
      deltaY: number,
      event: Event,
      scrollToY: (top: number) => void,
      currentY: number,
    ): boolean => {
      if (Math.abs(deltaY) < 4) return false;
      if (
        document.body.style.overflow === 'hidden' ||
        document.querySelector('[role="dialog"][data-open="true"]')
      ) {
        return false;
      }

      const now = performance.now();
      if (now < snapLockUntil) {
        if (event.cancelable) event.preventDefault();
        return true;
      }

      const act2 = document.getElementById('act-patrol-rules');
      if (!act2) return false;

      const act2Top = Math.round(act2.getBoundingClientRect().top + window.scrollY);
      if (act2Top < 200) return false;

      // 第一页（首屏）向下滚一下 -> 自动丝滑切至第二页顶端
      if (deltaY > 4 && currentY < act2Top - 80) {
        if (event.cancelable) event.preventDefault();
        snapLockUntil = now + 980;
        scrollToY(act2Top);
        return true;
      }

      // 第二页起手位置向上滚一下 -> 自动丝滑退回第一页顶端
      if (deltaY < -4 && currentY > 4 && currentY <= act2Top + 48) {
        if (event.cancelable) event.preventDefault();
        snapLockUntil = now + 980;
        scrollToY(0);
        return true;
      }

      return false;
    };

    if (!enabled || reducedMotion) {
      scrollVelocityRef.current = 0;
      lenisRef.current = null;
      if (!enabled) return;

      const onWheelReduced = (e: WheelEvent) => {
        if (e.ctrlKey || e.metaKey) return;
        const snapped = tryHeroAct2Snap(
          e.deltaY,
          e,
          (top) => window.scrollTo({ top, behavior: 'auto' }),
          window.scrollY,
        );
        if (snapped) e.stopImmediatePropagation();
      };
      window.addEventListener('wheel', onWheelReduced, { passive: false, capture: true });
      return () => {
        window.removeEventListener('wheel', onWheelReduced, true);
      };
    }

    let lenisInstance: Lenis | null = null;
    const lenis = new Lenis({
      lerp: 0.08,
      smoothWheel: true,
      wheelMultiplier: 0.9,
      autoRaf: false,
      virtualScroll: (data) => {
        const { deltaY, event } = data;
        if (!event.type.includes('wheel')) return true;
        if ('ctrlKey' in event && (event.ctrlKey || event.metaKey)) return true;
        const currentY = lenisInstance ? lenisInstance.scroll : window.scrollY;
        const snapped = tryHeroAct2Snap(
          deltaY,
          event,
          (top) => {
            lenisInstance?.scrollTo(top, {
              duration: 0.92,
              easing: expoOutCinema,
              lock: true,
              force: true,
            });
          },
          currentY,
        );
        return !snapped;
      },
    });
    lenisInstance = lenis;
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
