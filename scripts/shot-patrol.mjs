// Captures a plain patrol screenshot (no red-alert event) for visual regression checks.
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

const url = process.argv[2] ?? 'http://localhost:4173/?autostart=1&skipboot=1';
const out = process.argv[3] ?? path.join(os.tmpdir(), 'patrol-plain.png');
const port = 11800 + Math.floor(Math.random() * 300);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cdp-shot-'));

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
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url });

  for (let i = 0; i < 400; i++) {
    const r = await ev('document.body.dataset.sceneReady').catch(() => null);
    if (r === '1') break;
    await sleep(150);
  }
  await sleep(2500);

  const shot = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(out, Buffer.from(shot.data, 'base64'));

  // Average luminance of the centre band of the 3D viewport (avoids the HUD overlays).
  const stats = await ev(`(() => {
    const c = document.querySelector('canvas');
    return c ? { w: c.width, h: c.height } : null;
  })()`);

  console.log(JSON.stringify({ out, canvas: stats }, null, 2));
  ws.close();
  chrome.kill();
  process.exit(0);
})().catch((e) => {
  console.error(e);
  chrome.kill();
  process.exit(1);
});
