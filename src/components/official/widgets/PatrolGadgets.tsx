import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, Download, DoorClosed, Flashlight, FlashlightOff, X } from 'lucide-react';
import {
  CINEMA_ACTS,
  SITE_META,
  type CinemaActId,
} from '../../../data/officialSiteData';
import type { SiteSfxId } from '../hooks/useCinemaAudio';

interface PatrolGadgetsProps {
  activeAct: CinemaActId;
  flashlightOn: boolean;
  ccdMode: boolean;
  reducedMotion: boolean;
  photoTrigger: number;
  knockTrigger: number;
  getTimecode: () => string;
  onToggleFlashlight: () => void;
  onTriggerPhoto: () => void;
  onTriggerKnock: () => void;
  onGlitchPulse: () => void;
  playSfx: (id: SiteSfxId) => void;
}

interface DoorKnockResponse {
  readonly room: string;
  readonly line: string;
  readonly tone: 'quiet' | 'warm' | 'eerie';
}

const DOOR_KNOCK_SEQUENCE: readonly DoorKnockResponse[] = [
  {
    room: '101 室 · 堂屋',
    line: '叩门三声。门后极静，只有电表铝盘缓慢刮过黑线的轻响。',
    tone: 'quiet',
  },
  {
    room: '102 室 · 杂物间',
    line: '门锁轻晃，铁链贴着门框响了一下。门缝里透出潮湿的旧煤球味。',
    tone: 'quiet',
  },
  {
    room: '104 室 · 红灯户',
    line: '……门板后面传出一声很轻的干咳。（停电解除 · 走廊顶灯复明）',
    tone: 'warm',
  },
  {
    room: '404 室 · 封存户',
    line: '门板冰凉。猫眼后面的暗影，好像刚刚挪开眼睛。',
    tone: 'eerie',
  },
];

interface CapturedPolaroid {
  readonly id: number;
  readonly dataUrl: string;
  readonly filename: string;
  readonly title: string;
  readonly stamp: string;
  readonly ccd: boolean;
}

async function renderEvidencePolaroid(
  imageSrc: string,
  actTitle: string,
  timecode: string,
  ccdMode: boolean,
): Promise<string> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('image load failed'));
    el.src = imageSrc;
  });

  const width = 960;
  const height = 680;
  const padX = 44;
  const padTop = 44;
  const photoW = width - padX * 2;
  const photoH = Math.round((photoW * 9) / 16);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return imageSrc;

  // 1999 泛黄相纸底框
  ctx.fillStyle = '#ece3ce';
  ctx.fillRect(0, 0, width, height);

  // 极淡纸面老化暗角
  const paperGrad = ctx.createRadialGradient(
    width * 0.5,
    height * 0.45,
    width * 0.15,
    width * 0.5,
    height * 0.5,
    width * 0.72,
  );
  paperGrad.addColorStop(0, 'rgba(255, 252, 244, 0.25)');
  paperGrad.addColorStop(1, 'rgba(92, 78, 56, 0.16)');
  ctx.fillStyle = paperGrad;
  ctx.fillRect(0, 0, width, height);

  // 实机画面（等比 cover 裁切）
  ctx.save();
  ctx.beginPath();
  ctx.rect(padX, padTop, photoW, photoH);
  ctx.clip();

  const imgRatio = img.naturalWidth / Math.max(1, img.naturalHeight);
  const boxRatio = photoW / photoH;
  let drawW = photoW;
  let drawH = photoH;
  let drawX = padX;
  let drawY = padTop;
  if (imgRatio > boxRatio) {
    drawH = photoH;
    drawW = photoH * imgRatio;
    drawX = padX - (drawW - photoW) / 2;
  } else {
    drawW = photoW;
    drawH = photoW / imgRatio;
    drawY = padTop - (drawH - photoH) / 2;
  }
  ctx.drawImage(img, drawX, drawY, drawW, drawH);

  // CCD 模式轻度扫描线与复古偏色
  if (ccdMode) {
    ctx.fillStyle = 'rgba(18, 28, 22, 0.16)';
    ctx.fillRect(padX, padTop, photoW, photoH);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.14)';
    for (let y = padTop; y < padTop + photoH; y += 4) {
      ctx.fillRect(padX, y, photoW, 1);
    }
  }

  // 右下角 1999 橙红数码胶片时码
  ctx.font = 'bold 26px Consolas, "Courier New", monospace';
  ctx.fillStyle = 'rgba(255, 134, 48, 0.92)';
  ctx.shadowColor = 'rgba(255, 78, 20, 0.72)';
  ctx.shadowBlur = 10;
  ctx.textAlign = 'right';
  ctx.fillText(`'99 11 27  ${timecode}`, padX + photoW - 22, padTop + photoH - 22);
  ctx.restore();

  // 相框内细边线
  ctx.strokeStyle = 'rgba(20, 22, 20, 0.25)';
  ctx.lineWidth = 2;
  ctx.strokeRect(padX, padTop, photoW, photoH);

  // 底部手写归档注记
  ctx.shadowBlur = 0;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#23201b';
  ctx.font = '600 28px "STKaiti", "KaiTi", "Songti SC", serif';
  ctx.fillText(`幸福里 404 · ${actTitle}`, padX, padTop + photoH + 58);

  ctx.fillStyle = '#62594a';
  ctx.font = '18px "STKaiti", "KaiTi", serif';
  ctx.fillText(
    `${SITE_META.docNo} · ${ccdMode ? '1999 CCD 取证底片' : '雨夜实景底片'}`,
    padX,
    padTop + photoH + 92,
  );

  // 右下角朱砂「取证」方印
  const sealX = width - padX - 88;
  const sealY = padTop + photoH + 26;
  ctx.save();
  ctx.translate(sealX + 44, sealY + 34);
  ctx.rotate(-0.07);
  ctx.strokeStyle = 'rgba(158, 47, 40, 0.85)';
  ctx.lineWidth = 2.5;
  ctx.strokeRect(-42, -30, 84, 60);
  ctx.fillStyle = 'rgba(158, 47, 40, 0.9)';
  ctx.font = 'bold 24px "STKaiti", "KaiTi", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('取证', 0, 2);
  ctx.restore();

  return canvas.toDataURL('image/png');
}

