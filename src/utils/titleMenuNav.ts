/**
 * 标题页菜单结构与键盘焦点流转（纯函数，零 DOM / 零 React 依赖，便于单测）。
 * ------------------------------------------------------------------
 * 标题页把「主行动 + 次级入口」收进一个 nav，方向键在菜单项之间移动焦点，
 * Tab / Shift+Tab 仍走浏览器原生顺序；页脚工具条不参与方向键环绕。
 */

export type MenuNavKey =
  | 'ArrowDown'
  | 'ArrowUp'
  | 'ArrowLeft'
  | 'ArrowRight'
  | 'Home'
  | 'End';

export type TitleMenuItemId =
  | 'tutorial'
  | 'continue'
  | 'start'
  | 'ue5'
  | 'multiplayer'
  | 'archive'
  | 'settings'
  | 'quit';

export interface TitleMenuItem {
  readonly id: TitleMenuItemId;
  readonly label: string;
  /** 列表第 1 项：默认大号高亮主项 + 红色 ▸ 指示符 + 默认 Enter/Space 焦点项。 */
  readonly isPrimary: boolean;
  readonly testId?:
    | 'start-tutorial-btn'
    | 'continue-checkpoint-btn'
    | 'open-ue5-edition-btn'
    | 'open-multiplayer-btn';
  /** 仅「开始巡楼」挂载 `data-start="true"`，兼容自动化探针。 */
  readonly dataStart?: boolean;
  /** 点击后立刻切离标题页（用于阻止标题页首击 BGM 误闪播）。 */
  readonly navStart?: boolean;
  /** 弱化样式（如桌面端「退出游戏」）。 */
  readonly subtle?: boolean;
}

export interface BuildTitleMenuItemsInput {
  /**
   * 首次进游戏 / 尚未完成 6F 序章新手教程时为 true（持久化在 `xingfuli404.prologue.v2`）。
   * 只要未完成教程（含跨版本更新），「新手教程」始终排在「开始巡楼」最上方成为第 1 主项；
   * 完成后（`showTutorial === false`）彻底隐藏。
   */
  showTutorial?: boolean;
  /** 已保存的楼层检查点（1–7）；有效时展示「继续巡楼 · XF」。 */
  checkpointFloor?: number | null;
  /** 是否在独立桌面端运行（为 true 时在末尾展示「退出游戏」）。 */
  isDesktop?: boolean;
  /** 调用方是否传入了继续巡楼回调（默认 true，便于纯单测只传 checkpointFloor）。 */
  hasContinueHandler?: boolean;
  /** 调用方是否传入了联机模式回调（默认 false，保持既有单机菜单顺序与断言不变）。 */
  hasMultiplayerHandler?: boolean;
  /** 桌面端提供 UE 5.9 运行时桥接时展示「虚幻 5 次世代版」入口（默认 false，保持网页端与既有单测不变）。 */
  hasUe5Handler?: boolean;
  /** 调用方是否传入了退出游戏回调（默认 true，便于纯单测只传 isDesktop）。 */
  hasQuitHandler?: boolean;
}

const FORWARD_KEYS: readonly string[] = ['ArrowDown', 'ArrowRight'];
const BACKWARD_KEYS: readonly string[] = ['ArrowUp', 'ArrowLeft'];

function isValidCheckpointFloor(floor: number | null | undefined): floor is number {
  return typeof floor === 'number' && Number.isFinite(floor) && floor >= 1;
}

/**
 * 按三段显示规则构造极简主菜单项列表（总项数 3–6 项）：
 * 1. `showTutorial === true`：「新手教程」（`start-tutorial-btn`）强制排第 1 位并成为高亮主项；
 * 2. `showTutorial === false`：「新手教程」彻底消失，由「继续巡楼 · XF」（有存档时）或「开始巡楼」排第 1 位；
 * 3. 「开始巡楼」始终保留且带 `dataStart: true`，与「新手教程」彻底分离。
 */
