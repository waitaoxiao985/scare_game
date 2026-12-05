'use strict';

/**
 * 差量更新（blockmap 差分下载）核心。
 *
 * 发布侧 electron-builder 为 NSIS 安装包生成 `<Setup>.exe.blockmap`（gzip JSON v2）：
 *   { version: "2", files: [{ name, offset, checksums: [base64...], sizes: [n...] }] }
 * 每个 checksum 是 BLAKE2b-18（base64），由 electron-builder 生成；客户端不需要重新实现
 * Rabin/Blake2b，只把旧块映射表和新块表做比对，复用旧安装包中内容相同的块，其余区间用
 * HTTP Range 下载。
 *
 * 设计取舍：
 * - 不引入 electron-updater：保留阶段 A 的后台浮条、取消、缓存复用、失败回拉与中文路径处理，
 *   避免同时存在两套更新状态机；协议仍与 electron-updater 的 blockmap 兼容（latest.yml 也照常发布）。
 * - 旧安装包基线来自上次更新下载的安装包 + 同名 .blockmap（保存在 updates/ 下）。首次更新没有
 *   基线时自动退化为全量下载；安装成功后保留本次安装包作为下一次差分的基线。
 * - 旧块校验不重新计算哈希，仅信任旧 blockmap 的 checksum；最终产物仍按清单 sha256 全量校验，
 *   因此旧文件被篡改/损坏最多导致校验失败并回退全量，不会写入错误文件。
 */

const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const zlib = require('node:zlib');
const crypto = require('node:crypto');

const BLOCKMAP_VERSION = '2';
const DEFAULT_MERGE_GAP_BYTES = 64 * 1024;
const DEFAULT_MAX_DOWNLOAD_RATIO = 0.92;
const COPY_CHUNK_BYTES = 1024 * 1024;

class DiffUnavailableError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'DiffUnavailableError';
    this.code = code || 'DIFF_UNAVAILABLE';
  }
}

function decodeBlockmapBuffer(buffer) {
  if (!buffer || buffer.length === 0) {
    throw new DiffUnavailableError('差分清单为空', 'DIFF_BLOCKMAP_EMPTY');
  }
  let jsonText;
  // electron-builder 的独立 .blockmap 是 gzip；兼容未压缩 JSON（便于测试/第三方发布）。
  try {
    jsonText = zlib.gunzipSync(buffer).toString('utf8');
  } catch {
    jsonText = Buffer.from(buffer).toString('utf8');
  }
  let data;
  try {
    data = JSON.parse(jsonText.replace(/^\uFEFF/, ''));
  } catch {
    throw new DiffUnavailableError('差分清单不是合法 JSON', 'DIFF_BLOCKMAP_INVALID');
  }
  return parseBlockmapJson(data);
}

function parseBlockmapJson(data) {
  if (!data || typeof data !== 'object' || String(data.version) !== BLOCKMAP_VERSION) {
    throw new DiffUnavailableError(`不支持的差分清单版本：${data && data.version}`, 'DIFF_BLOCKMAP_VERSION');
  }
  const files = Array.isArray(data.files) ? data.files : [];
  if (files.length !== 1) {
    throw new DiffUnavailableError(`差分清单应只包含 1 个文件，实际 ${files.length} 个`, 'DIFF_BLOCKMAP_FILES');
  }
  const file = files[0] || {};
  const checksums = Array.isArray(file.checksums) ? file.checksums : [];
  const sizes = Array.isArray(file.sizes) ? file.sizes : [];
  if (checksums.length === 0 || checksums.length !== sizes.length) {
    throw new DiffUnavailableError('差分清单的块校验/大小数量不一致', 'DIFF_BLOCKMAP_BLOCKS');
  }
  const baseOffset = Number.isFinite(Number(file.offset)) ? Number(file.offset) : 0;
  let offset = baseOffset;
  const blocks = new Array(checksums.length);
  for (let index = 0; index < checksums.length; index += 1) {
    const size = Number(sizes[index]);
    if (!Number.isSafeInteger(size) || size <= 0) {
      throw new DiffUnavailableError(`差分块 #${index} 大小非法`, 'DIFF_BLOCKMAP_BLOCKS');
    }
    blocks[index] = {
      checksum: String(checksums[index]),
      size,
      offset,
    };
    offset += size;
  }
  return {
    size: offset - baseOffset,
    offset: baseOffset,
    blocks,
  };
}

