import React, { useEffect, useRef } from 'react';
import {
  Crosshair,
  Maximize2,
  Minimize2,
  Monitor,
  MousePointer2,
  RotateCcw,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  CROSSHAIR_COLORS,
  CROSSHAIR_STYLES,
  DEFAULT_GAME_SETTINGS,
  GRAPHICS_QUALITY_PRESETS,
  HUD_TEXT_SIZES,
  type GameSettings,
  type GraphicsQuality,
} from '../utils/gameSettings';
import {
  applyLookDynamics,
  computePointerLookDelta,
  createLookDynamicsState,
} from '../utils/cameraLookEngine';
import { CrosshairGlyph } from './hud/HudCrosshair';
import { UpdateSettingsSection } from './UpdateSettingsSection';

interface SettingsModalProps {
  open: boolean;
  settings: GameSettings;
  isFullscreen: boolean;
  muted: boolean;
  isDesktopExe: boolean;
  onChangeSettings: React.Dispatch<React.SetStateAction<GameSettings>>;
  onSetFullscreen: (fullscreen: boolean) => void;
  onToggleMute: () => void;
  onClose: () => void;
}

const QUALITY_ORDER: readonly GraphicsQuality[] = ['low', 'medium', 'high'];
const HUD_TEXT_SIZE_ORDER = HUD_TEXT_SIZES;

const PREVIEW_YAW_LIMIT_DEG = 75;
const PREVIEW_PITCH_LIMIT_DEG = 30;
const PREVIEW_GRID_STYLE: React.CSSProperties = {
  backgroundImage:
    'linear-gradient(rgba(88,128,96,0.10) 1px, transparent 1px), linear-gradient(90deg, rgba(88,128,96,0.10) 1px, transparent 1px)',
  backgroundSize: '18px 18px',
};

const clampPreview = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, value));

interface LookPreviewPadProps {
  settings: GameSettings;
}

/**
 * Live mouse-look preview: moving the pointer inside the pad simulates the exact
 * pointer-lock pipeline (spike-guarded deltas -> deadzone/smoothing/acceleration ->
 * sensitivity/invert) with pure functions, so tuning is felt instantly without
 * entering the corridor. The marker is updated imperatively to avoid per-event renders.
 */
