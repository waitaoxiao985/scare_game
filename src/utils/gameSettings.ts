import type { DesktopUpdaterBridge } from './desktopUpdater';

export type GraphicsQuality = 'low' | 'medium' | 'high';

export type CrosshairStyle = 'dot' | 'ring' | 'cross';
export type CrosshairColorId = 'bone' | 'ash' | 'crimson' | 'amber';
export type HudTextSize = 'small' | 'standard' | 'large';

export const HUD_TEXT_SIZES: readonly { id: HudTextSize; label: string; hint: string }[] = [
  { id: 'small', label: '小', hint: '紧凑排布 · 适合高分辨率' },
  { id: 'standard', label: '标准', hint: '默认偏大 · 推荐 1280×720' },
  { id: 'large', label: '大', hint: '最大字号 · 适合低分辨率 / 远距离' },
];

export const CROSSHAIR_STYLES: readonly { id: CrosshairStyle; label: string; hint: string }[] = [
  { id: 'dot', label: '圆点', hint: '最小侵入 · 恐怖调性默认' },
  { id: 'ring', label: '圆环', hint: '圆环 + 中心微点' },
  { id: 'cross', label: '十字', hint: '经典十字准线' },
];

export const CROSSHAIR_COLORS: readonly { id: CrosshairColorId; label: string; hex: string }[] = [
  { id: 'bone', label: '骨白', hex: '#e8e1c8' },
  { id: 'ash', label: '灰绿', hex: '#a9b6a8' },
  { id: 'crimson', label: '血红', hex: '#d94136' },
  { id: 'amber', label: '琥珀', hex: '#e2b857' },
];

export interface GameSettings {
  graphicsQuality: GraphicsQuality;
  /** Vertical field of view in degrees (60..88) */
  fov: number;
  /** Mouse look sensitivity multiplier (0.3..2.5) */
  mouseSensitivity: number;
  /** Invert vertical look axis */
  invertY: boolean;
  /** Master audio volume percentage (0..100) */
  masterVolume: number;
  /** Optional real-time FPS & frame-time HUD badge */
  showFps: boolean;
  /** In-game center crosshair (default: a very small faint bone-white dot) */
  crosshairEnabled: boolean;
  crosshairStyle: CrosshairStyle;
  /** Crosshair base size in CSS pixels (2..12) */
  crosshairSize: number;
  crosshairColor: CrosshairColorId;
  /** Crosshair opacity (0.05..1) */
  crosshairOpacity: number;
  /** Radial mouse dead zone in raw pixels (0..4), 0 = off */
  mouseDeadzone: number;
  /** Mouse look smoothing factor (0..0.9), 0 = raw linear response */
  mouseSmoothing: number;
  /** Speed-dependent mouse acceleration gain (0..1), 0 = off */
  mouseAcceleration: number;
  /** Scales gameplay HUD typography for readability. */
  hudTextSize: HudTextSize;
}

export interface GraphicsQualityPreset {
  id: GraphicsQuality;
  label: string;
  shortLabel: string;
  description: string;
  maxPixelRatio: number;
  enablePostProcessing: boolean;
  bloomScale: number;
  /** Resolution divisor for UnrealBloomPass offscreen buffer (higher = faster) */
  bloomResolutionDivisor: number;
  /** Flashlight SpotLight shadow map size in pixels */
  shadowMapSize: number;
  /** World-space wet floor shader complexity: 0 = fast 1-octave, 1 = balanced 2-octave, 2 = full 3-octave FBM */
  wetnessQuality: 0 | 1 | 2;
  /** Render both outer & inner volumetric flashlight cones (false = outer cone only) */
  dualVolumetricBeam: boolean;
  /** Fraction of airborne dust particles rendered [0..1] */
  dustDrawRatio: number;
}

export interface DesktopMultiplayerLlmConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  sttMode?: 'whisper_stt' | 'multimodal_llm';
  sttBaseUrl?: string;
  sttApiKey?: string;
  sttModel?: string;
}

export interface DesktopMultiplayerVerifyResult {
  ok: boolean;
  latencyMs?: number;
  model?: string;
  error?: string;
}

export interface DesktopMultiplayerHostOptions {
  port?: number;
  password?: string;
  hostName?: string;
  llmConfig: DesktopMultiplayerLlmConfig;
}

export interface DesktopMultiplayerHostStatus {
  running: boolean;
  port?: number;
  wsUrl?: string;
  lanUrls?: string[];
  playerCount?: number;
  error?: string;
  llmModel?: string;
  llmOk?: boolean;
}

export interface DesktopMultiplayerBridge {
  startHost: (options: DesktopMultiplayerHostOptions) => Promise<DesktopMultiplayerHostStatus>;
  stopHost: () => Promise<{ ok: boolean }>;
  getHostStatus: () => Promise<DesktopMultiplayerHostStatus>;
  verifyLlm: (config: DesktopMultiplayerLlmConfig) => Promise<DesktopMultiplayerVerifyResult>;
}

