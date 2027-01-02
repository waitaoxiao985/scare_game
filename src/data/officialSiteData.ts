/**
 * 《幸福里 404：夜间抄表守则》官方公网媒体资产与世界观档案数据模块
 * 纯 TypeScript 数据层（零 React / 零 Three.js / 零 DOM 依赖）
 * 所有静态路径使用相对路径 `./assets/site/...`，适配 Vite `base: './'` 与 GitHub Pages 子路径部署。
 */

export interface ImageMediaAsset {
  readonly id: string;
  readonly src: string;
  readonly width: number;
  readonly height: number;
  readonly alt: string;
}

export interface VideoMediaAsset {
  readonly id: string;
  readonly src: string;
  readonly poster: string;
  readonly width: number;
  readonly height: number;
  readonly durationSec: number;
  readonly hasAudio: boolean;
  readonly label: string;
}

export interface AudioMediaAsset {
  readonly id: string;
  readonly src: string;
  readonly durationSec: number;
  readonly loop: boolean;
  readonly label: string;
}

export interface SiteMediaManifest {
  readonly images: {
    readonly heroPoster: ImageMediaAsset;
    readonly corridor1fLumen: ImageMediaAsset;
    readonly corridor1fSilhouette: ImageMediaAsset;
    readonly corridor6f404: ImageMediaAsset;
    readonly parlor101: ImageMediaAsset;
    readonly meterBoxCloseup: ImageMediaAsset;
    readonly tapeDeskInsert: ImageMediaAsset;
    readonly case02BeanMill: ImageMediaAsset;
  };
  readonly videos: {
    readonly heroCinema: VideoMediaAsset;
    readonly reelPreview: VideoMediaAsset;
  };
  readonly audio: {
    readonly ambientRain: AudioMediaAsset;
    readonly sfxFlashlightClick: AudioMediaAsset;
    readonly sfxTapeInsert: AudioMediaAsset;
    readonly sfxStampShutter: AudioMediaAsset;
    readonly sfxMeterArc: AudioMediaAsset;
  };
}

export type CinemaActId =
  | 'act-1-rain-gate'
  | 'act-2-patrol-rules'
  | 'act-3-stub-044'
  | 'act-4-tape-desk'
  | 'act-5-darkroom-gallery'
  | 'act-6-client-dispatch';

export interface CinemaAct {
  readonly id: CinemaActId;
  readonly roman: string;
  readonly code: string;
  readonly title: string;
  readonly subtitle: string;
  readonly timecode: string;
  readonly logline: string;
  readonly backdropSrc: string;
  readonly anchor: string;
}

export interface OpeningReelBeat {
  readonly index: number;
  readonly startSec: number;
  readonly endSec: number;
  readonly dateCode: string;
  readonly title: string;
  readonly speaker: string | null;
  readonly subtitle: string;
}

export type TapeStatus = 'playable' | 'sealed';

export interface TapeArchiveItem {
  readonly code: string;
  readonly id: string;
  readonly status: TapeStatus;
  readonly statusLabel: string;
  readonly labelTitle: string;
  readonly floorTag: string;
  readonly shelfSubLabel: string;
  readonly recordTime: string;
  readonly meterFocus: string;
  readonly summary: string;
  readonly fieldNote: string;
  readonly previewImage: string;
  readonly previewVideo?: string;
}

export type RuleAnnotationTone = 'blue' | 'red';

export interface PatrolRuleItem {
  readonly id: number;
  readonly tag: string;
  readonly title: string;
  readonly body: string;
  readonly actionHint: string;
  readonly annotationAuthor: string;
  readonly annotationTone: RuleAnnotationTone;
  readonly handwrittenNote: string;
  readonly sceneImage: string;
  readonly sceneCaption: string;
}

export interface StubFieldRow {
  readonly label: string;
  readonly value: string;
  readonly anomaly?: boolean;
}

export interface Stub044Dossier {
  readonly docNo: string;
  readonly issuer: string;
  readonly issueDate: string;
  readonly roomNo: string;
  readonly frontTitle: string;
  readonly frontSubtitle: string;
  readonly meterModel: string;
  readonly frontFields: readonly StubFieldRow[];
  readonly carbonTraceNote: string;
  readonly backTitle: string;
  readonly backDate: string;
  readonly backFields: readonly StubFieldRow[];
  readonly backMarginNote: string;
  readonly keyTagFront: readonly [string, string];
  readonly keyTagBack: readonly [string, string];
  readonly keyRegistryNote: string;
  readonly signAction: {
    readonly key: 'E';
    readonly label: string;
    readonly stampText: string;
    readonly outcomeTitle: string;
    readonly outcomeBody: string;
  };
  readonly rejectAction: {
    readonly key: 'Q';
    readonly label: string;
    readonly stampText: string;
    readonly outcomeTitle: string;
    readonly outcomeBody: string;
  };
}

