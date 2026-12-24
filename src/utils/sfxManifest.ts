/**
 * @module sfxManifest
 * 局内真实音效样本清单（Dept 4 — UI / HUD 与音频体验）。
 *
 * 零 DOM / 零 React / 零 Three.js 纯 TS，可在 `node:test` 下直接运行。
 * 全部 43 个音效一律来自 `public/audio/sfx/<id>.ogg`（37 个逐页核验的 CC0 1.0 真实录音
 * 物理/机械/电子拟音 + 6 个 Flow Music 中式民俗/氛围核心样本），
 * 运行时通过 `fetch` → `decodeAudioData` 播放，严禁任何手写波形 / 白噪音合成。
 */

export type SfxAssetId =
  | 'corridor_hum_loop'
  | 'door_transition_bed'
  | 'flashlight_click'
  | 'stomp_heavy'
  | 'footstep_concrete'
  | 'footstep_damp'
  | 'footstep_creak'
  | 'stair_ascend'
  | 'paper_flip'
  | 'sign_check'
  | 'red_pen_scratch'
  | 'battery_pickup'
  | 'low_battery_warn'
  | 'battery_depleted'
  | 'key_pickup'
  | 'unlock_padlock'
  | 'breaker_throw'
  | 'rule_violation_buzz'
  | 'walkie_squelch'
  | 'knock_wood'
  | 'door_creak'
  | 'fire_door_hinge'
  | 'door_latch_clunk'
  | 'locked_iron_rattle'
  | 'locked_wood_rattle'
  | 'door_thud_behind'
  | 'scratch_behind_door'
  | 'deadbolt_click'
  | 'wardrobe_toggle'
  | 'ghost_whisper'
  | 'wardrobe_sniff'
  | 'cough_behind_door'
  | 'radio_cutoff'
  | 'horror_sub_impact'
  | 'opera_shriek_stinger'
  | 'heartbeat_lub'
  | 'heartbeat_dub'
  | 'cardiac_flatline'
  | 'meter_arc_jolt'
  | 'vcr_insert'
  | 'vcr_eject'
  | 'vcr_wrap_case'
  | 'vcr_rewind';

/** 全部 43 个音效资产 ID（顺序即清单顺序）。 */
export const ALL_SFX_ASSET_IDS: readonly SfxAssetId[] = [
  'corridor_hum_loop',
  'door_transition_bed',
  'flashlight_click',
  'stomp_heavy',
  'footstep_concrete',
  'footstep_damp',
  'footstep_creak',
  'stair_ascend',
  'paper_flip',
  'sign_check',
  'red_pen_scratch',
  'battery_pickup',
  'low_battery_warn',
  'battery_depleted',
  'key_pickup',
  'unlock_padlock',
  'breaker_throw',
  'rule_violation_buzz',
  'walkie_squelch',
  'knock_wood',
  'door_creak',
  'fire_door_hinge',
  'door_latch_clunk',
  'locked_iron_rattle',
  'locked_wood_rattle',
  'door_thud_behind',
  'scratch_behind_door',
  'deadbolt_click',
  'wardrobe_toggle',
  'ghost_whisper',
  'wardrobe_sniff',
  'cough_behind_door',
  'radio_cutoff',
  'horror_sub_impact',
  'opera_shriek_stinger',
  'heartbeat_lub',
  'heartbeat_dub',
  'cardiac_flatline',
  'meter_arc_jolt',
  'vcr_insert',
  'vcr_eject',
  'vcr_wrap_case',
  'vcr_rewind',
];

/** 资产 ID → 运行时相对路径（`public/` 下的静态资源）。 */
export const SFX_ASSET_PATHS: Readonly<Record<SfxAssetId, string>> = ALL_SFX_ASSET_IDS.reduce(
  (acc, id) => {
    acc[id] = `./audio/sfx/${id}.ogg`;
    return acc;
  },
  {} as Record<SfxAssetId, string>
);

/** 16 个高频核心音效：在 `unlock()` / `start()` 时非阻塞预加载，保证零延迟播放。 */
export const CORE_PRELOAD_SFX_IDS: readonly SfxAssetId[] = [
  'corridor_hum_loop',
  'flashlight_click',
  'footstep_concrete',
  'footstep_damp',
  'footstep_creak',
  'stomp_heavy',
  'paper_flip',
  'knock_wood',
  'door_creak',
  'door_latch_clunk',
  'locked_iron_rattle',
  'locked_wood_rattle',
  'heartbeat_lub',
  'heartbeat_dub',
  'horror_sub_impact',
  'opera_shriek_stinger',
];
