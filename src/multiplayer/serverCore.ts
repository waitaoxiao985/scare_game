/**
 * 1999 幸福里 · 联机权威服务端核心入口（零 React / 零 Three / 零 node:*）
 *
 * 由 `scripts/build-mp-server.mjs` 通过 esbuild 打包为 `desktop/mpCoreBundle.cjs`，
 * 供 Electron 一键开房（`desktop/multiplayerServer.cjs`）与独立无头专服（`scripts/mp-server.mjs`）共用。
 */

export {
  DEFAULT_MP_PORT,
  MP_AOI_SNAPSHOT_RADIUS,
  MP_INTRO_ASCEND_SEC,
  MP_TICK_RATE,
  MP_VOICE_MAX_STREAMS,
  MP_VOICE_RADIUS,
  MP_WS_MAX_BYTES,
} from './protocol.ts';

export type {
  C2SMessage,
  GhostClassId,
  HumanClassId,
  LlmApiConfig,
  LlmBrainAction,
  LlmSttMode,
  LlmVerifyResult,
  MpActiveRule,
  MpBrainContext,
  MpClassId,
  MpEventMessage,
  MpLlmDirective,
  MpMatchResult,
  MpPhase,
  MpPlayerSnapshot,
  MpRole,
  MpSnapshotMessage,
  MpThreatSummary,
  S2CMessage,
  VoiceClipMeta,
} from './protocol.ts';

export { DistrictRoomSim } from './roomSim.ts';
export type {
  DistrictRoomSimOptions,
  MimicPlayRequest,
  PlayerInputState,
  VoiceRecipient,
} from './roomSim.ts';

export { VoiceVault, transcribeVoiceClip } from './voiceVault.ts';
export type {
  AddVoiceClipInput,
  FetchLike,
  TranscribeVoiceClipResult,
  VoiceVaultBrainSummary,
  VoiceVaultClip,
  VoiceVaultOptions,
} from './voiceVault.ts';

export {
  GHOST_BRAIN_TOOLS,
  LlmGhostBrainDirector,
  normalizeBaseUrl,
  verifyLlmApiConfig,
} from './llmGhostBrain.ts';
export type {
  GhostBrainAction,
  GhostBrainContext,
  GhostBrainStatus,
  GhostBrainTickResult,
  LlmGhostBrainOptions,
} from './llmGhostBrain.ts';

import type { LlmApiConfig, VoiceClipMeta } from './protocol.ts';
import type { VoiceVaultClip } from './voiceVault.ts';

/**
 * 校验 LLM 基础配置是否齐备（强制云端 LLM，严禁空配置启动）。
 */
export function validateLlmConfigShape(raw: unknown): {
  ok: boolean;
  config?: LlmApiConfig;
  error?: string;
} {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: '缺少云端 LLM API 配置对象。' };
  }
  const obj = raw as Record<string, unknown>;
  const baseUrl = typeof obj.baseUrl === 'string' ? obj.baseUrl.trim() : '';
  const apiKey = typeof obj.apiKey === 'string' ? obj.apiKey.trim() : '';
  const model = typeof obj.model === 'string' ? obj.model.trim() : '';
  const sttMode = obj.sttMode === 'multimodal_llm' ? 'multimodal_llm' : 'whisper_stt';

  if (!baseUrl) {
    return { ok: false, error: 'LLM Base URL 不能为空。' };
  }
  if (!/^https?:\/\//i.test(baseUrl)) {
    return { ok: false, error: 'LLM Base URL 必须以 http:// 或 https:// 开头。' };
  }
  if (!apiKey) {
    return { ok: false, error: 'LLM API Key 不能为空（联机模式强制要求云端 LLM 鬼脑）。' };
  }
  if (!model) {
    return { ok: false, error: 'LLM Model 名称不能为空。' };
  }

  const config: LlmApiConfig = {
    baseUrl,
    apiKey,
    model,
    sttMode,
  };
  if (typeof obj.sttBaseUrl === 'string' && obj.sttBaseUrl.trim()) {
    config.sttBaseUrl = obj.sttBaseUrl.trim();
  }
  if (typeof obj.sttApiKey === 'string' && obj.sttApiKey.trim()) {
    config.sttApiKey = obj.sttApiKey.trim();
  }
  if (typeof obj.sttModel === 'string' && obj.sttModel.trim()) {
    config.sttModel = obj.sttModel.trim();
  }

  return { ok: true, config };
}

/**
 * 裁剪 VoiceVaultClip 为不含原始音频二进制的元数据快照。
 */
export function toVoiceClipMeta(clip: VoiceVaultClip): VoiceClipMeta {
  return {
    id: clip.id,
    ownerId: clip.ownerId,
    ownerName: clip.ownerName,
    transcript: clip.transcript,
    durationMs: clip.durationMs,
    tags: Array.isArray(clip.tags) ? clip.tags.slice() : [],
    createdAt: clip.createdAt,
  };
}
