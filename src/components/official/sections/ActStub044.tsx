import { useCallback, useEffect, useRef, useState } from 'react';
import { gsap } from 'gsap';
import { RotateCcw, RefreshCw, KeyRound } from 'lucide-react';
import { STUB_044_DOSSIER } from '../../../data/officialSiteData';

type StubDecision = 'none' | 'signed' | 'rejected';
type HoldAction = 'sign' | 'reject' | null;

interface ActStub044Props {
  reducedMotion: boolean;
  playSfx: (name: 'flashlight' | 'tapeInsert' | 'stamp' | 'meterArc') => void;
}

const HOLD_MS = 850;

export function ActStub044({ reducedMotion, playSfx }: ActStub044Props) {
  const sectionRef = useRef<HTMLElement | null>(null);
  const tiltRef = useRef<HTMLDivElement | null>(null);

  const [flipped, setFlipped] = useState(false);
  const [decision, setDecision] = useState<StubDecision>('none');
  const [holding, setHolding] = useState<HoldAction>(null);
  const [shakeKey, setShakeKey] = useState(0);
  const [arcKey, setArcKey] = useState(0);
  const [inView, setInView] = useState(false);

  const holdTimerRef = useRef<number | null>(null);
  const holdingRef = useRef<HoldAction>(null);

  const clearHold = useCallback(() => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    holdingRef.current = null;
    setHolding(null);
  }, []);

  const commitDecision = useCallback(
    (action: 'sign' | 'reject') => {
      clearHold();
      // Always flip back to front face so the player sees the stamp slam onto the slip
      setFlipped(false);
      if (action === 'sign') {
        setDecision('signed');
        setShakeKey((n) => n + 1);
        playSfx('stamp');
      } else {
        setDecision('rejected');
        setArcKey((n) => n + 1);
        playSfx('meterArc');
      }
    },
    [clearHold, playSfx]
  );

  const startHold = useCallback(
    (action: 'sign' | 'reject') => {
      if (decision !== 'none') return;
      if (holdingRef.current === action) return;
      clearHold();
      holdingRef.current = action;
      setHolding(action);
      holdTimerRef.current = window.setTimeout(() => {
        commitDecision(action);
      }, HOLD_MS);
    },
    [decision, clearHold, commitDecision]
  );

  const handleReset = useCallback(() => {
    clearHold();
    setDecision('none');
    setFlipped(false);
    playSfx('flashlight');
  }, [clearHold, playSfx]);

  // Cleanup active hold timer on unmount
  useEffect(() => () => clearHold(), [clearHold]);

  // Track visibility so E / Q keyboard hold only fires while this act is on screen
  useEffect(() => {
    const el = sectionRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        setInView(Boolean(entry?.isIntersecting));
      },
      { threshold: 0.35 }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // Keyboard hold E / Q while section is visible
  useEffect(() => {
    if (!inView) {
      clearHold();
      return;
    }

    const isEditable = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false;
      return ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (isEditable(e.target)) return;
      const key = e.key.toLowerCase();
      if (key === 'e') {
        startHold('sign');
      } else if (key === 'q') {
        startHold('reject');
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if ((key === 'e' && holdingRef.current === 'sign') || (key === 'q' && holdingRef.current === 'reject')) {
        clearHold();
      }
    };

    const onBlur = () => clearHold();

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [inView, startHold, clearHold]);

  // Subtle physical pointer tilt (<= 4 deg) on fine pointers only, cleanly isolated on outer tilt wrapper
  useEffect(() => {
    const el = tiltRef.current;
    if (!el || reducedMotion) return;
    if (window.matchMedia('(pointer: coarse)').matches) return;

    gsap.set(el, { transformStyle: 'preserve-3d' });
    const rotX = gsap.quickTo(el, 'rotateX', { duration: 0.45, ease: 'power3.out' });
    const rotY = gsap.quickTo(el, 'rotateY', { duration: 0.45, ease: 'power3.out' });

    const onMove = (ev: PointerEvent) => {
      const rect = el.getBoundingClientRect();
      const nx = (ev.clientX - rect.left) / rect.width - 0.5;
      const ny = (ev.clientY - rect.top) / rect.height - 0.5;
      rotY(nx * 7.2); // max ~3.6deg
      rotX(-ny * 6.4); // max ~3.2deg
    };
    const onLeave = () => {
      rotX(0);
      rotY(0);
    };

    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerleave', onLeave);
    return () => {
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerleave', onLeave);
    };
  }, [reducedMotion]);

  const outcome =
    decision === 'signed'
      ? STUB_044_DOSSIER.signAction
      : decision === 'rejected'
        ? STUB_044_DOSSIER.rejectAction
        : null;

  return (
    <section
      ref={sectionRef}
      id="act-stub-044"
      data-act="act-3-stub-044"
      aria-label="供南字第 044 号复写存根"
      className="relative overflow-hidden bg-[#0c100e] py-24 sm:py-32"
    >
      {/* Dimming corridor lights veil when player mistakenly signs */}
      <div
        aria-hidden="true"
        data-on={decision === 'signed' ? 'true' : 'false'}
        className="cine-dim-veil pointer-events-none absolute inset-0 z-10 bg-radial from-transparent via-[#050606]/70 to-[#040505]/92"
      />

      {/* Electrical arc flash when player rejects */}
      {arcKey > 0 && (
        <div
          key={`arc-${arcKey}`}
          aria-hidden="true"
          className="cine-arc-flash pointer-events-none absolute inset-0 z-30"
        />
      )}

      <div className="relative z-30 mx-auto max-w-[1380px] px-6 sm:px-12 lg:px-16">
        {/* Section header */}
        <div className="mb-12 grid gap-6 lg:grid-cols-12 lg:items-end">
          <div className="lg:col-span-7">
            <p className="font-mono-meter text-[12px] tracking-[0.22em] text-[#dfc284]">
              第三幕 · 互动取证彩蛋
            </p>
            <h2 className="font-kaiti-cn mt-2 text-[clamp(2.1rem,4.5vw,3.5rem)] leading-[1.12] tracking-[0.12em] text-[#efe6d2]">
              {STUB_044_DOSSIER.docNo} 复写存根
            </h2>
          </div>
          <p className="text-[15.5px] leading-[1.8] text-[#b4ab97] lg:col-span-5">
            八月在火灾中遇难的住户，十一月二十六日却亲自签下了销户申请。翻开底联核对笔迹，再用游戏里的手法——长按 <span className="font-mono-meter text-[#efe6d2]">E</span> 签字或长按 <span className="font-mono-meter text-[#efe6d2]">Q</span> 拒签，亲手验证「楼是认纸的」。
          </p>
        </div>

        {/* Interactive Stage: 3D Carbon Slip + 044 Red Key Tag */}
        <div className="grid items-start gap-10 lg:grid-cols-12">
          {/* Slip column (8 cols) */}
          <div className="lg:col-span-8">
            <div
              key={`shake-${shakeKey}`}
              className={`cine-stub-perspective ${shakeKey > 0 && decision === 'signed' ? 'cine-shake' : ''}`}
            >
              <div ref={tiltRef} className="cine-stub-tilt">
                <div
                  data-flipped={flipped ? 'true' : 'false'}
                  className="cine-stub-flip relative w-full"
                >
                  {/* ==================== FRONT FACE ==================== */}
                  <div
                    aria-hidden={flipped}
                    className="cine-stub-face cine-stub-front"
                  >
                    <div className="cine-stub-paper cine-paper-tex relative overflow-hidden border border-[#8c7b5c]/55 p-6 text-[#231e18] sm:p-9">
                      {/* Vertical fold & left binding punch holes */}
                      <div aria-hidden="true" className="cine-stub-fold pointer-events-none absolute inset-y-0 left-0 w-full" />
                      <span aria-hidden="true" className="cine-stub-hole absolute top-1/3 left-3 h-3.5 w-3.5 rounded-full opacity-80" />
                      <span aria-hidden="true" className="cine-stub-hole absolute bottom-1/3 left-3 h-3.5 w-3.5 rounded-full opacity-80" />

                      {/* Slip header */}
                      <div className="relative pl-4 sm:pl-5">
                        <div className="flex flex-wrap items-start justify-between gap-3 border-b-2 border-[#7a2a23]/65 pb-3.5">
                          <div>
                            <div className="text-[12px] tracking-[0.26em] text-[#7a2a23]">
                              {STUB_044_DOSSIER.issuer}
                            </div>
                            <h3 className="font-kaiti-cn mt-1 text-[26px] font-semibold tracking-[0.2em] text-[#1c1712] sm:text-[30px]">
                              {STUB_044_DOSSIER.frontTitle}
                            </h3>
                            <p className="mt-0.5 text-[12.5px] text-[#5c5141]">
                              {STUB_044_DOSSIER.frontSubtitle}
                            </p>
                          </div>
                          <div className="text-right font-mono-meter">
                            <div className="text-[14px] font-semibold tracking-[0.12em] text-[#8f2921]">
                              {STUB_044_DOSSIER.docNo}
                            </div>
                            <div className="mt-0.5 text-[11.5px] text-[#635847]">
                              {STUB_044_DOSSIER.meterModel}
                            </div>
                            <div className="mt-0.5 text-[11.5px] text-[#635847]">
                              {STUB_044_DOSSIER.issueDate}
                            </div>
                          </div>
                        </div>

                        {/* Ledger table */}
                        <dl className="mt-4 divide-y divide-[#6d5f47]/30 border border-[#6d5f47]/45 bg-[#f5eedc]/55">
                          {STUB_044_DOSSIER.frontFields.map((row) => (
                            <div
                              key={row.label}
                              className="grid grid-cols-1 gap-1 px-3.5 py-2.5 sm:grid-cols-12 sm:items-center sm:gap-3"
                            >
                              <dt className="text-[13px] tracking-[0.14em] text-[#5a4f3f] sm:col-span-4">
                                {row.label}
                              </dt>
                              <dd
                                className={`text-[14.5px] sm:col-span-8 ${
                                  row.anomaly
                                    ? 'font-semibold text-[#8f241c] underline decoration-[#8f241c]/45 decoration-wavy underline-offset-4'
                                    : 'text-[#201b15]'
                                }`}
                              >
                                {row.value}
                              </dd>
                            </div>
                          ))}
                        </dl>

                        {/* Carbon-paper trace whisper */}
                        <p className="mt-4 border-l-2 border-[#25345a]/55 pl-3 text-[13px] leading-[1.65] text-[#283554]">
                          {STUB_044_DOSSIER.carbonTraceNote}
                        </p>

                        {/* Stamp overlay (Cinnabar for Sign, Dark Indigo for Reject) */}
                        <div
                          data-show={decision === 'signed' ? 'true' : 'false'}
                          aria-hidden={decision !== 'signed'}
                          className="cine-stamp absolute top-1/2 left-[68%] z-20"
                        >
                          <div className="border-[3px] border-[#9e2f28] bg-[#9e2f28]/10 px-4 py-2 text-center shadow-[0_0_0_1px_rgba(158,47,40,0.35)_inset]">
                            <div className="font-kaiti-cn text-[22px] font-bold tracking-[0.16em] text-[#9e2f28] sm:text-[26px]">
                              {STUB_044_DOSSIER.signAction.stampText}
                            </div>
                            <div className="font-mono-meter text-[10.5px] tracking-[0.18em] text-[#9e2f28]/90">
                              楼已认纸 · 姓名留档
                            </div>
                          </div>
                        </div>

                        <div
                          data-show={decision === 'rejected' ? 'true' : 'false'}
                          aria-hidden={decision !== 'rejected'}
                          className="cine-stamp absolute top-1/2 left-[68%] z-20"
                        >
                          <div className="border-[3px] border-[#25345a] bg-[#25345a]/10 px-4 py-2 text-center shadow-[0_0_0_1px_rgba(37,52,90,0.35)_inset]">
                            <div className="font-kaiti-cn text-[22px] font-bold tracking-[0.14em] text-[#25345a] sm:text-[26px]">
                              {STUB_044_DOSSIER.rejectAction.stampText}
                            </div>
                            <div className="font-mono-meter text-[10.5px] tracking-[0.18em] text-[#25345a]/90">
                              供南字 044 · 保留原联
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* ==================== BACK FACE (Carbon Copy) ==================== */}
                  <div
                    aria-hidden={!flipped}
                    className="cine-stub-face cine-stub-back"
                  >
                    <div className="cine-stub-paper cine-stub-paper-back cine-paper-tex relative h-full overflow-hidden border border-[#736954]/55 p-6 text-[#23201b] sm:p-9">
                      <div aria-hidden="true" className="cine-stub-fold pointer-events-none absolute inset-y-0 left-0 w-full" />
                      <span aria-hidden="true" className="cine-stub-hole absolute top-1/3 right-3 h-3.5 w-3.5 rounded-full opacity-80" />
                      <span aria-hidden="true" className="cine-stub-hole absolute bottom-1/3 right-3 h-3.5 w-3.5 rounded-full opacity-80" />

                      <div className="relative pr-4 sm:pr-5">
                        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#3a362f]/40 pb-3">
                          <h3 className="font-kaiti-cn text-[22px] font-semibold tracking-[0.14em] text-[#1f1c18] sm:text-[25px]">
                            {STUB_044_DOSSIER.backTitle}
                          </h3>
                          <span className="font-mono-meter text-[12px] tracking-[0.12em] text-[#554e43]">
                            {STUB_044_DOSSIER.backDate}
                          </span>
                        </div>

                        <dl className="mt-4 divide-y divide-[#5a5346]/25 border border-[#5a5346]/35 bg-[#ece7da]/65">
                          {STUB_044_DOSSIER.backFields.map((row) => (
                            <div
                              key={row.label}
                              className="grid grid-cols-1 gap-1 px-3.5 py-2.5 sm:grid-cols-12 sm:items-center sm:gap-3"
                            >
                              <dt className="text-[13px] tracking-[0.12em] text-[#524b3f] sm:col-span-4">
                                {row.label}
                              </dt>
                              <dd
                                className={`text-[14.5px] sm:col-span-8 ${
                                  row.anomaly ? 'font-semibold text-[#8c231c]' : 'text-[#24201a]'
                                }`}
                              >
                                {row.value}
                              </dd>
                            </div>
                          ))}
                        </dl>

                        {/* Pencil margin note & 404 scratch-out */}
                        <div className="mt-5 border border-dashed border-[#6d2922]/55 bg-[#d9d0be]/70 p-4">
                          <div className="text-[11.5px] tracking-[0.18em] text-[#6d2922]">
                            铅笔页边批注与涂改痕（404 经办格）
                          </div>
                          <p className="mt-1.5 text-[15px] leading-[1.75] italic text-[#2a221c]">
                            {STUB_044_DOSSIER.backMarginNote}
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Hold-to-confirm stamp controls */}
            <div className="mt-6 flex flex-wrap items-center gap-3">
              {/* Flip control */}
              <button
                type="button"
                onClick={() => {
                  setFlipped((v) => !v);
                  playSfx('flashlight');
                }}
                className="cine-btn inline-flex cursor-pointer items-center gap-2 border border-[#efe6d2]/24 bg-[#141916] px-4 py-3 text-[14px] tracking-[0.12em] text-[#efe6d2] hover:border-[#dfc284]/65"
              >
                <RefreshCw className="h-3.5 w-3.5 text-[#dfc284]" aria-hidden="true" />
                <span>{flipped ? '回到正联' : '翻看底联'}</span>
              </button>

              {/* Hold E: Sign */}
              <button
                type="button"
                disabled={decision !== 'none'}
                data-holding={holding === 'sign' ? 'true' : 'false'}
                onPointerDown={() => startHold('sign')}
                onPointerUp={clearHold}
                onPointerLeave={clearHold}
                onPointerCancel={clearHold}
                className="cine-btn cine-hold relative inline-flex min-w-[205px] flex-1 cursor-pointer items-center justify-center overflow-hidden border border-[#b84a3e]/65 bg-[#1b100e] px-5 py-3 text-[14.5px] tracking-[0.12em] text-[#f4d7d2] select-none hover:border-[#d65f52] disabled:cursor-not-allowed disabled:opacity-45 sm:flex-none"
              >
                <span
                  aria-hidden="true"
                  className="cine-hold-fill pointer-events-none absolute inset-0 bg-[#9e2f28]/55"
                />
                <span className="relative z-10 inline-flex items-center gap-2">
                  <kbd className="font-mono-meter border border-[#f4d7d2]/35 px-1.5 py-0.5 text-[11px]">
                    E
                  </kbd>
                  <span>按住核销签字</span>
                </span>
              </button>

              {/* Hold Q: Reject */}
              <button
                type="button"
                disabled={decision !== 'none'}
                data-holding={holding === 'reject' ? 'true' : 'false'}
                onPointerDown={() => startHold('reject')}
                onPointerUp={clearHold}
                onPointerLeave={clearHold}
                onPointerCancel={clearHold}
                className="cine-btn cine-hold relative inline-flex min-w-[205px] flex-1 cursor-pointer items-center justify-center overflow-hidden border border-[#dfc284]/60 bg-[#121714] px-5 py-3 text-[14.5px] tracking-[0.12em] text-[#efe6d2] select-none hover:border-[#dfc284] disabled:cursor-not-allowed disabled:opacity-45 sm:flex-none"
              >
                <span
                  aria-hidden="true"
                  className="cine-hold-fill pointer-events-none absolute inset-0 bg-[#dfc284]/30"
                />
                <span className="relative z-10 inline-flex items-center gap-2">
                  <kbd className="font-mono-meter border border-[#dfc284]/45 px-1.5 py-0.5 text-[11px] text-[#dfc284]">
                    Q
                  </kbd>
                  <span>按住拒签退单</span>
                </span>
              </button>

              {decision !== 'none' && (
                <button
                  type="button"
                  onClick={handleReset}
                  className="cine-btn inline-flex cursor-pointer items-center gap-1.5 border border-[#efe6d2]/18 px-3.5 py-3 text-[13px] tracking-[0.1em] text-[#b4ab97] hover:border-[#efe6d2]/45 hover:text-[#efe6d2]"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>重取存根</span>
                </button>
              )}
            </div>
          </div>

          {/* Right column (4 cols): 044 Red Key Tag & Verdict Panel */}
          <div className="space-y-6 lg:col-span-4">
            {/* Synchronized 044 Key Tag */}
            <div className="border border-[#efe6d2]/12 bg-[#111513]/90 p-6">
              <div className="flex items-center justify-between text-[12px] tracking-[0.18em] text-[#9d9582]">
                <span className="inline-flex items-center gap-2">
                  <KeyRound className="h-3.5 w-3.5 text-[#dfc284]" aria-hidden="true" />
                  <span>物证 · 红牌钥匙</span>
                </span>
                <span>{flipped ? '背面' : '正面'}</span>
              </div>

              <div className="mt-5 flex items-center gap-5">
                <button
                  type="button"
                  onClick={() => {
                    setFlipped((v) => !v);
                    playSfx('flashlight');
                  }}
                  aria-label="翻转 044 号钥匙红牌"
                  className="cine-btn group relative flex h-28 w-20 shrink-0 cursor-pointer flex-col items-center justify-center border border-[#d66a5e]/60 bg-gradient-to-b from-[#992a22] to-[#6f1c17] px-2 text-center shadow-[0_12px_26px_rgba(0,0,0,0.55)]"
                >
                  <span
                    aria-hidden="true"
                    className="mb-2 h-2.5 w-2.5 rounded-full border border-[#efe6d2]/55 bg-[#0a0d0b]"
                  />
                  <span className="text-[11px] tracking-[0.16em] text-[#f5e7cf]/85">
                    {flipped ? STUB_044_DOSSIER.keyTagBack[0] : STUB_044_DOSSIER.keyTagFront[0]}
                  </span>
                  <span className="font-mono-meter mt-1 text-[20px] font-bold tracking-[0.14em] text-[#fff4de]">
                    {flipped ? STUB_044_DOSSIER.keyTagBack[1] : STUB_044_DOSSIER.keyTagFront[1]}
                  </span>
                </button>

                <p className="text-[14px] leading-[1.75] text-[#c2b9a5]">
                  {STUB_044_DOSSIER.keyRegistryNote}
                </p>
              </div>
            </div>

            {/* Dynamic Verdict Ledger */}
            <div
              aria-live="polite"
              className={`border p-6 transition-colors duration-300 ${
                decision === 'signed'
                  ? 'border-[#9e2f28]/70 bg-[#1c0d0c]/92'
                  : decision === 'rejected'
                    ? 'border-[#dfc284]/55 bg-[#121814]/92'
                    : 'border-[#efe6d2]/12 bg-[#111513]/85'
              }`}
            >
              {outcome ? (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`font-mono-meter text-[12px] tracking-[0.18em] ${
                        decision === 'signed' ? 'text-[#e36c60]' : 'text-[#dfc284]'
                      }`}
                    >
                      {decision === 'signed' ? '核销回执 · 异常触发' : '退单回执 · 守则成立'}
                    </span>
                    <span className="font-mono-meter text-[11px] text-[#9d9582]">
                      KEY [{outcome.key}]
                    </span>
                  </div>
                  <h3 className="font-kaiti-cn mt-3 text-[22px] tracking-[0.1em] text-[#efe6d2]">
                    {outcome.outcomeTitle}
                  </h3>
                  <p className="mt-2.5 text-[15px] leading-[1.82] text-[#d5ccb8]">
                    {outcome.outcomeBody}
                  </p>
                </>
              ) : (
                <>
                  <div className="font-mono-meter text-[12px] tracking-[0.18em] text-[#dfc284]">
                    待核验 · 键盘 E / Q 同步可用
                  </div>
                  <h3 className="font-kaiti-cn mt-2.5 text-[20px] tracking-[0.1em] text-[#efe6d2]">
                    请核对示数与经办栏
                  </h3>
                  <p className="mt-2 text-[14.5px] leading-[1.8] text-[#9d9582]">
                    上期底数 <span className="font-mono-meter text-[#efe6d2]">0404.3</span>，本次示数 <span className="font-mono-meter text-[#e07065]">0404.0</span>，且经办栏已落墨。按住 0.85 秒落章，决定这张存根的去向。
                  </p>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
