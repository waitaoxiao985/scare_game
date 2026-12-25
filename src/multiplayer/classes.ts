import type {
  GhostClassId,
  HumanClassId,
  MpClassId,
  MpRole,
} from './protocol.ts';

export interface MpClassMeta {
  id: MpClassId;
  role: MpRole;
  name: string;
  shortTag: string;
  skillName: string;
  skillKey: 'Q';
  hotkey: '1' | '2' | '3' | '4';
  cooldownSec: number;
  durationSec: number;
  moveSpeed: number;
  sealSpeedMultiplier: number;
  accentColor: string;
  badgeColor: string;
  description: string;
  passiveText: string;
}

export const HUMAN_CLASSES: Record<HumanClassId, MpClassMeta> = {
  yinyang_eye: {
    id: 'yinyang_eye',
    role: 'human',
    name: '阴阳眼',
    shortTag: '观煞',
    skillName: '开阴瞳',
    skillKey: 'Q',
    hotkey: '1',
    cooldownSec: 15,
    durationSec: 5.5,
    moveSpeed: 4.5,
    sealSpeedMultiplier: 1.0,
    accentColor: '#38bdf8',
    badgeColor: '#0284c7',
    description: 'Q 开启阴瞳透视暗雾与墙后鬼影及画皮伪人，持续 5.5 秒。',
    passiveText: '近身 4m 内的画皮伪人会隐约浮现朱砂重影。',
  },
  electrician: {
    id: 'electrician',
    role: 'human',
    name: '老电工',
    shortTag: '掌灯',
    skillName: '合闸点路灯',
    skillKey: 'Q',
    hotkey: '2',
    cooldownSec: 18,
    durationSec: 12,
    moveSpeed: 4.4,
    sealSpeedMultiplier: 1.6,
    accentColor: '#facc15',
    badgeColor: '#ca8a04',
    description: '1.6× 封印速度；Q 临时点亮 11m 路灯驱散红雾并压制鬼速。',
    passiveText: '检修老表熟练，贴符封印速度提升 60%。',
  },
  soul_caller: {
    id: 'soul_caller',
    role: 'human',
    name: '引魂人',
    shortTag: '摇铃',
    skillName: '镇魂铃',
    skillKey: 'Q',
    hotkey: '3',
    cooldownSec: 14,
    durationSec: 3.0,
    moveSpeed: 4.6,
    sealSpeedMultiplier: 1.0,
    accentColor: '#34d399',
    badgeColor: '#059669',
    description: '被动声纹定向；Q 摇响镇魂铃震退 7.5m 内的鬼并显形伪人。',
    passiveText: '可感知远距异响声纹波纹方位。',
  },
  talisman_scribe: {
    id: 'talisman_scribe',
    role: 'human',
    name: '画符人',
    shortTag: '朱砂',
    skillName: '布朱砂符阵',
    skillKey: 'Q',
    hotkey: '4',
    cooldownSec: 16,
    durationSec: 20,
    moveSpeed: 4.45,
    sealSpeedMultiplier: 1.1,
    accentColor: '#fb7185',
    badgeColor: '#be123c',
    description: 'Q 在脚下布设朱砂符阵，鬼触碰定身 2.6 秒并破除伪装。',
    passiveText: '朱砂墨未干，封印速度小幅提升 10%。',
  },
};

export const GHOST_CLASSES: Record<GhostClassId, MpClassMeta> = {
  painted_skin: {
    id: 'painted_skin',
    role: 'ghost',
    name: '画皮伪人',
    shortTag: '盗声',
    skillName: '画皮唤声',
    skillKey: 'Q',
    hotkey: '1',
    cooldownSec: 10,
    durationSec: 10,
    moveSpeed: 4.75,
    sealSpeedMultiplier: 0,
    accentColor: '#f43f5e',
    badgeColor: '#9f1239',
    description: '伪装成活人外观；Q 播放 VoiceVault 真实队友原声切片诱杀。',
    passiveText: '可借用已故/在场活人名字与外观潜伏混入队伍。',
  },
  blink_effigy: {
    id: 'blink_effigy',
    role: 'ghost',
    name: '闪现纸人',
    shortTag: '穿墙',
    skillName: '纸影折跃',
    skillKey: 'Q',
    hotkey: '2',
    cooldownSec: 9,
    durationSec: 0.4,
    moveSpeed: 5.35,
    sealSpeedMultiplier: 0,
    accentColor: '#e2e8f0',
    badgeColor: '#475569',
    description: '高移速纸扎身躯；Q 朝面朝方向穿墙闪现 8.5m 突袭。',
    passiveText: '移速在全鬼阵营中最高，擅长绕后截断。',
  },
  maze_phantom: {
    id: 'maze_phantom',
    role: 'ghost',
    name: '迷墙鬼',
    shortTag: '鬼打墙',
    skillName: '立假门',
    skillKey: 'Q',
    hotkey: '3',
    cooldownSec: 14,
    durationSec: 14,
    moveSpeed: 4.6,
    sealSpeedMultiplier: 0,
    accentColor: '#a78bfa',
    badgeColor: '#6d28d9',
    description: 'Q 生成 3.8m 假门/鬼打墙挡路挡视野，持续 14 秒。',
    passiveText: '善于分割活人阵型与遮断手电视野锥。',
  },
  crimson_mist: {
    id: 'crimson_mist',
    role: 'ghost',
    name: '红雾煞',
    shortTag: '血雾',
    skillName: '放血雾',
    skillKey: 'Q',
    hotkey: '4',
    cooldownSec: 16,
    durationSec: 10,
    moveSpeed: 4.65,
    sealSpeedMultiplier: 0,
    accentColor: '#dc2626',
    badgeColor: '#7f1d1d',
    description: 'Q 释放 10m 血雾致盲手电并持续回退范围内封印节点。',
    passiveText: '血雾可压制活人手电半径并缓慢腐蚀未完封印。',
  },
};

