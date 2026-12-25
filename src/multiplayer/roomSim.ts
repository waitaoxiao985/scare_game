import { AoiGrid } from './aoiGrid.ts';
import {
  CLASS_SKILL_TUNING,
  GHOST_CLASSES,
  HUMAN_CLASSES,
  getClassMeta,
  getPlayerArmbandColor,
  getPlayerSkinVariant,
  isGhostClass,
  isHumanClass,
} from './classes.ts';
import {
  type DistrictMap,
  type DistrictRect,
  buildDistrictMap,
  findZoneIdAt,
  isSegmentBlockedByWalls,
  resolveCircleObstacles,
} from './districtMap.ts';
import {
  MP_AOI_SNAPSHOT_RADIUS,
  MP_INTRO_ASCEND_SEC,
  MP_VOICE_MAX_STREAMS,
  MP_VOICE_RADIUS,
  type GhostClassId,
  type HumanClassId,
  type LlmBrainAction,
  type MpActiveRule,
  type MpAiGhostSnapshot,
  type MpAiGhostState,
  type MpBrainContext,
  type MpClassId,
  type MpEventMessage,
  type MpLlmDirective,
  type MpMatchResult,
  type MpPhase,
  type MpPhenomenonEvent,
  type MpPlayerSnapshot,
  type MpRole,
  type MpSealNodeSnapshot,
  type MpSnapshotMessage,
  type MpSoundRipple,
  type MpThreatSummary,
  type MpWorldObjectSnapshot,
  type VoiceClipMeta,
} from './protocol.ts';
import { type ThreatScaling, computeThreatScaling } from './threatScaling.ts';

export interface PlayerInputState {
  moveX: number;
  moveZ: number;
  aimYaw: number;
  pitch?: number;
  flashlightOn: boolean;
  interacting: boolean;
  sprint: boolean;
}

export interface MimicPlayRequest {
  clipId: string;
  sourceActorId: string;
  targetPlayerId?: string;
  x: number;
  z: number;
  reason: string;
}

export interface VoiceRecipient {
  playerId: string;
  relX: number;
  relZ: number;
  distance: number;
  occluded: boolean;
}

interface InternalPlayer {
  id: string;
  name: string;
  role: MpRole;
  classId: MpClassId;
  skinVariant: number;
  armbandColor: string;
  x: number;
  z: number;
  yaw: number;
  pitch: number;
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
  revealedSec: number;
  stunnedSec: number;
  blindedSec: number;
  attackCooldownSec: number;
  spawnGraceSec: number;
  interactingNodeId?: string;
  sealsCompleted: number;
  infections: number;
  convertedAtSec?: number;
  isHost: boolean;
  input: PlayerInputState;
}

interface InternalAiGhost {
  id: string;
  name: string;
  x: number;
  z: number;
  yaw: number;
  state: MpAiGhostState;
  targetPlayerId?: string;
  focusX?: number;
  focusZ?: number;
  patrolIndex: number;
  speed: number;
  stunnedSec: number;
  revealedSec: number;
  buffedSec: number;
  attackCooldownSec: number;
  activePhoneBoothId?: string;
  mimicCooldownSec: number;
}

interface InternalWorldObject extends MpWorldObjectSnapshot {
  blocksSight: boolean;
  blocksMovement: boolean;
}

export interface DistrictRoomSimOptions {
  roomCode?: string;
  now?: () => number;
  initialPlayerCount?: number;
}

const PLAYER_RADIUS = 0.45;
const GHOST_RADIUS = 0.52;
const SEAL_INTERACT_RADIUS = 3.2;
const PHONE_INTERACT_RADIUS = 3.2;
const BASE_SOLO_SEAL_SEC = 4.5;
const OPENING_GRACE_SEC = 12.0;
const INFECTION_RADIUS = 1.25;
const RIPPLE_TTL_SEC = 2.8;
const RECENT_EVENT_LIMIT = 14;
const HUMAN_DEFAULT_CLASS: HumanClassId = 'electrician';
const GHOST_DEFAULT_CLASS: GhostClassId = 'painted_skin';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function dist(x1: number, z1: number, x2: number, z2: number): number {
  return Math.hypot(x2 - x1, z2 - z1);
}

/**
 * 20Hz 权威房间模拟引擎（纯 TS，零 React / 零 Three / 零 node:*）。
 */
export class DistrictRoomSim {
  readonly roomCode: string;
  private readonly nowFn: () => number;
  private readonly aoiPlayers = new AoiGrid(16);
  private readonly aoiAiGhosts = new AoiGrid(16);
  private readonly aoiWorld = new AoiGrid(16);

  private map: DistrictMap;
  private scaling: ThreatScaling;
  private phase: MpPhase = 'lobby';
  private phaseRemainingSec = 0;
  private tick = 0;
  private elapsedMatchSec = 0;
  private totalInfections = 0;
  private matchResult: MpMatchResult | null = null;

  private readonly players = new Map<string, InternalPlayer>();
  private readonly aiGhosts = new Map<string, InternalAiGhost>();
  private readonly sealNodes = new Map<string, MpSealNodeSnapshot>();
  private readonly worldObjects = new Map<string, InternalWorldObject>();
  private readonly phenomena = new Map<string, MpPhenomenonEvent>();
  private ripples: MpSoundRipple[] = [];
  private activeRule: MpActiveRule | null = null;
  private llmDirective: MpLlmDirective | null = null;
  private voiceClips: VoiceClipMeta[] = [];
  private readonly recentEvents: string[] = [];
  private readonly pendingEvents: MpEventMessage[] = [];
  private readonly pendingMimicRequests: MimicPlayRequest[] = [];
  private nextIdCounter = 1;

  constructor(options: DistrictRoomSimOptions = {}) {
    this.roomCode = options.roomCode ?? 'XFL-404';
    this.nowFn = options.now ?? (() => Date.now());
    const initN = Math.max(1, options.initialPlayerCount ?? 1);
    this.scaling = computeThreatScaling(initN);
    this.map = buildDistrictMap(initN);
    this.rebuildStaticWorldObjects();
    this.rebuildSealNodes();
  }

  private nextId(prefix: string): string {
    return `${prefix}-${this.nextIdCounter++}`;
  }

  private pushEvent(
    eventKind: string,
    text: string,
    extra: Partial<Omit<MpEventMessage, 'type' | 'eventKind' | 'text' | 'ts'>> = {},
  ): void {
    const ts = this.nowFn();
    this.pendingEvents.push({
      type: 'event',
      eventKind,
      text,
      ts,
      ...extra,
    });
    this.recentEvents.push(text);
    if (this.recentEvents.length > RECENT_EVENT_LIMIT) {
      this.recentEvents.shift();
    }
  }

  private pushRipple(
    x: number,
    z: number,
    radius: number,
    sourceRole: MpRole | 'ai',
    kind: MpSoundRipple['kind'],
  ): void {
    this.ripples.push({
      id: this.nextId('rip'),
      x,
      z,
      radius,
      sourceRole,
      kind,
      createdAt: this.nowFn(),
    });
    if (this.ripples.length > 64) {
      this.ripples.splice(0, this.ripples.length - 64);
    }
  }

  private rebuildStaticWorldObjects(): void {
    // 保留动态技能物，刷新静态电话亭/公交站/基础路灯
    for (const [id, obj] of this.worldObjects) {
      if (obj.kind === 'phone_booth' || obj.kind === 'bus_stop') {
        this.worldObjects.delete(id);
        this.aoiWorld.remove(id);
      }
    }

    for (const booth of this.map.phoneBooths) {
      const obj: InternalWorldObject = {
        id: booth.id,
        kind: 'phone_booth',
        x: booth.x,
        z: booth.z,
        radius: 1.4,
        active: true,
        ringing: false,
        label: booth.label,
        blocksSight: false,
        blocksMovement: false,
      };
      this.worldObjects.set(obj.id, obj);
      this.aoiWorld.upsert(obj.id, obj.x, obj.z);
    }

    const busObj: InternalWorldObject = {
      id: 'static-bus-stop',
      kind: 'bus_stop',
      x: this.map.busStop.x,
      z: this.map.busStop.z,
      radius: 3.0,
      active: true,
      label: this.map.busStop.label,
      blocksSight: false,
      blocksMovement: false,
    };
    this.worldObjects.set(busObj.id, busObj);
    this.aoiWorld.upsert(busObj.id, busObj.x, busObj.z);
  }

  private rebuildSealNodes(): void {
    this.sealNodes.clear();
    for (const anchor of this.map.sealAnchors) {
      this.sealNodes.set(anchor.id, {
        id: anchor.id,
        zoneId: anchor.zoneId,
        label: anchor.label,
        x: anchor.x,
        z: anchor.z,
        progress: 0,
        sealed: false,
        sealingByCount: 0,
        corrupted: false,
        redMistAffected: false,
      });
    }
  }

  private rescaleForPlayerCount(count: number): void {
    const n = Math.max(1, count);
    this.scaling = computeThreatScaling(n);
    this.map = buildDistrictMap(n);
    this.rebuildStaticWorldObjects();
    this.rebuildSealNodes();
  }

