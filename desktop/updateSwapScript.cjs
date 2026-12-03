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
 * @param {{ installerExe: string, targetExe: string, logPath: string, waitPid?: number, relaunch?: boolean, installerArgs?: string[] }} options
 * @returns {string} 带 UTF-8 BOM 的 ps1 文本
 */
function buildInstallerUpgradeScript({
  installerExe,
  targetExe,
  logPath,
  waitPid = 0,
  relaunch = true,
  installerArgs = ['/S'],
}) {
  const safePid = Number.isInteger(waitPid) && waitPid > 0 ? waitPid : 0;
  const argLiteral = installerArgs.map(escapePowerShell).join(', ');
  const relaunchBlock = relaunch
    ? `  Start-Sleep -Milliseconds 400
  if (Test-Path -LiteralPath $target) {
    try { Start-Process -FilePath $target } catch { }
  }
`
    : '';
  return `\uFEFF$ErrorActionPreference = 'Stop'
$installer = ${escapePowerShell(installerExe)}
$target = ${escapePowerShell(targetExe)}
$log = ${escapePowerShell(logPath)}
$waitPid = ${safePid}
if ($waitPid -gt 0) {
  for ($i = 0; $i -lt 60; $i++) {
    if (-not (Get-Process -Id $waitPid -ErrorAction SilentlyContinue)) { break }
    Start-Sleep -Milliseconds 500
  }
} else {
  Start-Sleep -Milliseconds 600
}
try {
  $proc = Start-Process -FilePath $installer -ArgumentList @(${argLiteral}) -Wait -PassThru
  if ($proc.ExitCode -ne 0) {
    "安装程序退出码：$($proc.ExitCode)" | Set-Content -LiteralPath $log -Encoding UTF8
    exit $proc.ExitCode
  }
${relaunchBlock}  Remove-Item -LiteralPath $PSCommandPath -Force -ErrorAction SilentlyContinue
  exit 0
} catch {
  "静默升级失败：$($_.Exception.Message)" | Set-Content -LiteralPath $log -Encoding UTF8
  exit 1
}
`;
}

module.exports = { escapePowerShell, buildSwapScript, buildInstallerUpgradeScript };
