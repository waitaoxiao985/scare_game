// Measures the REAL player path: title screen -> click 开始巡楼 -> 10.5s cinematic -> patrol.
// Verifies the warm-up bar keeps moving (never frozen) and that entering the patrol is instant,
// because the 3D floor pre-warms silently behind the cinematic.
//
// Usage: node scripts/verify-intro-prewarm.mjs [url] [outDir]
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

const url = process.argv[2] ?? 'http://localhost:4173/';
const outDir = process.argv[3] ?? path.join(os.tmpdir(), 'scare-intro');
fs.mkdirSync(outDir, { recursive: true });

const width = 1280;
const height = 720;
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cdp-intro-'));
const port = 10100 + Math.floor(Math.random() * 300);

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
  for (let i = 0; i < 120; i++) {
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
  const logs = [];

  ws.on('message', (raw) => {
    const msg = JSON.parse(raw.toString());
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
    } else if (msg.method === 'Runtime.consoleAPICalled') {
      logs.push(`[${msg.params.type}] ` + msg.params.args.map((a) => a.value ?? a.description ?? a.type).join(' '));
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

  const t0 = Date.now();
  await send('Page.navigate', { url });

  // Wait for the boot loader to finish so the title screen is interactive.
  for (let i = 0; i < 200; i++) {
    const ready = await evaluate(`document.body.dataset.state === 'title' && !document.querySelector('[data-testid="title-boot-loader"]')`).catch(() => false);
    if (ready) break;
    await sleep(150);
  }
  const titleReadyMs = Date.now() - t0;

  // Start the patrol exactly like a player clicking the button.
  await evaluate(`document.querySelector('[data-testid="title-overlay"] button[data-start="true"]')?.click()`);
  const clickAt = Date.now();

  // Sample warm-up percent + whether the cinematic still covers the screen.
  const samples = [];
  let running = true;
  const sampler = (async () => {
    while (running) {
      try {
        samples.push(
          await evaluate(`(() => {
            const el = document.querySelector('[data-testid="scene-warmup-percent"]');
            return {
              t: Math.round(performance.now()),
              state: document.body.dataset.state ?? null,
              percent: el ? Number(el.textContent.replace('%','')) : null,
              intro: !!document.querySelector('[data-testid="opening-intro-overlay"]'),
              ready: document.body.dataset.sceneReady ?? null,
            };
          })()`)
        );
      } catch {
        /* navigating */
      }
      await sleep(100);
    }
  })();

  // Skip the cinematic right away to stress-test the "skip intro" path.
  await sleep(1400);
  const sceneReadyDuringIntro = await evaluate(`document.body.dataset.sceneReady`);
  await evaluate(`document.querySelector('[data-testid="skip-intro-button"]')?.click()`);

  // Time how long until the patrol is actually interactive (no warm-up curtain left).
  let patrolAt = null;
  for (let i = 0; i < 300; i++) {
    const snap = await evaluate(`(() => ({
      state: document.body.dataset.state ?? null,
      warmup: !!document.querySelector('[data-testid="scene-warmup-overlay"]'),
      ready: document.body.dataset.sceneReady ?? null,
    }))()`).catch(() => null);
    if (snap && snap.state === 'playing' && !snap.warmup && snap.ready === '1') {
      patrolAt = Date.now();
      break;
    }
    await sleep(100);
  }

  await sleep(400);
  running = false;
  await sampler;

  const seen = samples.filter((s) => s.percent !== null);
  let longestStallMs = 0;
  let stallAtPercent = null;
  let stallStart = null;
  let prev = null;
  for (const s of seen) {
    if (prev && s.percent === prev.percent) {
      if (stallStart === null) stallStart = prev.t;
      const dur = s.t - stallStart;
      if (dur > longestStallMs) {
        longestStallMs = dur;
        stallAtPercent = s.percent;
      }
    } else {
      stallStart = null;
    }
    prev = s;
  }

  const shot = await send('Page.captureScreenshot', { format: 'png' });
  const shotPath = path.join(outDir, 'patrol.png');
  fs.writeFileSync(shotPath, Buffer.from(shot.data, 'base64'));

  console.log(
    JSON.stringify(
      {
        titleReadyMs,
        sceneReadyBeforeIntroEnded: sceneReadyDuringIntro,
        introToPatrolMs: patrolAt ? patrolAt - clickAt : null,
        bug1_progress: {
          maxPercent: Math.max(0, ...seen.map((s) => s.percent ?? 0)),
          longestStallMs,
          stallAtPercent,
          samples: seen.length,
          timeline: seen.filter((_, i) => i % 3 === 0).map((s) => s.percent),
        },
        errors: logs.filter((l) => l.startsWith('[exception]') || l.startsWith('[error]')).slice(0, 8),
        screenshot: shotPath,
      },
      null,
      2
    )
  );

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
