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

module.exports = { escapePowerShell, buildSwapScript };