  private getEffectiveObstacles(): DistrictRect[] {
    let dynamic: DistrictRect[] | null = null;
    for (const obj of this.worldObjects.values()) {
      if (obj.kind === 'maze_wall' && obj.active && (obj.blocksMovement || obj.blocksSight)) {
        if (!dynamic) dynamic = this.map.obstacles.slice();
        const w = obj.width ?? CLASS_SKILL_TUNING.mazeWallLength;
        const d = obj.depth ?? CLASS_SKILL_TUNING.mazeWallThickness;
        const rot = obj.rotation ?? 0;
        // 轴对齐近似包围盒（根据旋转角决定主轴是宽还是深，确保碰撞与视线完全一致）
        const swap = Math.abs(Math.sin(rot)) > Math.SQRT1_2;
        dynamic.push({
          id: obj.id,
          x: obj.x,
          z: obj.z,
          width: swap ? d : w,
          depth: swap ? w : d,
          height: 3.1,
          kind: 'maze_wall',
          blocksSight: obj.blocksSight,
          blocksMovement: obj.blocksMovement,
          label: '鬼打墙',
        });
      }
    }
    return dynamic ?? this.map.obstacles;
  }

  getMap(): DistrictMap {
    return this.map;
  }

  getScaling(): ThreatScaling {
    return this.scaling;
  }

  getPhase(): MpPhase {
    return this.phase;
  }

  getPlayerCount(): number {
    return this.players.size;
  }

  getHostId(): string | null {
    for (const p of this.players.values()) {
      if (p.isHost) return p.id;
    }
    return null;
  }

  getThreatSummary(): MpThreatSummary {
    let humanAliveCount = 0;
    let ghostCount = 0;
    for (const p of this.players.values()) {
      if (p.role === 'human' && p.alive) humanAliveCount++;
      else if (p.role === 'ghost') ghostCount++;
    }
    let sealCompletedCount = 0;
    for (const node of this.sealNodes.values()) {
      if (node.sealed) sealCompletedCount++;
    }
    return {
      playerCount: Math.max(1, this.players.size),
      humanAliveCount,
      ghostCount,
      aiGhostCount: this.aiGhosts.size || this.scaling.aiGhostCount,
      threatTier: this.scaling.threatTier,
      mapSize: this.map.mapSize,
      mapHalfSize: this.map.mapHalfSize,
      ringCount: this.map.ringCount,
      sealTargetCount: this.scaling.sealTargetCount,
      sealCompletedCount,
      llmIntervalSec: this.scaling.llmIntervalSec,
      ghostMoveSpeed: this.scaling.ghostMoveSpeed,
      ghostDetectRadius: this.scaling.ghostDetectRadius,
    };
  }

  addPlayer(id: string, name: string, preferredClass?: HumanClassId): MpPlayerSnapshot {
    const existing = this.players.get(id);
    if (existing) {
      return this.toPlayerSnapshot(existing, existing.id);
    }

    const isHost = this.players.size === 0;
    const classId: HumanClassId =
      preferredClass && isHumanClass(preferredClass)
        ? preferredClass
        : HUMAN_DEFAULT_CLASS;
    const spawnIdx = this.players.size % Math.max(1, this.map.humanSpawns.length);
    const spawn = this.map.humanSpawns[spawnIdx] ?? { x: 0, z: 2, yaw: 0, zoneId: 'courtyard_b4' };
    const meta = HUMAN_CLASSES[classId];

    const player: InternalPlayer = {
      id,
      name: name.trim().slice(0, 18) || `抄表员${this.players.size + 1}`,
      role: 'human',
      classId,
      skinVariant: getPlayerSkinVariant(id),
      armbandColor: getPlayerArmbandColor(id, 'human'),
      x: spawn.x,
      z: spawn.z,
      yaw: spawn.yaw,
      pitch: 0,
      vx: 0,
      vz: 0,
      alive: true,
      awaitingReincarnation: false,
      flashlightOn: true,
      speaking: false,
      micLevel: 0,
      skillCooldownSec: 0,
      skillMaxCooldownSec: meta.cooldownSec,
      skillActiveSec: 0,
      revealedSec: 0,
      stunnedSec: 0,
      blindedSec: 0,
      attackCooldownSec: 0,
      spawnGraceSec: 0,
      sealsCompleted: 0,
      infections: 0,
      isHost,
      input: {
        moveX: 0,
        moveZ: 0,
        aimYaw: spawn.yaw,
        pitch: 0,
        flashlightOn: true,
        interacting: false,
        sprint: false,
      },
    };

    this.players.set(id, player);
    this.aoiPlayers.upsert(id, player.x, player.z);

    if (this.phase === 'lobby') {
      this.rescaleForPlayerCount(this.players.size);
      // 重置所有大厅玩家站位至新出生点
      let idx = 0;
      for (const p of this.players.values()) {
        const sp = this.map.humanSpawns[idx % this.map.humanSpawns.length];
        if (sp) {
          p.x = sp.x;
          p.z = sp.z;
          p.yaw = sp.yaw;
          this.aoiPlayers.upsert(p.id, p.x, p.z);
        }
        idx++;
      }
    }

    this.pushEvent('join', `${player.name} 签到了夜班簿。`, { actorId: player.id });
    return this.toPlayerSnapshot(player, player.id);
  }

  removePlayer(id: string): void {
    const p = this.players.get(id);
    if (!p) return;
    const wasHost = p.isHost;
    this.players.delete(id);
    this.aoiPlayers.remove(id);

    if (wasHost && this.players.size > 0) {
      const nextHost = this.players.values().next().value;
      if (nextHost) {
        nextHost.isHost = true;
      }
    }

    if (this.players.size === 0) {
      if (this.phase !== 'lobby') {
        this.phase = 'lobby';
        this.phaseRemainingSec = 0;
        this.matchResult = null;
        this.clearDynamicState();
        this.rescaleForPlayerCount(1);
      } else {
        this.rescaleForPlayerCount(1);
      }
    } else if (this.phase === 'lobby') {
      this.rescaleForPlayerCount(this.players.size);
    } else if (this.phase === 'playing') {
      this.checkMatchEnd();
    }

    this.pushEvent('leave', `${p.name} 离开了幸福里。`, { actorId: id });
  }

  selectClass(playerId: string, classId: MpClassId): boolean {
    const p = this.players.get(playerId);
    if (!p) return false;

    if (this.phase === 'lobby') {
      if (!isHumanClass(classId)) return false;
      p.classId = classId;
      p.role = 'human';
      p.skillMaxCooldownSec = HUMAN_CLASSES[classId].cooldownSec;
      p.skillCooldownSec = 0;
      p.armbandColor = getPlayerArmbandColor(p.id, 'human');
      return true;
    }

    if ((this.phase === 'playing' || this.phase === 'intro_ascend') && p.role === 'ghost') {
      if (!isGhostClass(classId)) return false;
      const meta = GHOST_CLASSES[classId];
      p.classId = classId;
      p.skillMaxCooldownSec = meta.cooldownSec;
      p.skillCooldownSec = 0;
      p.awaitingReincarnation = false;
      p.armbandColor = getPlayerArmbandColor(p.id, 'ghost');
      if (classId === 'painted_skin') {
        this.assignDisguise(p);
      } else {
        p.disguisedAsName = undefined;
        p.disguisedAsPlayerId = undefined;
        p.disguisedAsClassId = undefined;
      }
      this.pushEvent('reincarnate', `${p.name} 转生为「${meta.name}」。`, {
        actorId: p.id,
        x: p.x,
        z: p.z,
      });
      return true;
    }

    return false;
  }

  private assignDisguise(ghost: InternalPlayer): void {
    const candidates: InternalPlayer[] = [];
    for (const p of this.players.values()) {
      if (p.id !== ghost.id && p.role === 'human' && p.alive) {
        candidates.push(p);
      }
    }
    if (candidates.length > 0) {
      const rawIdx = Math.floor(ghost.x * 7 + ghost.z * 13);
      const safeIdx = ((rawIdx % candidates.length) + candidates.length) % candidates.length;
      const pick = candidates[safeIdx] ?? candidates[0];
      ghost.disguisedAsPlayerId = pick.id;
      ghost.disguisedAsName = pick.name;
      ghost.disguisedAsClassId = isHumanClass(pick.classId) ? pick.classId : HUMAN_DEFAULT_CLASS;
    } else {
      ghost.disguisedAsName = '值班老周';
      ghost.disguisedAsClassId = 'electrician';
    }
  }

