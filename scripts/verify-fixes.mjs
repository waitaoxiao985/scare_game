// Verifies the three reported bugs against a live dev/preview server via CDP.
//  1) Warm-up bar must keep advancing past 68% instead of freezing for seconds.
//  2) Switching the flashlight off must not dip to a black frame before brightening back.
//  3) Frame pacing should stay reasonable, and the FPS HUD toggle must work.
//
// Usage: node scripts/verify-fixes.mjs [url] [outDir]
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
const outDir = process.argv[3] ?? path.join(os.tmpdir(), 'scare-verify');
fs.mkdirSync(outDir, { recursive: true });

const width = 1280;
const height = 720;
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cdp-verify-'));
const port = 9800 + Math.floor(Math.random() * 300);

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

  await send('Page.navigate', { url });

  // ---- Bug 1: sample the warm-up progress label/percent continuously -------------------------
  // Installs an observer before the 3D scene mounts so no progress step is missed.
  const progressSamples = [];
  let sampling = true;
  const sampleProgress = async () => {
    while (sampling) {
      try {
        const snap = await evaluate(`(() => {
          const el = document.querySelector('[data-testid="scene-warmup-percent"]');
          const label = document.querySelector('[data-testid="scene-warmup-overlay"] .font-mono-meter.truncate');
          return {
            t: Math.round(performance.now()),
            overlay: !!document.querySelector('[data-testid="scene-warmup-overlay"]'),
            percent: el ? Number(el.textContent.replace('%','')) : null,
            label: label ? label.textContent.trim() : null,
            ready: document.body.dataset.sceneReady ?? null,
          };
        })()`);
        progressSamples.push(snap);
      } catch {
        /* page still navigating */
      }
      await sleep(120);
    }
  };
  const progressTask = sampleProgress();

  // Wait for the scene to report ready (or give up after 45s)
  const readyDeadline = Date.now() + 45000;
  let ready = false;
  while (Date.now() < readyDeadline) {
    const isReady = await evaluate(`document.body.dataset.sceneReady === '1'`).catch(() => false);
    if (isReady) {
      ready = true;
      break;
    }
    await sleep(200);
  }
  await sleep(600);
  sampling = false;
  await progressTask;

  // Analyse: find the longest gap where the displayed percent did not change.
  const seen = progressSamples.filter((s) => s.percent !== null);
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
  const reached100 = seen.some((s) => s.percent >= 100);
  const passed68 = seen.some((s) => s.percent > 68 && s.percent < 100);
  const maxPercent = Math.max(0, ...seen.map((s) => s.percent ?? 0));

  // ---- Bug 2: flashlight off must not produce a black frame --------------------------------
  // NOTE: reading the WebGL back buffer returns zeros because preserveDrawingBuffer is false,
  // so luminance is measured by decoding a real CDP screenshot inside the page.
  await sleep(1200);
  const sampleLuma = async () => {
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    const b64 = shot.data;
    return evaluate(`(async () => {
      const img = new Image();
      img.src = 'data:image/png;base64,${b64}';
      await img.decode();
      const c = document.createElement('canvas');
      c.width = 96; c.height = 54;
      const ctx = c.getContext('2d');
      ctx.drawImage(img, 0, 0, c.width, c.height);
      const d = ctx.getImageData(0, 0, c.width, c.height).data;
      let sum = 0;
      for (let i = 0; i < d.length; i += 4) {
        sum += d[i] * 0.2126 + d[i + 1] * 0.7152 + d[i + 2] * 0.0722;
      }
      return Number((sum / (c.width * c.height)).toFixed(2));
    })()`);
  };

  const lumaBefore = await sampleLuma();
  // Toggle flashlight off via the same handler the UI/keyboard uses.
  await evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', bubbles: true }))`);
  const lumaTimeline = [];
  for (let i = 0; i < 14; i++) {
    lumaTimeline.push({ ms: i * 80, luma: await sampleLuma() });
    await sleep(80);
  }
  await evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', bubbles: true }))`);
  await sleep(900);
  const lumaRestored = await sampleLuma();

  const minLuma = Math.min(...lumaTimeline.map((s) => s.luma ?? 0));
  const firstAfterOff = lumaTimeline[0]?.luma ?? 0;
  const dipRatio = lumaBefore && lumaBefore > 1 ? minLuma / lumaBefore : 1;

  // ---- Bug 3: frame pacing + FPS HUD toggle ------------------------------------------------
  const frameStats = await evaluate(`(async () => {
    const deltas = [];
    let last = performance.now();
    await new Promise((resolve) => {
      let n = 0;
      const step = (now) => {
        deltas.push(now - last);
        last = now;
        if (++n >= 150) resolve();
        else requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
    const sorted = deltas.slice(5).sort((a, b) => a - b);
    const avg = sorted.reduce((a, b) => a + b, 0) / Math.max(1, sorted.length);
    const p95 = sorted[Math.floor(sorted.length * 0.95)] ?? avg;
    return {
      avgMs: Number(avg.toFixed(2)),
      p95Ms: Number(p95.toFixed(2)),
      worstMs: Number((sorted[sorted.length - 1] ?? 0).toFixed(2)),
      frames: sorted.length,
    };
  })()`);

  const fpsToggle = await evaluate(`(() => {
    const open = document.querySelector('[data-testid="title-settings-btn"]');
    return { hasSettingsButton: !!open };
  })()`);

  // Enable the FPS HUD through the pause menu settings, then confirm the badge appears.
  await evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
  await sleep(400);
  const fpsEnabled = await evaluate(`(async () => {
    const btn = document.querySelector('[data-testid="pause-settings-btn"]');
    if (!btn) return { ok: false, reason: 'no pause settings button' };
    btn.click();
    await new Promise((r) => setTimeout(r, 350));
    const toggle = document.querySelector('[data-testid="toggle-fps-btn"]');
    if (!toggle) return { ok: false, reason: 'no fps toggle' };
    toggle.click();
    await new Promise((r) => setTimeout(r, 250));
    const close = [...document.querySelectorAll('button')].find((b) => b.textContent?.includes('保存并关闭'));
    close?.click();
    await new Promise((r) => setTimeout(r, 250));
    const resume = [...document.querySelectorAll('button')].find((b) => b.textContent?.includes('继续巡楼'));
    resume?.click();
    await new Promise((r) => setTimeout(r, 1600));
    const badge = document.querySelector('[data-testid="fps-hud-badge"]');
    return { ok: !!badge, text: badge ? badge.textContent.trim() : null };
  })()`);

  await sleep(500);
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  const shotPath = path.join(outDir, 'final.png');
  fs.writeFileSync(shotPath, Buffer.from(shot.data, 'base64'));

  const report = {
    url,
    sceneReady: ready,
    bug1_progress: {
      maxPercentSeen: maxPercent,
      passed68,
      reached100,
      longestStallMs,
      stallAtPercent,
      samples: seen.length,
      timeline: seen.filter((_, i) => i % 4 === 0).map((s) => `${s.percent}%`),
    },
    bug2_flashlight: {
      lumaBeforeOff: lumaBefore,
      firstFrameAfterOff: firstAfterOff,
      minLumaDuringFade: minLuma,
      dipRatio: Number(dipRatio.toFixed(3)),
      lumaRestored,
      timeline: lumaTimeline.map((s) => s.luma),
    },
    bug3_performance: {
      frameStats,
      settingsButton: fpsToggle.hasSettingsButton,
      fpsHud: fpsEnabled,
    },
    errors: logs.filter((l) => l.startsWith('[exception]') || l.startsWith('[error]')).slice(0, 10),
    screenshot: shotPath,
  };

  console.log(JSON.stringify(report, null, 2));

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
