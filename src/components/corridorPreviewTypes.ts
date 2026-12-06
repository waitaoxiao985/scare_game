/**
 * @module corridorPreviewTypes
 * Shared state, transition, and death-summary interfaces for `CorridorPreview`.
 */

import type { FloorTheme } from '../scene/floorTheme';
import type { DoorTransitionCause } from '../utils/corridorUrlParams';

export type { DoorTransitionCause };

/** Live stairwell curtain state; `progress` is streamed in by the 3D engine during the build. */
export interface FloorCurtainState {
  targetFloor: number;
  theme: FloorTheme;
  clockString: string;
  topologyTitle: string;
  progress: { percent: number; label: string };
}

export type DeathCause = 'cardiac_arrest' | 'ghost_caught' | 'wardrobe_breach' | 'rule_violation';

/** 死亡演出模式：full＝鬼脸急推+花屏+白闪；flash＝reduced-motion 简化白闪。 */
export type DeathFxMode = 'full' | 'flash';

export interface DeathFxRuntime {
  cause: DeathCause;
  mode: DeathFxMode;
  startedAt: number;
}

export type DoorTransitionMode = 'full' | 'reduced';

export interface DoorTransitionRuntime {
  cause: DoorTransitionCause;
  mode: DoorTransitionMode;
  startedAt: number;
}

export interface CardiacArrestSummary {
  elapsedSec: number;
  metersChecked: number;
  totalMeters: number;
  peakBpm: number;
  encounters: number;
  zoneName: string;
  cause?: DeathCause;
  /** 死因细节（例如违规签字的那块异常电表名），结算框可展示 */
  detail?: string;
}
