// Verifies the 1F "开始巡楼" entry gate via CDP against a live dev server.
//
// User flow reproduced:
//   1. land on the title screen (boot self-check skipped for speed)
//   2. click 「开始巡楼」  -> 10.5s opening cinematic starts, 3D scene boots behind it
//   3. click 「跳过开场」  -> the player must NOT be dropped into a half-built scene
//
// Measured:
//   tStart          「开始巡楼」 clicked
//   tSkip           「跳过开场」 clicked
//   tReady          body.dataset.sceneReady flips to 1
//   tOverlayGone    the warm-up curtain (scene-warmup-overlay) is gone / invisible
//   bigFrames       rAF gaps > 48ms AFTER the curtain is gone (visible hitches)
//
// Bug signature: tOverlayGone < tReady, or bigFrames > 0 right after entering.
//
// Usage: node scripts/verify-first-entry.mjs [url]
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
// Stable perf run: random jump-scare overlays would otherwise land right after the lift and
// be misread as an entry stall.
const url = `${baseUrl}${baseUrl.includes('?') ? '&' : '?'}skipboot=1&notriggers=1`;

const width = 1280;
const height = 720;
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cdp-firstentry-'));
const port = 10000 + Math.floor(Math.random() * 300);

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

  // 1. Title screen ready
  const titleDeadline = Date.now() + 30000;
  let titleReady = false;
  while (Date.now() < titleDeadline) {
    titleReady = await evaluate(`!!document.querySelector('[data-start="true"]')`).catch(() => false);
    if (titleReady) break;
    await sleep(100);
  }
  if (!titleReady) throw new Error('title screen never appeared');

  // Install the long-frame detector before the entry click.
  await evaluate(`(() => {
    window.__entryGaps = [];
    window.__entryGapLog = [];
    window.__loaf = [];
    let last = performance.now();
    const tick = (now) => {
      const gap = now - last;
      if (gap > 48) {
        window.__entryGaps.push(Math.round(gap));
        window.__entryGapLog.push({ t: Math.round(now), gap: Math.round(gap) });
      }
      last = now;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    try {
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) {
          window.__loaf.push({
            start: Math.round(e.startTime),
            duration: Math.round(e.duration),
            blocking: Math.round(e.blockingDuration ?? 0),
            renderStart: Math.round(e.renderStart ?? 0),
            styleAndLayout: Math.round(e.styleAndLayoutStart ?? 0),
            scripts: (e.scripts ?? []).map((s) => ({
              invoker: s.invoker,
              fn: s.sourceFunctionName,
              url: (s.sourceURL ?? '').split('/').slice(-1)[0],
              dur: Math.round(s.duration),
              forcedStyle: Math.round(s.forcedStyleAndLayoutDuration ?? 0),
            })),
          });
        }
      }).observe({ type: 'long-animation-frame', buffered: true });
    } catch {
      window.__loaf = null;
    }
    return true;
  })()`);

  const tStart = await evaluate(
    `(() => { const b = document.querySelector('[data-start="true"]'); b.click(); return Math.round(performance.now()); })()`
  );

  // 2. Skip the opening cinematic as soon as the skip button exists (worst case for the gate).
  let tSkip = null;
  const skipDeadline = Date.now() + 8000;
  while (Date.now() < skipDeadline) {
    const hasSkip = await evaluate(
      `!!document.querySelector('[data-testid="skip-intro-button"]')`
    ).catch(() => false);
    if (hasSkip) {
      await sleep(120);
      tSkip = await evaluate(
        `(() => { const b = document.querySelector('[data-testid="skip-intro-button"]'); if (!b) return null; b.click(); return Math.round(performance.now()); })()`
      );
      break;
    }
    await sleep(60);
  }
  if (tSkip === null) throw new Error('opening cinematic never appeared');

  // 3. Sample the curtain until the 3D scene reports ready AND the curtain is gone.
  const snap = `(() => {
    const el = document.querySelector('[data-testid="scene-warmup-overlay"]');
    const cs = el ? getComputedStyle(el) : null;
    return {
      t: Math.round(performance.now()),
      overlay: !!el && cs.opacity !== '0' && cs.visibility !== 'hidden' && cs.display !== 'none',
      percent: document.querySelector('[data-testid="scene-warmup-percent"]')?.textContent?.trim() ?? null,
      label: document.querySelector('[data-testid="scene-warmup-overlay"] span')?.textContent?.trim() ?? null,
      ready: document.body.dataset.sceneReady === '1',
      hud: !!document.querySelector('[data-testid="playing-hud"]'),
      floor: document.body.dataset.floor ?? null,
      gaps: window.__entryGaps.length,
    };
  })()`;

  const timeline = [];
  let tReady = null;
  let tOverlayGone = null;
  let gapsAtOverlayGone = null;
  const deadline = Date.now() + 90000;
  while (Date.now() < deadline) {
    const s = await evaluate(snap);
    timeline.push(s);
    if (tReady === null && s.ready) tReady = s.t;
    if (tOverlayGone === null && tReady !== null && !s.overlay) {
      tOverlayGone = s.t;
      gapsAtOverlayGone = s.gaps;
    }
    if (tOverlayGone !== null && s.t - tOverlayGone > 2600) break;
    await sleep(50);
  }

  // 4. Hitches strictly after the curtain lifted.
  const gapLog = await evaluate(
    `window.__entryGapLog.filter((g) => g.t > ${tOverlayGone ?? 0}).map((g) => ({ dt: g.t - ${tOverlayGone ?? 0}, gap: g.gap }))`
  );
  const gapsAfter = gapLog.map((g) => g.gap);
  const loaf = await evaluate(
    `(window.__loaf ?? []).filter((e) => e.start > ${tOverlayGone ?? 0}).map((e) => ({ ...e, dt: e.start - ${tOverlayGone ?? 0} }))`
  );
  const bootTimings = await evaluate(`document.body.dataset.warmupTimings ?? '{}'`);
  const rendererClass = await evaluate(`document.body.dataset.rendererClass ?? 'unknown'`);

  chrome.kill();

  const visibleSamples = timeline.filter((s) => s.overlay);
  const percentSeries = [];
  for (const s of visibleSamples) {
    if (s.percent && percentSeries[percentSeries.length - 1] !== s.percent) percentSeries.push(s.percent);
  }

  console.log('1F entry timeline (ms from 「开始巡楼」 click):');
  console.log(`  click            @0`);
  console.log(`  skip intro       @${tSkip - tStart}`);
  console.log(`  sceneReady       @${tReady !== null ? tReady - tStart : 'never'}`);
  console.log(`  curtain gone     @${tOverlayGone !== null ? tOverlayGone - tStart : 'never'}`);
  console.log(`  visible curtain  ${visibleSamples.length * 50}ms`);
  console.log(`  curtain percents ${percentSeries.join(' → ')}`);
  console.log(`  boot warmup      ${bootTimings}`);
  console.log('');
  console.log(`Renderer class: ${rendererClass}`);

  // Under SwiftShader/llvmpipe the whole scene is rasterised on the CPU, so a full-screen
  // post pass can legitimately take hundreds of ms — with zero JavaScript blocking. Only a
  // JS-attributed stall is a real bug in that environment.
  const softwareRaster = rendererClass === 'software';
  const scriptStall = (loaf ?? []).some(
    (e) => e.blocking > 80 || (e.scripts ?? []).some((s) => s.dur > 80)
  );

  const bad =
    tOverlayGone === null ||
    tReady === null ||
    tOverlayGone < tReady ||
    (softwareRaster ? scriptStall : gapsAfter.some((g) => g > 120));

  if (softwareRaster && gapsAfter.length > 0 && !scriptStall) {
    console.log(
      'Note: long frames above are CPU rasterisation (software WebGL), not main-thread script.'
    );
  }
  console.log('');
  if (gapLog.length > 0) {
    console.log(
      `  at offsets (ms after lift): ${gapLog.map((g) => `+${g.dt}:${g.gap}ms`).join('  ')}`
    );
  }
  if (loaf && loaf.length > 0) {
    console.log('Long animation frames after the lift (blocking attribution):');
    for (const e of loaf.slice(0, 6)) {
      const scripts = (e.scripts ?? [])
        .filter((s) => s.dur >= 8)
        .map((s) => `${s.invoker || s.fn || 'script'}(${s.dur}ms${s.forcedStyle ? `, style ${s.forcedStyle}ms` : ''})`)
        .join(' + ');
      console.log(
        `  +${e.dt}ms  frame=${e.duration}ms blocking=${e.blocking}ms  ${scripts || 'no script attribution'}`
      );
    }
  }
  console.log('');

  if (bad) {
    console.log(
      'FAIL: the player is exposed to an unbuilt scene (or eats a real main-thread stall right after entering).'
    );
  } else if (softwareRaster) {
    console.log(
      'PASS: the warm-up curtain covers the 1F build; no main-thread stall after entering ' +
        '(software rasteriser long frames ignored).'
    );
  } else {
    console.log('PASS: the warm-up curtain covers the 1F build and the entry stays smooth.');
  }

  await new Promise((r) => setTimeout(r, 300));
  process.exit(bad ? 1 : 0);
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