export type GalleryAspectPreset = 'wide' | 'feature' | 'standard';

export interface GalleryFrameItem {
  readonly id: string;
  readonly frameCode: string;
  readonly title: string;
  readonly location: string;
  readonly timecode: string;
  readonly caption: string;
  readonly src: string;
  readonly width: number;
  readonly height: number;
  readonly aspect: GalleryAspectPreset;
}

export interface CharacterDossierItem {
  readonly id: string;
  readonly name: string;
  readonly role: string;
  readonly badge: string;
  readonly record: string;
}

export interface SystemSpecRow {
  readonly label: string;
  readonly value: string;
  readonly note?: string;
}

export interface ControlHighlight {
  readonly keycap: string;
  readonly label: string;
  readonly detail: string;
}

export interface SystemSpecsArchive {
  readonly engineLabel: string;
  readonly platformLabel: string;
  readonly archiveNote: string;
  readonly requirements: readonly SystemSpecRow[];
  readonly installNotes: readonly string[];
  readonly controls: readonly ControlHighlight[];
}

export interface SiteMetaArchive {
  readonly title: string;
  readonly subtitle: string;
  readonly docNo: string;
  readonly issuer: string;
  readonly patrolStartTime: string;
  readonly patrolDeadline: string;
  readonly buildingName: string;
  readonly coreRule: string;
  readonly logline: string;
  readonly briefing: string;
  readonly notice: string;
}

export const SITE_META: SiteMetaArchive = {
  title: '幸福里 404',
  subtitle: '夜间抄表守则',
  docNo: '供南字第 044 号',
  issuer: '城南供电所 · 一九九九年十一月铅印本',
  patrolStartTime: '1999-11-27 00:05',
  patrolDeadline: '05:55 交班前',
  buildingName: '幸福里 4 号楼',
  coreRule: '楼是认纸的',
  logline: '照着木夹板上写的做，别自己拿主意。',
  briefing:
    '一九九九年十一月二十七日零点零五分，供电所临时抄表员陈默接替失联三日的师傅老周，拎着铁壳手电与木夹板走进封闭待拆的幸福里 4 号楼。楼里住户早于中元节后迁空，各层电表却仍在走字；天亮交班前，你得把每一户的底数、签名与四〇四室的旧账核清。',
  notice: '纸上签过谁的名字，楼就留谁。只签正常的表。',
};

export const SITE_MEDIA: SiteMediaManifest = {
  images: {
    heroPoster: {
      id: 'hero-poster',
      src: './assets/site/hero-poster.webp',
      width: 1600,
      height: 900,
      alt: '1999 年雨夜中的幸福里 4 号楼，陈默手持抄表夹板站在楼前，四楼红窗映出人影',
    },
    corridor1fLumen: {
      id: 'corridor-1f-lumen',
      src: './assets/site/corridor-1f-lumen.webp',
      width: 1600,
      height: 900,
      alt: '幸福里 4 号楼一楼长廊实景，左侧传达室红木门与右侧绿色铁皮电表箱',
    },
    corridor1fSilhouette: {
      id: 'corridor-1f-silhouette',
      src: './assets/site/corridor-1f-silhouette.webp',
      width: 1280,
      height: 720,
      alt: '铁壳手电照亮一楼潮湿水磨石走廊，尽头铁窗前立着红裙人影',
    },
    corridor6f404: {
      id: 'corridor-6f-404',
      src: './assets/site/corridor-6f-404.webp',
      width: 1280,
      height: 720,
      alt: '六楼 404 室走廊实景，红漆公用电话、绿色铁栅门、旧布鞋与远处立着的人影',
    },
    parlor101: {
      id: 'parlor-101-1999',
      src: './assets/site/parlor-101-1999.webp',
      width: 1280,
      height: 720,
      alt: '一〇一里屋陈设，木五斗柜上的黑白电视、墙上黑白相框与旧式缝纫机',
    },
    meterBoxCloseup: {
      id: 'meter-box-closeup',
      src: './assets/site/meter-box-closeup.webp',
      width: 1280,
      height: 720,
      alt: '斑驳绿铁皮电表箱特写，高压危险警示牌旁亮着微弱红灯',
    },
    tapeDeskInsert: {
      id: 'tape-desk-insert',
      src: './assets/site/tape-desk-insert.webp',
      width: 1600,
      height: 900,
      alt: '暗室选带桌，绿罩台灯与黑白监视器前陈列着 00 至 07 号实录录像带，01 号带正滑入录像机',
    },
    case02BeanMill: {
      id: 'case02-bean-mill',
      src: './assets/site/case02-bean-mill.webp',
      width: 1600,
      height: 900,
      alt: '二楼二〇三豆腐坊实景，切断分闸后仍在空转的旧磨豆机',
    },
  },
  videos: {
    heroCinema: {
      id: 'hero-cinema',
      src: './assets/site/hero-cinema.mp4',
      poster: './assets/site/hero-poster.webp',
      width: 1280,
      height: 720,
      durationSec: 9.08,
      hasAudio: false,
      label: '幸福里 4 号楼夜巡实景循环影像',
    },
    reelPreview: {
      id: 'reel-preview',
      src: './assets/site/reel-preview.mp4',
      poster: './assets/site/corridor-6f-404.webp',
      width: 1280,
      height: 720,
      durationSec: 26,
      hasAudio: true,
      label: '1999 档案启封 · 实机开场短片（含原声）',
    },
  },
  audio: {
    ambientRain: {
      id: 'ambient-rain',
      src: './assets/site/ambient-rain.mp3',
      durationSec: 24,
      loop: true,
      label: '1999 雨夜院落走廊环境音',
    },
    sfxFlashlightClick: {
      id: 'sfx-flashlight-click',
      src: './assets/site/sfx-flashlight-click.mp3',
      durationSec: 0.17,
      loop: false,
      label: '铁壳手电按键微响',
    },
    sfxTapeInsert: {
      id: 'sfx-tape-insert',
      src: './assets/site/sfx-tape-insert.mp3',
      durationSec: 1.6,
      loop: false,
      label: '录像带入机咬合声',
    },
    sfxStampShutter: {
      id: 'sfx-stamp-shutter',
      src: './assets/site/sfx-stamp-shutter.mp3',
      durationSec: 0.76,
      loop: false,
      label: '核验落章与快门机械声',
    },
    sfxMeterArc: {
      id: 'sfx-meter-arc',
      src: './assets/site/sfx-meter-arc.mp3',
      durationSec: 0.73,
      loop: false,
      label: '异常电表短促电弧声',
    },
  },
};