  startMatch(requesterId?: string): boolean {
    if (this.phase !== 'lobby' && this.phase !== 'ended') {
      return false;
    }
    if (requesterId) {
      const req = this.players.get(requesterId);
      if (req && !req.isHost) return false;
    }
    if (this.players.size === 0) return false;

    this.rescaleForPlayerCount(this.players.size);
    this.clearDynamicState();
    this.matchResult = null;
    this.elapsedMatchSec = 0;
    this.totalInfections = 0;
    this.phase = 'intro_ascend';
    this.phaseRemainingSec = MP_INTRO_ASCEND_SEC;

    let idx = 0;
    for (const p of this.players.values()) {
      const sp = this.map.humanSpawns[idx % this.map.humanSpawns.length] ?? {
        x: 0,
        z: 2,
        yaw: 0,
        zoneId: 'courtyard_b4',
      };
      const cls: HumanClassId = isHumanClass(p.classId) ? p.classId : HUMAN_DEFAULT_CLASS;
      p.role = 'human';
      p.classId = cls;
      p.armbandColor = getPlayerArmbandColor(p.id, 'human');
      p.x = sp.x;
      p.z = sp.z;
      p.yaw = sp.yaw;
      p.vx = 0;
      p.vz = 0;
      p.alive = true;
      p.awaitingReincarnation = false;
      p.flashlightOn = true;
      p.skillCooldownSec = 0;
      p.skillMaxCooldownSec = HUMAN_CLASSES[cls].cooldownSec;
      p.skillActiveSec = 0;
      p.disguisedAsName = undefined;
      p.disguisedAsPlayerId = undefined;
      p.disguisedAsClassId = undefined;
      p.revealedSec = 0;
      p.stunnedSec = 0;
      p.blindedSec = 0;
      p.attackCooldownSec = 0;
      p.spawnGraceSec = OPENING_GRACE_SEC;
      p.interactingNodeId = undefined;
      p.sealsCompleted = 0;
      p.infections = 0;
      p.convertedAtSec = undefined;
      this.aoiPlayers.upsert(p.id, p.x, p.z);
      idx++;
    }

    this.spawnAiGhosts();
    this.pushEvent(
      'match_start',
      `百鬼夜签开启：${this.players.size} 名抄表员入场，${this.aiGhosts.size} 尊林素秋游荡中。`,
      { channel: 'system' },
    );
    return true;
  }

  private clearDynamicState(): void {
    this.aiGhosts.clear();
    this.aoiAiGhosts.clear();
    this.phenomena.clear();
    this.ripples = [];
    this.activeRule = null;
    this.llmDirective = null;
    this.pendingMimicRequests.length = 0;
    for (const [id, obj] of this.worldObjects) {
      if (obj.kind !== 'phone_booth' && obj.kind !== 'bus_stop') {
        this.worldObjects.delete(id);
        this.aoiWorld.remove(id);
      } else {
        obj.ringing = false;
      }
    }
  }

  private spawnAiGhosts(): void {
    this.aiGhosts.clear();
    this.aoiAiGhosts.clear();
    const count = this.scaling.aiGhostCount;
    for (let i = 0; i < count; i++) {
      const sp = this.map.ghostSpawns[i % this.map.ghostSpawns.length] ?? {
        x: 24,
        z: 0,
        yaw: Math.PI,
        zoneId: 'supply_market',
      };
      const id = `ai-linsuqiu-${i + 1}`;
      const anchorLen = Math.max(1, this.map.patrolAnchors.length);
      const initialPatrolIdx =
        anchorLen > 1 ? 1 + (i % (anchorLen - 1)) : 0;
      const ghost: InternalAiGhost = {
        id,
        name: count === 1 ? '林素秋' : `林素秋·${i + 1}`,
        x: sp.x,
        z: sp.z,
        yaw: sp.yaw,
        state: 'patrol',
        patrolIndex: initialPatrolIdx,
        speed: this.scaling.ghostMoveSpeed,
        stunnedSec: 0,
        revealedSec: 0,
        buffedSec: 0,
        attackCooldownSec: 0,
        mimicCooldownSec: 8 + i * 3,
      };
      this.aiGhosts.set(id, ghost);
      this.aoiAiGhosts.upsert(id, ghost.x, ghost.z);
    }
  }

  returnToLobby(): void {
    this.phase = 'lobby';
    this.phaseRemainingSec = 0;
    this.matchResult = null;
    this.clearDynamicState();
    this.rescaleForPlayerCount(Math.max(1, this.players.size));
    let idx = 0;
    for (const p of this.players.values()) {
      p.role = 'human';
      if (!isHumanClass(p.classId)) p.classId = HUMAN_DEFAULT_CLASS;
      p.armbandColor = getPlayerArmbandColor(p.id, 'human');
      p.alive = true;
      p.awaitingReincarnation = false;
      p.skillCooldownSec = 0;
      p.skillActiveSec = 0;
      p.stunnedSec = 0;
      p.blindedSec = 0;
      const sp = this.map.humanSpawns[idx % this.map.humanSpawns.length];
      if (sp) {
        p.x = sp.x;
        p.z = sp.z;
        p.yaw = sp.yaw;
        this.aoiPlayers.upsert(p.id, p.x, p.z);
      }
      idx++;
    }
  }

  applyInput(playerId: string, input: Partial<PlayerInputState>): void {
    const p = this.players.get(playerId);
    if (!p) return;
    if (typeof input.moveX === 'number' && Number.isFinite(input.moveX)) {
      p.input.moveX = clamp(input.moveX, -1, 1);
    }
    if (typeof input.moveZ === 'number' && Number.isFinite(input.moveZ)) {
      p.input.moveZ = clamp(input.moveZ, -1, 1);
    }
    if (typeof input.aimYaw === 'number' && Number.isFinite(input.aimYaw)) {
      p.input.aimYaw = input.aimYaw;
    }
    if (typeof input.pitch === 'number' && Number.isFinite(input.pitch)) {
      p.input.pitch = clamp(input.pitch, -1.4, 1.4);
    }
    if (typeof input.flashlightOn === 'boolean') {
      p.input.flashlightOn = input.flashlightOn;
      if (p.role === 'human' && p.blindedSec <= 0) {
        p.flashlightOn = input.flashlightOn;
      }
    }
    if (typeof input.interacting === 'boolean') {
      p.input.interacting = input.interacting;
    }
    if (typeof input.sprint === 'boolean') {
      p.input.sprint = input.sprint;
    }
  }

  setPlayerVoiceState(playerId: string, speaking: boolean, level: number): void {
    const p = this.players.get(playerId);
    if (!p) return;
    p.speaking = speaking;
    p.micLevel = clamp(level, 0, 1);
    if (speaking && level > 0.08 && this.phase === 'playing') {
      this.pushRipple(p.x, p.z, 6.5, p.role, 'voice');
    }
  }

  setVoiceClips(clips: VoiceClipMeta[]): void {
    this.voiceClips = clips.slice(0, 32);
  }

  registerVoiceClip(clip: VoiceClipMeta): void {
    const existingIdx = this.voiceClips.findIndex((c) => c.id === clip.id);
    if (existingIdx >= 0) {
      this.voiceClips[existingIdx] = clip;
    } else {
      this.voiceClips.unshift(clip);
      if (this.voiceClips.length > 32) {
        this.voiceClips.pop();
      }
    }
  }

