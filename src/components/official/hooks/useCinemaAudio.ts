import { useCallback, useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { SITE_MEDIA } from '../../../data/officialSiteData';

export type SiteSfxId = 'flashlight' | 'tapeInsert' | 'stamp' | 'meterArc';

export interface CinemaAudioHandle {
  ambientEnabled: boolean;
  toggleAmbient: () => void;
  playSfx: (id: SiteSfxId) => void;
}

interface SfxConfig {
  readonly src: string;
  readonly volume: number;
}

const AMBIENT_TARGET_VOLUME = 0.34;
const SFX_POOL_SIZE = 2;

const SFX_MAP: Record<SiteSfxId, SfxConfig> = {
  flashlight: { src: SITE_MEDIA.audio.sfxFlashlightClick.src, volume: 0.28 },
  tapeInsert: { src: SITE_MEDIA.audio.sfxTapeInsert.src, volume: 0.36 },
  stamp: { src: SITE_MEDIA.audio.sfxStampShutter.src, volume: 0.42 },
  meterArc: { src: SITE_MEDIA.audio.sfxMeterArc.src, volume: 0.3 },
};

/**
 * 官网实录音频控制器：
 * - 100% 通过 HTMLAudioElement 播放 SITE_MEDIA.audio 中真实录制的 5 条 MP3（严禁 Web Audio 合成）
 * - 雨夜环境音默认静音，开启/关闭均平滑淡入淡出
 * - 页面切后台自动暂停环境音，切回自动恢复
 * - 所有 play() 均静默处理浏览器 autoplay 策略拦截，绝不抛出未捕获异常
 */
export function useCinemaAudio(): CinemaAudioHandle {
  const [ambientEnabled, setAmbientEnabled] = useState<boolean>(false);

  const ambientEnabledRef = useRef<boolean>(false);
  const ambientAudioRef = useRef<HTMLAudioElement | null>(null);
  const volumeProxyRef = useRef<{ value: number }>({ value: 0 });
  const fadeTweenRef = useRef<gsap.core.Tween | null>(null);
  const pausedByVisibilityRef = useRef<boolean>(false);

  // 每种交互音效保留 2 声道循环池，避免快速连击截断或内存泄漏
  const sfxPoolsRef = useRef<Partial<Record<SiteSfxId, HTMLAudioElement[]>>>({});
  const sfxCursorRef = useRef<Record<SiteSfxId, number>>({
    flashlight: 0,
    tapeInsert: 0,
    stamp: 0,
    meterArc: 0,
  });

  const getOrCreateAmbient = useCallback((): HTMLAudioElement | null => {
    if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
    if (!ambientAudioRef.current) {
      const audio = new Audio();
      audio.preload = 'none';
      audio.loop = SITE_MEDIA.audio.ambientRain.loop;
      audio.volume = 0;
      audio.src = SITE_MEDIA.audio.ambientRain.src;
      ambientAudioRef.current = audio;
    }
    return ambientAudioRef.current;
  }, []);

  const fadeAmbientTo = useCallback(
    (targetVolume: number, duration: number, onComplete?: () => void) => {
      const audio = ambientAudioRef.current;
      if (!audio) return;
      fadeTweenRef.current?.kill();
      volumeProxyRef.current.value = audio.volume;
      fadeTweenRef.current = gsap.to(volumeProxyRef.current, {
        value: targetVolume,
        duration,
        ease: 'power2.out',
        onUpdate: () => {
          if (ambientAudioRef.current) {
            ambientAudioRef.current.volume = gsap.utils.clamp(0, 1, volumeProxyRef.current.value);
          }
        },
        onComplete,
      });
    },
    [],
  );

  const toggleAmbient = useCallback(() => {
    const next = !ambientEnabledRef.current;
    const audio = getOrCreateAmbient();
    if (!audio) return;

    if (next) {
      ambientEnabledRef.current = true;
      pausedByVisibilityRef.current = false;
      setAmbientEnabled(true);

      if (document.hidden) {
        pausedByVisibilityRef.current = true;
        return;
      }

      const playPromise = audio.play();
      if (playPromise && typeof playPromise.then === 'function') {
        playPromise
          .then(() => {
            if (ambientEnabledRef.current && !document.hidden) {
              fadeAmbientTo(AMBIENT_TARGET_VOLUME, 0.9);
            }
          })
          .catch(() => {
            // 遇 autoplay 限制静默回退静音态
            ambientEnabledRef.current = false;
            setAmbientEnabled(false);
          });
      } else {
        fadeAmbientTo(AMBIENT_TARGET_VOLUME, 0.9);
      }
    } else {
      ambientEnabledRef.current = false;
      pausedByVisibilityRef.current = false;
      setAmbientEnabled(false);
      fadeAmbientTo(0, 0.45, () => {
        if (!ambientEnabledRef.current) {
          ambientAudioRef.current?.pause();
        }
      });
    }
  }, [fadeAmbientTo, getOrCreateAmbient]);

  const playSfx = useCallback((id: SiteSfxId) => {
    if (typeof window === 'undefined' || typeof Audio === 'undefined' || document.hidden) {
      return;
    }

    const config = SFX_MAP[id];
    let pool = sfxPoolsRef.current[id];
    if (!pool) {
      pool = [];
      sfxPoolsRef.current[id] = pool;
    }

    // 按需创建声道且始终使用 preload='none'，避免页面首载/未播槽位触发 ERR_ABORTED
    let voice = pool.find((item) => item.paused || item.ended);
    if (!voice) {
      if (pool.length < SFX_POOL_SIZE) {
        voice = new Audio();
        voice.preload = 'none';
        voice.volume = config.volume;
        voice.src = config.src;
        pool.push(voice);
      } else {
        const index = sfxCursorRef.current[id] % pool.length;
        sfxCursorRef.current[id] = index + 1;
        voice = pool[index];
      }
    }

    if (!voice) return;
    try {
      voice.volume = config.volume;
      if (voice.readyState >= 1) {
        voice.currentTime = 0;
      }
      const playPromise = voice.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {});
      }
    } catch {
      // 静默吞错，确保音频异常绝不阻断交互
    }
  }, []);

  // 页面切换后台自动暂停雨夜环境音，切回前台平滑恢复
  useEffect(() => {
    if (typeof document === 'undefined') return;

    const onVisibilityChange = () => {
      const audio = ambientAudioRef.current;
      if (!audio) return;

      if (document.hidden) {
        if (ambientEnabledRef.current && !audio.paused) {
          fadeTweenRef.current?.kill();
          audio.pause();
          pausedByVisibilityRef.current = true;
        }
      } else if (ambientEnabledRef.current && pausedByVisibilityRef.current) {
        pausedByVisibilityRef.current = false;
        audio.volume = 0;
        const playPromise = audio.play();
        if (playPromise && typeof playPromise.then === 'function') {
          playPromise
            .then(() => {
              if (ambientEnabledRef.current && !document.hidden) {
                fadeAmbientTo(AMBIENT_TARGET_VOLUME, 0.65);
              }
            })
            .catch(() => {});
        } else {
          fadeAmbientTo(AMBIENT_TARGET_VOLUME, 0.65);
        }
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [fadeAmbientTo]);

  // 组件卸载完整释放所有 Audio 实例与补间（仅暂停并释放引用，避免中止在途请求报 ERR_ABORTED）
  useEffect(() => {
    return () => {
      fadeTweenRef.current?.kill();
      fadeTweenRef.current = null;

      if (ambientAudioRef.current) {
        ambientAudioRef.current.pause();
        ambientAudioRef.current = null;
      }

      const pools = sfxPoolsRef.current;
      (Object.keys(pools) as SiteSfxId[]).forEach((key) => {
        pools[key]?.forEach((voice) => {
          voice.pause();
        });
      });
      sfxPoolsRef.current = {};
    };
  }, []);

  return {
    ambientEnabled,
    toggleAmbient,
    playSfx,
  };
}
