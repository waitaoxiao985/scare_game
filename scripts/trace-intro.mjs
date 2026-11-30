// Traces the intro -> patrol transition timeline to find where the 10s goes.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';

const CHROME = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find((p) => fs.existsSync(p));

const url = process.argv[2] ?? 'http://localhost:4173/';
const port = 10900 + Math.floor(Math.random() * 300);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cdp-trace-'));

const chrome = spawn(
  CHROME,
  [
    '--headless=new',
    '--no-first-run',
    '--mute-audio',
    '--enable-unsafe-swiftshader',
    `--user-data-dir=${dir}`,
    `--remote-debugging-port=${port}`,
    '--window-size=1280,720',
    'about:blank',
  ],
  { stdio: 'ignore' }
);

const get = (p) =>
  new Promise((res, rej) =>
    http
      .get({ host: '127.0.0.1', port, path: p }, (r) => {
        let b = '';
        r.on('data', (c) => (b += c));
        r.on('end', () => res(JSON.parse(b)));
      })
      .on('error', rej)
  );

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  let page;
  for (let i = 0; i < 80; i++) {
    try {
      const l = await get('/json/list');
      page = l.find((t) => t.type === 'page');
      if (page?.webSocketDebuggerUrl) break;
    } catch {}
    await sleep(200);
  }

  const ws = new WebSocket(page.webSocketDebuggerUrl, { perMessageDeflate: false });
  let id = 0;
  const pend = new Map();
  ws.on('message', (raw) => {
    const m = JSON.parse(raw.toString());
    if (m.id && pend.has(m.id)) {
      const { res, rej } = pend.get(m.id);
      pend.delete(m.id);
      m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result);
    }
  });
  const send = (method, params = {}) =>
    new Promise((res, rej) => {
      const i = ++id;
      pend.set(i, { res, rej });
      ws.send(JSON.stringify({ id: i, method, params }));
    });
  const ev = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    return r.result.value;
  };

  await new Promise((r) => ws.once('open', r));
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', {
    width: 1280,
    height: 720,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await send('Page.navigate', { url });

  for (let i = 0; i < 250; i++) {
    const s = await ev('document.body.dataset.state');
    if (s === 'title') break;
    await sleep(150);
  }

  const snapshot = `JSON.stringify({
    state: document.body.dataset.state,
    ready: document.body.dataset.sceneReady,
    warm: !!document.querySelector('[data-testid="scene-warmup-overlay"]'),
    intro: !!document.querySelector('[data-testid="opening-intro-overlay"]'),
    pct: document.querySelector('[data-testid="scene-warmup-percent"]')?.textContent ?? null
  })`;

  await ev(`document.querySelector('[data-testid="title-overlay"] button[data-start="true"]')?.click()`);
  const clickAt = Date.now();

  for (let i = 0; i < 40; i++) {
    const s = await ev(snapshot);
    console.log(`${String(Date.now() - clickAt).padStart(5)}ms  ${s}`);
    const parsed = JSON.parse(s);
    if (parsed.state === 'playing' && !parsed.warm) break;
    await sleep(400);
  }

  ws.close();
  chrome.kill();
  process.exit(0);
})().catch((e) => {
  console.error(e);
  chrome.kill();
  process.exit(1);
});
