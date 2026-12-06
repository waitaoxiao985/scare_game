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
 * 生成不依赖 PowerShell 的安装升级助手。
 *
 * 主进程退出后由 cmd.exe 运行 NSIS 安装器：
 * - 先等待 Electron 主进程退出，避免 installer 被正在运行的 exe 锁住；
 * - `/S --updated --force-run` 是 electron-builder assisted NSIS 的静默升级协议，
 *   `--force-run` 缺失时安装器不会在成功后自动拉起新版；
 * - 安装失败时写入退出码并重新拉起旧版，避免玩家停在“游戏已关闭”状态。
 *
 * 脚本本身保持纯 ASCII，路径通过环境变量传入，兼容中文用户名与安装目录。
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
if "%XFL_PARENT_PID%"=="" goto after_wait
set /a XFL_WAIT=0
:wait_parent
tasklist /FI "PID eq %XFL_PARENT_PID%" /NH 2>nul | findstr /C:"%XFL_PARENT_PID%" >nul
if errorlevel 1 goto after_wait
set /a XFL_WAIT+=1
if %XFL_WAIT% GEQ 120 goto after_wait
ping -n 2 127.0.0.1 >nul
goto wait_parent
:after_wait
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
if not "%XFL_LOG%"=="" >>"%XFL_LOG%" echo [update] installer completed
:cleanup
exit /b %XFL_CODE%
`;
}

module.exports = {
  escapePowerShell,
  buildSwapScript,
  buildInstallerUpgradeScript,
  buildInstallerCmdScript,
};
