'use strict';

/**
 * 更新清单的纯函数解析层 —— 不依赖 Electron / fs，方便 node --test 直接跑。
 *
 * latest.json 约定（同时兼容单平台扁平写法）：
 * {
 *   "version": "2.7.0",
 *   "notes": "1. 修复七楼电表跳闸卡死\n2. 新增……",
 *   "pubDate": "2026-12-10T12:00:00Z",
 *   "mandatory": false,
 *   "platforms": {
 *     "win32": { "url": "Xingfuli404-Portable-2.7.0.exe", "size": 12345, "sha256": "…" }
 *   }
 * }
 */

function normalizeVersion(value) {
  const text = String(value == null ? '' : value).trim();
  if (!text) return '';
  return text.replace(/^[vV]/, '').split(/[+\-\s]/)[0];
}

function parseVersionTuple(value) {
  const core = normalizeVersion(value);
  const parts = core.split('.');
  return [0, 1, 2].map((index) => {
    const parsed = Number.parseInt(parts[index], 10);
    return Number.isFinite(parsed) ? parsed : 0;
  });
}

/** -1 / 0 / 1；非语义化版本按 0.0.0 处理，不会抛错。 */
function compareVersions(a, b) {
  const left = parseVersionTuple(a);
  const right = parseVersionTuple(b);
  for (let i = 0; i < 3; i += 1) {
    if (left[i] !== right[i]) return left[i] > right[i] ? 1 : -1;
  }
  return 0;
}

function isNewer(candidate, current) {
  return compareVersions(candidate, current) > 0;
}

/**
 * 是否必须更新：清单显式 mandatory，或当前版本低于清单要求的最低版本。
 * 强制态下渲染层会禁用 Esc / 点遮罩 / 右上角关闭等所有退出路径。
 */
function requiresMandatoryUpdate(manifest, currentVersion) {
  if (!manifest || typeof manifest !== 'object') return false;
  if (manifest.mandatory === true) return true;
  const minVersion = normalizeVersion(manifest.minVersion);
  if (!minVersion) return false;
  return compareVersions(currentVersion, minVersion) < 0;
}

function safeFileName(value) {
  const text = String(value || '').split(/[\\/]/).pop() || '';
  return text.replace(/[^\w.\-\u4e00-\u9fa5]/g, '_').slice(0, 120);
}

function isHttpUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function fileNameFromUrl(url) {
  try {
    const base = url.pathname.split('/').filter(Boolean).pop() || '';
    return decodeURIComponent(base);
  } catch {
    return '';
  }
}

/**
 * @param {unknown} raw 远程清单 JSON
 * @param {{ manifestUrl?: string, platform?: string, arch?: string }} [options]
 * @returns {null | { version: string, notes: string, pubDate: string, mandatory: boolean, minVersion: string, asset: { url: string, size: number, sha256: string, fileName: string } }}
 */
