/**
 * Bundler-resolved cover artwork URLs.
 * Using `new URL(..., import.meta.url)` keeps the reference relative to the emitted
 * JS chunk, so GitHub Pages sub-path deploys work, while staying inert under Node
 * (unit tests) where no image loader is registered.
 */
const coverCorridor404 = new URL(
  '../assets/images/cover_corridor_404_1795850100305.jpg',
  import.meta.url
).href;
const coverMeterBox = new URL(
  '../assets/images/cover_meter_box_1795850104481.jpg',
  import.meta.url
).href;
const coverPosterStairwell = new URL(
  '../assets/images/cover_poster_stairwell_1795850104296.jpg',
  import.meta.url
).href;
const originalTitleRef = new URL(
  '../assets/images/original_title_ref.png',
  import.meta.url
).href;

export type CoverPresetId = 'corridor' | 'meterbox' | 'poster';
export type LightingMoodId = 'amber' | 'crimson' | 'blackout';
export type FramingMode = 'title' | 'capsule' | 'poster';

export interface CoverPreset {
  id: CoverPresetId;
  name: string;
  shortLabel: string;
  aspect: '16:9' | '3:4';
  imageUrl: string;
  alt: string;
  tagline: string;
  focalNote: string;
  recommendedMood: LightingMoodId;
  defaultFraming: FramingMode;
  /** Normalized focal point (0..1) where the corridor lamp or meter LED sits */
  lampOrigin: { x: number; y: number };
}

export interface LightingMood {
  id: LightingMoodId;
  label: string;
  summary: string;
  accentHex: string;
  tintRgba: string;
  lampGlowRgba: string;
  brightness: number;
  contrast: number;
  saturate: number;
  hueRotate: number;
}

export interface RuleEntry {
  id: number;
  tag: string;
  title: string;
  body: string;
  keys: string;
  handwrittenNote?: {
    color: 'red' | 'blue';
    text: string;
  };
}

export interface AnomalyEntry {
  id: number;
  key: string;
  name: string;
  klass: 'N' | 'A' | 'B' | 'C';
  danger: boolean;
  desc: string;
  note: string;
  hint: string;
}

export interface CritiquePoint {
  area: string;
  before: string;
  after: string;
}

export const GAME_META = {
  title: '幸福里 404',
  subtitle: '夜间抄表守则',
  englishSub: 'XINGFU LI 404',
  edition: '城南供电所 · 一九九九年十一月铅印本',
  docNo: '供南字第 044 号',
  stampDate: '1999-11-27 00:00',
  logline: '照着木夹板上写的做，别自己拿主意。',
  warning: '本楼于一九九九年八月中元节后封闭待拆。夜间作业，务必遵守铅印守则。',
  repoUrl: 'https://github.com/waitaoxiao985/scare_game',
};

export const ORIGINAL_COVER_REF = originalTitleRef;

export const COVER_PRESETS: CoverPreset[] = [
  {
    id: 'corridor',
    name: '方案一 · 404 门廊惊魂',
    shortLabel: '404 门廊',
    aspect: '16:9',
    imageUrl: coverCorridor404,
    alt: '1999年老筒子楼墨绿墙裙走廊，电表箱与404室虚掩铁门前摆放一双红绣花鞋',
    tagline: '墨绿墙裙、老式电表箱、虚掩铁门与门前红绣花鞋',
    focalNote: '左侧 38% 深阴影负空间承载片名与按钮，右侧直视走廊纵深与红鞋视觉钩子。',
    recommendedMood: 'amber',
    defaultFraming: 'title',
    lampOrigin: { x: 0.745, y: 0.145 },
  },
  {
    id: 'meterbox',
    name: '方案二 · 电表箱电弧',
    shortLabel: '电表惊魂',
    aspect: '16:9',
    imageUrl: coverMeterBox,
    alt: '黑暗楼道中铁壳手电照亮敞开的集中电表箱，红灯与电火花后方门缝伸出苍白鬼手',
    tagline: '铁壳手电直照敞开电表箱，门缝后悄然扣框的苍白手指',
    focalNote: '强第一人称临场感，适合作为 Steam 商店页主视觉或高张力游戏封面。',
    recommendedMood: 'blackout',
    defaultFraming: 'title',
    lampOrigin: { x: 0.76, y: 0.37 },
  },
  {
    id: 'poster',
    name: '方案三 · 折返楼梯海报',
    shortLabel: '竖版海报',
    aspect: '3:4',
    imageUrl: coverPosterStairwell,
    alt: '1999年水泥折返楼梯与锈蚀绿铁扶手，上方红橙声控灯照亮虚掩房门与门前绣花鞋',
    tagline: '3:4 竖版宣传海报与 Itch.io / Steam 库封面构图',
    focalNote: '顶部 35% 深暗混凝土负空间突出片名匾额，阶梯引导视线直落门前红鞋。',
    recommendedMood: 'crimson',
    defaultFraming: 'poster',
    lampOrigin: { x: 0.53, y: 0.29 },
  },
];

