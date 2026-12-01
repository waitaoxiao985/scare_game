// 验收：站立不动 10 秒内 CorridorPreview 的重渲染次数。
//
// 旧的 200ms 逻辑步 + 2Hz 心跳每拍都 setState，导致 2900 行组件每秒重渲染 ~8 次。
// 现在引擎写 gameStore，HUD 各自订阅量化切片，因此理论上应接近 0（≤1 次/秒）。
//
// 页面通过 document.body.dataset.corridorPreviewRenders 暴露渲染计数探针。
//
// Usage: node scripts/verify-no-rerender.mjs [url] [seconds]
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

const url = process.argv[2] ?? 'http://localhost:3000/?autostart=1&notriggers=1';
const sampleSeconds = Number(process.argv[3] ?? 10);

const width = 1280;
const height = 720;
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cdp-rerender-'));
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
  const errors = [];

  ws.on('message', (raw) => {
    const msg = JSON.parse(raw.toString());
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
    } else if (msg.method === 'Runtime.exceptionThrown') {
      errors.push(msg.params.exceptionDetails.exception?.description ?? 'exception');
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

  // 等场景就绪
  const deadline = Date.now() + 45000;
  let ready = false;
  while (Date.now() < deadline) {
    const ok = await evaluate(`document.body.dataset.sceneReady === '1'`).catch(() => false);
    if (ok) {
      ready = true;
      break;
    }
    await sleep(250);
  }
  if (!ready) throw new Error('scene never became ready');

  // 等首帧、预热与初始状态抖动稳定
  await sleep(2500);

  const readCount = () =>
    evaluate(`Number(document.body.dataset.corridorPreviewRenders ?? 0)`);
  const readBpm = () =>
    evaluate(`document.body.dataset.heartbeatBpm ?? null`);

  const from = await readCount();
  const bpmFrom = await readBpm();
  const samples = [];
  const startedAt = Date.now();

  // 只在「没有恐怖事件触发」的安静窗口里计数：
  // 随机触发器本身会合法地引起一次渲染风暴（toast/遭遇数/镜头抖动），
  // 那不是本次要验证的「心跳空转」。这样测量结果稳定、可复现。
  let idleRenders = 0;
  let idleMs = 0;
  let prevCount = from;
  let prevT = Date.now();
  const sampleDeadline = Date.now() + sampleSeconds * 1000;

  while (Date.now() < sampleDeadline) {
    await sleep(200);
    const snap = await evaluate(`(() => ({
      n: Number(document.body.dataset.corridorPreviewRenders ?? 0),
      trigger: document.body.dataset.horrorTrigger ?? 'idle',
      ghost: document.body.dataset.ghostMode ?? 'hidden',
    }))()`);
    const now = Date.now();
    const dt = now - prevT;
    const isQuiet = snap.trigger === 'idle' && snap.ghost === 'hidden';
    if (isQuiet) {
      idleMs += dt;
      idleRenders += snap.n - prevCount;
    }
    prevCount = snap.n;
    prevT = now;
    samples.push({
      t: Math.round((now - startedAt) / 1000),
      renders: snap.n - from,
      quiet: isQuiet,
    });
  }

  const to = await readCount();
  const bpmTo = await readBpm();
  const delta = to - from;
  const idlePerSecond = idleMs > 0 ? idleRenders / (idleMs / 1000) : 0;

  const report = {
    url,
    sceneReady: ready,
    windowSeconds: sampleSeconds,
    rendersBefore: from,
    rendersAfter: to,
    rendersDelta: delta,
    /** 含事件触发的总渲染速率（仅供参考） */
    rendersPerSecond: Number((delta / sampleSeconds).toFixed(2)),
    /** 安静窗口内的空转渲染速率 —— 验收指标 */
    idleRenders,
    idleSeconds: Number((idleMs / 1000).toFixed(1)),
    idleRendersPerSecond: Number(idlePerSecond.toFixed(2)),
    heartbeat: { from: bpmFrom, to: bpmTo, alive: bpmFrom !== null },
    pass: idlePerSecond <= 1,
    timeline: samples.filter((_, i) => i % 5 === 0),

    errors: errors.slice(0, 5),
  };

  console.log(JSON.stringify(report, null, 2));

  ws.close();
  chrome.kill();
  process.exit(report.pass ? 0 : 1);
};

main().catch((e) => {
  console.error('FAILED', e);
  try {
    chrome.kill();
  } catch {}
  process.exit(1);
});
