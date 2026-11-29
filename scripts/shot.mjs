// Headless screenshot via Chrome DevTools Protocol (no extra deps: ws is already installed).
// Usage: node scripts/shot.mjs "<url>" "<out.png>" [waitMs] [width] [height] [evalJs]
// evalJs runs after the page settles (e.g. dispatch a Space keydown to wake the lamps).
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

const url = process.argv[2] ?? 'http://localhost:3000/?autostart=1';
const out = process.argv[3] ?? 'shot.png';
const waitMs = Number(process.argv[4] ?? 9000);
const width = Number(process.argv[5] ?? 1280);
const height = Number(process.argv[6] ?? 720);
const evalJs = process.argv[7] ?? '';

const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cdp-shot-'));
const port = 9500 + Math.floor(Math.random() * 300);

const chrome = spawn(
  CHROME,
  [
    '--headless=new',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--mute-audio',
    '--hide-scrollbars',
    '--enable-unsafe-swiftshader',
    `--user-data-dir=${userDataDir}`,
    `--remote-debugging-port=${port}`,
    `--window-size=${width},${height}`,
    'about:blank',
  ],
  { stdio: 'ignore' }
);

const getJson = (p) =>
  new Promise((resolve, reject) => {
    http
      .get({ host: '127.0.0.1', port, path: p }, (res) => {
        let body = '';
        res.on('data', (c) => (body += c));
        res.on('end', () => {
          try {
            resolve(JSON.parse(body));
          } catch (e) {
            reject(e);
          }
        });
      })
      .on('error', reject);
  });

const waitForTargets = async () => {
  for (let i = 0; i < 100; i++) {
    try {
      const list = await getJson('/json/list');
      const page = list.find((t) => t.type === 'page');
      if (page?.webSocketDebuggerUrl) return page;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('Chrome DevTools endpoint never became ready');
};

const main = async () => {
  const target = await waitForTargets();
  const ws = new WebSocket(target.webSocketDebuggerUrl, { perMessageDeflate: false });
  let id = 0;
  const pending = new Map();
  const logs = [];

  ws.on('message', (raw) => {
    const msg = JSON.parse(raw.toString());
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
    } else if (msg.method === 'Runtime.consoleAPICalled') {
      logs.push(
        `[${msg.params.type}] ` +
          msg.params.args.map((a) => a.value ?? a.description ?? a.type).join(' ')
      );
    } else if (msg.method === 'Runtime.exceptionThrown') {
      logs.push('[exception] ' + (msg.params.exceptionDetails.exception?.description ?? ''));
    }
  });

  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const msgId = ++id;
      pending.set(msgId, { resolve, reject });
      ws.send(JSON.stringify({ id: msgId, method, params }));
    });

  await new Promise((r) => ws.once('open', r));
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await send('Page.navigate', { url });
  await new Promise((r) => setTimeout(r, waitMs));

  // Optional pre-capture interaction (e.g. stomp to wake the sound-activated lamps).
  if (evalJs) {
    await send('Runtime.evaluate', { expression: evalJs, awaitPromise: true });
    await new Promise((r) => setTimeout(r, 800));
  }

  const probe = await send('Runtime.evaluate', {
    expression: `JSON.stringify({
      state: document.body.dataset.state ?? null,
      pipeline: document.body.dataset.postPipeline ?? null,
      floor: document.querySelector('[data-testid="hud-floor-value"]')?.textContent ?? null,
      zone: document.querySelector('[data-testid="hud-zone-label"]')?.textContent ?? null,
      minimap: !!document.querySelector('[data-testid="floor-minimap"]'),
      canvas: !!document.querySelector('canvas'),
      fallback: !!document.querySelector('[data-testid="corridor-3d-fallback"]')
    })`,
    returnByValue: true,
  });

  const shot = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(out, Buffer.from(shot.data, 'base64'));

  console.log('PROBE', probe.result.value);
  if (logs.length) console.log('LOGS\n' + logs.slice(-25).join('\n'));
  console.log('SAVED', out, fs.statSync(out).size);

  ws.close();
  chrome.kill();
  process.exit(0);
};

main().catch((e) => {
  console.error('FAILED', e);
  try {
    chrome.kill();
  } catch {}
  process.exit(1);
});
