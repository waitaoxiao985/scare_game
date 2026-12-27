#!/usr/bin/env node
/**
 * 校验并原子发布 UE 5.9 Windows Shipping 运行时（zip + ue5-runtime.json）到 GitHub Release。
 *
 * 用法：
 *   node scripts/publish-ue5-runtime.mjs \
 *     --zip "E:\UE_Builds\Xingfuli404-UE5-Win64-3.1.0.zip" \
 *     --manifest "E:\UE_Builds\ue5-runtime.json" \
 *     --tag latest \
 *     --dry-run
 *
 * 正式发布（需先 `gh auth login`，去掉 --dry-run）：
 *   node scripts/publish-ue5-runtime.mjs \
 *     --zip "E:\UE_Builds\Xingfuli404-UE5-Win64-3.1.0.zip" \
 *     --manifest "E:\UE_Builds\ue5-runtime.json" \
 *     --tag latest
 *
 * 可选参数：
 *   --zip <path>        UE5 Shipping zip 路径（必填）
 *   --manifest <path>   ue5-runtime.json 清单路径（必填）
 *   --tag <name>        目标 Release tag，默认 latest
 *   --repo <owner/name> 目标仓库，默认 waitaoxiao985/scare_game
 *   --keep <n>          保留最近 n 个 Xingfuli404-UE5-Win64-*.zip，默认 2
 *   --no-prune          不清理旧版本 zip 资产
 *   --dry-run           仅执行完整本地校验并打印即将执行的上传/清理计划，不调用 gh
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

const DEFAULT_REPO = 'waitaoxiao985/scare_game';
const DEFAULT_TAG = 'latest';
const DEFAULT_KEEP = 2;
// GitHub Release 单文件硬上限为 2 GiB (2048 MiB)；按工单红线强制 < 2000 MB。
const MAX_GITHUB_ASSET_BYTES = 2000 * 1024 * 1024;
const UE5_ZIP_PATTERN = /^Xingfuli404-UE5-Win64-(\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?)\.zip$/;
const SEMVER_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?$/;
const SHA256_PATTERN = /^[0-9a-f]{64}$/;

function parseArgs(argv) {
  const map = new Map();
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith('--')) continue;
    const eqIndex = token.indexOf('=');
    if (eqIndex !== -1) {
      map.set(token.slice(2, eqIndex), token.slice(eqIndex + 1));
      continue;
    }
    const key = token.slice(2);
    const next = argv[i + 1];
    if (next && !next.startsWith('--')) {
      map.set(key, next);
      i += 1;
    } else {
      map.set(key, true);
    }
  }
  return map;
}

function compareVersions(a, b) {
  const [aMain, aPre = ''] = String(a).split('-', 2);
  const [bMain, bPre = ''] = String(b).split('-', 2);
  const aParts = aMain.split('.').map((n) => Number.parseInt(n, 10) || 0);
  const bParts = bMain.split('.').map((n) => Number.parseInt(n, 10) || 0);
  const maxLen = Math.max(aParts.length, bParts.length);
  for (let i = 0; i < maxLen; i += 1) {
    const diff = (aParts[i] || 0) - (bParts[i] || 0);
    if (diff !== 0) return diff;
  }
  if (!aPre && bPre) return 1;
  if (aPre && !bPre) return -1;
  return aPre.localeCompare(bPre);
}

function formatMiB(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
}

function hashFileSha256(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('error', reject);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex').toLowerCase()));
  });
}

function assertZipMagic(filePath) {
  const fd = fs.openSync(filePath, 'r');
  try {
    const header = Buffer.alloc(4);
    const bytesRead = fs.readSync(fd, header, 0, 4, 0);
    if (bytesRead < 4) {
      throw new Error('Zip 文件过小，无法读取文件头。');
    }
    const isPkZip =
      header[0] === 0x50 &&
      header[1] === 0x4b &&
      (header[2] === 0x03 || header[2] === 0x05 || header[2] === 0x07) &&
      (header[3] === 0x04 || header[3] === 0x06 || header[3] === 0x08);
    if (!isPkZip) {
      throw new Error(`文件头不是有效的 ZIP 归档（magic=${header.toString('hex')}）。`);
    }
  } finally {
    fs.closeSync(fd);
  }
}

function isSafeRelativePath(relPath) {
  if (typeof relPath !== 'string' || !relPath.trim()) return false;
  if (relPath.startsWith('/') || relPath.startsWith('\\')) return false;
  if (/^[a-zA-Z]:/.test(relPath)) return false;
  const segments = relPath.split(/[\\/]+/);
  return segments.every((seg) => seg !== '..' && seg !== '');
}

async function validateInputs(zipPath, manifestPath) {
  const errors = [];

  if (!fs.existsSync(zipPath)) {
    errors.push(`找不到 zip 文件：${zipPath}`);
  }
  if (!fs.existsSync(manifestPath)) {
    errors.push(`找不到清单文件：${manifestPath}`);
  }
  if (errors.length > 0) {
    throw new Error(errors.join('\n'));
  }

  const zipStat = fs.statSync(zipPath);
  const manifestStat = fs.statSync(manifestPath);
  if (!zipStat.isFile()) errors.push(`--zip 不是普通文件：${zipPath}`);
  if (!manifestStat.isFile()) errors.push(`--manifest 不是普通文件：${manifestPath}`);
  if (errors.length > 0) {
    throw new Error(errors.join('\n'));
  }

  let manifest;
  try {
    const raw = fs.readFileSync(manifestPath, 'utf8').replace(/^\uFEFF/, '');
    manifest = JSON.parse(raw);
  } catch (err) {
    throw new Error(`清单 JSON 解析失败：${err && err.message ? err.message : err}`);
  }

  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    throw new Error('清单根节点必须是 JSON 对象。');
  }

  if (manifest.schemaVersion !== 1) {
    errors.push(`schemaVersion 必须为 1，当前为 ${JSON.stringify(manifest.schemaVersion)}`);
  }
  if (typeof manifest.version !== 'string' || !SEMVER_PATTERN.test(manifest.version)) {
    errors.push(`version 无效：${JSON.stringify(manifest.version)}`);
  }
  if (typeof manifest.engineVersion !== 'string' || !manifest.engineVersion.trim()) {
    errors.push(`engineVersion 不能为空：${JSON.stringify(manifest.engineVersion)}`);
  }

  const zipBaseName = path.basename(zipPath);
  if (typeof manifest.assetName !== 'string' || !manifest.assetName.trim()) {
    errors.push('assetName 不能为空。');
  } else {
    if (manifest.assetName !== zipBaseName) {
      errors.push(`assetName (${manifest.assetName}) 与 zip 文件名 (${zipBaseName}) 不一致。`);
    }
    if (!UE5_ZIP_PATTERN.test(manifest.assetName)) {
      errors.push(
        `assetName (${manifest.assetName}) 不符合命名规范 Xingfuli404-UE5-Win64-<semver>.zip。`,
      );
    }
    if (manifest.assetName.includes('..') || /[\\/]/.test(manifest.assetName)) {
      errors.push(`assetName 包含非法路径字符：${manifest.assetName}`);
    }
  }

  if (typeof manifest.url !== 'string' || !manifest.url.startsWith('https://')) {
    errors.push(`url 必须以 https:// 开头，当前为 ${JSON.stringify(manifest.url)}`);
  } else if (manifest.assetName && !manifest.url.endsWith(`/${encodeURI(manifest.assetName)}`)) {
    errors.push(`url (${manifest.url}) 未以 /${encodeURI(manifest.assetName)} 结尾。`);
  }

  if (!isSafeRelativePath(manifest.exeRelPath)) {
    errors.push(`exeRelPath 必须是安全的相对路径，当前为 ${JSON.stringify(manifest.exeRelPath)}`);
  }
  if (typeof manifest.minLauncherVersion !== 'string' || !SEMVER_PATTERN.test(manifest.minLauncherVersion)) {
    errors.push(`minLauncherVersion 无效：${JSON.stringify(manifest.minLauncherVersion)}`);
  }
  if (typeof manifest.publishedAt !== 'string' || Number.isNaN(Date.parse(manifest.publishedAt))) {
    errors.push(`publishedAt 不是有效的 ISO 时间戳：${JSON.stringify(manifest.publishedAt)}`);
  }
  if (typeof manifest.notes !== 'string') {
    errors.push(`notes 必须为字符串，当前为 ${typeof manifest.notes}`);
  }

  const actualSize = zipStat.size;
  if (actualSize <= 0) {
    errors.push(`zip 文件大小为 0：${zipPath}`);
  } else if (actualSize >= MAX_GITHUB_ASSET_BYTES) {
    errors.push(
      `zip 文件大小 ${formatMiB(actualSize)} (${actualSize} bytes) 超过 GitHub Release 2000 MB 安全上限 (${MAX_GITHUB_ASSET_BYTES} bytes)！`,
    );
  }
  if (!Number.isSafeInteger(manifest.size) || manifest.size !== actualSize) {
    errors.push(`清单 size (${manifest.size}) 与实际 zip 字节数 (${actualSize}) 不一致。`);
  }

  if (typeof manifest.sha256 !== 'string' || !SHA256_PATTERN.test(manifest.sha256)) {
    errors.push(`清单 sha256 必须是 64 位小写十六进制字符串，当前为 ${JSON.stringify(manifest.sha256)}`);
  }

  if (errors.length > 0) {
    throw new Error(`校验失败：\n- ${errors.join('\n- ')}`);
  }

  assertZipMagic(zipPath);

  const actualSha256 = await hashFileSha256(zipPath);
  if (manifest.sha256 !== actualSha256) {
    throw new Error(
      `SHA-256 不一致！\n- 清单声明：${manifest.sha256}\n- 实际计算：${actualSha256}`,
    );
  }

  return {
    manifest,
    actualSize,
    actualSha256,
  };
}

function pruneOldAssets({ tag, repo, keepCount, currentVersion, currentAssetName }) {
  const raw = execFileSync('gh', ['release', 'view', tag, '--repo', repo, '--json', 'assets'], {
    encoding: 'utf8',
  });
  const listing = JSON.parse(raw);
  const assets = Array.isArray(listing.assets) ? listing.assets : [];

  const matched = [];
  for (const asset of assets) {
    const name = asset && typeof asset.name === 'string' ? asset.name : '';
    const m = UE5_ZIP_PATTERN.exec(name);
    if (!m) continue;
    matched.push({ name, version: m[1] });
  }

  matched.sort((a, b) => compareVersions(b.version, a.version));
  const keepSet = new Set(matched.slice(0, keepCount).map((item) => item.name));
  if (currentAssetName) keepSet.add(currentAssetName);
  for (const item of matched) {
    if (item.version === currentVersion) keepSet.add(item.name);
  }

  const toDelete = matched.filter((item) => !keepSet.has(item.name));
  for (const item of toDelete) {
    console.log(`[publish-ue5] 清理旧资产：${item.name}`);
    execFileSync('gh', ['release', 'delete-asset', tag, item.name, '--yes', '--repo', repo], {
      stdio: 'inherit',
    });
  }
  console.log(
    `[publish-ue5] 版本留存（keep=${keepCount}）：保留 [${[...keepSet].join(', ')}]，清理 ${toDelete.length} 个旧包。`,
  );
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.has('help') || args.has('h')) {
    console.log(
      'Usage: node scripts/publish-ue5-runtime.mjs --zip <path> --manifest <path> [--tag latest] [--repo waitaoxiao985/scare_game] [--keep 2] [--no-prune] [--dry-run]',
    );
    process.exit(0);
  }

  const zipArg = args.get('zip');
  const manifestArg = args.get('manifest');
  if (typeof zipArg !== 'string' || !zipArg.trim()) {
    console.error('[publish-ue5] 缺少必填参数 --zip <path>');
    process.exit(1);
  }
  if (typeof manifestArg !== 'string' || !manifestArg.trim()) {
    console.error('[publish-ue5] 缺少必填参数 --manifest <path>');
    process.exit(1);
  }

  const zipPath = path.resolve(zipArg);
  const manifestPath = path.resolve(manifestArg);
  const tag = String(args.get('tag') || DEFAULT_TAG);
  const repo = String(args.get('repo') || DEFAULT_REPO);
  const keepCount = Math.max(
    1,
    Number.parseInt(String(args.get('keep') || DEFAULT_KEEP), 10) || DEFAULT_KEEP,
  );
  const noPrune = args.has('no-prune');
  const dryRun = args.has('dry-run');

  console.log(`[publish-ue5] 开始校验 UE 5.9 运行时资产...`);
  console.log(`  zip:      ${zipPath}`);
  console.log(`  manifest: ${manifestPath}`);

  const { manifest, actualSize, actualSha256 } = await validateInputs(zipPath, manifestPath);

  console.log('[publish-ue5] 校验全部通过：');
  console.log(`  version:            ${manifest.version} (UE ${manifest.engineVersion})`);
  console.log(`  assetName:          ${manifest.assetName}`);
  console.log(
    `  size:               ${actualSize} bytes (${formatMiB(actualSize)} / 上限 ${formatMiB(MAX_GITHUB_ASSET_BYTES)})`,
  );
  console.log(`  sha256:             ${actualSha256} (MATCH)`);
  console.log(`  exeRelPath:         ${manifest.exeRelPath}`);
  console.log(`  minLauncherVersion: ${manifest.minLauncherVersion}`);
  console.log(`  url:                ${manifest.url}`);
  console.log(`  target:             ${repo} @ release/${tag}`);

  const uploadZipArgs = ['release', 'upload', tag, zipPath, '--clobber', '--repo', repo];
  const uploadManifestArgs = ['release', 'upload', tag, manifestPath, '--clobber', '--repo', repo];

  if (dryRun) {
    console.log('\n[publish-ue5] --dry-run 模式：未执行任何网络上传。正式发布将按以下原子顺序执行：');
    console.log(`  1. gh ${uploadZipArgs.map((a) => (/\s/.test(a) ? JSON.stringify(a) : a)).join(' ')}`);
    console.log(
      `  2. gh ${uploadManifestArgs.map((a) => (/\s/.test(a) ? JSON.stringify(a) : a)).join(' ')}`,
    );
    if (!noPrune) {
      console.log(
        `  3. 清理 release/${tag} 中旧的 Xingfuli404-UE5-Win64-*.zip，保留最新 ${keepCount} 个版本（始终保留 ${manifest.assetName}）。`,
      );
    } else {
      console.log('  3. 跳过旧资产清理（--no-prune）。');
    }
    process.exit(0);
  }

  console.log(`\n[publish-ue5] [1/2] 正在上传运行包 ${manifest.assetName}...`);
  execFileSync('gh', uploadZipArgs, { stdio: 'inherit' });

  console.log(`\n[publish-ue5] [2/2] 正在原子切换清单 ${path.basename(manifestPath)}...`);
  execFileSync('gh', uploadManifestArgs, { stdio: 'inherit' });

  if (!noPrune) {
    try {
      pruneOldAssets({
        tag,
        repo,
        keepCount,
        currentVersion: manifest.version,
        currentAssetName: manifest.assetName,
      });
    } catch (err) {
      console.warn(
        `[publish-ue5] 清理旧资产时出错（主发布已完成）：${err && err.message ? err.message : err}`,
      );
    }
  }

  console.log('\n[publish-ue5] 发布完成！');
}

main().catch((err) => {
  console.error(`[publish-ue5] 错误：${err && err.message ? err.message : err}`);
  process.exit(1);
});
