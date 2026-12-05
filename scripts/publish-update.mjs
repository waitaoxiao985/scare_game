#!/usr/bin/env node
/**
 * 生成客户端更新清单（双轨）：
 * - latest.json：自家桌面客户端读取（版本 / sha256 / blockmap 差分信息 / 回滚上一版信息）；
 * - latest.yml：electron-updater 标准格式（sha512+base64 / blockMapSize），供标准客户端使用。
 *
 * 用法一：配合 GitHub Actions / 滚动 latest Release（推荐，游戏默认走这条）
 *   客户端清单建议指向版本化资产，latest.exe 仅作为人类下载入口：
 *   node scripts/publish-update.mjs \
 *     --asset release/Xingfuli404-Setup-2.13.0.exe \
 *     --asset-name Xingfuli404-Setup-2.13.0.exe \
 *     --previous-from-feed \
 *     --base-url https://github.com/waitaoxiao985/scare_game/releases/download/latest/
 *
 * 用法二：本地打完之后顺手传上去（需要已 `gh auth login`）
 *   npm run publish:update -- --github --notes-file docs/release-notes.txt
 *
 * 用法三：自己的 CDN / 对象存储（多平台）
 *   node scripts/publish-update.mjs --base-url https://cdn.example.com/game/ --notes "修复七楼电表卡死"
 *
 * 可选参数：
 *   --version <x.y.z>     默认取根 package.json 的 version
 *   --dir <path>          安装包目录，默认 release/
 *   --asset <file>        明确指定 Windows 安装包（不指定则自动挑选）
 *   --asset-name <name>   服务器上的文件名（和本地文件名不同时用，例如 -latest.exe）
 *   --kind portable|installer  更新方式，默认按文件名推断
 *   --mandatory           强制更新（客户端不显示「稍后再说」）
 *   --min-version <x.y.z> 低于此版本的客户端视为必须更新
 *   --previous-from-feed [url]  从上一个线上 latest.json 摘出回滚信息（默认 base-url/latest.json）
 *   --require-previous    上一条失败时直接报错（CI 发布用，保证回滚能力）
 *   --mirror <url,url>    可选镜像地址（客户端主地址失败时自动改走镜像）
 *   --blockmap-mirror <url,url>  可选 blockmap 镜像（默认由 --mirror 推导 + ".blockmap"）
 *   --github              生成后用 gh 上传到 Release（默认 tag: latest，不删除 Release）
 *   --tag <name>          --github 的目标 tag，默认 latest
 *   --repo <owner/name>   --github 的仓库，默认 waitaoxiao985/scare_game
 *   --keep <n>            保留最近 n 个版本化安装包及 blockmap，默认 3
 *   --no-prune            --github 模式下不清理旧资产
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

const ROOT = path.resolve(import.meta.dirname, '..');
const DEFAULT_REPO = 'waitaoxiao985/scare_game';
const KEEP_DEFAULT = 3;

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
const keepCount = Math.max(1, Number.parseInt(String(args.get('keep') || KEEP_DEFAULT), 10) || KEEP_DEFAULT);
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

function hashFile(file, algorithm, encoding) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash(algorithm);
    const stream = fs.createReadStream(file);
    stream.on('error', reject);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest(encoding)));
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
  .filter((name) => /\.(exe|dmg|AppImage)$/i.test(name) && !/-latest/i.test(name));

function pick(pattern, exclude) {
  return available.find((name) => pattern.test(name) && (!exclude || !exclude.test(name)));
}

const platforms = {};

function findBlockmap(filePath) {
  const candidate = `${filePath}.blockmap`;
  if (!fs.existsSync(candidate)) return null;
  const stat = fs.statSync(candidate);
  if (!stat.isFile() || stat.size <= 0) return null;
  return { path: candidate, size: stat.size };
}

/**
 * @param {string} key 平台键（win32/darwin/linux）
 * @param {string} filePath 本地安装包
 * @param {string} serverName 服务器文件名
 * @param {string} kind portable|installer
 */