function parseManifest(raw, options = {}) {
  const { manifestUrl = '', platform = process.platform, arch = process.arch } = options;
  if (!raw || typeof raw !== 'object') return null;

  const version = normalizeVersion(raw.version);
  if (!/^\d+\.\d+/.test(version)) return null;

  const table = raw.platforms && typeof raw.platforms === 'object' ? raw.platforms : null;
  let asset = null;
  if (table) {
    const candidates = [`${platform}-${arch}`, platform];
    for (const key of candidates) {
      if (table[key] && typeof table[key] === 'object') {
        asset = table[key];
        break;
      }
    }
    if (!asset) {
      const fallbackKey = Object.keys(table).find((key) => key.split('-')[0] === platform);
      if (fallbackKey) asset = table[fallbackKey];
    }
  }
  if (!asset && (raw.url || raw.downloadUrl)) {
    asset = { url: raw.url || raw.downloadUrl, size: raw.size, sha256: raw.sha256, fileName: raw.fileName };
  }
  if (!asset || typeof asset.url !== 'string' || !asset.url.trim()) return null;

  let resolved;
  try {
    resolved = manifestUrl ? new URL(asset.url, manifestUrl) : new URL(asset.url);
  } catch {
    return null;
  }
  if (resolved.protocol !== 'https:' && resolved.protocol !== 'http:') return null;

  const notes = Array.isArray(raw.notes)
    ? raw.notes
        .filter((line) => typeof line === 'string' && line.trim())
        .join('\n')
    : typeof raw.notes === 'string'
      ? raw.notes
      : '';

  const size = Number(asset.size);
  const mainUrl = resolved.toString();
  const mirrors = resolveUrlList(asset.mirrors, manifestUrl || mainUrl, mainUrl).filter(
    (value) => value !== mainUrl,
  );
  const blockmapRaw = asset.blockmapUrl || asset.blockmap;
  const blockmapUrl = resolveHttpUrl(blockmapRaw, manifestUrl || mainUrl);
  const blockmapMirrors = resolveUrlList(asset.blockmapMirrors, manifestUrl || mainUrl, mainUrl).filter(
    (value) => value !== blockmapUrl,
  );

  return {
    version,
    notes,
    pubDate: typeof raw.pubDate === 'string' ? raw.pubDate : '',
    mandatory: raw.mandatory === true || raw.force === true,
    minVersion: normalizeVersion(raw.minVersion),
    releaseUrl: isHttpUrl(raw.releaseUrl) ? raw.releaseUrl : '',
    previous: parsePrevious(raw.previous, manifestUrl || mainUrl),
    asset: {
      url: mainUrl,
      mirrors,
      size: Number.isFinite(size) && size > 0 ? size : 0,
      sha256: typeof asset.sha256 === 'string' ? asset.sha256.trim().toLowerCase() : '',
      fileName: safeFileName(asset.fileName || fileNameFromUrl(resolved) || `xingfuli404-${version}.update`),
      kind: asset.kind === 'installer' || asset.kind === 'portable' ? asset.kind : '',
      blockmapUrl,
      blockmapMirrors,
      blockmapSize: positiveNumber(asset.blockmapSize || asset.blockMapSize),
    },
  };
}

function positiveNumber(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function resolveHttpUrl(value, base) {
  if (typeof value !== 'string' || !value.trim()) return '';
  try {
    const parsed = new URL(value, base);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : '';
  } catch {
    return '';
  }
}

function resolveUrlList(value, base, mainUrl) {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => resolveHttpUrl(String(item), base))
    .filter((item) => Boolean(item) && item !== mainUrl);
}

/**
 * 上一版本信息用于回滚：发布脚本会从上一个 latest.json 摘出版本化安装包地址/sha256。
 * 老客户端会忽略该字段。
 */
function parsePrevious(value, base) {
  if (!value || typeof value !== 'object') return null;
  const version = normalizeVersion(value.version);
  const url = resolveHttpUrl(value.url || value.downloadUrl, base);
  if (!version || !url) return null;
  const blockmapUrl = resolveHttpUrl(value.blockmapUrl || value.blockmap, base);
  return {
    version,
    url,
    mirrors: resolveUrlList(value.mirrors, base, url),
    size: positiveNumber(value.size),
    sha256: typeof value.sha256 === 'string' ? value.sha256.trim().toLowerCase() : '',
    fileName: safeFileName(value.fileName || fileNameFromUrl(new URL(url)) || `xingfuli404-${version}.exe`),
    blockmapUrl,
    blockmapMirrors: resolveUrlList(value.blockmapMirrors, base, blockmapUrl || url).filter(
      (item) => item !== blockmapUrl,
    ),
  };
}

function formatBytes(bytes) {
  const value = Number(bytes);
  if (!Number.isFinite(value) || value <= 0) return '0 MB';
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(0)} KB`;
  return `${(value / 1024 / 1024).toFixed(1)} MB`;
}

module.exports = {
  normalizeVersion,
  compareVersions,
  isNewer,
  requiresMandatoryUpdate,
  parseManifest,
  formatBytes,
  safeFileName,
};
