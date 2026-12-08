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
 *
 * 文风是写实人物体：老周先可恨，后有愧。前三页写出他的怯懦与刻薄
 * （收两条烟心安理得、嫌四〇四的老太婆烦），后三页才一点点认账。
 * 六页合起来还原中元节火灾的真相与供电所的代签，并在 7F 决定结局：
 * 标记全楼总表且六页带出楼 → 真结局《404 结案》。
 *
 * 落点房间与 buildingLayouts 的 storyNoteCell 一致，shortLabel 按真实房间写。
 */
export const STORY_NOTES: readonly StoryNoteSpec[] = [
  {
    id: 'note-1f',
    floor: 1,
    title: '老周的台账页 · 其一',
    dateStamp: '1999-11-24 00:40',
    author: '前任抄表员 · 老周',
    zone: 'foyer',
    x: 1.72,
    z: 3.15,
    shortLabel: '值班室桌上的泛黄台账页',
    paragraphs: [
      '小陈，你迟早会摸到这间屋。所里租的，放台账，我一九八二年进所就在这张桌上喝茶。左边抽屉里有半条红塔山，你拿去抽，别让何所长看见。',
      '那烟是三〇三的男人六月三十号塞给我的。他家铝盘转得发飘，我一眼就看出线有问题。他把我拉进厨房，两条烟往我怀里一塞，说周师傅，豆腐坊不容易。我说行。回到这张桌子前，我在台账上给他打了个勾。',
      '说实话，那会儿我没觉得这是什么事。这栋楼我抄了十七年，哪家偷电哪家不偷，我心里一本账，从来只当是人情。四〇四那个老太婆倒是不偷电，就是烦，回回追着我问这个月用了几度，收音机开得震天响，一句一句往楼道里钻。我连她家的表都懒得细看。',
      '现在每点着一根烟，手都在抖。上楼以后记住：表盘比人诚实。铝盘慢转才是活电；疯转、倒转、落满纸灰的，一个字都别签。签了，就是替六月那个勾再画一回押。',
      '还有件事我到今天也没想通：楼封了三个月，电一直没断。问何所长，他说拆的时候一块儿停。',
    ],
    marginNote: '红笔批注：只签正常的表。',
  },
  {
    id: 'note-2f',
    floor: 2,
    title: '老周的皱纸便条 · 其二',
    dateStamp: '1999-11-24 01:10',
    author: '前任抄表员 · 老周',
    zone: 'west_wing',
    x: -7.9,
    z: -3.25,
    shortLabel: '二〇三灶台边压着的皱纸',
    paragraphs: [
      '你脚下这间是二〇三的厨房。灶台上那口大锅，磨了一夏天豆子。墙上那根烧黑的铜线看见没有？从表前头接的，电打这儿走，不打表上走。二〇三和三〇三是兄弟俩，一家接一根，豆腐坊的电费一年到头比一户人家还少。',
      '中元节那晚下大雨。烟是从这条竖井里的旧表箱先冒出来的——线在墙里烧了两个月，那晚烧穿了，火顺着竖井往上跑，到六楼才炸开。火调报告写"线路老化"。老化个屁。那根线六月三十号就在我眼皮底下。',
      '开箱听见蓝白电弧响，按 Q 标记异常，拒签。这一步我六月没做。我做了，四〇四的老太太现在还在听她的戏。',
      '对了，夹板上的蓝字不是我写的。我拿到它的时候那些字就在上头，笔画很年轻，一看就是刚出校门的孩子。十一月五号进去过一个姓蒋的，所里说他辞职回老家了。我问他老家在哪儿，没人答得上来。',
    ],
    marginNote: '红笔批注：见疯转 0404.4，按 Q 拒签。线是热的，别碰。',
    relatedAnomalyId: 7,
  },
  {
    id: 'note-3f',
    floor: 3,
    title: '断电巡查记录残片 · 其三',
    dateStamp: '1999-11-24 01:55',
    author: '前任抄表员 · 老周',
    zone: 'east_stairwell',
    x: 5.2,
    z: -1.65,
    shortLabel: '三〇三方桌上的残页',
    paragraphs: [
      '我就坐在三〇三的方桌边上写这个。这家人的电早停了，表上却还剩一点红灯，红得像香头。整层拉闸的时候别慌，打手电开箱，找那盏红灯，记下户号。',
      '红灯亮的那户，是那晚关着门没应声的人家。去敲三下。门里会咳两声，很苍老，像是憋了很久才敢咳出来。那不是住户，住户八月就搬空了。那是这栋楼让你听一遍——那晚她在每一扇门外，就是这么咳的。她拍了多少扇门，我现在一扇一扇都数得出来。',
      '听完就走。别应声，别开门，别问她是谁。十月那回我在这层应了一声"有人吗"，门里的咳嗽就停了，换成拍门，拍到天亮。',
      '敲错门，等于替她点了别人的名。',
    ],
    marginNote: '红笔批注：红灯户号 → [R] 敲门三下 → 听见咳嗽就走。别开。',
    relatedAnomalyId: 12,
  },
  {
    id: 'note-4f',
    floor: 4,
    title: '中元节火情调查底稿 · 其四',
    dateStamp: '1999-11-24 02:40',
    author: '前任抄表员 · 老周',
    zone: 'nw_laundry_wing',
    x: -8.25,
    z: -13.6,
    shortLabel: '煤堆旁压着的牛皮纸',
    paragraphs: [
      '四〇四只有一间屋子，可它的门每层都有。你从一楼走到这儿，门牌一直是四〇四——门跟着她走。',
      '那晚她跑出来的时候没穿鞋。红彩鞋整整齐齐摆在门垫上，鞋尖朝外。烟从三楼往上灌，四〇二堆在拐角的煤和纸箱把下楼的道堵死了；她拍四〇一的门，里头在烧纸，门没开。她只能往上跑。',
      '走廊灯转暗红的时候，那不是电的毛病，是那晚火光映在楼道顶上的颜色。关手电，站死，等红光自己灭。红光里别跑——你在红光里跑，她就当你也是那晚跑掉的邻居。',
      '火调报告我想办法抄了一份。起火部位：六〇三室外竖井。起火原因：线路老化。再加一句"四〇四住户使用老旧电器，加重线路负荷"。一句结论，把死人写成了帮凶。她那台红灯牌，是剧团退下来的时候送的，她擦得比脸还干净。',
      '前年腊月她追到楼下值班室，问我能不能帮她把楼道的灯换个亮些的，说她眼神不好，晚上看不清台阶。我说不归我管，就把门带上了。',
    ],
    marginNote: '红笔批注：红灯——关灯、站定，灭灯后跺脚。她跑过四层，你别陪她跑。',
    relatedAnomalyId: 10,
  },
  {
    id: 'note-5f',
    floor: 5,
    title: '戏班旧节目单背面 · 其五',
    dateStamp: '1999-11-24 03:30',
    author: '前任抄表员 · 老周',
    zone: 'ne_meter_wing',
    x: 8.15,
    z: -10.8,
    shortLabel: '灵堂香案上的节目单',
    paragraphs: [
      '林素秋，市京剧团唱青衣的，楼里人都叫她林老板。老头子走得早，儿子在南方，起先一年回来一趟，后来几年没回来，信也没有。她一个人守着四〇四，那台红灯牌从早开到晚，唱得最多的是《锁麟囊》——春秋亭外风雨暴。楼里的孩子都跟她学过身段，她教一遍，自己先笑场。',
      '这间灵堂是五楼两个老太太偷偷回来布置的，第二天就叫拆迁办清了。可你看香炉，香灰是新的。别去数纸钱。',
      '走廊里响起戏腔，别抬头，别回头，盯死脚下的地砖。她不是冲你来的。她在找一张脸，一张隔着猫眼看她的脸。你低着头，她就认不出你。上一回我在这层回了头，门垫上那双红彩鞋的鞋尖正对着我。',
      '她给过我一把炒瓜子，用旧节目单包着，说周师傅，抄表辛苦。我嫌她手上有烟味——她不抽烟，那是别人家的烟往她屋里钻。我把瓜子搁在值班室窗台上，没吃。',
      '她跑到了六楼。再往上是天台。天台的门锁着，钥匙在七楼总配电室里。差一道门。',
    ],
    marginNote: '红笔批注：戏腔——低头盯地砖，绝不回头。来不及上楼，就按 [E] 进衣柜。',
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
    shortLabel: '留宿间床头压着的染灰信纸',
    paragraphs: [
      '我走不出六楼了。不是腿的事。表箱门里侧写着「老周已经签过名了」，右手字，我是左手。我想起来了：二十三号下午，何所长桌上那张销户单的存根，户号 0404，抄表员老周，签好了，日期二十三。他让我签，我没签。他替我签了。',
      '楼是认纸的。纸上写了谁签过，它就留谁，不管字是谁的手写出来的。八月二十七进去断电的齐师傅、五号进去的小蒋，纸上都"签过"。你口袋里那张销户单，抄表员一栏填的是谁，你自己看。',
      '我欠她的，都在这几页里了：二〇三、三〇三的铜线，四〇二的煤，四〇一没开的门，六〇一那只猫眼，窗台上那把没吃的瓜子，还有我这个勾。害死她的没有鬼。',
      '别签。七楼总配电室里有一块倒着走字的总表，读数 0404.0。标记它，别签。何所长会在对讲机里让你签，他怎么说你都别签。然后带着这几页下楼，天亮了交到派出所。替我把六月三十号那个勾划掉。',
      '有人敲门。三下。我没开。',
    ],
    marginNote: '红笔批注：七楼总表——标记，别签字。',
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
  /** Optional wall cardinal on which a sealed non-enterable resident iron door is mounted */
  wall?: 'N' | 'S' | 'E' | 'W';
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