async function addArtifact(key, filePath, serverName, kind) {
  const stat = fs.statSync(filePath);
  const [sha256, sha512] = await Promise.all([
    hashFile(filePath, 'sha256', 'hex'),
    hashFile(filePath, 'sha512', 'base64'),
  ]);
  const asset = {
    url: toUrl(serverName),
    size: stat.size,
    sha256,
    sha512,
    kind,
    fileName: serverName,
  };
  if (mirrors.length > 0) asset.mirrors = mirrors;

  const blockmap = findBlockmap(filePath);
  if (blockmap) {
    asset.blockmapUrl = toUrl(`${serverName}.blockmap`);
    asset.blockmapSize = blockmap.size;
    const blockmapMirrors = String(args.get('blockmap-mirror') || '')
      .split(',')
      .map((value) => value.trim())
      .filter((value) => /^https?:\/\//i.test(value));
    // 未显式提供时，按镜像安装包地址推导同名 .blockmap。
    const derived = mirrors.map((value) => `${value}.blockmap`);
    const merged = [...new Set([...blockmapMirrors, ...derived])].filter(
      (value) => value !== asset.blockmapUrl,
    );
    if (merged.length > 0) asset.blockmapMirrors = merged;
    console.log(
      `[publish-update] ${key}: ${serverName} (${(stat.size / 1024 / 1024).toFixed(1)} MB)` +
        ` + blockmap (${(blockmap.size / 1024).toFixed(0)} KB)`,
    );
  } else {
    console.warn(
      `[publish-update] ${key}: 找不到 ${serverName}.blockmap，客户端本次只能全量更新（不影响更新可用性）。`,
    );
    console.log(`[publish-update] ${key}: ${serverName} (${(stat.size / 1024 / 1024).toFixed(1)} MB)`);
  }

  platforms[key] = asset;
  return asset;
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
    return addArtifact('win32', file, serverName, kindOverride || inferredKind);
  }

  const setup = pick(/setup/i) || pick(/\.exe$/i, /portable/i);
  const portable = pick(/portable/i, /setup/i);
  if (setup) {
    return addArtifact('win32', path.join(releaseDir, setup), setup, kindOverride || 'installer');
  }
  if (portable) {
    return addArtifact('win32', path.join(releaseDir, portable), portable, kindOverride || 'portable');
  }
  return null;
}

async function addMacLinux() {
  if (args.has('mac') || available.some((name) => /\.dmg$/i.test(name))) {
    const dmg = pick(/\.dmg$/i);
    if (dmg) await addArtifact('darwin', path.join(releaseDir, dmg), dmg, 'installer');
  }
  if (args.has('linux') || available.some((name) => /\.AppImage$/i.test(name))) {
    const appImage = pick(/\.AppImage$/i);
    if (appImage) await addArtifact('linux', path.join(releaseDir, appImage), appImage, 'portable');
  }
}

/**
 * 从线上 latest.json 摘出“上一版本”信息，供客户端启动异常时回滚。
 * 复用其版本化安装包地址 / sha256 / blockmap；老清单没有 blockmap 也不影响回滚（全量重装）。
 */
