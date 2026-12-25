export type MpRole = 'human' | 'ghost';

export type MpPhase = 'lobby' | 'intro_ascend' | 'playing' | 'ended';

export type MpMatchWinner = 'humans_win' | 'ghosts_win';

export type HumanClassId =
  | 'yinyang_eye'
  | 'electrician'
  | 'soul_caller'
  | 'talisman_scribe';

export type GhostClassId =
  | 'painted_skin'
  | 'blink_effigy'
  | 'maze_phantom'
  | 'crimson_mist';

export type MpClassId = HumanClassId | GhostClassId;

export type LlmSttMode = 'whisper_stt' | 'multimodal_llm';

export interface LlmApiConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  sttMode: LlmSttMode;
  sttBaseUrl?: string;
  sttApiKey?: string;
  sttModel?: string;
}

export interface LlmVerifyResult {
  ok: boolean;
  latencyMs: number;
  model: string;
  error?: string;
}

export interface VoiceClipMeta {
  id: string;
  ownerId: string;
  ownerName: string;
  transcript: string;
  durationMs: number;
  tags: string[];
  createdAt: number;
  ageSec?: number;
}

export type MpWorldObjectKind =
  | 'maze_wall'
  | 'talisman_ward'
  | 'red_mist'
  | 'street_lamp'
  | 'phone_booth'
  | 'bus_stop'
  | 'blackout_zone';

export interface MpWorldObjectSnapshot {
  id: string;
  kind: MpWorldObjectKind;
  x: number;
  z: number;
  radius: number;
  width?: number;
  depth?: number;
  rotation?: number;
  ownerId?: string;
  active: boolean;
  expiresAt?: number;
  ttlSec?: number;
  triggered?: boolean;
  ringing?: boolean;
  label?: string;
}

export interface MpSealNodeSnapshot {
  id: string;
  zoneId: string;
  label: string;
  x: number;
  z: number;
  progress: number;
  sealed: boolean;
  sealingByCount: number;
  corrupted: boolean;
  redMistAffected?: boolean;
}

export interface MpPlayerSnapshot {
  id: string;
  name: string;
  role: MpRole;
  classId: MpClassId;
  skinVariant: number;
  armbandColor: string;
  x: number;
  z: number;
  yaw: number;
  pitch?: number;
  vx: number;
  vz: number;
  alive: boolean;
  awaitingReincarnation: boolean;
  flashlightOn: boolean;
  speaking: boolean;
  micLevel: number;
  skillCooldownSec: number;
  skillMaxCooldownSec: number;
  skillActiveSec: number;
  disguisedAsName?: string;
  disguisedAsPlayerId?: string;
  disguisedAsClassId?: HumanClassId;
  revealed?: boolean;
  stunnedSec?: number;
  blindedSec?: number;
  markedByYinyang?: boolean;
  interactingNodeId?: string;
  sealsCompleted: number;
  infections: number;
  isHost?: boolean;
}

export type MpAiGhostState =
  | 'patrol'
  | 'chase'
  | 'flank'
  | 'mimic_phone'
  | 'stunned'
  | 'rally';

export interface MpAiGhostSnapshot {
  id: string;
  name: string;
  x: number;
  z: number;
  yaw: number;
  state: MpAiGhostState;
  targetPlayerId?: string;
  speed: number;
  stunnedSec: number;
  revealed: boolean;
  buffedSec: number;
  markedByYinyang?: boolean;
  activePhoneBoothId?: string;
}

export interface MpActiveRule {
  id: string;
  ruleText: string;
  ruleKind: string;
  penalty: string;
  durationSec: number;
  enactedAt: number;
  expiresAt: number;
  remainingSec: number;
}

export interface MpLlmDirective {
  id: string;
  directiveText: string;
  focusArea: string;
  buffSpeedSec?: number;
  targetPlayerIds?: string[];
  createdAt: number;
  expiresAt?: number;
}

export type MpPhenomenonKind =
  | 'blackout'
  | 'red_mist'
  | 'phone_ring'
  | 'fake_walls';

