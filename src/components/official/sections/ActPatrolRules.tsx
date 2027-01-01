import { useEffect, useRef, useState } from 'react';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { PATROL_RULES_ARCHIVE, SITE_META } from '../../../data/officialSiteData';

gsap.registerPlugin(ScrollTrigger);

interface ActPatrolRulesProps {
  reducedMotion: boolean;
}

const SHOT_CODES = ['CAM-01 · 1F 长廊', 'CAM-02 · 电表箱特写', 'CAM-03 · 红灯走廊', 'CAM-04 · 6F 四〇四', 'CAM-05 · 101 堂屋', 'CAM-06 · 203 磨坊'] as const;

export function ActPatrolRules({ reducedMotion }: ActPatrolRulesProps) {
  const sectionRef = useRef<HTMLElement | null>(null);
  const pinRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<ScrollTrigger | null>(null);
  const barRefs = useRef<(HTMLDivElement | null)[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    if (!sectionRef.current || !pinRef.current || reducedMotion) return;

    const mm = gsap.matchMedia();

    mm.add('(min-width: 1024px)', () => {
      const container = pinRef.current;
      if (!container) return;

      const frames = gsap.utils.toArray<HTMLElement>('.patrol-stage-frame', container);
      const cards = gsap.utils.toArray<HTMLElement>('.patrol-rule-slide', container);
      const notes = gsap.utils.toArray<HTMLElement>('.patrol-handwrite', container);
      const count = cards.length;
      if (count < 2) return;

      // Initial deterministic states: frame 0 & card 0 visible; rest queued cleanly
      frames.forEach((el, i) => {
        gsap.set(el, {
          clipPath: i === 0 ? 'inset(0% 0% 0% 0%)' : 'inset(0% 0% 100% 0%)',
          scale: i === 0 ? 1 : 1.06,
          zIndex: i + 1,
        });
      });

      cards.forEach((el, i) => {
        gsap.set(el, {
          autoAlpha: i === 0 ? 1 : 0,
          y: i === 0 ? 0 : 28,
        });
      });

      notes.forEach((el, i) => {
        gsap.set(el, {
          clipPath: i === 0 ? 'inset(0 0% 0 0)' : 'inset(0 100% 0 0)',
        });
      });

      let lastReported = -1;

      const syncRail = (progress: number) => {
        const scaled = Math.max(0, Math.min(count, progress * count));
        const idx = Math.min(count - 1, Math.floor(scaled));

        // Continuously scrub each segment bar via direct DOM transform (zero React per-frame rerender)
        for (let i = 0; i < count; i += 1) {
          const bar = barRefs.current[i];
          if (!bar) continue;
          const fill = Math.max(0, Math.min(1, scaled - i));
          bar.style.transform = `scaleX(${fill.toFixed(4)})`;
        }

        if (idx !== lastReported) {
          lastReported = idx;
          setActiveIndex(idx);
        }
      };

      const tl = gsap.timeline({
        scrollTrigger: {
          trigger: container,
          start: 'top top',
          end: () => `+=${Math.round(window.innerHeight * 2.6)}`,
          pin: true,
          scrub: 1.0,
          anticipatePin: 1,
          invalidateOnRefresh: true,
          onUpdate: (self) => syncRail(self.progress),
          onRefresh: (self) => syncRail(self.progress),
        },
      });

      triggerRef.current = tl.scrollTrigger ?? null;

      // Uniform 1.0-unit slots per rule (total duration === count) so visual card & progress rail align 1:1
      for (let i = 1; i < count; i += 1) {
        const slotStart = i;

        // Fade previous rule slightly ahead of slot boundary
        tl.to(
          cards[i - 1],
          {
            autoAlpha: 0,
            y: -20,
            duration: 0.24,
            ease: 'power2.in',
          },
          slotStart - 0.16
        )
          // Curtain wipe next UE 5.9 frame in smoothly across slot boundary
          .to(
            frames[i],
            {
              clipPath: 'inset(0% 0% 0% 0%)',
              scale: 1,
              duration: 0.48,
              ease: 'power2.inOut',
            },
            slotStart - 0.12
          )
          // Reveal printed rule card right at slot start
          .to(
            cards[i],
            {
              autoAlpha: 1,
              y: 0,
              duration: 0.34,
              ease: 'power3.out',
            },
            slotStart
          )
          // Scratch-in Lao Zhou's handwritten annotation immediately after
          .to(
            notes[i],
            {
              clipPath: 'inset(0 0% 0 0)',
              duration: 0.36,
              ease: 'power2.out',
            },
            slotStart + 0.24
          );
      }

      // Anchor total timeline duration cleanly to `count`
      tl.to({}, { duration: 0.4 }, count - 0.4);
      syncRail(0);

      return () => {
        triggerRef.current = null;
      };
    });

    return () => mm.revert();
  }, [reducedMotion]);

  const handleJumpRule = (idx: number) => {
    const st = triggerRef.current;
    if (!st) return;
    const targetProgress = (idx + 0.45) / PATROL_RULES_ARCHIVE.length;
    const targetY = st.start + (st.end - st.start) * targetProgress;
    window.scrollTo({ top: targetY, behavior: reducedMotion ? 'auto' : 'smooth' });
  };

  const activeRule = PATROL_RULES_ARCHIVE[activeIndex] ?? PATROL_RULES_ARCHIVE[0];

  return (
    <section
      ref={sectionRef}
      id="act-patrol-rules"
      data-act="act-2-patrol-rules"
      aria-label="夜间抄表守则"
      className="relative bg-[#0a0d0b] py-20 lg:py-0"
    >
      {/* Top archival divider */}
      <div className="mx-auto max-w-[1380px] px-6 lg:hidden">
        <div className="mb-10 border-b border-[#efe6d2]/12 pb-6">
          <p className="font-mono-meter text-[12px] tracking-[0.22em] text-[#dfc284]/85">
            第二幕 · {SITE_META.docNo}
          </p>
          <h2 className="font-seal-cn mt-2 text-[clamp(2.2rem,7vw,3.4rem)] leading-tight text-[#efe6d2]">
            夜间抄表守则
          </h2>
          <p className="mt-2 text-[15px] leading-[1.7] text-[#9d9582]">
            {SITE_META.issuer}。铅印原文之下，留着老周用蓝笔与红笔补上的夜班真话。
          </p>
        </div>

        {/* Mobile / tablet vertical storyboard fallback (also used when reducedMotion is true) */}
        <div className="space-y-10">
          {PATROL_RULES_ARCHIVE.map((rule, idx) => (
            <article
              key={rule.id}
              className="relative z-30 border border-[#efe6d2]/12 bg-[#111513]/90"
            >
              <div className="relative aspect-[16/9] w-full overflow-hidden bg-[#090b0a]">
                <img
                  src={rule.sceneImage}
                  alt={rule.sceneCaption}
                  loading="lazy"
                  decoding="async"
                  className="cine-media h-full w-full object-cover"
                />
                <div className="cine-film-perf absolute inset-x-0 top-0 h-2.5 opacity-60" />
                <div className="absolute right-3 bottom-3 bg-[#090b0a]/82 px-2.5 py-1 font-mono-meter text-[11px] tracking-[0.14em] text-[#dfc284]">
                  {SHOT_CODES[idx] ?? `CAM-0${rule.id}`}
                </div>
              </div>
              <div className="p-5 sm:p-6">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="font-mono-meter text-[12px] tracking-[0.18em] text-[#dfc284]">
                    {rule.tag}
                  </span>
                  <span className="text-[12px] text-[#9d9582]">{rule.actionHint}</span>
                </div>
                <h3 className="font-kaiti-cn mt-2 text-[22px] tracking-[0.12em] text-[#efe6d2]">
                  {rule.title}
                </h3>
                <p className="mt-2.5 text-[16px] leading-[1.8] text-[#d5ccb8]">{rule.body}</p>
                <div
                  className={`mt-4 border-l-2 pl-3.5 text-[15px] leading-[1.65] ${
                    rule.annotationTone === 'red'
                      ? 'border-[#9e2f28] text-[#de6a5f]'
                      : 'border-[#5a79b8] text-[#8faae0]'
                  }`}
                >
                  <span className="mr-2 text-[12px] opacity-80">{rule.annotationAuthor}：</span>
                  <span className="italic">“{rule.handwrittenNote}”</span>
                </div>
              </div>
            </article>
          ))}
        </div>
      </div>

      {/* Desktop pinned cinematic long-take (hidden below lg, or degraded to clean list if reducedMotion) */}
      {reducedMotion ? (
        <div className="mx-auto hidden max-w-[1380px] px-12 py-20 lg:block xl:px-16">
          <div className="mb-12 flex items-end justify-between border-b border-[#efe6d2]/12 pb-6">
            <div>
              <p className="font-mono-meter text-[12px] tracking-[0.22em] text-[#dfc284]/85">
                第二幕 · {SITE_META.docNo}
              </p>
              <h2 className="font-seal-cn mt-2 text-[3.4rem] leading-none text-[#efe6d2]">
                夜间抄表守则
              </h2>
            </div>
            <p className="max-w-[440px] text-[15px] leading-[1.7] text-[#9d9582]">
              {SITE_META.issuer}。每一条铅印公文旁，都压着老周留下的夜班手写批注。
            </p>
          </div>
          <div className="grid grid-cols-2 gap-8">
            {PATROL_RULES_ARCHIVE.map((rule, idx) => (
              <article
                key={rule.id}
                className="relative z-30 border border-[#efe6d2]/12 bg-[#111513]"
              >
                <div className="aspect-[16/9] overflow-hidden bg-[#090b0a]">
                  <img
                    src={rule.sceneImage}
                    alt={rule.sceneCaption}
                    loading="lazy"
                    className="cine-media h-full w-full object-cover"
                  />
                </div>
                <div className="p-6">
                  <div className="flex items-center justify-between text-[12px] text-[#9d9582]">
                    <span className="font-mono-meter text-[#dfc284]">{rule.tag}</span>
                    <span>{SHOT_CODES[idx]}</span>
                  </div>
                  <h3 className="mt-2 text-[22px] text-[#efe6d2]">{rule.title}</h3>
                  <p className="mt-2 text-[15.5px] leading-[1.8] text-[#d5ccb8]">{rule.body}</p>
                  <p
                    className={`mt-4 border-l-2 pl-3 text-[15px] italic ${
                      rule.annotationTone === 'red'
                        ? 'border-[#9e2f28] text-[#e07065]'
                        : 'border-[#5a79b8] text-[#92ade2]'
                    }`}
                  >
                    {rule.annotationAuthor}：“{rule.handwrittenNote}”
                  </p>
                </div>
              </article>
            ))}
          </div>
        </div>
      ) : (
        <div
          ref={pinRef}
          className="relative hidden min-h-screen w-full items-center bg-[#0a0d0b] lg:flex"
        >
          <div className="mx-auto grid w-full max-w-[1380px] grid-cols-12 items-center gap-10 px-12 pt-16 pb-12 xl:px-16">
            {/* Left 7 columns: widescreen 35mm cinema frame with curtain-wipe scene transitions */}
            <div className="relative z-30 col-span-7">
              <div className="mb-3 flex items-center justify-between text-[12px] text-[#9d9582]">
                <span className="font-mono-meter tracking-[0.2em] text-[#dfc284]">
                  {SHOT_CODES[activeIndex] ?? `CAM-0${activeIndex + 1}`}
                </span>
                <span className="font-mono-meter tracking-[0.16em]">
                  FRAME 0{activeIndex + 1} / 0{PATROL_RULES_ARCHIVE.length}
                </span>
              </div>

              <div className="relative aspect-[16/10] w-full overflow-hidden border border-[#efe6d2]/15 bg-[#090b0a] shadow-[0_32px_70px_-24px_rgba(0,0,0,0.88)]">
                {/* Film sprocket top/bottom trim */}
                <div className="cine-film-perf pointer-events-none absolute inset-x-0 top-0 z-20 h-3 opacity-55" />
                <div className="cine-film-perf pointer-events-none absolute inset-x-0 bottom-0 z-20 h-3 opacity-55" />

                {PATROL_RULES_ARCHIVE.map((rule) => (
                  <div
                    key={rule.id}
                    className="patrol-stage-frame absolute inset-0 overflow-hidden bg-[#090b0a]"
                  >
                    <img
                      src={rule.sceneImage}
                      alt={rule.sceneCaption}
                      loading="eager"
                      decoding="async"
                      className="cine-media h-full w-full object-cover"
                    />
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#090b0a]/80 via-transparent to-[#090b0a]/30"
                    />
                  </div>
                ))}

                {/* Bottom scene caption bar */}
                <div className="pointer-events-none absolute inset-x-0 bottom-3 z-30 flex items-center justify-between px-5 py-2 text-[13px] text-[#efe6d2]/90">
                  <span className="tracking-[0.06em]">{activeRule.sceneCaption}</span>
                  <span className="font-mono-meter text-[11px] tracking-[0.18em] text-[#dfc284]/90">
                    UE 5.9 实机取景
                  </span>
                </div>
              </div>

              {/* Quiet rule progress rail (continuously scrubbed + clickable chapter jump) */}
              <div className="mt-4 flex items-center justify-between gap-2">
                {PATROL_RULES_ARCHIVE.map((rule, idx) => (
                  <button
                    key={rule.id}
                    type="button"
                    onClick={() => handleJumpRule(idx)}
                    data-active={idx === activeIndex ? 'true' : 'false'}
                    aria-current={idx === activeIndex ? 'step' : undefined}
                    className="cine-patrol-index flex flex-1 cursor-pointer flex-col gap-1.5 text-left text-[11.5px] text-[#9d9582]/70 hover:text-[#efe6d2]"
                  >
                    <div className="h-[2px] w-full overflow-hidden bg-[#efe6d2]/14">
                      <div
                        ref={(el) => {
                          barRefs.current[idx] = el;
                        }}
                        className={`h-full origin-left ${
                          idx === activeIndex ? 'bg-[#dfc284]' : 'bg-[#dfc284]/65'
                        }`}
                      />
                    </div>
                    <span className="truncate tracking-[0.08em]">{rule.tag}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Right 5 columns: lead-printed rules & Lao Zhou's scratched-in ink annotations */}
            <div className="relative z-30 col-span-5 flex flex-col justify-between pl-2">
              <div className="border-b border-[#efe6d2]/14 pb-5">
                <p className="font-mono-meter text-[12px] tracking-[0.22em] text-[#dfc284]/85">
                  第二幕 · 滚轮长镜头
                </p>
                <h2 className="font-seal-cn mt-2 text-[3.1rem] leading-none text-[#efe6d2]">
                  夜间抄表守则
                </h2>
                <p className="mt-2.5 text-[14px] tracking-[0.06em] text-[#9d9582]">
                  {SITE_META.issuer} · 向下滚动逐条翻阅
                </p>
              </div>

              {/* Stacked rule stage */}
              <div className="relative mt-7 min-h-[310px]">
                {PATROL_RULES_ARCHIVE.map((rule) => (
                  <article
                    key={rule.id}
                    className="patrol-rule-slide absolute inset-0 flex flex-col justify-between border border-[#efe6d2]/12 bg-[#111513]/92 p-7"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono-meter border border-[#dfc284]/35 bg-[#dfc284]/10 px-2.5 py-0.5 text-[12px] tracking-[0.18em] text-[#dfc284]">
                          {rule.tag}
                        </span>
                        <span className="text-[12.5px] tracking-[0.06em] text-[#9d9582]">
                          {rule.actionHint}
                        </span>
                      </div>

                      <h3 className="font-kaiti-cn mt-4 text-[30px] leading-snug tracking-[0.14em] text-[#efe6d2]">
                        {rule.title}
                      </h3>

                      <p className="mt-3.5 text-[17px] leading-[1.85] text-[#dcd3bf]">
                        {rule.body}
                      </p>
                    </div>

                    {/* Handwritten scratch reveal */}
                    <div
                      className={`patrol-handwrite mt-6 border-l-2 bg-[#0b0e0c]/85 px-4 py-3.5 ${
                        rule.annotationTone === 'red'
                          ? 'border-[#b83e34]'
                          : 'border-[#5c7ec4]'
                      }`}
                    >
                      <div
                        className={`text-[12px] tracking-[0.14em] ${
                          rule.annotationTone === 'red' ? 'text-[#d46358]' : 'text-[#84a4e2]'
                        }`}
                      >
                        {rule.annotationAuthor}批注
                      </div>
                      <p
                        className={`mt-1 text-[16.5px] leading-[1.6] italic ${
                          rule.annotationTone === 'red' ? 'text-[#e57c72]' : 'text-[#9cb8ee]'
                        }`}
                      >
                        “{rule.handwrittenNote}”
                      </p>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
