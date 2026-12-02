/**
 * 序章 · 老周终幕交互演出遮罩
 * ------------------------------------------------------------------
 * 阶段 1：半透明暗角透出 404 房间，展示表箱内侧泛黄销户存根特写 + 老周独白 + 拔笔按钮
 * 阶段 2：触发 onWriteRedNote?.()，红笔批注逐行浮现于木夹板边缘（满 1.45s 后触发 3D 扑杀或回退阶段 3）
 * 接力期（jumpScarePlaying === true）：返回 null，彻底让开视野给底层 Three.js 演完 1.85s 真 3D 女鬼破门扑倒镜头
 * 余波字幕（showAftermathCaption === true）：全黑底色 + 冷白铅印字幕停留 1.35s 后淡出并调用 onComplete()
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';

export interface PrologueClimaxOverlayProps {
  open: boolean;
  jumpScarePlaying?: boolean;
  showAftermathCaption?: boolean;
  onWriteRedNote?: () => void;
  onTrigger3DJumpScare?: () => void;
  onComplete: () => void;
}

type ClimaxStage = 1 | 2 | 3;

export const PrologueClimaxOverlay: React.FC<PrologueClimaxOverlayProps> = ({
  open,
  jumpScarePlaying = false,
  showAftermathCaption = false,
  onWriteRedNote,
  onTrigger3DJumpScare,
  onComplete,
}) => {
  const [stage, setStage] = useState<ClimaxStage>(1);
  const [noteLineStep, setNoteLineStep] = useState<number>(0);
  const [stage3Phase, setStage3Phase] = useState<'scare' | 'caption' | 'fadeout'>('scare');
  const [aftermathFading, setAftermathFading] = useState(false);

  const onWriteRedNoteRef = useRef(onWriteRedNote);
  const onTrigger3DJumpScareRef = useRef(onTrigger3DJumpScare);
  const onCompleteRef = useRef(onComplete);
  onWriteRedNoteRef.current = onWriteRedNote;
  onTrigger3DJumpScareRef.current = onTrigger3DJumpScare;
  onCompleteRef.current = onComplete;

  const advancedRef = useRef(false);

  // 每次重新打开时归零状态
  useEffect(() => {
    if (!open) return;
    advancedRef.current = false;
    setStage(1);
    setNoteLineStep(0);
    setStage3Phase('scare');
    setAftermathFading(false);
  }, [open]);

  const enterStage2 = useCallback(() => {
    if (advancedRef.current) return;
    advancedRef.current = true;
    onWriteRedNoteRef.current?.();
    setNoteLineStep(1);
    setStage(2);
  }, []);

  // 阶段 1 键盘交互（E / Enter / Space）
  useEffect(() => {
    if (!open || stage !== 1 || jumpScarePlaying || showAftermathCaption) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'e' || e.key === 'E' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        enterStage2();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, stage, jumpScarePlaying, showAftermathCaption, enterStage2]);

  // 阶段 2：红笔批注逐行浮现，满 1.45s 后触发 3D 扑杀（或兼容回退至阶段 3）
  useEffect(() => {
    if (!open || stage !== 2 || showAftermathCaption) return;
    const tLine2 = window.setTimeout(() => setNoteLineStep(2), 480);
    const tNext = window.setTimeout(() => {
      if (onTrigger3DJumpScareRef.current) {
        onTrigger3DJumpScareRef.current();
      } else {
        setStage3Phase('scare');
        setStage(3);
      }
    }, 1450);
    return () => {
      window.clearTimeout(tLine2);
      window.clearTimeout(tNext);
    };
  }, [open, stage, showAftermathCaption]);

  // 兼容回退阶段 3（未传 onTrigger3DJumpScare 时）：0.75s 红光频闪惊吓 → 字幕淡出 → onComplete()
  useEffect(() => {
    if (!open || stage !== 3 || showAftermathCaption) return;
    const tCaption = window.setTimeout(() => setStage3Phase('caption'), 750);
    const tFadeOut = window.setTimeout(() => setStage3Phase('fadeout'), 1550);
    const tDone = window.setTimeout(() => {
      onCompleteRef.current();
    }, 2050);
    return () => {
      window.clearTimeout(tCaption);
      window.clearTimeout(tFadeOut);
      window.clearTimeout(tDone);
    };
  }, [open, stage, showAftermathCaption]);

  // 余波字幕：全黑底色 + 居中冷白铅印字幕，停留 1.35s 后淡出并调用 onComplete()
  useEffect(() => {
    if (!open || !showAftermathCaption) return;
    setAftermathFading(false);
    const tFade = window.setTimeout(() => setAftermathFading(true), 1350);
    const tDone = window.setTimeout(() => {
      onCompleteRef.current();
    }, 1800);
    return () => {
      window.clearTimeout(tFade);
      window.clearTimeout(tDone);
    };
  }, [open, showAftermathCaption]);

  if (!open) return null;

  if (showAftermathCaption) {
    return (
      <div
        data-testid="prologue-climax-overlay"
        data-stage="aftermath"
        role="dialog"
        aria-modal="true"
        aria-label="序章余波字幕"
        className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden bg-[#020101] p-4 select-none"
      >
        <div
          data-testid="prologue-climax-caption"
          className={`font-serif-cn space-y-2.5 text-center text-[#eceae2] transition-opacity duration-450 ${
            aftermathFading ? 'opacity-0' : 'opacity-100'
          }`}
        >
          <p className="font-mono-meter text-base font-semibold tracking-[0.32em] sm:text-lg">
            三日后 · 1999.11.27 00:05
          </p>
          <p className="text-sm tracking-[0.22em] text-[#c7c4b8] sm:text-base">
            夹板出现在了供电所台阶上
          </p>
        </div>
      </div>
    );
  }

  // 真 3D 女鬼破门扑倒演出期间彻底让开视野
  if (jumpScarePlaying) return null;

  return (
    <div
      data-testid="prologue-climax-overlay"
      data-stage={stage}
      role="dialog"
      aria-modal="true"
      aria-label="序章终幕演出"
      className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden bg-[#040303]/66 p-4 select-none"
    >
      {/* 阶段 1：404 表箱内侧泛黄销户存根特写 */}
      {stage === 1 && (
        <div className="relative flex w-full max-w-[660px] flex-col items-center">
          <div className="w-full border-2 border-[#3b2f1c] bg-gradient-to-b from-[#dfd2ab] to-[#c4b486] px-6 py-6 text-[#241c11] shadow-[0_24px_68px_rgba(0,0,0,0.95),inset_0_0_46px_rgba(116,92,50,0.45)] sm:px-8">
            <div className="flex items-center justify-between border-b-2 border-[#3b2f1c]/45 pb-3">
              <div>
                <p className="font-mono-meter text-[11px] tracking-[0.22em] text-[#5e4f34]">
                  404 室表箱内壁夹层 · 泛黄存根
                </p>
                <h2 className="font-serif-cn mt-1 text-lg font-bold tracking-[0.24em] text-[#21190e] sm:text-xl">
                  幸福里供电所 · 夜间销户存根
                </h2>
              </div>
              <span className="font-mono-meter border border-[#a8271f]/75 px-2 py-1 text-[11px] font-bold tracking-[0.18em] text-[#a8271f]">
                已归档
              </span>
            </div>

            <div className="font-mono-meter mt-4 grid grid-cols-2 gap-y-2.5 border border-[#4f3f26]/35 bg-[#e6dbb9]/55 p-4 text-xs text-[#2d2417]">
              <div>户号：幸福里 404 室</div>
              <div>表号：DD862-404-1999</div>
              <div>日期：1999 年 11 月 24 日</div>
              <div>事由：户主销户 · 当夜接替核销</div>
              <div className="col-span-2 mt-1 flex items-center justify-between border-t border-dashed border-[#4f3f26]/40 pt-3">
                <span className="text-[#5a4b32]">抄表员签字（代签生效）：</span>
                <div className="relative flex items-center gap-3">
                  <span
                    className="font-display-horror text-2xl tracking-[0.28em] text-[#1c1714] underline decoration-[#5a4b32]/60 underline-offset-4"
                    data-testid="prologue-forged-signature"
                  >
                    老周
                  </span>
                  <span className="rotate-[-8deg] border-2 border-[#a8271f] px-1.5 py-0.5 text-[10px] font-bold tracking-widest text-[#a8271f]">
                    何所长代签
                  </span>
                </div>
              </div>
            </div>

            <p className="font-serif-cn mt-5 border-l-2 border-[#a8271f] bg-[#241b11]/8 px-3.5 py-2.5 text-[15px] leading-relaxed tracking-[0.06em] text-[#2b1a14]">
              「怪不得走不出去……楼是认纸的，姓何的早就替我把名签了！」
            </p>
          </div>

          <button
            type="button"
            data-testid="prologue-write-red-note-btn"
            onClick={enterStage2}
            className="font-mono-meter mt-5 cursor-pointer border-2 border-[#d94136] bg-[#260908]/92 px-6 py-3 text-xs font-bold tracking-[0.18em] text-[#ffe1d9] shadow-[0_10px_30px_rgba(0,0,0,0.9)] transition-colors hover:bg-[#3d0f0d] hover:text-white"
          >
            [E / 点击] 拔出红笔给徒弟留话
          </button>
        </div>
      )}

      {/* 阶段 2：红笔笔迹逐行浮现于守则夹板边缘 */}
      {stage === 2 && (
        <div className="w-full max-w-[640px] border-2 border-[#392a17] bg-gradient-to-br from-[#4e3b22] to-[#342614] p-4 shadow-[0_24px_72px_rgba(0,0,0,0.95)]">
          <div className="border border-[#5a492e]/50 bg-gradient-to-b from-[#e2d6b2] to-[#c9bc92] px-6 py-6 text-[#272015] shadow-[inset_0_0_44px_rgba(128,104,60,0.42)]">
            <div className="font-mono-meter flex items-center justify-between border-b border-dashed border-[#4e3f27]/40 pb-2 text-[11px] tracking-[0.2em] text-[#5e5035]">
              <span>抄表守则夹板 · 空白页边</span>
              <span className="text-[#a8271f]">红圆珠笔疾书</span>
            </div>

            <div className="mt-5 space-y-3 font-serif-cn text-lg font-bold italic leading-relaxed tracking-[0.08em] text-[#a8271f]">
              <p
                className={`transition-all duration-300 ${
                  noteLineStep >= 1 ? 'translate-y-0 opacity-100' : 'translate-y-1 opacity-0'
                }`}
              >
                红笔批注：异常表绝不能签！
              </p>
              <p
                className={`transition-all duration-300 ${
                  noteLineStep >= 2 ? 'translate-y-0 opacity-100' : 'translate-y-1 opacity-0'
                }`}
              >
                听见戏腔躲进衣柜屏息！
              </p>
            </div>

            <p className="font-mono-meter mt-5 text-right text-[11px] tracking-[0.18em] text-[#7c2a24]">
              —— 1999.11.24 00:42 · 周
            </p>
          </div>
        </div>
      )}

      {/* 兼容回退阶段 3：0.75s 红光频闪 + 苍白戏装剪影贴屏惊吓 → 字幕淡出 */}
      {stage === 3 && (
        <div className="fixed inset-0 flex items-center justify-center bg-[#020101]">
          {stage3Phase === 'scare' && (
            <>
              <div
                aria-hidden="true"
                className="pointer-events-none fixed inset-0 animate-pulse"
                style={{
                  background:
                    'radial-gradient(ellipse at center, rgba(217, 46, 36, 0.42) 0%, rgba(128, 10, 10, 0.78) 58%, rgba(8, 1, 1, 0.98) 100%)',
                }}
              />
              <svg
                viewBox="0 0 420 520"
                aria-hidden="true"
                className="relative z-10 h-[86vh] max-h-[760px] w-auto drop-shadow-[0_0_38px_rgba(255,48,38,0.65)]"
              >
                <path
                  d="M210 176 C145 184 90 250 42 518 L378 518 C330 250 275 184 210 176 Z"
                  fill="#0b0607"
                  stroke="#6b1514"
                  strokeWidth="2.5"
                />
                <path
                  d="M126 112 L152 64 L182 88 L210 34 L238 88 L268 64 L294 112 L276 138 L144 138 Z"
                  fill="#13080a"
                  stroke="#a8271f"
                  strokeWidth="2"
                />
                <line x1="138" y1="132" x2="128" y2="236" stroke="#c89e78" strokeWidth="2" opacity="0.65" />
                <line x1="282" y1="132" x2="292" y2="236" stroke="#c89e78" strokeWidth="2" opacity="0.65" />
                <ellipse cx="210" cy="176" rx="54" ry="70" fill="#dcd6cc" opacity="0.92" />
                <path d="M168 164 Q186 154 198 166 Q184 174 168 164 Z" fill="#070304" />
                <path d="M252 164 Q234 154 222 166 Q236 174 252 164 Z" fill="#070304" />
                <circle cx="185" cy="165" r="2.2" fill="#ff3b30" />
                <circle cx="235" cy="165" r="2.2" fill="#ff3b30" />
                <path d="M196 212 Q210 202 224 212 Q210 225 196 212 Z" fill="#a81816" />
              </svg>
            </>
          )}

          {stage3Phase !== 'scare' && (
            <div
              data-testid="prologue-climax-caption"
              className={`font-mono-meter text-center tracking-[0.32em] text-[#e5dec8] transition-opacity duration-500 ${
                stage3Phase === 'fadeout' ? 'opacity-0' : 'opacity-100'
              }`}
            >
              <p className="text-base font-semibold sm:text-lg">三日后 · 1999.11.27 00:05</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