export const LIGHTING_MOODS: LightingMood[] = [
  {
    id: 'amber',
    label: '昏黄声控灯',
    summary: '常规 1999 钨丝灯色温，怀旧压抑',
    accentHex: '#e2b857',
    tintRgba: 'rgba(20, 16, 6, 0.16)',
    lampGlowRgba: 'rgba(232, 174, 72, 0.26)',
    brightness: 1.0,
    contrast: 1.06,
    saturate: 0.96,
    hueRotate: 0,
  },
  {
    id: 'crimson',
    label: '血红禁忌',
    summary: '第三条红灯屏息触发时的暗红压迫',
    accentHex: '#d94136',
    tintRgba: 'rgba(98, 12, 10, 0.34)',
    lampGlowRgba: 'rgba(218, 44, 34, 0.36)',
    brightness: 0.88,
    contrast: 1.18,
    saturate: 1.12,
    hueRotate: -10,
  },
  {
    id: 'blackout',
    label: '拉闸停电',
    summary: '第五条停电核验，仅靠铁壳手电探路',
    accentHex: '#7ec88b',
    tintRgba: 'rgba(2, 6, 5, 0.58)',
    lampGlowRgba: 'rgba(184, 52, 42, 0.22)',
    brightness: 0.62,
    contrast: 1.24,
    saturate: 0.72,
    hueRotate: 8,
  },
];

export const RULES: RuleEntry[] = [
  {
    id: 1,
    tag: '第一条',
    title: '常规作业',
    body: '每到一层，须先巡视四户门廊，再开启走廊中央集中电表箱核对读数。四块电表铝盘均应缓慢正转，读数与本所台账相符者，方可于记录单签字画勾，由走廊尽头上行楼梯前往上一层。未签字者，不得上楼；亦不得无故下楼。',
    keys: 'E 开箱 / E 签字 / 走上行楼梯',
    handwrittenNote: {
      color: 'blue',
      text: '老周注：铝盘慢转才是活电，别只看数字不看盘。',
    },
  },
  {
    id: 2,
    tag: '第二条',
    title: '退避原则',
    body: '凡见门联转白、福字渗血、门前凭空多出红绣花鞋、猫眼有人反窥、门缝虚掩有物扣框，或开箱后电表疯转、倒转、迸溅火花者，一律严禁签字（切勿再按 E）。立即原路转身，由下行楼梯退避。记住：签字即认账，认账即留人。',
    keys: '不签字（切勿再按 E）/ 走下行楼梯',
    handwrittenNote: {
      color: 'red',
      text: '老周红笔：签字即认账，认账即留人！',
    },
  },
  {
    id: 3,
    tag: '第三条',
    title: '红灯屏息',
    body: '楼道声控灯正常为昏黄。若头顶灯光无端转为暗红，即刻关闭手电，双脚站定，屏息不动，直至红光自行熄灭。红光熄灭后，用力跺脚震亮黄灯，方可继续抄表。红光之下，光即是眼，动即是名。',
    keys: 'F 关手电 / 站定不动 / Space 跺脚',
  },
  {
    id: 4,
    tag: '第四条',
    title: '非礼勿视',
    body: '若闻走廊有沙沙戏曲声自远而近，说明四〇四住户正在巡廊。即刻低头，视线压至地面，盯死脚下水磨石地砖，严禁回头看身后。不必抄表，不必签字，贴墙径直走上上行楼梯。她只在抬头的人脸上认人。',
    keys: '压低视线 / 不回头 / 走上行楼梯',
    handwrittenNote: {
      color: 'red',
      text: '老周红笔：别听她唱什么，看地砖！',
    },
  },
  {
    id: 5,
    tag: '第五条',
    title: '断电核验',
    body: '若整层骤然停电、跺脚亦不能震亮声控灯，须以手电照看电表箱，找出唯一仍亮红色指示灯之户号，亲至该户防盗门前，礼貌敲门三下。听见门内咳嗽应答后，即刻转身下楼。切勿抄表，切勿签字。敲错门者，等同于替她点了别人的名。',
    keys: 'E 开箱认户号 / R 敲门 / 走下行楼梯',
  },
  {
    id: 6,
    tag: '第六条',
    title: '防伪警示',
    body: '本所仅下发此铅印守则一份，别无补充。凡墙上另贴盖黑色方印之红纸《补充通知》，无论言辞如何恳切，皆属幻觉伪造，切勿照办；识破后不签字，直接下楼即可。黑章不是公章，是回执。',
    keys: '不照办 / 不签字 / 走下行楼梯',
  },
];

