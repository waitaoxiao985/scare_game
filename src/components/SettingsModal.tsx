import React, { useEffect } from 'react';
import { Maximize2, Minimize2, Monitor, MousePointer2, RotateCcw, Volume2, VolumeX, X } from 'lucide-react';
import {
  DEFAULT_GAME_SETTINGS,
  GRAPHICS_QUALITY_PRESETS,
  type GameSettings,
  type GraphicsQuality,
} from '../utils/gameSettings';

interface SettingsModalProps {
  open: boolean;
  settings: GameSettings;
  isFullscreen: boolean;
  muted: boolean;
  isDesktopExe: boolean;
  onChangeSettings: React.Dispatch<React.SetStateAction<GameSettings>>;
  onToggleFullscreen: () => void;
  onToggleMute: () => void;
  onClose: () => void;
}

const QUALITY_ORDER: readonly GraphicsQuality[] = ['low', 'medium', 'high'];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  settings,
  isFullscreen,
  muted,
  isDesktopExe,
  onChangeSettings,
  onToggleFullscreen,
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

            {/* Fullscreen Toggle */}
            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-medium text-[#ede6ce]">窗口显示模式</div>
                <div className="font-mono-meter text-[11px] text-[#8ea28a]">
                  快捷键 F11 随时切换全屏 / 窗口化
                </div>
              </div>
              <button
                type="button"
                data-testid="toggle-fullscreen-btn"
                onClick={onToggleFullscreen}
                className="flex cursor-pointer items-center gap-2 whitespace-nowrap border border-[#588060]/45 bg-[#122218] px-3.5 py-1.5 text-xs font-medium tracking-[0.14em] text-[#f0e8cc] transition-colors hover:border-[#e2b857]/75 hover:bg-[#1a3022]"
              >
                {isFullscreen ? (
                  <>
                    <Minimize2 className="h-3.5 w-3.5 text-[#e2b857]" />
                    <span>切回窗口</span>
                  </>
                ) : (
                  <>
                    <Maximize2 className="h-3.5 w-3.5 text-[#e2b857]" />
                    <span>切换全屏</span>
                  </>
                )}
              </button>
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
