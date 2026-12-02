// Headless CDP probe: confirm the GLB onryo actually renders in the live scene.
// Usage: node scripts/verify-lin-suqiu-glb.mjs [url]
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
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cdp-linsuqiu-'));
const port = 9600 + Math.floor(Math.random() * 300);
const shotPath = path.resolve('build/glb_live.png');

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
    '--use-gl=angle',
    '--use-angle=swiftshader',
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
  for (let i = 0; i < 150; i++) {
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

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const main = async () => {
  const target = await waitForTargets();
  const ws = new WebSocket(target.webSocketDebuggerUrl, { perMessageDeflate: false });
  let id = 0;
  const pending = new Map();
  const errors = [];
  const logs = [];

  ws.on('message', (raw) => {
    const msg = JSON.parse(raw.toString());
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
    } else if (msg.method === 'Runtime.exceptionThrown') {
      errors.push(msg.params.exceptionDetails.exception?.description ?? 'exception');
    } else if (msg.method === 'Runtime.consoleAPICalled') {
      const text = (msg.params.args ?? [])
        .map((a) => a.value ?? a.description ?? '')
        .join(' ');
      if (/paleGhost|GLB|lin_suqiu/i.test(text)) logs.push(text);
    }
  });

  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const msgId = ++id;
      pending.set(msgId, { resolve, reject });
      ws.send(JSON.stringify({ id: msgId, method, params }));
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
    return res.result.value;
  };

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

  const deadline = Date.now() + 60000;
  let ready = false;
  while (Date.now() < deadline) {
    const ok = await evaluate(`document.body.dataset.sceneReady === '1'`).catch(() => false);
    if (ok) {
      ready = true;
      break;
    }
    await sleep(300);
  }
  if (!ready) throw new Error('scene never became ready');

  await sleep(3000);

  const probe = await evaluate(`(() => {
    const d = document.body.dataset;
    return {
      ghostMode: d.ghostMode ?? null,
      paleGhostGlb: d.paleGhostGlb ?? null,
      warmupTimings: d.warmupTimings ?? null,
      sceneReady: d.sceneReady ?? null,
    };
  })()`);

  const shot = await send('Page.captureScreenshot', { format: 'png' });
  fs.mkdirSync(path.dirname(shotPath), { recursive: true });
  fs.writeFileSync(shotPath, Buffer.from(shot.data, 'base64'));

  // Ghost drifts on its own timeline; grab a few frames so a review never lands on an empty beat.
  for (let i = 1; i <= 3; i++) {
    await sleep(1200);
    const extra = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(shotPath.replace(/\.png$/, `_${i}.png`), Buffer.from(extra.data, 'base64'));
  }

  console.log(
    JSON.stringify(
      { url, sceneReady: ready, probe, errors: errors.slice(0, 5), logs: logs.slice(0, 8), shotPath },
      null,
      2
    )
  );

  ws.close();
  chrome.kill();
};

main().catch((e) => {
  console.error('FAILED', e.message);
  chrome.kill();
  process.exit(1);
});
