// Measures the frame cost at the moment the GLB ghost first becomes visible.
// This is the "2-3 second freeze" the user reported; it must stay within a couple of frames.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';

const CHROME = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find((p) => fs.existsSync(p));

const url = process.argv[2] ?? 'http://localhost:3000/?autostart=1&ghost=1&notriggers=1';
const width = 1280;
const height = 720;
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cdp-hitch-'));
const port = 9500 + Math.floor(Math.random() * 300);

const chrome = spawn(
  CHROME,
  [
    '--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-extensions',
    '--mute-audio', '--hide-scrollbars', '--enable-unsafe-swiftshader',
    '--use-gl=angle', '--use-angle=swiftshader',
    `--user-data-dir=${userDataDir}`, `--remote-debugging-port=${port}`,
    `--window-size=${width},${height}`, 'about:blank',
  ],
  { stdio: 'ignore' }
);

const getJson = (p) => new Promise((resolve, reject) => {
  http.get({ host: '127.0.0.1', port, path: p }, (res) => {
    let body = '';
    res.on('data', (c) => (body += c));
    res.on('end', () => { try { resolve(JSON.parse(body)); } catch (e) { reject(e); } });
  }).on('error', reject);
});

const waitForTargets = async () => {
  for (let i = 0; i < 150; i++) {
    try {
      const list = await getJson('/json/list');
      const page = list.find((t) => t.type === 'page');
      if (page?.webSocketDebuggerUrl) return page;
    } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('devtools never ready');
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const main = async () => {
  const target = await waitForTargets();
  const ws = new WebSocket(target.webSocketDebuggerUrl, { perMessageDeflate: false });
  let id = 0;
  const pending = new Map();
  const errors = [];

  ws.on('message', (raw) => {
    const msg = JSON.parse(raw.toString());
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
    } else if (msg.method === 'Runtime.exceptionThrown') {
      errors.push(msg.params.exceptionDetails.exception?.description ?? 'exception');
    }
  });

  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const msgId = ++id;
    pending.set(msgId, { resolve, reject });
    ws.send(JSON.stringify({ id: msgId, method, params }));
  });

  const evaluate = async (expression) => {
    const res = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (res.exceptionDetails) throw new Error(res.exceptionDetails.exception?.description ?? 'eval failed');
    return res.result.value;
  };

  await new Promise((r) => ws.once('open', r));
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Network.enable');
  if (process.env.BLOCK_GLB === '1') {
    await send('Network.setBlockedURLs', { urls: ['*lin_suqiu.glb*'] });
  }
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });

  // Install the frame sampler before the app boots so the very first reveal is captured.
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `
      window.__hitch = { samples: [], started: false };
      (function () {
        let last = performance.now();
        function tick() {
          const now = performance.now();
          const dt = now - last;
          last = now;
          if (window.__hitch.started && dt > 0) {
            window.__hitch.samples.push({ t: Math.round(now), dt: Math.round(dt) });
            if (window.__hitch.samples.length > 4000) window.__hitch.samples.shift();
          }
          requestAnimationFrame(tick);
        }
        requestAnimationFrame(tick);
      })();
    `,
  });

  await send('Page.navigate', { url });

  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    if (await evaluate(`document.body.dataset.sceneReady === '1'`).catch(() => false)) break;
    await sleep(300);
  }

  // Start sampling only after warm-up finishes: the precompile hitch is expected and hidden.
  await evaluate(`window.__hitch.started = true; window.__hitch.samples.length = 0; true`);
  await sleep(14000);

  const result = await evaluate(`(() => {
    const s = window.__hitch.samples;
    const dts = s.map((x) => x.dt).sort((a, b) => a - b);
    const pick = (p) => dts[Math.min(dts.length - 1, Math.floor(dts.length * p))] ?? null;
    const worst = s.slice().sort((a, b) => b.dt - a.dt).slice(0, 6);
    return {
      frames: s.length,
      p50: pick(0.5), p95: pick(0.95), p99: pick(0.99),
      max: dts[dts.length - 1] ?? null,
      worst,
      over100ms: s.filter((x) => x.dt > 100).length,
      over500ms: s.filter((x) => x.dt > 500).length,
      ghostMode: document.body.dataset.ghostMode ?? null,
      paleGhostGlb: document.body.dataset.paleGhostGlb ?? null,
    };
  })()`);

  console.log(JSON.stringify({ url, result, errors: errors.slice(0, 3) }, null, 2));
  ws.close();
  chrome.kill();
};

main().catch((e) => { console.error('FAILED', e.message); chrome.kill(); process.exit(1); });
