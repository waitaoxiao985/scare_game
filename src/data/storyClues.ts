import type { FloorZoneId } from '../utils/floorLayout';

export interface StoryNoteSpec {
  id: string;
  floor: number;
  title: string;
  dateStamp: string;
  author: string;
  zone: FloorZoneId;
  /** Grounded world position verified inside walkable slabs */
  x: number;
  z: number;
  /** Short teaser shown on HUD pickup prompt */
  shortLabel: string;
  /** Full handwritten note paragraphs */
  paragraphs: readonly string[];
  /** Red/blue margin annotation by Lao Zhou */
  marginNote: string;
  /** Related anomaly ID unlocked or hinted by this note */
  relatedAnomalyId?: number;
}

/**
 * Six collectible Lao Zhou handwritten clues scattered across 1F–6F.
 * Together they reconstruct the 1999 Ghost Festival 404 fire cover-up
 * and unlock the True Ending («404 结案»).
 */
export const STORY_NOTES: readonly StoryNoteSpec[] = [
  {
    id: 'note-1f',
    floor: 1,
    title: '老周撕下的台账页 · 其一',
    dateStamp: '1999-11-24 00:40',
    author: '前任抄表员 · 老周',
    zone: 'foyer',
    x: 1.72,
    z: 3.15,
    shortLabel: '信报箱旁的泛黄台账页',
    paragraphs: [
      '小陈，要是你接了我的班，记住一句话：电表箱里的表盘比人的眼睛诚实。',
      '四号楼从一楼到六楼布局一模一样，但越往上走，偷电改线的旧账就越藏不住。每拉开一个铁皮箱，务必盯着银色铝盘看两秒——慢转才是活电，疯转、倒转或者落满纸灰，千万别在夹板上签字！',
      '签了字，就等于替那晚的糊涂账画了押。',
    ],
    marginNote: '蓝笔批注：1F 只是基准。上楼之后，表箱里开始不对劲了。',
  },
  {
    id: 'note-2f',
    floor: 2,
    title: '老周的皱纸便条 · 其二',
    dateStamp: '1999-11-24 01:55',
    author: '前任抄表员 · 老周',
    zone: 'west_wing',
    x: -7.9,
    z: -3.25,
    shortLabel: '102 拐角地砖上的皱纸',
    paragraphs: [
      '八月十五中元节那场大雨夜里，203、303 这条竖井总线的旧表箱就是在这里冒的第一股黑烟。',
      '03 户私自搭了一根偷电铜线绕过计量盘，我七月份查表的时候明明看见表盘转得发飘，可他塞给我两条红塔山，求我别报停电。我一时糊涂，在台账上打了勾。',
      '现在每次拉开电表箱听见蓝白电弧响，我手都抖得握不住钢笔。',
    ],
    marginNote: '红笔批注：见 0404.4 疯转电弧，按 Q 标记异常拒签！',
    relatedAnomalyId: 7,
  },
  {
    id: 'note-3f',
    floor: 3,
    title: '断电巡查记录残片 · 其三',
    dateStamp: '1999-11-24 02:38',
    author: '前任抄表员 · 老周',
    zone: 'east_stairwell',
    x: 5.2,
    z: -1.65,
    shortLabel: '楼梯间门槛边的残页',
    paragraphs: [
      '三楼整层拉闸了。跺脚震不亮声控灯的时候，别慌，也别硬闯。',
      '手电照进表箱，全黑的四块表里，总有一户的红电源灯还亮着。那是那晚躲在门后没开门的住户。去敲那扇门三下（按 R）——只要听见门里有人干咳一声，说明这户账对上了。',
      '那晚林老太满身烟味拍遍了走廊的门，01 户隔着猫眼看了全程，就是没拧开反锁的插销。',
    ],
    marginNote: '红笔批注：断电层看清亮红灯户号，敲门三下核验。',
    relatedAnomalyId: 12,
  },
  {
    id: 'note-4f',
    floor: 4,
    title: '中元节火情调查底稿 · 其四',
    dateStamp: '1999-11-24 03:20',
    author: '前任抄表员 · 老周',
    zone: 'nw_laundry_wing',
    x: -8.25,
    z: -13.6,
    shortLabel: '西北暗角煤炉旁的牛皮纸',
    paragraphs: [
      '02 户常年把蜂窝煤、废纸箱和旧自行车堆满逃生拐角，火势一起，浓烟全顺着走廊倒灌回四〇四门口。',
      '走廊声控灯变成暗红色的时候，那不是电路毛病——是当时火光映在楼道顶上的颜色。红光亮起时，立刻按 F 关掉手电、双脚站死不动，等红光自己灭了再跺脚震亮黄灯。',
      '千万别在红光里乱跑，她会把你当成那晚跑掉的邻居。',
    ],
    marginNote: '红笔批注：红灯屏息——关灯、站定，灭灯后再跺脚！',
    relatedAnomalyId: 10,
  },
  {
    id: 'note-5f',
    floor: 5,
    title: '戏班旧节目单背面 · 其五',
    dateStamp: '1999-11-24 04:15',
    author: '前任抄表员 · 老周',
    zone: 'ne_meter_wing',
    x: 8.15,
    z: -10.8,
    shortLabel: '东北水表盲角处的戏单',
    paragraphs: [
      '林老太年轻时是市京剧团的青衣，退休后一个人守着四〇四，屋里常年开着一台红灯牌半导体收音机。',
      '要是走廊里忽然响起沙沙的京剧青衣唱腔，别抬头，更别回头看身后——立刻把视线压低盯住脚下的水磨石地砖！',
      '我就是昨天在五楼忍不住回了一次头，看见门垫上那双红绣花鞋的鞋尖正对着我……',
    ],
    marginNote: '红笔批注：听见戏腔立刻低头盯地砖，切勿抬头对视！',
    relatedAnomalyId: 11,
  },
  {
    id: 'note-6f',
    floor: 6,
    title: '老周最后的自白书 · 终章',
    dateStamp: '1999-11-24 05:12',
    author: '前任抄表员 · 老周',
    zone: 'main_corridor',
    x: 0.95,
    z: -16.9,
    shortLabel: '404 铁门前压着的染灰信纸',
    paragraphs: [
      '我走不出六楼了。表箱门内侧写着「老周已经签过名了」，可我是左手写字，那行歪扭红字是右手写的。',
      '那晚害死林老太的不是鬼，是 03 户偷电起火、02 户杂物堵梯、01 户隔猫眼见死不救，还有我老周收了两条烟瞒报隐患。',
      '小陈，带着这些台账和异常记录登上 7F 天台核对总表吧。等天亮了，把真相交到供电所和派出所——替我，也替四〇四，把这笔账真正结清。',
    ],
    marginNote: '红笔批注：携线索登顶 7F 核对总表，即可揭开「404 结案」真结局。',
    relatedAnomalyId: 8,
  },
];

