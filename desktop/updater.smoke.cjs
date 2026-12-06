'use strict';

/**
 * 更新器状态机冒烟测试（不依赖真实 Electron / 安装程序）：
 *   node desktop/updater.smoke.cjs
 *
 * 用 require.cache 注入一个最小 electron mock（app / net / shell / BrowserWindow / ipcMain），
 * 并用本地 Range HTTP 服务模拟 GitHub Release，覆盖阶段 C 的关键链路：
 *   A. 升级重启后：保留安装包 + blockmap，写 baseline，创建启动守护；
 *   B. 下一次更新：blockmap 差量下载 → 拼装校验 → 写升级意图 → 重启后 baseline 换代；
 *   C. 连续启动异常：累计守卫次数 → 回滚提示 → 下载上一版 → 写回滚意图 →
 *      回滚成功后跳过问题版本，自动检查跳过、手动检查仍可重试。
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const zlib = require('node:zlib');
const crypto = require('node:crypto');

const BLOCK = 16 * 1024;
const failures = [];
function check(name, condition, detail = '') {
  if (condition) {
    console.log(`[smoke] PASS ${name}`);
  } else {
    console.error(`[smoke] FAIL ${name}${detail ? `：${detail}` : ''}`);
    failures.push(name);
  }
}

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function checksum(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('base64');
}

function makeBlockmap(buffer) {
  const checksums = [];
  const sizes = [];
  for (let offset = 0; offset < buffer.length; offset += BLOCK) {
    const chunk = buffer.subarray(offset, Math.min(buffer.length, offset + BLOCK));
    checksums.push(checksum(chunk));
    sizes.push(chunk.length);
  }
  return { version: '2', files: [{ name: 'file', offset: 0, checksums, sizes }] };
}

function makeBlockmapFile(buffer) {
  return zlib.gzipSync(Buffer.from(JSON.stringify(makeBlockmap(buffer))));
}

function startStaticServer(routes) {
  const server = http.createServer((req, res) => {
    const pathname = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
    const entry = routes[pathname];
    if (!entry) {
      res.writeHead(404);
      res.end();
      return;
    }
    const buffer = typeof entry === 'function' ? entry() : entry;
    const range = req.headers.range;
    if (!range) {
      res.writeHead(200, {
        'Content-Length': buffer.length,
        'Accept-Ranges': 'bytes',
        'Content-Type': 'application/octet-stream',
      });
      res.end(buffer);
      return;
    }
    const match = /^bytes=(\d+)-(\d+)$/.exec(range);
    if (!match) {
      res.writeHead(416);
      res.end();
      return;
    }
    const start = Number(match[1]);
    const end = Math.min(Number(match[2]), buffer.length - 1);
    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${buffer.length}`,
      'Content-Length': end - start + 1,
      'Accept-Ranges': 'bytes',
    });
    res.end(buffer.subarray(start, end + 1));
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

async function main() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xfl-updater-smoke-'));
  const userData = path.join(root, 'userdata');
  fs.mkdirSync(userData, { recursive: true });
  const updates = path.join(userData, 'updates');
  fs.mkdirSync(updates, { recursive: true });

  const oldBase = crypto.randomBytes(BLOCK * 8);
  const changed = Buffer.from(oldBase);
  changed.write('XFL-UPDATER-SMOKE-NEW', 2 * BLOCK + 200, 'utf8');
  const newExe = Buffer.concat([changed, crypto.randomBytes(BLOCK * 2)]);
  const prevBuild = crypto.randomBytes(BLOCK * 5);

  let feed = null;
  const routes = {
    '/latest.json': () => Buffer.from(JSON.stringify(feed)),
    '/old.exe': oldBase,
    '/old.exe.blockmap': makeBlockmapFile(oldBase),
    '/new.exe': newExe,
    '/new.exe.blockmap': makeBlockmapFile(newExe),
    '/prev.exe': prevBuild,
    '/prev.exe.blockmap': makeBlockmapFile(prevBuild),
  };
  const { server, port } = await startStaticServer(routes);
  const base = `http://127.0.0.1:${port}`;

  const configPath = path.join(root, 'update-config.json');
  fs.writeFileSync(
    configPath,
    JSON.stringify({
      feedUrl: `${base}/latest.json`,
      autoCheckOnLaunch: false,
      checkDelayMs: 0,
      requestTimeoutMs: 8000,
      differential: true,
    }),
  );
  process.env.XINGFULI_UPDATE_CONFIG = configPath;
  delete process.env.XINGFULI_UPDATE_DISABLE;
  delete process.env.XINGFULI_UPDATE_DEV;
  delete process.env.PORTABLE_EXECUTABLE_FILE;
  delete process.env.PORTABLE_EXECUTABLE_DIR;

  // ---- electron mock ----
  let appVersion = '2.13.0';
  const ipcHandlers = new Map();
  const spawnCalls = [];
  const electronEntry = require.resolve('electron');
  const electronMock = {
    app: {
      getVersion: () => appVersion,
      getPath: () => userData,
      getAppPath: () => path.resolve(__dirname),
      isPackaged: false,
      quit: () => {},
    },
    net: { fetch: (url, init) => fetch(url, init) },
    shell: { showItemInFolder: () => {}, openPath: async () => '', openExternal: () => {} },
    BrowserWindow: { getAllWindows: () => [] },
    ipcMain: { handle: (channel, handler) => ipcHandlers.set(channel, handler) },
  };
  require.cache[electronEntry] = {
    id: electronEntry,
    filename: electronEntry,
    loaded: true,
    exports: electronMock,
  };

  // 只替换 spawn（更新助手不真正执行），其余 child_process 能力保持不变。
  const childProcess = require('node:child_process');
  const realSpawn = childProcess.spawn;
  childProcess.spawn = (...args) => {
    spawnCalls.push(args);
    return { unref: () => {}, once: () => {}, on: () => {} };
  };

  const updater = require('./updater.cjs');
  const internals = updater._internals;
  const isWin = process.platform === 'win32';

  try {
    // ---- A. 升级重启恢复：保留基线 + 启动守护 ----
    fs.writeFileSync(path.join(updates, 'prev-build.exe'), prevBuild);
    fs.writeFileSync(path.join(updates, 'prev-build.exe.blockmap'), makeBlockmapFile(prevBuild));
    fs.writeFileSync(
      path.join(updates, 'apply-intent.json'),
      JSON.stringify({
        version: '2.13.0',
        direction: 'upgrade',
        startedAt: new Date().toISOString(),
        previous: {
          version: '2.12.1',
          url: `${base}/prev.exe`,
          size: prevBuild.length,
          sha256: sha256(prevBuild),
          fileName: 'prev-build.exe',
        },
        asset: {
          fileName: 'prev-build.exe',
          blockmapFileName: 'prev-build.exe.blockmap',
          size: prevBuild.length,
          sha256: sha256(prevBuild),
        },
      }),
    );

    updater.initUpdater();
    const stateA = updater.getUpdaterState();
    check('A: 升级恢复后状态为 up-to-date', stateA.stage === 'up-to-date', stateA.stage);
    const baselineA = JSON.parse(fs.readFileSync(path.join(updates, 'baseline.json'), 'utf8'));
    check('A: 写入当前版本基线', baselineA.version === '2.13.0', baselineA.version);
    check(
      'A: 保留安装包与 blockmap',
      fs.existsSync(path.join(updates, 'prev-build.exe')) &&
        fs.existsSync(path.join(updates, 'prev-build.exe.blockmap')),
    );
    const guardA = internals.readBootGuard();
    check('A: 创建启动守护 attempts=1', guardA && guardA.attempts === 1, JSON.stringify(guardA));
    check('A: 守护记住上一版本', guardA && guardA.previous && guardA.previous.version === '2.12.1');
    await ipcHandlers.get('update:boot-healthy')();
    check('A: 标题页健康后清除守护', !internals.readBootGuard());
    check('A: 写入 last-good', fs.existsSync(path.join(updates, 'last-good.json')));

    // ---- B. 差量下载 → 升级意图 → 重启后基线换代 ----
    fs.writeFileSync(path.join(updates, 'base.exe'), oldBase);
    fs.writeFileSync(path.join(updates, 'base.exe.blockmap'), makeBlockmapFile(oldBase));
    fs.writeFileSync(
      path.join(updates, 'baseline.json'),
      JSON.stringify({
        version: '2.13.0',
        installerFile: 'base.exe',
        blockmapFile: 'base.exe.blockmap',
        size: oldBase.length,
        sha256: sha256(oldBase),
      }),
    );
    feed = {
      version: '2.13.1',
      pubDate: new Date().toISOString(),
      notes: '冒烟更新',
      mandatory: false,
      previous: {
        version: '2.13.0',
        url: `${base}/prev.exe`,
        size: prevBuild.length,
        sha256: sha256(prevBuild),
        fileName: 'prev-build.exe',
      },
      platforms: {
        win32: {
          url: `${base}/new.exe`,
          size: newExe.length,
          sha256: sha256(newExe),
          kind: 'installer',
          fileName: 'new-x.exe',
          blockmapUrl: `${base}/new.exe.blockmap`,
          blockmapSize: makeBlockmapFile(newExe).length,
        },
      },
    };

    await updater.checkUpdate({ silent: true });
    check('B: 检测到新版本', updater.getUpdaterState().stage === 'available');
    check(
      'B: available 显示完整包大小',
      updater.getUpdaterState().packageBytes === newExe.length,
    );

    await updater.downloadUpdate();
    const stateB = updater.getUpdaterState();
    check('B: 差量下载完成进入 ready', stateB.stage === 'ready', stateB.stage);
    check('B: 走差量路径', stateB.differential === true);
    check(
      'B: 差量字节数小于整包一半',
      typeof stateB.downloadBytes === 'number' &&
        stateB.downloadBytes > 0 &&
        stateB.downloadBytes < newExe.length / 2,
      `download=${stateB.downloadBytes} total=${newExe.length}`,
    );
    check(
      'B: 拼装后的安装包哈希与清单一致',
      fs.existsSync(path.join(updates, 'new-x.exe')) &&
        sha256(fs.readFileSync(path.join(updates, 'new-x.exe'))) === sha256(newExe),
    );
    check(
      'B: 新安装包同时保存 blockmap',
      fs.existsSync(path.join(updates, 'new-x.exe.blockmap')),
    );

    if (isWin) {
      updater.applyUpdate();
      const intentB = JSON.parse(fs.readFileSync(path.join(updates, 'apply-intent.json'), 'utf8'));
      check('B: 写入升级意图', intentB.direction === 'upgrade' && intentB.version === '2.13.1');
      check('B: 意图带上一版本回滚信息', intentB.previous && intentB.previous.version === '2.13.0');
      check('B: 已拉起安装助手（mock）', spawnCalls.length >= 1);
      check(
        'B: 安装助手使用 GUI 宿主 wscript.exe（不弹终端、不依赖 PowerShell）',
        /wscript\.exe$/i.test(String(spawnCalls[0] && spawnCalls[0][0])) &&
          Array.isArray(spawnCalls[0] && spawnCalls[0][1]) &&
          spawnCalls[0][1].includes('//B') &&
          spawnCalls[0][1].includes('//E:JScript') &&
          spawnCalls[0][1].some((arg) => String(arg).endsWith('apply-installer-update.js')),
        JSON.stringify(spawnCalls[0] || null),
      );
      check(
        'B: 静默升级沿用原安装目录',
        spawnCalls[0] &&
          spawnCalls[0][2] &&
          spawnCalls[0][2].env &&
          spawnCalls[0][2].env.XINGFULI_INSTALL_DIR === path.dirname(process.execPath),
        JSON.stringify(spawnCalls[0] && spawnCalls[0][2] && spawnCalls[0][2].env),
      );

      appVersion = '2.13.1';
      internals.recoverApplyOutcome();
      const baselineB = JSON.parse(fs.readFileSync(path.join(updates, 'baseline.json'), 'utf8'));
      check('B: 重启后基线换代到 2.13.1', baselineB.version === '2.13.1', baselineB.version);
      check('B: 基线指向本次安装包', baselineB.installerFile === 'new-x.exe', baselineB.installerFile);
      const guardB = internals.readBootGuard();
      check('B: 再次创建启动守护', guardB && guardB.attempts === 1);
      await ipcHandlers.get('update:boot-healthy')();
    }

    // ---- C. 启动异常 → 回滚 ----
    appVersion = '2.13.1';
    fs.writeFileSync(
      path.join(updates, 'boot-guard.json'),
      JSON.stringify({
        version: '2.13.1',
        targetVersion: '2.13.1',
        attempts: 1,
        firstLaunchAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        previous: {
          version: '2.13.0',
          url: `${base}/old.exe`,
          size: oldBase.length,
          sha256: sha256(oldBase),
          fileName: 'rollback-target.exe',
          blockmapUrl: `${base}/old.exe.blockmap`,
        },
      }),
    );
    fs.rmSync(path.join(updates, 'rollback-target.exe'), { force: true });
    fs.rmSync(path.join(updates, 'rollback-target.exe.blockmap'), { force: true });

    internals.handleBootGuardOnLaunch();
    const guardC1 = internals.readBootGuard();
    check('C: 再次启动累计异常次数', guardC1 && guardC1.attempts === 2, String(guardC1 && guardC1.attempts));

    internals.showRollbackPrompt(guardC1);
    const stateC1 = updater.getUpdaterState();
    check('C: 进入回滚提示阶段', stateC1.stage === 'rollback', stateC1.stage);
    check('C: 回滚目标为上一版', stateC1.rollbackVersion === '2.13.0', stateC1.rollbackVersion);

    await internals.rollbackUpdate();
    const stateC2 = updater.getUpdaterState();
    check('C: 回滚包下载完成', stateC2.stage === 'ready' && stateC2.rollbackVersion === '2.13.0', stateC2.stage);
    check(
      'C: 回滚包哈希校验通过',
      fs.existsSync(path.join(updates, 'rollback-target.exe')) &&
        sha256(fs.readFileSync(path.join(updates, 'rollback-target.exe'))) === sha256(oldBase),
    );

    if (isWin) {
      updater.applyUpdate();
      const intentC = JSON.parse(fs.readFileSync(path.join(updates, 'apply-intent.json'), 'utf8'));
      check(
        'C: 写入回滚意图',
        intentC.direction === 'rollback' &&
          intentC.version === '2.13.0' &&
          intentC.brokenVersion === '2.13.1',
        JSON.stringify(intentC),
      );

      appVersion = '2.13.0';
      internals.recoverApplyOutcome();
      const stateC3 = updater.getUpdaterState();
      check('C: 回滚成功回到 up-to-date', stateC3.stage === 'up-to-date', stateC3.stage);
      check('C: 清除启动守护', !internals.readBootGuard());
      const skipped = internals.readSkipVersions();
      check('C: 记录问题版本 2.13.1', skipped.includes('2.13.1'), JSON.stringify(skipped));
      const baselineC = JSON.parse(fs.readFileSync(path.join(updates, 'baseline.json'), 'utf8'));
      check('C: 回滚后基线指向上一版安装包', baselineC.version === '2.13.0' && baselineC.installerFile === 'rollback-target.exe', JSON.stringify(baselineC));

      feed = {
        version: '2.13.1',
        platforms: {
          win32: { url: `${base}/new.exe`, size: newExe.length, sha256: sha256(newExe), kind: 'installer' },
        },
      };
      await updater.checkUpdate({ silent: true });
      const skippedState = updater.getUpdaterState();
      check(
        'C: 自动检查跳过问题版本',
        skippedState.stage === 'up-to-date' && /已跳过/.test(skippedState.message || ''),
        `${skippedState.stage} ${skippedState.message || ''}`,
      );
      await updater.checkUpdate({ manual: true });
      const manualState = updater.getUpdaterState();
      check(
        'C: 手动检查仍允许重试',
        manualState.stage === 'available' && /曾启动异常/.test(manualState.message || ''),
        `${manualState.stage} ${manualState.message || ''}`,
      );
      await ipcHandlers.get('update:boot-healthy')();
    }

    // ---- D. cmd 助手失败结果 → 读取退出码并恢复旧版界面 ----
    fs.writeFileSync(
      path.join(updates, 'apply-intent.json'),
      JSON.stringify({
        version: '2.13.1',
        direction: 'upgrade',
        startedAt: new Date().toISOString(),
        releaseUrl: '',
        notes: '',
        previous: null,
        asset: null,
      }),
    );
    fs.writeFileSync(path.join(updates, 'apply-result.txt'), 'ok=0\ncode=5\n', 'utf8');
    appVersion = '2.13.0';
    internals.recoverApplyOutcome();
    const stateD = updater.getUpdaterState();
    check(
      'D: 读取安装器退出码并展示失败原因',
      stateD.stage === 'error' && /安装程序退出码：5/.test(stateD.message || ''),
      `${stateD.stage} ${stateD.message || ''}`,
    );
  } finally {
    childProcess.spawn = realSpawn;
    await new Promise((resolve) => server.close(resolve));
    if (failures.length === 0) {
      fs.rmSync(root, { recursive: true, force: true });
    } else {
      console.error(`[smoke] 保留失败现场：${root}`);
    }
  }

  if (failures.length > 0) {
    console.error(`\n[smoke] ${failures.length} 项失败：${failures.join('、')}`);
    process.exit(1);
  }
  console.log('\n[smoke] 全部通过（升级恢复 / 差量下载 / 启动守护 / 回滚 / 跳过问题版本）');
}

main().catch((error) => {
  console.error('[smoke] 未捕获异常：', error);
  process.exit(1);
});
