'use strict';

const os = require('node:os');
const crypto = require('node:crypto');
const { createWsHttpServer, MAX_PAYLOAD_BYTES } = require('./rfc6455.cjs');

let cachedBundle = null;
function loadCoreBundle() {
  if (!cachedBundle) {
    cachedBundle = require('./mpCoreBundle.cjs');
  }
  return cachedBundle;
}

const DEFAULT_PORT = 4040;
const TICK_INTERVAL_MS = 50; // 20 Hz fixed step
const LOBBY_SNAPSHOT_EVERY_TICKS = 5; // 4 Hz in lobby
const MIN_EVENT_BRAIN_COOLDOWN_MS = 2500;
const MIN_BRAIN_INTERVAL_MS = 3500;

function getLocalLanIPv4s() {
  const ifaces = os.networkInterfaces();
  const ips = [];
  for (const name of Object.keys(ifaces)) {
    const entries = ifaces[name] || [];
    for (const info of entries) {
      if (!info || info.internal) continue;
      if (info.family !== 'IPv4' && info.family !== 4) continue;
      if (info.address && !ips.includes(info.address)) {
        ips.push(info.address);
      }
    }
  }
  ips.sort((a, b) => {
    const rank = (ip) => {
      if (ip.startsWith('192.168.')) return 0;
      if (ip.startsWith('10.')) return 1;
      if (ip.startsWith('172.')) return 2;
      return 3;
    };
    return rank(a) - rank(b) || a.localeCompare(b);
  });
  return ips;
}

function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  const bytes = crypto.randomBytes(3);
  for (let i = 0; i < 3; i += 1) {
    suffix += chars[bytes[i] % chars.length];
  }
  return `404-${suffix}`;
}

async function verifyLlmConfig(rawConfig, fetchImpl) {
  const core = loadCoreBundle();
  const shape = core.validateLlmConfigShape(rawConfig);
  if (!shape.ok) {
    return {
      ok: false,
      statusCode: 400,
      latencyMs: 0,
      model: rawConfig && typeof rawConfig.model === 'string' ? rawConfig.model : '',
      error: shape.error,
    };
  }
  const res = await core.verifyLlmApiConfig(shape.config, fetchImpl || globalThis.fetch);
  if (!res.ok) {
    return { ...res, statusCode: 502 };
  }
  return { ...res, statusCode: 200 };
}

/**
 * Create a self-contained RFC 6455 multiplayer host instance.
 * Enforces mandatory cloud LLM API configuration (and live verification unless skipLlmVerify=true).
 */