export const CINEMA_ACTS: readonly CinemaAct[] = [
  {
    id: 'act-1-rain-gate',
    roman: 'I',
    code: 'ACT 01',
    title: '雨夜楼门',
    subtitle: '一九九九年十一月廿七日 · 零点零五分',
    timecode: '00:05:00',
    logline: '雨没停，整栋待拆楼早搬空了，唯有四楼那扇窗还透着暗红。',
    backdropSrc: SITE_MEDIA.images.heroPoster.src,
    anchor: '#act-rain-gate',
  },
  {
    id: 'act-2-patrol-rules',
    roman: 'II',
    code: 'ACT 02',
    title: '夜间抄表守则',
    subtitle: '城南供电所铅印六条 · 附老周手写批注',
    timecode: '00:40:12',
    logline: '先看铝盘上的黑道，再看底数与经办栏。不要替别人把名字补上。',
    backdropSrc: SITE_MEDIA.images.corridor1fLumen.src,
    anchor: '#act-patrol-rules',
  },
  {
    id: 'act-3-stub-044',
    roman: 'III',
    code: 'ACT 03',
    title: '供南字第 044 号',
    subtitle: '八月遇难的人，十一月亲自来销了户',
    timecode: '01:18:44',
    logline: '翻过复写纸底联，对照六月三十日的报修回单与十一月二十四日的代领记录。',
    backdropSrc: SITE_MEDIA.images.meterBoxCloseup.src,
    anchor: '#act-stub-044',
  },
  {
    id: 'act-4-tape-desk',
    roman: 'IV',
    code: 'ACT 04',
    title: '暗室选带桌',
    subtitle: 'CH-04 录像带档案 · 实装三盘与五盘封存带',
    timecode: '02:05:00',
    logline: '推进一盘旧带，电视雪花散开，回到老周失联那夜、一楼六室或二楼豆腐坊。',
    backdropSrc: SITE_MEDIA.images.tapeDeskInsert.src,
    anchor: '#act-tape-desk',
  },
  {
    id: 'act-5-darkroom-gallery',
    roman: 'V',
    code: 'ACT 05',
    title: '暗房取证底片',
    subtitle: '幸福里 4 号楼实景帧档',
    timecode: '03:30:09',
    logline: '潮湿水磨石、剥落墙裙、缝纫机、红漆公用电话与仍在空转的磨豆机。',
    backdropSrc: SITE_MEDIA.images.corridor6f404.src,
    anchor: '#act-darkroom-gallery',
  },
  {
    id: 'act-6-client-dispatch',
    roman: 'VI',
    code: 'ACT 06',
    title: '领单入楼',
    subtitle: 'Windows 64-bit 独立客户端 · 供南字第 044 号卷宗',
    timecode: '05:55:00',
    logline: '下载安装客户端后默认先进入启动器，由启动器自动下载并更新游戏本体，天亮前把账查完。',
    backdropSrc: SITE_MEDIA.images.corridor1fSilhouette.src,
    anchor: '#act-client-dispatch',
  },
];