const LookPreviewPad: React.FC<LookPreviewPadProps> = ({ settings }) => {
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const padRef = useRef<HTMLDivElement | null>(null);
  const markerRef = useRef<HTMLDivElement | null>(null);
  const readoutRef = useRef<HTMLDivElement | null>(null);
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);
  const dynamicsRef = useRef(createLookDynamicsState());
  // Accumulated camera-space yaw/pitch in radians (negative = turned right / looked down).
  const yawRef = useRef(0);
  const pitchRef = useRef(0);

  const yawLimitRad = (PREVIEW_YAW_LIMIT_DEG * Math.PI) / 180;
  const pitchLimitRad = (PREVIEW_PITCH_LIMIT_DEG * Math.PI) / 180;

  const renderPreview = () => {
    const marker = markerRef.current;
    const pad = padRef.current;
    if (!marker || !pad) return;
    const halfWidth = Math.max(24, pad.clientWidth / 2 - 16);
    const halfHeight = Math.max(24, pad.clientHeight / 2 - 16);
    const x = clampPreview((-yawRef.current / yawLimitRad) * halfWidth, -halfWidth, halfWidth);
    const y = clampPreview((-pitchRef.current / pitchLimitRad) * halfHeight, -halfHeight, halfHeight);
    marker.style.transform = `translate(-50%, -50%) translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    if (readoutRef.current) {
      const horizontal = (-yawRef.current * 180) / Math.PI;
      const vertical = (-pitchRef.current * 180) / Math.PI;
      readoutRef.current.textContent = `水平 ${horizontal.toFixed(1)}° · 垂直 ${vertical.toFixed(1)}°`;
    }
  };

  useEffect(() => {
    renderPreview();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const resetPreview = () => {
    yawRef.current = 0;
    pitchRef.current = 0;
    dynamicsRef.current = createLookDynamicsState();
    renderPreview();
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const last = lastPointRef.current;
    lastPointRef.current = { x: event.clientX, y: event.clientY };
    if (!last) return;
    const rawDx = event.clientX - last.x;
    const rawDy = event.clientY - last.y;
    // Mirror the in-game spike guard: ignore teleport-sized jumps (cursor re-entry).
    if (Math.abs(rawDx) > 160 || Math.abs(rawDy) > 160) return;
    const s = settingsRef.current;
    const dynamics = applyLookDynamics(rawDx, rawDy, dynamicsRef.current, {
      deadzonePx: s.mouseDeadzone,
      smoothing: s.mouseSmoothing,
      acceleration: s.mouseAcceleration,
    });
    dynamicsRef.current = dynamics.state;
    if (dynamics.dx === 0 && dynamics.dy === 0) return;
    const deltas = computePointerLookDelta(dynamics.dx, dynamics.dy);
    const ySign = s.invertY ? -1 : 1;
    yawRef.current = clampPreview(
      yawRef.current + deltas.deltaYaw * s.mouseSensitivity,
      -yawLimitRad,
      yawLimitRad
    );
    pitchRef.current = clampPreview(
      pitchRef.current + deltas.deltaPitch * s.mouseSensitivity * ySign,
      -pitchLimitRad,
      pitchLimitRad
    );
    renderPreview();
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold tracking-[0.16em] text-[#b9c9b2]">
          视角实时预览
        </span>
        <button
          type="button"
          onClick={resetPreview}
          className="cursor-pointer border border-[#588060]/40 bg-[#0f1c14] px-2 py-0.5 text-[10px] tracking-[0.14em] text-[#c9d5c0] transition-colors hover:border-[#e2b857]/70 hover:text-[#f3ecd2]"
        >
          回中
        </button>
      </div>
      <div
        ref={padRef}
        data-testid="look-preview-pad"
        onPointerMove={handlePointerMove}
        onPointerEnter={(event) => {
          lastPointRef.current = { x: event.clientX, y: event.clientY };
        }}
        onPointerLeave={() => {
          lastPointRef.current = null;
        }}
        className="relative h-[132px] w-full cursor-crosshair touch-none select-none overflow-hidden border border-[#588060]/30 bg-[#040a07]"
        style={PREVIEW_GRID_STYLE}
      >
        <span className="pointer-events-none absolute left-1/2 top-0 h-full w-px -translate-x-1/2 bg-[#588060]/15" />
        <span className="pointer-events-none absolute left-0 top-1/2 h-px w-full -translate-y-1/2 bg-[#588060]/15" />
        <div
          ref={markerRef}
          className="pointer-events-none absolute left-1/2 top-1/2 h-3.5 w-3.5 rounded-full border border-[#e8e1c8]/85 bg-[#e8e1c8]/15 shadow-[0_0_8px_rgba(232,225,200,0.45)]"
          style={{ transform: 'translate(-50%, -50%)' }}
        >
          <span className="absolute left-1/2 top-1/2 h-[3px] w-[3px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#e8e1c8]" />
        </div>
        <div className="font-mono-meter pointer-events-none absolute left-2 top-1.5 text-[10px] tracking-[0.12em] text-[#7c9078]">
          在此区域移动鼠标试转视角
        </div>
        <div
          ref={readoutRef}
          className="font-mono-meter pointer-events-none absolute bottom-1.5 left-2 text-[10px] tabular-nums tracking-[0.1em] text-[#a9b6a8]"
        />
      </div>
      <p className="text-[11px] text-[#7c9078]">
        灵敏度、反转、死区、平滑、加速度即时生效；此处只试转视角，不会移动角色。
      </p>
    </div>
  );
};

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  settings,
  isFullscreen,
  muted,
  isDesktopExe,
  onChangeSettings,
  onSetFullscreen,
  onToggleMute,
  onClose,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, onClose]);

  if (!open) return null;

  const activePreset = GRAPHICS_QUALITY_PRESETS[settings.graphicsQuality];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#020504]/90 p-4 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
      data-testid="settings-modal"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[540px] border border-[#588060]/45 bg-[#0a130e] text-[#e6e1cc] shadow-[0_28px_80px_rgba(0,0,0,0.92)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#588060]/30 px-6 py-3.5">
          <div>
            <div className="font-mono-meter text-[11px] tracking-[0.2em] text-[#8ba087]">
              {isDesktopExe ? '独立单机客户端 · 系统参数' : '1999 客户端参数配置'}
            </div>
            <h2
              id="settings-modal-title"
              className="font-serif-cn mt-0.5 text-lg font-bold tracking-[0.18em] text-[#f3ecd2]"
            >
              系统设置
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭系统设置"
            className="flex h-9 w-9 cursor-pointer items-center justify-center border border-[#588060]/35 bg-[#0f1c14] text-[#9fb29a] transition-colors hover:border-[#e2b857]/60 hover:text-[#f5edd4]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Settings Sections */}
        <div className="max-h-[78vh] space-y-4 overflow-y-auto px-6 py-4">
          {/* 1. Display & Graphics */}
          <section className="space-y-3">
            <div className="flex items-center gap-2 border-b border-[#588060]/20 pb-1.5 text-xs font-semibold tracking-[0.2em] text-[#e2b857]">
              <Monitor className="h-3.5 w-3.5 shrink-0" />
              <span>画面与显示</span>
            </div>

            {/* Display Mode Segmented Control（默认全屏，选择持久化） */}
            <div>
              <div className="mb-1.5 flex items-center justify-between text-sm">
                <span className="font-medium text-[#ede6ce]">显示模式</span>
                <span className="font-mono-meter text-xs text-[#e2b857]" data-testid="display-mode-value">
                  {isFullscreen ? '全屏' : '窗口'}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2" role="group" aria-label="显示模式">
                <button
                  type="button"
                  data-testid="display-mode-fullscreen"
                  aria-pressed={isFullscreen}
                  onClick={() => onSetFullscreen(true)}
                  className={`flex cursor-pointer items-center justify-center gap-2 whitespace-nowrap border px-3 py-1.5 text-xs font-medium tracking-[0.16em] transition-colors ${
                    isFullscreen
                      ? 'border-[#d94136] bg-[#5a1915]/85 text-[#fff4ea]'
                      : 'border-[#588060]/35 bg-[#0e1912] text-[#b4c2ae] hover:border-[#e2b857]/60 hover:text-[#f2ead0]'
                  }`}
                >
                  <Maximize2 className="h-3.5 w-3.5" />
                  <span>全屏</span>
                </button>
                <button
                  type="button"
                  data-testid="display-mode-window"
                  aria-pressed={!isFullscreen}
                  onClick={() => onSetFullscreen(false)}
                  className={`flex cursor-pointer items-center justify-center gap-2 whitespace-nowrap border px-3 py-1.5 text-xs font-medium tracking-[0.16em] transition-colors ${
                    !isFullscreen
                      ? 'border-[#d94136] bg-[#5a1915]/85 text-[#fff4ea]'
                      : 'border-[#588060]/35 bg-[#0e1912] text-[#b4c2ae] hover:border-[#e2b857]/60 hover:text-[#f2ead0]'
                  }`}
                >
                  <Minimize2 className="h-3.5 w-3.5" />
                  <span>窗口</span>
                </button>
              </div>
              <p className="mt-1 text-xs text-[#8fa18a]">
                {isDesktopExe
                  ? '下载版默认全屏启动，选择会自动记住；快捷键 F11 可随时切换。'
                  : '网页版全屏需由浏览器手势授权，仅本次会话生效；快捷键 F11 可随时切换。'}
              </p>
            </div>

            {/* Graphics Quality Segmented Control */}
            <div>
              <div className="mb-1.5 flex items-center justify-between text-sm">
                <span className="font-medium text-[#ede6ce]">渲染画质档位</span>
                <span className="font-mono-meter text-xs text-[#e2b857]">{activePreset.label}</span>
              </div>
              <div className="grid grid-cols-3 gap-2" role="group" aria-label="画质档位">
                {QUALITY_ORDER.map((qId) => {
                  const preset = GRAPHICS_QUALITY_PRESETS[qId];
                  const active = settings.graphicsQuality === qId;
                  return (
                    <button
                      key={qId}
                      type="button"
                      data-testid={`quality-${qId}`}
                      onClick={() => onChangeSettings((prev) => ({ ...prev, graphicsQuality: qId }))}
                      className={`cursor-pointer whitespace-nowrap border px-3 py-1.5 text-xs font-medium tracking-[0.16em] transition-colors ${
                        active
                          ? 'border-[#d94136] bg-[#5a1915]/85 text-[#fff4ea]'
                          : 'border-[#588060]/35 bg-[#0e1912] text-[#b4c2ae] hover:border-[#e2b857]/60 hover:text-[#f2ead0]'
                      }`}
                    >
                      {preset.shortLabel}
                    </button>
                  );
                })}
              </div>
              <p className="mt-1 text-xs text-[#8fa18a]">{activePreset.description}</p>
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between text-sm">
                <span className="font-medium text-[#ede6ce]">HUD 文字大小</span>
                <span className="font-mono-meter text-xs text-[#e2b857]">
                  {HUD_TEXT_SIZES.find((entry) => entry.id === settings.hudTextSize)?.label ?? '标准'}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2" role="group" aria-label="HUD 文字大小">
                {HUD_TEXT_SIZE_ORDER.map((entry) => {
                  const active = settings.hudTextSize === entry.id;
                  return (
                    <button
                      key={entry.id}
                      type="button"
                      data-testid={`hud-text-size-${entry.id}`}
                      aria-pressed={active}
                      onClick={() =>
                        onChangeSettings((prev) => ({ ...prev, hudTextSize: entry.id }))
                      }
                      className={`flex cursor-pointer flex-col items-center justify-center gap-1 border px-2 py-2 text-xs font-medium tracking-[0.12em] transition-colors ${
                        active
                          ? 'border-[#d94136] bg-[#5a1915]/85 text-[#fff4ea]'
                          : 'border-[#588060]/35 bg-[#0e1912] text-[#b4c2ae] hover:border-[#e2b857]/60 hover:text-[#f2ead0]'
                      }`}
                    >
                      <span>{entry.label}</span>
                      <span className="text-[10px] font-normal opacity-80">{entry.hint}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* FOV Slider */}
            <div>
              <div className="mb-1 flex items-center justify-between text-sm">
                <label htmlFor="setting-fov" className="font-medium text-[#ede6ce]">
                  第一人称视野 (FOV)
                </label>
                <span
                  className="font-mono-meter text-xs tabular-nums text-[#e2b857]"
                  data-testid="setting-fov-value"
                >
                  {settings.fov}°
                </span>
              </div>
              <input
                id="setting-fov"
                type="range"
                min={60}
                max={88}
                step={1}
                value={settings.fov}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  onChangeSettings((prev) => ({ ...prev, fov: val }));
                }}
                className="h-1.5 w-full cursor-pointer accent-[#d94136]"
              />
              <div className="font-mono-meter mt-0.5 flex justify-between text-[10px] text-[#7c9078]">
                <span>60° 狭窄压迫</span>
                <span>68° 标准</span>
                <span>88° 广角防晕</span>
              </div>
            </div>

            {/* Optional Real-time FPS / Frame-Time HUD Monitor */}
            <div className="flex items-center justify-between gap-4 pt-0.5">
              <div>
                <div className="text-sm font-medium text-[#ede6ce]">实时帧率监测 (FPS)</div>
                <div className="text-xs text-[#8ea28a]">
                  在巡楼画面右上角显示实时 FPS 与帧时，方便核验流畅度
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.showFps}
                data-testid="toggle-fps-btn"
                onClick={() => onChangeSettings((prev) => ({ ...prev, showFps: !prev.showFps }))}
                className={`cursor-pointer whitespace-nowrap border px-3.5 py-1.5 text-xs font-medium tracking-[0.14em] transition-colors ${
                  settings.showFps
                    ? 'border-[#d94136] bg-[#5a1915]/85 text-[#fff4ea]'
                    : 'border-[#588060]/40 bg-[#0e1912] text-[#a5b5a0] hover:border-[#e2b857]/60'
                }`}
              >
                {settings.showFps ? '已开启' : '已关闭'}
              </button>
            </div>
          </section>

          {/* 2. Controls */}
          <section className="space-y-3">
            <div className="flex items-center gap-2 border-b border-[#588060]/20 pb-1.5 text-xs font-semibold tracking-[0.2em] text-[#e2b857]">
              <MousePointer2 className="h-3.5 w-3.5 shrink-0" />
              <span>键鼠操控</span>
            </div>

            {/* Mouse Sensitivity */}
            <div>
              <div className="mb-1 flex items-center justify-between text-sm">
                <label htmlFor="setting-sens" className="font-medium text-[#ede6ce]">
                  鼠标视角灵敏度
                </label>
                <span
                  className="font-mono-meter text-xs tabular-nums text-[#e2b857]"
                  data-testid="setting-sens-value"
                >
                  {settings.mouseSensitivity.toFixed(2)}x
                </span>
              </div>
              <input
                id="setting-sens"
                type="range"
                min={0.3}
                max={2.5}
                step={0.05}
                value={settings.mouseSensitivity}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  onChangeSettings((prev) => ({ ...prev, mouseSensitivity: val }));
                }}
                className="h-1.5 w-full cursor-pointer accent-[#d94136]"
              />
            </div>

            {/* Live mouse-look preview (pure-function pipeline, no gameplay needed) */}
            <LookPreviewPad settings={settings} />

            {/* Invert Y */}
            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-medium text-[#ede6ce]">反转垂直视角 (Y 轴)</div>
                <div className="text-xs text-[#8ea28a]">
                  开启后向上推鼠标低头、向下拉抬头
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.invertY}
                data-testid="toggle-inverty-btn"
                onClick={() => onChangeSettings((prev) => ({ ...prev, invertY: !prev.invertY }))}
                className={`cursor-pointer whitespace-nowrap border px-3.5 py-1.5 text-xs font-medium tracking-[0.14em] transition-colors ${
                  settings.invertY
                    ? 'border-[#d94136] bg-[#5a1915]/85 text-[#fff4ea]'
                    : 'border-[#588060]/40 bg-[#0e1912] text-[#a5b5a0] hover:border-[#e2b857]/60'
                }`}
              >
                {settings.invertY ? '已开启' : '已关闭'}
              </button>
            </div>

            {/* Crosshair */}
            <div className="border-t border-[#588060]/20 pt-3">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-medium text-[#ede6ce]">游戏准星</div>
                  <div className="text-xs text-[#8ea28a]">
                    默认是一粒极淡的骨白小点；可按恐怖演出自行关闭
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span
                    className="flex h-8 w-10 shrink-0 items-center justify-center border border-[#588060]/35 bg-[#050b07]"
                    aria-hidden="true"
                  >
                    {settings.crosshairEnabled ? (
                      <CrosshairGlyph
                        style={settings.crosshairStyle}
                        size={settings.crosshairSize}
                        color={settings.crosshairColor}
                      />
                    ) : (
                      <span className="text-[10px] tracking-[0.1em] text-[#5f6f5b]">关闭</span>
                    )}
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={settings.crosshairEnabled}
                    data-testid="toggle-crosshair-btn"
                    onClick={() =>
                      onChangeSettings((prev) => ({
                        ...prev,
                        crosshairEnabled: !prev.crosshairEnabled,
                      }))
                    }
                    className={`cursor-pointer whitespace-nowrap border px-3.5 py-1.5 text-xs font-medium tracking-[0.14em] transition-colors ${
                      settings.crosshairEnabled
                        ? 'border-[#d94136] bg-[#5a1915]/85 text-[#fff4ea]'
                        : 'border-[#588060]/40 bg-[#0e1912] text-[#a5b5a0] hover:border-[#e2b857]/60'
                    }`}
                  >
                    {settings.crosshairEnabled ? '已开启' : '已关闭'}
                  </button>
                </div>
              </div>

              {settings.crosshairEnabled && (
                <div className="mt-3 space-y-3">
                  <div>
                    <div className="mb-1.5 flex items-center justify-between text-sm">
                      <span className="font-medium text-[#ede6ce]">准星样式</span>
                      <span className="font-mono-meter text-[11px] text-[#8ea28a]">
                        {
                          (CROSSHAIR_STYLES.find((s) => s.id === settings.crosshairStyle) ??
                            CROSSHAIR_STYLES[0]).hint
                        }
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2" role="group" aria-label="准星样式">
                      {CROSSHAIR_STYLES.map((styleOption) => {
                        const active = settings.crosshairStyle === styleOption.id;
                        return (
                          <button
                            key={styleOption.id}
                            type="button"
                            data-testid={`crosshair-style-${styleOption.id}`}
                            onClick={() =>
                              onChangeSettings((prev) => ({
                                ...prev,
                                crosshairStyle: styleOption.id,
                              }))
                            }
                            className={`cursor-pointer border px-3 py-1.5 text-xs font-medium tracking-[0.16em] transition-colors ${
                              active
                                ? 'border-[#d94136] bg-[#5a1915]/85 text-[#fff4ea]'
                                : 'border-[#588060]/35 bg-[#0e1912] text-[#b4c2ae] hover:border-[#e2b857]/60 hover:text-[#f2ead0]'
                            }`}
                          >
                            {styleOption.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <div className="mb-1 flex items-center justify-between text-sm">
                      <label htmlFor="setting-crosshair-size" className="font-medium text-[#ede6ce]">
                        准星大小
                      </label>
                      <span
                        className="font-mono-meter text-xs tabular-nums text-[#e2b857]"
                        data-testid="setting-crosshair-size-value"
                      >
                        {settings.crosshairSize}px
                      </span>
                    </div>
                    <input
                      id="setting-crosshair-size"
                      type="range"
                      min={2}
                      max={12}
                      step={1}
                      value={settings.crosshairSize}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        onChangeSettings((prev) => ({ ...prev, crosshairSize: val }));
                      }}
                      className="h-1.5 w-full cursor-pointer accent-[#d94136]"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-4">
                    <span className="text-sm font-medium text-[#ede6ce]">准星颜色</span>
                    <div className="flex items-center gap-2" role="group" aria-label="准星颜色">
                      {CROSSHAIR_COLORS.map((colorOption) => {
                        const active = settings.crosshairColor === colorOption.id;
                        return (
                          <button
                            key={colorOption.id}
                            type="button"
                            data-testid={`crosshair-color-${colorOption.id}`}
                            aria-pressed={active}
                            aria-label={`准星颜色：${colorOption.label}`}
                            title={colorOption.label}
                            onClick={() =>
                              onChangeSettings((prev) => ({
                                ...prev,
                                crosshairColor: colorOption.id,
                              }))
                            }
                            className={`h-6 w-6 cursor-pointer rounded-full border transition-transform ${
                              active
                                ? 'scale-110 border-[#f3ecd2] shadow-[0_0_0_2px_rgba(217,65,54,0.55)]'
                                : 'border-black/60 hover:scale-105'
                            }`}
                            style={{ backgroundColor: colorOption.hex }}
                          />
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <div className="mb-1 flex items-center justify-between text-sm">
                      <label htmlFor="setting-crosshair-opacity" className="font-medium text-[#ede6ce]">
                        准星透明度
                      </label>
                      <span
                        className="font-mono-meter text-xs tabular-nums text-[#e2b857]"
                        data-testid="setting-crosshair-opacity-value"
                      >
                        {Math.round(settings.crosshairOpacity * 100)}%
                      </span>
                    </div>
                    <input
                      id="setting-crosshair-opacity"
                      type="range"
                      min={5}
                      max={100}
                      step={1}
                      value={Math.round(settings.crosshairOpacity * 100)}
                      onChange={(e) => {
                        const val = Number(e.target.value) / 100;
                        onChangeSettings((prev) => ({ ...prev, crosshairOpacity: val }));
                      }}
                      className="h-1.5 w-full cursor-pointer accent-[#d94136]"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Advanced mouse feel */}
            <div className="space-y-3 border-t border-[#588060]/20 pt-3">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2 text-sm font-medium text-[#ede6ce]">
                  <Crosshair className="h-3.5 w-3.5 shrink-0 text-[#8ba087]" />
                  鼠标手感（进阶）
                </span>
                <span className="font-mono-meter text-[10px] tracking-[0.12em] text-[#7c9078]">
                  默认全关 · 线性响应
                </span>
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between text-sm">
                  <label htmlFor="setting-deadzone" className="font-medium text-[#ede6ce]">
                    死区
                  </label>
                  <span
                    className="font-mono-meter text-xs tabular-nums text-[#e2b857]"
                    data-testid="setting-deadzone-value"
                  >
                    {settings.mouseDeadzone.toFixed(1)}px
                  </span>
                </div>
                <input
                  id="setting-deadzone"
                  type="range"
                  min={0}
                  max={4}
                  step={0.1}
                  value={settings.mouseDeadzone}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    onChangeSettings((prev) => ({ ...prev, mouseDeadzone: val }));
                  }}
                  className="h-1.5 w-full cursor-pointer accent-[#d94136]"
                />
                <p className="mt-0.5 text-[11px] text-[#7c9078]">
                  忽略小于该像素的微抖，0 为关闭
                </p>
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between text-sm">
                  <label htmlFor="setting-smoothing" className="font-medium text-[#ede6ce]">
                    平滑
                  </label>
                  <span
                    className="font-mono-meter text-xs tabular-nums text-[#e2b857]"
                    data-testid="setting-smoothing-value"
                  >
                    {Math.round(settings.mouseSmoothing * 100)}%
                  </span>
                </div>
                <input
                  id="setting-smoothing"
                  type="range"
                  min={0}
                  max={0.9}
                  step={0.05}
                  value={settings.mouseSmoothing}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    onChangeSettings((prev) => ({ ...prev, mouseSmoothing: val }));
                  }}
                  className="h-1.5 w-full cursor-pointer accent-[#d94136]"
                />
                <p className="mt-0.5 text-[11px] text-[#7c9078]">
                  降低高速抽动，0 为原始手感
                </p>
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between text-sm">
                  <label htmlFor="setting-acceleration" className="font-medium text-[#ede6ce]">
                    加速度
                  </label>
                  <span
                    className="font-mono-meter text-xs tabular-nums text-[#e2b857]"
                    data-testid="setting-acceleration-value"
                  >
                    {Math.round(settings.mouseAcceleration * 100)}%
                  </span>
                </div>
                <input
                  id="setting-acceleration"
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={settings.mouseAcceleration}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    onChangeSettings((prev) => ({ ...prev, mouseAcceleration: val }));
                  }}
                  className="h-1.5 w-full cursor-pointer accent-[#d94136]"
                />
                <p className="mt-0.5 text-[11px] text-[#7c9078]">
                  快速甩鼠最多 2x 转速，0 为关闭
                </p>
              </div>
            </div>
          </section>

          {/* 3. Audio */}
          <section className="space-y-2.5">
            <div className="flex items-center gap-2 border-b border-[#588060]/20 pb-1.5 text-xs font-semibold tracking-[0.2em] text-[#e2b857]">
              {muted || settings.masterVolume === 0 ? (
                <VolumeX className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <Volume2 className="h-3.5 w-3.5 shrink-0" />
              )}
              <span>声音与环境底噪</span>
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between text-sm">
                <label htmlFor="setting-volume" className="font-medium text-[#ede6ce]">
                  主音量
                </label>
                <div className="flex items-center gap-3">
                  <span
                    className="font-mono-meter text-xs tabular-nums text-[#e2b857]"
                    data-testid="setting-volume-value"
                  >
                    {muted ? '已静音' : `${settings.masterVolume}%`}
                  </span>
                  <button
                    type="button"
                    onClick={onToggleMute}
                    className="cursor-pointer whitespace-nowrap border border-[#588060]/40 bg-[#0f1c14] px-2.5 py-1 text-[11px] text-[#d5dec9] transition-colors hover:border-[#e2b857]/70"
                  >
                    {muted ? '取消静音' : '静音'}
                  </button>
                </div>
              </div>
              <input
                id="setting-volume"
                type="range"
                min={0}
                max={100}
                step={1}
                value={settings.masterVolume}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  onChangeSettings((prev) => ({ ...prev, masterVolume: val }));
                }}
                className="h-1.5 w-full cursor-pointer accent-[#d94136]"
              />
            </div>
          </section>

          {/* 4. Desktop client update */}
          <UpdateSettingsSection />
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-between border-t border-[#588060]/30 bg-[#070e0a] px-6 py-3.5">
          <button
            type="button"
            onClick={() => onChangeSettings(() => ({ ...DEFAULT_GAME_SETTINGS }))}
            className="flex cursor-pointer items-center gap-1.5 whitespace-nowrap border border-[#588060]/35 px-3.5 py-2 text-xs text-[#9fb19b] transition-colors hover:border-[#e2b857]/60 hover:text-[#eee6cc]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>恢复默认</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer whitespace-nowrap border border-[#d94136] bg-[#9c241e]/88 px-6 py-2 text-xs font-semibold tracking-[0.24em] text-[#fff4ea] transition-colors hover:bg-[#b82c25]"
          >
            保存并关闭
          </button>
        </div>
      </div>
    </div>
  );
};
