/**
 * 标题页菜单的键盘焦点流转（纯函数，便于单测）。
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

const FORWARD_KEYS: readonly string[] = ['ArrowDown', 'ArrowRight'];
const BACKWARD_KEYS: readonly string[] = ['ArrowUp', 'ArrowLeft'];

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