export const OPENING_REEL_BEATS: readonly OpeningReelBeat[] = [
  {
    index: 0,
    startSec: 0,
    endSec: 6.5,
    dateCode: '1999 年 8 月',
    title: '遇难者登记',
    speaker: null,
    subtitle: '幸福里四号楼 · 火灾遇难者登记 · 八月 · 四〇四室 · 林素秋',
  },
  {
    index: 1,
    startSec: 6.5,
    endSec: 13,
    dateCode: '1999-11-27 00:05',
    title: '顶班来电',
    speaker: '何所长（对讲机）',
    subtitle: '「小陈，天亮前把四〇四销了。你转正那张表，我签好了。」',
  },
  {
    index: 2,
    startSec: 13,
    endSec: 20,
    dateCode: '1999-11-26',
    title: '销户申请',
    speaker: null,
    subtitle: '城南供电所 · 销户申请 · 十一月二十六日 · 申请人亲签 · 林素秋',
  },
  {
    index: 3,
    startSec: 20,
    endSec: 26,
    dateCode: '供南字第 044 号',
    title: '档案启封',
    speaker: null,
    subtitle: '幸福里 404 · 夜间抄表守则',
  },
];

export const TAPE_ARCHIVE: readonly TapeArchiveItem[] = [
  {
    code: '00',
    id: 'tape-00-prologue',
    status: 'playable',
    statusLabel: '可放映 · 实装',
    labelTitle: '00 · 序章 6F',
    floorTag: '六楼四〇四回廊',
    shelfSubLabel: '老周 11.24 失联实录',
    recordTime: '1999.11.24 00:05',
    meterFocus: '四〇四室 DD862 电表 · 上期 0404.3 / 本期 0404.0',
    summary:
      '十一月二十四日夜，老周替徒弟陈默来顶这趟班。推开六楼过道，红漆公用电话旁贴着交接单，四〇四室的销户存根上却已经写好了老周的名字。',
    fieldNote: '老周是左手写字的。谁先替他把勾打在了纸上？',
    previewImage: SITE_MEDIA.images.corridor6f404.src,
    previewVideo: SITE_MEDIA.videos.reelPreview.src,
  },
  {
    code: '01',
    id: 'tape-01-floor1',
    status: 'playable',
    statusLabel: '可放映 · 实装',
    labelTitle: '01 · 一楼六室',
    floorTag: '一字筒子主长廊',
    shelfSubLabel: '101 里屋 · 102 杂物间 · 传达室',
    recordTime: '1999.11.27 00:05',
    meterFocus: '四户电表核验 · 停电叩门核户 · 躲避巡廊',
    summary:
      '陈默接过木夹板后的第一层巡查。一〇一里屋留着同号存根，何所长在对讲机里催着再描一遍名字；值班室桌角压着老周的第一页泛黄台账，而走廊尽头已有脚步靠近。',
    fieldNote: '正常表按 E 签字，倒转、疾转或已有签名按 Q 拒签；戏腔响起时别抬头，进衣柜屏息。',
    previewImage: SITE_MEDIA.images.corridor1fLumen.src,
    previewVideo: SITE_MEDIA.videos.reelPreview.src,
  },
  {
    code: '02',
    id: 'tape-02-tofu-mill',
    status: 'playable',
    statusLabel: '可放映 · 实装',
    labelTitle: '02 · 二楼豆腐坊',
    floorTag: '错落多环老筒子',
    shelfSubLabel: '二〇三磨豆机 · 私接支路 · 六月三十日底联',
    recordTime: '1999.11.27 01:10',
    meterFocus: '双钥匙 · 五块电表 · 切断 203 分闸与隔离私接线',
    summary:
      '何所长口头嘱咐把二〇三的账直接并到三〇三。取钥匙进后厨拉下分闸，屋里的灯全灭了，机身编号 8706–044 的磨豆机却还在响。翻出六月三十日底联，才能退掉这张错单。',
    fieldNote: '独立卷宗，每次选带从头查账，不覆写一楼巡查进度。',
    previewImage: SITE_MEDIA.images.case02BeanMill.src,
  },
  {
    code: '03',
    id: 'tape-03-floor3',
    status: 'sealed',
    statusLabel: '红封条封存',
    labelTitle: '03 · 三楼四合天井',
    floorTag: '四合天井围廊',
    shelfSubLabel: '整层拉闸 · 三〇三压豆腐户底联',
    recordTime: '1999.11.27 01:55',
    meterFocus: '两联装订孔对齐 · 门楣指示灯核户',
    summary:
      '整层黑灯，只有三〇三门楣亮着一点红。上联写着「转三〇三」，下联写着「同上」，两户的账互相指着，谁也没交过磨豆机的电费。',
    fieldNote: '档案室暂封，待前序底联归档后启封。',
    previewImage: SITE_MEDIA.images.meterBoxCloseup.src,
  },
  {
    code: '04',
    id: 'tape-04-floor4',
    status: 'sealed',
    statusLabel: '红封条封存',
    labelTitle: '04 · 四楼中元折返',
    floorTag: '双环套 S 形迷宫',
    shelfSubLabel: '火情调查底稿 · 旧报修签收联',
    recordTime: '1999.11.27 02:40',
    meterFocus: '老周亲笔拒办签名对照 · 竖井起火记录',
    summary:
      '拐角堆着没人认领的煤与纸箱。对照火调底稿与林素秋旧年换灯泡的申请回单，能看清哪几笔是老周自己推的，哪一笔是别人仿的字。',
    fieldNote: '档案室暂封。',
    previewImage: SITE_MEDIA.images.parlor101.src,
  },
  {
    code: '05',
    id: 'tape-05-floor5',
    status: 'sealed',
    statusLabel: '红封条封存',
    labelTitle: '05 · 五楼中轴灵堂',
    floorTag: '中轴灵堂双翼廊',
    shelfSubLabel: '市京剧团旧节目单 · 黑章补充通知',
    recordTime: '1999.11.27 03:30',
    meterFocus: '十二个月手记电费账 · 识别伪造黑章通知',
    summary:
      '灵堂香案上压着包过炒瓜子的戏班旧节目单。翻到背面，林素秋早已把十二个月的电费算得一清二楚；墙上新贴的黑章补充通知却要求今夜补签。',
    fieldNote: '档案室暂封。',
    previewImage: SITE_MEDIA.images.corridor1fSilhouette.src,
  },
  {
    code: '06',
    id: 'tape-06-floor6',
    status: 'sealed',
    statusLabel: '红封条封存',
    labelTitle: '06 · 六楼八字双环',
    floorTag: '8 字双环 · 404 室',
    shelfSubLabel: '留宿间染灰信纸 · 老周终章自白',
    recordTime: '1999.11.27 04:04',
    meterFocus: '六页原件汇合 · 齐师傅与小蒋交接链',
    summary:
      '回到老周失联前的留宿间。八月二十七的齐师傅，十一月五日的小蒋，每回领夹板的都换了人，只有第 044 号存根从没换过号。',
    fieldNote: '档案室暂封。',
    previewImage: SITE_MEDIA.images.corridor6f404.src,
  },
  {
    code: '07',
    id: 'tape-07-rooftop',
    status: 'sealed',
    statusLabel: '红封条封存',
    labelTitle: '07 · 七楼雨夜天台',
    floorTag: '露天屋面与总表',
    shelfSubLabel: '总配电室 · 0404 号总表终审',
    recordTime: '1999.11.27 05:12',
    meterFocus: '七楼总表二次确认 · 三重结局分歧',
    summary:
      '没有天花板了，雨直接砸在水磨石屋面上。总配电室那把三个月没人拉的总闸前，决定是签下自己的名字顶班，还是携六页原件拒签结案。',
    fieldNote: '档案室暂封。',
    previewImage: SITE_MEDIA.images.heroPoster.src,
  },
];

