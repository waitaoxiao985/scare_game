#!/usr/bin/env node
/**
 * 生成客户端更新清单 latest.json（含每个安装包的大小 / sha256）。
 *
 * 用法一：配合 GitHub Actions / 滚动 latest Release（推荐，游戏默认走这条）
 *   客户端清单建议指向版本化资产，latest.exe 仅作为人类下载入口：
 *   node scripts/publish-update.mjs \
 *     --asset release/Xingfuli404-Setup-2.12.1.exe \
 *     --asset-name Xingfuli404-Setup-2.12.1.exe \
 *     --base-url https://github.com/waitaoxiao985/scare_game/releases/download/latest/
 *
 * 用法二：本地打完之后顺手传上去（需要已 `gh auth login`）
 *   npm run publish:update -- --github --notes-file release/notes-2.7.0.txt
 *
 * 用法三：自己的 CDN / 对象存储（多平台）
 *   node scripts/publish-update.mjs --base-url https://cdn.example.com/game/ --notes "修复七楼电表卡死"
 *
 * 可选参数：
 *   --version <x.y.z>     默认取根 package.json 的 version
 *   --dir <path>          安装包目录，默认 release/
 *   --asset <file>        明确指定 Windows 安装包（不指定则自动挑选）
 *   --asset-name <name>   服务器上的文件名（和本地文件名不同时用，例如 -latest.exe）
 *   --kind portable|installer  更新方式，默认 portable
 *   --mandatory           强制更新（客户端不显示「稍后再说」）
 *   --min-version <x.y.z> 低于此版本的客户端视为必须更新
 *   --github              生成后用 gh --clobber 上传到 Release（默认 tag: latest，不删除 Release）
 *   --tag <name>          --github 的目标 tag，默认 latest
 *   --repo <owner/name>   --github 的仓库，默认 waitaoxiao985/scare_game
 *   --mirror <url,url>    可选镜像地址（客户端主地址失败时自动改走镜像）
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

const ROOT = path.resolve(import.meta.dirname, '..');
const DEFAULT_REPO = 'waitaoxiao985/scare_game';

function parseArgs(argv) {
  const args = new Map();
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith('--')) continue;
    const key = token.slice(2);
    const next = argv[i + 1];
    if (next && !next.startsWith('--')) {
      args.set(key, next);
      i += 1;
    } else {
      args.set(key, true);
    }
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
const rootPkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const explicitAsset = args.get('asset');
const releaseDir = path.resolve(
  ROOT,
  String(
    args.get('dir') ||
      (typeof explicitAsset === 'string'
        ? path.dirname(path.resolve(ROOT, explicitAsset))
        : 'release'),
  ),
);
const version = String(args.get('version') || rootPkg.version || '').replace(/^v/i, '');
const baseUrl = String(args.get('base-url') || '');
const mandatory = args.has('mandatory');
const minVersion = String(args.get('min-version') || '');
const kindOverride = String(args.get('kind') || '');
const assetNameOverride = args.get('asset-name');
const ghTag = String(args.get('tag') || 'latest');
const ghRepo = String(args.get('repo') || DEFAULT_REPO);
const mirrors = String(args.get('mirror') || '')
  .split(',')
  .map((value) => value.trim())
  .filter((value) => /^https?:\/\//i.test(value));

if (!version) {
  console.error('[publish-update] 缺少版本号：请传 --version 或先更新 package.json');
  process.exit(1);
}
if (!fs.existsSync(releaseDir)) {
  console.error(`[publish-update] 目录不存在：${releaseDir}（先执行 npm run dist:win）`);
  process.exit(1);
}

function readNotes() {
  const inline = args.get('notes');
  const notesFile = args.get('notes-file');
  if (typeof inline === 'string') return inline;
  if (typeof notesFile === 'string') {
    const file = path.resolve(ROOT, notesFile);
    if (!fs.existsSync(file)) {
      console.warn(`[publish-update] 更新说明文件不存在，已忽略：${file}`);
      return '';
    }
    return fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').trim();
  }
  return '';
}

function sha256(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(file);
    stream.on('error', reject);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

function toUrl(fileName) {
  if (!baseUrl) return encodeURI(fileName);
  const normalized = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  return new URL(encodeURI(fileName), normalized).toString();
}

/** 下载失败时给玩家的“去浏览器下载”落地页。 */
function deriveReleaseUrl() {
  const explicit = String(args.get('release-url') || '');
  if (explicit) return explicit;
  const match = baseUrl.match(/^(https?:\/\/[^/]+\/[^/]+\/[^/]+)\/releases\/download\//);
  return match ? `${match[1]}/releases/latest` : '';
}

const available = fs
  .readdirSync(releaseDir)
  .filter((name) => /\.(exe|dmg|AppImage)$/i.test(name));

function pick(pattern, exclude) {
  return available.find((name) => pattern.test(name) && (!exclude || !exclude.test(name)));
}

const platforms = {};

async function addArtifact(key, filePath, serverName, kind) {
  const stat = fs.statSync(filePath);
  platforms[key] = {
    url: toUrl(serverName),
    size: stat.size,
    sha256: await sha256(filePath),
    kind,
    fileName: serverName,
  };
  if (mirrors.length > 0) platforms[key].mirrors = mirrors;
  console.log(
    `[publish-update] ${key}: ${serverName} (${(stat.size / 1024 / 1024).toFixed(1)} MB)`,
  );
}

async function addWindows() {
  if (typeof explicitAsset === 'string') {
    const file = path.resolve(ROOT, explicitAsset);
    if (!fs.existsSync(file)) {
      console.error(`[publish-update] --asset 指向的文件不存在：${file}`);
      process.exit(1);
    }
    const serverName = String(assetNameOverride || path.basename(file));
    const inferredKind = /portable/i.test(serverName) ? 'portable' : 'installer';
    await addArtifact('win32', file, serverName, kindOverride || inferredKind);
    return;
  }

  const setup = pick(/setup/i) || pick(/\.exe$/i, /portable/i);
  const portable = pick(/portable/i, /setup/i);
  if (setup) {
    await addArtifact('win32', path.join(releaseDir, setup), setup, kindOverride || 'installer');
  } else if (portable) {
    await addArtifact('win32', path.join(releaseDir, portable), portable, kindOverride || 'portable');
  }
}

await addWindows();

if (args.has('mac') || available.some((name) => /\.dmg$/i.test(name))) {
  const dmg = pick(/\.dmg$/i);
  if (dmg) await addArtifact('darwin', path.join(releaseDir, dmg), dmg, 'installer');
}

if (args.has('linux') || available.some((name) => /\.AppImage$/i.test(name))) {
  const appImage = pick(/\.AppImage$/i);
  if (appImage) await addArtifact('linux', path.join(releaseDir, appImage), appImage, 'portable');
}

if (Object.keys(platforms).length === 0) {
  console.error(`[publish-update] ${releaseDir} 里没有找到 exe / dmg / AppImage`);
  process.exit(1);
}

const manifest = {
  version,
  pubDate: new Date().toISOString(),
  notes: readNotes(),
  mandatory,
  minVersion,
  releaseUrl: deriveReleaseUrl(),
  platforms,
};

const outFile = path.join(releaseDir, 'latest.json');
fs.writeFileSync(outFile, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
console.log(`\n[publish-update] 已写入 ${path.relative(ROOT, outFile)}`);

if (args.has('github')) {
  const win = platforms.win32;
  const uploadFiles = [outFile];
  if (win) {
    const local = typeof explicitAsset === 'string'
      ? path.resolve(ROOT, explicitAsset)
      : path.join(releaseDir, win.fileName);
    if (fs.existsSync(local)) uploadFiles.push(local);
  }
  try {
    console.log(`[publish-update] gh release upload ${ghTag} --repo ${ghRepo}`);
    execFileSync(
      'gh',
      ['release', 'upload', ghTag, ...uploadFiles, '--clobber', '--repo', ghRepo],
      { stdio: 'inherit' },
    );
    console.log('[publish-update] 已上传到 GitHub Release');
  } catch {
    console.error('[publish-update] gh 上传失败：先执行 `gh auth login`，或手动把文件拖进 Release');
    process.exitCode = 1;
  }
  process.exit(process.exitCode ?? 0);
}

console.log('[publish-update] 下一步：把 latest.json 与安装包一起上传到下面这个地址的同一目录');
console.log(`               ${baseUrl || '（未提供 --base-url，清单里是相对路径）'}`);
