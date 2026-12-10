import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Maximize2,
  Minimize2,
  Monitor,
  MousePointer2,
  RotateCcw,
  SlidersHorizontal,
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

interface CompactRangeRowProps {
  id: string;
  label: string;
  hint?: string;
  valueText: string;
  valueTestId: string;
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (value: number) => void;
}

const CompactRangeRow: React.FC<CompactRangeRowProps> = ({
  id,
  label,
  hint,
  valueText,
  valueTestId,
  min,
  max,
  step,
  value,
  onChange,
}) => (
  <div>
    <div className="mb-1 flex items-center justify-between gap-3 text-sm">
      <label htmlFor={id} className="font-medium text-[#ede6ce]">
        {label}
        {hint ? <span className="ml-2 text-[11px] font-normal text-[#7c9078]">{hint}</span> : null}
      </label>
      <span
        className="font-mono-meter shrink-0 text-xs tabular-nums text-[#e2b857]"
        data-testid={valueTestId}
      >
        {valueText}
      </span>
    </div>
    <input
      id={id}
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      className="h-1.5 w-full cursor-pointer accent-[#d94136]"
    />
  </div>
);

interface CompactToggleRowProps {
  label: string;
  hint?: string;
  checked: boolean;
  testId: string;
  onToggle: () => void;
  leading?: React.ReactNode;
}

