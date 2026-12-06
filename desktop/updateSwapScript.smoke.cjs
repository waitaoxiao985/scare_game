'use strict';

/**
 * 手动冒烟测试自替换 / 安装升级脚本（不依赖 Electron）：
 *   node desktop/updateSwapScript.smoke.cjs
 *
 * 会在临时目录造一个“旧 exe”，跑一遍 buildSwapScript 生成的 ps1，
 * 断言文件被替换且新内容生效；随后验证安装版静默升级的：
 *   - 成功结果文件（ok=1）
 *   - 失败结果文件（ok=0 + 失败摘要）
 *   - 失败后自动拉起旧版（通过 relaunchArgs 写入 marker 验证）
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const {
  buildSwapScript,
  buildInstallerUpgradeScript,
  buildInstallerCmdScript,
} = require('./updateSwapScript.cjs');

if (process.platform !== 'win32') {
  console.log('[smoke] 仅 Windows 可用，跳过。');
  process.exit(0);
}

function runPowerShell(scriptPath, timeout = 30000) {
  return spawnSync(
    'powershell.exe',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', scriptPath],
    { encoding: 'utf8', timeout },
  );
}

function runCmdScript(scriptPath, env = {}, timeout = 30000) {
  return spawnSync(
    process.env.ComSpec || 'C:\\Windows\\System32\\cmd.exe',
    ['/d', '/c', scriptPath],
    {
      cwd: path.dirname(scriptPath),
      env: { ...process.env, ...env },
      encoding: 'utf8',
      timeout,
      windowsHide: true,
    },
  );
}

function waitForFile(file, timeoutMs = 4000) {
  const started = Date.now();
  const sleeper = new Int32Array(new SharedArrayBuffer(4));
  while (Date.now() - started < timeoutMs) {
    if (fs.existsSync(file)) return true;
    Atomics.wait(sleeper, 0, 0, 120);
  }
  return false;
}

const failures = [];
function check(name, condition, detail = '') {
  if (condition) {
    console.log(`[smoke] PASS ${name}`);
  } else {
    console.error(`[smoke] FAIL ${name}${detail ? `：${detail}` : ''}`);
    failures.push(name);
  }
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xfl404-update-'));
const oldExe = path.join(dir, '幸福里404-夜间抄表守则.exe');
const newExe = path.join(dir, 'Xingfuli404-Portable-9.9.9.exe');
const scriptPath = path.join(dir, 'apply-update.ps1');
const logPath = path.join(dir, 'update.log');

fs.writeFileSync(oldExe, 'OLD', 'utf8');
fs.writeFileSync(newExe, 'NEW', 'utf8');
fs.writeFileSync(scriptPath, buildSwapScript({ targetExe: oldExe, newExe, logPath, relaunch: false }), 'utf8');

const swapResult = runPowerShell(scriptPath);
const oldContent = fs.existsSync(oldExe) ? fs.readFileSync(oldExe, 'utf8') : '<missing>';
check('替换脚本覆盖中文路径下的 exe', swapResult.status === 0 && oldContent === 'NEW', `exit=${swapResult.status} content=${oldContent}`);

// 安装版静默升级：成功路径写出 ok=1
const successScriptPath = path.join(dir, 'apply-installer-success.ps1');
const successResultPath = path.join(dir, 'apply-result-success.txt');
fs.writeFileSync(
  successScriptPath,
  buildInstallerUpgradeScript({
    installerExe: 'cmd.exe',
    targetExe: oldExe,
    logPath,
    relaunch: false,
    installerArgs: ['/c', 'exit', '0'],
    resultPath: successResultPath,
  }),
  'utf8',
);
const successRun = runPowerShell(successScriptPath);
const successResult = fs.existsSync(successResultPath)
  ? fs.readFileSync(successResultPath, 'utf8').replace(/^\uFEFF/, '')
  : '<missing>';
check(
  '安装成功写入 ok=1 结果文件',
  successRun.status === 0 && /^ok=1\b/m.test(successResult),
  `exit=${successRun.status} result=${successResult.replace(/\s+/g, ' ')}`,
);

// 安装版静默升级：非零退出码 → 结果 ok=0 + 失败摘要 + 自动拉起旧版
const failureScriptPath = path.join(dir, 'apply-installer-failure.ps1');
const failureResultPath = path.join(dir, 'apply-result-failure.txt');
const failureLogPath = path.join(dir, 'update-failure.log');
const relaunchMarker = path.join(dir, 'relaunched.txt');
fs.rmSync(relaunchMarker, { force: true });
fs.writeFileSync(
  failureScriptPath,
  buildInstallerUpgradeScript({
    installerExe: 'cmd.exe',
    targetExe: process.env.ComSpec || 'C:\\Windows\\System32\\cmd.exe',
    logPath: failureLogPath,
    relaunch: true,
    installerArgs: ['/c', 'exit', '5'],
    resultPath: failureResultPath,
    relaunchArgs: ['/c', 'copy', 'NUL', relaunchMarker],
  }),
  'utf8',
);
const failureRun = runPowerShell(failureScriptPath);
const failureResult = fs.existsSync(failureResultPath)
  ? fs.readFileSync(failureResultPath, 'utf8').replace(/^\uFEFF/, '')
  : '<missing>';
const failureLog = fs.existsSync(failureLogPath)
  ? fs.readFileSync(failureLogPath, 'utf8')
  : '<missing>';
check(
  '安装失败写入 ok=0 与失败摘要',
  failureRun.status === 5 &&
    /^ok=0\b/m.test(failureResult) &&
    /message=安装程序退出码：5/.test(failureResult),
  `exit=${failureRun.status} result=${failureResult.replace(/\s+/g, ' ')}`,
);
check('安装失败日志可读', /安装程序退出码：5/.test(failureLog), failureLog);
check(
  '安装失败自动拉起旧版 exe',
  waitForFile(relaunchMarker),
  `marker=${relaunchMarker} 未生成`,
);

// 安装成功：无论成功/失败都应自动把游戏拉起来（玩家不用手动双击图标）。
const successRelaunchPath = path.join(dir, 'apply-installer-success-relaunch.ps1');
const successRelaunchResult = path.join(dir, 'apply-result-success-relaunch.txt');
const successRelaunchMarker = path.join(dir, 'relaunch-success.txt');
fs.rmSync(successRelaunchMarker, { force: true });
fs.writeFileSync(
  successRelaunchPath,
  buildInstallerUpgradeScript({
    installerExe: 'cmd.exe',
    targetExe: process.env.ComSpec || 'C:\\Windows\\System32\\cmd.exe',
    logPath,
    relaunch: true,
    installerArgs: ['/c', 'exit', '0'],
    resultPath: successRelaunchResult,
    relaunchArgs: ['/c', 'copy', 'NUL', successRelaunchMarker],
  }),
  'utf8',
);
const successRelaunchRun = runPowerShell(successRelaunchPath);
check(
  '安装成功自动拉起游戏（无需玩家手动启动）',
  successRelaunchRun.status === 0 && waitForFile(successRelaunchMarker),
  `exit=${successRelaunchRun.status} marker=${successRelaunchMarker}`,
);

// 新版 cmd 助手：不依赖 PowerShell，成功走 NSIS 自身 --force-run 拉起新版。
const cmdSuccessScriptPath = path.join(dir, 'apply-installer-cmd-success.cmd');
const cmdSuccessResultPath = path.join(dir, 'apply-result-cmd-success.txt');
const cmdSuccessLogPath = path.join(dir, 'update-cmd-success.log');
const whereExe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'where.exe');
check(
  'cmd 助手默认启用 NSIS 静默升级与自动拉起',
  buildInstallerCmdScript().includes('set "XFL_ARGS=/S --updated --force-run"'),
);
fs.writeFileSync(
  cmdSuccessScriptPath,
  buildInstallerCmdScript({ installerArgs: ['cmd.exe'], relaunch: true }),
  'ascii',
);
const cmdSuccessRun = runCmdScript(cmdSuccessScriptPath, {
  XFL_PARENT_PID: '',
  XFL_INSTALLER: whereExe,
  XFL_TARGET: oldExe,
  XFL_LOG: cmdSuccessLogPath,
  XFL_RESULT: cmdSuccessResultPath,
  XFL_RELAUNCH: '1',
});
const cmdSuccessLog = fs.existsSync(cmdSuccessLogPath)
  ? fs.readFileSync(cmdSuccessLogPath, 'utf8')
  : '<missing>';
check(
  'cmd 助手成功执行静默安装并记录完成',
  cmdSuccessRun.status === 0 && /installer completed/.test(cmdSuccessLog),
  `exit=${cmdSuccessRun.status} log=${cmdSuccessLog.replace(/\s+/g, ' ')}`,
);

// 新版 cmd 助手：安装失败写退出码并自动拉起旧版。
const cmdFailureScriptPath = path.join(dir, 'apply-installer-cmd-failure.cmd');
const cmdFailureResultPath = path.join(dir, 'apply-result-cmd-failure.txt');
const cmdFailureLogPath = path.join(dir, 'update-cmd-failure.log');
const cmdFailureRelaunch = path.join(dir, 'fake-relaunch.cmd');
const cmdFailureMarker = path.join(dir, 'cmd-relaunched.txt');
fs.writeFileSync(
  cmdFailureRelaunch,
  '@echo off\r\n> "%XFL_MARKER%" echo relaunched\r\nexit\r\n',
  'ascii',
);
fs.rmSync(cmdFailureMarker, { force: true });
fs.writeFileSync(
  cmdFailureScriptPath,
  buildInstallerCmdScript({ installerArgs: ['definitely-not-exist-xfl'], relaunch: true }),
  'ascii',
);
const cmdFailureRun = runCmdScript(cmdFailureScriptPath, {
  XFL_PARENT_PID: '',
  XFL_INSTALLER: whereExe,
  XFL_TARGET: cmdFailureRelaunch,
  XFL_LOG: cmdFailureLogPath,
  XFL_RESULT: cmdFailureResultPath,
  XFL_RELAUNCH: '1',
  XFL_MARKER: cmdFailureMarker,
});
const cmdFailureResult = fs.existsSync(cmdFailureResultPath)
  ? fs.readFileSync(cmdFailureResultPath, 'utf8').replace(/^\uFEFF/, '')
  : '<missing>';
const cmdFailureLog = fs.existsSync(cmdFailureLogPath)
  ? fs.readFileSync(cmdFailureLogPath, 'utf8')
  : '<missing>';
check(
  'cmd 助手失败时写入退出码',
  cmdFailureRun.status === 1 &&
    /^ok=0\b/m.test(cmdFailureResult) &&
    /^code=1$/m.test(cmdFailureResult),
  `exit=${cmdFailureRun.status} result=${cmdFailureResult.replace(/\s+/g, ' ')}`,
);
check(
  'cmd 助手失败时重新拉起旧版',
  waitForFile(cmdFailureMarker),
  `marker=${cmdFailureMarker} 未生成`,
);
check(
  'cmd 助手失败日志可读',
  /installer exit code 1/.test(cmdFailureLog),
  cmdFailureLog.replace(/\s+/g, ' '),
);

if (failures.length > 0) {
  console.error(`[smoke] 失败 ${failures.length} 项：${failures.join(' / ')}`);
  process.exitCode = 1;
} else {
  console.log('[smoke] 通过：替换脚本、安装成功结果、安装失败回拉旧版均正常');
}
