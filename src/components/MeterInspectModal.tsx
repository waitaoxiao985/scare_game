import React, { useEffect, useState } from 'react';
import { AlertTriangle, Check, ShieldAlert, X, Zap } from 'lucide-react';
import type { MeterDecision, MeterInspectionManifest, MeterUnitDial } from '../utils/ruleEngine';

interface MeterInspectModalProps {
  manifest: MeterInspectionManifest | null;
  alreadyResolved: boolean;
  resolvedAsAnomaly: boolean;
  /** 若非空，点/按 [E] 签字时先进入二次确认，防止误触终局签字 */
  confirmSignLabel?: string | null;
  onDecision: (decision: MeterDecision) => void;
  onClose: () => void;
}

const MeterDialCard: React.FC<{ dial: MeterUnitDial; tick: number }> = ({ dial, tick }) => {
  // Smooth continuous horizontal disc marker travel driven by discSpeed
  const rawPhase = (tick * dial.discSpeed * 0.14) % 1;
  const normalizedPos = rawPhase < 0 ? rawPhase + 1 : rawPhase;
  const markerLeftPct = 10 + normalizedPos * 80;
  const sparkFlash = dial.sparking && tick % 4 === 0;

  return (
    <div
      className={`relative border p-3 transition-colors ${
        sparkFlash
          ? 'border-[#8fe0ff] bg-[#102229]'
          : dial.ashStained
            ? 'border-[#7a4b44]/60 bg-[#14100f]'
            : dial.ledState === 'red_alert'
              ? 'border-[#d94136]/75 bg-[#1b0b0a]'
              : 'border-[#4a6250]/45 bg-[#0c130f]'
      }`}
    >
      {/* Top unit header + power LED */}
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono-meter text-xs font-semibold tracking-[0.16em] text-[#efe8d0]">
          {dial.unitCode} 户
        </span>
        <div className="flex items-center gap-1.5">
          <span
            className="inline-block h-2.5 w-2.5 rounded-full border border-black/60"
            style={{
              backgroundColor:
                dial.ledState === 'red_alert'
                  ? '#ff3428'
                  : dial.ledState === 'normal'
                    ? '#4fd47a'
                    : '#262b27',
              boxShadow:
                dial.ledState === 'red_alert'
                  ? '0 0 10px rgba(255,52,40,0.95)'
                  : dial.ledState === 'normal'
                    ? '0 0 6px rgba(79,212,122,0.55)'
                    : 'none',
            }}
            aria-label={
              dial.ledState === 'red_alert'
                ? '红灯告警'
                : dial.ledState === 'normal'
                  ? '供电正常'
                  : '无电'
            }
          />
          <span className="font-mono-meter text-[10px] text-[#8fa08a]">
            {dial.ledState === 'red_alert' ? '红灯' : dial.ledState === 'normal' ? '通电' : '灭'}
          </span>
        </div>
      </div>

      {/* Mechanical kWh digit drum */}
      <div className="mt-2.5 border border-[#2c382f] bg-[#060907] px-2.5 py-1.5 text-center shadow-[inset_0_2px_6px_rgba(0,0,0,0.9)]">
        <div
          className={`font-mono-meter text-base font-bold tracking-[0.24em] tabular-nums ${
            dial.sparking
              ? 'text-[#9ce8ff]'
              : dial.kwhReading.startsWith('0404')
                ? 'text-[#ff6a5e]'
                : dial.ledState === 'off'
                  ? 'text-[#5b665d]'
                  : 'text-[#e8e3cc]'
          }`}
        >
          {dial.kwhReading}
        </div>
        <div className="font-mono-meter mt-0.5 text-[9px] tracking-[0.2em] text-[#6d7d6b]">
          kWh · DD28 单相表
        </div>
      </div>

      {/* Rotating silver aluminum disc slot */}
      <div className="mt-2.5">
        <div className="relative h-4 overflow-hidden border border-[#3a483d] bg-[#1b221d]">
          {/* Horizontal brushed aluminum disc edge */}
          <div
            className="absolute inset-y-[3px] left-1 right-1 bg-gradient-to-r from-[#5a635c] via-[#c7cfc8] to-[#5a635c]"
            style={{ opacity: dial.ashStained ? 0.55 : 0.9 }}
          />
          {/* Painted black/red rotation tick mark */}
          {dial.discSpeed !== 0 && (
            <div
              className="absolute top-[2px] bottom-[2px] w-[5px]"
              style={{
                left: `${markerLeftPct}%`,
                backgroundColor:
                  dial.discSpeed < 0 ? '#d92820' : dial.sparking ? '#5cd8ff' : '#1b1d1b',
                boxShadow: dial.sparking ? '0 0 8px #5cd8ff' : 'none',
              }}
            />
          )}
          {/* Burnt paper ash speckles */}
          {dial.ashStained && (
            <div
              className="pointer-events-none absolute inset-0"
              style={{
                backgroundImage:
                  'radial-gradient(circle at 22% 50%, rgba(28,18,16,0.85) 2px, transparent 3px), radial-gradient(circle at 64% 40%, rgba(36,22,18,0.8) 3px, transparent 4px), radial-gradient(circle at 82% 65%, rgba(24,14,12,0.85) 2px, transparent 3px)',
              }}
            />
          )}
        </div>
        <div className="font-mono-meter mt-1 flex items-center justify-between text-[10px]">
          <span className="text-[#8a9a86]">
            铝盘：
            <strong
              className={
                dial.discSpeed < 0
                  ? 'text-[#ff5d52]'
                  : dial.sparking
                    ? 'text-[#8fe0ff]'
                    : dial.discSpeed === 0
                      ? 'text-[#7e8a7d]'
                      : 'text-[#9bd4a4]'
              }
            >
              {dial.discSpeed === 0
                ? '停转'
                : dial.discSpeed < 0
                  ? '逆时针倒转'
                  : dial.sparking
                    ? '狂转打火'
                    : '缓慢正转'}
            </strong>
          </span>
          {dial.sparking && (
            <span className="inline-flex items-center gap-0.5 text-[#8fe0ff]">
              <Zap className="h-3 w-3" />
              电弧
            </span>
          )}
        </div>
      </div>
    </div>
  );
};

/**
 * Diegetic 1999 iron meter-box close-up inspection modal.
 * Forces real visual inspection of the 4 bakelite meters before choosing
 * Rule 1 (Sign) vs Rule 2/5 (Flag Anomaly & Refuse Signature).
 */
export const MeterInspectModal: React.FC<MeterInspectModalProps> = ({
  manifest,
  alreadyResolved,
  resolvedAsAnomaly,
  confirmSignLabel = null,
  onDecision,
  onClose,
}) => {
  const [tick, setTick] = useState(0);
  const [confirmingSign, setConfirmingSign] = useState(false);

  useEffect(() => {
    setConfirmingSign(false);
  }, [manifest]);

  useEffect(() => {
    if (!manifest) return;
    const id = window.setInterval(() => {
      setTick((t) => t + 1);
    }, 60);
    return () => window.clearInterval(id);
  }, [manifest]);

  useEffect(() => {
    if (!manifest) return;
    const onKey = (e: KeyboardEvent) => {
      // 长按 E/Q 的自动重复不能代替玩家逐次确认，尤其不能连过「总表签字」二次确认。
      if (e.repeat) return;
      const lower = e.key.toLowerCase();
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (alreadyResolved) return;
      if (lower === 'e') {
        e.preventDefault();
        e.stopPropagation();
        if (confirmSignLabel && !confirmingSign) {
          setConfirmingSign(true);
        } else {
          onDecision('sign');
        }
      } else if (lower === 'q') {
        e.preventDefault();
        e.stopPropagation();
        if (confirmingSign) {
          setConfirmingSign(false);
        } else {
          onDecision('flag');
        }
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [manifest, alreadyResolved, confirmSignLabel, confirmingSign, onDecision, onClose]);

  if (!manifest) return null;

  return (
    <div
      className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-[#030504]/86 p-4 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="meter-inspect-heading"
      data-testid="meter-inspect-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-[660px] border-2 border-[#4d6153] bg-[#0a110d] shadow-[0_28px_80px_rgba(0,0,0,0.95)]">
        {/* Iron cabinet header */}
        <div className="flex items-center justify-between gap-3 border-b border-[#4d6153]/45 bg-[#111c15] px-5 py-3.5">
          <div>
            <div className="font-mono-meter text-[11px] tracking-[0.22em] text-[#e2b857]">
              城南供电所 · {manifest.floorNumber}F 集中铁皮电表箱
            </div>
            <h2
              id="meter-inspect-heading"
              className="font-serif-cn mt-0.5 text-lg font-bold tracking-[0.18em] text-[#f2ebd3]"
            >
              {manifest.label}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="合上电表箱门 (Esc)"
            className="flex h-9 w-9 cursor-pointer items-center justify-center border border-[#588060]/45 bg-[#0b130e] text-[#cbd6c2] transition-colors hover:border-[#e2b857] hover:text-[#e2b857]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 4 Live Mechanical Electric Meters */}
        <div className="p-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {manifest.dials.map((dial) => (
              <MeterDialCard key={dial.unitCode} dial={dial} tick={tick} />
            ))}
          </div>

          {/* Inside-door handwritten red warning (if anomalous reverse/blackout) */}
          {manifest.doorNote && (
            <div className="mt-3.5 border border-[#b52a24]/60 bg-[#1e0a09] px-3.5 py-2.5 text-xs leading-relaxed tracking-wider text-[#f3b5ac]">
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#ef5a4f]" />
                <span>{manifest.doorNote}</span>
              </div>
            </div>
          )}

          {/* Observation clue line */}
          <p className="mt-3.5 text-xs leading-relaxed tracking-wider text-[#b6c4af]">
            现场观察：{manifest.inspectorHint}
          </p>

          {/* Actions */}
          <div className="mt-5 border-t border-[#4d6153]/35 pt-4">
            {alreadyResolved ? (
              <div className="flex flex-1 items-center justify-between border border-[#588060]/45 bg-[#101c15] px-4 py-2.5 text-xs text-[#9ed4a6]">
                <span>
                  {resolvedAsAnomaly
                    ? '本电表箱已标记为异常并拒签入档。'
                    : '本电表箱已核对签字画勾。'}
                </span>
                <button
                  type="button"
                  onClick={onClose}
                  className="cursor-pointer border border-[#e2b857]/60 px-3 py-1 text-[#f3e6be] hover:bg-[#1e3325]"
                >
                  合上箱门 (Esc)
                </button>
              </div>
            ) : confirmingSign && confirmSignLabel ? (
              <div className="space-y-3" data-testid="meter-confirm-sign-panel">
                <div className="flex items-start gap-2 border border-[#d94136]/80 bg-[#240908] px-3.5 py-2.5 text-xs leading-relaxed tracking-wider text-[#ffdad4]">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#ff5c50]" />
                  <span>{confirmSignLabel}</span>
                </div>
                <div className="flex flex-col gap-2.5 sm:flex-row">
                  <button
                    type="button"
                    data-testid="meter-confirm-sign-btn"
                    onClick={() => onDecision('sign')}
                    className="flex flex-1 cursor-pointer items-center justify-center gap-2 border border-[#ef4a3f] bg-[#8f1812] px-4 py-3 text-xs font-semibold tracking-[0.18em] text-[#fff4f0] transition-colors hover:bg-[#b52019]"
                  >
                    <AlertTriangle className="h-4 w-4" />
                    <span>[E] 落笔签字（无法收回）</span>
                  </button>
                  <button
                    type="button"
                    data-testid="meter-cancel-sign-btn"
                    onClick={() => setConfirmingSign(false)}
                    className="flex flex-1 cursor-pointer items-center justify-center gap-2 border border-[#6ca879]/70 bg-[#132419] px-4 py-3 text-xs font-semibold tracking-[0.2em] text-[#e6f2e4] transition-colors hover:bg-[#1e3827]"
                  >
                    <X className="h-4 w-4" />
                    <span>[Q] 放下笔</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-2.5 sm:flex-row">
                <button
                  type="button"
                  data-testid="meter-sign-btn"
                  onClick={() => {
                    if (confirmSignLabel) {
                      setConfirmingSign(true);
                    } else {
                      onDecision('sign');
                    }
                  }}
                  className="flex flex-1 cursor-pointer items-center justify-center gap-2 border border-[#6ca879] bg-[#1a3322] px-4 py-3 text-xs font-semibold tracking-[0.2em] text-[#eef7eb] transition-colors hover:bg-[#244930]"
                >
                  <Check className="h-4 w-4" />
                  <span>[E] 正常 · 签字画勾</span>
                </button>
                <button
                  type="button"
                  data-testid="meter-flag-btn"
                  onClick={() => onDecision('flag')}
                  className="flex flex-1 cursor-pointer items-center justify-center gap-2 border border-[#d94136] bg-[#591512] px-4 py-3 text-xs font-semibold tracking-[0.2em] text-[#ffece8] transition-colors hover:bg-[#7a1c18]"
                >
                  <ShieldAlert className="h-4 w-4" />
                  <span>[Q] 发现异常 · 拒绝签字</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
