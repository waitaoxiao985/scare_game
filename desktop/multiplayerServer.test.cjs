'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const crypto = require('node:crypto');
const http = require('node:http');

const {
  MAX_PAYLOAD_BYTES,
  OPCODE_CONTINUATION,
  OPCODE_TEXT,
  OPCODE_BINARY,
  OPCODE_PING,
  OPCODE_CLOSE,
  computeAcceptKey,
  encodeFrame,
  FrameParser,
  createWsHttpServer,
} = require('./rfc6455.cjs');

const {
  createMultiplayerHost,
  verifyLlmConfig,
} = require('./multiplayerServer.cjs');

function encodeClientFrame(opcode, payload, fin = true) {
  const data = Buffer.isBuffer(payload)
    ? payload
    : Buffer.from(payload == null ? '' : String(payload), 'utf8');
  const maskKey = crypto.randomBytes(4);
  const raw = encodeFrame(opcode, data, maskKey);
  if (!fin) {
    raw[0] = raw[0] & 0x7f; // clear FIN bit
  }
  return raw;
}

/**
 * Minimal RFC 6455 client over raw node:net socket (zero external deps).
 */
async function connectRawWs(port, host = '127.0.0.1') {
  const socket = net.createConnection({ port, host });
  await new Promise((resolve, reject) => {
    socket.once('connect', resolve);
    socket.once('error', reject);
  });

  const wsKey = crypto.randomBytes(16).toString('base64');
  const expectedAccept = computeAcceptKey(wsKey);

  socket.write(
    `GET / HTTP/1.1\r\n` +
      `Host: ${host}:${port}\r\n` +
      `Upgrade: websocket\r\n` +
      `Connection: Upgrade\r\n` +
      `Sec-WebSocket-Key: ${wsKey}\r\n` +
      `Sec-WebSocket-Version: 13\r\n\r\n`
  );

  const parser = new FrameParser({ maxPayloadBytes: MAX_PAYLOAD_BYTES, requireMask: false });
  const inbox = [];
  const waiters = [];
  let handshakeDone = false;
  let handshakeBuf = Buffer.alloc(0);

  function pushMsg(msg) {
    if (waiters.length > 0) {
      const idx = waiters.findIndex((w) => !w.predicate || w.predicate(msg));
      if (idx >= 0) {
        const w = waiters.splice(idx, 1)[0];
        clearTimeout(w.timer);
        w.resolve(msg);
        return;
      }
    }
    inbox.push(msg);
  }

  let handshakeResolve;
  let handshakeReject;
  const handshakePromise = new Promise((res, rej) => {
    handshakeResolve = res;
    handshakeReject = rej;
  });

  socket.on('data', (chunk) => {
    if (!handshakeDone) {
      handshakeBuf = Buffer.concat([handshakeBuf, chunk]);
      const sep = handshakeBuf.indexOf('\r\n\r\n');
      if (sep === -1) return;
      const headerText = handshakeBuf.subarray(0, sep).toString('latin1');
      const leftover = handshakeBuf.subarray(sep + 4);
      if (!headerText.startsWith('HTTP/1.1 101')) {
        handshakeReject(new Error(`Unexpected handshake response: ${headerText}`));
        return;
      }
      const acceptMatch = /sec-websocket-accept:\s*([^\r\n]+)/i.exec(headerText);
      if (!acceptMatch || acceptMatch[1].trim() !== expectedAccept) {
        handshakeReject(new Error('Invalid Sec-WebSocket-Accept header'));
        return;
      }
      handshakeDone = true;
      handshakeResolve();
      if (leftover.length > 0) {
        for (const msg of parser.push(leftover)) pushMsg(msg);
      }
      return;
    }

    for (const msg of parser.push(chunk)) {
      pushMsg(msg);
    }
  });

  socket.on('error', (err) => {
    if (!handshakeDone) handshakeReject(err);
  });

  await handshakePromise;

  return {
    socket,
    sendRaw(buf) {
      socket.write(buf);
    },
    sendText(text) {
      socket.write(encodeClientFrame(OPCODE_TEXT, text));
    },
    sendJson(obj) {
      socket.write(encodeClientFrame(OPCODE_TEXT, JSON.stringify(obj)));
    },
    sendBinary(buf) {
      socket.write(encodeClientFrame(OPCODE_BINARY, buf));
    },
    sendPing(payload = 'hi') {
      socket.write(encodeClientFrame(OPCODE_PING, payload));
    },
    waitFor(predicate, timeoutMs = 4000) {
      const idx = inbox.findIndex((m) => !predicate || predicate(m));
      if (idx >= 0) {
        return Promise.resolve(inbox.splice(idx, 1)[0]);
      }
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          const pos = waiters.findIndex((w) => w.resolve === resolve);
          if (pos >= 0) waiters.splice(pos, 1);
          reject(new Error(`Timed out waiting for WS message after ${timeoutMs}ms`));
        }, timeoutMs);
        waiters.push({ predicate, resolve, reject, timer });
      });
    },
    async waitForJson(predicate, timeoutMs = 4000) {
      const msg = await this.waitFor((m) => {
        if (m.type !== 'text') return false;
        if (!predicate) return true;
        try {
          return predicate(JSON.parse(m.data));
        } catch {
          return false;
        }
      }, timeoutMs);
      return JSON.parse(msg.data);
    },
    async close() {
      if (!socket.destroyed) {
        const closePayload = Buffer.alloc(2);
        closePayload.writeUInt16BE(1000, 0);
        socket.end(encodeClientFrame(OPCODE_CLOSE, closePayload));
        await new Promise((r) => socket.once('close', r));
      }
    },
  };
}

