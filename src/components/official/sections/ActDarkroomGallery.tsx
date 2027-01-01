import { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { GALLERY_FRAMES, type GalleryFrameItem } from '../../../data/officialSiteData';

interface ActDarkroomGalleryProps {
  playSfx: (name: 'flashlight' | 'tapeInsert' | 'stamp' | 'meterArc') => void;
}

// Asymmetric editorial monograph rhythm (every consecutive pair totals 12 cols on lg)
const DESKTOP_COL_SPANS = [
  'lg:col-span-7',
  'lg:col-span-5',
  'lg:col-span-8',
  'lg:col-span-4',
  'lg:col-span-5',
  'lg:col-span-7',
  'lg:col-span-7',
  'lg:col-span-5',
] as const;

export function ActDarkroomGallery({ playSfx }: ActDarkroomGalleryProps) {
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);

  const openFrame = useCallback(
    (idx: number) => {
      playSfx('flashlight');
      setLightboxIdx(idx);
    },
    [playSfx]
  );

  const closeLightbox = useCallback(() => {
    setLightboxIdx(null);
  }, []);

  const stepLightbox = useCallback(
    (delta: number) => {
      setLightboxIdx((prev) => {
        if (prev === null) return null;
        return (prev + delta + GALLERY_FRAMES.length) % GALLERY_FRAMES.length;
      });
    },
    []
  );

  useEffect(() => {
    if (lightboxIdx === null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeLightbox();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        stepLightbox(1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        stepLightbox(-1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxIdx, closeLightbox, stepLightbox]);

  const activeFrame: GalleryFrameItem | null =
    lightboxIdx !== null ? (GALLERY_FRAMES[lightboxIdx] ?? null) : null;

  return (
    <section
      id="act-darkroom-gallery"
      data-act="act-5-darkroom-gallery"
      aria-label="暗房取证底片画廊"
      className="relative bg-[#0a0d0b] py-24 sm:py-32"
    >
      <div className="mx-auto max-w-[1380px] px-6 sm:px-12 lg:px-16">
        {/* Section header (z-30 above OGL stage) */}
        <div className="relative z-30 mb-14 grid gap-5 lg:grid-cols-12 lg:items-end">
          <div className="lg:col-span-7">
            <p className="font-mono-meter text-[12px] tracking-[0.22em] text-[#dfc284]">
              第五幕 · UE 5.9 实机取证底片
            </p>
            <h2 className="font-kaiti-cn mt-2 text-[clamp(2.1rem,4.4vw,3.4rem)] leading-[1.12] tracking-[0.12em] text-[#efe6d2]">
              暗房实景画廊
            </h2>
          </div>
          <p className="text-[15.5px] leading-[1.8] text-[#b4ab97] lg:col-span-5">
            全部取自虚幻引擎 5.9 实机画面。无后期摆拍，点击任一底片可展开全幅细看走廊细节与陈设。
          </p>
        </div>

        {/* Asymmetric widescreen grid */}
        <div className="grid grid-cols-1 gap-x-6 gap-y-12 md:grid-cols-2 lg:grid-cols-12">
          {GALLERY_FRAMES.map((frame, idx) => (
            <figure
              key={frame.id}
              className={`cine-frame group flex flex-col ${DESKTOP_COL_SPANS[idx] ?? 'lg:col-span-6'}`}
            >
              {/* Pure DOM media container for OGL sync (NO border-radius / filter / inline opacity / overlaid text) */}
              <button
                type="button"
                onClick={() => openFrame(idx)}
                aria-label={`放大查看 ${frame.title}`}
                className="cine-btn block w-full cursor-pointer border border-[#efe6d2]/14 bg-[#111513] p-0 text-left focus-visible:border-[#dfc284]"
              >
                <div
                  data-gl-plane="gallery"
                  className="relative aspect-[16/9] w-full overflow-hidden bg-[#111513]"
                >
                  <img
                    src={frame.src}
                    alt={frame.caption}
                    width={frame.width}
                    height={frame.height}
                    loading="lazy"
                    decoding="async"
                    className="cine-frame-img block h-full w-full object-cover"
                  />
                </div>
              </button>

              {/* Editorial darkroom metadata below image (z-30 so never covered by WebGL canvas) */}
              <figcaption className="relative z-30 mt-3.5 flex flex-col gap-1.5 border-t border-[#efe6d2]/10 pt-3">
                <div className="flex items-baseline justify-between gap-3">
                  <div className="flex items-baseline gap-3">
                    <span className="font-mono-meter text-[11.5px] tracking-[0.16em] text-[#dfc284]">
                      {frame.frameCode}
                    </span>
                    <span className="font-kaiti-cn text-[18px] tracking-[0.1em] text-[#efe6d2]">
                      {frame.title}
                    </span>
                  </div>
                  <span className="font-mono-meter shrink-0 text-[11.5px] tracking-[0.14em] text-[#9d9582]">
                    {frame.location} · {frame.timecode}
                  </span>
                </div>
                <p className="text-[14px] leading-[1.7] text-[#a79f8c]">{frame.caption}</p>
              </figcaption>
            </figure>
          ))}
        </div>
      </div>

      {/* Fullscreen Cinema Lightbox (z-50 above WebGL & HUD, 2px blur entrance/exit) */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label={activeFrame ? `底片放大：${activeFrame.title}` : '底片灯箱'}
        aria-hidden={activeFrame === null}
        data-open={activeFrame !== null ? 'true' : 'false'}
        onClick={closeLightbox}
        className="cine-lightbox fixed inset-0 z-50 flex items-center justify-center bg-[#050706]/94 p-4 backdrop-blur-md sm:p-10"
      >
        {activeFrame && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="cine-lightbox-figure relative flex max-h-[92vh] w-full max-w-[1220px] flex-col"
          >
            {/* Top bar */}
            <div className="mb-3 flex items-center justify-between gap-4 text-[12.5px] text-[#b4ab97]">
              <div className="flex items-center gap-3">
                <span className="font-mono-meter text-[#dfc284]">{activeFrame.frameCode}</span>
                <span>{activeFrame.location}</span>
                <span className="font-mono-meter hidden sm:inline">{activeFrame.timecode}</span>
              </div>

              <button
                type="button"
                onClick={closeLightbox}
                aria-label="关闭灯箱"
                className="cine-btn inline-flex h-9 cursor-pointer items-center gap-1.5 border border-[#efe6d2]/20 bg-[#111513] px-3 text-[12px] tracking-[0.14em] text-[#efe6d2] hover:border-[#dfc284]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
                <span>关闭 (Esc)</span>
              </button>
            </div>

            {/* Image viewport */}
            <div className="relative overflow-hidden border border-[#efe6d2]/16 bg-[#090b0a]">
              <img
                src={activeFrame.src}
                alt={activeFrame.caption}
                className="cine-media max-h-[70vh] w-full object-contain"
              />

              <button
                type="button"
                onClick={() => stepLightbox(-1)}
                aria-label="上一张底片"
                className="cine-btn absolute top-1/2 left-3 flex h-11 w-11 -translate-y-1/2 cursor-pointer items-center justify-center border border-[#efe6d2]/22 bg-[#090b0a]/78 text-[#efe6d2] hover:border-[#dfc284]"
              >
                <ChevronLeft className="h-5 w-5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => stepLightbox(1)}
                aria-label="下一张底片"
                className="cine-btn absolute top-1/2 right-3 flex h-11 w-11 -translate-y-1/2 cursor-pointer items-center justify-center border border-[#efe6d2]/22 bg-[#090b0a]/78 text-[#efe6d2] hover:border-[#dfc284]"
              >
                <ChevronRight className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            {/* Caption */}
            <div className="mt-4 flex flex-wrap items-baseline justify-between gap-3">
              <h3 className="font-kaiti-cn text-[22px] tracking-[0.12em] text-[#efe6d2]">
                {activeFrame.title}
              </h3>
              <p className="max-w-[760px] text-[15px] leading-[1.75] text-[#c7bea9]">
                {activeFrame.caption}
              </p>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
