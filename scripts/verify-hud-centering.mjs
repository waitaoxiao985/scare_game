// Verifies that the top danger banners and the walkie-talkie panel are horizontally
// centred in the viewport.
//
// Regression it guards against:
//   • `dangerToastPulse` animated `transform: translate(-50%, 0)`. Tailwind v4 emits
//     `-translate-x-1/2` as the `translate` property, so both applied and the banner was
//     pushed half its width to the left.
//   • `HudWalkieTalkie` had `lg:left-[calc(50%+140px)]`, which deliberately offset the
//     radio panel to the right on wide screens.
//
// Usage: node scripts/verify-hud-centering.mjs [url]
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

const baseUrl = process.argv[2] ?? 'http://localhost:3000/';
const url = `${baseUrl}${baseUrl.includes('?') ? '&' : '?'}autostart=1&notriggers=1&floor=2&taboo=red`;

const width = 1920;
const height = 1080;
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cdp-hudcenter-'));
const port = 10400 + Math.floor(Math.random() * 300);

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

  ws.on('message', (raw) => {
    const msg = JSON.parse(raw.toString());
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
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

  const measure = async (selector) =>
    evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return null;
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return {
        left: Math.round(r.left),
        right: Math.round(r.right),
        width: Math.round(r.width),
        center: Math.round(r.left + r.width / 2),
        opacity: cs.opacity,
        transform: cs.transform,
        translate: cs.translate,
      };
    })()`);

  const waitForScene = async () => {
    const readyDeadline = Date.now() + 90000;
    while (Date.now() < readyDeadline) {
      const ready = await evaluate(`document.body.dataset.sceneReady === '1'`).catch(() => false);
      if (ready) return true;
      await sleep(200);
    }
    return false;
  };

  const viewport = await evaluate(
    `({ width: window.innerWidth, height: window.innerHeight, center: Math.round(window.innerWidth / 2) })`
  );

  /**
   * Pass 1: an active Rule-3 taboo raises the crimson banner.
   * Pass 2: no taboo, so the walkie engine is allowed to air its opening call.
   */
  const passes = [
    {
      label: 'pass 1 · taboo banner',
      url: `${baseUrl}${baseUrl.includes('?') ? '&' : '?'}autostart=1&notriggers=1&floor=2&taboo=red`,
      waitMs: 1200,
      targets: [['taboo banner', '[data-testid="active-rule-taboo-banner"]']],
    },
    {
      label: 'pass 2 · walkie',
      url: `${baseUrl}${baseUrl.includes('?') ? '&' : '?'}autostart=1&notriggers=1&floor=2`,
      waitMs: 9000,
      targets: [
        ['walkie panel', '[data-testid="walkie-talkie"]'],
        ['normal toast', '[data-testid="event-toast-normal"]'],
      ],
    },
  ];

  const rows = [];
  for (const pass of passes) {
    await send('Page.navigate', { url: pass.url });
    const ok = await waitForScene();
    if (!ok) throw new Error(`${pass.label}: scene never became ready`);
    await sleep(pass.waitMs);
    for (const [label, sel] of pass.targets) {
      rows.push([`${pass.label} · ${label}`, await measure(sel)]);
    }
  }

  chrome.kill();

  console.log(`Viewport ${viewport.width}×${viewport.height}, centre X = ${viewport.center}`);
  let failed = false;
  for (const [label, m] of rows) {
    if (!m) {
      console.log(`  ${label} — not present`);
      continue;
    }
    const delta = m.center - viewport.center;
    const ok = Math.abs(delta) <= 1;
    if (!ok) failed = true;
    console.log(
      `  ${label} — x=${m.left}..${m.right} (w=${m.width}) centre=${m.center} ` +
        `Δ=${delta > 0 ? '+' : ''}${delta}px ${ok ? 'OK' : 'OFF-CENTRE'}`
    );
    console.log(`    translate=${m.translate} transform=${m.transform}`);
  }

  console.log('');
  console.log(
    failed
      ? 'FAIL: at least one HUD panel is not horizontally centred.'
      : 'PASS: all measured HUD panels are horizontally centred.'
  );
  process.exit(failed ? 1 : 0);
};

main().catch((err) => {
  console.error(err);
  try {
    chrome.kill();
  } catch {
    /* already gone */
  }
  process.exit(1);
});