function httpRequest(port, method, pathname, body) {
  return new Promise((resolve, reject) => {
    const payload = body !== undefined ? JSON.stringify(body) : null;
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: pathname,
        method,
        headers: payload
          ? {
              'Content-Type': 'application/json',
              'Content-Length': Buffer.byteLength(payload, 'utf8'),
            }
          : {},
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json = null;
          try {
            json = text ? JSON.parse(text) : null;
          } catch {
            json = null;
          }
          resolve({ status: res.statusCode, headers: res.headers, text, json });
        });
      }
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function createMockFetch() {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const urlStr = String(url);
    calls.push({ url: urlStr, method: init.method || 'GET', body: init.body });

    if (urlStr.includes('/audio/transcriptions')) {
      return new Response(
        JSON.stringify({ text: '快过来，4号楼电闸在这边！' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (urlStr.includes('/chat/completions')) {
      const parsed = typeof init.body === 'string' ? JSON.parse(init.body) : {};
      // Minimal verify call (no tools)
      if (!Array.isArray(parsed.tools) || parsed.tools.length === 0) {
        return new Response(
          JSON.stringify({
            model: parsed.model || 'mock-ghost-llm',
            choices: [{ message: { role: 'assistant', content: 'OK' } }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      // Ghost brain tick call -> return 2 real Tool Calls
      return new Response(
        JSON.stringify({
          model: parsed.model || 'mock-ghost-llm',
          choices: [
            {
              message: {
                role: 'assistant',
                tool_calls: [
                  {
                    id: 'call_rule_1',
                    type: 'function',
                    function: {
                      name: 'enact_supernatural_rule',
                      arguments: JSON.stringify({
                        ruleText: '子时过半，严禁在院内直视红灯电话亭。',
                        ruleKind: 'avoid_zone',
                        durationSec: 20,
                        penalty: 'reveal',
                      }),
                    },
                  },
                  {
                    id: 'call_cmd_1',
                    type: 'function',
                    function: {
                      name: 'command_ghost_squad',
                      arguments: JSON.stringify({
                        directiveText: '合围 4 号楼院落，封锁变电站。',
                        focusArea: 'courtyard_b4',
                        buffSpeedSec: 6,
                      }),
                    },
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    return new Response(JSON.stringify({ error: 'unexpected url' }), { status: 404 });
  };
  return { fetchImpl, calls };
}

test('RFC 6455: handshake, fragmentation, 512KB payload, ping/pong, binary, /health and /verify-llm', async () => {
  const srv = createWsHttpServer({
    pingIntervalMs: 0,
    onHealth: () => ({ service: 'test-ws' }),
    onVerifyLlm: async (body) => {
      if (!body || !body.apiKey) {
        return { ok: false, statusCode: 400, error: 'Missing apiKey' };
      }
      return { ok: true, latencyMs: 12, model: body.model || 'mock-model' };
    },
    onConnection: (conn) => {
      conn.on('message', (text) => {
        conn.sendText(`echo:${text.length}:${text.slice(0, 12)}`);
      });
      conn.on('binary', (buf) => {
        conn.sendBinary(buf);
      });
    },
  });

  const port = await srv.listen(0, '127.0.0.1');
  try {
    // /health & CORS
    const health = await httpRequest(port, 'GET', '/health');
    assert.equal(health.status, 200);
    assert.equal(health.headers['access-control-allow-origin'], '*');
    assert.equal(health.json.ok, true);
    assert.equal(health.json.service, 'test-ws');

    // /verify-llm reject missing apiKey
    const badVerify = await httpRequest(port, 'POST', '/verify-llm', { baseUrl: 'https://x.test/v1' });
    assert.equal(badVerify.status, 400);
    assert.equal(badVerify.json.ok, false);

    // /verify-llm ok
    const okVerify = await httpRequest(port, 'POST', '/verify-llm', {
      baseUrl: 'https://x.test/v1',
      apiKey: 'sk-ok',
      model: 'mock-m',
    });
    assert.equal(okVerify.status, 200);
    assert.equal(okVerify.json.ok, true);
    assert.equal(okVerify.json.model, 'mock-m');

    const client = await connectRawWs(port);

    // Fragmented text message across 3 frames
    client.sendRaw(encodeClientFrame(OPCODE_TEXT, '幸福里', false));
    client.sendRaw(encodeClientFrame(OPCODE_CONTINUATION, '404', false));
    client.sendRaw(encodeClientFrame(OPCODE_CONTINUATION, '夜签', true));
    const fragEcho = await client.waitFor((m) => m.type === 'text');
    assert.equal(fragEcho.data, 'echo:8:幸福里404夜签');

    // Ping / Pong
    client.sendPing('beat42');
    const pong = await client.waitFor((m) => m.type === 'pong');
    assert.equal(pong.data.toString('utf8'), 'beat42');

    // Large 127-extended 512 KB exact boundary payload (binary)
    const exact512k = crypto.randomBytes(MAX_PAYLOAD_BYTES);
    client.sendBinary(exact512k);
    const binEcho = await client.waitFor((m) => m.type === 'binary');
    assert.equal(binEcho.data.length, MAX_PAYLOAD_BYTES);
    assert.ok(binEcho.data.equals(exact512k));

    await client.close();

    // Oversized (> 512 KB) frame must be rejected with close code 1009
    const bigClient = await connectRawWs(port);
    bigClient.sendBinary(Buffer.alloc(MAX_PAYLOAD_BYTES + 1, 0x41));
    const closeMsg = await bigClient.waitFor((m) => m.type === 'close');
    assert.equal(closeMsg.code, 1009);
    bigClient.socket.destroy();
  } finally {
    await srv.close();
  }
});

test('multiplayerServer: enforces mandatory non-empty & verified cloud LLM API at startup', async () => {
  await assert.rejects(
    () =>
      createMultiplayerHost({
        port: 0,
        llmConfig: {
          baseUrl: 'https://api.example.com/v1',
          apiKey: '   ',
          model: 'deepseek-chat',
          sttMode: 'whisper_stt',
        },
      }),
    /API Key/i
  );

  const verifyEmpty = await verifyLlmConfig({
    baseUrl: 'https://api.example.com/v1',
    apiKey: '',
    model: 'deepseek-chat',
  });
  assert.equal(verifyEmpty.ok, false);
  assert.equal(verifyEmpty.statusCode, 400);

  // Upstream 401 must block server launch
  const unauthorizedFetch = async () =>
    new Response(JSON.stringify({ error: { message: 'Invalid API key' } }), { status: 401 });

  await assert.rejects(
    () =>
      createMultiplayerHost({
        port: 0,
        fetchImpl: unauthorizedFetch,
        llmConfig: {
          baseUrl: 'https://api.example.com/v1',
          apiKey: 'sk-bad',
          model: 'deepseek-chat',
          sttMode: 'whisper_stt',
        },
      }),
    /401|Invalid API key|校验失败/i
  );
});

test('multiplayerServer E2E: dual WS clients join, select class, move AOI, spatial voice, VoiceVault STT & LLM Tool-Calls', async () => {
  const { fetchImpl, calls } = createMockFetch();
  const host = await createMultiplayerHost({
    port: 0,
    host: '127.0.0.1',
    password: '404',
    fetchImpl,
    brainTickIntervalMs: 120,
    llmConfig: {
      baseUrl: 'https://mock-llm.local/v1',
      apiKey: 'sk-valid-test',
      model: 'mock-ghost-llm',
      sttMode: 'whisper_stt',
    },
  });

  const port = host.getPort();
  assert.ok(port > 0);
  const status = host.getStatus();
  assert.equal(status.running, true);
  assert.equal(status.llmOk, true);
  assert.ok(calls.some((c) => c.url.includes('/chat/completions')));

  let clientA;
  let clientB;
  try {
    // Password check rejects bad password
    const badPwClient = await connectRawWs(port);
    badPwClient.sendJson({ type: 'join', name: '闯入者', password: 'wrong' });
    const pwErr = await badPwClient.waitForJson((m) => m.type === 'error');
    assert.equal(pwErr.code, 'BAD_PASSWORD');
    badPwClient.socket.destroy();

    clientA = await connectRawWs(port);
    clientB = await connectRawWs(port);

    clientA.sendJson({ type: 'join', name: '陈默', password: '404', preferredClass: 'yinyang_eye' });
    const welcomeA = await clientA.waitForJson((m) => m.type === 'welcome');
    assert.equal(welcomeA.isHost, true);
    assert.equal(welcomeA.llmModel, 'mock-ghost-llm');
    assert.ok(welcomeA.roomCode.startsWith('404-'));

    clientB.sendJson({ type: 'join', name: '老周', password: '404', preferredClass: 'electrician' });
    const welcomeB = await clientB.waitForJson((m) => m.type === 'welcome');
    assert.equal(welcomeB.isHost, false);
    assert.equal(welcomeB.players.length, 2);

    // Select class
    clientA.sendJson({ type: 'select_class', classId: 'soul_caller' });
    const snapAfterClass = await clientA.waitForJson(
      (m) => m.type === 'snapshot' && m.selfState && m.selfState.classId === 'soul_caller'
    );
    assert.equal(snapAfterClass.totalPlayers, 2);

    // Host starts match
    clientA.sendJson({ type: 'start_match' });
    const introSnap = await clientA.waitForJson(
      (m) => m.type === 'snapshot' && m.phase === 'intro_ascend'
    );
    assert.equal(introSnap.phase, 'intro_ascend');

    // Fast-forward intro_ascend -> playing deterministically
    host._sim.step(4.0);

    // Move Client A rightwards and verify Client B sees updated AOI snapshot
    clientA.sendJson({
      type: 'input',
      moveX: 1,
      moveZ: 0,
      aimYaw: 1.57,
      flashlightOn: true,
    });
    const playSnapB = await clientB.waitForJson(
      (m) =>
        m.type === 'snapshot' &&
        m.phase === 'playing' &&
        m.players.some((p) => p.id === welcomeA.playerId && Math.abs(p.vx) > 0.1),
      5000
    );
    assert.equal(playSnapB.phase, 'playing');

    // Real-time spatial voice frame relay from A -> B
    const fakeAudioB64 = Buffer.from('REAL_OPUS_FRAME_BYTES').toString('base64');
    clientA.sendJson({
      type: 'voice_frame',
      audioBase64: fakeAudioB64,
      mimeType: 'audio/webm;codecs=opus',
      level: 0.72,
      speaking: true,
    });
    const relayB = await clientB.waitForJson((m) => m.type === 'voice_relay');
    assert.equal(relayB.senderId, welcomeA.playerId);
    assert.equal(relayB.audioBase64, fakeAudioB64);
    assert.equal(typeof relayB.distance, 'number');
    assert.equal(typeof relayB.occluded, 'boolean');

    // LLM Tool-Call broadcast: active_rule arrives at human A, llm_directive arrives at ghost B
    host._sim.convertHumanToGhost(welcomeB.playerId, '林素秋');

    const activeRuleMsg = await clientA.waitForJson((m) => m.type === 'active_rule', 5000);
    assert.ok(activeRuleMsg.rule && activeRuleMsg.rule.ruleText.includes('电话亭'));

    const directiveMsg = await clientB.waitForJson((m) => m.type === 'llm_directive', 5000);
    assert.ok(directiveMsg.directive && directiveMsg.directive.directiveText.includes('4 号楼'));

    // VoiceVault upload + async Whisper STT transcription -> ghost B receives voice_clip_ready with transcript
    clientA.sendJson({
      type: 'voice_clip_upload',
      audioBase64: Buffer.from('REAL_RECORDED_VOICE_CLIP').toString('base64'),
      mimeType: 'audio/webm;codecs=opus',
      durationMs: 2400,
    });
    const clipReady = await clientB.waitForJson(
      (m) => m.type === 'voice_clip_ready' && m.clip && m.clip.transcript.includes('电闸'),
      5000
    );
    assert.equal(clipReady.clip.ownerId, welcomeA.playerId);
    assert.ok(calls.some((c) => c.url.includes('/audio/transcriptions')));
  } finally {
    if (clientA) await clientA.close();
    if (clientB) await clientB.close();
    await host.stop();
  }
});