export function getStoryNoteForFloor(floorNumber: number): StoryNoteSpec | null {
  return STORY_NOTES.find((n) => n.floor === floorNumber) ?? null;
}

export interface ResidentDoorAnchor {
  unitSuffix: '01' | '02' | '03' | '04' | '05' | '06' | '07' | '404';
  zone: FloorZoneId;
  /** Standing point directly in front of the door */
  x: number;
  z: number;
}

/**
 * Interactive proximity anchors for all 7 resident iron doors + Door 404.
 * Unit numbers adapt to the current floor (e.g., 101..107 on 1F, 301..307 on 3F),
 * while Door 404 remains eternally "404".
 */
export const RESIDENT_DOOR_ANCHORS: readonly ResidentDoorAnchor[] = [
  { unitSuffix: '01', zone: 'west_wing', x: -4.4, z: -1.85 },
  { unitSuffix: '02', zone: 'west_wing', x: -8.0, z: -5.05 },
  { unitSuffix: '03', zone: 'east_stairwell', x: 4.2, z: -1.95 },
  { unitSuffix: '04', zone: 'nw_laundry_wing', x: -4.6, z: -11.25 },
  { unitSuffix: '05', zone: 'nw_laundry_wing', x: -8.4, z: -15.25 },
  { unitSuffix: '06', zone: 'ne_meter_wing', x: 8.4, z: -9.35 },
  { unitSuffix: '07', zone: 'ne_meter_wing', x: 5.0, z: -14.65 },
  { unitSuffix: '404', zone: 'main_corridor', x: 0.0, z: -18.25 },
];

export function formatDoorLabel(
  unitSuffix: ResidentDoorAnchor['unitSuffix'],
  floorNumber: number
): string {
  if (unitSuffix === '404') return '404 室';
  return `${floorNumber}${unitSuffix} 户`;
}