export interface MpPhenomenonEvent {
  id: string;
  zoneId: string;
  phenomenon: MpPhenomenonKind;
  x: number;
  z: number;
  radius: number;
  durationSec: number;
  expiresAt: number;
}

export type MpChatChannel = 'all' | 'ghost' | 'system' | 'whisper' | 'spoof';

export interface MpChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  text: string;
  channel: MpChatChannel;
  spoofed?: boolean;
  targetPlayerId?: string;
  createdAt: number;
}

export interface MpSoundRipple {
  id: string;
  x: number;
  z: number;
  radius: number;
  sourceRole: MpRole | 'ai';
  kind: 'voice' | 'footstep' | 'bell' | 'phone' | 'seal' | 'skill';
  createdAt: number;
}

export interface MpThreatSummary {
  playerCount: number;
  humanAliveCount: number;
  ghostCount: number;
  aiGhostCount: number;
  threatTier: number;
  mapSize: number;
  mapHalfSize: number;
  ringCount: number;
  sealTargetCount: number;
  sealCompletedCount: number;
  llmIntervalSec: number;
  ghostMoveSpeed: number;
  ghostDetectRadius: number;
}

export interface MpMatchPlayerStat {
  id: string;
  name: string;
  role: MpRole;
  classId: MpClassId;
  sealsCompleted: number;
  infections: number;
  alive: boolean;
  convertedAtSec?: number;
}

export interface MpMatchResult {
  winner: MpMatchWinner;
  reason: string;
  durationSec: number;
  sealsCompleted: number;
  sealTarget: number;
  totalInfections: number;
  players: MpMatchPlayerStat[];
}

export type LlmBrainAction =
  | {
      type: 'mimic_voice_clip';
      clipId: string;
      sourceActorId: string;
      targetPlayerId?: string;
      reason: string;
    }
  | {
      type: 'command_ghost_squad';
      directiveText: string;
      focusArea: string;
      buffSpeedSec?: number;
      targetPlayerIds?: string[];
    }
  | {
      type: 'enact_supernatural_rule';
      ruleText: string;
      ruleKind: string;
      durationSec: number;
      penalty: string;
    }
  | {
      type: 'trigger_zone_phenomenon';
      zoneId: string;
      phenomenon: MpPhenomenonKind;
      durationSec: number;
    }
  | {
      type: 'whisper_deception';
      targetPlayerId: string;
      spoofSenderName: string;
      message: string;
    };

export interface MpBrainContext {
  roomCode: string;
  phase: MpPhase;
  elapsedSec: number;
  playerCount: number;
  threatTier: number;
  humanAliveCount: number;
  ghostCount: number;
  aiGhostCount: number;
  sealsCompleted: number;
  sealTarget: number;
  mapSize: number;
  activeRule: MpActiveRule | null;
  zones: Array<{ id: string; name: string; ring: number; centerX: number; centerZ: number }>;
  humans: Array<{
    id: string;
    name: string;
    classId: HumanClassId;
    x: number;
    z: number;
    zoneId: string;
    flashlightOn: boolean;
    speaking: boolean;
    sealsCompleted: number;
  }>;
  ghosts: Array<{
    id: string;
    name: string;
    classId: GhostClassId | 'ai_lin_suqiu';
    x: number;
    z: number;
    state: string;
  }>;
  sealNodes: Array<{
    id: string;
    zoneId: string;
    label: string;
    progress: number;
    sealed: boolean;
    sealingByCount: number;
  }>;
  phoneBooths: Array<{ id: string; x: number; z: number; zoneId: string; ringing: boolean }>;
  voiceClips: VoiceClipMeta[];
  recentEvents: string[];
}

