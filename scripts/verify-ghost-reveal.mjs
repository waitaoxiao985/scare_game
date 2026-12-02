// Measure only the frames around the ghost's first hidden -> visible transition.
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

const url = process.argv[2] ?? 'http://localhost:3000/?autostart=1&notriggers=1';
const width = 1280;
const height = 720;
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cdp-reveal-'));
const port = 9200 + Math.floor(Math.random() * 200);

const chrome = spawn(CHROME, [
  '--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-extensions',
  '--mute-audio', '--hide-scrollbars', '--enable-unsafe-swiftshader',
  `--user-data-dir=${userDataDir}`, `--remote-debugging-port=${port}`,
  `--window-size=${width},${height}`, 'about:blank',
], { stdio: 'ignore' });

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

  ws.on('message', (raw) => {
    const msg = JSON.parse(raw.toString());
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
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

  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `
      window.__reveal = { frames: [], transitions: [], lastMode: 'init', started: false };
      (function () {
        let last = performance.now();
        function tick() {
          const now = performance.now();
          const dt = now - last;
          last = now;
          if (window.__reveal.started) {
            const mode = document.body.dataset.ghostMode ?? 'none';
            if (mode !== window.__reveal.lastMode) {
              window.__reveal.transitions.push({
                at: Math.round(now), from: window.__reveal.lastMode, to: mode,
              });
              window.__reveal.lastMode = mode;
            }
            window.__reveal.frames.push({ dt: Math.round(dt), mode });
            if (window.__reveal.frames.length > 6000) window.__reveal.frames.shift();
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

  // Let the scene settle, then watch for the natural reveal.
  await evaluate(`window.__reveal.started = true; window.__reveal.frames.length = 0;
                  window.__reveal.lastMode = document.body.dataset.ghostMode ?? 'none'; true`);
  await sleep(20000);

  const out = await evaluate(`(() => {
    const r = window.__reveal;
    const dts = r.frames.map((f) => f.dt).sort((a, b) => a - b);
    const pick = (p) => dts[Math.min(dts.length - 1, Math.floor(dts.length * p))] ?? null;
    const worst = r.frames.slice().sort((a, b) => b.dt - a.dt).slice(0, 5);
    return {
      frames: r.frames.length,
      p50: pick(0.5), p95: pick(0.95), p99: pick(0.99), max: dts[dts.length - 1] ?? null,
      worst, transitions: r.transitions.slice(0, 8),
      over200ms: r.frames.filter((f) => f.dt > 200).length,
      ghostSeen: r.frames.some((f) => f.mode && f.mode !== 'hidden' && f.mode !== 'none'),
    };
  })()`);

  console.log(JSON.stringify({ url, out }, null, 2));
  ws.close();
  chrome.kill();
};

main().catch((e) => { console.error('FAILED', e.message); chrome.kill(); process.exit(1); });