  useSkill(
    playerId: string,
    opts: { targetX?: number; targetZ?: number; targetPlayerId?: string } = {},
  ): boolean {
    if (this.phase !== 'playing') return false;
    const p = this.players.get(playerId);
    if (!p || p.skillCooldownSec > 0 || p.stunnedSec > 0) return false;
    if (p.role === 'human' && !p.alive) return false;

    const meta = getClassMeta(p.classId);
    p.skillCooldownSec = meta.cooldownSec;
    p.skillMaxCooldownSec = meta.cooldownSec;
    p.skillActiveSec = meta.durationSec;

    const now = this.nowFn();
    const obstacles = this.getEffectiveObstacles();

    switch (p.classId) {
      case 'yinyang_eye': {
        p.skillActiveSec = CLASS_SKILL_TUNING.yinyangRevealSec;
        this.pushEvent('skill', `${p.name} 开启阴瞳，窥见暗雾中的鬼影。`, {
          actorId: p.id,
          x: p.x,
          z: p.z,
        });
        this.pushRipple(p.x, p.z, 4, 'human', 'skill');
        return true;
      }
      case 'electrician': {
        const id = this.nextId('lamp');
        const lamp: InternalWorldObject = {
          id,
          kind: 'street_lamp',
          x: p.x,
          z: p.z,
          radius: CLASS_SKILL_TUNING.electricianLampRadius,
          ownerId: p.id,
          active: true,
          expiresAt: now + meta.durationSec * 1000,
          ttlSec: meta.durationSec,
          label: '临时路灯',
          blocksSight: false,
          blocksMovement: false,
        };
        this.worldObjects.set(id, lamp);
        this.aoiWorld.upsert(id, lamp.x, lamp.z);
        // 立即驱散重叠红雾
        for (const [oid, obj] of this.worldObjects) {
          if (
            obj.kind === 'red_mist' &&
            dist(obj.x, obj.z, lamp.x, lamp.z) <= lamp.radius + obj.radius * 0.4
          ) {
            this.worldObjects.delete(oid);
            this.aoiWorld.remove(oid);
          }
        }
        this.pushEvent('skill', `${p.name} 合闸点亮 11m 路灯，驱散了血雾！`, {
          actorId: p.id,
          x: p.x,
          z: p.z,
        });
        return true;
      }
      case 'soul_caller': {
        const r = CLASS_SKILL_TUNING.soulCallerKnockbackRadius;
        const pushDist = CLASS_SKILL_TUNING.soulCallerKnockbackDist;
        let hitCount = 0;
        for (const g of this.aiGhosts.values()) {
          const d = dist(p.x, p.z, g.x, g.z);
          if (d <= r) {
            const nx = d > 1e-4 ? (g.x - p.x) / d : 1;
            const nz = d > 1e-4 ? (g.z - p.z) / d : 0;
            const res = resolveCircleObstacles(
              g.x + nx * pushDist,
              g.z + nz * pushDist,
              GHOST_RADIUS,
              obstacles,
              this.map.mapHalfSize,
            );
            g.x = res.x;
            g.z = res.z;
            g.stunnedSec = Math.max(g.stunnedSec, 0.9);
            g.revealedSec = Math.max(g.revealedSec, 4.0);
            this.aoiAiGhosts.upsert(g.id, g.x, g.z);
            hitCount++;
          }
        }
        for (const other of this.players.values()) {
          if (other.id === p.id || other.role !== 'ghost') continue;
          const d = dist(p.x, p.z, other.x, other.z);
          if (d <= r) {
            const nx = d > 1e-4 ? (other.x - p.x) / d : 1;
            const nz = d > 1e-4 ? (other.z - p.z) / d : 0;
            const res = resolveCircleObstacles(
              other.x + nx * pushDist,
              other.z + nz * pushDist,
              PLAYER_RADIUS,
              obstacles,
              this.map.mapHalfSize,
            );
            other.x = res.x;
            other.z = res.z;
            other.revealedSec = Math.max(other.revealedSec, 5.0);
            other.stunnedSec = Math.max(other.stunnedSec, 0.7);
            this.aoiPlayers.upsert(other.id, other.x, other.z);
            hitCount++;
          }
        }
        this.pushRipple(p.x, p.z, r, 'human', 'bell');
        this.pushEvent(
          'skill',
          hitCount > 0
            ? `${p.name} 摇响镇魂铃，震退并显形 ${hitCount} 尊阴物！`
            : `${p.name} 摇响了镇魂铃。`,
          { actorId: p.id, x: p.x, z: p.z },
        );
        return true;
      }
      case 'talisman_scribe': {
        const id = this.nextId('ward');
        const ward: InternalWorldObject = {
          id,
          kind: 'talisman_ward',
          x: p.x,
          z: p.z,
          radius: CLASS_SKILL_TUNING.talismanTriggerRadius,
          ownerId: p.id,
          active: true,
          triggered: false,
          expiresAt: now + meta.durationSec * 1000,
          ttlSec: meta.durationSec,
          label: '朱砂符阵',
          blocksSight: false,
          blocksMovement: false,
        };
        this.worldObjects.set(id, ward);
        this.aoiWorld.upsert(id, ward.x, ward.z);
        this.pushEvent('skill', `${p.name} 在脚下布下了朱砂符阵。`, {
          actorId: p.id,
          x: p.x,
          z: p.z,
        });
        return true;
      }
      case 'painted_skin': {
        this.assignDisguise(p);
        const clip = this.voiceClips[0];
        if (clip) {
          this.pendingMimicRequests.push({
            clipId: clip.id,
            sourceActorId: p.id,
            targetPlayerId: opts.targetPlayerId,
            x: p.x,
            z: p.z,
            reason: '画皮伪人主动唤声诱杀',
          });
        }
        this.pushRipple(p.x, p.z, 10, 'ghost', 'voice');
        this.pushEvent('skill', `${p.name} 借声唤名，暗影中响起熟悉嗓音……`, {
          actorId: p.id,
          x: p.x,
          z: p.z,
          channel: 'ghost',
        });
        return true;
      }
      case 'blink_effigy': {
        const dx = Math.sin(p.yaw);
        const dz = Math.cos(p.yaw);
        const rawX = p.x + dx * CLASS_SKILL_TUNING.blinkDistance;
        const rawZ = p.z + dz * CLASS_SKILL_TUNING.blinkDistance;
        // 穿墙闪现：直接落到目标点后仅做防卡墙推出与边界钳制
        const landed = resolveCircleObstacles(
          rawX,
          rawZ,
          PLAYER_RADIUS,
          obstacles,
          this.map.mapHalfSize,
        );
        p.x = landed.x;
        p.z = landed.z;
        this.aoiPlayers.upsert(p.id, p.x, p.z);
        this.pushRipple(p.x, p.z, 5.5, 'ghost', 'skill');
        return true;
      }
      case 'maze_phantom': {
        const placeDist = 2.6;
        const fx =
          typeof opts.targetX === 'number'
            ? opts.targetX
            : p.x + Math.sin(p.yaw) * placeDist;
        const fz =
          typeof opts.targetZ === 'number'
            ? opts.targetZ
            : p.z + Math.cos(p.yaw) * placeDist;
        const id = this.nextId('maze');
        const wall: InternalWorldObject = {
          id,
          kind: 'maze_wall',
          x: clamp(fx, -this.map.mapHalfSize + 2, this.map.mapHalfSize - 2),
          z: clamp(fz, -this.map.mapHalfSize + 2, this.map.mapHalfSize - 2),
          radius: CLASS_SKILL_TUNING.mazeWallLength * 0.5,
          width: CLASS_SKILL_TUNING.mazeWallLength,
          depth: CLASS_SKILL_TUNING.mazeWallThickness,
          rotation: p.yaw,
          ownerId: p.id,
          active: true,
          expiresAt: now + CLASS_SKILL_TUNING.mazeWallDurationSec * 1000,
          ttlSec: CLASS_SKILL_TUNING.mazeWallDurationSec,
          label: '鬼打墙',
          blocksSight: true,
          blocksMovement: true,
        };
        this.worldObjects.set(id, wall);
        this.aoiWorld.upsert(id, wall.x, wall.z);
        this.pushEvent('skill', `${p.name} 立起了一道 3.8m 假门鬼打墙。`, {
          actorId: p.id,
          x: wall.x,
          z: wall.z,
          channel: 'ghost',
        });
        return true;
      }
      case 'crimson_mist': {
        const id = this.nextId('mist');
        const mist: InternalWorldObject = {
          id,
          kind: 'red_mist',
          x: p.x,
          z: p.z,
          radius: CLASS_SKILL_TUNING.crimsonMistRadius,
          ownerId: p.id,
          active: true,
          expiresAt: now + CLASS_SKILL_TUNING.crimsonMistDurationSec * 1000,
          ttlSec: CLASS_SKILL_TUNING.crimsonMistDurationSec,
          label: '血雾',
          blocksSight: false,
          blocksMovement: false,
        };
        this.worldObjects.set(id, mist);
        this.aoiWorld.upsert(id, mist.x, mist.z);
        this.pushEvent('skill', `一片 10m 猩红血雾正在扩散，手电受到侵蚀！`, {
          actorId: p.id,
          x: mist.x,
          z: mist.z,
        });
        return true;
      }
    }
  }

  interact(playerId: string, targetId?: string): boolean {
    if (this.phase !== 'playing') return false;
    const p = this.players.get(playerId);
    if (!p || !p.alive || p.role !== 'human') return false;

    // 优先检查电话亭接听/中断（<= 3.2m）
    for (const obj of this.worldObjects.values()) {
      if (obj.kind !== 'phone_booth') continue;
      if (targetId && obj.id !== targetId) continue;
      if (dist(p.x, p.z, obj.x, obj.z) <= PHONE_INTERACT_RADIUS) {
        if (obj.ringing) {
          obj.ringing = false;
          // 定位最近一只 AI 林素秋并点亮其轮廓 4.0s
          let nearestGhost: InternalAiGhost | null = null;
          let bestGhostDist = Number.POSITIVE_INFINITY;
          for (const g of this.aiGhosts.values()) {
            const gd = dist(p.x, p.z, g.x, g.z);
            if (gd < bestGhostDist) {
              bestGhostDist = gd;
              nearestGhost = g;
            }
          }
          if (nearestGhost) {
            nearestGhost.revealedSec = Math.max(nearestGhost.revealedSec, 4.0);
            const zoneId = findZoneIdAt(nearestGhost.x, nearestGhost.z, this.map.zones);
            const zoneName =
              this.map.zones.find((z) => z.id === zoneId)?.name ?? '幸福里暗巷';
            this.pushEvent(
              'phone_clue',
              `「电话残音」听筒里滋滋作响：${nearestGhost.name} 正躲在「${zoneName}」附近！（已显形 4 秒）`,
              {
                actorId: p.id,
                targetId: p.id,
                x: obj.x,
                z: obj.z,
                channel: 'system',
                senderName: '1999公用电话',
              },
            );
            // 发出 14m 声纹并吸引附近非开局保护期内的鬼
            if (this.elapsedMatchSec >= OPENING_GRACE_SEC && bestGhostDist <= 28) {
              nearestGhost.focusX = obj.x;
              nearestGhost.focusZ = obj.z;
            }
          } else {
            this.pushEvent(
              'phone_answer',
              `${p.name} 挂断了 ${obj.label ?? '公用电话'}，听筒里只剩忙音。`,
              {
                actorId: p.id,
                x: obj.x,
                z: obj.z,
                channel: 'system',
              },
            );
          }
          this.pushRipple(obj.x, obj.z, 14, 'human', 'phone');
          return true;
        }
      }
    }

    // 否则推进附近封印节点一下
    let nearestNode: MpSealNodeSnapshot | null = null;
    let bestD = SEAL_INTERACT_RADIUS;
    for (const node of this.sealNodes.values()) {
      if (node.sealed) continue;
      if (targetId && node.id !== targetId) continue;
      const d = dist(p.x, p.z, node.x, node.z);
      if (d <= bestD) {
        bestD = d;
        nearestNode = node;
      }
    }
    if (nearestNode) {
      p.interactingNodeId = nearestNode.id;
      this.pushRipple(nearestNode.x, nearestNode.z, 7, 'human', 'seal');
      return true;
    }
    return false;
  }