export function PatrolGadgets({
  activeAct,
  flashlightOn,
  ccdMode,
  reducedMotion,
  photoTrigger,
  knockTrigger,
  getTimecode,
  onToggleFlashlight,
  onTriggerPhoto,
  onTriggerKnock,
  onGlitchPulse,
  playSfx,
}: PatrolGadgetsProps) {
  const [flashBurst, setFlashBurst] = useState<'none' | 'shutter' | 'lamp' | 'eerie'>('none');
  const [polaroid, setPolaroid] = useState<CapturedPolaroid | null>(null);
  const [polaroidHovered, setPolaroidHovered] = useState(false);
  const [knockNotice, setKnockNotice] = useState<(DoorKnockResponse & { id: number }) | null>(null);

  const lastPhotoRef = useRef(photoTrigger);
  const lastKnockRef = useRef(knockTrigger);
  const knockIndexRef = useRef(0);
  const flashTimerRef = useRef<number | null>(null);
  const knockTimerRef = useRef<number | null>(null);
  const polaroidTimerRef = useRef<number | null>(null);

  const triggerBurst = useCallback((kind: 'shutter' | 'lamp' | 'eerie', ms: number) => {
    setFlashBurst(kind);
    if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current);
    flashTimerRef.current = window.setTimeout(() => {
      setFlashBurst('none');
      flashTimerRef.current = null;
    }, ms);
  }, []);

  // [C] 定格取证拍照
  useEffect(() => {
    if (photoTrigger <= lastPhotoRef.current) return;
    lastPhotoRef.current = photoTrigger;

    playSfx('stamp');
    if (!reducedMotion) {
      triggerBurst('shutter', 160);
    }

    const actInfo = CINEMA_ACTS.find((a) => a.id === activeAct) ?? CINEMA_ACTS[0];
    const timecode = getTimecode();
    const captureId = Date.now();
    let cancelled = false;

    void renderEvidencePolaroid(actInfo.backdropSrc, actInfo.title, timecode, ccdMode)
      .then((dataUrl) => {
        if (cancelled) return;
        setPolaroid({
          id: captureId,
          dataUrl,
          filename: `xingfuli404-${timecode.replace(':', '')}.png`,
          title: actInfo.title,
          stamp: `1999.11.27 ${timecode}`,
          ccd: ccdMode,
        });
      })
      .catch(() => {
        if (cancelled) return;
        setPolaroid({
          id: captureId,
          dataUrl: actInfo.backdropSrc,
          filename: `xingfuli404-${timecode.replace(':', '')}.webp`,
          title: actInfo.title,
          stamp: `1999.11.27 ${timecode}`,
          ccd: ccdMode,
        });
      });

    return () => {
      cancelled = true;
    };
  }, [photoTrigger, activeAct, ccdMode, reducedMotion, getTimecode, playSfx, triggerBurst]);

  // 拍立得自动收起（悬停时暂停，便于下载）
  useEffect(() => {
    if (!polaroid || polaroidHovered) return;
    if (polaroidTimerRef.current !== null) window.clearTimeout(polaroidTimerRef.current);
    polaroidTimerRef.current = window.setTimeout(() => {
      setPolaroid(null);
      polaroidTimerRef.current = null;
    }, 6200);
    return () => {
      if (polaroidTimerRef.current !== null) {
        window.clearTimeout(polaroidTimerRef.current);
        polaroidTimerRef.current = null;
      }
    };
  }, [polaroid, polaroidHovered]);

  // [R] 敲门三下试探住户
  useEffect(() => {
    if (knockTrigger <= lastKnockRef.current) return;
    lastKnockRef.current = knockTrigger;

    const item = DOOR_KNOCK_SEQUENCE[knockIndexRef.current % DOOR_KNOCK_SEQUENCE.length];
    knockIndexRef.current += 1;

    setKnockNotice({ ...item, id: Date.now() });

    if (item.tone === 'eerie') {
      playSfx('meterArc');
      onGlitchPulse();
      if (!reducedMotion) triggerBurst('eerie', 240);
    } else if (item.tone === 'warm') {
      playSfx('flashlight');
      if (!reducedMotion) triggerBurst('lamp', 260);
    } else {
      playSfx('flashlight');
    }

    if (knockTimerRef.current !== null) window.clearTimeout(knockTimerRef.current);
    knockTimerRef.current = window.setTimeout(() => {
      setKnockNotice(null);
      knockTimerRef.current = null;
    }, 3800);
  }, [knockTrigger, reducedMotion, onGlitchPulse, playSfx, triggerBurst]);

  useEffect(() => {
    return () => {
      if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current);
      if (knockTimerRef.current !== null) window.clearTimeout(knockTimerRef.current);
      if (polaroidTimerRef.current !== null) window.clearTimeout(polaroidTimerRef.current);
    };
  }, []);

  return (
    <>
      {/* 闪光灯 / 顶灯复明 / 404 红闪瞬态层（常驻轻量，opacity 切换零重排） */}
      <div
        aria-hidden="true"
        className={`pointer-events-none fixed inset-0 z-[45] transition-opacity duration-200 ${
          flashBurst === 'shutter'
            ? 'bg-[#f6efdc]/45 opacity-100'
            : flashBurst === 'lamp'
              ? 'bg-[#dfc284]/20 opacity-100'
              : flashBurst === 'eerie'
                ? 'bg-[#9e2f28]/24 opacity-100'
                : 'opacity-0'
        }`}
      />

      {/* [F] 熄灯状态下的隐秘暗红批注（呼应游戏「红灯亮起立刻熄灯」守则） */}
      <div
        aria-live="polite"
        className={`pointer-events-none fixed top-[74px] right-6 z-[35] hidden items-center gap-2 border border-[#9e2f28]/45 bg-[#190a09]/78 px-3 py-1.5 text-[12px] tracking-[0.16em] text-[#e0766c] backdrop-blur-sm transition-opacity duration-300 sm:flex ${
          flashlightOn ? 'opacity-0' : 'opacity-100'
        }`}
      >
        <span aria-hidden="true" className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#c9473c]" />
        <span>手电已熄 · 四楼红窗微光浮现</span>
      </div>

      {/* [R] 敲门回应字幕条（顶部偏下居中，不遮挡操作区） */}
      {knockNotice && (
        <div
          key={knockNotice.id}
          role="status"
          aria-live="polite"
          className={`fixed bottom-16 left-1/2 z-40 w-[min(92vw,560px)] -translate-x-1/2 border px-5 py-3 backdrop-blur-md transition-opacity duration-300 ${
            knockNotice.tone === 'eerie'
              ? 'border-[#9e2f28]/65 bg-[#190a09]/92 text-[#f0c7c2]'
              : knockNotice.tone === 'warm'
                ? 'border-[#dfc284]/60 bg-[#141712]/92 text-[#f4ead3]'
                : 'border-[#efe6d2]/20 bg-[#0d100e]/90 text-[#e4dcc8]'
          }`}
        >
          <div className="flex items-center justify-between gap-3">
            <span className="font-mono-meter text-[11px] tracking-[0.2em] text-[#dfc284]">
              叩门回声 · {knockNotice.room}
            </span>
            <span className="font-mono-meter text-[10px] tracking-[0.14em] text-[#9d9582]">
              [R] 继续敲门
            </span>
          </div>
          <p className="mt-1 text-[13.5px] leading-relaxed tracking-[0.06em]">
            {knockNotice.line}
          </p>
        </div>
      )}

      {/* [C] 1999 取证拍立得卡片（右下角弹出，支持一键下载真实合成 PNG） */}
      {polaroid && (
        <aside
          key={polaroid.id}
          aria-label="1999 取证底片预览"
          onMouseEnter={() => setPolaroidHovered(true)}
          onMouseLeave={() => setPolaroidHovered(false)}
          className="fixed right-5 bottom-14 z-[45] w-[248px] border border-[#efe6d2]/28 bg-[#121614]/95 p-2.5 shadow-[0_24px_56px_-18px_rgba(0,0,0,0.9)] backdrop-blur-md sm:right-8 sm:w-[272px]"
        >
          <div className="mb-1.5 flex items-center justify-between text-[11px] text-[#bfb6a1]">
            <span className="font-mono-meter tracking-[0.14em] text-[#dfc284]">
              已定格底片 · {polaroid.stamp}
            </span>
            <button
              type="button"
              onClick={() => setPolaroid(null)}
              aria-label="关闭底片预览"
              className="cine-btn cursor-pointer p-0.5 text-[#9d9582] hover:text-[#efe6d2]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
          <div className="overflow-hidden border border-[#efe6d2]/15 bg-[#090b0a]">
            <img
              src={polaroid.dataUrl}
              alt={`幸福里 404 取证底片：${polaroid.title}`}
              className="block h-auto w-full"
            />
          </div>
          <div className="mt-2 flex items-center justify-between gap-2">
            <span className="truncate text-[11.5px] text-[#cbc2ad]">
              {polaroid.title}
              {polaroid.ccd ? ' · CCD' : ''}
            </span>
            <a
              href={polaroid.dataUrl}
              download={polaroid.filename}
              className="cine-btn inline-flex shrink-0 items-center gap-1 border border-[#dfc284]/60 bg-[#dfc284]/12 px-2.5 py-1 text-[11px] tracking-[0.12em] text-[#f3e3bd] hover:bg-[#dfc284]/24"
            >
              <Download className="h-3 w-3" aria-hidden="true" />
              <span>保存底片</span>
            </a>
          </div>
        </aside>
      )}

      {/* 桌面端左下角极简巡楼交互工具条（可点击或直接按键 F / C / R 触发） */}
      <div
        aria-label="巡楼互动快捷键"
        className="fixed bottom-4 left-6 z-[35] hidden items-center gap-1.5 border border-[#efe6d2]/12 bg-[#090b0a]/72 px-2.5 py-1.5 text-[11px] text-[#a9a18f] backdrop-blur-md lg:flex"
      >
        <button
          type="button"
          onClick={onToggleFlashlight}
          aria-pressed={flashlightOn}
          title="开关铁壳手电筒 (快捷键 F)"
          className={`cine-btn inline-flex cursor-pointer items-center gap-1.5 px-1.5 py-0.5 tracking-[0.08em] ${
            flashlightOn
              ? 'text-[#dfc284] hover:text-[#f5e3b6]'
              : 'text-[#8c8473] hover:text-[#efe6d2]'
          }`}
        >
          {flashlightOn ? (
            <Flashlight className="h-3 w-3" aria-hidden="true" />
          ) : (
            <FlashlightOff className="h-3 w-3" aria-hidden="true" />
          )}
          <span className="font-mono-meter opacity-80">[F]</span>
          <span>{flashlightOn ? '手电开' : '手电关'}</span>
        </button>

        <span aria-hidden="true" className="h-3 w-[1px] bg-[#efe6d2]/14" />

        <button
          type="button"
          onClick={onTriggerPhoto}
          title="1999 闪光灯定格取证拍照 (快捷键 C)"
          className="cine-btn inline-flex cursor-pointer items-center gap-1.5 px-1.5 py-0.5 tracking-[0.08em] text-[#b4ab97] hover:text-[#efe6d2]"
        >
          <Camera className="h-3 w-3" aria-hidden="true" />
          <span className="font-mono-meter opacity-80">[C]</span>
          <span>取证拍照</span>
        </button>

        <span aria-hidden="true" className="h-3 w-[1px] bg-[#efe6d2]/14" />

        <button
          type="button"
          onClick={onTriggerKnock}
          title="叩响楼内防盗门试探动静 (快捷键 R)"
          className="cine-btn inline-flex cursor-pointer items-center gap-1.5 px-1.5 py-0.5 tracking-[0.08em] text-[#b4ab97] hover:text-[#efe6d2]"
        >
          <DoorClosed className="h-3 w-3" aria-hidden="true" />
          <span className="font-mono-meter opacity-80">[R]</span>
          <span>敲门试探</span>
        </button>
      </div>
    </>
  );
}
