// Verifies the floor-transition loading gate via CDP against a live dev/preview server.
//
// Measures, for each stairwell ascent (1F→2F…→7F):
//   t0        curtain appears ([data-testid="floor-transition-overlay"])
//   floorSwap React floor state flips (dataset.floor) — the ~450ms mark
//   curtain   curtain lifts (fixed timer in CorridorPreview)
//   scene3d   the 3D scene reports the new floor built + shaders precompiled
//             (dataset.floorNumber flips)
// Bug signature: scene3d > curtain → the player is dropped into an unfinished
// scene and every frame of the remaining build lands as a visible hitch.
//
// Usage: node scripts/verify-floor-loading.mjs [url]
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

const width = 1280;
const height = 720;
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cdp-floorload-'));
const port = 9700 + Math.floor(Math.random() * 300);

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
  /** Every uncaught exception / console.error raised by the page during the run. */
  const pageErrors = [];

  ws.on('message', (raw) => {
    const msg = JSON.parse(raw.toString());
    if (msg.method === 'Runtime.exceptionThrown') {
      pageErrors.push(
        msg.params?.exceptionDetails?.exception?.description ??
          msg.params?.exceptionDetails?.text ??
          'unknown exception'
      );
      return;
    }
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params?.type === 'error') {
      pageErrors.push(
        (msg.params.args ?? [])
          .map((a) => a.value ?? a.description ?? a.type)
          .join(' ')
      );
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

  await send('Page.navigate', { url });

  // Wait for the 1F scene to report ready.
  const readyDeadline = Date.now() + 60000;
  while (Date.now() < readyDeadline) {
    const ready = await evaluate(`document.body.dataset.sceneReady === '1'`).catch(() => false);
    if (ready) break;
    await sleep(250);
  }
  await sleep(800);

  const bootTimings = await evaluate(`document.body.dataset.warmupTimings ?? '{}'`);

  // Install a long-frame detector: records every rAF gap > 48ms with a timestamp.
  await evaluate(`(() => {
    window.__frameGaps = [];
    let last = performance.now();
    const tick = (now) => {
      const gap = now - last;
      if (gap > 48) window.__frameGaps.push({ t: Math.round(now), gap: Math.round(gap) });
      last = now;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    return true;
  })()`);

  // Locate the real ascendFloor callback through the React fiber hook chain.
  // The patrol component is CorridorPreviewBody (inside a memo wrapper), so scan
  // every function-component fiber along the return chain (dev-server only —
  // relies on unminified function sources).
  const findAscend = `(() => {
    const canvas = document.querySelector('canvas');
    if (!canvas) return 'NO_CANVAS';
    let fiber = null;
    for (let el = canvas.parentElement; el; el = el.parentElement) {
      const key = Object.keys(el).find((k) => k.startsWith('__reactFiber'));
      if (key) { fiber = el[key]; break; }
    }
    if (!fiber) return 'NO_FIBER';
    for (let f = fiber; f; f = f.return) {
      if (typeof f.type !== 'function') continue;
      for (let hook = f.memoizedState; hook; hook = hook.next) {
        const ms = hook.memoizedState;
        if (Array.isArray(ms) && typeof ms[0] === 'function' && ms[0].toString().includes('playStairAscend')) {
          window.__ascendFloor = ms[0];
          return 'FOUND';
        }
      }
    }
    return 'HOOK_NOT_FOUND';
  })()`;
  const found = await evaluate(findAscend);
  if (found !== 'FOUND') {
    throw new Error(`ascendFloor not located: ${found}`);
  }

  // Snapshot helper: what the player currently perceives.
  const snap = `(() => ({
    t: Math.round(performance.now()),
    curtain: !!document.querySelector('[data-testid="floor-transition-overlay"]'),
    percent: document.querySelector('[data-testid="floor-transition-percent"]')?.textContent?.trim() ?? null,
    label: document.querySelector('[data-testid="floor-transition-stage"]')?.textContent?.trim() ?? null,
    reactFloor: document.body.dataset.floor ?? null,
    scene3dFloor: document.body.dataset.floorNumber ?? null,
    frameGapCount: window.__frameGaps.length,
  }))()`;

  const MAX_FLOOR = 7;
  const results = [];
  for (let floor = 1; floor < MAX_FLOOR; floor++) {
    // Re-scan for a fresh ascendFloor closure before every ascent — the callback is
    // recreated per render with the current floorNumber baked in.
    const found = await evaluate(findAscend);
    if (found !== 'FOUND') {
      throw new Error(`ascendFloor not located before ${floor}F ascent: ${found}`);
    }
    const gapsBefore = await evaluate(`window.__frameGaps.length`);
    const t0 = await evaluate(`(window.__ascendFloor(), Math.round(performance.now()))`);

    // Poll until the 3D scene has finished building the next floor (or timeout).
    let tCurtainUp = null;
    let tFloorSwap = null;
    let tCurtainDown = null;
    let tScene3d = null;
    const percents = [];
    const stages = [];
    const deadline = Date.now() + 30000;
    while (Date.now() < deadline) {
      const s = await evaluate(snap);
      if (s.curtain && tCurtainUp === null) tCurtainUp = s.t;
      if (s.curtain && s.percent !== null) {
        if (percents[percents.length - 1] !== s.percent) percents.push(s.percent);
        if (s.label && stages[stages.length - 1] !== s.label) stages.push(s.label);
      }
      if (tCurtainUp !== null && Number(s.reactFloor) === floor + 1 && tFloorSwap === null) tFloorSwap = s.t;
      if (tCurtainUp !== null && !s.curtain && tCurtainDown === null) tCurtainDown = s.t;
      if (tCurtainDown !== null && Number(s.scene3dFloor) === floor + 1 && tScene3d === null) tScene3d = s.t;
      if (tScene3d !== null) break;
      await sleep(40);
    }
    const gapsAfter = await evaluate(`window.__frameGaps.length`);
    results.push({
      ascent: `${floor}F → ${floor + 1}F`,
      curtainUp: tCurtainUp - t0,
      reactFloorSwap: tFloorSwap !== null ? tFloorSwap - t0 : null,
      curtainDown: tCurtainDown !== null ? tCurtainDown - t0 : null,
      scene3dReady: tScene3d !== null ? tScene3d - t0 : null,
      exposedMs: tCurtainDown !== null && tScene3d !== null ? Math.max(0, tScene3d - tCurtainDown) : null,
      bigFramesAfterCurtain: Math.max(0, gapsAfter - gapsBefore),
      percents,
      stages,
    });
    // Let the scene settle before the next ascent (ascendFloor has a 1.6s guard anyway).
    await sleep(2200);
  }

  chrome.kill();

  console.log('1F boot warmup timings (ms since boot start):');
  console.log(' ', bootTimings);
  console.log('');
  console.log('Per-ascent timeline (ms from ascendFloor call):');
  for (const r of results) {
    console.log(
      `  ${r.ascent.padEnd(9)} curtain@${r.curtainUp} reactSwap@${r.reactFloorSwap} ` +
        `curtainDown@${r.curtainDown} scene3dReady@${r.scene3dReady} ` +
        `EXPOSED=${r.exposedMs ?? '?'}ms bigFrames=${r.bigFramesAfterCurtain}`
    );
    console.log(`             percent ${r.percents.join(' → ')}`);
    console.log(`             stages  ${r.stages.join(' | ')}`);
  }
  const worst = Math.max(0, ...results.map((r) => r.exposedMs ?? 0));
  // The curtain must never open on a bar that already claims most of the work is done.
  const firstPercents = results.map((r) => Number.parseInt(r.percents[0] ?? '100', 10));
  const jumped = firstPercents.some((p) => p > 25);
  console.log('');
  console.log(`First visible percent per ascent: ${firstPercents.join(', ')}`);
  console.log(
    jumped
      ? 'FAIL: the stairwell bar starts at ~70% (boot percentages leaked into the swap timeline).'
      : 'PASS: every stairwell bar starts near zero and grows with the real build.'
  );
  console.log('');
  console.log(
    worst > 250
      ? `FAIL: worst exposed-but-unbuilt window ${worst}ms after the curtain already lifted.`
      : `PASS: the curtain always covers the floor build (worst exposure ${worst}ms).`
  );
  console.log('');
  if (pageErrors.length > 0) {
    console.log(`Page errors during the run (${pageErrors.length}):`);
    for (const e of pageErrors.slice(0, 10)) console.log(`  - ${e.split('\n')[0]}`);
  } else {
    console.log('PASS: no uncaught exceptions or console errors while swapping floors.');
  }
  if (jumped || pageErrors.length > 0) process.exitCode = 1;

  await new Promise((r) => setTimeout(r, 300));
  process.exit(0);
};

main().catch((err) => {
  console.error(err);
  try { chrome.kill(); } catch { /* already gone */ }
  process.exit(1);
});