export interface DesktopGameBridge {
  isDesktop: boolean;
  platform: string;
  version: string;
  isFullscreen: () => Promise<boolean>;
  toggleFullscreen: () => Promise<boolean>;
  setFullscreen: (fullscreen: boolean) => Promise<boolean>;
  /** 主进程全屏状态推送（F11 / 系统级切换后同步 UI），返回取消订阅函数 */
  onFullscreenChanged?: (callback: (fullscreen: boolean) => void) => () => void;
  quit: () => void;
  /** 桌面客户端自更新桥（仅 Electron 打包版存在） */
  updater?: DesktopUpdaterBridge;
  /** 桌面客户端联机权威房主桥（仅 Electron 打包版存在） */
  multiplayer?: DesktopMultiplayerBridge;
}

declare global {
  interface Window {
    desktopGame?: DesktopGameBridge;
  }
}

export const GAME_SETTINGS_STORAGE_KEY = 'xingfuli404_settings_v1';

export const DEFAULT_GAME_SETTINGS: GameSettings = {
  graphicsQuality: 'medium',
  fov: 68,
  mouseSensitivity: 1.0,
  invertY: false,
  masterVolume: 75,
  showFps: false,
  // Horror-appropriate default: a 4px bone-white dot at 60% opacity. Barely there,
  // but enough to anchor the view — fully optional.
  crosshairEnabled: true,
  crosshairStyle: 'dot',
  crosshairSize: 4,
  crosshairColor: 'bone',
  crosshairOpacity: 0.6,
  // Advanced mouse feel is opt-in; defaults keep the historical linear response.
  mouseDeadzone: 0,
  mouseSmoothing: 0,
  mouseAcceleration: 0,
  hudTextSize: 'standard',
};

export const GRAPHICS_QUALITY_PRESETS: Record<GraphicsQuality, GraphicsQualityPreset> = {
  low: {
    id: 'low',
    label: '流畅（核显省电）',
    shortLabel: '流畅',
    description: '1.0x 渲染分辨率 · 512 阴影 · 关闭后期泛光与精简积水，适合核显与老旧笔记本',
    maxPixelRatio: 1.0,
    enablePostProcessing: false,
    bloomScale: 0,
    bloomResolutionDivisor: 4,
    shadowMapSize: 512,
    wetnessQuality: 0,
    dualVolumetricBeam: false,
    dustDrawRatio: 0.5,
  },
  medium: {
    id: 'medium',
    label: '标准（均衡画质）',
    shortLabel: '标准',
    description: '最高 1.5x 分辨率 · 768 柔边阴影 · 均衡胶片后期与积水反光（推荐）',
    maxPixelRatio: 1.5,
    enablePostProcessing: true,
    bloomScale: 0.68,
    bloomResolutionDivisor: 3,
    shadowMapSize: 768,
    wetnessQuality: 1,
    dualVolumetricBeam: true,
    dustDrawRatio: 0.78,
  },
  high: {
    id: 'high',
    label: '极高（1999 影院）',
    shortLabel: '极高',
    description: '最高 1.75x 视网膜分辨率 · 1024 阴影 · 全效泛光、色散与三层积水反射',
    maxPixelRatio: 1.75,
    enablePostProcessing: true,
    bloomScale: 1.0,
    bloomResolutionDivisor: 2,
    shadowMapSize: 1024,
    wetnessQuality: 2,
    dualVolumetricBeam: true,
    dustDrawRatio: 1.0,
  },
};

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

function sanitizeCrosshairStyle(value: unknown): CrosshairStyle {
  return CROSSHAIR_STYLES.some((entry) => entry.id === value)
    ? (value as CrosshairStyle)
    : DEFAULT_GAME_SETTINGS.crosshairStyle;
}

function sanitizeCrosshairColor(value: unknown): CrosshairColorId {
  return CROSSHAIR_COLORS.some((entry) => entry.id === value)
    ? (value as CrosshairColorId)
    : DEFAULT_GAME_SETTINGS.crosshairColor;
}

function sanitizeHudTextSize(value: unknown): HudTextSize {
  return HUD_TEXT_SIZES.some((entry) => entry.id === value)
    ? (value as HudTextSize)
    : DEFAULT_GAME_SETTINGS.hudTextSize;
}

