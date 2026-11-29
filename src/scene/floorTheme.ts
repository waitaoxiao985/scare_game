/**
 * 楼层主题（Floor Theme）
 * ------------------------------------------------------------------
 * 纯数据层：把「同一栋楼的不同楼层」从复用一套几何，升级为可读的垂直叙事。
 * 1F 常规 → 2F 抄表 → 3F 断电 → 4F 中元 → 5F 白事 → 6F 404 回廊 → 7F 天台。
 *
 * 这里不引入任何 Three.js 依赖，方便单测与 HUD / 平面图共用。
 */

export type FloorDressingId = 'daily' | 'damp' | 'mourning' | 'rooftop';

export interface FloorTheme {
  /** 楼层号（1..7） */
  floor: number;
  /** 短名，用于 HUD 角标 */
  name: string;
  /** 一句话氛围描述，用于 HUD 与过场提示 */
  tagline: string;
  /** 该层启用的程序化装饰组 */
  dressing: FloorDressingId;
  /** 走廊上部灰绿墙面的染色（与程序化贴图相乘） */
  wallTint: number;
  /** 水磨石地面染色 */
  floorTint: number;
  /** 天花板染色 */
  ceilTint: number;
  /** 声控灯主色 */
  lampColor: number;
  /** 声控灯亮度倍率（3F 断电层刻意压到极暗） */
  lampIntensity: number;
  /** 半球环境光染色 */
  hemiColor: number;
  /** 雾 / 背景色（7F 换成深夜蓝） */
  fogColor: number;
  /** 雾密度倍率（楼层越深越浑浊） */
  fogScale: number;
  /** 是否掀掉天花板露出夜空（仅 7F 天台） */
  openSky: boolean;
  /** 雨幕强度 [0..1]，仅天台非 0 */
  rainIntensity: number;
  /** 天花板漏雨强度 [0..1]，潮湿层非 0 */
  dripIntensity: number;
  /** 色调映射曝光微调 */
  exposure: number;
}

export const MAX_FLOOR = 7;

/**
 * 七层楼的主题表。数值刻意做得很克制：只改染色、灯光、雾与装饰，
 * 不动墙体/碰撞数据，保证 floorLayout 仍是唯一地图真相。
 */
export const FLOOR_THEMES: readonly FloorTheme[] = [
  {
    floor: 1,
    name: '常规层',
    tagline: '昏黄声控灯与墨绿墙裙，一切如常——越如常越要开箱核对。',
    dressing: 'daily',
    wallTint: 0xd8dcd2,
    floorTint: 0xd0d4cc,
    ceilTint: 0x222620,
    lampColor: 0xdc9a42,
    lampIntensity: 1,
    hemiColor: 0x283e36,
    fogColor: 0x010201,
    fogScale: 1,
    openSky: false,
    rainIntensity: 0,
    dripIntensity: 0,
    exposure: 0.88,
  },
  {
    floor: 2,
    name: '潮湿抄表层',
    tagline: '墙皮开始返潮，地砖接缝渗出细细的水线。',
    dressing: 'daily',
    wallTint: 0xcdd6ce,
    floorTint: 0xc3cbc4,
    ceilTint: 0x20241f,
    lampColor: 0xd0a04e,
    lampIntensity: 0.94,
    hemiColor: 0x2a3f37,
    fogColor: 0x020403,
    fogScale: 1.06,
    openSky: false,
    rainIntensity: 0,
    dripIntensity: 0.25,
    exposure: 0.88,
  },
  {
    floor: 3,
    name: '断电层',
    tagline: '整层拉闸。声控灯只剩灯丝的余温，手电是唯一的光。',
    dressing: 'damp',
    wallTint: 0xa7b2a8,
    floorTint: 0x9aa39c,
    ceilTint: 0x171a16,
    lampColor: 0x8a6a3a,
    lampIntensity: 0.34,
    hemiColor: 0x1d2a25,
    fogColor: 0x010201,
    fogScale: 1.34,
    openSky: false,
    rainIntensity: 0,
    dripIntensity: 1,
    exposure: 0.84,
  },
  {
    floor: 4,
    name: '中元折返层',
    tagline: '楼道里飘着烧纸的灰，台阶上有一串没走完的湿脚印。',
    dressing: 'damp',
    wallTint: 0xb6b9a4,
    floorTint: 0xa9ab9a,
    ceilTint: 0x1c1e18,
    lampColor: 0xc08a3e,
    lampIntensity: 0.8,
    hemiColor: 0x2a3228,
    fogColor: 0x020301,
    fogScale: 1.2,
    openSky: false,
    rainIntensity: 0,
    dripIntensity: 0.6,
    exposure: 0.86,
  },
  {
    floor: 5,
    name: '白事层',
    tagline: '门楣上挂满白布，纸钱一路铺到楼梯口。别去数有多少张。',
    dressing: 'mourning',
    wallTint: 0xc6c8bc,
    floorTint: 0xb9bcb2,
    ceilTint: 0x1e211c,
    lampColor: 0xb8b0a0,
    lampIntensity: 0.86,
    hemiColor: 0x2b332e,
    fogColor: 0x020302,
    fogScale: 1.16,
    openSky: false,
    rainIntensity: 0,
    dripIntensity: 0.3,
    exposure: 0.86,
  },
  {
    floor: 6,
    name: '404 回廊',
    tagline: '灯管开始泛红。走廊尽头那扇门，门牌一直是四〇四。',
    dressing: 'mourning',
    wallTint: 0xc9b9ac,
    floorTint: 0xb3a89c,
    ceilTint: 0x1f1a17,
    lampColor: 0xd0442c,
    lampIntensity: 0.72,
    hemiColor: 0x33241f,
    fogColor: 0x030201,
    fogScale: 1.26,
    openSky: false,
    rainIntensity: 0,
    dripIntensity: 0.4,
    exposure: 0.84,
  },
  {
    floor: 7,
    name: '顶层天台',
    tagline: '头顶没有天花板了。水箱、天线、晾衣绳，和一场下了整夜的冷雨。',
    dressing: 'rooftop',
    wallTint: 0xa9b6bd,
    floorTint: 0x8f9aa2,
    ceilTint: 0x111820,
    lampColor: 0x6f92b8,
    lampIntensity: 0.58,
    hemiColor: 0x1b2a38,
    fogColor: 0x060b14,
    fogScale: 0.88,
    openSky: true,
    rainIntensity: 1,
    dripIntensity: 0.35,
    exposure: 0.92,
  },
];

/**
 * 取指定楼层主题，自动夹紧到 [1, MAX_FLOOR]，非法输入回落到 1F。
 */
export function getFloorTheme(floor: number): FloorTheme {
  if (!Number.isFinite(floor)) return FLOOR_THEMES[0];
  const idx = Math.round(floor) - 1;
  const clamped = Math.max(0, Math.min(FLOOR_THEMES.length - 1, idx));
  return FLOOR_THEMES[clamped];
}

/**
 * 天台/潮湿层的动态雾倍率：7F 下雨时雾被雨水压下来，靠近虚空边缘反而更清透。
 */
export function computeThemeFogScale(theme: FloorTheme, rainIntensity: number): number {
  const rain = Math.max(0, Math.min(1, rainIntensity));
  return Number((theme.fogScale - rain * 0.12).toFixed(4));
}