  queueGhostClipPlay(
    playerId: string,
    clipId: string,
    targetPlayerId?: string,
    phoneBoothId?: string,
  ): boolean {
    const p = this.players.get(playerId);
    if (!p || p.role !== 'ghost') return false;
    let x = p.x;
    let z = p.z;
    if (phoneBoothId) {
      const booth = this.worldObjects.get(phoneBoothId);
      if (booth && booth.kind === 'phone_booth') {
        x = booth.x;
        z = booth.z;
        booth.ringing = true;
      }
    }
    this.pendingMimicRequests.push({
      clipId,
      sourceActorId: p.id,
      targetPlayerId,
      x,
      z,
      reason: '鬼玩家主动盗声播放',
    });
    this.pushRipple(x, z, 12, 'ghost', 'voice');
    return true;
  }

  applyLlmActions(actions: readonly LlmBrainAction[]): void {
    const now = this.nowFn();
    for (const action of actions) {
      switch (action.type) {
        case 'mimic_voice_clip': {
          // 严格校验 clipId 是否存在于已登记的 voiceClips 元数据中，防止播出“未知”空盗声包
          const exists = this.voiceClips.some((c) => c.id === action.clipId);
          if (!exists) {
            break;
          }
          let x = 0;
          let z = 0;
          const actor =
            this.aiGhosts.get(action.sourceActorId) ??
            this.players.get(action.sourceActorId) ??
            this.aiGhosts.values().next().value;
          if (actor) {
            x = actor.x;
            z = actor.z;
          }
          // 优先从最近电话亭或源头播放
          this.pendingMimicRequests.push({
            clipId: action.clipId,
            sourceActorId: actor?.id ?? action.sourceActorId,
            targetPlayerId: action.targetPlayerId,
            x,
            z,
            reason: action.reason,
          });
          this.pushRipple(x, z, 14, 'ai', 'phone');
          break;
        }
        case 'command_ghost_squad': {
          const buffSec = Math.max(0, Math.min(30, action.buffSpeedSec ?? 0));
          const focusZone = this.findZoneByQuery(action.focusArea);
          this.llmDirective = {
            id: this.nextId('dir'),
            directiveText: action.directiveText.slice(0, 120),
            focusArea: focusZone?.name ?? action.focusArea,
            buffSpeedSec: buffSec > 0 ? buffSec : undefined,
            targetPlayerIds: action.targetPlayerIds,
            createdAt: now,
            expiresAt: now + Math.max(12, buffSec + 10) * 1000,
          };
          for (const g of this.aiGhosts.values()) {
            if (buffSec > 0) g.buffedSec = Math.max(g.buffedSec, buffSec);
            if (focusZone) {
              g.focusX = focusZone.centerX;
              g.focusZ = focusZone.centerZ;
              g.state = 'rally';
            }
          }
          this.pushEvent('llm_directive', action.directiveText, {
            channel: 'ghost',
            senderName: '百鬼总指挥',
          });
          break;
        }
        case 'enact_supernatural_rule': {
          const durationSec = clamp(action.durationSec || 25, 10, 90);
          this.activeRule = {
            id: this.nextId('rule'),
            ruleText: action.ruleText.slice(0, 140),
            ruleKind: action.ruleKind || 'curfew',
            penalty: action.penalty || '阴气侵蚀',
            durationSec,
            enactedAt: now,
            expiresAt: now + durationSec * 1000,
            remainingSec: durationSec,
          };
          this.pushEvent('active_rule', `【怪谈铁律】${this.activeRule.ruleText}`, {
            channel: 'system',
            senderName: '幸福里公告栏',
          });
          break;
        }
        case 'trigger_zone_phenomenon': {
          const zone = this.findZoneByQuery(action.zoneId) ?? this.map.zones[0];
          const durationSec = clamp(action.durationSec || 12, 5, 45);
          const ev: MpPhenomenonEvent = {
            id: this.nextId('phen'),
            zoneId: zone.id,
            phenomenon: action.phenomenon,
            x: zone.centerX,
            z: zone.centerZ,
            radius: Math.max(zone.halfW, zone.halfD),
            durationSec,
            expiresAt: now + durationSec * 1000,
          };
          this.phenomena.set(ev.id, ev);
          if (action.phenomenon === 'red_mist') {
            const id = this.nextId('mist');
            const mist: InternalWorldObject = {
              id,
              kind: 'red_mist',
              x: zone.centerX,
              z: zone.centerZ,
              radius: 11,
              active: true,
              expiresAt: ev.expiresAt,
              ttlSec: durationSec,
              label: `${zone.name}血雾`,
              blocksSight: false,
              blocksMovement: false,
            };
            this.worldObjects.set(id, mist);
            this.aoiWorld.upsert(id, mist.x, mist.z);
          } else if (action.phenomenon === 'blackout') {
            const id = this.nextId('blk');
            const blk: InternalWorldObject = {
              id,
              kind: 'blackout_zone',
              x: zone.centerX,
              z: zone.centerZ,
              radius: Math.max(10, zone.halfW),
              active: true,
              expiresAt: ev.expiresAt,
              ttlSec: durationSec,
              label: `${zone.name}断电`,
              blocksSight: false,
              blocksMovement: false,
            };
            this.worldObjects.set(id, blk);
            this.aoiWorld.upsert(id, blk.x, blk.z);
          } else if (action.phenomenon === 'phone_ring') {
            const booth = this.findNearestPhoneBooth(zone.centerX, zone.centerZ);
            if (booth) {
              booth.ringing = true;
              this.pushRipple(booth.x, booth.z, 18, 'ai', 'phone');
            }
          } else if (action.phenomenon === 'fake_walls') {
            for (let k = 0; k < 2; k++) {
              const id = this.nextId('fw');
              const wall: InternalWorldObject = {
                id,
                kind: 'maze_wall',
                x: zone.centerX + (k === 0 ? -3.2 : 3.2),
                z: zone.centerZ + (k === 0 ? 1.8 : -1.8),
                radius: 1.9,
                width: 3.8,
                depth: 0.75,
                rotation: k === 0 ? 0 : Math.PI / 2,
                active: true,
                expiresAt: ev.expiresAt,
                ttlSec: durationSec,
                label: '鬼打墙',
                blocksSight: true,
                blocksMovement: true,
              };
              this.worldObjects.set(id, wall);
              this.aoiWorld.upsert(id, wall.x, wall.z);
            }
          }
          this.pushEvent(
            'phenomenon',
            `${zone.name}突现异象：${this.phenomenonLabel(action.phenomenon)}`,
            { x: zone.centerX, z: zone.centerZ, channel: 'system' },
          );
          break;
        }
        case 'whisper_deception': {
          this.pushEvent('whisper', action.message.slice(0, 140), {
            targetId: action.targetPlayerId,
            senderName: action.spoofSenderName.slice(0, 18) || '队友',
            channel: 'spoof',
            spoofed: true,
          });
          break;
        }
      }
    }
  }

  private phenomenonLabel(kind: MpPhenomenonEvent['phenomenon']): string {
    switch (kind) {
      case 'blackout':
        return '整片停电';
      case 'red_mist':
        return '红雾涌起';
      case 'phone_ring':
        return '电话连环响';
      case 'fake_walls':
        return '鬼打墙合拢';
    }
  }

  private findZoneByQuery(query: string) {
    const q = query.trim().toLowerCase();
    return (
      this.map.zones.find(
        (z) => z.id.toLowerCase() === q || z.name.toLowerCase().includes(q),
      ) ?? null
    );
  }

  private findNearestPhoneBooth(x: number, z: number): InternalWorldObject | null {
    let best: InternalWorldObject | null = null;
    let bestD = Number.POSITIVE_INFINITY;
    for (const obj of this.worldObjects.values()) {
      if (obj.kind !== 'phone_booth') continue;
      const d = dist(x, z, obj.x, obj.z);
      if (d < bestD) {
        bestD = d;
        best = obj;
      }
    }
    return best;
  }

