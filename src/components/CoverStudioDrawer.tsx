import React, { useState } from 'react';
import { Check, Code2, Copy, Download, Eye, SlidersHorizontal, X } from 'lucide-react';
import {
  COVER_CRITIQUE,
  COVER_PRESETS,
  LIGHTING_MOODS,
  ORIGINAL_COVER_REF,
  type CoverPreset,
  type FramingMode,
  type LightingMood,
  type LightingMoodId,
} from '../data/gameData';
import {
  buildExportFilename,
  generateDropInSnippet,
  getExportDimensions,
  renderExportCoverToCanvas,
  type CoverConfig,
} from '../utils/coverRenderer';

interface CoverStudioDrawerProps {
  open: boolean;
  onClose: () => void;
  config: CoverConfig;
  onChangeConfig: (next: CoverConfig) => void;
  activePreset: CoverPreset;
  activeMood: LightingMood;
}

type StudioTab = 'customize' | 'compare' | 'code';

export const CoverStudioDrawer: React.FC<CoverStudioDrawerProps> = ({
  open,
  onClose,
  config,
  onChangeConfig,
  activePreset,
  activeMood,
}) => {
  const [tab, setTab] = useState<StudioTab>('customize');
  const [exportStatus, setExportStatus] = useState<'idle' | 'working' | 'done' | 'error'>('idle');
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const snippet = generateDropInSnippet(activePreset, activeMood, config);

  const handleSelectPreset = (preset: CoverPreset) => {
    onChangeConfig({
      ...config,
      presetId: preset.id,
      moodId: preset.recommendedMood,
      framing: preset.aspect === '3:4' ? 'poster' : config.framing === 'poster' ? 'title' : config.framing,
    });
  };

  const handleSelectFraming = (framing: FramingMode) => {
    // When switching to 3:4 poster framing, default to the dedicated vertical stairwell art if still on default
    const nextPresetId =
      framing === 'poster' && config.presetId === 'corridor'
        ? 'poster'
        : framing !== 'poster' && config.presetId === 'poster'
          ? 'corridor'
          : config.presetId;

    onChangeConfig({
      ...config,
      framing,
      presetId: nextPresetId,
    });
  };

  const handleSelectMood = (moodId: LightingMoodId) => {
    onChangeConfig({ ...config, moodId });
  };

  const handleExportPng = async () => {
    setExportStatus('working');
    try {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('封面底图加载失败'));
        img.src = activePreset.imageUrl;
      });

      const { width, height } = getExportDimensions(config.framing);
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('无法初始化导出画布');

      renderExportCoverToCanvas(ctx, width, height, img, activePreset, activeMood, config);

      const url = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.href = url;
      link.download = buildExportFilename(activePreset.id, config.framing, activeMood.id);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      setExportStatus('done');
      window.setTimeout(() => setExportStatus('idle'), 2600);
    } catch {
      setExportStatus('error');
      window.setTimeout(() => setExportStatus('idle'), 3000);
    }
  };

  const handleCopySnippet = async () => {
    try {
      await navigator.clipboard.writeText(snippet);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      // Fallback textarea selection if clipboard permission is unavailable
      const ta = document.createElement('textarea');
      ta.value = snippet;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    }
  };

  const exportDims = getExportDimensions(config.framing);

  return (
    <aside
      className="fixed inset-y-0 right-0 z-40 flex w-full max-w-[430px] flex-col border-l border-[#588060]/35 bg-[#090f0b]/96 text-[#e2e6d5] shadow-[-20px_0_64px_rgba(0,0,0,0.88)]"
      aria-label="封面工坊与导出面板"
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-[#588060]/25 px-5 py-4">
        <div>
          <h2 className="font-serif-cn text-base font-bold tracking-[0.2em] text-[#f2ebd4]">
            封面工坊
          </h2>
          <p className="font-mono-meter mt-0.5 text-[11px] text-[#8d9d88]">
            waitaoxiao985/scare_game · 实机封面调校与导出
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="收起封面工坊"
          className="flex h-9 w-9 cursor-pointer items-center justify-center border border-[#588060]/35 bg-[#101a13] text-[#cdd4c0] transition-colors hover:border-[#e2b857] hover:text-[#e2b857]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Mode Tabs */}
      <div className="grid grid-cols-3 border-b border-[#588060]/25 bg-[#070c09]" role="tablist">
        {(
          [
            { id: 'customize', label: '画面调校', icon: SlidersHorizontal },
            { id: 'compare', label: '新旧对比', icon: Eye },
            { id: 'code', label: '仓库代码', icon: Code2 },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(item.id)}
              className={`flex cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap border-b-2 py-3 text-xs tracking-wider transition-colors ${
                active
                  ? 'border-[#d94136] bg-[#132017] text-[#f4ecd4]'
                  : 'border-transparent text-[#8c9c87] hover:text-[#dce2cf]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* Scrollable Body */}
      <div className="horror-scroll flex-1 space-y-6 overflow-y-auto px-5 py-5">
        {tab === 'customize' && (
          <>
            {/* 1. Key Art Variants */}
            <section>
              <h3 className="text-xs font-semibold tracking-[0.2em] text-[#c8bf9b]">
                01. 主视觉方案
              </h3>
              <div className="mt-3 space-y-2.5">
                {COVER_PRESETS.map((preset) => {
                  const selected = config.presetId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => handleSelectPreset(preset)}
                      className={`flex w-full cursor-pointer items-center gap-3 border p-2 text-left transition-colors ${
                        selected
                          ? 'border-[#e2b857]/75 bg-[#192b1f]'
                          : 'border-[#588060]/25 bg-[#0d1410] hover:border-[#588060]/55'
                      }`}
                    >
                      <img
                        src={preset.imageUrl}
                        alt={preset.alt}
                        referrerPolicy="no-referrer"
                        className="h-14 w-20 shrink-0 object-cover border border-black/50"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-[13px] font-semibold text-[#f1ead3]">
                            {preset.name}
                          </span>
                          <span className="font-mono-meter shrink-0 text-[10px] text-[#e2b857]">
                            {preset.aspect}
                          </span>
                        </div>
                        <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-[#9aab95]">
                          {preset.tagline}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* 2. Framing Mode */}
            <section>
              <h3 className="text-xs font-semibold tracking-[0.2em] text-[#c8bf9b]">
                02. 封面构图规格
              </h3>
              <div className="mt-2.5 grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'title', label: '游戏标题页' },
                    { id: 'capsule', label: '商店主图' },
                    { id: 'poster', label: '3:4 海报' },
                  ] as const
                ).map((item) => {
                  const active = config.framing === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSelectFraming(item.id)}
                      className={`cursor-pointer whitespace-nowrap border px-2 py-2 text-xs tracking-wider transition-colors ${
                        active
                          ? 'border-[#e2b857]/70 bg-[#244532]/65 text-[#f6ebd0]'
                          : 'border-[#588060]/30 bg-[#0d1510] text-[#95a590] hover:text-[#e1e6d5]'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </section>

            {/* 3. Lighting Mood */}
            <section>
              <h3 className="text-xs font-semibold tracking-[0.2em] text-[#c8bf9b]">
                03. 声控灯氛围
              </h3>
              <div className="mt-2.5 grid grid-cols-3 gap-1.5">
                {LIGHTING_MOODS.map((mood) => {
                  const active = config.moodId === mood.id;
                  return (
                    <button
                      key={mood.id}
                      type="button"
                      onClick={() => handleSelectMood(mood.id)}
                      className={`cursor-pointer whitespace-nowrap border px-2 py-2 text-xs tracking-wider transition-colors ${
                        active
                          ? 'border-[#d94136]/80 bg-[#3a1614]/80 text-[#ffece6]'
                          : 'border-[#588060]/30 bg-[#0d1510] text-[#95a590] hover:text-[#e1e6d5]'
                      }`}
                    >
                      {mood.label}
                    </button>
                  );
                })}
              </div>
              <p className="mt-2 text-[11px] text-[#8d9d88]">{activeMood.summary}</p>
            </section>

            {/* 4. Pixel Dithering & CRT sliders */}
            <section className="space-y-4 border-t border-[#588060]/20 pt-4">
              <h3 className="text-xs font-semibold tracking-[0.2em] text-[#c8bf9b]">
                04. 复古像素与 CRT 质感
              </h3>

              <div>
                <div className="mb-1.5 flex items-center justify-between text-xs">
                  <label htmlFor="pixel-slider" className="text-[#cfd6c3]">
                    Bayer 4×4 像素抖动
                  </label>
                  <span className="font-mono-meter text-[#e2b857]">{config.pixelStrength}%</span>
                </div>
                <input
                  id="pixel-slider"
                  type="range"
                  min={0}
                  max={100}
                  value={config.pixelStrength}
                  onChange={(e) =>
                    onChangeConfig({ ...config, pixelStrength: Number(e.target.value) })
                  }
                  className="w-full cursor-pointer accent-[#d94136]"
                />
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between text-xs">
                  <label htmlFor="crt-slider" className="text-[#cfd6c3]">
                    CRT 扫描线与暗角
                  </label>
                  <span className="font-mono-meter text-[#e2b857]">{config.crtStrength}%</span>
                </div>
                <input
                  id="crt-slider"
                  type="range"
                  min={0}
                  max={100}
                  value={config.crtStrength}
                  onChange={(e) =>
                    onChangeConfig({ ...config, crtStrength: Number(e.target.value) })
                  }
                  className="w-full cursor-pointer accent-[#d94136]"
                />
              </div>

              <div className="flex items-center justify-between pt-1">
                <label htmlFor="toggle-flashlight" className="cursor-pointer text-xs text-[#cfd6c3]">
                  鼠标铁壳手电光束
                </label>
                <input
                  id="toggle-flashlight"
                  type="checkbox"
                  checked={config.flashlightEnabled}
                  onChange={(e) =>
                    onChangeConfig({ ...config, flashlightEnabled: e.target.checked })
                  }
                  className="h-4 w-4 cursor-pointer accent-[#d94136]"
                />
              </div>

              <div className="flex items-center justify-between">
                <label htmlFor="toggle-logline" className="cursor-pointer text-xs text-[#cfd6c3]">
                  显示封面对白钩子
                </label>
                <input
                  id="toggle-logline"
                  type="checkbox"
                  checked={config.showLogline}
                  onChange={(e) => onChangeConfig({ ...config, showLogline: e.target.checked })}
                  className="h-4 w-4 cursor-pointer accent-[#d94136]"
                />
              </div>
            </section>
          </>
        )}

        {tab === 'compare' && (
          <div className="space-y-5">
            <div>
              <p className="text-xs font-semibold tracking-[0.2em] text-[#c8bf9b]">
                原仓库标题界面（改版前）
              </p>
              <div className="mt-2 overflow-hidden border border-[#588060]/35 bg-black">
                <img
                  src={ORIGINAL_COVER_REF}
                  alt="waitaoxiao985/scare_game 原版标题界面截图"
                  referrerPolicy="no-referrer"
                  className="w-full object-cover"
                />
              </div>
              <p className="mt-1.5 text-[11px] leading-relaxed text-[#8f9f8a]">
                取自仓库 docs/screenshots/title.png：纯黑罩层掩盖了 3D 楼道，文字块密集居中。
              </p>
            </div>

            <div className="space-y-3 border-t border-[#588060]/25 pt-4">
              <p className="text-xs font-semibold tracking-[0.2em] text-[#c8bf9b]">
                四项核心改版诊断
              </p>
              {COVER_CRITIQUE.map((item) => (
                <div key={item.area} className="border border-[#588060]/25 bg-[#0d1510] p-3">
                  <h4 className="text-xs font-bold tracking-wider text-[#f2ebd4]">{item.area}</h4>
                  <p className="mt-1.5 text-[11px] leading-relaxed text-[#9ca898]">
                    <span className="text-[#c96058]">旧版：</span>
                    {item.before}
                  </p>
                  <p className="mt-1 text-[11px] leading-relaxed text-[#d7decb]">
                    <span className="text-[#84c490]">新版：</span>
                    {item.after}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'code' && (
          <div className="space-y-4">
            <p className="text-xs leading-relaxed text-[#b9c4b3]">
              已直接对齐你仓库 <span className="font-mono-meter text-[#e2b857]">index.html</span> 的
              DOM 钩子（<span className="font-mono-meter">#title-screen</span>、
              <span className="font-mono-meter">#btn-start</span>、
              <span className="font-mono-meter">#btn-archive</span>），复制后即可无缝替换原标题页，不破坏
              <span className="font-mono-meter"> UIManager.js</span> 绑定逻辑。
            </p>
            <div className="relative border border-[#588060]/35 bg-[#050806]">
              <div className="flex items-center justify-between border-b border-[#588060]/25 px-3 py-2">
                <span className="font-mono-meter text-[11px] text-[#8d9d88]">
                  index.html · 标题页改版片段
                </span>
                <button
                  type="button"
                  onClick={handleCopySnippet}
                  className="flex cursor-pointer items-center gap-1.5 whitespace-nowrap border border-[#e2b857]/45 bg-[#1b3022] px-2.5 py-1 text-[11px] text-[#f2ebd4] transition-colors hover:bg-[#274632]"
                >
                  {copied ? <Check className="h-3.5 w-3.5 text-[#84c490]" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copied ? '已复制代码' : '复制代码'}</span>
                </button>
              </div>
              <pre className="horror-scroll font-mono-meter max-h-[380px] overflow-auto p-3 text-[11px] leading-relaxed text-[#c9d4bf]">
                {snippet}
              </pre>
            </div>
          </div>
        )}
      </div>

      {/* Persistent Footer Export CTA */}
      <div className="border-t border-[#588060]/30 bg-[#070c09] p-4">
        <button
          type="button"
          onClick={handleExportPng}
          disabled={exportStatus === 'working'}
          className="flex w-full cursor-pointer items-center justify-center gap-2 border border-[#d94136] bg-[#9c241e]/85 px-4 py-3 text-xs font-semibold tracking-[0.2em] text-[#fff3e8] transition-colors hover:bg-[#b52a24] disabled:opacity-60"
        >
          <Download className="h-4 w-4" />
          <span>
            {exportStatus === 'working'
              ? '正在合成像素封面...'
              : exportStatus === 'done'
                ? '已导出高清 PNG 封面'
                : exportStatus === 'error'
                  ? '导出失败，请重试'
                  : `导出高清 PNG (${exportDims.width}×${exportDims.height})`}
          </span>
        </button>
        <p className="font-mono-meter mt-2 text-center text-[10px] text-[#7f8f7a]">
          含当前像素抖动、灯光色温与「幸福里 404」搪瓷片名锁合
        </p>
      </div>
    </aside>
  );
};