export function buildTitleMenuItems(
  input: BuildTitleMenuItemsInput
): readonly TitleMenuItem[] {
  const showTutorial = Boolean(input.showTutorial);
  const hasContinue =
    isValidCheckpointFloor(input.checkpointFloor) && input.hasContinueHandler !== false;
  const showQuit = Boolean(input.isDesktop) && input.hasQuitHandler !== false;

  const items: TitleMenuItem[] = [];

  if (showTutorial) {
    items.push({
      id: 'tutorial',
      label: '新手教程',
      isPrimary: true,
      testId: 'start-tutorial-btn',
      navStart: true,
    });
  }

  if (hasContinue) {
    items.push({
      id: 'continue',
      label: `继续巡楼 · ${Math.floor(input.checkpointFloor as number)}F`,
      isPrimary: !showTutorial,
      testId: 'continue-checkpoint-btn',
      navStart: true,
    });
  }

  items.push({
    id: 'start',
    label: '开始巡楼',
    isPrimary: !showTutorial && !hasContinue,
    dataStart: true,
  });

  if (input.hasUe5Handler === true) {
    items.push({
      id: 'ue5',
      label: '虚幻 5 次世代版',
      isPrimary: false,
      testId: 'open-ue5-edition-btn',
    });
  }

  if (input.hasMultiplayerHandler === true) {
    items.push({
      id: 'multiplayer',
      label: '联机模式 · 百鬼夜签',
      isPrimary: false,
      testId: 'open-multiplayer-btn',
      navStart: true,
    });
  }

  items.push({
    id: 'archive',
    label: '异常档案',
    isPrimary: false,
  });

  items.push({
    id: 'settings',
    label: '系统设置',
    isPrimary: false,
  });

  if (showQuit) {
    items.push({
      id: 'quit',
      label: '退出游戏',
      isPrimary: false,
      subtle: true,
    });
  }

  return items;
}

/**
 * 老玩家（已完成 6F 新手教程）在首页「开始巡楼」右侧展示克制的复训板块，
 * 确保想回头重温操作/机制的玩家随时都能再次进入新手教程；未完成教程的玩家保持在最上方主项。
 */
export function shouldShowVeteranTutorialPanel(input: {
  showTutorial?: boolean;
  webDownloadOnly?: boolean;
  hasTutorialHandler?: boolean;
}): boolean {
  return !input.webDownloadOnly && !input.showTutorial && input.hasTutorialHandler !== false;
}

/**
 * 标题页「重温开场电影」克制入口开关：非公网纯下载页且提供了回放回调时显示，
 * 允许任何时候重播 1999 电影级开场而不挤占主菜单 3–6 项结构。
 */
export function shouldShowOpeningReplayEntry(input: {
  webDownloadOnly?: boolean;
  hasReplayOpeningHandler?: boolean;
}): boolean {
  return !input.webDownloadOnly && input.hasReplayOpeningHandler === true;
}

/**
 * 解析当前标题页的默认 Enter / Space 主行动 ID（恒与 `buildTitleMenuItems` 第 1 项一致）。
 */
export function resolvePrimaryTitleAction(
  input: BuildTitleMenuItemsInput
): 'tutorial' | 'continue' | 'start' {
  const first = buildTitleMenuItems(input)[0];
  if (first?.id === 'tutorial' || first?.id === 'continue') {
    return first.id;
  }
  return 'start';
}

/**
 * 计算下一个应聚焦的菜单下标。
 * @param current 当前聚焦项下标；null / 越界表示焦点尚未落在菜单项上。
 * @param total   菜单项总数。
 * @param key     键盘按键名。
 * @returns 下一个下标；非导航键或空菜单返回 null（调用方不拦截默认行为）。
 */
export function nextMenuFocusIndex(
  current: number | null,
  total: number,
  key: string
): number | null {
  if (!Number.isInteger(total) || total <= 0) return null;

  const validCurrent =
    current !== null && Number.isInteger(current) && current >= 0 && current < total
      ? current
      : null;

  if (key === 'Home') return 0;
  if (key === 'End') return total - 1;

  if (FORWARD_KEYS.includes(key)) {
    if (validCurrent === null) return 0;
    return (validCurrent + 1) % total;
  }

  if (BACKWARD_KEYS.includes(key)) {
    if (validCurrent === null) return total - 1;
    return (validCurrent - 1 + total) % total;
  }

  return null;
}
