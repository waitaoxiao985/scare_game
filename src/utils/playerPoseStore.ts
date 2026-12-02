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
  pitch: number;
  fov: number;
}

const DEFAULT_POSE: PlayerPose = { x: 0, z: 5.45, yaw: 0, moving: false, pitch: 0, fov: 68 };

const pose: PlayerPose = { ...DEFAULT_POSE };

export function setPlayerPose(
  x: number,
  z: number,
  yaw: number,
  moving: boolean,
  pitch = 0,
  fov = 68
): void {
  pose.x = x;
  pose.z = z;
  pose.yaw = yaw;
  pose.moving = moving;
  pose.pitch = pitch;
  pose.fov = fov;
}

export function getPlayerPose(): PlayerPose {
  return pose;
}

export function resetPlayerPose(): void {
  pose.x = DEFAULT_POSE.x;
  pose.z = DEFAULT_POSE.z;
  pose.yaw = DEFAULT_POSE.yaw;
  pose.moving = DEFAULT_POSE.moving;
  pose.pitch = DEFAULT_POSE.pitch;
  pose.fov = DEFAULT_POSE.fov;
}
