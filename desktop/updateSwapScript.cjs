'use strict';

/**
 * 生成“退出后替换 exe 并重启”的 PowerShell 脚本。
 * 单独成文件是为了能脱离 Electron 直接测试。
 */

function escapePowerShell(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

/**
 * @param {{ targetExe: string, newExe: string, logPath: string, relaunch?: boolean }} options
 * @returns {string} 带 UTF-8 BOM 的 ps1 文本（PowerShell 5.1 需要 BOM 才能读中文路径）
 */
function buildSwapScript({ targetExe, newExe, logPath, relaunch = true }) {
  const relaunchBlock = relaunch
    ? `  Start-Sleep -Milliseconds 300
  try { Start-Process -FilePath $old } catch { }
  Remove-Item -LiteralPath $PSCommandPath -Force -ErrorAction SilentlyContinue
`
    : `  Remove-Item -LiteralPath $PSCommandPath -Force -ErrorAction SilentlyContinue
`;
  const failureRelaunchBlock = relaunch
    ? `try { Start-Process -FilePath $old } catch { }
`
    : '';
  return `\uFEFF$ErrorActionPreference = 'Stop'
$old = ${escapePowerShell(targetExe)}
$new = ${escapePowerShell(newExe)}
$log = ${escapePowerShell(logPath)}
$err = '未知错误'
for ($i = 0; $i -lt 90; $i++) {
  Start-Sleep -Milliseconds 500
  if (-not (Test-Path -LiteralPath $new)) { break }
  try {
    Move-Item -LiteralPath $new -Destination $old -Force
  } catch {
    $err = $_.Exception.Message
    continue
  }
${relaunchBlock}  exit 0
}
"替换失败：$err" | Set-Content -LiteralPath $log -Encoding UTF8
${failureRelaunchBlock}exit 1
`;
}

/**
 * 生成“等待主进程退出 → 静默运行 NSIS Setup.exe (/S) → 自动重启游戏”的 PowerShell 脚本。
 * 用于已安装桌面版原地静默升级（oneClick:false 模式下 NSIS /S 默认不会自动重启主程序）。
 *
 * 结果文件（resultPath）会写入：
 *   ok=1 / ok=0
 *   message=失败摘要
 * 安装失败（非零退出码或脚本异常）时自动重新拉起旧版 exe，避免玩家停在“游戏已退出”的黑屏。
 *
 * @param {{
 *   installerExe: string,
 *   targetExe: string,
 *   logPath: string,
 *   waitPid?: number,
 *   relaunch?: boolean,
 *   installerArgs?: string[],
 *   resultPath?: string,
 *   relaunchArgs?: string[],
 *   residualExePath?: string,
 *   maxAttempts?: number,
 * }} options
 * @returns {string} 带 UTF-8 BOM 的 ps1 文本
 */
function buildInstallerUpgradeScript({
  installerExe,
  targetExe,
  logPath,
  waitPid = 0,
  relaunch = true,
  installerArgs = ['/S'],
  resultPath = '',
  relaunchArgs = [],
  residualExePath = '',
  maxAttempts = 3,
}) {
  const safePid = Number.isInteger(waitPid) && waitPid > 0 ? waitPid : 0;
  const safeAttempts = Number.isInteger(maxAttempts) && maxAttempts > 0 ? Math.min(maxAttempts, 5) : 3;
  const argLiteral = installerArgs.map(escapePowerShell).join(', ');
  const safeRelaunchArgs = Array.isArray(relaunchArgs)
    ? relaunchArgs.filter((value) => typeof value === 'string' && value.length > 0)
    : [];
  const relaunchArgsLiteral = `@(${safeRelaunchArgs.map(escapePowerShell).join(', ')})`;
  const resultLiteral = resultPath ? escapePowerShell(resultPath) : "''";
  const residualLiteral = residualExePath ? escapePowerShell(residualExePath) : "''";
  const relaunchBlock = relaunch
    ? `if ($target -and (Test-Path -LiteralPath $target)) {
  for ($i = 0; $i -lt 8; $i++) {
    try {
      Start-Process -FilePath $target -ArgumentList ${relaunchArgsLiteral} -ErrorAction Stop
      Write-Log "已发出游戏自启动命令：$target"
      Start-Sleep -Milliseconds 800
      break
    } catch {
      Write-Log "自启动失败：$($_.Exception.Message)"
      Start-Sleep -Milliseconds 500
    }
  }
} else {
  Write-Log "自启动未执行：目标 exe 不存在 $target"
}
`
    : '';
  return `\uFEFF$ErrorActionPreference = 'Stop'
$installer = ${escapePowerShell(installerExe)}
$target = ${escapePowerShell(targetExe)}
$log = ${escapePowerShell(logPath)}
$result = ${resultLiteral}
$waitPid = ${safePid}
$residualExe = ${residualLiteral}
$maxAttempts = ${safeAttempts}
$lastError = ''
function Write-Log([string]$msg) {
  try { Add-Content -LiteralPath $log -Value ((Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + ' ' + $msg) -Encoding UTF8 } catch { }
}
function Write-Result([string]$ok, [string]$message) {
  if ($result -ne '') {
    try {
      "ok=$ok" | Set-Content -LiteralPath $result -Encoding UTF8
      "message=$message" | Add-Content -LiteralPath $result -Encoding UTF8
    } catch { }
  }
}
function Get-ResidualProcesses {
  if ($residualExe -eq '') { return @() }
  return @(Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.Path -and ($_.Path -ieq $residualExe) })
}
function Stop-ResidualProcesses {
  if ($residualExe -eq '') { return }
  foreach ($p in (Get-ResidualProcesses)) {
    Write-Log "结束残留进程 PID=$($p.Id)"
    try { Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue } catch { }
  }
}
Write-Log '=== 升级脚本启动 ==='
if ($waitPid -gt 0) {
  for ($i = 0; $i -lt 60; $i++) {
    if (-not (Get-Process -Id $waitPid -ErrorAction SilentlyContinue)) { break }
    Start-Sleep -Milliseconds 500
  }
} else {
  Start-Sleep -Milliseconds 600
}
# 主进程退出后渲染/GPU 子进程可能仍锁住 exe；先全部结束再安装。
for ($i = 0; $i -lt 20; $i++) {
  $remaining = @(Get-ResidualProcesses)
  if ($remaining.Count -eq 0) { break }
  Stop-ResidualProcesses
  Start-Sleep -Milliseconds 250
}
$exitCode = -1
$attempt = 0
while ($attempt -lt $maxAttempts) {
  $attempt++
  Stop-ResidualProcesses
  Start-Sleep -Milliseconds 400
  try {
    $proc = Start-Process -FilePath $installer -ArgumentList @(${argLiteral}) -Wait -PassThru -ErrorAction Stop
    $exitCode = $proc.ExitCode
    Write-Log "第 $attempt 次安装退出码：$exitCode"
    if ($exitCode -eq 0) { break }
    if ($exitCode -ne 5) { break }
    $lastError = ''
  } catch {
    $lastError = $_.Exception.Message
    $exitCode = -1
    Write-Log "第 $attempt 次安装异常：$lastError"
  }
  Start-Sleep -Milliseconds 800
}
if ($exitCode -eq 0) {
  Write-Result '1' ''
  Write-Log '安装成功，准备自启动新版。'
} else {
  if ($lastError -ne '') {
    $message = "静默升级失败：$lastError"
  } else {
    $message = "安装程序退出码：$exitCode"
  }
  Write-Log $message
  try { Set-Content -LiteralPath $log -Value $message -Encoding UTF8 } catch { }
  Write-Result '0' $message
  Write-Log '安装失败，准备自启动旧版。'
}
${relaunchBlock}Remove-Item -LiteralPath $PSCommandPath -Force -ErrorAction SilentlyContinue
exit $exitCode
`;
}

/**
 * 生成运行在 Windows GUI 子系统（wscript.exe //B //NoLogo //E:JScript）下的静默更新助手。
 *
 * 相比 cmd.exe / powershell.exe 的核心优势：
 * - wscript.exe 与 NSIS Setup.exe 同属 GUI 子系统，不会在 Windows 11 上触发 Windows Terminal 弹窗；
 * - 不使用 tasklist | findstr 管道与 ping，彻底消除 DETACHED_PROCESS + ConPTY 下 findstr 永久卡死；
 * - 进程等待与残留进程清理直接走 WMI + WScript.Sleep，路径通过进程环境变量（原生 UTF-16）传入，
 *   完整兼容中文用户名与自定义安装盘；
 * - 安装退出码 5 自动清理残留并重试；成功后若 NSIS 未自动拉起则兜底拉起新版；失败则写入退出码并拉回旧版。
 *
 * 脚本本身保持纯 ASCII，避免系统代码页差异。
 *
 * @param {{
 *   installerArgs?: string[],
 *   relaunch?: boolean,
 *   maxAttempts?: number,
 *   relaunchCheckDelayMs?: number,
 * }} options
 * @returns {string}
 */
function buildInstallerWshScript({
  installerArgs = ['/S', '--updated', '--force-run'],
  relaunch = true,
  maxAttempts = 3,
  relaunchCheckDelayMs = 2500,
} = {}) {
  const safeArgs = (Array.isArray(installerArgs) ? installerArgs : [])
    .filter((value) => typeof value === 'string' && value.length > 0)
    .join(' ');
  const safeAttempts =
    Number.isInteger(maxAttempts) && maxAttempts > 0 ? Math.min(maxAttempts, 5) : 3;
  const safeRelaunchDelay =
    Number.isInteger(relaunchCheckDelayMs) && relaunchCheckDelayMs >= 0
      ? relaunchCheckDelayMs
      : 2500;
  return [
    '// Auto-generated silent installer helper (wscript.exe //B //NoLogo //E:JScript)',
    'var shell = new ActiveXObject("WScript.Shell");',
    'var env = shell.Environment("Process");',
    'var fso = new ActiveXObject("Scripting.FileSystemObject");',
    '',
    'var parentPid = parseInt(env("XFL_PARENT_PID") || "0", 10);',
    'if (isNaN(parentPid) || parentPid < 0) parentPid = 0;',
    'var installer = String(env("XFL_INSTALLER") || "");',
    'var target = String(env("XFL_TARGET") || "");',
    'var logPath = String(env("XFL_LOG") || "");',
    'var resultPath = String(env("XFL_RESULT") || "");',
    'var relaunch = ' + (relaunch ? 'true' : 'false') + ' && String(env("XFL_RELAUNCH") || "1") !== "0";',
    'var installerArgs = ' + JSON.stringify(safeArgs) + ';',
    'var maxAttempts = ' + safeAttempts + ';',
    'var relaunchCheckDelayMs = ' + safeRelaunchDelay + ';',
    '',
    'function appendLog(msg) {',
    '  if (!logPath) return;',
    '  try {',
    '    var stream = fso.OpenTextFile(logPath, 8, true, false);',
    '    stream.WriteLine(msg);',
    '    stream.Close();',
    '  } catch (e) {}',
    '}',
    '',
    'function writeResult(ok, code, message) {',
    '  if (!resultPath) return;',
    '  try {',
    '    var stream = fso.CreateTextFile(resultPath, true, false);',
    '    stream.WriteLine("ok=" + ok);',
    '    if (typeof code === "number") stream.WriteLine("code=" + code);',
    '    if (message) stream.WriteLine("message=" + message);',
    '    stream.Close();',
    '  } catch (e) {}',
    '}',
    '',
    'function getWmi() {',
    '  try {',
    '    return GetObject("winmgmts:{impersonationLevel=impersonate}!\\\\\\\\.\\\\root\\\\cimv2");',
    '  } catch (e) {',
    '    return null;',
    '  }',
    '}',
    '',
    'function isPidAlive(wmi, pid) {',
    '  if (!wmi || pid <= 0) return false;',
    '  try {',
    '    var items = wmi.ExecQuery("SELECT ProcessId FROM Win32_Process WHERE ProcessId = " + pid);',
    '    return items.Count > 0;',
    '  } catch (e) {',
    '    return false;',
    '  }',
    '}',
    '',
    'function queryTargetProcesses(wmi, exePath) {',
    '  var list = [];',
    '  if (!wmi || !exePath) return list;',
    '  var lower = exePath.toLowerCase();',
    '  var fileName = "";',
    '  try {',
    '    fileName = fso.GetFileName(exePath);',
    '  } catch (e) {',
    '    return list;',
    '  }',
    '  if (!fileName) return list;',
    '  var escapedName = fileName.replace(/\\\\/g, "\\\\\\\\").replace(/\'/g, "\\\\\'");',
    '  try {',
    '    var items = wmi.ExecQuery("SELECT ProcessId, ExecutablePath FROM Win32_Process WHERE Name = \'" + escapedName + "\'");',
    '    var en = new Enumerator(items);',
    '    for (; !en.atEnd(); en.moveNext()) {',
    '      var proc = en.item();',
    '      var pPath = proc.ExecutablePath ? String(proc.ExecutablePath).toLowerCase() : "";',
    '      if (pPath === lower) list.push(proc);',
    '    }',
    '  } catch (e) {}',
    '  return list;',
    '}',
    '',
    'function stopResidualTargets(wmi, exePath) {',
    '  var procs = queryTargetProcesses(wmi, exePath);',
    '  for (var i = 0; i < procs.length; i++) {',
    '    try {',
    '      appendLog("[update] terminate residual pid=" + procs[i].ProcessId);',
    '      procs[i].Terminate();',
    '    } catch (e) {}',
    '  }',
    '  return procs.length;',
    '}',
    '',
    'function waitForExit(wmi) {',
    '  if (parentPid > 0) {',
    '    if (wmi) {',
    '      for (var i = 0; i < 120; i++) {',
    '        if (!isPidAlive(wmi, parentPid)) break;',
    '        WScript.Sleep(300);',
    '      }',
    '    } else {',
    '      WScript.Sleep(2000);',
    '    }',
    '  } else {',
    '    WScript.Sleep(400);',
    '  }',
    '  if (wmi && target) {',
    '    for (var j = 0; j < 10; j++) {',
    '      if (queryTargetProcesses(wmi, target).length === 0) break;',
    '      WScript.Sleep(250);',
    '    }',
    '    if (stopResidualTargets(wmi, target) > 0) {',
    '      WScript.Sleep(400);',
    '    }',
    '  }',
    '}',
    '',
    'function launchTarget(extraArgs) {',
    '  if (!relaunch || !target) return false;',
    '  if (!fso.FileExists(target)) {',
    '    appendLog("[update] relaunch skipped: target missing");',
    '    return false;',
    '  }',
    '  try {',
    '    var cmd = \'"\' + target + \'"\' + (extraArgs ? " " + extraArgs : "");',
    '    shell.Run(cmd, 1, false);',
    '    return true;',
    '  } catch (e) {',
    '    appendLog("[update] relaunch error: " + e.message);',
    '    return false;',
    '  }',
    '}',
    '',
    'var wmi = getWmi();',
    'waitForExit(wmi);',
    '',
    'var exitCode = -1;',
    'var lastErr = "";',
    'if (!installer || !fso.FileExists(installer)) {',
    '  lastErr = "installer missing";',
    '  appendLog("[update] installer missing");',
    '} else {',
    '  appendLog("[update] installer start");',
    '  var cmd = \'"\' + installer + \'"\' + (installerArgs ? " " + installerArgs : "");',
    '  for (var attempt = 1; attempt <= maxAttempts; attempt++) {',
    '    try {',
    '      exitCode = shell.Run(cmd, 0, true);',
    '      appendLog("[update] attempt " + attempt + " exit code " + exitCode);',
    '      if (exitCode === 0) break;',
    '      if (exitCode !== 5) break;',
    '      if (attempt < maxAttempts) {',
    '        stopResidualTargets(wmi, target);',
    '        WScript.Sleep(800);',
    '      }',
    '    } catch (e) {',
    '      lastErr = String(e.message || "launch failed");',
    '      exitCode = -1;',
    '      appendLog("[update] attempt " + attempt + " error: " + lastErr);',
    '      break;',
    '    }',
    '  }',
    '}',
    '',
    'if (exitCode === 0) {',
    '  writeResult("1", 0, "");',
    '  appendLog("[update] installer completed");',
    '  if (relaunch && target) {',
    '    if (relaunchCheckDelayMs > 0) WScript.Sleep(relaunchCheckDelayMs);',
    '    var alreadyRunning = wmi ? queryTargetProcesses(wmi, target).length > 0 : false;',
    '    if (!alreadyRunning) {',
    '      if (launchTarget("--updated")) {',
    '        appendLog("[update] fallback relaunch triggered");',
    '      }',
    '    }',
    '  }',
    '} else {',
    '  writeResult("0", exitCode, lastErr);',
    '  appendLog("[update] installer exit code " + exitCode);',
    '  launchTarget("");',
    '}',
    '',
    'WScript.Quit(exitCode);',
    '',
  ].join('\r\n');
}

/**
 * 兼容旧测试与兜底用的 cmd 助手（已移除会触发 Windows Terminal 死锁的 tasklist | findstr 管道）。
 * 正常运行时由 buildInstallerWshScript + wscript.exe 接管。
 *
 * @param {{
 *   installerArgs?: string[],
 *   relaunch?: boolean,
 * }} options
 * @returns {string}
 */
function buildInstallerCmdScript({
  installerArgs = ['/S', '--updated', '--force-run'],
  relaunch = true,
} = {}) {
  const safeArgs = (Array.isArray(installerArgs) ? installerArgs : [])
    .filter((value) => typeof value === 'string' && value.length > 0)
    .join(' ');
  return `@echo off
setlocal EnableExtensions DisableDelayedExpansion
set "XFL_ARGS=${safeArgs}"
if not "%XFL_PARENT_PID%"=="" ping -n 3 127.0.0.1 <nul >nul
if not "%XFL_LOG%"=="" >>"%XFL_LOG%" echo [update] installer start
start "" /wait "%XFL_INSTALLER%" %XFL_ARGS%
set "XFL_CODE=%ERRORLEVEL%"
if "%XFL_CODE%"=="0" goto success
if not "%XFL_RESULT%"=="" (
  >"%XFL_RESULT%" echo ok=0
  >>"%XFL_RESULT%" echo code=%XFL_CODE%
)
if not "%XFL_LOG%"=="" >>"%XFL_LOG%" echo [update] installer exit code %XFL_CODE%
if "${relaunch ? '1' : '0'}"=="0" goto cleanup
if not "%XFL_TARGET%"=="" if exist "%XFL_TARGET%" start "" "%XFL_TARGET%"
goto cleanup
:success
if not "%XFL_RESULT%"=="" >"%XFL_RESULT%" echo ok=1
if not "%XFL_LOG%"=="" >>"%XFL_LOG%" echo [update] installer completed
:cleanup
exit /b %XFL_CODE%
`;
}

module.exports = {
  escapePowerShell,
  buildSwapScript,
  buildInstallerUpgradeScript,
  buildInstallerWshScript,
  buildInstallerCmdScript,
};