/** 旧文件按块表建立 checksum → {offset,size} 索引（重复块保留第一次出现，足够复用）。 */
function buildBlockIndex(blockmap) {
  const index = new Map();
  for (const block of blockmap.blocks) {
    if (!index.has(block.checksum)) index.set(block.checksum, block);
  }
  return index;
}

function mergeSegments(segments, mergeGapBytes) {
  const merged = [];
  for (const segment of segments) {
    const previous = merged[merged.length - 1];
    if (
      previous &&
      previous.kind === segment.kind &&
      previous.newOffset + previous.size === segment.newOffset
    ) {
      if (segment.kind === 'download') {
        previous.size += segment.size;
        continue;
      }
      if (previous.oldOffset + previous.size === segment.oldOffset) {
        previous.size += segment.size;
        continue;
      }
    }
    merged.push({ ...segment });
  }

  // 两个下载区间之间只隔一小段可复用数据时，把这段也下载，减少 Range 请求数。
  if (!(mergeGapBytes > 0)) return merged;
  let changed = true;
  while (changed) {
    changed = false;
    for (let index = 1; index + 1 < merged.length; index += 1) {
      const copy = merged[index];
      if (copy.kind !== 'copy' || copy.size > mergeGapBytes) continue;
      const before = merged[index - 1];
      const after = merged[index + 1];
      if (before.kind !== 'download' || after.kind !== 'download') continue;
      before.size += copy.size + after.size;
      merged.splice(index, 2);
      changed = true;
      break;
    }
  }
  return merged;
}

/**
 * 生成新安装包的分段计划。
 * 返回 segments 按新文件顺序排列：copy 从旧文件读，download 走 Range 下载。
 */
function planDifferentialUpdate({
  oldBlockmap,
  newBlockmap,
  oldSize,
  newSize,
  mergeGapBytes = DEFAULT_MERGE_GAP_BYTES,
  maxDownloadRatio = DEFAULT_MAX_DOWNLOAD_RATIO,
} = {}) {
  if (!oldBlockmap || !newBlockmap) {
    throw new DiffUnavailableError('缺少旧/新差分清单', 'DIFF_BLOCKMAP_MISSING');
  }
  if (Number.isFinite(oldSize) && oldSize !== oldBlockmap.size) {
    throw new DiffUnavailableError('本机基线安装包大小与差分清单不一致', 'DIFF_BASELINE_SIZE');
  }
  if (Number.isFinite(newSize) && newSize !== newBlockmap.size) {
    throw new DiffUnavailableError('新安装包大小与差分清单不一致', 'DIFF_TARGET_SIZE');
  }

  const index = buildBlockIndex(oldBlockmap);
  const rawSegments = [];
  for (const block of newBlockmap.blocks) {
    const match = index.get(block.checksum);
    if (match && match.size === block.size) {
      rawSegments.push({
        kind: 'copy',
        newOffset: block.offset,
        size: block.size,
        oldOffset: match.offset,
      });
    } else {
      rawSegments.push({
        kind: 'download',
        newOffset: block.offset,
        size: block.size,
      });
    }
  }

  const segments = mergeSegments(rawSegments, mergeGapBytes);
  let downloadBytes = 0;
  let reuseBytes = 0;
  let requestCount = 0;
  for (const segment of segments) {
    if (segment.kind === 'copy') reuseBytes += segment.size;
    else {
      downloadBytes += segment.size;
      requestCount += 1;
    }
  }
  const totalBytes = newBlockmap.size;
  const downloadRatio = totalBytes > 0 ? downloadBytes / totalBytes : 1;
  return {
    segments,
    totalBytes,
    downloadBytes,
    reuseBytes,
    requestCount,
    downloadRatio,
    worthwhile: downloadBytes > 0 && downloadRatio <= maxDownloadRatio,
  };
}

