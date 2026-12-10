/**
 * 标题页背景音乐与局内楼道底噪的纯状态决策（零 React / 零 Web Audio 依赖）。
 */

export type TitleAudioPhase = 'title' | 'intro' | 'playing' | 'paused' | 'gameover';

export interface TitleAudioSyncInput {
  phase: TitleAudioPhase;
  bootComplete: boolean;
  /** 用户是否已在本页发生过有效点击或按键交互（绕开浏览器自动播放限制）。 */
  hasUserGesture: boolean;
  /** 用户是否曾通过「环境音」开关主动关闭音频。 */
  titleAudioDismissed: boolean;
  /** 当前 UI 音频开关状态。 */
  audioOn: boolean;
  /** AudioContext 是否已经处于可播状态（例如从局内返回标题页）。 */
  contextUnlocked: boolean;
}

export interface TitleAudioPlan {
  /** 'start' = 淡入首页背景音乐；'stop' = 淡出首页背景音乐；'none' = 保持现状。 */
  titleBgmAction: 'start' | 'stop' | 'none';
  /** 是否同步更新 UI `audioOn`（null 表示保持原值）。 */
  nextAudioOn: boolean | null;
}

/** 根据当前页面阶段与用户手势状态，决定首页背景音乐的启停与按钮状态同步。 */
export function resolveTitleAudioSync(input: TitleAudioSyncInput): TitleAudioPlan {
  if (input.phase !== 'title') {
    return {
      titleBgmAction: 'stop',
      nextAudioOn: null,
    };
  }

  if (input.titleAudioDismissed) {
    return {
      titleBgmAction: 'stop',
      nextAudioOn: input.audioOn ? false : null,
    };
  }

  if (!input.bootComplete) {
    return {
      titleBgmAction: 'none',
      nextAudioOn: null,
    };
  }

  const canAutoStart = input.hasUserGesture || (input.audioOn && input.contextUnlocked);
  if (!canAutoStart) {
    return {
      titleBgmAction: 'none',
      nextAudioOn: null,
    };
  }

  return {
    titleBgmAction: 'start',
    nextAudioOn: true,
  };
}

/**
 * 判断一次标题页指针点击或按键是否应当触发「首次交互自动淡入首页音乐」。
 * - 显式点击「环境音 开/关」按钮本身时不抢占其 onClick 切换，避免先开后关。
 * - 直接点击「开始巡楼 / 继续巡楼 / 序章」或按回车/空格立即开局时不闪播标题音乐。
 */
export function shouldTriggerTitleGestureAudio(options: {
  isAudioToggleTarget: boolean;
  isStartActionTarget: boolean;
  key?: string;
  targetIsInteractiveControl?: boolean;
}): boolean {
  if (options.isAudioToggleTarget || options.isStartActionTarget) {
    return false;
  }
  if (
    (options.key === 'Enter' || options.key === ' ') &&
    !options.targetIsInteractiveControl
  ) {
    return false;
  }
  return true;
}