  step(dtSec: number): void {
    const dt = clamp(dtSec, 0, 0.1);
    if (dt <= 0) return;

    this.tick++;
    const now = this.nowFn();

    if (this.phase === 'intro_ascend') {
      this.phaseRemainingSec = Math.max(0, this.phaseRemainingSec - dt);
      if (this.phaseRemainingSec <= 0) {
        this.phase = 'playing';
        this.pushEvent('phase_playing', '手电已亮，封印总表与各处符桩。', {
          channel: 'system',
        });
      }
      return;
    }

    if (this.phase !== 'playing') {
      return;
    }

    this.elapsedMatchSec += dt;

    // 清理过期动态世界物体与异象
    for (const [id, obj] of this.worldObjects) {
      if (obj.expiresAt && now >= obj.expiresAt) {
        this.worldObjects.delete(id);
        this.aoiWorld.remove(id);
      } else if (obj.expiresAt) {
        obj.ttlSec = Math.max(0, (obj.expiresAt - now) / 1000);
      }
    }
    for (const [id, phen] of this.phenomena) {
      if (now >= phen.expiresAt) {
        this.phenomena.delete(id);
      }
    }
    if (this.activeRule) {
      this.activeRule.remainingSec = Math.max(0, (this.activeRule.expiresAt - now) / 1000);
      if (now >= this.activeRule.expiresAt) {
        this.activeRule = null;
      }
    }
    if (this.llmDirective?.expiresAt && now >= this.llmDirective.expiresAt) {
      this.llmDirective = null;
    }
    this.ripples = this.ripples.filter((r) => now - r.createdAt <= RIPPLE_TTL_SEC * 1000);

    const obstacles = this.getEffectiveObstacles();

    // 收集活跃路灯与红雾
    const lamps: InternalWorldObject[] = [];
    const mists: InternalWorldObject[] = [];
    const wards: InternalWorldObject[] = [];
    for (const obj of this.worldObjects.values()) {
      if (!obj.active) continue;
      if (obj.kind === 'street_lamp') lamps.push(obj);
      else if (obj.kind === 'red_mist') mists.push(obj);
      else if (obj.kind === 'talisman_ward' && !obj.triggered) wards.push(obj);
    }

    // 重置封印计数
    for (const node of this.sealNodes.values()) {
      node.sealingByCount = 0;
      node.redMistAffected = false;
    }

    // 更新玩家
    for (const p of this.players.values()) {
      p.skillCooldownSec = Math.max(0, p.skillCooldownSec - dt);
      p.skillActiveSec = Math.max(0, p.skillActiveSec - dt);
      p.revealedSec = Math.max(0, p.revealedSec - dt);
      p.stunnedSec = Math.max(0, p.stunnedSec - dt);
      p.blindedSec = Math.max(0, p.blindedSec - dt);
      p.attackCooldownSec = Math.max(0, p.attackCooldownSec - dt);
      p.spawnGraceSec = Math.max(0, p.spawnGraceSec - dt);
      p.interactingNodeId = undefined;

      // 血雾致盲活人手电
      if (p.role === 'human' && p.alive) {
        for (const mist of mists) {
          if (dist(p.x, p.z, mist.x, mist.z) <= mist.radius) {
            p.blindedSec = Math.max(p.blindedSec, CLASS_SKILL_TUNING.crimsonMistBlindSec);
            p.flashlightOn = false;
            break;
          }
        }
        if (p.blindedSec <= 0) {
          p.flashlightOn = p.input.flashlightOn;
        }
      }

      // 移动解算
      if (p.stunnedSec > 0) {
        p.vx = 0;
        p.vz = 0;
      } else {
        const meta = getClassMeta(p.classId);
        let speed = meta.moveSpeed;
        if (p.input.sprint && p.role === 'human') speed *= 1.16;
        if (p.role === 'ghost') {
          for (const lamp of lamps) {
            if (dist(p.x, p.z, lamp.x, lamp.z) <= lamp.radius) {
              speed *= CLASS_SKILL_TUNING.electricianLampSlowFactor;
              break;
            }
          }
        }
        const mag = Math.hypot(p.input.moveX, p.input.moveZ);
        if (mag > 1e-4) {
          const nx = p.input.moveX / Math.max(1, mag);
          const nz = p.input.moveZ / Math.max(1, mag);
          p.vx = nx * speed;
          p.vz = nz * speed;
          const res = resolveCircleObstacles(
            p.x + p.vx * dt,
            p.z + p.vz * dt,
            p.role === 'ghost' ? GHOST_RADIUS : PLAYER_RADIUS,
            obstacles,
            this.map.mapHalfSize,
          );
          p.x = res.x;
          p.z = res.z;
          this.aoiPlayers.upsert(p.id, p.x, p.z);
        } else {
          p.vx = 0;
          p.vz = 0;
        }
      }
      p.yaw = p.input.aimYaw;
      p.pitch = clamp(p.input.pitch ?? 0, -1.4, 1.4);

      // 鬼玩家踩到朱砂符阵：定身 2.6s + 破伪装
      if (p.role === 'ghost') {
        for (const ward of wards) {
          if (ward.triggered) continue;
          if (dist(p.x, p.z, ward.x, ward.z) <= ward.radius) {
            ward.triggered = true;
            ward.active = false;
            this.worldObjects.delete(ward.id);
            this.aoiWorld.remove(ward.id);
            p.stunnedSec = Math.max(p.stunnedSec, CLASS_SKILL_TUNING.talismanStunSec);
            p.revealedSec = Math.max(p.revealedSec, 6.0);
            p.disguisedAsName = undefined;
            this.pushEvent('ward_trigger', `朱砂符阵镇住了 ${p.name}！`, {
              targetId: p.id,
              x: ward.x,
              z: ward.z,
            });
            break;
          }
        }
      }

      // 活人长按 E 封印节点
      if (p.role === 'human' && p.alive && p.input.interacting) {
        let targetNode: MpSealNodeSnapshot | null = null;
        let bestD = SEAL_INTERACT_RADIUS;
        for (const node of this.sealNodes.values()) {
          if (node.sealed) continue;
          const d = dist(p.x, p.z, node.x, node.z);
          if (d <= bestD) {
            bestD = d;
            targetNode = node;
          }
        }
        if (targetNode) {
          const mult = getClassMeta(p.classId).sealSpeedMultiplier || 1;
          const sealSec =
            this.players.size <= 4
              ? BASE_SOLO_SEAL_SEC
              : Math.min(this.scaling.sealDurationSec, 6.2);
          targetNode.progress = Math.min(
            1,
            targetNode.progress + (dt / sealSec) * mult,
          );
          targetNode.sealingByCount++;
          p.interactingNodeId = targetNode.id;
          if (targetNode.progress >= 1 && !targetNode.sealed) {
            targetNode.sealed = true;
            p.sealsCompleted++;
            this.pushRipple(targetNode.x, targetNode.z, 18, 'human', 'seal');
            this.pushEvent('seal_done', `${p.name} 封印了「${targetNode.label}」！`, {
              actorId: p.id,
              x: targetNode.x,
              z: targetNode.z,
            });
          }
        }
      }
    }

    // 红雾回退未完成封印节点
    for (const node of this.sealNodes.values()) {
      if (node.sealed) continue;
      for (const mist of mists) {
        if (dist(node.x, node.z, mist.x, mist.z) <= mist.radius) {
          node.redMistAffected = true;
          node.progress = Math.max(
            0,
            node.progress - CLASS_SKILL_TUNING.crimsonMistRegressPerSec * dt,
          );
          break;
        }
      }
    }

    // 更新 AI 林素秋
    this.updateAiGhosts(dt, obstacles, lamps, wards);

    // 感染判定（AI 鬼与玩家鬼触碰活人）
    this.checkInfections();

    // 胜负判定
    this.checkMatchEnd();
  }

  private updateAiGhosts(
    dt: number,
    obstacles: readonly DistrictRect[],
    lamps: readonly InternalWorldObject[],
    wards: readonly InternalWorldObject[],
  ): void {
    const humans: InternalPlayer[] = [];
    for (const p of this.players.values()) {
      if (p.role === 'human' && p.alive) humans.push(p);
    }

    for (const g of this.aiGhosts.values()) {
      g.stunnedSec = Math.max(0, g.stunnedSec - dt);
      g.revealedSec = Math.max(0, g.revealedSec - dt);
      g.buffedSec = Math.max(0, g.buffedSec - dt);
      g.attackCooldownSec = Math.max(0, g.attackCooldownSec - dt);
      g.mimicCooldownSec = Math.max(0, g.mimicCooldownSec - dt);

      if (g.stunnedSec > 0) {
        g.state = 'stunned';
        continue;
      }

      // 朱砂符阵拦截
      let triggeredWard = false;
      for (const ward of wards) {
        if (ward.triggered) continue;
        if (dist(g.x, g.z, ward.x, ward.z) <= ward.radius) {
          ward.triggered = true;
          ward.active = false;
          this.worldObjects.delete(ward.id);
          this.aoiWorld.remove(ward.id);
          g.stunnedSec = CLASS_SKILL_TUNING.talismanStunSec;
          g.revealedSec = 6.0;
          g.state = 'stunned';
          this.pushEvent('ward_trigger', `朱砂符阵定住了 ${g.name}！`, {
            targetId: g.id,
            x: ward.x,
            z: ward.z,
          });
          triggeredWard = true;
          break;
        }
      }
      if (triggeredWard) continue;

      let speed = this.scaling.ghostMoveSpeed;
      if (g.buffedSec > 0) speed *= 1.24;
      for (const lamp of lamps) {
        if (dist(g.x, g.z, lamp.x, lamp.z) <= lamp.radius) {
          speed *= CLASS_SKILL_TUNING.electricianLampSlowFactor;
          break;
        }
      }
      g.speed = speed;

      // 开局前 12s AI 林素秋保持外环巡逻，不直冲出生点（留足第一人称锁鼠标/辨向时间）
      const inOpeningGrace = this.elapsedMatchSec < OPENING_GRACE_SEC;
      let target: InternalPlayer | null = null;
      if (!inOpeningGrace) {
        let bestDist = this.scaling.ghostDetectRadius;
        for (const h of humans) {
          const d = dist(g.x, g.z, h.x, h.z);
          const effD = h.speaking ? d * 0.72 : d;
          if (effD < bestDist) {
            bestDist = effD;
            target = h;
          }
        }
      }

      let destX = g.x;
      let destZ = g.z;
      if (target) {
        g.state = 'chase';
        g.targetPlayerId = target.id;
        destX = target.x;
        destZ = target.z;
      } else if (!inOpeningGrace && g.focusX !== undefined && g.focusZ !== undefined) {
        g.state = 'rally';
        g.targetPlayerId = undefined;
        destX = g.focusX;
        destZ = g.focusZ;
        if (dist(g.x, g.z, destX, destZ) < 2.2) {
          g.focusX = undefined;
          g.focusZ = undefined;
        }
      } else {
        g.state = 'patrol';
        g.targetPlayerId = undefined;
        const anchors = this.map.patrolAnchors;
        if (anchors.length > 0) {
          const idx = inOpeningGrace && anchors.length > 1
            ? (g.patrolIndex % (anchors.length - 1)) + 1
            : g.patrolIndex % anchors.length;
          const anchor = anchors[idx];
          destX = anchor.x;
          destZ = anchor.z;
          if (dist(g.x, g.z, destX, destZ) < 2.5) {
            g.patrolIndex = inOpeningGrace && anchors.length > 1
              ? ((idx) % (anchors.length - 1)) + 1
              : (g.patrolIndex + 1) % anchors.length;
          }
        }
      }

      const dx = destX - g.x;
      const dz = destZ - g.z;
      const d = Math.hypot(dx, dz);
      if (d > 0.1) {
        const stepX = (dx / d) * speed * dt;
        const stepZ = (dz / d) * speed * dt;
        g.yaw = Math.atan2(dx, dz);
        const res = resolveCircleObstacles(
          g.x + stepX,
          g.z + stepZ,
          GHOST_RADIUS,
          obstacles,
          this.map.mapHalfSize,
        );
        g.x = res.x;
        g.z = res.z;
        this.aoiAiGhosts.upsert(g.id, g.x, g.z);
      }

      // 路过电话亭时概率触发盗声
      if (g.mimicCooldownSec <= 0 && this.voiceClips.length > 0) {
        const booth = this.findNearestPhoneBooth(g.x, g.z);
        if (booth && dist(g.x, g.z, booth.x, booth.z) < 4.5) {
          booth.ringing = true;
          g.activePhoneBoothId = booth.id;
          g.state = 'mimic_phone';
          g.mimicCooldownSec = 22;
          this.pendingMimicRequests.push({
            clipId: this.voiceClips[0].id,
            sourceActorId: g.id,
            x: booth.x,
            z: booth.z,
            reason: '林素秋借电话亭回放人声',
          });
        }
      }
    }
  }

