/**
 * 玩家位姿广播（Player Pose Store）
 * ------------------------------------------------------------------
 * 渲染循环每帧写入，HUD 小地图用 rAF 直接读取并改 DOM 属性，
 * 完全绕过 React 重渲染——避免 60fps 的 setState 拖垮 HUD。
 */

export interface PlayerPose {
  x: number;
  z: number;
  yaw: number;
  /** 玩家是否处于移动状态（用于小地图脉冲） */
  moving: boolean;
}

const DEFAULT_POSE: PlayerPose = { x: 0, z: 5.45, yaw: 0, moving: false };

let pose: PlayerPose = { ...DEFAULT_POSE };

export function setPlayerPose(x: number, z: number, yaw: number, moving: boolean): void {
  pose = { x, z, yaw, moving };
}

export function getPlayerPose(): PlayerPose {
  return pose;
}

export function resetPlayerPose(): void {
  pose = { ...DEFAULT_POSE };
}