export const HUMAN_CLASS_LIST: readonly MpClassMeta[] = [
  HUMAN_CLASSES.yinyang_eye,
  HUMAN_CLASSES.electrician,
  HUMAN_CLASSES.soul_caller,
  HUMAN_CLASSES.talisman_scribe,
];

export const GHOST_CLASS_LIST: readonly MpClassMeta[] = [
  GHOST_CLASSES.painted_skin,
  GHOST_CLASSES.blink_effigy,
  GHOST_CLASSES.maze_phantom,
  GHOST_CLASSES.crimson_mist,
];

export const CLASS_SKILL_TUNING = {
  yinyangRevealSec: 5.5,
  electricianLampRadius: 11,
  electricianLampSlowFactor: 0.68,
  electricianSealSpeedMultiplier: 1.6,
  soulCallerKnockbackRadius: 7.5,
  soulCallerKnockbackDist: 4.2,
  talismanTriggerRadius: 1.8,
  talismanStunSec: 2.6,
  blinkDistance: 8.5,
  mazeWallLength: 3.8,
  mazeWallThickness: 0.75,
  mazeWallDurationSec: 14,
  crimsonMistRadius: 10,
  crimsonMistDurationSec: 10,
  crimsonMistBlindSec: 3.2,
  crimsonMistRegressPerSec: 0.08,
} as const;

export function isHumanClass(classId: string): classId is HumanClassId {
  return Object.prototype.hasOwnProperty.call(HUMAN_CLASSES, classId);
}

export function isGhostClass(classId: string): classId is GhostClassId {
  return Object.prototype.hasOwnProperty.call(GHOST_CLASSES, classId);
}

export function getClassMeta(classId: MpClassId): MpClassMeta {
  if (isHumanClass(classId)) return HUMAN_CLASSES[classId];
  return GHOST_CLASSES[classId];
}

export function getGhostClassByHotkey(key: string): GhostClassId | null {
  switch (key) {
    case '1':
      return 'painted_skin';
    case '2':
      return 'blink_effigy';
    case '3':
      return 'maze_phantom';
    case '4':
      return 'crimson_mist';
    default:
      return null;
  }
}

export function hashPlayerId(playerId: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < playerId.length; i++) {
    h ^= playerId.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

/** 稳定映射 char_chenmo 皮肤变体 (0..3) */
export function getPlayerSkinVariant(playerId: string): number {
  return hashPlayerId(playerId) % 4;
}

function hslToHex(h: number, s: number, l: number): string {
  const hue = ((h % 360) + 360) % 360;
  const sat = Math.max(0, Math.min(1, s));
  const lig = Math.max(0, Math.min(1, l));
  const c = (1 - Math.abs(2 * lig - 1)) * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = lig - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (hue < 60) {
    r = c;
    g = x;
  } else if (hue < 120) {
    r = x;
    g = c;
  } else if (hue < 180) {
    g = c;
    b = x;
  } else if (hue < 240) {
    g = x;
    b = c;
  } else if (hue < 300) {
    r = x;
    b = c;
  } else {
    r = c;
    b = x;
  }
  const toHex = (v: number) =>
    Math.round((v + m) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

/**
 * 为不限人数玩家生成稳定且高区分度的程序化臂章颜色（黄金角分布）。
 * 鬼阵营偏猩红/紫暗调，活人阵营避开纯红避免混淆。
 */
export function getPlayerArmbandColor(
  playerId: string,
  role: MpRole = 'human',
): string {
  const h = hashPlayerId(playerId);
  const goldenHue = (h * 137.50776405) % 360;
  if (role === 'ghost') {
    const hue = 330 + (goldenHue % 60); // 330..390 (red/crimson/violet-red)
    const light = 0.48 + ((h >>> 8) % 5) * 0.04;
    return hslToHex(hue, 0.85, light);
  }
  // 活人避开 345..15 的纯警报红区间，映射到 20..340
  const hue = 20 + (goldenHue * (320 / 360));
  const light = 0.56 + ((h >>> 8) % 4) * 0.04;
  return hslToHex(hue, 0.82, light);
}
