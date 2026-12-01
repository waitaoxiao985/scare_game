import type { EndingKind } from '../utils/archiveStore';

export type EndingTone = 'gold' | 'blue' | 'dark';

export interface EndingCopy {
  badge: string;
  title: string;
  tone: EndingTone;
  /** n = 本周目带出楼的老周笔记页数 */
  paragraphs: (thisRunNoteCount: number) => string[];
  /** 需要单独强调的一句（隐藏结局里那行新的红字） */
  emphasis?: string;
}

/**
 * 三结局文案（写实人物体）。
 * - normal：标记了总表但没带齐六页，或没走到最后 →「侥幸下班」
 * - true：标记总表 + 六页全带出楼 →「404 结案」
 * - hidden：在全楼总表上签了字 →「顶替」
 */
export const ENDING_COPY: Readonly<Record<EndingKind, EndingCopy>> = {
  true: {
    badge: 'TRUE ENDING · CASE 404 CLOSED',
    title: '404 结案',
    tone: 'gold',
    paragraphs: () => [
      '你把那块倒着走了三个月的总表标成异常，一个字没签，揣着六页纸走出单元门。天刚好亮。',
      '派出所的人是上午到的。火调重新立了案：不是线路老化，是二〇三、三〇三绕过电表的那根铜线，在墙里烧了两个月。结论里"四〇四住户使用老旧电器"那一句，被划掉了。',
      '六楼四〇四的门是从里面打开的。老周还有气。出来的时候，他手上多了一副铐子——六月三十号那个勾，和销户单上那笔代签，一样都跑不掉。他没辩解，只问了一句：那个勾，划掉了吗？',
      '何所长停职，销户单上的字迹送去了鉴定。豆腐坊关了门。齐师傅和小蒋，没能出来。',
      '结案那天，局里来人把四号楼的总闸拉了。四〇四的表停了。',
      '开春拆楼，施工队在六楼通往天台的楼梯口捡到一双红彩鞋，鞋尖朝着上面。这一次，没人把它摆回去。',
    ],
  },
  normal: {
    badge: 'NORMAL ENDING · 06:00',
    title: '侥幸下班',
    tone: 'blue',
    paragraphs: (n) => [
      '七层楼的表都核完了。全楼总表你标了异常，一个字没签，天亮前走下了那栋楼。',
      n > 0
        ? `你手里只有 ${n} 页纸，拼不出六月三十号那个勾。能替老周说清楚的另外几页，散在楼里，跟着碎砖一起运走了。`
        : '你一页纸都没带出来。能替老周说清楚的那六页，散在楼里，跟着碎砖一起运走了。',
      '三天后，所里的台账上写着：幸福里四号楼，销户完毕。抄表员一栏，是你的名字。',
      '你不记得自己签过。',
      '从那以后，每到午夜你都睡不着。总有人在敲门。三下。',
    ],
  },
  hidden: {
    badge: 'HIDDEN ENDING · 轮到你了',
    title: '顶替',
    tone: 'dark',
    emphasis: '「别签。不管是谁让你签。」',
    paragraphs: () => [
      '笔尖落下去。整栋楼的表同时停了一秒，然后从一楼到七楼，一块一块，倒着转了起来。',
      '天亮了。何所长在供电所门口的台阶上捡到夹板。夹板回来了。',
      '夹板上多了一层新的红字。字很年轻：',
      '他把夹板掸了掸灰，交给下一个来顶班的临时工。',
      '「照着上面写的做，别自己拿主意。」',
    ],
  },
};

export const NORMAL_ENDING_HINT =
  '线索提示：本周目收齐六页老周笔记，并在天台把「四〇四 · 全楼总表」标记为异常（切勿签字），即可揭开真结局《404 结案》。';

/** 各结局在结算弹窗里的配色（Tailwind 类名） */
export const ENDING_TONE_CLASS: Readonly<
  Record<EndingTone, { shell: string; badge: string; title: string; body: string; stats: string; primary: string }>
> = {
  gold: {
    shell: 'border-[#e2b857]/80 bg-[#100d07]',
    badge: 'text-[#e2b857]',
    title: 'text-[#fbf1d4]',
    body: 'text-[#d9cbb0]',
    stats: 'border-[#6e5a31]/50 text-[#b8a784]',
    primary: 'border-[#e2b857] bg-[#4a3714] text-[#fff6dc] hover:bg-[#664c1c]',
  },
  blue: {
    shell: 'border-[#8fb4d2]/70 bg-[#080d12]',
    badge: 'text-[#8fb4d2]',
    title: 'text-[#eaf2f8]',
    body: 'text-[#a9bcc9]',
    stats: 'border-[#3d5566]/50 text-[#8fa3b0]',
    primary: 'border-[#8fb4d2] bg-[#1d3345] text-[#eaf4fb] hover:bg-[#28475e]',
  },
  dark: {
    shell: 'border-[#a8271f]/75 bg-[#0d0404]',
    badge: 'text-[#ef5a4f]',
    title: 'text-[#ffe3dd]',
    body: 'text-[#d6b3ad]',
    stats: 'border-[#7d241f]/55 text-[#b8908a]',
    primary: 'border-[#ef4a3f] bg-[#a31d17] text-[#fff4f0] hover:bg-[#c2261f]',
  },
};

/** 结算前的一句 toast */
export function getEndingToast(kind: EndingKind): string {
  switch (kind) {
    case 'true':
      return '总表标了异常，六页纸都在口袋里。你走出了幸福里 4 号楼——404，结案。';
    case 'hidden':
      return '笔尖落下。整栋楼的表，同时停了一秒。';
    default:
      return '全楼总表核对完毕。天快亮了——你活着走出了幸福里 4 号楼。';
  }
}