export const PATROL_RULES_ARCHIVE: readonly PatrolRuleItem[] = [
  {
    id: 1,
    tag: '第一条',
    title: '常规作业',
    body: '逐箱核对本次示数、上期底数及经办栏。铝盘按箭头缓转，示数不低于底数，经办栏空白，方可按 E 签字。',
    actionHint: 'E 开箱核对 · E 签字确认',
    annotationAuthor: '老周（蓝笔）',
    annotationTone: 'blue',
    handwrittenNote: '小陈，先看盘上的黑道，再动笔。',
    sceneImage: SITE_MEDIA.images.corridor1fLumen.src,
    sceneCaption: '一楼值班室门外长廊 · 核对电表箱与墙面指示',
  },
  {
    id: 2,
    tag: '第二条',
    title: '退避原则',
    body: '凡铝盘逆行、疾转，本次示数小于底数，或经办栏已有签名者，均按 Q 拒签，留存原联。不得描摹、补签。',
    actionHint: 'Q 拒签留存原联 · 切勿补签',
    annotationAuthor: '老周（红笔）',
    annotationTone: 'red',
    handwrittenNote: '一张单子，犯不着签两遍。哪怕上头是你自己的名。',
    sceneImage: SITE_MEDIA.images.meterBoxCloseup.src,
    sceneCaption: '绿铁皮电表箱 · 铝盘异常与红灯告警',
  },
  {
    id: 3,
    tag: '第三条',
    title: '红灯屏息',
    body: '红灯即停。按 F 关手电，原地站定。准予复行后，按空格键跺脚一次。',
    actionHint: 'F 熄灯站定 · 复行后 Space 跺脚',
    annotationAuthor: '老周（红笔）',
    annotationTone: 'red',
    handwrittenNote: '这条别逞能。站住就行。',
    sceneImage: SITE_MEDIA.images.corridor1fSilhouette.src,
    sceneCaption: '红光骤起时的走廊尽头 · 熄灯静立',
  },
  {
    id: 4,
    tag: '第四条',
    title: '非礼勿视',
    body: '戏曲时段须低头避让，或按 E 入柜。柜内禁用手电。按住空格键屏息，确认安全后再出柜。',
    actionHint: '低头避让 / E 入木衣柜 · 长按 Space 屏息',
    annotationAuthor: '老周（红笔）',
    annotationTone: 'red',
    handwrittenNote: '别抬头。她认脸。',
    sceneImage: SITE_MEDIA.images.corridor6f404.src,
    sceneCaption: '六楼 404 门前与旧木衣柜 · 避开视线',
  },
  {
    id: 5,
    tag: '第五条',
    title: '断电核验',
    body: '停电期间暂停抄表。请至门楣指示灯所在户，按 R 一次，叩门三下。核验后即离开。严禁逐户试敲。',
    actionHint: '认准门楣红灯 · R 叩门核户',
    annotationAuthor: '老周（红笔）',
    annotationTone: 'red',
    handwrittenNote: '认准那户再敲。别替人开门。',
    sceneImage: SITE_MEDIA.images.parlor101.src,
    sceneCaption: '断电后的 101 住户里屋 · 核验后即刻退出',
  },
  {
    id: 6,
    tag: '第六条',
    title: '防伪警示',
    body: '本守则仅此一份。另发之黑章《补充通知》一律作废。任何人不得以口头通知代替书面手续。',
    actionHint: '辨认红章公文 · 拒绝口头改单',
    annotationAuthor: '老周（红笔）',
    annotationTone: 'red',
    handwrittenNote: '哪怕是所长亲口嘱咐的。',
    sceneImage: SITE_MEDIA.images.case02BeanMill.src,
    sceneCaption: '二楼二〇三后厨 · 切断分闸后仍在运转的私接磨机',
  },
];

