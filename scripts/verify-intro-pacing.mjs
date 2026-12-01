// Verifies the opening story is reader-paced (no auto-play).
//
// Regression it guards against: the 4-act cinematic used to advance on a 10.5s timer, so
// players were rushed past the story. Now each 幕 is a page that only turns on
// 「下一步」 / Enter / Space, and the last page enters 1F.
//
// Checks:
//   1. the intro is still on page 1 after 13s of doing nothing (longer than the old timer)
//   2. each click advances exactly one page (1 → 2 → 3 → 4)
//   3. the last page's primary button reads 推门进入 1F and lands in gameplay
//   4. Space also turns a page
//
// Usage: node scripts/verify-intro-pacing.mjs [url]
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
const url = `${baseUrl}${baseUrl.includes('?') ? '&' : '?'}skipboot=1`;

const width = 1280;
const height = 720;
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cdp-intropace-'));
const port = 10800 + Math.floor(Math.random() * 300);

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
  const pageErrors = [];

  ws.on('message', (raw) => {
    const msg = JSON.parse(raw.toString());
    if (msg.method === 'Runtime.exceptionThrown') {
      pageErrors.push(msg.params?.exceptionDetails?.text ?? 'exception');
      return;
    }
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

  const state = () =>
    evaluate(`(() => {
      const overlay = document.querySelector('[data-testid="opening-intro-overlay"]');
      const nextBtn = document.querySelector('[data-testid="intro-next-button"]');
      return {
        overlay: !!overlay,
        step: document.body.dataset.introStep ?? null,
        total: document.body.dataset.introTotalSteps ?? null,
        title: overlay?.querySelector('h2')?.textContent?.trim() ?? null,
        button: nextBtn?.textContent?.trim() ?? null,
        playing: !!document.querySelector('[data-testid="playing-hud"]'),
        phase: document.body.dataset.state ?? null,
      };
    })()`);

  const openIntro = async () => {
    await send('Page.navigate', { url });
    const deadline = Date.now() + 30000;
    while (Date.now() < deadline) {
      const ok = await evaluate(`!!document.querySelector('[data-start="true"]')`).catch(() => false);
      if (ok) break;
      await sleep(100);
    }
    await evaluate(`document.querySelector('[data-start="true"]').click()`);
    const introDeadline = Date.now() + 15000;
    while (Date.now() < introDeadline) {
      const s = await state();
      if (s.overlay && s.step === '1') return s;
      await sleep(100);
    }
    throw new Error('opening intro never reached page 1');
  };

  const results = [];

  // ---- Pass 1: no auto-play + click paging + final page enters the game ----
  const first = await openIntro();
  results.push(['page 1 on open', first.step, first.title, first.button]);

  // Wait longer than the old 10.5s cinematic. A timer-driven intro would have finished by now.
  await sleep(13000);
  const idle = await state();
  results.push(['page after 13s idle', idle.step, idle.title, idle.button]);

  const noAutoPlay = idle.overlay && idle.step === '1';

  const clickNext = async () => {
    await sleep(450);
    await evaluate(`document.querySelector('[data-testid="intro-next-button"]').click()`);
    await sleep(450);
    return state();
  };

  const page2 = await clickNext();
  results.push(['click #1', page2.step, page2.title, page2.button]);
  const page3 = await clickNext();
  results.push(['click #2', page3.step, page3.title, page3.button]);
  const page4 = await clickNext();
  results.push(['click #3', page4.step, page4.title, page4.button]);

  await sleep(450);
  await evaluate(`document.querySelector('[data-testid="intro-next-button"]').click()`);
  await sleep(900);
  const entered = await state();
  results.push(['click #4 (enter 1F)', entered.step, entered.title, entered.button]);

  const paged =
    page2.step === '2' && page3.step === '3' && page4.step === '4' && entered.playing;

  // ---- Pass 2: keyboard paging ----
  const again = await openIntro();
  await sleep(500);
  await evaluate(
    `window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }))`
  );
  await sleep(450);
  const viaSpace = await state();
  results.push(['Space key', viaSpace.step, viaSpace.title, viaSpace.button]);
  const keyboardOk = viaSpace.step === '2';
  await sleep(300);

  chrome.kill();

  console.log('Reader-paced opening timeline:');
  for (const [label, step, title, button] of results) {
    console.log(
      `  ${label.padEnd(22)} page=${step ?? '-'}  「${title ?? '-'}」  button="${button ?? '-'}"`
    );
  }
  console.log('');

  const pass = noAutoPlay && paged && keyboardOk && pageErrors.length === 0;
  console.log(
    noAutoPlay
      ? 'PASS: nothing advances on its own (still on page 1 after 13s).'
      : `FAIL: the intro advanced without player input (page ${idle.step}).`
  );
  console.log(
    paged
      ? 'PASS: 下一步 turns exactly one page, and the last page enters 1F.'
      : 'FAIL: click paging or the final page hand-off is broken.'
  );
  console.log(
    keyboardOk ? 'PASS: Space turns the page.' : 'FAIL: keyboard paging is broken.'
  );
  if (pageErrors.length > 0) {
    console.log(`FAIL: ${pageErrors.length} page exception(s):`);
    for (const e of pageErrors.slice(0, 5)) console.log(`  - ${e}`);
  }

  process.exit(pass ? 0 : 1);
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
