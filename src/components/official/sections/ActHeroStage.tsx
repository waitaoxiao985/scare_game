import { useEffect, useRef } from 'react';
import { gsap } from 'gsap';
import { Download, Film, ArrowDown } from 'lucide-react';
import { SITE_MEDIA, SITE_META } from '../../../data/officialSiteData';
import {
  LATEST_PORTABLE_ZIP_URL,
  LATEST_SETUP_DOWNLOAD_URL,
} from '../../../utils/launcherEnv';

interface ActHeroStageProps {
  reducedMotion: boolean;
  onWatchTrailer: () => void;
  onScrollNext: () => void;
}

const SEAL_TITLE_CHARS = ['幸', '福', '里'] as const;

export function ActHeroStage({
  reducedMotion,
  onWatchTrailer,
  onScrollNext,
}: ActHeroStageProps) {
  const sectionRef = useRef<HTMLElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    if (!sectionRef.current || reducedMotion) return;
    const ctx = gsap.context(() => {
      const tl = gsap.timeline({ delay: 0.12 });
      tl.fromTo(
        '.cine-hero-char',
        { yPercent: 108, opacity: 0 },
        {
          yPercent: 0,
          opacity: 1,
          duration: 0.95,
          stagger: 0.065,
          ease: 'power4.out',
        }
      )
        .fromTo(
          '.cine-hero-badge',
          { opacity: 0, y: 14, scale: 0.96 },
          { opacity: 1, y: 0, scale: 1, duration: 0.7, ease: 'power3.out' },
          '-=0.58'
        )
        .fromTo(
          '.cine-hero-stagger',
          { opacity: 0, y: 16 },
          {
            opacity: 1,
            y: 0,
            duration: 0.75,
            stagger: 0.08,
            ease: 'power3.out',
          },
          '-=0.52'
        );
    }, sectionRef);

    return () => ctx.revert();
  }, [reducedMotion]);

  // Pause hero video cleanly when tab goes hidden
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid || reducedMotion) return;
    const onVis = () => {
      if (document.hidden) {
        vid.pause();
      } else {
        void vid.play().catch(() => {});
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [reducedMotion]);

  return (
    <section
      ref={sectionRef}
      id="act-rain-gate"
      data-act="act-1-rain-gate"
      aria-label="雨夜楼门"
      className="relative flex min-h-[100svh] w-full flex-col justify-between overflow-hidden bg-[#090b0a]"
    >
      {/* Full-bleed background cinema reel (z-0, sits beneath z-20 OGL flashlight/rain stage) */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-0 overflow-hidden">
        {reducedMotion ? (
          <img
            src={SITE_MEDIA.images.heroPoster.src}
            alt=""
            width={SITE_MEDIA.images.heroPoster.width}
            height={SITE_MEDIA.images.heroPoster.height}
            fetchPriority="high"
            className="cine-media h-full w-full object-cover object-[66%_center]"
          />
        ) : (
          <video
            ref={videoRef}
            autoPlay
            muted
            loop
            playsInline
            preload="auto"
            poster={SITE_MEDIA.images.heroPoster.src}
            className="cine-media cine-hero-video h-full w-full object-cover object-[66%_center]"
          >
            <source src={SITE_MEDIA.videos.heroCinema.src} type="video/mp4" />
          </video>
        )}

        {/* Breathing 4F crimson window ambient bloom on the right stage */}
        <div
          className="cine-breath absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse 36% 42% at 76% 36%, rgba(158, 47, 40, 0.22) 0%, rgba(158, 47, 40, 0.04) 50%, transparent 78%)',
          }}
        />

        {/* Editorial asymmetric veil: deep left readability, wide-open right 55% cinema sightline */}
        <div
          className="absolute inset-0 hidden md:block"
          style={{
            background:
              'linear-gradient(102deg, rgba(9, 11, 10, 0.92) 0%, rgba(9, 11, 10, 0.78) 36%, rgba(9, 11, 10, 0.26) 62%, rgba(9, 11, 10, 0.14) 100%), linear-gradient(180deg, rgba(9, 11, 10, 0.52) 0%, transparent 24%, transparent 74%, rgba(9, 11, 10, 0.94) 100%)',
          }}
        />
        <div
          className="absolute inset-0 md:hidden"
          style={{
            background:
              'linear-gradient(180deg, rgba(9, 11, 10, 0.62) 0%, rgba(9, 11, 10, 0.58) 40%, rgba(9, 11, 10, 0.95) 86%, #090b0a 100%)',
          }}
        />

        {/* Subtle analog film grain */}
        <div className="cine-grain absolute inset-0 opacity-30" />
      </div>

      {/* Top spacer below fixed cinema HUD */}
      <div className="h-14 sm:h-24" aria-hidden="true" />

      {/* Foreground asymmetric cinema poster lockup (z-30, above WebGL stage) */}
      <div className="relative z-30 mx-auto flex w-full max-w-[1380px] flex-1 items-end px-5 pb-6 sm:px-12 sm:pb-16 lg:items-center lg:px-16 lg:pb-12">
        <div className="w-full max-w-[680px]">
          {/* Archival timestamp line */}
          <p className="cine-hero-stagger mb-3 flex items-center gap-2.5 text-[12px] tracking-[0.2em] text-[#dfc284]/90 sm:mb-5 sm:gap-3 sm:text-[13px] sm:tracking-[0.22em]">
            <span className="inline-block h-[1px] w-6 bg-[#dfc284]/65 sm:w-7" aria-hidden="true" />
            <span>一九九九年十一月廿七日 · 零点零五分</span>
          </p>

          {/* Monumental title lockup + weathered cinnabar seal (strict single row even at 390px) */}
          <div className="flex flex-nowrap items-end gap-x-2.5 sm:gap-x-5">
            <h1
              aria-label={SITE_META.title}
              className="flex shrink-0 items-end gap-2 leading-none font-normal text-[#efe6d2] sm:gap-3"
            >
              <span className="font-seal-cn inline-flex text-[clamp(2.8rem,11.2vw,7.4rem)] leading-[0.96] tracking-[0.04em] sm:text-[clamp(3.6rem,8.4vw,7.4rem)] sm:tracking-[0.06em]">
                {SEAL_TITLE_CHARS.map((ch) => (
                  <span key={ch} className="cine-title-mask" aria-hidden="true">
                    <span className="cine-hero-char cine-title-char">{ch}</span>
                  </span>
                ))}
              </span>

              <span
                aria-hidden="true"
                className="cine-hero-badge cine-door-plate font-mono-meter mb-1 inline-flex items-center px-2 py-0.5 text-[1.45rem] leading-none font-semibold tracking-[0.1em] text-[#f5ecd9] sm:mb-3 sm:px-3 sm:py-1 sm:text-[clamp(1.65rem,3.4vw,2.75rem)] sm:tracking-[0.12em]"
              >
                404
              </span>
            </h1>

            {/* Handcrafted weathered SVG cinnabar seal */}
            <div
              aria-hidden="true"
              className="cine-hero-badge mb-1 shrink-0 -rotate-6 select-none sm:mb-3"
            >
              <svg
                viewBox="0 0 44 58"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
                className="h-[46px] w-[35px] drop-shadow-[0_4px_14px_rgba(158,47,40,0.45)] sm:h-[58px] sm:w-[44px]"
              >
                <rect
                  x="2"
                  y="2"
                  width="40"
                  height="54"
                  rx="2"
                  fill="rgba(42,13,11,0.72)"
                  stroke="#b53b31"
                  strokeWidth="2"
                  strokeDasharray="18 1.5 22 1 16 1.5"
                />
                <rect
                  x="5.5"
                  y="5.5"
                  width="33"
                  height="47"
                  stroke="#b53b31"
                  strokeOpacity="0.45"
                  strokeWidth="0.9"
                />
                <text
                  x="22"
                  y="25"
                  textAnchor="middle"
                  fill="#d25347"
                  fontSize="17"
                  className="font-seal-cn"
                >
                  封
                </text>
                <text
                  x="22"
                  y="46"
                  textAnchor="middle"
                  fill="#d25347"
                  fontSize="17"
                  className="font-seal-cn"
                >
                  存
                </text>
              </svg>
            </div>
          </div>

          {/* Subtitle & cold archival hook */}
          <div className="cine-hero-stagger mt-3 flex flex-wrap items-baseline gap-x-4 gap-y-1 sm:mt-5 sm:gap-x-5">
            <p className="font-seal-cn text-[1.45rem] tracking-[0.24em] text-[#efe6d2]/92 sm:text-[clamp(1.5rem,2.7vw,2.15rem)] sm:tracking-[0.28em]">
              {SITE_META.subtitle}
            </p>
            <span className="font-mono-meter text-[11px] tracking-[0.18em] text-[#9d9582] sm:text-[12px] sm:tracking-[0.2em]">
              UNREAL ENGINE 5.9
            </span>
          </div>

          <p className="cine-hero-stagger mt-3 max-w-[34rem] border-l-2 border-[#9e2f28]/80 pl-3.5 text-[15.5px] leading-[1.6] tracking-[0.05em] text-[#efe6d2]/90 sm:mt-4 sm:pl-4 sm:text-[18px] sm:leading-[1.7]">
            “{SITE_META.logline}”
          </p>

          <p className="cine-hero-stagger mt-2.5 max-w-[33rem] text-[13.5px] leading-[1.72] text-[#b9b09c] sm:mt-3 sm:text-[15px] sm:leading-[1.82]">
            楼里住户早于中元节后迁空，各层电表却仍在走字。天亮交班前，带着铁壳手电与木夹板核清每一户底数——{SITE_META.notice}
          </p>

          {/* Clean CTA bar (fits comfortably above the fold on 390x844 mobile & single row on desktop) */}
          <div
            data-testid="web-download-panel"
            aria-label="Windows 客户端下载"
            className="cine-hero-stagger mt-5 grid grid-cols-2 gap-2.5 sm:mt-8 sm:flex sm:flex-wrap sm:items-center sm:gap-3 md:flex-nowrap"
          >
            <a
              href={LATEST_SETUP_DOWNLOAD_URL}
              className="cine-btn col-span-2 inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap border border-[#dfc284]/85 bg-[#efe6d2] px-4 py-3 text-[14.5px] font-semibold tracking-[0.1em] text-[#0c0e0d] hover:bg-[#faf3e4] sm:px-5 sm:py-3.5 sm:text-[15px] sm:tracking-[0.12em]"
            >
              <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>下载 Windows 安装程序 (.exe)</span>
            </a>

            <a
              href={LATEST_PORTABLE_ZIP_URL}
              className="cine-btn inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap border border-[#dfc284]/45 bg-[#111513]/82 px-3 py-2.5 text-[13px] tracking-[0.06em] text-[#efe6d2] backdrop-blur-sm hover:border-[#dfc284]/85 hover:bg-[#171d1a] sm:gap-2 sm:px-4 sm:py-3.5 sm:text-[14px] sm:tracking-[0.08em]"
            >
              <Download className="h-3.5 w-3.5 shrink-0 text-[#dfc284]" aria-hidden="true" />
              <span>绿色免安装版 (.zip)</span>
            </a>

            <button
              type="button"
              onClick={onWatchTrailer}
              className="cine-btn inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap border border-[#efe6d2]/22 bg-[#090b0a]/70 px-3 py-2.5 text-[13px] tracking-[0.06em] text-[#d8ceb8] backdrop-blur-sm hover:border-[#efe6d2]/55 hover:text-[#efe6d2] sm:gap-2 sm:px-4 sm:py-3.5 sm:text-[14px] sm:tracking-[0.08em]"
            >
              <Film className="h-3.5 w-3.5 shrink-0 text-[#dfc284]" aria-hidden="true" />
              <span>观看 26s 实机预告</span>
            </button>
          </div>

          <p className="cine-hero-stagger mt-2.5 text-[11.5px] tracking-[0.04em] text-[#9d9582] sm:mt-3.5 sm:text-[12.5px]">
            Windows 10/11 64-bit 独立客户端 · 无需安装虚幻引擎 · 安装版支持自动更新
          </p>
        </div>
      </div>

      {/* Bottom centered scroll gauge */}
      <div className="relative z-30 flex items-center justify-center pb-4 sm:pb-6">
        <button
          type="button"
          onClick={onScrollNext}
          className="cine-btn group flex cursor-pointer flex-col items-center gap-1.5 text-[#9d9582] hover:text-[#efe6d2] sm:gap-2"
          aria-label="向下查看夜间抄表守则"
        >
          <span className="text-[11.5px] tracking-[0.26em] sm:text-[12px] sm:tracking-[0.28em]">向下巡楼</span>
          <span className="relative block h-5 w-[1px] overflow-hidden bg-[#efe6d2]/20 sm:h-8">
            <span className="cine-scroll-tick absolute inset-x-0 top-0 h-3 bg-[#dfc284]" />
          </span>
          <ArrowDown className="h-3 w-3 opacity-65 transition-transform duration-200 group-hover:translate-y-0.5" aria-hidden="true" />
        </button>
      </div>
    </section>
  );
}