  private checkInfections(): void {
    const victims: InternalPlayer[] = [];
    for (const p of this.players.values()) {
      if (p.role === 'human' && p.alive && p.spawnGraceSec <= 0) {
        victims.push(p);
      }
    }
    if (victims.length === 0) return;

    for (const victim of victims) {
      let infectedBy: { id: string; name: string; isPlayer: boolean } | null = null;

      for (const g of this.aiGhosts.values()) {
        if (g.stunnedSec > 0 || g.attackCooldownSec > 0) continue;
        if (dist(victim.x, victim.z, g.x, g.z) <= INFECTION_RADIUS) {
          g.attackCooldownSec = 1.2;
          infectedBy = { id: g.id, name: g.name, isPlayer: false };
          break;
        }
      }

      if (!infectedBy) {
        for (const p of this.players.values()) {
          if (p.id === victim.id || p.role !== 'ghost' || p.stunnedSec > 0 || p.attackCooldownSec > 0) {
            continue;
          }
          if (dist(victim.x, victim.z, p.x, p.z) <= INFECTION_RADIUS) {
            p.attackCooldownSec = 1.0;
            p.infections++;
            infectedBy = { id: p.id, name: p.name, isPlayer: true };
            break;
          }
        }
      }

      if (infectedBy) {
        this.convertHumanToGhost(victim, infectedBy.name);
      }
    }
  }

  convertHumanToGhost(victim: InternalPlayer | string, attackerName = '林素秋'): boolean {
    const p = typeof victim === 'string' ? this.players.get(victim) : victim;
    if (!p || p.role === 'ghost') return false;

    p.role = 'ghost';
    p.classId = GHOST_DEFAULT_CLASS;
    p.armbandColor = getPlayerArmbandColor(p.id, 'ghost');
    p.alive = true;
    p.awaitingReincarnation = true;
    p.flashlightOn = false;
    p.interactingNodeId = undefined;
    p.skillCooldownSec = 0;
    p.skillMaxCooldownSec = GHOST_CLASSES[GHOST_DEFAULT_CLASS].cooldownSec;
    p.convertedAtSec = this.elapsedMatchSec;
    this.assignDisguise(p);
    this.totalInfections++;

    this.pushEvent(
      'infected',
      `${p.name} 被 ${attackerName} 记入鬼签，立刻转生鬼阵营（按 1-4 选择鬼职业）！`,
      {
        targetId: p.id,
        x: p.x,
        z: p.z,
        channel: 'system',
      },
    );
    return true;
  }

  private checkMatchEnd(): void {
    if (this.phase !== 'playing') return;

    let sealedCount = 0;
    for (const node of this.sealNodes.values()) {
      if (node.sealed) sealedCount++;
    }
    let humanAliveCount = 0;
    for (const p of this.players.values()) {
      if (p.role === 'human' && p.alive) humanAliveCount++;
    }

    if (sealedCount >= this.scaling.sealTargetCount) {
      this.endMatch('humans_win', `已封印 ${sealedCount}/${this.scaling.sealTargetCount} 处符桩，晨光破晓！`);
    } else if (this.players.size > 0 && humanAliveCount === 0) {
      this.endMatch('ghosts_win', '全员已被记入百鬼夜签，幸福里彻底封锁。');
    }
  }

  private endMatch(winner: MpMatchResult['winner'], reason: string): void {
    this.phase = 'ended';
    this.phaseRemainingSec = 0;
    let sealedCount = 0;
    for (const node of this.sealNodes.values()) {
      if (node.sealed) sealedCount++;
    }
    this.matchResult = {
      winner,
      reason,
      durationSec: Math.round(this.elapsedMatchSec),
      sealsCompleted: sealedCount,
      sealTarget: this.scaling.sealTargetCount,
      totalInfections: this.totalInfections,
      players: Array.from(this.players.values()).map((p) => ({
        id: p.id,
        name: p.name,
        role: p.role,
        classId: p.classId,
        sealsCompleted: p.sealsCompleted,
        infections: p.infections,
        alive: p.alive,
        convertedAtSec: p.convertedAtSec,
      })),
    };
    this.pushEvent('match_end', reason, { channel: 'system' });
  }

  getMatchResult(): MpMatchResult | null {
    return this.matchResult;
  }

  drainEvents(): MpEventMessage[] {
    if (this.pendingEvents.length === 0) return [];
    const copy = this.pendingEvents.slice();
    this.pendingEvents.length = 0;
    return copy;
  }

  drainMimicRequests(): MimicPlayRequest[] {
    if (this.pendingMimicRequests.length === 0) return [];
    const copy = this.pendingMimicRequests.slice();
    this.pendingMimicRequests.length = 0;
    return copy;
  }

  getVoiceRecipients(
    senderId: string,
    radius = MP_VOICE_RADIUS,
    maxStreams = MP_VOICE_MAX_STREAMS,
  ): VoiceRecipient[] {
    const sender = this.players.get(senderId);
    if (!sender) return [];
    return this.getSpatialRecipients(sender.x, sender.z, radius, maxStreams, senderId);
  }

  getSpatialRecipients(
    x: number,
    z: number,
    radius = MP_VOICE_RADIUS,
    maxStreams = MP_VOICE_MAX_STREAMS,
    excludeId?: string,
  ): VoiceRecipient[] {
    const nearest = this.aoiPlayers.queryNearest(x, z, radius, maxStreams, excludeId);
    const obstacles = this.getEffectiveObstacles();
    return nearest.map((item) => ({
      playerId: item.id,
      relX: Number((x - item.x).toFixed(2)),
      relZ: Number((z - item.z).toFixed(2)),
      distance: Number(Math.sqrt(item.distSq).toFixed(2)),
      occluded: isSegmentBlockedByWalls(x, z, item.x, item.z, obstacles),
    }));
  }

  private toPlayerSnapshot(p: InternalPlayer, viewerId: string): MpPlayerSnapshot {
    const viewer = this.players.get(viewerId);
    const viewerIsHuman = !viewer || viewer.role === 'human';
    const viewerHasYinyang =
      viewer?.classId === 'yinyang_eye' && viewer.skillActiveSec > 0;
    const isSelf = p.id === viewerId;
    const isDisguisedPaintedSkin =
      p.role === 'ghost' &&
      p.classId === 'painted_skin' &&
      p.revealedSec <= 0 &&
      !viewerHasYinyang &&
      viewerIsHuman &&
      !isSelf;

    return {
      id: p.id,
      name: isDisguisedPaintedSkin && p.disguisedAsName ? p.disguisedAsName : p.name,
      role: isDisguisedPaintedSkin ? 'human' : p.role,
      classId:
        isDisguisedPaintedSkin && p.disguisedAsClassId
          ? p.disguisedAsClassId
          : p.classId,
      skinVariant: p.skinVariant,
      armbandColor: isDisguisedPaintedSkin
        ? getPlayerArmbandColor(p.disguisedAsPlayerId ?? p.id, 'human')
        : p.armbandColor,
      x: Number(p.x.toFixed(2)),
      z: Number(p.z.toFixed(2)),
      yaw: Number(p.yaw.toFixed(3)),
      pitch: Number(p.pitch.toFixed(3)),
      vx: Number(p.vx.toFixed(2)),
      vz: Number(p.vz.toFixed(2)),
      alive: p.alive,
      awaitingReincarnation: isSelf ? p.awaitingReincarnation : false,
      flashlightOn: p.flashlightOn,
      speaking: p.speaking,
      micLevel: Number(p.micLevel.toFixed(2)),
      skillCooldownSec: Number(p.skillCooldownSec.toFixed(2)),
      skillMaxCooldownSec: p.skillMaxCooldownSec,
      skillActiveSec: Number(p.skillActiveSec.toFixed(2)),
      disguisedAsName: !viewerIsHuman || isSelf ? p.disguisedAsName : undefined,
      disguisedAsPlayerId: !viewerIsHuman || isSelf ? p.disguisedAsPlayerId : undefined,
      disguisedAsClassId: !viewerIsHuman || isSelf ? p.disguisedAsClassId : undefined,
      revealed: p.revealedSec > 0,
      stunnedSec: Number(p.stunnedSec.toFixed(2)),
      blindedSec: Number(p.blindedSec.toFixed(2)),
      markedByYinyang: viewerHasYinyang && p.role === 'ghost' ? true : undefined,
      interactingNodeId: p.interactingNodeId,
      sealsCompleted: p.sealsCompleted,
      infections: p.infections,
      isHost: p.isHost,
    };
  }