export const ANOMALIES: AnomalyEntry[] = [
  {
    id: 1,
    key: 'normal',
    name: '正常层',
    klass: 'N',
    danger: false,
    desc: '春联鲜红，猫眼暗淡，公告栏是本所的白纸通知，四块电表缓慢正转。一切如常。',
    note: '越是如常，越要开箱核对。不看表就签字，等于替别人应名。',
    hint: '开箱 → 签字 → 走上行楼梯',
  },
  {
    id: 2,
    key: 'white_couplet',
    name: '白事挽联',
    klass: 'A',
    danger: true,
    desc: '四〇四户的红春联变成惨白纸黑字挽联，门心「福」字化作「奠」字轮廓并渗出血痕。',
    note: '红事换白事，是这栋楼在替谁发丧。',
    hint: '严禁签字，走下行楼梯退避',
  },
  {
    id: 3,
    key: 'peephole',
    name: '猫眼反窥',
    klass: 'A',
    danger: true,
    desc: '黄铜猫眼变成惨白眼白与黑瞳孔，随你的步伐死死转动，门内传来指甲抓门声。',
    note: '那晚她拍门求救，〇一户就是这样隔着猫眼看的。',
    hint: '严禁签字，走下行楼梯退避',
  },
  {
    id: 4,
    key: 'ghost_hands',
    name: '404 门缝鬼手',
    klass: 'A',
    danger: true,
    desc: '焊死的四〇四双层门虚掩十二厘米黑缝，八根青灰色手指从门内死死扣住铁门框。',
    note: '别靠近一米之内，她会砸门。',
    hint: '远离门缝，不签字下楼',
  },
  {
    id: 5,
    key: 'burned_poster',
    name: '宣传画烧焦人脸',
    klass: 'A',
    danger: true,
    desc: '电表箱旁「安全用电模范家庭」宣传画上，一家三口五官烧成焦黑空洞斜视着你。',
    note: '画上那家人早搬走了。盯着你的不是画。',
    hint: '严禁签字，走下行楼梯退避',
  },
  {
    id: 6,
    key: 'bloody_handprints',
    name: '鬼打墙血手印',
    klass: 'A',
    danger: true,
    desc: '墨绿墙裙上多出一排排焦黑手印，墙面红色楼层喷漆异变为扭曲的「444F」。',
    note: '别去数墙上一共有几个手印。',
    hint: '严禁签字，走下行楼梯退避',
  },
  {
    id: 7,
    key: 'meter_arc',
    name: '偷电狂转电弧',
    klass: 'B',
    danger: true,
    desc: '拉开电表箱瞬间，〇三户铝盘疯转，读数跳成 0404.4，迸溅蓝白像素电火花。',
    note: '〇三户私改电表偷电，就是这箱起的火。',
    hint: '开箱可见，切勿签字，立即下楼',
  },
  {
    id: 8,
    key: 'meter_reverse',
    name: '阴间倒转渗灰',
    klass: 'B',
    danger: true,
    desc: '玻璃罩内布满烧焦纸灰，铝盘逆时针倒转。箱门内侧留字：「老周已经签过名了」。',
    note: '老周是左手写字，这行字是右手写的。',
    hint: '切勿签字，走下行楼梯退避',
  },
  {
    id: 9,
    key: 'fake_notice',
    name: '黑印假通知',
    klass: 'C',
    danger: true,
    desc: '公告栏贴出崭新红纸《补充通知》，落款盖着一枚黑色方印，要求你违背铅印守则。',
    note: '本所公章是红的，黑章是回执——收讫，不退。',
    hint: '识破不照办，不签字下楼',
  },
  {
    id: 10,
    key: 'red_light',
    name: '血色声控灯',
    klass: 'C',
    danger: true,
    desc: '头顶白炽灯骤然爆成暗红血光，墙面浮现模糊长影。',
    note: '红光之下，光即是眼，动即是名。',
    hint: 'F 关手电屏息 5 秒 → 灯灭后 Space 跺脚',
  },
  {
    id: 11,
    key: 'opera_radio',
    name: '夜半旦角戏腔',
    klass: 'C',
    danger: true,
    desc: '走廊响起失真收音机京剧青衣唱腔，身后传来碎步声，地砖掠过暗红戏服裙摆。',
    note: '低头看地砖，绝不回头，走到楼上就散了。',
    hint: '低头不回头，直接走上行楼梯',
  },
  {
    id: 12,
    key: 'blackout_knock',
    name: '拉闸停电敲门',
    klass: 'C',
    danger: true,
    desc: '整层死寂全黑，声控灯彻底熄灭，唯有电表箱内一户仍亮着红灯。',
    note: '找到红灯户号敲门三下，听见咳嗽就走。',
    hint: 'E 查户号 → R 敲门三下 → 走下行楼梯',
  },
  {
    id: 13,
    key: 'red_shoes',
    name: '回煞绣花鞋',
    klass: 'A',
    danger: true,
    desc: '四〇四门垫上凭空出现一双红缎绣花鞋；回头再看时，鞋尖已悄无声息朝向了你。',
    note: '鞋尖冲门内是回屋，鞋尖冲你是留客。',
    hint: '别等它走过来，转身下楼',
  },
];