function isAbortError(error) {
  return Boolean(error && (error.name === 'AbortError' || error.code === 'ABORT_ERR'));
}

function throwIfAborted(signal) {
  if (signal && signal.aborted) {
    const error = new Error('下载已取消');
    error.name = 'AbortError';
    throw error;
  }
}

async function fetchBuffer(fetchImpl, url, { signal, headers, maxBytes = 32 * 1024 * 1024 } = {}) {
  const response = await fetchImpl(url, {
    cache: 'no-store',
    headers: { 'Cache-Control': 'no-cache', Pragma: 'no-cache', ...(headers || {}) },
    signal,
  });
  if (!response.ok) {
    throw new DiffUnavailableError(`差分清单请求失败（HTTP ${response.status}）`, 'DIFF_BLOCKMAP_HTTP');
  }
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length > maxBytes) {
    throw new DiffUnavailableError('差分清单体积异常', 'DIFF_BLOCKMAP_TOO_LARGE');
  }
  return buffer;
}

async function fetchBlockmap(fetchImpl, candidates, { signal, maxBytes } = {}) {
  let lastError = null;
  const list = (Array.isArray(candidates) ? candidates : [candidates]).filter(Boolean);
  for (const url of list) {
    try {
      const buffer = await fetchBuffer(fetchImpl, url, { signal, maxBytes });
      return { buffer, blockmap: parseBlockmapBuffer(buffer) };
    } catch (error) {
      if (isAbortError(error)) throw error;
      lastError = error;
    }
  }
  throw lastError || new DiffUnavailableError('没有可用的差分清单地址', 'DIFF_BLOCKMAP_MISSING');
}

// 兼容命名
const parseBlockmapBuffer = decodeBlockmapBuffer;

async function writeChunk(fileHandle, buffer, position) {
  let written = 0;
  while (written < buffer.length) {
    const { bytesWritten } = await fileHandle.write(
      buffer,
      written,
      buffer.length - written,
      position + written,
    );
    if (!bytesWritten) {
      throw new DiffUnavailableError('写入差量文件失败（磁盘空间不足？）', 'DIFF_WRITE');
    }
    written += bytesWritten;
  }
}

async function copyRange(oldHandle, outHandle, oldOffset, newOffset, size, hash, signal) {
  let copied = 0;
  const buffer = Buffer.allocUnsafe(Math.min(COPY_CHUNK_BYTES, size));
  while (copied < size) {
    throwIfAborted(signal);
    const length = Math.min(buffer.length, size - copied);
    const { bytesRead } = await oldHandle.read(buffer, 0, length, oldOffset + copied);
    if (bytesRead !== length) {
      throw new DiffUnavailableError('读取本机基线安装包失败（文件被截断？）', 'DIFF_OLD_READ');
    }
    hash.update(buffer.subarray(0, length));
    await writeChunk(outHandle, buffer.subarray(0, length), newOffset + copied);
    copied += length;
  }
}

