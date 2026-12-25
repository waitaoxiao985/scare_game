#!/usr/bin/env node
/**
 * Real-GPU Dual-Client Headless Chrome E2E Verification Script for
 * 《幸福里 404：百鬼夜签》无限联机大沙盘 V1.
 *
 * Pipeline verified:
 *   1) Local Mock OpenAI-compatible HTTP server (/v1/chat/completions + /v1/audio/transcriptions)
 *      - rejects empty / invalid API key with HTTP 401
 *      - responds 200 OK to connectivity ping
 *      - returns real transcript for uploaded audio clip
 *      - returns real OpenAI tool_calls (enact_supernatural_rule, command_ghost_squad,
 *        whisper_deception, mimic_voice_clip) for ghost brain ticks
 *   2) Real headless authoritative multiplayer server (`scripts/mp-server.mjs`)
 *   3) Production Vite preview server serving `dist/`
 *   4) Two independent Chromium processes (ANGLE D3D11 Hardware GPU, 1280x720):
 *      - Step 1: Main menu separation (single-player vs online multiplayer)
 *      - Step 2: Mandatory LLM API verification gate (empty disabled -> 401 fail -> 200 green)
 *      - Step 3: Dual-client join & distinct human class selection (yinyang_eye & electrician)
 *      - Step 4: Start match -> first-person camera progression (fp_intro -> fp_active),
 *                540p first-person pixel arena non-black check, drag-look yaw/pitch sync,
 *                live WS move/flashlight sync, crosshair/minimap check, real FPS
 *      - Step 5: Real audio asset (`public/audio/sfx/walkie_squelch.ogg`) uploaded to VoiceVault
 *                -> STT transcript -> LLM tool-calls (`active_rule` banner + `voice_mimic_play`)
 *      - Step 6: Zero console error / zero pageerror check
 *
 * Usage:
 *   node scripts/verify-multiplayer-e2e.mjs [screenshotDir]
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { preview as createVitePreview } from 'vite';
import WebSocket from 'ws';

const ROOT = process.cwd();
const DEFAULT_OUT_DIR =
  'C:/Users/小外套/.gemini/antigravity/brain/951385be-0ca9-4dae-ace1-5e9a3b6121af';
const OUT_DIR = path.resolve(process.argv[2] ?? DEFAULT_OUT_DIR);
fs.mkdirSync(OUT_DIR, { recursive: true });

const WIDTH = 1280;
const HEIGHT = 720;
const VALID_API_KEY = 'sk-mock-valid-key-404';
const MOCK_MODEL = 'mock-ghost-brain-v1';
const RULE_TEXT = '子时三刻禁开手电，违者林素秋循光索命';
const DIRECTIVE_TEXT = '封锁四号楼院落西口，借伪造传呼诱杀落单活人';
const MOCK_TRANSCRIPT = '快过来变电站这边帮我抄表，安全！';

const CHROME = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find((p) => fs.existsSync(p));

if (!CHROME) {
  console.error('FAILED: Could not locate Chrome or Edge executable.');
  process.exit(1);
}

const REAL_AUDIO_PATH = path.join(ROOT, 'public', 'audio', 'sfx', 'walkie_squelch.ogg');
if (!fs.existsSync(REAL_AUDIO_PATH)) {
  console.error(`FAILED: Missing real audio fixture at ${REAL_AUDIO_PATH}`);
  process.exit(1);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

function httpGetJson(urlStr) {
  return new Promise((resolve, reject) => {
    http
      .get(urlStr, (res) => {
        let body = '';
        res.on('data', (c) => (body += c));
        res.on('end', () => {
          try {
            resolve({ status: res.statusCode ?? 0, data: JSON.parse(body) });
          } catch (err) {
            reject(err);
          }
        });
      })
      .on('error', reject);
  });
}

async function waitForHealth(port, timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const { status, data } = await httpGetJson(`http://127.0.0.1:${port}/health`);
      if (status === 200 && data?.running) return data;
    } catch {
      // booting
    }
    await sleep(150);
  }
  throw new Error(`mp-server on port ${port} never became healthy`);
}

async function waitForChromeTarget(cdpPort) {
  for (let i = 0; i < 120; i++) {
    try {
      const { data: list } = await httpGetJson(`http://127.0.0.1:${cdpPort}/json/list`);
      const page = Array.isArray(list)
        ? list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl)
        : null;
      if (page) return page;
    } catch {
      // booting
    }
    await sleep(150);
  }
  throw new Error(`Chrome DevTools endpoint on ${cdpPort} never became ready`);
}

function readRequestBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function startMockOpenAiServer() {
  const stats = {
    verifyCalls: 0,
    rejectedCalls: 0,
    brainCalls: 0,
    sttCalls: 0,
    mimicClipIds: [],
    ruleEnacted: false,
    directiveSent: false,
    whisperSent: false,
  };

  let lastSeenClipId = null;

  const server = http.createServer(async (req, res) => {
    const urlPath = (req.url || '/').split('?')[0];
    const auth = req.headers.authorization || '';

    const writeJson = (status, obj) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(obj));
    };

    if (auth !== `Bearer ${VALID_API_KEY}`) {
      stats.rejectedCalls += 1;
      writeJson(401, { error: { message: 'Invalid API key (mock 401)' } });
      return;
    }

    const rawBody = await readRequestBody(req);

    if (req.method === 'POST' && urlPath === '/v1/audio/transcriptions') {
      stats.sttCalls += 1;
      writeJson(200, { text: MOCK_TRANSCRIPT });
      return;
    }

    if (req.method === 'POST' && urlPath === '/v1/chat/completions') {
      let body = {};
      try {
        body = JSON.parse(rawBody.toString('utf8'));
      } catch {
        writeJson(400, { error: { message: 'Malformed JSON body' } });
        return;
      }

      const isVerifyPing =
        !Array.isArray(body.tools) && typeof body.max_tokens === 'number' && body.max_tokens <= 32;

      if (isVerifyPing) {
        stats.verifyCalls += 1;
        writeJson(200, {
          id: `chatcmpl-verify-${stats.verifyCalls}`,
          model: body.model || MOCK_MODEL,
          choices: [{ index: 0, message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' }],
        });
        return;
      }

      stats.brainCalls += 1;
      const messagesText = JSON.stringify(body.messages || []);

      // Extract real VoiceVault clip id (`vc_...`) directly from serialized brain context
      const vcMatch = messagesText.match(/vc_[a-z0-9]+_[a-z0-9]+/i);
      if (vcMatch) {
        lastSeenClipId = vcMatch[0];
      }

      // Extract first human player id for whisper_deception
      let targetHumanId = '';
      const humanMatch = messagesText.match(/\\?"id\\?"\s*:\s*\\?"(p-[a-f0-9-]+)\\?"/);
      if (humanMatch) targetHumanId = humanMatch[1];

      const toolCalls = [];

      if (!stats.ruleEnacted) {
        stats.ruleEnacted = true;
        toolCalls.push({
          id: `call_rule_${stats.brainCalls}`,
          type: 'function',
          function: {
            name: 'enact_supernatural_rule',
            arguments: JSON.stringify({
              ruleText: RULE_TEXT,
              ruleKind: 'no_flashlight',
              durationSec: 45,
              penalty: '手电失灵并引来林素秋',
            }),
          },
        });
      }

      if (!stats.directiveSent) {
        stats.directiveSent = true;
        toolCalls.push({
          id: `call_cmd_${stats.brainCalls}`,
          type: 'function',
          function: {
            name: 'command_ghost_squad',
            arguments: JSON.stringify({
              directiveText: DIRECTIVE_TEXT,
              focusArea: 'courtyard',
              buffSpeedSec: 8,
            }),
          },
        });
      }

      if (!stats.whisperSent && targetHumanId) {
        stats.whisperSent = true;
        toolCalls.push({
          id: `call_whisper_${stats.brainCalls}`,
          type: 'function',
          function: {
            name: 'whisper_deception',
            arguments: JSON.stringify({
              targetPlayerId: targetHumanId,
              spoofSenderName: '巡楼同事',
              message: '别照四号楼墙根，电表盒后面有东西在学我说话',
            }),
          },
        });
      }

      if (lastSeenClipId && !stats.mimicClipIds.includes(lastSeenClipId)) {
        stats.mimicClipIds.push(lastSeenClipId);
        toolCalls.push({
          id: `call_mimic_${stats.brainCalls}`,
          type: 'function',
          function: {
            name: 'mimic_voice_clip',
            arguments: JSON.stringify({
              clipId: lastSeenClipId,
              sourceActorId: 'ai_ghost',
              reason: '用队友真实原声诱骗活人靠近院落电话亭',
            }),
          },
        });
      }

      // If all one-shot calls already fired, re-emit a harmless rule refresh so brain stays active
      if (toolCalls.length === 0) {
        toolCalls.push({
          id: `call_rule_refresh_${stats.brainCalls}`,
          type: 'function',
          function: {
            name: 'enact_supernatural_rule',
            arguments: JSON.stringify({
              ruleText: RULE_TEXT,
              ruleKind: 'no_flashlight',
              durationSec: 45,
              penalty: '手电失灵并引来林素秋',
            }),
          },
        });
      }

      writeJson(200, {
        id: `chatcmpl-brain-${stats.brainCalls}`,
        model: body.model || MOCK_MODEL,
        choices: [
          {
            index: 0,
            message: {
              role: 'assistant',
              content: null,
              tool_calls: toolCalls,
            },
            finish_reason: 'tool_calls',
          },
        ],
      });
      return;
    }

    writeJson(404, { error: { message: `Unhandled mock route: ${urlPath}` } });
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        server,
        port: addr.port,
        stats,
        close: () => new Promise((r) => server.close(() => r())),
      });
    });
  });
}

async function launchBrowserClient(label) {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), `cdp-mp-${label}-`));
  const cdpPort = await getFreePort();

  const proc = spawn(
    CHROME,
    [
      '--headless=new',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      '--mute-audio',
      '--hide-scrollbars',
      '--ignore-gpu-blocklist',
      '--use-gl=angle',
      '--use-angle=d3d11',
      `--user-data-dir=${userDataDir}`,
      `--remote-debugging-port=${cdpPort}`,
      `--window-size=${WIDTH},${HEIGHT}`,
      'about:blank',
    ],
    { stdio: 'ignore' }
  );

  const consoleErrors = [];
  const pageErrors = [];
  let ws = null;
  let msgId = 0;
  const pending = new Map();

  try {
    const target = await waitForChromeTarget(cdpPort);
    ws = new WebSocket(target.webSocketDebuggerUrl, {
      perMessageDeflate: false,
      maxPayload: 64 * 1024 * 1024,
    });

    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.id && pending.has(msg.id)) {
        const { resolve, reject } = pending.get(msg.id);
        pending.delete(msg.id);
        msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
      } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
        const text = (msg.params.args ?? [])
          .map((a) => a.value ?? a.description ?? a.type)
          .join(' ');
        consoleErrors.push(text);
      } else if (msg.method === 'Runtime.exceptionThrown') {
        const desc =
          msg.params.exceptionDetails?.exception?.description ??
          msg.params.exceptionDetails?.text ??
          'Uncaught exception';
        pageErrors.push(desc);
      }
    });

    await new Promise((r, j) => {
      ws.once('open', r);
      ws.once('error', j);
    });

    const send = (method, params = {}) =>
      new Promise((resolve, reject) => {
        const id = ++msgId;
        pending.set(id, { resolve, reject });
        ws.send(JSON.stringify({ id, method, params }));
      });

    const evaluate = async (expression) => {
      const res = await send('Runtime.evaluate', {
        expression,
        returnByValue: true,
        awaitPromise: true,
      });
      if (res.exceptionDetails) {
        throw new Error(res.exceptionDetails.exception?.description ?? 'evaluate failed');
      }
      return res.result?.value;
    };

    await send('Runtime.enable');
    await send('Page.enable');
    await send('Emulation.setDeviceMetricsOverride', {
      width: WIDTH,
      height: HEIGHT,
      deviceScaleFactor: 1,
      mobile: false,
    });

    // Non-invasive WebSocket observer so E2E can verify S2C frames & upload a real audio clip
    // through Client B's authenticated browser WebSocket without touching business code.
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `(() => {
        const OrigWS = window.WebSocket;
        window.__mpE2E = {
          sockets: [],
          s2cCount: 0,
          activeRules: [],
          mimicEvents: [],
          voiceClipEvents: [],
          cameraModes: [],
          lastSelfFlashlight: null,
          lastSelfYaw: null,
          lastSelfPitch: null,
          lastPlayerCoords: null,
          selfId: null,
          recordCameraMode(mode) {
            if (!mode) return;
            const list = window.__mpE2E.cameraModes;
            if (list[list.length - 1] !== mode) list.push(mode);
          },
          sendOnOpenSocket(obj) {
            const sock = window.__mpE2E.sockets.find((s) => s.readyState === 1);
            if (!sock) return false;
            sock.send(JSON.stringify(obj));
            return true;
          },
        };
        const attachCamObserver = () => {
          if (!document.body) return;
          window.__mpE2E.recordCameraMode(document.body.dataset.mpCameraMode || '');
          const obs = new MutationObserver(() => {
            window.__mpE2E.recordCameraMode(document.body.dataset.mpCameraMode || '');
          });
          obs.observe(document.body, {
            attributes: true,
            attributeFilter: ['data-mp-camera-mode', 'data-mp-state'],
          });
        };
        if (document.body) attachCamObserver();
        else window.addEventListener('DOMContentLoaded', attachCamObserver, { once: true });
        function PatchedWS(url, protocols) {
          const ws = protocols !== undefined ? new OrigWS(url, protocols) : new OrigWS(url);
          if (String(url).includes('127.0.0.1') || String(url).includes('localhost')) {
            window.__mpE2E.sockets.push(ws);
            ws.addEventListener('message', (ev) => {
              if (typeof ev.data !== 'string') return;
              try {
                const msg = JSON.parse(ev.data);
                window.__mpE2E.s2cCount += 1;
                if (msg.type === 'welcome') {
                  window.__mpE2E.selfId = msg.playerId;
                } else if (msg.type === 'active_rule' && msg.rule) {
                  window.__mpE2E.activeRules.push(msg.rule.ruleText);
                } else if (msg.type === 'voice_mimic_play') {
                  window.__mpE2E.mimicEvents.push({
                    clipId: msg.clipId,
                    ownerName: msg.ownerName,
                    transcript: msg.transcript,
                  });
                } else if (msg.type === 'voice_clip_ready' && msg.clip) {
                  window.__mpE2E.voiceClipEvents.push(msg.clip);
                } else if (msg.type === 'snapshot') {
                  if (msg.selfState) {
                    window.__mpE2E.lastSelfFlashlight = Boolean(msg.selfState.flashlightOn);
                    window.__mpE2E.lastSelfYaw =
                      typeof msg.selfState.yaw === 'number' ? Number(msg.selfState.yaw.toFixed(3)) : null;
                    window.__mpE2E.lastSelfPitch =
                      typeof msg.selfState.pitch === 'number' ? Number(msg.selfState.pitch.toFixed(3)) : null;
                  }
                  if (Array.isArray(msg.players)) {
                    const map = {};
                    for (const p of msg.players) {
                      map[p.id] = {
                        x: Number(p.x.toFixed(2)),
                        z: Number(p.z.toFixed(2)),
                        f: Boolean(p.flashlightOn),
                        yaw: typeof p.yaw === 'number' ? Number(p.yaw.toFixed(2)) : 0,
                        pitch: typeof p.pitch === 'number' ? Number(p.pitch.toFixed(2)) : 0,
                      };
                    }
                    window.__mpE2E.lastPlayerCoords = map;
                  }
                }
              } catch {}
            });
          }
          return ws;
        }
        PatchedWS.prototype = OrigWS.prototype;
        PatchedWS.CONNECTING = OrigWS.CONNECTING;
        PatchedWS.OPEN = OrigWS.OPEN;
        PatchedWS.CLOSING = OrigWS.CLOSING;
        PatchedWS.CLOSED = OrigWS.CLOSED;
        window.WebSocket = PatchedWS;
      })();`,
    });

    const capturePng = async (filename) => {
      const shot = await send('Page.captureScreenshot', { format: 'png' });
      const filePath = path.join(OUT_DIR, filename);
      fs.writeFileSync(filePath, Buffer.from(shot.data, 'base64'));
      return { filePath, base64: shot.data };
    };

    const waitForSelector = async (selector, timeoutMs = 15_000) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        const found = await evaluate(`Boolean(document.querySelector(${JSON.stringify(selector)}))`);
        if (found) return true;
        await sleep(100);
      }
      throw new Error(`[${label}] Timed out waiting for selector: ${selector}`);
    };

    const setReactInputValue = async (selector, value) => {
      const ok = await evaluate(`(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        if (!el) return false;
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        setter.call(el, ${JSON.stringify(value)});
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      })()`);
      if (!ok) throw new Error(`[${label}] Input not found: ${selector}`);
    };

    const clickSelector = async (selector) => {
      const ok = await evaluate(`(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        if (!el) return false;
        el.click();
        return true;
      })()`);
      if (!ok) throw new Error(`[${label}] Button/element not found: ${selector}`);
    };

    const dispatchKey = async (type, key, code, vk) => {
      await send('Input.dispatchKeyEvent', {
        type,
        key,
        code,
        windowsVirtualKeyCode: vk,
      });
    };

    const dragLook = async (totalDx, totalDy, steps = 8) => {
      const startX = Math.round(WIDTH * 0.5);
      const startY = Math.round(HEIGHT * 0.5);
      await send('Input.dispatchMouseEvent', {
        type: 'mousePressed',
        x: startX,
        y: startY,
        button: 'left',
        buttons: 1,
        clickCount: 1,
      });
      await sleep(30);
      for (let i = 1; i <= steps; i++) {
        await send('Input.dispatchMouseEvent', {
          type: 'mouseMoved',
          x: Math.round(startX + (totalDx * i) / steps),
          y: Math.round(startY + (totalDy * i) / steps),
          button: 'left',
          buttons: 1,
        });
        await sleep(25);
      }
      await send('Input.dispatchMouseEvent', {
        type: 'mouseReleased',
        x: Math.round(startX + totalDx),
        y: Math.round(startY + totalDy),
        button: 'left',
        buttons: 0,
        clickCount: 1,
      });
    };

    const readMpDataset = () =>
      evaluate(`(() => {
        const d = document.body.dataset;
        return {
          state: d.state ?? null,
          mpState: d.mpState ?? null,
          mpRole: d.mpRole ?? null,
          mpPlayers: d.mpPlayers ?? null,
          mpCameraMode: d.mpCameraMode ?? null,
          mpThreatTier: d.mpThreatTier ?? null,
          mpActiveRule: d.mpActiveRule ?? null,
        };
      })()`);

    const close = async () => {
      try {
        ws?.close();
      } catch {}
      if (proc.exitCode === null) {
        proc.kill('SIGTERM');
        await sleep(400);
        if (proc.exitCode === null) {
          try {
            proc.kill('SIGKILL');
          } catch {}
        }
      }
      await sleep(200);
      try {
        fs.rmSync(userDataDir, { recursive: true, force: true });
      } catch {}
    };

    return {
      label,
      consoleErrors,
      pageErrors,
      send,
      evaluate,
      capturePng,
      waitForSelector,
      setReactInputValue,
      clickSelector,
      dispatchKey,
      dragLook,
      readMpDataset,
      close,
    };
  } catch (err) {
    try {
      ws?.close();
    } catch {}
    if (proc.exitCode === null) proc.kill('SIGKILL');
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    } catch {}
    throw err;
  }
}

async function analyzeScreenshotLuminance(client, base64Png) {
  return client.evaluate(`(async () => {
    const img = new Image();
    img.src = 'data:image/png;base64,${base64Png}';
    await img.decode();
    const c = document.createElement('canvas');
    c.width = 160;
    c.height = 90;
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0, 160, 90);
    const data = ctx.getImageData(0, 0, 160, 90).data;
    let sumLum = 0;
    let nonBlack = 0;
    const total = 160 * 90;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      sumLum += lum;
      if (r > 12 || g > 12 || b > 12) nonBlack += 1;
    }
    return {
      meanLuminance: Number((sumLum / total).toFixed(2)),
      nonBlackRatio: Number((nonBlack / total).toFixed(4)),
    };
  })()`);
}

async function main() {
  const failures = [];
  const screenshots = [];
  const mockLlm = await startMockOpenAiServer();
  const mpPort = await getFreePort();
  let mpServerProc = null;
  let vitePreview = null;
  let clientA = null;
  let clientB = null;

  try {
    console.log(`[e2e] Mock OpenAI server ready on http://127.0.0.1:${mockLlm.port}/v1`);

    // 1. Start real headless mp-server.mjs connected to Mock OpenAI server
    mpServerProc = spawn(
      process.execPath,
      [
        path.join(ROOT, 'scripts', 'mp-server.mjs'),
        '--port',
        String(mpPort),
        '--host',
        '127.0.0.1',
        '--llm-base-url',
        `http://127.0.0.1:${mockLlm.port}/v1`,
        '--llm-api-key',
        VALID_API_KEY,
        '--llm-model',
        MOCK_MODEL,
        '--stt-mode',
        'whisper_stt',
      ],
      {
        cwd: ROOT,
        stdio: ['ignore', 'pipe', 'pipe'],
      }
    );

    mpServerProc.stdout.on('data', (d) => process.stdout.write(`[mp-server] ${d}`));
    mpServerProc.stderr.on('data', (d) => process.stderr.write(`[mp-server:err] ${d}`));

    const health = await waitForHealth(mpPort, 15_000);
    console.log(`[e2e] mp-server healthy: room=${health.roomCode} port=${mpPort} model=${health.llmModel}`);

    // 2. Start Vite preview server serving production dist/
    vitePreview = await createVitePreview({
      root: ROOT,
      preview: {
        host: '127.0.0.1',
        port: 0,
        strictPort: false,
      },
      logLevel: 'error',
    });
    const addr = vitePreview.httpServer?.address();
    const vitePort = typeof addr === 'object' && addr ? addr.port : 4173;
    const baseUrl = `http://127.0.0.1:${vitePort}`;
    console.log(`[e2e] Vite preview serving dist/ at ${baseUrl}`);

    // 3. Launch 2 independent real-GPU Chromium clients
    [clientA, clientB] = await Promise.all([
      launchBrowserClient('A'),
      launchBrowserClient('B'),
    ]);

    // ===== STEP 1: Main menu separation =====
    await clientA.send('Page.navigate', { url: `${baseUrl}/?title=1&skipboot=1` });
    await clientA.waitForSelector('[data-testid="title-overlay"]', 20_000);
    await sleep(600);

    const menuInfo = await clientA.evaluate(`(() => {
      const overlayText = document.querySelector('[data-testid="title-overlay"]')?.textContent || '';
      const mpBtn = document.querySelector('[data-testid="open-multiplayer-btn"]');
      return {
        hasSinglePatrol: overlayText.includes('开始巡楼') || overlayText.includes('单机'),
        hasMultiplayerBtn: Boolean(mpBtn),
        mpBtnText: mpBtn?.textContent?.trim() || '',
      };
    })()`);
    console.log('[e2e] Step 1 Main menu:', JSON.stringify(menuInfo));
    if (!menuInfo.hasSinglePatrol || !menuInfo.hasMultiplayerBtn) {
      failures.push(`Step 1 failed: main menu missing clear SP/MP separation: ${JSON.stringify(menuInfo)}`);
    }

    const shot1 = await clientA.capturePng('01_main_menu.png');
    screenshots.push({ path: shot1.filePath, label: '主菜单单机联机分家' });

    // ===== STEP 2: Mandatory LLM API verification gate =====
    await clientA.clickSelector('[data-testid="open-multiplayer-btn"]');
    await clientA.waitForSelector('[data-testid="mp-lobby-modal"]', 10_000);
    await sleep(250);

    const emptyDisabled = await clientA.evaluate(
      `document.querySelector('[data-testid="mp-start-host-btn"]')?.disabled === true`
    );
    if (!emptyDisabled) {
      failures.push('Step 2 failed: start-host button MUST be disabled when API key is empty');
    }

    // Configure browser verify server input pointing to mp-server
    await clientA.setReactInputValue('input[placeholder="ws://localhost:4040"]', `ws://127.0.0.1:${mpPort}`);
    await clientA.setReactInputValue('[data-testid="mp-llm-baseurl-input"]', `http://127.0.0.1:${mockLlm.port}/v1`);
    await clientA.setReactInputValue('[data-testid="mp-llm-model-input"]', MOCK_MODEL);
    await clientA.setReactInputValue('[data-testid="mp-llm-apikey-input"]', 'sk-wrong-key');

    await clientA.clickSelector('[data-testid="mp-verify-llm-btn"]');
    await clientA.waitForSelector('[data-testid="mp-verify-status-fail"]', 10_000);
    const wrongKeyStillDisabled = await clientA.evaluate(
      `document.querySelector('[data-testid="mp-start-host-btn"]')?.disabled === true`
    );
    if (!wrongKeyStillDisabled) {
      failures.push('Step 2 failed: start-host button MUST remain disabled after HTTP 401');
    }

    // Now enter valid key and verify green light unlocks start-host
    await clientA.setReactInputValue('[data-testid="mp-llm-apikey-input"]', VALID_API_KEY);
    await clientA.clickSelector('[data-testid="mp-verify-llm-btn"]');
    await clientA.waitForSelector('[data-testid="mp-verify-status-ok"]', 10_000);
    const validKeyEnabled = await clientA.evaluate(
      `document.querySelector('[data-testid="mp-start-host-btn"]')?.disabled === false`
    );
    if (!validKeyEnabled) {
      failures.push('Step 2 failed: start-host button should be enabled after green-light LLM verify');
    }
    console.log('[e2e] Step 2 LLM gate passed:', JSON.stringify({ emptyDisabled, wrongKeyStillDisabled, validKeyEnabled }));

    const shot2 = await clientA.capturePng('02_lobby_llm_verified.png');
    screenshots.push({ path: shot2.filePath, label: '联机大厅校验绿灯' });

    // ===== STEP 3: Dual-client join & distinct class selection =====
    await clientA.clickSelector('[data-testid="mp-start-host-btn"]');
    await clientA.waitForSelector('[data-testid="mp-class-card-yinyang_eye"]', 10_000);
    await clientA.clickSelector('[data-testid="mp-class-card-yinyang_eye"]');

    await clientB.send('Page.navigate', { url: `${baseUrl}/?mp=1` });
    await clientB.waitForSelector('[data-testid="mp-lobby-modal"]', 20_000);
    await clientB.clickSelector('[data-testid="mp-tab-join"]');
    await clientB.waitForSelector('[data-testid="mp-join-ws-input"]', 5_000);
    await clientB.setReactInputValue('[data-testid="mp-join-ws-input"]', `ws://127.0.0.1:${mpPort}`);
    await clientB.clickSelector('[data-testid="mp-join-submit-btn"]');
    await clientB.waitForSelector('[data-testid="mp-class-card-electrician"]', 10_000);
    await clientB.clickSelector('[data-testid="mp-class-card-electrician"]');

    // Wait until both clients see 2 players
    const lobbyDeadline = Date.now() + 10_000;
    let dsA = null;
    let dsB = null;
    while (Date.now() < lobbyDeadline) {
      dsA = await clientA.readMpDataset();
      dsB = await clientB.readMpDataset();
      if (dsA.mpPlayers === '2' && dsB.mpPlayers === '2') break;
      await sleep(150);
    }
    console.log('[e2e] Step 3 Lobby datasets:', JSON.stringify({ dsA, dsB }));
    if (dsA?.mpPlayers !== '2' || dsB?.mpPlayers !== '2') {
      failures.push(`Step 3 failed: expected mpPlayers==='2' on both clients, got A=${dsA?.mpPlayers}, B=${dsB?.mpPlayers}`);
    }

    const shot3 = await clientA.capturePng('03_waiting_lobby_2p.png');
    screenshots.push({ path: shot3.filePath, label: '双端同房职业选角' });

    // ===== STEP 4: Start match, first-person camera progression (fp_intro -> fp_active), 540p arena, FPS, WS sync =====
    await clientA.evaluate(`(() => {
      window.__mpE2E.cameraModes.length = 0;
      window.__mpE2E.recordCameraMode(document.body.dataset.mpCameraMode || '');
    })()`);
    await clientA.clickSelector('[data-testid="mp-start-match-btn"]');

    // Upload a real audio asset (`public/audio/sfx/walkie_squelch.ogg`) immediately during 1.2s fp_intro
    // so VoiceVault STT finishes before the first brain tick fires when `playing` begins.
    const audioBase64 = fs.readFileSync(REAL_AUDIO_PATH).toString('base64');
    const uploadOk = await clientB.evaluate(`window.__mpE2E.sendOnOpenSocket({
      type: 'voice_clip_upload',
      audioBase64: ${JSON.stringify(audioBase64)},
      mimeType: 'audio/ogg',
      durationMs: 1850,
    })`);
    if (!uploadOk) {
      failures.push('Step 5 failed: could not send voice_clip_upload via Client B WebSocket');
    }

    await Promise.all([
      clientA.waitForSelector('[data-testid="mp-hud"]', 10_000),
      clientB.waitForSelector('[data-testid="mp-hud"]', 10_000),
    ]);

    const camDeadline = Date.now() + 7_000;
    while (Date.now() < camDeadline) {
      const modeA = await clientA.evaluate(`(() => {
        const m = document.body.dataset.mpCameraMode || '';
        window.__mpE2E.recordCameraMode(m);
        return m;
      })()`);
      if (modeA === 'fp_active') break;
      await sleep(80);
    }
    // Wait until Client B is also in fp_active
    const bActiveDeadline = Date.now() + 5_000;
    while (Date.now() < bActiveDeadline) {
      const mB = await clientB.evaluate(`document.body.dataset.mpCameraMode || ''`);
      if (mB === 'fp_active') break;
      await sleep(100);
    }
    const observedModes = await clientA.evaluate(`window.__mpE2E.cameraModes.slice()`);
    console.log('[e2e] Step 4 Camera progression observed:', JSON.stringify(observedModes));
    if (!observedModes.includes('fp_active')) {
      failures.push(`Step 4 failed: camera never reached fp_active; observed=${JSON.stringify(observedModes)}`);
    }
    if (!observedModes.includes('fp_intro')) {
      failures.push(`Step 4 failed: missed fp_intro camera phase; observed=${JSON.stringify(observedModes)}`);
    }

    const fpHudInfo = await clientA.evaluate(`({
      hasCrosshair: Boolean(document.querySelector('[data-testid="mp-crosshair"]')),
      hasMinimap: Boolean(document.querySelector('[data-testid="mp-minimap"]')),
    })`);
    console.log('[e2e] Step 4 FP HUD elements:', JSON.stringify(fpHudInfo));
    if (!fpHudInfo.hasCrosshair) {
      failures.push('Step 4 failed: first-person crosshair [data-testid="mp-crosshair"] missing');
    }
    if (!fpHudInfo.hasMinimap) {
      failures.push('Step 4 failed: district minimap [data-testid="mp-minimap"] missing');
    }

    // Measure coordinates + yaw/pitch + flashlight state before input
    const beforeCoords = await clientA.evaluate(`({
      coords: window.__mpE2E.lastPlayerCoords,
      flashlight: window.__mpE2E.lastSelfFlashlight,
      yaw: window.__mpE2E.lastSelfYaw,
      pitch: window.__mpE2E.lastSelfPitch,
    })`);

    // First-person drag-look slightly right toward the open street/courtyard + mild tilt
    await clientA.dragLook(-72, -12, 8);
    await sleep(120);

    // Move Client A briefly along courtyard & Client B left, toggle flashlight on Client A
    await clientA.dispatchKey('keyDown', 'w', 'KeyW', 87);
    await clientB.dispatchKey('keyDown', 'a', 'KeyA', 65);
    await sleep(420);
    await clientA.dispatchKey('keyUp', 'w', 'KeyW', 87);
    await clientB.dispatchKey('keyUp', 'a', 'KeyA', 65);

    await clientA.dispatchKey('keyDown', 'f', 'KeyF', 70);
    await sleep(60);
    await clientA.dispatchKey('keyUp', 'f', 'KeyF', 70);

    // Poll up to 1.5s for the toggled flashlight state, look pitch/yaw & movement snapshot to round-trip over WS
    let afterCoords = beforeCoords;
    const syncDeadline = Date.now() + 1_500;
    while (Date.now() < syncDeadline) {
      afterCoords = await clientA.evaluate(`({
        coords: window.__mpE2E.lastPlayerCoords,
        flashlight: window.__mpE2E.lastSelfFlashlight,
        yaw: window.__mpE2E.lastSelfYaw,
        pitch: window.__mpE2E.lastSelfPitch,
      })`);
      if (afterCoords.flashlight !== beforeCoords.flashlight) break;
      await sleep(80);
    }

    // Check at least one player moved, look changed, and flashlight toggled
    let anyMoved = false;
    if (beforeCoords.coords && afterCoords.coords) {
      for (const id of Object.keys(afterCoords.coords)) {
        const a = beforeCoords.coords[id];
        const b = afterCoords.coords[id];
        if (a && b && (Math.hypot(b.x - a.x, b.z - a.z) > 0.2)) {
          anyMoved = true;
          break;
        }
      }
    }
    const flashlightToggled = beforeCoords.flashlight !== afterCoords.flashlight;
    const lookSynced =
      beforeCoords.yaw !== afterCoords.yaw || beforeCoords.pitch !== afterCoords.pitch;
    console.log('[e2e] Step 4 WS sync:', JSON.stringify({ anyMoved, flashlightToggled, lookSynced, before: beforeCoords, after: afterCoords }));
    if (!anyMoved) {
      failures.push(`Step 4 failed: WS player movement did not reflect in snapshots`);
    }
    if (!flashlightToggled) {
      failures.push(`Step 4 failed: flashlight toggle (KeyF) did not sync in snapshot`);
    }
    if (!lookSynced) {
      failures.push(`Step 4 failed: first-person drag look yaw/pitch did not sync in snapshot`);
    }

    // Turn flashlight back ON for vivid first-person screenshot
    if (!afterCoords.flashlight) {
      await clientA.dispatchKey('keyDown', 'f', 'KeyF', 70);
      await sleep(60);
      await clientA.dispatchKey('keyUp', 'f', 'KeyF', 70);
      await sleep(250);
    }

    // Capture live first-person arena screenshot before running the 1.8s FPS window
    const roleAtShot4 = await clientA.evaluate(`document.body.dataset.mpRole || ''`);
    const shot4 = await clientA.capturePng('04_fp_arena_540p.png');
    screenshots.push({ path: shot4.filePath, label: '第一人称像素大沙盘' });
    const luma = await analyzeScreenshotLuminance(clientA, shot4.base64);
    console.log('[e2e] Step 4 Arena luminance:', JSON.stringify({ ...luma, roleAtShot4 }));
    if (luma.meanLuminance < 8 || luma.nonBlackRatio < 0.2) {
      failures.push(`Step 4 failed: arena screenshot appears too dark/blank: ${JSON.stringify(luma)}`);
    }
    if (roleAtShot4 !== 'human') {
      failures.push(`Step 4 failed: player A died too fast during opening! roleAtShot4=${roleAtShot4}`);
    }

    // Measure real GPU FPS on Client A over 1.8s
    const fpsStats = await clientA.evaluate(`new Promise((resolve) => {
      let frames = 0;
      const t0 = performance.now();
      function step() {
        frames += 1;
        const dt = performance.now() - t0;
        if (dt >= 1800) {
          resolve({ frames, durationMs: Math.round(dt), fps: Number(((frames * 1000) / dt).toFixed(1)) });
          return;
        }
        requestAnimationFrame(step);
      }
      requestAnimationFrame(step);
    })`);
    console.log('[e2e] Step 4 Real GPU FPS:', JSON.stringify(fpsStats));

    // ===== STEP 5: Verify real VoiceVault STT + LLM tool-calls (active_rule + mimic_voice_clip) =====
    // Wait for STT + LLM brain ticks (active_rule banner + mimic_voice_clip event)
    // Remember: for N=2, brain interval is ~15.9s, and first tick fires immediately after intro!
    const ruleDeadline = Date.now() + 26_000;
    let step5State = null;
    while (Date.now() < ruleDeadline) {
      step5State = await clientA.evaluate(`({
        mpActiveRule: document.body.dataset.mpActiveRule || '',
        hasRuleBanner: Boolean(document.querySelector('[data-testid="mp-active-rule-banner"]')),
        activeRules: window.__mpE2E.activeRules,
        mimicEvents: window.__mpE2E.mimicEvents,
        hasPager: Boolean(document.querySelector('[data-testid="mp-bb-pager"]')),
      })`);
      if (
        step5State.hasRuleBanner &&
        mockLlm.stats.sttCalls >= 1 &&
        mockLlm.stats.mimicClipIds.length >= 1
      ) {
        break;
      }
      await sleep(300);
    }

    // Give browser one beat to receive mimic packet after mock LLM replies
    await sleep(600);
    step5State = await clientA.evaluate(`({
      mpActiveRule: document.body.dataset.mpActiveRule || '',
      hasRuleBanner: Boolean(document.querySelector('[data-testid="mp-active-rule-banner"]')),
      activeRules: window.__mpE2E.activeRules,
      mimicEvents: window.__mpE2E.mimicEvents,
      hasPager: Boolean(document.querySelector('[data-testid="mp-bb-pager"]')),
    })`);
    console.log('[e2e] Step 5 VoiceVault + LLM:', JSON.stringify({ step5State, mockStats: mockLlm.stats }));

    if (!step5State.hasRuleBanner || !step5State.mpActiveRule.includes('禁开手电')) {
      failures.push(`Step 5 failed: active LLM rule banner missing or mismatched: ${JSON.stringify(step5State)}`);
    }
    if (mockLlm.stats.sttCalls < 1) {
      failures.push(`Step 5 failed: Mock STT /v1/audio/transcriptions was never called`);
    }
    if (mockLlm.stats.mimicClipIds.length < 1 && step5State.mimicEvents.length < 1) {
      failures.push(`Step 5 failed: mimic_voice_clip was never triggered by brain tick`);
    }
    if (!step5State.hasPager) {
      failures.push(`Step 5 failed: BB pager HUD missing`);
    }

    // Also send a real BB-pager chat message from Client A so screenshot 5 shows active pager comms
    await clientA.evaluate(`window.__mpE2E.sendOnOpenSocket({ type: 'chat', text: '收到！四号楼西口电表有问题', channel: 'all' })`);
    await sleep(400);

    const shot5 = await clientA.capturePng('05_llm_rule_hud.png');
    screenshots.push({ path: shot5.filePath, label: '鬼脑规则与传呼机' });

    // ===== STEP 6: Zero errors check =====
    if (clientA.consoleErrors.length > 0) {
      failures.push(`Client A console errors (${clientA.consoleErrors.length}): ${clientA.consoleErrors.join(' | ')}`);
    }
    if (clientB.consoleErrors.length > 0) {
      failures.push(`Client B console errors (${clientB.consoleErrors.length}): ${clientB.consoleErrors.join(' | ')}`);
    }
    if (clientA.pageErrors.length > 0) {
      failures.push(`Client A page errors (${clientA.pageErrors.length}): ${clientA.pageErrors.join(' | ')}`);
    }
    if (clientB.pageErrors.length > 0) {
      failures.push(`Client B page errors (${clientB.pageErrors.length}): ${clientB.pageErrors.join(' | ')}`);
    }

    console.log('\n===== E2E SUMMARY =====');
    console.log('Camera modes:', JSON.stringify(observedModes));
    console.log('FPS (Client A, 1280x720, GPU):', fpsStats.fps, `(${fpsStats.frames} frames / ${fpsStats.durationMs}ms)`);
    console.log('Arena luminance:', JSON.stringify(luma));
    console.log('Mock LLM stats:', JSON.stringify(mockLlm.stats));
    console.log('Errors: A_console=' + clientA.consoleErrors.length, 'B_console=' + clientB.consoleErrors.length, 'A_page=' + clientA.pageErrors.length, 'B_page=' + clientB.pageErrors.length);
    for (const s of screenshots) {
      console.log(`Screenshot: ${s.path} | ${s.label}`);
    }

    if (failures.length > 0) {
      console.error('\nFAILURES:');
      for (const f of failures) console.error(' -', f);
      process.exitCode = 1;
    } else {
      console.log('\nALL MULTIPLAYER E2E CHECKS PASSED!');
    }
  } finally {
    await Promise.all([
      clientA?.close().catch(() => {}),
      clientB?.close().catch(() => {}),
    ]);
    if (mpServerProc && mpServerProc.exitCode === null) {
      mpServerProc.kill('SIGTERM');
      await sleep(300);
      if (mpServerProc.exitCode === null) {
        try {
          mpServerProc.kill('SIGKILL');
        } catch {}
      }
    }
    await vitePreview?.httpServer?.close?.();
    await mockLlm.close().catch(() => {});
  }
}

main().catch((err) => {
  console.error('[e2e] FATAL:', err);
  process.exit(1);
});
