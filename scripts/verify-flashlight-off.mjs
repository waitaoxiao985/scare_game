// Focused flashlight-off measurement: samples luminance every ~40 ms for 1.2 s
// starting immediately after the 'f' key, in a quiet corridor (no events triggered).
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
const port = 12100 + Math.floor(Math.random() * 300);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cdp-flash-'));

const chrome = spawn(
  CHROME,
  [
    '--headless=new',
    '--no-first-run',
    '--mute-audio',
    '--enable-unsafe-swiftshader',
    `--user-data-dir=${dir}`,
    `--remote-debugging-port=${port}`,
    '--window-size=640,360',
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
  await send('Page.navigate', { url });

  for (let i = 0; i < 400; i++) {
    const r = await ev('document.body.dataset.sceneReady').catch(() => null);
    if (r === '1') break;
    await sleep(150);
  }
  await sleep(2000);

  // Screenshot-decode luminance of the central 3D band (no HUD).
  const sampleLuma = async () => {
    const shot = await send('Page.captureScreenshot', {
      format: 'jpeg',
      quality: 70,
      clip: { x: 160, y: 150, width: 320, height: 90, scale: 1 },
    });
    const buf = Buffer.from(shot.data, 'base64');
    // JPEG is compressed; ask the page to decode it into a canvas for us.
    const b64 = buf.toString('base64');
    const luma = await ev(`(async () => {
      const img = new Image();
      img.src = 'data:image/jpeg;base64,${b64}';
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.width; c.height = img.height;
      const ctx = c.getContext('2d');
      ctx.drawImage(img, 0, 0);
      const d = ctx.getImageData(0, 0, c.width, c.height).data;
      let sum = 0;
      for (let i = 0; i < d.length; i += 4) {
        sum += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
      }
      return sum / (d.length / 4);
    })()`);
    return Number(luma.toFixed(2));
  };

  const before = await sampleLuma();

  // Press F exactly like a player.
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'f', code: 'KeyF', windowsVirtualKeyCode: 70 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'f', code: 'KeyF', windowsVirtualKeyCode: 70 });

  const timeline = [];
  for (let i = 0; i < 24; i++) {
    timeline.push(await sampleLuma());
  }

  await sleep(1400);
  const restored = await sampleLuma();

  const min = Math.min(...timeline);
  console.log(
    JSON.stringify(
      {
        beforeOff: before,
        firstAfterOff: timeline[0],
        minDuringFade: min,
        dipRatio: Number((min / Math.max(0.01, before)).toFixed(3)),
        restored,
        blackFrame: min < 2,
        timeline,
      },
      null,
      2
    )
  );

  ws.close();
  chrome.kill();
  process.exit(0);
})().catch((e) => {
  console.error(e);
  chrome.kill();
  process.exit(1);
});