const CompactToggleRow: React.FC<CompactToggleRowProps> = ({
  label,
  hint,
  checked,
  testId,
  onToggle,
  leading,
}) => (
  <div className="flex items-center justify-between gap-4">
    <div className="min-w-0 text-sm font-medium text-[#ede6ce]">
      <span>{label}</span>
      {hint ? <span className="ml-2 text-[11px] font-normal text-[#7c9078]">{hint}</span> : null}
    </div>
    <div className="flex shrink-0 items-center gap-2.5">
      {leading}
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        data-testid={testId}
        onClick={onToggle}
        className={`cursor-pointer whitespace-nowrap border px-3 py-1 text-xs font-medium tracking-[0.14em] transition-colors ${
          checked
            ? 'border-[#d94136] bg-[#5a1915]/85 text-[#fff4ea]'
            : 'border-[#588060]/40 bg-[#0e1912] text-[#a5b5a0] hover:border-[#e2b857]/60'
        }`}
      >
        {checked ? '已开启' : '已关闭'}
      </button>
    </div>
  </div>
);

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
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const advancedPanelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!advancedOpen) return;
    const raf = window.requestAnimationFrame(() => {
      advancedPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [advancedOpen]);

  useEffect(() => {
    if (!open) {
      setAdvancedOpen(false);
      return;
    }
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
        <div className="flex items-center justify-between border-b border-[#588060]/30 px-6 py-3">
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
            className="flex h-8 w-8 cursor-pointer items-center justify-center border border-[#588060]/35 bg-[#0f1c14] text-[#9fb29a] transition-colors hover:border-[#e2b857]/60 hover:text-[#f5edd4]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Main Settings */}
        <div className="max-h-[78vh] space-y-3.5 overflow-y-auto px-6 py-4">
          {/* 1. Display & Graphics */}
          <section className="space-y-2.5">
            <div className="flex items-center gap-2 border-b border-[#588060]/20 pb-1 text-xs font-semibold tracking-[0.2em] text-[#e2b857]">
              <Monitor className="h-3.5 w-3.5 shrink-0" />
              <span>画面与显示</span>
            </div>

            <div className="flex items-center justify-between gap-4">
              <div className="text-sm font-medium text-[#ede6ce]">
                显示模式
                <span className="ml-2 text-[11px] font-normal text-[#7c9078]">
                  F11 切换 ·{' '}
                  <span data-testid="display-mode-value" className="text-[#a9b8a4]">
                    {isFullscreen ? '全屏' : '窗口'}
                  </span>
                </span>
              </div>
              <div className="grid w-40 grid-cols-2 gap-1.5" role="group" aria-label="显示模式">
                <button
                  type="button"
                  data-testid="display-mode-fullscreen"
                  aria-pressed={isFullscreen}
                  onClick={() => onSetFullscreen(true)}
                  className={`flex cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap border px-2.5 py-1 text-xs font-medium tracking-[0.12em] transition-colors ${
                    isFullscreen
                      ? 'border-[#d94136] bg-[#5a1915]/85 text-[#fff4ea]'
                      : 'border-[#588060]/35 bg-[#0e1912] text-[#b4c2ae] hover:border-[#e2b857]/60 hover:text-[#f2ead0]'
                  }`}
                >
                  <Maximize2 className="h-3 w-3" />
                  <span>全屏</span>
                </button>
                <button
                  type="button"
                  data-testid="display-mode-window"
                  aria-pressed={!isFullscreen}
                  onClick={() => onSetFullscreen(false)}
                  className={`flex cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap border px-2.5 py-1 text-xs font-medium tracking-[0.12em] transition-colors ${
                    !isFullscreen
                      ? 'border-[#d94136] bg-[#5a1915]/85 text-[#fff4ea]'
                      : 'border-[#588060]/35 bg-[#0e1912] text-[#b4c2ae] hover:border-[#e2b857]/60 hover:text-[#f2ead0]'
                  }`}
                >
                  <Minimize2 className="h-3 w-3" />
                  <span>窗口</span>
                </button>
              </div>
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between text-sm">
                <span className="font-medium text-[#ede6ce]">渲染画质</span>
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
            </div>

            <CompactRangeRow
              id="setting-fov"
              label="第一人称视野 (FOV)"
              hint="60°–88°"
              valueText={`${settings.fov}°`}
              valueTestId="setting-fov-value"
              min={60}
              max={88}
              step={1}
              value={settings.fov}
              onChange={(val) => onChangeSettings((prev) => ({ ...prev, fov: val }))}
            />

            <CompactToggleRow
              label="显示帧率 (FPS)"
              hint="右上角实时帧率"
              checked={settings.showFps}
              testId="toggle-fps-btn"
              onToggle={() => onChangeSettings((prev) => ({ ...prev, showFps: !prev.showFps }))}
            />
          </section>

          {/* 2. Controls */}
          <section className="space-y-2.5">
            <div className="flex items-center gap-2 border-b border-[#588060]/20 pb-1 text-xs font-semibold tracking-[0.2em] text-[#e2b857]">
              <MousePointer2 className="h-3.5 w-3.5 shrink-0" />
              <span>键鼠操控</span>
            </div>

            <CompactRangeRow
              id="setting-sens"
              label="鼠标灵敏度"
              valueText={`${settings.mouseSensitivity.toFixed(2)}x`}
              valueTestId="setting-sens-value"
              min={0.3}
              max={2.5}
              step={0.05}
              value={settings.mouseSensitivity}
              onChange={(val) => onChangeSettings((prev) => ({ ...prev, mouseSensitivity: val }))}
            />

            <CompactToggleRow
              label="反转 Y 轴"
              hint="推鼠标低头"
              checked={settings.invertY}
              testId="toggle-inverty-btn"
              onToggle={() => onChangeSettings((prev) => ({ ...prev, invertY: !prev.invertY }))}
            />

            <CompactToggleRow
              label="游戏准星"
              checked={settings.crosshairEnabled}
              testId="toggle-crosshair-btn"
              onToggle={() =>
                onChangeSettings((prev) => ({
                  ...prev,
                  crosshairEnabled: !prev.crosshairEnabled,
                }))
              }
              leading={
                <span
                  className="flex h-7 w-8 items-center justify-center border border-[#588060]/35 bg-[#050b07]"
                  aria-hidden="true"
                >
                  {settings.crosshairEnabled ? (
                    <CrosshairGlyph
                      style={settings.crosshairStyle}
                      size={settings.crosshairSize}
                      color={settings.crosshairColor}
                    />
                  ) : (
                    <span className="text-[10px] text-[#5f6f5b]">关</span>
                  )}
                </span>
              }
            />
          </section>

          {/* 3. Audio */}
          <section className="space-y-2">
            <div className="flex items-center gap-2 border-b border-[#588060]/20 pb-1 text-xs font-semibold tracking-[0.2em] text-[#e2b857]">
              {muted || settings.masterVolume === 0 ? (
                <VolumeX className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <Volume2 className="h-3.5 w-3.5 shrink-0" />
              )}
              <span>声音</span>
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between text-sm">
                <label htmlFor="setting-volume" className="font-medium text-[#ede6ce]">
                  主音量
                </label>
                <div className="flex items-center gap-2.5">
                  <span
                    className="font-mono-meter text-xs tabular-nums text-[#e2b857]"
                    data-testid="setting-volume-value"
                  >
                    {muted ? '已静音' : `${settings.masterVolume}%`}
                  </span>
                  <button
                    type="button"
                    onClick={onToggleMute}
                    className="cursor-pointer whitespace-nowrap border border-[#588060]/40 bg-[#0f1c14] px-2.5 py-0.5 text-[11px] text-[#d5dec9] transition-colors hover:border-[#e2b857]/70"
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

          {/* 4. Desktop client update (Electron only) */}
          <UpdateSettingsSection />

          {/* 5. Collapsible Advanced Settings */}
          <section className="border-t border-[#588060]/25 pt-2.5">
            <button
              type="button"
              data-testid="toggle-advanced-settings-btn"
              aria-expanded={advancedOpen}
              onClick={() => setAdvancedOpen((prev) => !prev)}
              className="flex w-full cursor-pointer items-center justify-between py-1 text-left text-xs font-semibold tracking-[0.18em] text-[#b4c2ae] transition-colors hover:text-[#e2b857]"
            >
              <span className="flex items-center gap-2">
                <SlidersHorizontal className="h-3.5 w-3.5 text-[#8ba087]" />
                <span>高级设置</span>
                <span className="font-normal tracking-normal text-[#7c9078]">
                  HUD 字号 · 准星微调 · 鼠标手感
                </span>
              </span>
              <ChevronDown
                className={`h-4 w-4 shrink-0 text-[#8ba087] transition-transform duration-150 ${
                  advancedOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {advancedOpen && (
              <div
                ref={advancedPanelRef}
                className="mt-2.5 space-y-3 border border-[#588060]/25 bg-[#07100b] p-3.5"
              >
                {/* HUD Text Size */}
                <div>
                  <div className="mb-1.5 flex items-center justify-between text-sm">
                    <span className="font-medium text-[#ede6ce]">HUD 文字大小</span>
                    <span className="font-mono-meter text-xs text-[#e2b857]">
                      {HUD_TEXT_SIZES.find((entry) => entry.id === settings.hudTextSize)?.label ?? '标准'}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2" role="group" aria-label="HUD 文字大小">
                    {HUD_TEXT_SIZES.map((entry) => {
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
                          className={`cursor-pointer border px-2.5 py-1.5 text-xs font-medium tracking-[0.14em] transition-colors ${
                            active
                              ? 'border-[#d94136] bg-[#5a1915]/85 text-[#fff4ea]'
                              : 'border-[#588060]/35 bg-[#0e1912] text-[#b4c2ae] hover:border-[#e2b857]/60 hover:text-[#f2ead0]'
                          }`}
                        >
                          {entry.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Crosshair Customization */}
                <div className="space-y-2.5 border-t border-[#588060]/20 pt-2.5">
                  {settings.crosshairEnabled ? (
                    <>
                      <div className="flex items-center justify-between gap-4">
                        <span className="text-sm font-medium text-[#ede6ce]">准星样式</span>
                        <div className="grid w-44 grid-cols-3 gap-1.5" role="group" aria-label="准星样式">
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
                                className={`cursor-pointer border px-2 py-1 text-xs font-medium tracking-[0.1em] transition-colors ${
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
                                className={`h-5 w-5 cursor-pointer rounded-full border transition-transform ${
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

                      <CompactRangeRow
                        id="setting-crosshair-size"
                        label="准星大小"
                        valueText={`${settings.crosshairSize}px`}
                        valueTestId="setting-crosshair-size-value"
                        min={2}
                        max={12}
                        step={1}
                        value={settings.crosshairSize}
                        onChange={(val) =>
                          onChangeSettings((prev) => ({ ...prev, crosshairSize: val }))
                        }
                      />

                      <CompactRangeRow
                        id="setting-crosshair-opacity"
                        label="准星透明度"
                        valueText={`${Math.round(settings.crosshairOpacity * 100)}%`}
                        valueTestId="setting-crosshair-opacity-value"
                        min={5}
                        max={100}
                        step={1}
                        value={Math.round(settings.crosshairOpacity * 100)}
                        onChange={(val) =>
                          onChangeSettings((prev) => ({
                            ...prev,
                            crosshairOpacity: val / 100,
                          }))
                        }
                      />
                    </>
                  ) : (
                    <p className="text-xs text-[#7c9078]">
                      已关闭游戏准星；开启后可微调样式、颜色、大小与透明度。
                    </p>
                  )}
                </div>

                {/* Mouse Feel */}
                <div className="space-y-2.5 border-t border-[#588060]/20 pt-2.5">
                  <CompactRangeRow
                    id="setting-deadzone"
                    label="鼠标死区"
                    hint="0 为关闭"
                    valueText={`${settings.mouseDeadzone.toFixed(1)}px`}
                    valueTestId="setting-deadzone-value"
                    min={0}
                    max={4}
                    step={0.1}
                    value={settings.mouseDeadzone}
                    onChange={(val) =>
                      onChangeSettings((prev) => ({ ...prev, mouseDeadzone: val }))
                    }
                  />

                  <CompactRangeRow
                    id="setting-smoothing"
                    label="鼠标平滑"
                    hint="0 为原始手感"
                    valueText={`${Math.round(settings.mouseSmoothing * 100)}%`}
                    valueTestId="setting-smoothing-value"
                    min={0}
                    max={0.9}
                    step={0.05}
                    value={settings.mouseSmoothing}
                    onChange={(val) =>
                      onChangeSettings((prev) => ({ ...prev, mouseSmoothing: val }))
                    }
                  />

                  <CompactRangeRow
                    id="setting-acceleration"
                    label="鼠标加速度"
                    hint="0 为关闭"
                    valueText={`${Math.round(settings.mouseAcceleration * 100)}%`}
                    valueTestId="setting-acceleration-value"
                    min={0}
                    max={1}
                    step={0.05}
                    value={settings.mouseAcceleration}
                    onChange={(val) =>
                      onChangeSettings((prev) => ({ ...prev, mouseAcceleration: val }))
                    }
                  />
                </div>
              </div>
            )}
          </section>
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-between border-t border-[#588060]/30 bg-[#070e0a] px-6 py-3">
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