  private toAiGhostSnapshot(g: InternalAiGhost, viewerId: string): MpAiGhostSnapshot {
    const viewer = this.players.get(viewerId);
    const viewerHasYinyang =
      viewer?.classId === 'yinyang_eye' && viewer.skillActiveSec > 0;
    return {
      id: g.id,
      name: g.name,
      x: Number(g.x.toFixed(2)),
      z: Number(g.z.toFixed(2)),
      yaw: Number(g.yaw.toFixed(3)),
      state: g.state,
      targetPlayerId: g.targetPlayerId,
      speed: Number(g.speed.toFixed(2)),
      stunnedSec: Number(g.stunnedSec.toFixed(2)),
      revealed: g.revealedSec > 0 || viewerHasYinyang,
      buffedSec: Number(g.buffedSec.toFixed(2)),
      markedByYinyang: viewerHasYinyang ? true : undefined,
      activePhoneBoothId: g.activePhoneBoothId,
    };
  }

  buildPlayerSnapshot(
    playerId: string,
    aoiRadius = MP_AOI_SNAPSHOT_RADIUS,
  ): MpSnapshotMessage {
    const viewer = this.players.get(playerId);
    const vx = viewer?.x ?? 0;
    const vz = viewer?.z ?? 0;
    const viewerHasYinyang =
      viewer?.classId === 'yinyang_eye' && viewer.skillActiveSec > 0;
    const effectiveRadius = viewerHasYinyang ? aoiRadius * 1.25 : aoiRadius;

    // 经 16m AOI 网格裁剪玩家（保证自身始终在内）
    const nearbyPlayerIds = new Set(
      this.aoiPlayers.queryRadius(vx, vz, effectiveRadius).map((r) => r.id),
    );
    if (viewer) nearbyPlayerIds.add(viewer.id);

    const players: MpPlayerSnapshot[] = [];
    if (this.phase === 'lobby') {
      // 大厅阶段需要看到全量玩家列表
      for (const p of this.players.values()) {
        players.push(this.toPlayerSnapshot(p, playerId));
      }
    } else {
      for (const id of nearbyPlayerIds) {
        const p = this.players.get(id);
        if (p) players.push(this.toPlayerSnapshot(p, playerId));
      }
    }

    // 经 AOI 裁剪 AI 林素秋
    const aiGhosts: MpAiGhostSnapshot[] = [];
    for (const r of this.aoiAiGhosts.queryRadius(vx, vz, effectiveRadius)) {
      const g = this.aiGhosts.get(r.id);
      if (g) aiGhosts.push(this.toAiGhostSnapshot(g, playerId));
    }

    // 经 AOI 裁剪世界物体（迷墙/符阵/红雾/路灯/电话亭）
    const worldObjects: MpWorldObjectSnapshot[] = [];
    for (const r of this.aoiWorld.queryRadius(vx, vz, effectiveRadius + 6)) {
      const obj = this.worldObjects.get(r.id);
      if (!obj) continue;
      worldObjects.push({
        id: obj.id,
        kind: obj.kind,
        x: Number(obj.x.toFixed(2)),
        z: Number(obj.z.toFixed(2)),
        radius: obj.radius,
        width: obj.width,
        depth: obj.depth,
        rotation: obj.rotation,
        ownerId: obj.ownerId,
        active: obj.active,
        expiresAt: obj.expiresAt,
        ttlSec: obj.ttlSec,
        triggered: obj.triggered,
        ringing: obj.ringing,
        label: obj.label,
      });
    }

    const threat = this.getThreatSummary();
    const isGhostViewer = viewer?.role === 'ghost';

    return {
      type: 'snapshot',
      tick: this.tick,
      serverTime: this.nowFn(),
      phase: this.phase,
      phaseRemainingSec: Number(this.phaseRemainingSec.toFixed(2)),
      mapSize: this.map.mapSize,
      mapHalfSize: this.map.mapHalfSize,
      ringCount: this.map.ringCount,
      threat,
      selfState: viewer ? this.toPlayerSnapshot(viewer, playerId) : undefined,
      players,
      aiGhosts,
      sealNodes: Array.from(this.sealNodes.values()).map((n) => ({ ...n })),
      worldObjects,
      activeRule: this.activeRule ? { ...this.activeRule } : null,
      llmDirective: isGhostViewer && this.llmDirective ? { ...this.llmDirective } : null,
      phenomena: Array.from(this.phenomena.values()).map((ev) => ({ ...ev })),
      ripples: this.ripples.slice(),
      voiceClips: isGhostViewer ? this.voiceClips.slice(0, 12) : undefined,
      totalPlayers: this.players.size,
      humanAliveCount: threat.humanAliveCount,
      ghostCount: threat.ghostCount,
      sealedCount: threat.sealCompletedCount,
      sealTargetCount: threat.sealTargetCount,
    };
  }

  getAllPlayerSnapshots(): MpPlayerSnapshot[] {
    const hostId = this.getHostId() ?? '';
    return Array.from(this.players.values()).map((p) => this.toPlayerSnapshot(p, hostId));
  }

  getBrainContext(): MpBrainContext {
    const threat = this.getThreatSummary();
    const humans: MpBrainContext['humans'] = [];
    const ghosts: MpBrainContext['ghosts'] = [];

    for (const p of this.players.values()) {
      if (p.role === 'human' && p.alive) {
        humans.push({
          id: p.id,
          name: p.name,
          classId: isHumanClass(p.classId) ? p.classId : HUMAN_DEFAULT_CLASS,
          x: Number(p.x.toFixed(1)),
          z: Number(p.z.toFixed(1)),
          zoneId: findZoneIdAt(p.x, p.z, this.map.zones),
          flashlightOn: p.flashlightOn,
          speaking: p.speaking,
          sealsCompleted: p.sealsCompleted,
        });
      } else if (p.role === 'ghost') {
        ghosts.push({
          id: p.id,
          name: p.name,
          classId: isGhostClass(p.classId) ? p.classId : GHOST_DEFAULT_CLASS,
          x: Number(p.x.toFixed(1)),
          z: Number(p.z.toFixed(1)),
          state: p.stunnedSec > 0 ? 'stunned' : 'hunting',
        });
      }
    }

    for (const g of this.aiGhosts.values()) {
      ghosts.push({
        id: g.id,
        name: g.name,
        classId: 'ai_lin_suqiu',
        x: Number(g.x.toFixed(1)),
        z: Number(g.z.toFixed(1)),
        state: g.state,
      });
    }

    const phoneBooths: MpBrainContext['phoneBooths'] = [];
    for (const obj of this.worldObjects.values()) {
      if (obj.kind === 'phone_booth') {
        phoneBooths.push({
          id: obj.id,
          x: obj.x,
          z: obj.z,
          zoneId: findZoneIdAt(obj.x, obj.z, this.map.zones),
          ringing: Boolean(obj.ringing),
        });
      }
    }

    return {
      roomCode: this.roomCode,
      phase: this.phase,
      elapsedSec: Math.round(this.elapsedMatchSec),
      playerCount: threat.playerCount,
      threatTier: threat.threatTier,
      humanAliveCount: threat.humanAliveCount,
      ghostCount: threat.ghostCount,
      aiGhostCount: threat.aiGhostCount,
      sealsCompleted: threat.sealCompletedCount,
      sealTarget: threat.sealTargetCount,
      mapSize: this.map.mapSize,
      activeRule: this.activeRule ? { ...this.activeRule } : null,
      zones: this.map.zones.map((z) => ({
        id: z.id,
        name: z.name,
        ring: z.ring,
        centerX: z.centerX,
        centerZ: z.centerZ,
      })),
      humans,
      ghosts,
      sealNodes: Array.from(this.sealNodes.values()).map((n) => ({
        id: n.id,
        zoneId: n.zoneId,
        label: n.label,
        progress: Number(n.progress.toFixed(2)),
        sealed: n.sealed,
        sealingByCount: n.sealingByCount,
      })),
      phoneBooths,
      voiceClips: this.voiceClips.slice(0, 12),
      recentEvents: this.recentEvents.slice(-8),
    };
  }
}
