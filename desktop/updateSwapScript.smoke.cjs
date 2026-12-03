'use strict';

/**
 * 手动冒烟测试自替换脚本（不依赖 Electron）：
 *   node desktop/updateSwapScript.smoke.cjs
 * 会在临时目录造一个“旧 exe”，跑一遍 buildSwapScript 生成的 ps1，
 * 断言文件被替换且新内容生效。
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { buildSwapScript, buildInstallerUpgradeScript } = require('./updateSwapScript.cjs');

if (process.platform !== 'win32') {
  console.log('[smoke] 仅 Windows 可用，跳过。');
  process.exit(0);
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xfl404-update-'));
const oldExe = path.join(dir, '幸福里404-夜间抄表守则.exe');
const newExe = path.join(dir, 'Xingfuli404-Portable-9.9.9.exe');
const scriptPath = path.join(dir, 'apply-update.ps1');
const logPath = path.join(dir, 'update.log');

fs.writeFileSync(oldExe, 'OLD', 'utf8');
fs.writeFileSync(newExe, 'NEW', 'utf8');
fs.writeFileSync(scriptPath, buildSwapScript({ targetExe: oldExe, newExe, logPath, relaunch: false }), 'utf8');

const child = spawn(
  'powershell.exe',
  ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', scriptPath],
  { stdio: 'inherit' },
);

child.on('exit', (code) => {
  const content = fs.existsSync(oldExe) ? fs.readFileSync(oldExe, 'utf8') : '<missing>';
  console.log(`[smoke] ps1 exit=${code} oldExe=${content}`);
  if (content !== 'NEW') {
    console.error('[smoke] 失败：旧 exe 未被替换');
    process.exitCode = 1;
    return;
  }
  console.log('[smoke] 通过：替换脚本可正确覆盖中文路径下的 exe');

  // 验证安装版静默升级脚本生成与执行（用 cmd /c exit 0 模拟静默安装器）
  const instScriptPath = path.join(dir, 'apply-installer-update.ps1');
  fs.writeFileSync(
    instScriptPath,
    buildInstallerUpgradeScript({
      installerExe: 'cmd.exe',
      targetExe: oldExe,
      logPath,
      relaunch: false,
      installerArgs: ['/c', 'exit', '0'],
    }),
    'utf8',
  );
  const instChild = spawn(
    'powershell.exe',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', instScriptPath],
    { stdio: 'inherit' },
  );
  instChild.on('exit', (instCode) => {
    console.log(`[smoke] installer ps1 exit=${instCode}`);
    if (instCode !== 0) {
      console.error('[smoke] 失败：安装版静默升级脚本返回非零退出码');
      process.exitCode = 1;
      return;
    }
    console.log('[smoke] 通过：安装版静默升级与重启脚本校验成功');
  });
});