export const STUB_044_DOSSIER: Stub044Dossier = {
  docNo: '供南字第 044 号',
  issuer: '城南供电所',
  issueDate: '1999.11.24 / 11.27 复写联',
  roomNo: '四〇四室 · 林素秋',
  frontTitle: '销户抄表存根',
  frontSubtitle: '单相电度表核销联（请核对铝盘转向与底数后落章）',
  meterModel: 'DD862-4 · 220V 10(40)A',
  frontFields: [
    { label: '户号 / 户名', value: '4 号楼 404 室 · 林素秋' },
    { label: '上期底数', value: '0404.3 kWh' },
    { label: '本次示数', value: '0404.0 kWh（示数回退 · 铝盘逆行）', anomaly: true },
    { label: '销户申请日', value: '1999 年 11 月 26 日（住户八月已故）', anomaly: true },
    { label: '经办人栏', value: '老周（右手描摹字迹 · 已有签名）', anomaly: true },
  ],
  carbonTraceNote: '复写纸透墨显示：十一月二十四日与二十七日两笔签名落在了同一格。',
  backTitle: '幸福里四号楼 · 报修回单（底联背面）',
  backDate: '一九九九年六月三十日',
  backFields: [
    { label: '报修人', value: '四〇四 · 林素秋' },
    { label: '报修事项', value: '单人独居电费异常，疑楼下二〇三串户绕表' },
    { label: '处理结果', value: '已结清 · 经办人：周（手打歪勾）', anomaly: true },
    { label: '钥匙领用补记', value: '11 月 23 日领用人陈默 · 24 日代领人周' },
  ],
  backMarginNote: '「我报的是串户。谁说结清了？」——林素秋　/　「他没来上班。谁替他领的？」——周',
  keyTagFront: ['城南供电所', '044'],
  keyTagBack: ['领用人', '陈默'],
  keyRegistryNote: '同一枚第 044 号红牌钥匙，先后经过齐师傅、小蒋、老周，今晚牌背已经写上了陈默。',
  signAction: {
    key: 'E',
    label: '长按核销签字 (E)',
    stampText: '已销户 · 顶替',
    outcomeTitle: '违反第二条 · 名字已留在纸上',
    outcomeBody:
      '你顺着已有笔迹描下了自己的名字。电表箱玻璃罩内泛起焦灰，楼道声控灯应声转暗——楼认出了新经办人。',
  },
  rejectAction: {
    key: 'Q',
    label: '长按异常拒签 (Q)',
    stampText: '异常退单 · 存原件',
    outcomeTitle: '守住底联 · 原件归入木夹板',
    outcomeBody:
      '示数倒退、铝盘逆行且经办栏早被填过。你不肯描摹这一笔，将供南字第 044 号原联压进夹板，继续向楼上追查六月三十日的旧账。',
  },
};

