export type GraphicsQuality = 'low' | 'medium' | 'high';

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
}

export interface GraphicsQualityPreset {
  id: GraphicsQuality;
  label: string;
  shortLabel: string;
  description: string;
  maxPixelRatio: number;
  enablePostProcessing: boolean;
  bloomScale: number;
}

export interface DesktopGameBridge {
  isDesktop: boolean;
  platform: string;
  version: string;
  isFullscreen: () => Promise<boolean>;
  toggleFullscreen: () => Promise<boolean>;
  setFullscreen: (fullscreen: boolean) => Promise<boolean>;
  quit: () => void;
}

declare global {
  interface Window {
    desktopGame?: DesktopGameBridge;
  }
}

export const GAME_SETTINGS_STORAGE_KEY = 'xingfuli404_settings_v1';

export const DEFAULT_GAME_SETTINGS: GameSettings = {
  graphicsQuality: 'high',
  fov: 68,
  mouseSensitivity: 1.0,
  invertY: false,
  masterVolume: 75,
};

export const GRAPHICS_QUALITY_PRESETS: Record<GraphicsQuality, GraphicsQualityPreset> = {
  low: {
    id: 'low',
    label: '流畅（核显省电）',
    shortLabel: '流畅',
    description: '1.0x 渲染分辨率 · 关闭高开销后期泛光，适合老旧笔记本',
    maxPixelRatio: 1.0,
    enablePostProcessing: false,
    bloomScale: 0,
  },
  medium: {
    id: 'medium',
    label: '标准（均衡画质）',
    shortLabel: '标准',
    description: '1.5x 渲染分辨率 · 完整胶片颗粒与暗角后期',
    maxPixelRatio: 1.5,
    enablePostProcessing: true,
    bloomScale: 0.72,
  },
  high: {
    id: 'high',
    label: '极高（1999 影院）',
    shortLabel: '极高',
    description: '最高 2.0x 视网膜分辨率 · 全效泛光、色散与积水反射',
    maxPixelRatio: 2.0,
    enablePostProcessing: true,
    bloomScale: 1.0,
  },
};

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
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
  };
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