export function sanitizeGameSettings(raw: Partial<GameSettings> | null | undefined): GameSettings {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_GAME_SETTINGS };
  }
  const quality: GraphicsQuality =
    raw.graphicsQuality === 'low' ||
    raw.graphicsQuality === 'medium' ||
    raw.graphicsQuality === 'high'
      ? raw.graphicsQuality
      : DEFAULT_GAME_SETTINGS.graphicsQuality;

  return {
    graphicsQuality: quality,
    fov: Math.round(clampNumber(raw.fov, 60, 88, DEFAULT_GAME_SETTINGS.fov)),
    mouseSensitivity:
      Math.round(
        clampNumber(raw.mouseSensitivity, 0.3, 2.5, DEFAULT_GAME_SETTINGS.mouseSensitivity) * 100
      ) / 100,
    invertY: typeof raw.invertY === 'boolean' ? raw.invertY : DEFAULT_GAME_SETTINGS.invertY,
    masterVolume: Math.round(
      clampNumber(raw.masterVolume, 0, 100, DEFAULT_GAME_SETTINGS.masterVolume)
    ),
    showFps: typeof raw.showFps === 'boolean' ? raw.showFps : DEFAULT_GAME_SETTINGS.showFps,
    crosshairEnabled:
      typeof raw.crosshairEnabled === 'boolean'
        ? raw.crosshairEnabled
        : DEFAULT_GAME_SETTINGS.crosshairEnabled,
    crosshairStyle: sanitizeCrosshairStyle(raw.crosshairStyle),
    crosshairSize: Math.round(
      clampNumber(raw.crosshairSize, 2, 12, DEFAULT_GAME_SETTINGS.crosshairSize)
    ),
    crosshairColor: sanitizeCrosshairColor(raw.crosshairColor),
    crosshairOpacity:
      Math.round(
        clampNumber(raw.crosshairOpacity, 0.05, 1, DEFAULT_GAME_SETTINGS.crosshairOpacity) * 100
      ) / 100,
    mouseDeadzone:
      Math.round(
        clampNumber(raw.mouseDeadzone, 0, 4, DEFAULT_GAME_SETTINGS.mouseDeadzone) * 10
      ) / 10,
    mouseSmoothing:
      Math.round(
        clampNumber(raw.mouseSmoothing, 0, 0.9, DEFAULT_GAME_SETTINGS.mouseSmoothing) * 100
      ) / 100,
    mouseAcceleration:
      Math.round(
        clampNumber(raw.mouseAcceleration, 0, 1, DEFAULT_GAME_SETTINGS.mouseAcceleration) * 100
      ) / 100,
    hudTextSize: sanitizeHudTextSize(raw.hudTextSize),
  };
}

export function getHudTextScale(size: HudTextSize): number {
  if (size === 'small') return 0.94;
  if (size === 'large') return 1.18;
  return 1.06;
}

export function getHudFontStyle(size: HudTextSize): Record<string, string> {
  return { '--xfl-hud-font-scale': String(getHudTextScale(size)) };
}

export function getGraphicsQualityPreset(quality: GraphicsQuality): GraphicsQualityPreset {
  return GRAPHICS_QUALITY_PRESETS[quality] ?? GRAPHICS_QUALITY_PRESETS.high;
}

export function loadGameSettings(storage?: Pick<Storage, 'getItem'>): GameSettings {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    if (!store) return { ...DEFAULT_GAME_SETTINGS };
    const raw = store.getItem(GAME_SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_GAME_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<GameSettings>;
    return sanitizeGameSettings(parsed);
  } catch {
    return { ...DEFAULT_GAME_SETTINGS };
  }
}

export function saveGameSettings(
  settings: GameSettings,
  storage?: Pick<Storage, 'setItem'>
): GameSettings {
  const clean = sanitizeGameSettings(settings);
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
    store?.setItem(GAME_SETTINGS_STORAGE_KEY, JSON.stringify(clean));
  } catch {
    // Ignore private-mode storage quota failures
  }
  return clean;
}

export function getDesktopBridge(): DesktopGameBridge | null {
  if (typeof window === 'undefined') return null;
  const bridge = window.desktopGame;
  return bridge && bridge.isDesktop ? bridge : null;
}

export function isElectronDesktop(): boolean {
  return getDesktopBridge() !== null;
}

export function isLocalDevHostname(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return (
    host === '' ||
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '[::1]' ||
    host === '::1' ||
    host.endsWith('.local')
  );
}

/**
 * 公网网页端（如 GitHub Pages）默认只展示 Windows 安装程序下载页，禁止浏览器直接运行 3D 游戏；
 * Electron 桌面客户端与本地 localhost 调试环境正常进入完整游戏（本地也可加 ?downloadOnly=1 预览下载页）。
 */
export function isWebDownloadOnlyMode(options?: {
  isDesktop?: boolean;
  hostname?: string;
  search?: string;
}): boolean {
  const desktop = options?.isDesktop ?? isElectronDesktop();
  if (desktop) return false;

  const search =
    options?.search ?? (typeof window !== 'undefined' ? window.location.search : '');
  const params = new URLSearchParams(search);
  if (params.get('downloadOnly') === '1') return true;
  if (params.get('play') === '1' || params.get('webplay') === '1') return false;

  const hostname =
    options?.hostname ?? (typeof window !== 'undefined' ? window.location.hostname : '');
  return !isLocalDevHostname(hostname);
}