async function fetchPreviousFromFeed() {
  const option = args.get('previous-from-feed');
  if (!option) return null;
  const feedUrl =
    typeof option === 'string'
      ? option
      : baseUrl
        ? toUrl('latest.json')
        : '';
  const requirePrevious = args.has('require-previous');

  if (!feedUrl) {
    const message = '--previous-from-feed 需要可用的 base-url 或显式清单地址';
    if (requirePrevious) {
      console.error(`[publish-update] ${message}`);
      process.exit(1);
    }
    console.warn(`[publish-update] ${message}，跳过回滚信息。`);
    return null;
  }

  try {
    const response = await fetch(feedUrl, {
      headers: { 'Cache-Control': 'no-cache', Pragma: 'no-cache' },
      signal: AbortSignal.timeout(20000),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const raw = await response.json();
    const previousVersion = String(raw && raw.version || '').replace(/^v/i, '').trim();
    if (!/^\d+\.\d+/.test(previousVersion)) throw new Error('清单缺少合法 version');

    // 重跑同一版本的发布时，线上清单可能已经是自己：不能再把自己当上一版。
    if (compareVersions(previousVersion, version) >= 0) {
      console.log(
        `[publish-update] 线上清单版本 v${previousVersion} 不低于本次 v${version}，不写入回滚信息。`,
      );
      return null;
    }

    const table = raw.platforms && typeof raw.platforms === 'object' ? raw.platforms : null;
    const asset =
      (table && (table['win32-x64'] || table.win32)) ||
      (raw.url ? { url: raw.url, size: raw.size, sha256: raw.sha256 } : null);
    if (!asset || typeof asset.url !== 'string' || !asset.url.trim()) {
      throw new Error('清单缺少 win32 下载地址');
    }
    const resolved = new URL(asset.url, feedUrl);
    if (resolved.protocol !== 'https:' && resolved.protocol !== 'http:') {
      throw new Error('下载地址协议不合法');
    }
    const fileName = decodeURIComponent(resolved.pathname.split('/').pop() || '');
    const blockmapUrl = asset.blockmapUrl
      ? new URL(asset.blockmapUrl, feedUrl).toString()
      : '';
    const previous = {
      version: previousVersion,
      url: resolved.toString(),
      size: Number(asset.size) || 0,
      sha256: typeof asset.sha256 === 'string' ? asset.sha256.toLowerCase() : '',
      fileName,
    };
    if (blockmapUrl) previous.blockmapUrl = blockmapUrl;
    if (Array.isArray(asset.blockmapMirrors)) previous.blockmapMirrors = asset.blockmapMirrors;
    console.log(
      `[publish-update] 回滚信息：v${previous.version}（${(previous.size / 1024 / 1024).toFixed(1)} MB）`,
    );
    return previous;
  } catch (error) {
    const message = `读取线上清单失败：${error && error.message ? error.message : error}`;
    if (requirePrevious) {
      console.error(`[publish-update] ${message}（--require-previous）`);
      process.exit(1);
    }
    console.warn(`[publish-update] ${message}，本次不写入回滚信息。`);
    return null;
  }
}

function parseTuple(value) {
  return String(value || '')
    .replace(/^v/i, '')
    .split(/[+\-\s]/)[0]
    .split('.')
    .map((part) => Number.parseInt(part, 10) || 0);
}

function compareVersions(a, b) {
  const left = parseTuple(a);
  const right = parseTuple(b);
  for (let i = 0; i < Math.max(left.length, right.length); i += 1) {
    const l = left[i] || 0;
    const r = right[i] || 0;
    if (l !== r) return l > r ? 1 : -1;
  }
  return 0;
}

/** electron-updater 读取的 latest.yml（Windows）。只放标准字段，附加字段放在 latest.json。 */
function buildLatestYml(winAsset, notes, pubDate) {
  if (!winAsset) return '';
  const lines = [
    `version: ${version}`,
    'files:',
    `  - url: ${JSON.stringify(winAsset.fileName)}`,
    `    sha512: ${winAsset.sha512}`,
    `    size: ${winAsset.size}`,
  ];
  if (winAsset.blockmapSize) lines.push(`    blockMapSize: ${winAsset.blockmapSize}`);
  lines.push(`path: ${JSON.stringify(winAsset.fileName)}`);
  lines.push(`sha512: ${winAsset.sha512}`);
  lines.push(`releaseDate: '${pubDate}'`);
  if (notes) {
    lines.push('releaseNotes: |');
    for (const line of notes.split(/\r?\n/)) lines.push(`  ${line}`);
  }
  return `${lines.join('\n')}\n`;
}

const winAsset = await addWindows();
await addMacLinux();

if (Object.keys(platforms).length === 0) {
  console.error(`[publish-update] ${releaseDir} 里没有找到 exe / dmg / AppImage`);
  process.exit(1);
}

const previous = await fetchPreviousFromFeed();
const pubDate = new Date().toISOString();
const notes = readNotes();

const manifest = {
  version,
  pubDate,
  notes,
  mandatory,
  minVersion,
  releaseUrl: deriveReleaseUrl(),
  previous,
  platforms,
};

const outFile = path.join(releaseDir, 'latest.json');
fs.writeFileSync(outFile, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
console.log(`\n[publish-update] 已写入 ${path.relative(ROOT, outFile)}`);

const ymlFile = path.join(releaseDir, 'latest.yml');
if (winAsset) {
  fs.writeFileSync(ymlFile, buildLatestYml(winAsset, notes, pubDate), 'utf8');
  console.log(`[publish-update] 已写入 ${path.relative(ROOT, ymlFile)}`);
} else {
  console.warn('[publish-update] 没有 Windows 安装包，跳过 latest.yml。');
}

if (args.has('github')) {
  const uploadFiles = [];
  if (winAsset) {
    const local = typeof explicitAsset === 'string'
      ? path.resolve(ROOT, explicitAsset)
      : path.join(releaseDir, winAsset.fileName);
    if (fs.existsSync(local)) {
      uploadFiles.push(local);
      const blockmap = `${local}.blockmap`;
      if (fs.existsSync(blockmap)) uploadFiles.push(blockmap);
    }
  }
  // 上传顺序：版本化安装包+blockmap → latest.yml → latest.json（客户端指针最后切换）。
  if (winAsset) uploadFiles.push(ymlFile);
  uploadFiles.push(outFile);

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

  // 版本留存：只保留最近 N 个版本化安装包及其 blockmap；latest.* 固定资产不动。
  if (!args.has('no-prune') && process.exitCode !== 1) {
    try {
      const listing = JSON.parse(
        execFileSync('gh', ['release', 'view', ghTag, '--repo', ghRepo, '--json', 'assets'], {
          encoding: 'utf8',
        }),
      );
      const names = (listing.assets || []).map((asset) => asset.name);
      const pattern = /^Xingfuli404-(?:Setup|Portable)-(\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?)\.exe(?:\.blockmap)?$/;
      const byVersion = new Map();
      for (const name of names) {
        const match = pattern.exec(name);
        if (!match) continue;
        if (!byVersion.has(match[1])) byVersion.set(match[1], []);
        byVersion.get(match[1]).push(name);
      }
      const ordered = [...byVersion.keys()].sort((a, b) => compareVersions(b, a));
      const keepVersions = new Set(ordered.slice(0, keepCount));
      keepVersions.add(version); // 当前发布无论如何保留
      for (const [assetVersion, assetNames] of byVersion) {
        if (keepVersions.has(assetVersion)) continue;
        for (const name of assetNames) {
          console.log(`[publish-update] 清理旧资产：${name}`);
          execFileSync('gh', ['release', 'delete-asset', ghTag, name, '--yes', '--repo', ghRepo], {
            stdio: 'inherit',
          });
        }
      }
      console.log(`[publish-update] 版本留存：保留 ${[...keepVersions].join(', ')}`);
    } catch (error) {
      console.warn(`[publish-update] 清理旧资产跳过：${error && error.message ? error.message : error}`);
    }
  }

  process.exit(process.exitCode ?? 0);
}

console.log('[publish-update] 下一步：把 latest.json、latest.yml、安装包与 .blockmap 一起上传到下面这个地址的同一目录');
console.log(`               ${baseUrl || '（未提供 --base-url，清单里是相对路径）'}`);