async function downloadRange(fetchImpl, url, partFile, segment, { signal, onProgress, receivedBefore, totalDownload }) {
  const rangeStart = segment.newOffset;
  const rangeEnd = segment.newOffset + segment.size - 1;
  const response = await fetchImpl(url, {
    cache: 'no-store',
    headers: {
      Range: `bytes=${rangeStart}-${rangeEnd}`,
      'Cache-Control': 'no-cache',
      Pragma: 'no-cache',
    },
    signal,
  });
  if (response.status !== 206) {
    throw new DiffUnavailableError(
      `服务器不支持 Range 分段下载（HTTP ${response.status}）`,
      'DIFF_RANGE_UNSUPPORTED',
    );
  }
  const contentRange = response.headers.get('content-range') || '';
  const match = contentRange.match(/^bytes\s+(\d+)-(\d+)\/\d+$/i);
  if (match && (Number(match[1]) !== rangeStart || Number(match[2]) !== rangeEnd)) {
    throw new DiffUnavailableError('服务器返回的分段区间与请求不一致', 'DIFF_RANGE_MISMATCH');
  }
  if (!response.body) {
    throw new DiffUnavailableError('差分响应流为空', 'DIFF_RANGE_EMPTY');
  }

  const handle = await fsp.open(partFile, 'w');
  let received = 0;
  try {
    for await (const chunk of response.body) {
      throwIfAborted(signal);
      const buffer = Buffer.from(chunk);
      received += buffer.length;
      if (received > segment.size) {
        throw new DiffUnavailableError('服务器返回的分段数据超过请求长度', 'DIFF_RANGE_OVERFLOW');
      }
      let written = 0;
      while (written < buffer.length) {
        const { bytesWritten } = await handle.write(buffer, written);
        if (!bytesWritten) {
          throw new DiffUnavailableError('写入差分分段缓存失败', 'DIFF_WRITE');
        }
        written += bytesWritten;
      }
      if (typeof onProgress === 'function') {
        onProgress(receivedBefore + received, totalDownload);
      }
    }
  } finally {
    await handle.close();
  }
  if (received !== segment.size) {
    throw new DiffUnavailableError(
      `分段下载长度不一致（期望 ${segment.size}，实际 ${received}）`,
      'DIFF_RANGE_LENGTH',
    );
  }
  return received;
}

/**
 * 差分下载并拼装到 `outputPath`（先写 .part，由调用方校验 sha256 后改名）。
 * 失败时抛出 DiffUnavailableError，调用方应清理临时文件并回退全量下载。
 */