export const GALLERY_FRAMES: readonly GalleryFrameItem[] = [
  {
    id: 'frame-01',
    frameCode: 'FRAME 01 / 08',
    title: '雨夜 4 号楼',
    location: '幸福里 4 号楼外院',
    timecode: '00:05:00',
    caption: '陈默背着工具袋站在雨里，抄表夹板夹着尚未签字的存根，四楼窗口亮着不合时宜的红光。',
    src: SITE_MEDIA.images.heroPoster.src,
    width: SITE_MEDIA.images.heroPoster.width,
    height: SITE_MEDIA.images.heroPoster.height,
    aspect: 'wide',
  },
  {
    id: 'frame-02',
    frameCode: 'FRAME 02 / 08',
    title: '一楼传达室与长廊',
    location: '1F 主过道 · 东侧',
    timecode: '00:14:22',
    caption: '泛潮墙皮上还留着红漆喷涂的门牌指向，右手边铁皮电表箱里的铝盘正缓慢转过黑线。',
    src: SITE_MEDIA.images.corridor1fLumen.src,
    width: SITE_MEDIA.images.corridor1fLumen.width,
    height: SITE_MEDIA.images.corridor1fLumen.height,
    aspect: 'feature',
  },
  {
    id: 'frame-03',
    frameCode: 'FRAME 03 / 08',
    title: '暗室选带桌',
    location: '值班暗室 · CH-04',
    timecode: '00:05:19',
    caption: '绿罩台灯照着八盘旧录像带。推进 00、01 或 02 号带，黑白监视器即刻切入对应夜班实录。',
    src: SITE_MEDIA.images.tapeDeskInsert.src,
    width: SITE_MEDIA.images.tapeDeskInsert.width,
    height: SITE_MEDIA.images.tapeDeskInsert.height,
    aspect: 'wide',
  },
  {
    id: 'frame-04',
    frameCode: 'FRAME 04 / 08',
    title: '六楼 404 门前',
    location: '6F 四〇四回廊',
    timecode: '04:04:00',
    caption: '剥落红砖上挂着老式红色公用电话，褪色春联贴在绿铁门框旁，湿冷的水磨石映出一双旧红布鞋。',
    src: SITE_MEDIA.images.corridor6f404.src,
    width: SITE_MEDIA.images.corridor6f404.width,
    height: SITE_MEDIA.images.corridor6f404.height,
    aspect: 'feature',
  },
  {
    id: 'frame-05',
    frameCode: 'FRAME 05 / 08',
    title: '一〇一里屋陈设',
    location: '1F 一〇一户',
    timecode: '00:31:08',
    caption: '五斗柜上的黑白电视、壁挂相框与旧缝纫机原封未动，仿佛住户只是临时出了趟远门。',
    src: SITE_MEDIA.images.parlor101.src,
    width: SITE_MEDIA.images.parlor101.width,
    height: SITE_MEDIA.images.parlor101.height,
    aspect: 'standard',
  },
  {
    id: 'frame-06',
    frameCode: 'FRAME 06 / 08',
    title: '高压电表箱',
    location: '1F 西侧表箱位',
    timecode: '00:46:50',
    caption: '停电时整层死寂，唯独应核验的那一户在铁箱玻璃后透出暗红微光。',
    src: SITE_MEDIA.images.meterBoxCloseup.src,
    width: SITE_MEDIA.images.meterBoxCloseup.width,
    height: SITE_MEDIA.images.meterBoxCloseup.height,
    aspect: 'standard',
  },
  {
    id: 'frame-07',
    frameCode: 'FRAME 07 / 08',
    title: '断闸后的磨豆机',
    location: '2F 二〇三豆腐坊',
    timecode: '01:28:15',
    caption: '02 号带核心证物：拉下二〇三分闸、全屋熄灯之后，8706–044 号磨机仍在空转不歇。',
    src: SITE_MEDIA.images.case02BeanMill.src,
    width: SITE_MEDIA.images.case02BeanMill.width,
    height: SITE_MEDIA.images.case02BeanMill.height,
    aspect: 'feature',
  },
  {
    id: 'frame-08',
    frameCode: 'FRAME 08 / 08',
    title: '铁窗前的背影',
    location: '1F 走廊尽头',
    timecode: '00:52:40',
    caption: '铁壳手电的余光扫过积水地面，窗外雨点急促，走廊深处那道身影正朝这边转过肩来。',
    src: SITE_MEDIA.images.corridor1fSilhouette.src,
    width: SITE_MEDIA.images.corridor1fSilhouette.width,
    height: SITE_MEDIA.images.corridor1fSilhouette.height,
    aspect: 'standard',
  },
];