async function createMultiplayerHost(options = {}) {
  const core = loadCoreBundle();
  const shape = core.validateLlmConfigShape(options.llmConfig);
  if (!shape.ok) {
    throw new Error(shape.error);
  }
  const llmConfig = shape.config;
  const fetchImpl = options.fetchImpl || globalThis.fetch;

  let llmVerified = false;
  if (!options.skipLlmVerify) {
    const verifyRes = await core.verifyLlmApiConfig(llmConfig, fetchImpl);
    if (!verifyRes.ok) {
      throw new Error(`云端 LLM 鬼脑校验失败：${verifyRes.error || '未知错误'}`);
    }
    llmVerified = true;
  }

  const roomCode =
    typeof options.roomCode === 'string' && options.roomCode.trim()
      ? options.roomCode.trim()
      : generateRoomCode();
  const password =
    typeof options.password === 'string' && options.password.length > 0
      ? options.password
      : '';
  const listenHost =
    typeof options.host === 'string' && options.host.trim()
      ? options.host.trim()
      : '0.0.0.0';
  const requestedPort =
    typeof options.port === 'number' && Number.isFinite(options.port) && options.port >= 0
      ? Math.floor(options.port)
      : core.DEFAULT_MP_PORT || DEFAULT_PORT;

  const sim = new core.DistrictRoomSim({ roomCode });
  const voiceVault = new core.VoiceVault();
  const brain = new core.LlmGhostBrainDirector(llmConfig, {
    timeoutMs: options.brainTimeoutMs || 15000,
    maxRetries: 1,
  });

  const connByPlayerId = new Map();
  const playerByConnId = new Map();

  let actualPort = requestedPort;
  let tickTimer = null;
  let lastStepAt = Date.now();
  let lastBrainTickAt = 0;
  let urgentBrainRequested = false;
  let lastPhase = sim.getPhase();
  let matchResultSent = false;
  let closed = false;
  let tickCounter = 0;

  function sendJsonToPlayer(playerId, payload, dropIfBuffered = false) {
    const conn = connByPlayerId.get(playerId);
    if (conn && conn.isOpen) {
      return conn.sendJson(payload, dropIfBuffered);
    }
    return false;
  }

  function broadcastToPlayers(payload, predicate = null, dropIfBuffered = false) {
    const serialized = JSON.stringify(payload);
    for (const [playerId, conn] of connByPlayerId) {
      if (!conn || !conn.isOpen) continue;
      if (predicate) {
        const p = sim.getAllPlayerSnapshots().find((x) => x.id === playerId);
        if (!predicate(p, playerId)) continue;
      }
      conn.sendText(serialized, dropIfBuffered);
    }
  }

  function getPlayerRole(playerId) {
    const snap = sim.buildPlayerSnapshot(playerId, 1);
    return snap.selfState ? snap.selfState.role : 'human';
  }

  function broadcastToGhosts(payload) {
    const serialized = JSON.stringify(payload);
    for (const [playerId, conn] of connByPlayerId) {
      if (!conn || !conn.isOpen) continue;
      if (getPlayerRole(playerId) === 'ghost') {
        conn.sendText(serialized);
      }
    }
  }

  function emitSystemError(conn, code, message) {
    conn.sendJson({ type: 'error', code, message });
  }

  function pushLobbySnapshots() {
    for (const [playerId, conn] of connByPlayerId) {
      if (!conn || !conn.isOpen) continue;
      conn.sendJson(sim.buildPlayerSnapshot(playerId, core.MP_AOI_SNAPSHOT_RADIUS), true);
    }
  }

  async function maybeRunBrainTick(nowMs) {
    if (closed) return;
    if (sim.getPhase() !== 'playing') return;

    const threat = sim.getThreatSummary();
    const configuredInterval =
      typeof options.brainTickIntervalMs === 'number' && options.brainTickIntervalMs > 0
        ? options.brainTickIntervalMs
        : Math.max(MIN_BRAIN_INTERVAL_MS, Math.round((threat.llmIntervalSec || 10) * 1000));

    const elapsed = nowMs - lastBrainTickAt;
    const dueByTimer = elapsed >= configuredInterval;
    const dueByUrgent = urgentBrainRequested && elapsed >= MIN_EVENT_BRAIN_COOLDOWN_MS;
    if (!dueByTimer && !dueByUrgent) return;

    const status = brain.getStatus();
    if (status.inFlight) return;

    lastBrainTickAt = nowMs;
    urgentBrainRequested = false;

    const ctx = sim.getBrainContext();
    // Refresh voice clips with VoiceVault summaries (includes ageSec, excludes audio binaries)
    ctx.voiceClips = voiceVault.summarizeForBrain(12, nowMs);

    try {
      const result = await brain.requestTick(ctx, fetchImpl);
      if (closed) return;
      if (!result || result.skipped) return;

      if (!result.ok) {
        if (result.error) {
          broadcastToPlayers({
            type: 'event',
            eventKind: 'llm_error',
            text: `云端鬼脑暂时失联：${result.error}`,
            channel: 'system',
            ts: Date.now(),
          });
        }
        return;
      }

      if (Array.isArray(result.actions) && result.actions.length > 0) {
        sim.applyLlmActions(result.actions);

        for (const action of result.actions) {
          if (action.type === 'command_ghost_squad') {
            broadcastToGhosts({
              type: 'llm_directive',
              directive: {
                id: `dir-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
                directiveText: action.directiveText,
                focusArea: action.focusArea,
                buffSpeedSec: action.buffSpeedSec,
                targetPlayerIds: action.targetPlayerIds,
                createdAt: Date.now(),
              },
            });
          } else if (action.type === 'enact_supernatural_rule') {
            const hostSnap = sim.getHostId()
              ? sim.buildPlayerSnapshot(sim.getHostId(), 1)
              : null;
            broadcastToPlayers({
              type: 'active_rule',
              rule: (hostSnap && hostSnap.activeRule) || {
                id: `rule-${Date.now()}`,
                ruleText: action.ruleText,
                ruleKind: action.ruleKind,
                penalty: action.penalty,
                durationSec: action.durationSec,
                enactedAt: Date.now(),
                expiresAt: Date.now() + action.durationSec * 1000,
                remainingSec: action.durationSec,
              },
            });
          }
        }
      }
    } catch (err) {
      if (!closed) {
        console.warn('[mp-server] LLM ghost brain tick failed:', err && err.message ? err.message : err);
      }
    }
  }

  function flushSimOutputs() {
    // 1. Drain events
    const events = sim.drainEvents();
    for (const ev of events) {
      if (
        ev.eventKind === 'infection' ||
        ev.eventKind === 'seal_complete' ||
        ev.eventKind === 'match_start'
      ) {
        urgentBrainRequested = true;
      }
      if (ev.targetId) {
        sendJsonToPlayer(ev.targetId, ev);
      } else if (ev.channel === 'ghost') {
        broadcastToGhosts(ev);
      } else {
        broadcastToPlayers(ev);
      }
    }

    // 2. Drain VoiceVault mimic playbacks
    const mimics = sim.drainMimicRequests();
    for (const req of mimics) {
      const clip = voiceVault.markPlayed(req.clipId) || voiceVault.getClip(req.clipId);
      const recipients = sim.getSpatialRecipients(
        req.x,
        req.z,
        core.MP_VOICE_RADIUS + 8,
        core.MP_VOICE_MAX_STREAMS
      );
      for (const rec of recipients) {
        sendJsonToPlayer(
          rec.playerId,
          {
            type: 'voice_mimic_play',
            clipId: req.clipId,
            ownerName: clip ? clip.ownerName : '未知',
            transcript: clip ? clip.transcript : '',
            x: req.x,
            z: req.z,
            relX: rec.relX,
            relZ: rec.relZ,
            distance: rec.distance,
            occluded: rec.occluded,
            sourceActorId: req.sourceActorId,
            audioBase64: clip ? clip.base64Audio : undefined,
            mimeType: clip ? clip.mimeType : undefined,
          },
          true
        );
      }
    }

    // 3. Match end transition
    const currentPhase = sim.getPhase();
    if (currentPhase === 'ended' && !matchResultSent) {
      const result = sim.getMatchResult();
      if (result) {
        matchResultSent = true;
        broadcastToPlayers({ type: 'match_result', result });
      }
    } else if (currentPhase !== 'ended') {
      matchResultSent = false;
    }

    // 4. Immediately trigger brain on intro_ascend -> playing transition
    if (lastPhase !== 'playing' && currentPhase === 'playing') {
      lastBrainTickAt = 0;
      urgentBrainRequested = true;
    }
    lastPhase = currentPhase;
  }

  function handleClientMessage(conn, rawText) {
    let msg;
    try {
      msg = JSON.parse(rawText);
    } catch {
      emitSystemError(conn, 'BAD_JSON', '消息格式错误：必须是合法 JSON。');
      return;
    }
    if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') {
      emitSystemError(conn, 'BAD_MESSAGE', '缺少消息 type 字段。');
      return;
    }

    if (msg.type === 'ping') {
      conn.sendJson({ type: 'pong', ts: Number(msg.ts || 0), serverTime: Date.now() });
      return;
    }

    const existingPlayerId = playerByConnId.get(conn.id);

    if (msg.type === 'join') {
      if (existingPlayerId) {
        emitSystemError(conn, 'ALREADY_JOINED', '该连接已加入房间。');
        return;
      }
      if (password && String(msg.password || '') !== password) {
        emitSystemError(conn, 'BAD_PASSWORD', '房间密码错误。');
        conn.close(4001, 'Invalid room password');
        return;
      }
      const playerId = `p-${crypto.randomUUID().slice(0, 8)}`;
      const cleanName = String(msg.name || '无名抄表员').trim().slice(0, 24) || '无名抄表员';
      const selfSnap = sim.addPlayer(playerId, cleanName, msg.preferredClass);

      playerByConnId.set(conn.id, playerId);
      connByPlayerId.set(playerId, conn);

      const lanIps = getLocalLanIPv4s();
      const hostSnap = sim.buildPlayerSnapshot(playerId, core.MP_AOI_SNAPSHOT_RADIUS);
      conn.sendJson({
        type: 'welcome',
        playerId,
        roomCode,
        isHost: Boolean(selfSnap.isHost),
        phase: hostSnap.phase,
        phaseRemainingSec: hostSnap.phaseRemainingSec,
        mapSize: hostSnap.mapSize,
        mapHalfSize: hostSnap.mapHalfSize,
        ringCount: hostSnap.ringCount,
        lanIps,
        serverTime: Date.now(),
        players: sim.getAllPlayerSnapshots(),
        threat: sim.getThreatSummary(),
        clips: voiceVault.getAllMeta(12),
        llmModel: llmConfig.model,
        activeRule: hostSnap.activeRule,
      });

      broadcastToPlayers({
        type: 'event',
        eventKind: 'join',
        text: `${cleanName} 推开了 4 号楼的铁门。`,
        actorId: playerId,
        channel: 'system',
        ts: Date.now(),
      });
      pushLobbySnapshots();
      return;
    }

    if (!existingPlayerId) {
      emitSystemError(conn, 'NOT_JOINED', '请先发送 join 加入房间。');
      return;
    }

    const playerId = existingPlayerId;

    switch (msg.type) {
      case 'select_class': {
        const ok = sim.selectClass(playerId, msg.classId);
        if (!ok) {
          emitSystemError(conn, 'CLASS_REJECTED', '当前状态无法切换该职业。');
          return;
        }
        pushLobbySnapshots();
        break;
      }

      case 'start_match': {
        const ok = sim.startMatch(playerId);
        if (!ok) {
          emitSystemError(conn, 'START_REJECTED', '仅房主可在大厅或结算后开启对局。');
          return;
        }
        matchResultSent = false;
        flushSimOutputs();
        pushLobbySnapshots();
        break;
      }

      case 'input': {
        sim.applyInput(playerId, msg);
        break;
      }

      case 'use_skill': {
        const ok = sim.useSkill(playerId, {
          targetX: msg.targetX,
          targetZ: msg.targetZ,
          targetPlayerId: msg.targetPlayerId,
        });
        if (ok) {
          flushSimOutputs();
        }
        break;
      }

      case 'interact': {
        const ok = sim.interact(playerId, msg.targetId);
        if (ok) {
          flushSimOutputs();
        }
        break;
      }

      case 'chat': {
        const text = String(msg.text || '').trim().slice(0, 140);
        if (!text) break;
        const self = sim.buildPlayerSnapshot(playerId, 1).selfState;
        const channel = msg.channel === 'ghost' && self && self.role === 'ghost' ? 'ghost' : 'all';
        const ev = {
          type: 'event',
          eventKind: 'chat',
          actorId: playerId,
          senderName: self ? self.name : '未知',
          text,
          channel,
          ts: Date.now(),
        };
        if (channel === 'ghost') {
          broadcastToGhosts(ev);
        } else {
          broadcastToPlayers(ev);
        }
        break;
      }

      case 'voice_frame': {
        const level = Number(msg.level || 0);
        const speaking = Boolean(msg.speaking);
        sim.setPlayerVoiceState(playerId, speaking, level);
        if (!msg.audioBase64 || typeof msg.audioBase64 !== 'string') break;

        const self = sim.buildPlayerSnapshot(playerId, 1).selfState;
        const senderName = self ? self.name : '未知';
        const recipients = sim.getVoiceRecipients(
          playerId,
          core.MP_VOICE_RADIUS,
          core.MP_VOICE_MAX_STREAMS
        );
        for (const rec of recipients) {
          sendJsonToPlayer(
            rec.playerId,
            {
              type: 'voice_relay',
              senderId: playerId,
              senderName,
              audioBase64: msg.audioBase64,
              mimeType: typeof msg.mimeType === 'string' ? msg.mimeType : 'audio/webm;codecs=opus',
              relX: rec.relX,
              relZ: rec.relZ,
              distance: rec.distance,
              occluded: rec.occluded,
              isMimic: false,
              level,
            },
            true
          );
        }
        break;
      }

      case 'voice_clip_upload': {
        if (typeof msg.audioBase64 !== 'string' || !msg.audioBase64.trim()) break;
        const self = sim.buildPlayerSnapshot(playerId, 1).selfState;
        const clip = voiceVault.addClip({
          ownerId: playerId,
          ownerName: self ? self.name : '未知',
          base64Audio: msg.audioBase64,
          mimeType: typeof msg.mimeType === 'string' ? msg.mimeType : 'audio/webm;codecs=opus',
          durationMs: Number(msg.durationMs || 2000),
        });
        if (!clip) break;
        const initialMeta = core.toVoiceClipMeta(clip);
        sim.registerVoiceClip(initialMeta);
        broadcastToGhosts({ type: 'voice_clip_ready', clip: initialMeta });

        // 异步调用云端 STT / 多模态直听转写并更新 VoiceVault
        Promise.resolve()
          .then(() => core.transcribeVoiceClip(clip, llmConfig, fetchImpl))
          .then((res) => {
            if (closed || !res || !res.ok) return;
            voiceVault.updateTranscript(clip.id, res.transcript, res.tags);
            const updated = voiceVault.getClip(clip.id, false);
            if (!updated) return;
            const meta = core.toVoiceClipMeta(updated);
            sim.registerVoiceClip(meta);
            broadcastToGhosts({ type: 'voice_clip_ready', clip: meta });
          })
          .catch((err) => {
            console.warn('[mp-server] Voice clip transcription failed:', err && err.message ? err.message : err);
          });
        break;
      }

      case 'ghost_play_clip': {
        const ok = sim.queueGhostClipPlay(
          playerId,
          String(msg.clipId || ''),
          msg.targetPlayerId,
          msg.phoneBoothId
        );
        if (ok) {
          flushSimOutputs();
        }
        break;
      }

      default: {
        emitSystemError(conn, 'UNKNOWN_TYPE', `未知消息类型：${msg.type}`);
      }
    }
  }

  const wsHttp = createWsHttpServer({
    maxPayloadBytes: core.MP_WS_MAX_BYTES || MAX_PAYLOAD_BYTES,
    pingIntervalMs: options.pingIntervalMs ?? 20000,
    onHealth: () => {
      const threat = sim.getThreatSummary();
      return {
        running: !closed,
        roomCode,
        phase: sim.getPhase(),
        playerCount: sim.getPlayerCount(),
        mapSize: threat.mapSize,
        threatTier: threat.threatTier,
        llmModel: llmConfig.model,
        sttMode: llmConfig.sttMode,
      };
    },
    onVerifyLlm: (body) => verifyLlmConfig(body, fetchImpl),
    onConnection: (conn) => {
      conn.on('message', (text) => handleClientMessage(conn, text));
      conn.on('close', () => {
        const playerId = playerByConnId.get(conn.id);
        playerByConnId.delete(conn.id);
        if (playerId) {
          connByPlayerId.delete(playerId);
          const removedSnap = sim.buildPlayerSnapshot(playerId, 1).selfState;
          sim.removePlayer(playerId);
          if (removedSnap) {
            broadcastToPlayers({
              type: 'event',
              eventKind: 'leave',
              text: `${removedSnap.name} 离开了 4 号楼。`,
              actorId: playerId,
              channel: 'system',
              ts: Date.now(),
            });
          }
          pushLobbySnapshots();
        }
      });
    },
  });

  actualPort = await wsHttp.listen(requestedPort, listenHost);

  tickTimer = setInterval(() => {
    if (closed) return;
    const now = Date.now();
    const dtSec = Math.min(0.1, Math.max(0.001, (now - lastStepAt) / 1000));
    lastStepAt = now;
    tickCounter += 1;

    sim.step(dtSec);
    flushSimOutputs();

    const phase = sim.getPhase();
    if (phase === 'playing' || phase === 'intro_ascend') {
      for (const [playerId, conn] of connByPlayerId) {
        if (!conn || !conn.isOpen) continue;
        conn.sendJson(sim.buildPlayerSnapshot(playerId, core.MP_AOI_SNAPSHOT_RADIUS), true);
      }
    } else if (tickCounter % LOBBY_SNAPSHOT_EVERY_TICKS === 0) {
      pushLobbySnapshots();
    }

    if (phase === 'playing') {
      void maybeRunBrainTick(now);
    }
  }, TICK_INTERVAL_MS);
  if (typeof tickTimer.unref === 'function') tickTimer.unref();

  function getStatus() {
    const lanIps = getLocalLanIPv4s();
    const threat = sim.getThreatSummary();
    return {
      running: !closed,
      port: actualPort,
      roomCode,
      wsUrl: `ws://127.0.0.1:${actualPort}`,
      lanUrls: lanIps.map((ip) => `ws://${ip}:${actualPort}`),
      playerCount: sim.getPlayerCount(),
      phase: sim.getPhase(),
      mapSize: threat.mapSize,
      threatTier: threat.threatTier,
      llmModel: llmConfig.model,
      llmOk: llmVerified || !options.skipLlmVerify ? llmVerified : false,
      sttMode: llmConfig.sttMode,
      brainStatus: brain.getStatus(),
    };
  }

  async function stop() {
    if (closed) return;
    closed = true;
    if (tickTimer) {
      clearInterval(tickTimer);
      tickTimer = null;
    }
    await wsHttp.close();
    connByPlayerId.clear();
    playerByConnId.clear();
  }

  return {
    getStatus,
    stop,
    getPort: () => actualPort,
    _sim: sim,
    _voiceVault: voiceVault,
    _brain: brain,
  };
}

let activeHost = null;

async function startHostServer(options = {}) {
  if (activeHost) {
    await activeHost.stop();
    activeHost = null;
  }
  activeHost = await createMultiplayerHost(options);
  return activeHost.getStatus();
}

async function stopHostServer() {
  if (!activeHost) {
    return { ok: true, running: false };
  }
  const host = activeHost;
  activeHost = null;
  await host.stop();
  return { ok: true, running: false };
}

function getHostStatus() {
  if (!activeHost) {
    return {
      running: false,
      port: 0,
      roomCode: '',
      wsUrl: '',
      lanUrls: [],
      playerCount: 0,
      phase: 'idle',
      llmOk: false,
    };
  }
  return activeHost.getStatus();
}

module.exports = {
  getLocalLanIPv4s,
  verifyLlmConfig,
  createMultiplayerHost,
  startHostServer,
  stopHostServer,
  getHostStatus,
};
