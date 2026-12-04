/**
 * HUD 组件桶（barrel）
 * ------------------------------------------------------------------
 * 全部为 React.memo 组件，各自订阅自己需要的 store 切片或接收低频 props。
 * CorridorPreview 只负责布局与低频结构状态。
 */

export { HudHeartbeatMeter } from './HudHeartbeatMeter';
export {
  HudHeartbeatVignette,
  type HudHeartbeatVignetteProps,
} from './HudHeartbeatVignette';
export { HudBatteryGauge } from './HudBatteryGauge';
export { HudFloorClock, type HudFloorClockProps } from './HudFloorClock';
export { HudObjectivesStrip, type HudObjectivesStripProps } from './HudObjectivesStrip';
export {
  HudInteractionDock,
  type HudInteractionDockProps,
} from './HudInteractionDock';
export { HudTutorialCard, type HudTutorialCardProps } from './HudTutorialCard';
export { HudAlertBanners, type HudAlertBannersProps } from './HudAlertBanners';
export {
  HudAtmosphereOverlays,
  type HudAtmosphereOverlaysProps,
} from './HudAtmosphereOverlays';
export { HudWalkieTalkie, type HudWalkieTalkieProps } from './HudWalkieTalkie';
export {
  HudWardrobeStealth,
  type HudWardrobeStealthProps,
} from './HudWardrobeStealth';
export {
  HudWaypointBeacon,
  type HudWaypointBeaconProps,
  type WaypointBeaconTarget,
} from './HudWaypointBeacon';
export {
  HudCrosshair,
  CrosshairGlyph,
  type CrosshairGlyphProps,
  type HudCrosshairProps,
} from './HudCrosshair';
