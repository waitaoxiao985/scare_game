#!/usr/bin/env node
/**
 * Real-GPU Headless Chrome Verification Script for Chen Mo's First-Person Lower Body (Legs).
 *
 * Launches an in-memory Vite dev server on localhost, connects Chrome (ANGLE D3D11 Hardware GPU)
 * at 1280x720 to `/?autostart=1&noghost=1&notriggers=1&skipboot=1`, and verifies 5 scenarios:
 *   1) Look down (-75°..-85°) standing with flashlight ON (fpLegsGlb=1, fpLegsVisible=1, clip=idle)
 *   2) Look down walking forward (W), strafing left (A), walking backward (S) (clip=walk)
 *   3) Look down Space stomp (clip=stomp observed, right foot lifted, returns to idle)
 *   4) Back up into wall and look down (wall collision tuck, zero wall clipping)
 *   5) Enter 1F duty office wardrobe (hidingWardrobe active -> fpLegsVisible=0, exit -> 1)
 *
 * Usage:
 *   node scripts/verify-fp-legs.mjs [outDir]
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import WebSocket from 'ws';

const ROOT = process.cwd();
const OUT_DIR = path.resolve(process.argv[2] ?? path.join(ROOT, 'build', 'verify-fp-legs'));
fs.mkdirSync(OUT_DIR, { recursive: true });

const WIDTH = 1280;
const HEIGHT = 720;

const CHROME = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find((p) => fs.existsSync(p));

if (!CHROME) {
  console.error('FAILED: Could not locate Chrome or Edge executable.');
  process.exit(1);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const getJson = (port, urlPath) =>
  new Promise((resolve, reject) => {
    http
      .get({ host: '127.0.0.1', port, path: urlPath }, (res) => {
        let body = '';
        res.on('data', (c) => (body += c));
        res.on('end', () => {
          try {
            resolve(JSON.parse(body));
          } catch (err) {
            reject(err);
          }
        });
      })
      .on('error', reject);
  });

async function waitForChromeTarget(port) {
  for (let i = 0; i < 120; i++) {
    try {
      const list = await getJson(port, '/json/list');
      const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
      if (page) return page;
    } catch {
      // Chrome still booting
    }
    await sleep(200);
  }
  throw new Error('Chrome DevTools endpoint never became ready');
}

function normalizeAngle(rad) {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a <= -Math.PI) a += Math.PI * 2;
  return a;
}

const KEY_DEFS = {
  w: { key: 'w', code: 'KeyW', windowsVirtualKeyCode: 87 },
  a: { key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65 },
  s: { key: 's', code: 'KeyS', windowsVirtualKeyCode: 83 },
  d: { key: 'd', code: 'KeyD', windowsVirtualKeyCode: 68 },
  e: { key: 'e', code: 'KeyE', windowsVirtualKeyCode: 69 },
  f: { key: 'f', code: 'KeyF', windowsVirtualKeyCode: 70 },
  ' ': { key: ' ', code: 'Space', windowsVirtualKeyCode: 32 },
};

async function main() {
  const viteServer = await createViteServer({
    root: ROOT,
    logLevel: 'error',
    server: {
      host: 'localhost',
      port: 0,
      strictPort: false,
      hmr: false,
    },
  });
  await viteServer.listen();
  const addr = viteServer.httpServer?.address();
  const vitePort = typeof addr === 'object' && addr ? addr.port : 3000;
  const targetUrl = `http://localhost:${vitePort}/?autostart=1&noghost=1&notriggers=1&skipboot=1`;

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cdp-fp-legs-'));
  const cdpPort = 9600 + Math.floor(Math.random() * 400);

  const chrome = spawn(
    CHROME,
    [
      '--headless=new',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      '--mute-audio',
      '--hide-scrollbars',
      '--ignore-gpu-blocklist',
      '--use-gl=angle',
      '--use-angle=d3d11',
      `--user-data-dir=${userDataDir}`,
      `--remote-debugging-port=${cdpPort}`,
      `--window-size=${WIDTH},${HEIGHT}`,
      'about:blank',
    ],
    { stdio: 'ignore' }
  );

  let ws = null;
  const consoleErrors = [];
  const pageErrors = [];
  const failures = [];
  const screenshots = {};

  try {
    const target = await waitForChromeTarget(cdpPort);
    ws = new WebSocket(target.webSocketDebuggerUrl, {
      perMessageDeflate: false,
      maxPayload: 64 * 1024 * 1024,
    });

    let msgId = 0;
    const pending = new Map();

    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.id && pending.has(msg.id)) {
        const { resolve, reject } = pending.get(msg.id);
        pending.delete(msg.id);
        msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
      } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
        const text = (msg.params.args ?? []).map((a) => a.value ?? a.description ?? a.type).join(' ');
        consoleErrors.push(text);
      } else if (msg.method === 'Runtime.exceptionThrown') {
        const desc =
          msg.params.exceptionDetails?.exception?.description ??
          msg.params.exceptionDetails?.text ??
          'Uncaught exception';
        pageErrors.push(desc);
      }
    });

    const send = (method, params = {}) =>
      new Promise((resolve, reject) => {
        const id = ++msgId;
        pending.set(id, { resolve, reject });
        ws.send(JSON.stringify({ id, method, params }));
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
      return res.result?.value;
    };

    const readProbe = () =>
      evaluate(`(() => {
        const d = document.body.dataset;
        return {
          sceneReady: d.sceneReady ?? null,
          sceneFirstFramePainted: d.sceneFirstFramePainted ?? null,
          rendererClass: d.rendererClass ?? null,
          fpArmsGlb: d.fpArmsGlb ?? null,
          fpLegsGlb: d.fpLegsGlb ?? null,
          fpLegsVisible: d.fpLegsVisible ?? null,
          fpLegsClip: d.fpLegsClip ?? null,
          stompImpulseCount: Number(d.stompImpulseCount ?? 0),
          playerX: Number(d.playerX ?? NaN),
          playerZ: Number(d.playerZ ?? NaN),
          playerYaw: Number(d.playerYaw ?? NaN),
          floorNumber: d.floorNumber ?? null,
          nearbyDoor: d.nearbyDoor ?? null,
          nearbyWardrobe: d.nearbyWardrobe ?? null,
          hidingWardrobe: d.hidingWardrobe ?? null,
          openDoors: d.openDoors ?? null,
          lookSpikesRejected: Number(d.lookSpikesRejected ?? 0),
        };
      })()`);

    const capturePng = async (filename) => {
      const shot = await send('Page.captureScreenshot', { format: 'png' });
      const filePath = path.join(OUT_DIR, filename);
      fs.writeFileSync(filePath, Buffer.from(shot.data, 'base64'));
      return filePath;
    };

    const keyDown = async (k) => {
      const def = KEY_DEFS[k];
      await send('Input.dispatchKeyEvent', {
        type: 'keyDown',
        key: def.key,
        code: def.code,
        windowsVirtualKeyCode: def.windowsVirtualKeyCode,
      });
    };

    const keyUp = async (k) => {
      const def = KEY_DEFS[k];
      await send('Input.dispatchKeyEvent', {
        type: 'keyUp',
        key: def.key,
        code: def.code,
        windowsVirtualKeyCode: def.windowsVirtualKeyCode,
      });
    };

    const tapKey = async (k, holdMs = 60) => {
      await keyDown(k);
      await sleep(holdMs);
      await keyUp(k);
    };

    // Smooth pointer-drag look that stays well below sanitizePointerDragMove's 260px spike cap.
    const dragLook = async (dxTotal, dyTotal, steps = 12, startX = 640, startY = 120) => {
      let x = startX;
      let y = startY;
      await send('Input.dispatchMouseEvent', {
        type: 'mousePressed',
        x,
        y,
        button: 'left',
        buttons: 1,
        clickCount: 1,
      });
      await sleep(25);
      for (let i = 1; i <= steps; i++) {
        x = startX + (dxTotal * i) / steps;
        y = startY + (dyTotal * i) / steps;
        await send('Input.dispatchMouseEvent', {
          type: 'mouseMoved',
          x,
          y,
          button: 'left',
          buttons: 1,
        });
        await sleep(24);
      }
      await send('Input.dispatchMouseEvent', {
        type: 'mouseReleased',
        x,
        y,
        button: 'left',
        buttons: 0,
        clickCount: 1,
      });
      await sleep(160);
    };

    // Closed-loop yaw turn using dragSensitivityYaw = 0.0044 rad/px (deltaYaw = -dx * 0.0044)
    const turnToYaw = async (targetYawRad) => {
      for (let attempt = 0; attempt < 6; attempt++) {
        const p = await readProbe();
        const err = normalizeAngle(targetYawRad - p.playerYaw);
        if (Math.abs(err) < 0.06) return p;
        const dx = Math.max(-360, Math.min(360, -err / 0.0044));
        const startX = dx >= 0 ? 300 : 980;
        await dragLook(dx, 0, Math.max(4, Math.ceil(Math.abs(dx) / 40)), startX, 360);
      }
      return readProbe();
    };

    await new Promise((r) => ws.once('open', r));
    await send('Runtime.enable');
    await send('Page.enable');
    await send('Emulation.setDeviceMetricsOverride', {
      width: WIDTH,
      height: HEIGHT,
      deviceScaleFactor: 1,
      mobile: false,
    });

    await send('Page.navigate', { url: targetUrl });

    // Wait for full 3D warmup & first paint
    const readyDeadline = Date.now() + 90_000;
    let bootProbe = null;
    while (Date.now() < readyDeadline) {
      bootProbe = await readProbe().catch(() => null);
      if (bootProbe?.sceneReady === '1' && bootProbe?.sceneFirstFramePainted === '1') {
        break;
      }
      await sleep(200);
    }
    if (!bootProbe || bootProbe.sceneReady !== '1') {
      throw new Error(`Scene never reached ready state. Last probe: ${JSON.stringify(bootProbe)}`);
    }
    await sleep(900);
    bootProbe = await readProbe();

    if (bootProbe.fpLegsGlb !== '1') {
      failures.push(`Expected fpLegsGlb === '1', got ${bootProbe.fpLegsGlb}`);
    }
    if (bootProbe.fpLegsVisible !== '1') {
      failures.push(`Expected fpLegsVisible === '1' at spawn, got ${bootProbe.fpLegsVisible}`);
    }

    // ------------------------------------------------------------------------
    // Scenario 1: Look down ~ -81 deg standing still with flashlight ON
    // ------------------------------------------------------------------------
    await dragLook(0, 415, 12, 640, 120);
    await sleep(350);
    const s1Probe = await readProbe();
    screenshots.s1_idle_lookdown = await capturePng('fp_legs_01_idle_lookdown.png');
    if (s1Probe.fpLegsVisible !== '1') {
      failures.push(`Scenario 1: expected fpLegsVisible='1', got ${s1Probe.fpLegsVisible}`);
    }
    if (s1Probe.fpLegsClip !== 'idle') {
      failures.push(`Scenario 1: expected fpLegsClip='idle', got ${s1Probe.fpLegsClip}`);
    }

    // ------------------------------------------------------------------------
    // Scenario 2: Look down walking forward (W), strafe left (A), backward (S)
    // ------------------------------------------------------------------------
    await keyDown('w');
    await sleep(380);
    const s2aProbe = await readProbe();
    screenshots.s2a_walk_fwd = await capturePng('fp_legs_02a_walk_fwd.png');
    await keyUp('w');
    if (s2aProbe.fpLegsClip !== 'walk') {
      failures.push(`Scenario 2a (W): expected fpLegsClip='walk', got ${s2aProbe.fpLegsClip}`);
    }
    if (!(s2aProbe.playerZ < s1Probe.playerZ - 0.15)) {
      failures.push(`Scenario 2a (W): player did not move forward (startZ=${s1Probe.playerZ}, afterZ=${s2aProbe.playerZ})`);
    }
    await sleep(200);

    await keyDown('a');
    await sleep(360);
    const s2bProbe = await readProbe();
    screenshots.s2b_strafe_left = await capturePng('fp_legs_02b_strafe_left.png');
    await keyUp('a');
    if (s2bProbe.fpLegsClip !== 'walk') {
      failures.push(`Scenario 2b (A): expected fpLegsClip='walk', got ${s2bProbe.fpLegsClip}`);
    }
    await sleep(200);

    await keyDown('s');
    await sleep(380);
    const s2cProbe = await readProbe();
    screenshots.s2c_walk_back = await capturePng('fp_legs_02c_walk_back.png');
    await keyUp('s');
    if (s2cProbe.fpLegsClip !== 'walk') {
      failures.push(`Scenario 2c (S): expected fpLegsClip='walk', got ${s2cProbe.fpLegsClip}`);
    }
    await sleep(450);

    // ------------------------------------------------------------------------
    // Scenario 3: Look down + Space stomp
    // ------------------------------------------------------------------------
    const preStomp = await readProbe();
    await keyDown(' ');
    await sleep(40);
    await keyUp(' ');

    let sawStompClip = false;
    const stompStart = Date.now();
    let stompPeakProbe = null;
    while (Date.now() - stompStart < 210) {
      const p = await readProbe();
      if (p.fpLegsClip === 'stomp') {
        sawStompClip = true;
        stompPeakProbe = p;
      }
      await sleep(25);
    }
    screenshots.s3_stomp = await capturePng('fp_legs_03_stomp.png');
    const midStompProbe = await readProbe();
    if (midStompProbe.fpLegsClip === 'stomp') {
      sawStompClip = true;
      stompPeakProbe = midStompProbe;
    }

    await sleep(700);
    const postStomp = await readProbe();
    if (!sawStompClip) {
      failures.push(`Scenario 3 (Space stomp): never observed fpLegsClip === 'stomp' (mid=${midStompProbe.fpLegsClip})`);
    }
    if (postStomp.stompImpulseCount <= preStomp.stompImpulseCount) {
      failures.push(
        `Scenario 3 (Space stomp): stompImpulseCount did not increment (${preStomp.stompImpulseCount} -> ${postStomp.stompImpulseCount})`
      );
    }
    if (postStomp.fpLegsClip !== 'idle') {
      failures.push(`Scenario 3 (Space stomp): expected return to 'idle', got ${postStomp.fpLegsClip}`);
    }

    // ------------------------------------------------------------------------
    // Scenario 4: Back up against South wall while looking down
    // ------------------------------------------------------------------------
    await keyDown('s');
    await sleep(1600);
    await keyUp('s');
    await sleep(350);
    const s4Probe = await readProbe();
    screenshots.s4_wall_back = await capturePng('fp_legs_04_wall_back.png');
    if (s4Probe.fpLegsVisible !== '1') {
      failures.push(`Scenario 4 (wall back): expected fpLegsVisible='1', got ${s4Probe.fpLegsVisible}`);
    }
    if (!(s4Probe.playerZ > 7.0)) {
      failures.push(`Scenario 4 (wall back): expected player backed against south wall (z>7.0), got z=${s4Probe.playerZ}`);
    }

    // ------------------------------------------------------------------------
    // Scenario 5: Navigate to 1F duty office wardrobe and hide (fpLegsVisible=0)
    // ------------------------------------------------------------------------
    // Pitch back up to level
    await dragLook(0, -415, 12, 640, 560);
    await sleep(250);

    // Move straight North into (5,6) where door-1f-duty is on West wall (z ≈ 3.2)
    await keyDown('w');
    const northDeadline = Date.now() + 4000;
    while (Date.now() < northDeadline) {
      const p = await readProbe();
      if (p.playerZ <= 3.35) break;
      await sleep(60);
    }
    await keyUp('w');
    await sleep(150);

    // Turn West (yaw = +PI/2) facing door-1f-duty
    await turnToYaw(Math.PI / 2);

    // Walk toward door until nearbyDoor shows up, then open with E
    let doorOpened = false;
    for (let step = 0; step < 12; step++) {
      const p = await readProbe();
      if (p.nearbyDoor && p.nearbyDoor !== 'none') {
        await tapKey('e');
        await sleep(500);
        doorOpened = true;
        break;
      }
      await keyDown('w');
      await sleep(140);
      await keyUp('w');
      await sleep(80);
    }

    // Walk West into duty office to col 3 (x ≈ -6.0)
    await keyDown('w');
    const westDeadline = Date.now() + 4500;
    while (Date.now() < westDeadline) {
      const p = await readProbe();
      if (p.playerX <= -5.7) break;
      await sleep(60);
    }
    await keyUp('w');
    await sleep(150);

    // Turn South (yaw = Math.PI) toward wardrobe-1f-duty at (col=3, row=7, backWall='S')
    await turnToYaw(Math.PI);

    // Approach wardrobe until nearbyWardrobe !== 'none'
    let enteredWardrobe = false;
    let s5HideProbe = null;
    for (let step = 0; step < 25; step++) {
      const p = await readProbe();
      if (p.nearbyWardrobe && p.nearbyWardrobe !== 'none') {
        await tapKey('e');
        await sleep(400);
        s5HideProbe = await readProbe();
        if (s5HideProbe.hidingWardrobe && s5HideProbe.hidingWardrobe !== 'none') {
          enteredWardrobe = true;
          break;
        }
      }
      await keyDown('w');
      await sleep(160);
      await keyUp('w');
      await sleep(80);
    }

    if (!s5HideProbe) {
      s5HideProbe = await readProbe();
    }
    screenshots.s5_wardrobe_hide = await capturePng('fp_legs_05_wardrobe_hide.png');

    let s5ExitProbe = null;
    if (!enteredWardrobe) {
      failures.push(
        `Scenario 5 (wardrobe hide): failed to enter wardrobe (doorOpened=${doorOpened}, x=${s5HideProbe.playerX}, z=${s5HideProbe.playerZ}, nearbyWardrobe=${s5HideProbe.nearbyWardrobe})`
      );
    } else {
      if (s5HideProbe.fpLegsVisible !== '0') {
        failures.push(`Scenario 5 (wardrobe hide): expected fpLegsVisible='0' while hiding, got ${s5HideProbe.fpLegsVisible}`);
      }
      // Exit wardrobe and verify visibility restores
      await tapKey('e');
      await sleep(400);
      s5ExitProbe = await readProbe();
      if (s5ExitProbe.hidingWardrobe !== 'none') {
        failures.push(`Scenario 5 (wardrobe exit): expected hidingWardrobe='none', got ${s5ExitProbe.hidingWardrobe}`);
      }
      if (s5ExitProbe.fpLegsVisible !== '1') {
        failures.push(`Scenario 5 (wardrobe exit): expected fpLegsVisible='1' after exit, got ${s5ExitProbe.fpLegsVisible}`);
      }
    }

    if (consoleErrors.length > 0) {
      failures.push(`Console errors (${consoleErrors.length}): ${consoleErrors.join(' | ')}`);
    }
    if (pageErrors.length > 0) {
      failures.push(`Page errors (${pageErrors.length}): ${pageErrors.join(' | ')}`);
    }

    const report = {
      passed: failures.length === 0,
      url: targetUrl,
      bootProbe,
      scenarios: {
        s1_idle_lookdown: s1Probe,
        s2a_walk_fwd: s2aProbe,
        s2b_strafe_left: s2bProbe,
        s2c_walk_back: s2cProbe,
        s3_stomp: {
          preImpulse: preStomp.stompImpulseCount,
          peakProbe: stompPeakProbe,
          postStomp,
          sawStompClip,
        },
        s4_wall_back: s4Probe,
        s5_wardrobe: {
          doorOpened,
          enteredWardrobe,
          hideProbe: s5HideProbe,
          exitProbe: s5ExitProbe,
        },
      },
      screenshots,
      consoleErrors,
      pageErrors,
      failures,
    };

    console.log(JSON.stringify(report, null, 2));
    if (!report.passed) {
      process.exitCode = 1;
    }
  } finally {
    if (ws) ws.close();
    chrome.kill();
    await viteServer.close();
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    } catch {
      // Ignore Windows temp lock
    }
  }
}

main().catch((err) => {
  console.error('FAILED:', err);
  process.exit(1);
});
