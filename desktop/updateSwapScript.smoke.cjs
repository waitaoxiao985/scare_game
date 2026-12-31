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
const { spawn, spawnSync } = require('node:child_process');
const {
  buildSwapScript,
  buildInstallerUpgradeScript,
  buildInstallerWshScript,
  buildInstallerProgressHta,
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

function runWshDetached(scriptPath, env = {}) {
  const wscriptExe = path.join(
    process.env.SystemRoot || 'C:\\Windows',
    'System32',
    'wscript.exe',
  );
  const child = spawn(wscriptExe, ['//B', '//NoLogo', '//E:JScript', scriptPath], {
    cwd: path.dirname(scriptPath),
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
    env: { ...process.env, ...env },
  });
  child.unref();
  return child;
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

const wscriptExe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'wscript.exe');

// 冒烟里的“假安装器”：GUI 子系统的 wscript.exe 脚本，按参数退出 0/1/5，不会创建控制台窗口。
function writeFakeInstallerJs(filePath) {
  fs.writeFileSync(
    filePath,
    [
      'var code = parseInt(WScript.Arguments(0) || "0", 10);',
      'WScript.Quit(isNaN(code) ? 0 : code);',
      '',
    ].join('\r\n'),
    'ascii',
  );
}

// 冒烟里的“假游戏 exe”（WSH / cmd 助手用）：读取环境变量 XFL_MARKER 写 marker。
// 必须用 .vbs（wscript.exe，GUI 子系统），不能用 .cmd：
// 更新助手是 wscript.exe（GUI 子系统），它用 WScript.Shell.Run 拉起短命的 .cmd 时，
// Windows 11 的默认终端会把这次控制台启动交给 Windows Terminal，交接失败就弹
// “出现错误 2147942632 (0x800700e8)（启动 cmd.exe /c ...\fake-relaunch-wsh.cmd 时）”。
// 真实更新器拉起的是 GUI 版游戏 exe / NSIS Setup.exe，不会触发控制台交接；假目标保持同样的 GUI 子系统。
function writeFakeRelaunchVbs(filePath) {
  fs.writeFileSync(
    filePath,
    [
      'Option Explicit',
      'Dim fso, sh, marker, args, i, stream',
      'Set fso = CreateObject("Scripting.FileSystemObject")',
      'Set sh = CreateObject("WScript.Shell")',
      'marker = sh.Environment("Process")("XFL_MARKER")',
      'args = ""',
      'For i = 0 To WScript.Arguments.Count - 1',
      '  args = args & " " & WScript.Arguments(i)',
      'Next',
      'If Len(args) > 0 Then args = Mid(args, 2)',
      'If marker <> "" Then',
      '  Set stream = fso.CreateTextFile(marker, True)',
      '  stream.WriteLine "relaunched " & args',
      '  stream.Close',
      'End If',
      '',
    ].join('\r\n'),
    'ascii',
  );
}

// 冒烟里的“假游戏 exe”（PowerShell 脚本用）：marker 路径通过命令行参数传入，由 wscript.exe 写文件。
function writeFakeMarkerJs(filePath) {
  fs.writeFileSync(
    filePath,
    [
      'var fso = new ActiveXObject("Scripting.FileSystemObject");',
      'var stream = fso.CreateTextFile(WScript.Arguments(0), true);',
      'stream.WriteLine("relaunched " + WScript.Arguments.length);',
      'stream.Close();',
      '',
    ].join('\r\n'),
    'ascii',
  );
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
const fakeInstallerJs = path.join(dir, 'fake-installer.js');
const fakeRelaunchVbs = path.join(dir, 'fake-relaunch-wsh.vbs');
const fakeMarkerJs = path.join(dir, 'fake-marker.js');
writeFakeInstallerJs(fakeInstallerJs);
writeFakeRelaunchVbs(fakeRelaunchVbs);
writeFakeMarkerJs(fakeMarkerJs);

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
    installerExe: wscriptExe,
    targetExe: oldExe,
    logPath,
    relaunch: false,
    installerArgs: ['//B', '//NoLogo', '//E:JScript', fakeInstallerJs, '0'],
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
    installerExe: wscriptExe,
    targetExe: wscriptExe,
    logPath: failureLogPath,
    relaunch: true,
    installerArgs: ['//B', '//NoLogo', '//E:JScript', fakeInstallerJs, '5'],
    resultPath: failureResultPath,
    relaunchArgs: ['//B', '//NoLogo', '//E:JScript', fakeMarkerJs, relaunchMarker],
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
    installerExe: wscriptExe,
    targetExe: wscriptExe,
    logPath,
    relaunch: true,
    installerArgs: ['//B', '//NoLogo', '//E:JScript', fakeInstallerJs, '0'],
    resultPath: successRelaunchResult,
    relaunchArgs: ['//B', '//NoLogo', '//E:JScript', fakeMarkerJs, successRelaunchMarker],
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
check(
  'cmd 助手默认启用 NSIS 静默升级与自动拉起',
  buildInstallerCmdScript().includes('set "XFL_ARGS=/S --updated --force-run"'),
);
fs.writeFileSync(
  cmdSuccessScriptPath,
  buildInstallerCmdScript({
    installerArgs: ['//B', '//NoLogo', '//E:JScript', 'fake-installer.js', '0'],
    relaunch: true,
  }),
  'ascii',
);
const cmdSuccessRun = runCmdScript(cmdSuccessScriptPath, {
  XFL_PARENT_PID: '',
  XFL_INSTALLER: wscriptExe,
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
const cmdFailureRelaunch = fakeRelaunchVbs;
const cmdFailureMarker = path.join(dir, 'cmd-relaunched.txt');
fs.rmSync(cmdFailureMarker, { force: true });
fs.writeFileSync(
  cmdFailureScriptPath,
  buildInstallerCmdScript({
    installerArgs: ['//B', '//NoLogo', '//E:JScript', 'fake-installer.js', '1'],
    relaunch: true,
  }),
  'ascii',
);
const cmdFailureRun = runCmdScript(cmdFailureScriptPath, {
  XFL_PARENT_PID: '',
  XFL_INSTALLER: wscriptExe,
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

// 新版 WSH GUI 助手（wscript.exe //B //NoLogo //E:JScript）：
// 用真实 detached:true + stdio:'ignore' + 真实父进程 PID 模拟 Electron 退出升级全流程。
check(
  'WSH 助手默认启用 NSIS 静默升级与自动拉起且不含 findstr 管道',
  buildInstallerWshScript().includes('"/S --updated --force-run"') &&
    !buildInstallerWshScript().includes('findstr'),
);

const wshSuccessScriptPath = path.join(dir, 'apply-installer-wsh-success.js');
const wshSuccessResultPath = path.join(dir, 'apply-result-wsh-success.txt');
const wshSuccessProgressPath = path.join(dir, 'update-progress-wsh-success.txt');
const wshSuccessLogPath = path.join(dir, 'update-wsh-success.log');
const wshSuccessMarker = path.join(dir, 'wsh-success-relaunched.txt');
const wshFakeTarget = fakeRelaunchVbs;
fs.rmSync(wshSuccessMarker, { force: true });
fs.rmSync(wshSuccessProgressPath, { force: true });
fs.writeFileSync(
  wshSuccessScriptPath,
  buildInstallerWshScript({
    installerArgs: ['//B', '//NoLogo', '//E:JScript', 'fake-installer.js', '0'],
    relaunch: true,
    relaunchCheckDelayMs: 200,
  }),
  'ascii',
);
// 模拟真实 Electron 父进程：存活 ~500ms 后退出，确认 WSH 等待父进程不会死锁。
const dummyParent = spawn(process.execPath, ['-e', 'setTimeout(() => process.exit(0), 500)'], {
  stdio: 'ignore',
  windowsHide: true,
});
runWshDetached(wshSuccessScriptPath, {
  XFL_PARENT_PID: String(dummyParent.pid),
  XFL_INSTALLER: wscriptExe,
  XFL_TARGET: wshFakeTarget,
  XFL_LOG: wshSuccessLogPath,
  XFL_RESULT: wshSuccessResultPath,
  XFL_PROGRESS_FILE: wshSuccessProgressPath,
  XFL_SHOW_PROGRESS: '0',
  XFL_RELAUNCH: '1',
  XFL_MARKER: wshSuccessMarker,
});
const wshSuccessDone = waitForFile(wshSuccessResultPath, 10000);
const wshSuccessRelaunched = waitForFile(wshSuccessMarker, 5000);
const wshSuccessResult = fs.existsSync(wshSuccessResultPath)
  ? fs.readFileSync(wshSuccessResultPath, 'utf8')
  : '<missing>';
const wshSuccessProgress = fs.existsSync(wshSuccessProgressPath)
  ? fs.readFileSync(wshSuccessProgressPath, 'utf8')
  : '<missing>';
const wshSuccessLog = fs.existsSync(wshSuccessLogPath)
  ? fs.readFileSync(wshSuccessLogPath, 'utf8')
  : '<missing>';
check(
  'WSH 助手 detached + 真实父 PID 退出后正常完成并写入 ok=1',
  wshSuccessDone && /^ok=1\b/m.test(wshSuccessResult) && /installer completed/.test(wshSuccessLog),
  `result=${wshSuccessResult.replace(/\s+/g, ' ')} log=${wshSuccessLog.replace(/\s+/g, ' ')}`,
);
check(
  'WSH 助手安装成功后若 NSIS 未拉起则自动兜底启动新版',
  wshSuccessRelaunched && /fallback relaunch triggered/.test(wshSuccessLog),
  `marker=${wshSuccessRelaunched} log=${wshSuccessLog.replace(/\s+/g, ' ')}`,
);
check(
  'WSH 助手成功时将进度文件推进至 stage=done / 100% / done=1',
  /^stage=done$/m.test(wshSuccessProgress) &&
    /^percent=100$/m.test(wshSuccessProgress) &&
    /^done=1$/m.test(wshSuccessProgress),
  `progress=${wshSuccessProgress.replace(/\s+/g, ' ')}`,
);

const wshFailScriptPath = path.join(dir, 'apply-installer-wsh-fail.js');
const wshFailResultPath = path.join(dir, 'apply-result-wsh-fail.txt');
const wshFailProgressPath = path.join(dir, 'update-progress-wsh-fail.txt');
const wshFailLogPath = path.join(dir, 'update-wsh-fail.log');
const wshFailMarker = path.join(dir, 'wsh-fail-relaunched.txt');
fs.rmSync(wshFailMarker, { force: true });
fs.rmSync(wshFailProgressPath, { force: true });
fs.writeFileSync(
  wshFailScriptPath,
  buildInstallerWshScript({
    installerArgs: ['//B', '//NoLogo', '//E:JScript', 'fake-installer.js', '1'],
    relaunch: true,
    maxAttempts: 2,
    relaunchCheckDelayMs: 0,
  }),
  'ascii',
);
runWshDetached(wshFailScriptPath, {
  XFL_PARENT_PID: '',
  XFL_INSTALLER: wscriptExe,
  XFL_TARGET: wshFakeTarget,
  XFL_LOG: wshFailLogPath,
  XFL_RESULT: wshFailResultPath,
  XFL_PROGRESS_FILE: wshFailProgressPath,
  XFL_SHOW_PROGRESS: '0',
  XFL_RELAUNCH: '1',
  XFL_MARKER: wshFailMarker,
});
const wshFailDone = waitForFile(wshFailResultPath, 10000);
const wshFailRelaunched = waitForFile(wshFailMarker, 5000);
const wshFailResult = fs.existsSync(wshFailResultPath)
  ? fs.readFileSync(wshFailResultPath, 'utf8')
  : '<missing>';
const wshFailProgress = fs.existsSync(wshFailProgressPath)
  ? fs.readFileSync(wshFailProgressPath, 'utf8')
  : '<missing>';
const wshFailLog = fs.existsSync(wshFailLogPath)
  ? fs.readFileSync(wshFailLogPath, 'utf8')
  : '<missing>';
check(
  'WSH 助手安装失败写入 ok=0 + 退出码并自动拉回旧版',
  wshFailDone &&
    /^ok=0\b/m.test(wshFailResult) &&
    /^code=1$/m.test(wshFailResult) &&
    wshFailRelaunched &&
    /installer exit code 1/.test(wshFailLog),
  `result=${wshFailResult.replace(/\s+/g, ' ')} relaunched=${wshFailRelaunched} log=${wshFailLog.replace(/\s+/g, ' ')}`,
);
check(
  'WSH 助手失败时进度文件记录 stage=failed / code=1 / done=1',
  /^stage=failed$/m.test(wshFailProgress) &&
    /^code=1$/m.test(wshFailProgress) &&
    /^done=1$/m.test(wshFailProgress),
  `progress=${wshFailProgress.replace(/\s+/g, ' ')}`,
);

// 原生 GUI 安装进度浮窗（mshta.exe HTA）内容校验
const progressHtaHtml = buildInstallerProgressHta({
  progressFilePath: wshSuccessProgressPath,
  targetVersion: '2.13.9',
  direction: 'upgrade',
});
check(
  'GUI 安装进度浮窗 HTA 包含 UTF-8 BOM、HTA 声明、目标版本号与自动关闭逻辑',
  progressHtaHtml.startsWith('\uFEFF') &&
    progressHtaHtml.includes('<HTA:APPLICATION') &&
    progressHtaHtml.includes('正在更新至 v2.13.9') &&
    progressHtaHtml.includes('window.close()') &&
    progressHtaHtml.includes(JSON.stringify(wshSuccessProgressPath)),
);
const rollbackHtaHtml = buildInstallerProgressHta({
  progressFilePath: wshFailProgressPath,
  targetVersion: '2.13.8',
  direction: 'rollback',
});
check(
  'GUI 回滚进度浮窗 HTA 显示回滚文案',
  rollbackHtaHtml.includes('正在回滚至 v2.13.8'),
);

// 清理本次冒烟临时目录，避免 %TEMP%\xfl404-update-* 越积越多；排查失败时可设 XFL_SMOKE_KEEP=1 保留现场。
// 说明：WSH 助手及其拉起的假目标是 wscript.exe 进程，cwd 指向该目录；极少数情况下退出稍慢会短暂占用目录，
// 所以这里重试等待（最多约 5 秒），避免偶发残留。
if (process.env.XFL_SMOKE_KEEP !== '1') {
  const sleeper = new Int32Array(new SharedArrayBuffer(4));
  for (let i = 0; i < 20; i++) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      /* 进程仍占用目录，稍后重试 */
    }
    if (!fs.existsSync(dir)) break;
    Atomics.wait(sleeper, 0, 0, 250);
  }
}

if (failures.length > 0) {
  console.error(`[smoke] 失败 ${failures.length} 项：${failures.join(' / ')}`);
  process.exitCode = 1;
} else {
  console.log('[smoke] 通过：替换脚本、安装成功结果、安装失败回拉旧版均正常');
}
