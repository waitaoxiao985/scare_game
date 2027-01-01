import { useCallback, useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX, Play, Pause, Lock } from 'lucide-react';
import {
  OPENING_REEL_BEATS,
  SITE_MEDIA,
  TAPE_ARCHIVE,
  type TapeArchiveItem,
} from '../../../data/officialSiteData';

interface ActTapeVaultProps {
  reducedMotion: boolean;
  trailerTrigger: number;
  playSfx: (name: 'flashlight' | 'tapeInsert' | 'stamp' | 'meterArc') => void;
  onGlitchPulse: () => void;
}

export function ActTapeVault({
  reducedMotion,
  trailerTrigger,
  playSfx,
  onGlitchPulse,
}: ActTapeVaultProps) {
  const [activeId, setActiveId] = useState<string>(TAPE_ARCHIVE[0].id);
  const [sealedNotice, setSealedNotice] = useState<TapeArchiveItem | null>(null);
  const [jitterId, setJitterId] = useState<string | null>(null);
  const [tearKey, setTearKey] = useState(0);
  const [videoMuted, setVideoMuted] = useState(true);
  const [videoPlaying, setVideoPlaying] = useState(true);
  const [currentSec, setCurrentSec] = useState(0);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const jitterTimerRef = useRef<number | null>(null);

  const activeTape = TAPE_ARCHIVE.find((t) => t.id === activeId) ?? TAPE_ARCHIVE[0];
  const hasVideo = Boolean(activeTape.previewVideo);

  // Sync with Hero "观看 26s 实机预告" button: load Tape 00, unmute & restart reel
  useEffect(() => {
    if (trailerTrigger === 0) return;
    setActiveId(TAPE_ARCHIVE[0].id);
    setSealedNotice(null);
    setVideoMuted(false);
    setVideoPlaying(true);
    setTearKey((n) => n + 1);
    onGlitchPulse();
    const vid = videoRef.current;
    if (vid) {
      vid.currentTime = 0;
      vid.muted = false;
      void vid.play().catch(() => {
        vid.muted = true;
        setVideoMuted(true);
        void vid.play().catch(() => {});
      });
    }
  }, [trailerTrigger, onGlitchPulse]);

  useEffect(() => {
    return () => {
      if (jitterTimerRef.current !== null) window.clearTimeout(jitterTimerRef.current);
    };
  }, []);

  // Auto-pause CRT video when tab is hidden
  useEffect(() => {
    const onVis = () => {
      const vid = videoRef.current;
      if (!vid) return;
      if (document.hidden) {
        vid.pause();
      } else if (videoPlaying) {
        void vid.play().catch(() => {});
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [videoPlaying]);

  const handleSelectTape = useCallback(
    (tape: TapeArchiveItem) => {
      if (tape.status === 'sealed') {
        playSfx('flashlight');
        setSealedNotice(tape);
        setJitterId(null);
        window.requestAnimationFrame(() => setJitterId(tape.id));
        if (jitterTimerRef.current !== null) window.clearTimeout(jitterTimerRef.current);
        jitterTimerRef.current = window.setTimeout(() => setJitterId(null), 320);
        return;
      }

      setSealedNotice(null);
      setActiveId(tape.id);
      setTearKey((n) => n + 1);
      playSfx('tapeInsert');
      onGlitchPulse();

      if (tape.previewVideo && videoRef.current) {
        videoRef.current.currentTime = 0;
        setVideoPlaying(true);
        void videoRef.current.play().catch(() => {});
      }
    },
    [playSfx, onGlitchPulse]
  );

  const togglePlay = () => {
    const vid = videoRef.current;
    if (!vid) return;
    if (vid.paused) {
      setVideoPlaying(true);
      void vid.play().catch(() => {});
    } else {
      setVideoPlaying(false);
      vid.pause();
    }
  };

  const toggleMute = () => {
    const vid = videoRef.current;
    const next = !videoMuted;
    setVideoMuted(next);
    if (vid) {
      vid.muted = next;
      if (!next && vid.paused) {
        setVideoPlaying(true);
        void vid.play().catch(() => {});
      }
    }
  };

  const activeBeat =
    OPENING_REEL_BEATS.find((b) => currentSec >= b.startSec && currentSec < b.endSec) ??
    OPENING_REEL_BEATS[0];

  const progressPct = Math.min(100, (currentSec / SITE_MEDIA.videos.reelPreview.durationSec) * 100);

  return (
    <section
      id="act-tape-desk"
      data-act="act-4-tape-desk"
      aria-label="暗室选带桌与录像带档案库"
      className="relative bg-[#090c0a] py-24 sm:py-32"
    >
      <div className="relative z-30 mx-auto max-w-[1380px] px-6 sm:px-12 lg:px-16">
        {/* Header */}
        <div className="mb-12 grid gap-5 lg:grid-cols-12 lg:items-end">
          <div className="lg:col-span-7">
            <p className="font-mono-meter text-[12px] tracking-[0.22em] text-[#dfc284]">
              第四幕 · CH-04 暗室选带桌
            </p>
            <h2 className="font-kaiti-cn mt-2 text-[clamp(2.1rem,4.4vw,3.4rem)] leading-[1.12] tracking-[0.12em] text-[#efe6d2]">
              VHS 录像带档案库
            </h2>
          </div>
          <p className="text-[15.5px] leading-[1.8] text-[#b4ab97] lg:col-span-5">
            桌面绿罩台灯下陈列着八盘实录磁带。点击任一盘推入监视器——前三盘已启封，后五盘贴着城南供电所封条。
          </p>
        </div>

        {/* Upper desk: 1999 CRT monitor (left 7 cols) + Active Tape Dossier (right 5 cols) */}
        <div className="grid items-stretch gap-8 lg:grid-cols-12">
          {/* CRT Monitor */}
          <div className="cine-crt-bezel relative flex flex-col justify-between border border-[#3d4f43]/45 p-4 sm:p-6 lg:col-span-7">
            {/* Monitor top faceplate */}
            <div className="mb-3 flex items-center justify-between text-[11.5px] tracking-[0.18em] text-[#9fb1a4]">
              <span className="font-mono-meter flex items-center gap-2">
                <span className="inline-block h-2 w-2 rounded-full bg-[#6bd488] shadow-[0_0_8px_rgba(107,212,136,0.8)]" />
                <span>CH-04 · VHS 监视器</span>
              </span>
              <span className="font-mono-meter text-[#dfc284]">{activeTape.recordTime}</span>
            </div>

            {/* Curved glass viewport */}
            <div className="cine-crt-screen relative aspect-[16/9] w-full overflow-hidden bg-[#060807]">
              {hasVideo ? (
                <video
                  ref={videoRef}
                  key={activeTape.previewVideo}
                  src={activeTape.previewVideo}
                  poster={activeTape.previewImage}
                  autoPlay={!reducedMotion}
                  loop
                  muted={videoMuted}
                  playsInline
                  onTimeUpdate={(e) => setCurrentSec(e.currentTarget.currentTime)}
                  className="cine-media h-full w-full object-cover"
                />
              ) : (
                <img
                  src={activeTape.previewImage}
                  alt={activeTape.labelTitle}
                  className={`cine-media h-full w-full object-cover ${reducedMotion ? '' : 'cine-kenburns'}`}
                />
              )}

              {/* Subtle CRT scanlines */}
              <div aria-hidden="true" className="cine-crt-scan pointer-events-none absolute inset-0" />

              {/* 220ms VHS tracking tear overlay when switching tapes */}
              {tearKey > 0 && !reducedMotion && (
                <div
                  key={`tear-${tearKey}`}
                  aria-hidden="true"
                  className="cine-vhs-tear pointer-events-none absolute inset-0 z-20"
                />
              )}

              {/* On-screen VCR HUD badge */}
              <div className="pointer-events-none absolute top-3.5 left-4 z-10 flex items-center gap-2 bg-[#070a08]/70 px-2.5 py-1 font-mono-meter text-[11px] tracking-[0.16em] text-[#efe6d2]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#c93d32]" />
                <span>{hasVideo ? 'PLAY ▶' : 'STILL ❚❚'}</span>
                <span className="text-[#dfc284]">{activeTape.code} 号带</span>
              </div>
            </div>

            {/* Monitor bottom control strip & live synced reel subtitle */}
            <div className="mt-4 space-y-3">
              {hasVideo ? (
                <>
                  <div className="h-[2px] w-full bg-[#efe6d2]/12">
                    <div
                      className="h-full bg-[#dfc284]"
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0 flex-1 text-[13.5px] leading-[1.6] text-[#e5dcc7]">
                      <span className="font-mono-meter mr-2 text-[11.5px] text-[#dfc284]">
                        [{activeBeat.dateCode}]
                      </span>
                      <span>
                        {activeBeat.speaker ? `${activeBeat.speaker}：` : ''}
                        {activeBeat.subtitle}
                      </span>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={togglePlay}
                        aria-label={videoPlaying ? '暂停实机预告' : '播放实机预告'}
                        className="cine-btn inline-flex h-8 cursor-pointer items-center gap-1.5 border border-[#efe6d2]/20 bg-[#0d120f] px-3 text-[12px] text-[#efe6d2] hover:border-[#dfc284]/65"
                      >
                        {videoPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                        <span>{videoPlaying ? '暂停' : '播放'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={toggleMute}
                        aria-label={videoMuted ? '开启短片原声' : '静音短片原声'}
                        className="cine-btn inline-flex h-8 cursor-pointer items-center gap-1.5 border border-[#dfc284]/40 bg-[#0d120f] px-3 text-[12px] text-[#dfc284] hover:border-[#dfc284]"
                      >
                        {videoMuted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
                        <span>{videoMuted ? '开启原声' : '静音'}</span>
                      </button>
                    </div>
                  </div>
                </>
              ) : (
                <div className="flex items-center justify-between text-[13px] text-[#b4ab97]">
                  <span>二楼二〇三后厨现场静帧 · 实装独立查账卷宗</span>
                  <span className="font-mono-meter text-[11.5px] text-[#dfc284]">CASE-02</span>
                </div>
              )}
            </div>
          </div>

          {/* Active Tape Dossier */}
          <aside className="flex flex-col justify-between border border-[#efe6d2]/12 bg-[#111513]/92 p-6 sm:p-8 lg:col-span-5">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#efe6d2]/12 pb-4">
                <span className="font-mono-meter border border-[#dfc284]/45 bg-[#dfc284]/10 px-2.5 py-0.5 text-[12px] tracking-[0.16em] text-[#dfc284]">
                  TAPE {activeTape.code} · {activeTape.statusLabel}
                </span>
                <span className="text-[12.5px] text-[#9d9582]">{activeTape.floorTag}</span>
              </div>

              <h3 className="font-kaiti-cn mt-5 text-[30px] tracking-[0.12em] text-[#efe6d2]">
                {activeTape.labelTitle}
              </h3>
              <p className="mt-1.5 text-[13.5px] tracking-[0.06em] text-[#dfc284]/85">
                {activeTape.shelfSubLabel}
              </p>

              <p className="mt-5 text-[16px] leading-[1.85] text-[#d6cdb9]">
                {activeTape.summary}
              </p>

              <div className="mt-6 border-t border-[#efe6d2]/10 pt-4">
                <div className="text-[12px] tracking-[0.16em] text-[#9d9582]">本卷核验焦点</div>
                <p className="mt-1.5 text-[14.5px] leading-[1.7] text-[#efe6d2]/90">
                  {activeTape.meterFocus}
                </p>
              </div>
            </div>

            <div className="mt-6 border-l-2 border-[#9e2f28]/80 bg-[#0b0e0c] px-4 py-3.5 text-[14.5px] leading-[1.7] italic text-[#df8c83]">
              “{activeTape.fieldNote}”
            </div>
          </aside>
        </div>

        {/* Sealed tape whisper bar */}
        {sealedNotice && (
          <div
            role="status"
            aria-live="polite"
            className="mt-6 flex flex-wrap items-center justify-between gap-3 border border-[#9e2f28]/55 bg-[#1b0e0d]/90 px-5 py-3.5 text-[14px] text-[#f0d0cb]"
          >
            <div className="flex items-start gap-2.5">
              <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[#d85c50]" aria-hidden="true" />
              <div>
                <span className="font-semibold text-[#f8e4df]">{sealedNotice.labelTitle}</span>
                <span className="mx-2 text-[#9e2f28]">|</span>
                <span>{sealedNotice.summary}</span>
                <span className="ml-2 text-[12.5px] text-[#d79b93]">（{sealedNotice.fieldNote}）</span>
              </div>
            </div>
          </div>
        )}

        {/* Physical VHS Cassette Shelf (00 - 07) */}
        <div className="mt-10 border-t border-[#efe6d2]/12 pt-8">
          <div className="mb-4 flex items-center justify-between text-[12.5px] text-[#9d9582]">
            <span className="tracking-[0.14em]">点选磁带推入机槽（00–02 可放映 · 03–07 封存）</span>
            <span className="font-mono-meter">VHS E-180 · PAL</span>
          </div>

          <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-4 lg:grid-cols-8">
            {TAPE_ARCHIVE.map((tape) => {
              const isInserted = tape.id === activeTape.id;
              const isSealed = tape.status === 'sealed';
              const isJittering = jitterId === tape.id;

              return (
                <button
                  key={tape.id}
                  type="button"
                  onClick={() => handleSelectTape(tape)}
                  data-inserted={isInserted ? 'true' : 'false'}
                  data-jitter={isJittering ? 'true' : 'false'}
                  aria-pressed={isInserted}
                  className={`cine-tape relative flex min-h-[168px] cursor-pointer flex-col justify-between overflow-hidden border p-3 text-left ${
                    isInserted
                      ? 'border-[#dfc284] bg-[#1a201c]'
                      : isSealed
                        ? 'border-[#efe6d2]/10 bg-[#0f1210] opacity-80'
                        : 'border-[#efe6d2]/20 bg-[#141916] hover:border-[#dfc284]/65'
                  }`}
                >
                  {/* Cassette top grip ridges & reel window */}
                  <div>
                    <div className="flex items-center justify-between">
                      <span
                        className={`font-mono-meter text-[18px] font-bold tracking-[0.1em] ${
                          isInserted ? 'text-[#dfc284]' : isSealed ? 'text-[#7c7669]' : 'text-[#efe6d2]'
                        }`}
                      >
                        {tape.code}
                      </span>
                      <span
                        aria-hidden="true"
                        className={`h-2 w-2 rounded-full ${
                          isInserted
                            ? 'bg-[#dfc284] shadow-[0_0_8px_rgba(223,194,132,0.8)]'
                            : isSealed
                              ? 'bg-[#9e2f28]/60'
                              : 'bg-[#efe6d2]/25'
                        }`}
                      />
                    </div>

                    {/* Dual tape spool graphic */}
                    <div
                      aria-hidden="true"
                      className="mt-2.5 flex items-center justify-between border border-[#efe6d2]/10 bg-[#080a09] px-2.5 py-1.5"
                    >
                      <span className="h-3.5 w-3.5 rounded-full border border-[#efe6d2]/25 bg-[#161a18]" />
                      <span className="h-[1px] flex-1 bg-[#efe6d2]/12" />
                      <span className="h-3.5 w-3.5 rounded-full border border-[#efe6d2]/25 bg-[#161a18]" />
                    </div>
                  </div>

                  {/* Paper spine sticker */}
                  <div className="mt-3 border-l-2 border-[#dfc284]/50 bg-[#ece3ce]/92 px-2 py-1.5 text-[#1c1813]">
                    <div className="truncate text-[12.5px] font-semibold leading-snug">
                      {tape.labelTitle.replace(/^\d+\s*·\s*/, '')}
                    </div>
                    <div className="truncate text-[10.5px] text-[#5e5445]">{tape.floorTag}</div>
                  </div>

                  {/* Diagonal crimson paper seal for 03-07 */}
                  {isSealed && (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-[-20%] top-[44%] -rotate-12 border-y border-[#e3867c]/40 bg-[#8d241d]/92 py-0.5 text-center text-[10px] tracking-[0.26em] text-[#f7e7e4] shadow-md"
                    >
                      封存 · 暂未启封
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