export type C2SMessage =
  | {
      type: 'join';
      name: string;
      password?: string;
      preferredClass?: HumanClassId;
    }
  | {
      type: 'select_class';
      classId: MpClassId;
    }
  | {
      type: 'input';
      seq?: number;
      moveX: number;
      moveZ: number;
      aimYaw: number;
      pitch?: number;
      flashlightOn: boolean;
      interacting?: boolean;
      sprint?: boolean;
    }
  | {
      type: 'use_skill';
      targetX?: number;
      targetZ?: number;
      targetPlayerId?: string;
    }
  | {
      type: 'interact';
      targetId?: string;
    }
  | {
      type: 'chat';
      text: string;
      channel?: 'all' | 'ghost';
    }
  | {
      type: 'voice_frame';
      audioBase64: string;
      mimeType: string;
      level: number;
      speaking: boolean;
    }
  | {
      type: 'voice_clip_upload';
      audioBase64: string;
      mimeType: string;
      durationMs: number;
      level?: number;
    }
  | {
      type: 'ghost_play_clip';
      clipId: string;
      targetPlayerId?: string;
      phoneBoothId?: string;
    }
  | {
      type: 'start_match';
    }
  | {
      type: 'ping';
      ts: number;
    };

export interface MpWelcomeMessage {
  type: 'welcome';
  playerId: string;
  roomCode: string;
  isHost: boolean;
  phase: MpPhase;
  phaseRemainingSec: number;
  mapSize: number;
  mapHalfSize: number;
  ringCount: number;
  lanIps?: string[];
  serverTime: number;
  players: MpPlayerSnapshot[];
  threat: MpThreatSummary;
  clips?: VoiceClipMeta[];
  llmModel?: string;
  activeRule?: MpActiveRule | null;
}

export interface MpSnapshotMessage {
  type: 'snapshot';
  tick: number;
  serverTime: number;
  phase: MpPhase;
  phaseRemainingSec: number;
  mapSize: number;
  mapHalfSize: number;
  ringCount: number;
  threat: MpThreatSummary;
  selfState?: MpPlayerSnapshot;
  players: MpPlayerSnapshot[];
  aiGhosts: MpAiGhostSnapshot[];
  sealNodes: MpSealNodeSnapshot[];
  worldObjects: MpWorldObjectSnapshot[];
  activeRule: MpActiveRule | null;
  llmDirective: MpLlmDirective | null;
  phenomena: MpPhenomenonEvent[];
  ripples: MpSoundRipple[];
  voiceClips?: VoiceClipMeta[];
  totalPlayers: number;
  humanAliveCount: number;
  ghostCount: number;
  sealedCount: number;
  sealTargetCount: number;
}

export interface MpEventMessage {
  type: 'event';
  eventKind: string;
  text: string;
  x?: number;
  z?: number;
  actorId?: string;
  targetId?: string;
  senderName?: string;
  channel?: MpChatChannel;
  spoofed?: boolean;
  ts: number;
}

export type S2CMessage =
  | MpWelcomeMessage
  | MpSnapshotMessage
  | MpEventMessage
  | { type: 'llm_directive'; directive: MpLlmDirective }
  | { type: 'active_rule'; rule: MpActiveRule | null }
  | {
      type: 'voice_relay';
      senderId: string;
      senderName: string;
      audioBase64: string;
      mimeType: string;
      relX: number;
      relZ: number;
      distance: number;
      occluded: boolean;
      isMimic: boolean;
      level: number;
    }
  | { type: 'voice_clip_ready'; clip: VoiceClipMeta }
  | {
      type: 'voice_mimic_play';
      clipId: string;
      ownerName: string;
      transcript: string;
      x: number;
      z: number;
      relX: number;
      relZ: number;
      distance: number;
      occluded: boolean;
      sourceActorId: string;
      audioBase64?: string;
      mimeType?: string;
    }
  | { type: 'match_result'; result: MpMatchResult }
  | { type: 'error'; code: string; message: string }
  | { type: 'pong'; ts: number; serverTime: number };

export const MP_TICK_RATE = 20;
export const MP_AOI_SNAPSHOT_RADIUS = 36;
export const MP_VOICE_RADIUS = 28;
export const MP_VOICE_MAX_STREAMS = 8;
export const MP_INTRO_ASCEND_SEC = 1.2;
export const MP_WS_MAX_BYTES = 512 * 1024;
export const DEFAULT_MP_PORT = 4040;