export const COVER_CRITIQUE: CritiquePoint[] = [
  {
    area: '视觉重心与构图',
    before: '深黑径向遮罩几乎吞没全部 3D 场景，封面沦为纯黑底文字页面，缺乏恐怖视觉钩子。',
    after: '采用左暗右明 4:6 负空间构图，右侧直接呈现墨绿墙裙、电表箱、血红声控灯与门前红绣花鞋。',
  },
  {
    area: '片名牌匾与辨识度',
    before: '普通宋体居中字加微弱红色外发光，上方堆叠「● REC //」伪机械框，像临时调试页。',
    after: '定制 1999 老式搪瓷楼牌 + 朱砂「供南字044」方印 SVG 标题锁合，中式民俗辨识度瞬间拉满。',
  },
  {
    area: '信息密度与氛围留白',
    before: '封面堆砌 6 行背景长文、虚线警告框、3 行按键说明和 F9 调试提示，削弱恐怖悬念。',
    after: '仅保留一句钩子台词与 3 枚主交互入口，6 条守则收进可翻阅木夹板，底部单行静默操作提示。',
  },
  {
    area: '动态临场感',
    before: '静态网页叠加层，打开瞬间没有声控灯呼吸、尘埃光柱或手电互动反馈。',
    after: '叠加实时 Bayer 像素颗粒、鼠标手电微光、浮尘与声控灯偶发频闪，按 F 开关手电、Space 跺脚即可试玩。',
  },
];