async function downloadDifferential({
  fetchImpl,
  newUrl,
  blockmapCandidates,
  oldFilePath,
  oldBlockmapBuffer,
  newBlockmapBuffer,
  outputPath,
  tempDir,
  signal,
  onProgress,
  onPhase,
  expectedSha256,
  expectedSize,
  mergeGapBytes,
  maxDownloadRatio,
  logger,
} = {}) {
  if (typeof fetchImpl !== 'function') throw new Error('downloadDifferential 需要 fetchImpl');
  if (!newUrl) throw new DiffUnavailableError('缺少安装包下载地址', 'DIFF_URL');
  if (!oldFilePath || !fs.existsSync(oldFilePath)) {
    throw new DiffUnavailableError('没有可用的上一版安装包基线', 'DIFF_NO_BASELINE');
  }
  if (!oldBlockmapBuffer) {
    throw new DiffUnavailableError('没有可用的上一版 blockmap 基线', 'DIFF_NO_BASELINE_MAP');
  }

  const oldStat = await fsp.stat(oldFilePath);
  const oldBlockmap = parseBlockmapBuffer(oldBlockmapBuffer);
  if (oldStat.size !== oldBlockmap.size) {
    throw new DiffUnavailableError('本机基线安装包与 blockmap 大小不一致', 'DIFF_BASELINE_SIZE');
  }

  if (typeof onPhase === 'function') onPhase('blockmap');
  let effectiveBlockmapBuffer = newBlockmapBuffer;
  let newBlockmap;
  if (effectiveBlockmapBuffer) {
    newBlockmap = parseBlockmapBuffer(effectiveBlockmapBuffer);
  } else {
    const fetched = await fetchBlockmap(fetchImpl, blockmapCandidates, { signal });
    newBlockmap = fetched.blockmap;
    effectiveBlockmapBuffer = fetched.buffer;
  }
  if (Number.isFinite(expectedSize) && newBlockmap.size !== expectedSize) {
    throw new DiffUnavailableError('新安装包大小与 blockmap 不一致', 'DIFF_TARGET_SIZE');
  }

  const plan = planDifferentialUpdate({
    oldBlockmap,
    newBlockmap,
    oldSize: oldStat.size,
    newSize: expectedSize || newBlockmap.size,
    mergeGapBytes,
    maxDownloadRatio,
  });
  if (!plan.worthwhile) {
    const percent = Math.round(plan.downloadRatio * 100);
    throw new DiffUnavailableError(`差分收益不足（需下载 ${percent}%），改用全量下载`, 'DIFF_NOT_WORTHWHILE');
  }

  const downloadSegments = plan.segments.filter((segment) => segment.kind === 'download');
  const segmentDir = path.join(tempDir, `diff-${Date.now()}-${process.pid}`);
  await fsp.mkdir(segmentDir, { recursive: true });
  const partFiles = new Map();
  let received = 0;

  try {
    for (let index = 0; index < downloadSegments.length; index += 1) {
      throwIfAborted(signal);
      const segment = downloadSegments[index];
      const partFile = path.join(segmentDir, `seg-${index}`);
      partFiles.set(segment, partFile);
      const before = received;
      received += await downloadRange(fetchImpl, newUrl, partFile, segment, {
        signal,
        receivedBefore: before,
        totalDownload: plan.downloadBytes,
        onProgress,
      });
    }

    throwIfAborted(signal);
    if (typeof onPhase === 'function') onPhase('assemble');
    const oldHandle = await fsp.open(oldFilePath, 'r');
    const outHandle = await fsp.open(outputPath, 'w');
    const hash = crypto.createHash('sha256');
    try {
      for (const segment of plan.segments) {
        throwIfAborted(signal);
        if (segment.kind === 'copy') {
          await copyRange(
            oldHandle,
            outHandle,
            segment.oldOffset,
            segment.newOffset,
            segment.size,
            hash,
            signal,
          );
        } else {
          const partFile = partFiles.get(segment);
          const partHandle = await fsp.open(partFile, 'r');
          try {
            const buffer = Buffer.allocUnsafe(COPY_CHUNK_BYTES);
            let offset = 0;
            while (offset < segment.size) {
              throwIfAborted(signal);
              const length = Math.min(buffer.length, segment.size - offset);
              const { bytesRead } = await partHandle.read(buffer, 0, length, offset);
              if (bytesRead !== length) {
                throw new DiffUnavailableError('读取差分分段缓存失败', 'DIFF_PART_READ');
              }
              hash.update(buffer.subarray(0, length));
              await writeChunk(outHandle, buffer.subarray(0, length), segment.newOffset + offset);
              offset += length;
            }
          } finally {
            await partHandle.close();
          }
        }
      }
      await outHandle.sync();
      const outStat = await outHandle.stat();
      if (outStat.size !== plan.totalBytes) {
        throw new DiffUnavailableError('差量拼装结果大小不正确', 'DIFF_OUTPUT_SIZE');
      }
    } finally {
      await outHandle.close();
      await oldHandle.close();
    }

    const digest = hash.digest('hex');
    if (expectedSha256 && digest !== expectedSha256) {
      throw new DiffUnavailableError('差量拼装结果校验失败', 'DIFF_OUTPUT_HASH');
    }
    return {
      differential: true,
      receivedBytes: received,
      totalBytes: plan.totalBytes,
      downloadBytes: plan.downloadBytes,
      reuseBytes: plan.reuseBytes,
      requestCount: plan.requestCount,
      downloadRatio: plan.downloadRatio,
      digest,
      blockmapBuffer: effectiveBlockmapBuffer,
    };
  } finally {
    await fsp.rm(segmentDir, { recursive: true, force: true }).catch(() => {});
    if (typeof logger === 'function') {
      logger(
        `[diff] segments=${plan.segments.length} requests=${plan.requestCount} ` +
          `reuse=${plan.reuseBytes} download=${plan.downloadBytes} total=${plan.totalBytes}`,
      );
    }
  }
}

module.exports = {
  DiffUnavailableError,
  parseBlockmapBuffer,
  parseBlockmapJson,
  buildBlockIndex,
  planDifferentialUpdate,
  downloadDifferential,
  DEFAULT_MERGE_GAP_BYTES,
  DEFAULT_MAX_DOWNLOAD_RATIO,
};