export const CHARACTER_DOSSIER: readonly CharacterDossierItem[] = [
  {
    id: 'chen-mo',
    name: '陈默',
    role: '临时抄表员 · 本夜值班人',
    badge: '经办人',
    record: '跟老周学了两年抄表，尚未转正。十一月二十七日零点顶班入楼，却发现自己的名字已先一步出现在 044 号钥匙牌与抄表单上。',
  },
  {
    id: 'lao-zhou',
    name: '老周',
    role: '前任抄表员 · 陈默师傅',
    badge: '11.24 失联',
    record: '习惯左手写字。六月三十日收过豆腐坊两条烟，给三〇三打了个歪勾；十一月二十四日悄悄替徒弟顶班后没再走出四号楼。',
  },
  {
    id: 'director-he',
    name: '何所长',
    role: '城南供电所所长',
    badge: '对讲机来电',
    record: '拿转正审批表催促陈默天亮前办结四〇四销户，并口头要求把二〇三的账直接并到三〇三，反复叮嘱「照着描一遍就行」。',
  },
  {
    id: 'lin-suqiu',
    name: '林素秋',
    role: '市京剧团青衣 · 四〇四住户',
    badge: '八月遇难',
    record: '独居四〇四室，曾拿着缴费本四次找供电所理论串户电费。一九九九年中元节火灾中遇难，十一月二十六日却留下一份亲签销户申请。',
  },
  {
    id: 'xiao-jiang',
    name: '小蒋',
    role: '前夜班抄表员',
    badge: '11.05 领夹板',
    record: '在木夹板上留下蓝笔批注。十一月五日领走夹板后再未归队，所里对外说他回了老家，可当月伙食费至今没人来退。',
  },
  {
    id: 'master-qi',
    name: '齐师傅',
    role: '前任老抄表员',
    badge: '08.27 领夹板',
    record: '八月二十七日火灾善后后第一个接手第 044 号存根的人。领夹板的经办人换了一茬又一茬，存根编号始终停在 044。',
  },
];

export const SYSTEM_SPECS: SystemSpecsArchive = {
  engineLabel: 'Unreal Engine 5.9',
  platformLabel: 'Windows 10 / 11 64-bit 独立客户端',
  archiveNote: '运行安装程序后创建桌面「幸福里 404」图标，双击默认先打开官方启动器；启动器会自动下载校验 UE 5.9 游戏本体并保持游戏与启动器自动更新。',
  requirements: [
    { label: '操作系统', value: 'Windows 10 / 11（64 位）' },
    { label: '图形接口', value: 'DirectX 12' },
    {
      label: '推荐显卡',
      value: 'NVIDIA RTX 4060 或同级独立显卡（8 GB 显存）',
      note: '内置均衡 / 高清 / 极致画质档位，均衡与高清档适配主流独显稳定巡楼',
    },
    { label: '内存 / 磁盘', value: '16 GB RAM · 预留 4 GB 可用空间' },
    { label: '操作设备', value: '键盘 + 鼠标（建议佩戴耳机辨识门内回应与走廊方位）' },
    { label: '当前实装卷宗', value: '00 序章六楼 · 01 一楼六室 · 02 二楼豆腐坊（独立查账）' },
  ],
  installNotes: [
    '安装完成后双击桌面「幸福里 404」默认先打开官方启动器（而非直接跳进游戏），首次打开将自动拉取并校验 UE 5.9 游戏本体。',
    '后续版本发布后，打开启动器会自动检查并完成游戏本体（支持 HTTP 断点续传与 SHA-256 校验）与启动器（差量升级）的自动更新。',
    '本项目为个人独立开发作品，暂未购买商业代码签名；如 Windows SmartScreen 弹出提醒，点击「更多信息 → 仍要运行」即可。',
  ],
  controls: [
    { keycap: 'E / Q', label: '核验签字 / 异常拒签', detail: '开箱核对铝盘与底数，正常按 E 落笔，异常按 Q 留存原联' },
    { keycap: 'F', label: '铁壳手电开关', detail: '红灯亮起时立刻熄灯站定，避免暴露方位' },
    { keycap: 'Tab', label: '查阅木夹板', detail: '随时核对铅印六条守则、钥匙、台账页与核验进度' },
    { keycap: 'F2', label: '1999 千禧 CCD 滤镜', detail: '巡楼与主菜单随时一键切换写实雨夜与 1999 复古摄影机质感' },
    { keycap: 'C', label: '定格取证拍照', detail: '附带机械快门声，抓拍实景直接留存本地相册' },
    { keycap: 'X / V', label: '翻面检视线索', detail: '把 044 号钥匙红牌与台账翻到背面，核对隐蔽手写字迹' },
  ],
};
