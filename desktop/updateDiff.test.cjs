'use strict';

/**
 * updateDiff 单测：不依赖 Electron，纯 Node 合成 old/new 安装包 + 本地 Range HTTP 服务。
 * 运行：node --test desktop/updateDiff.test.cjs
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const zlib = require('node:zlib');
const crypto = require('node:crypto');

const {
  planDifferentialUpdate,
  parseBlockmapBuffer,
  downloadDifferential,
  DiffUnavailableError,
} = require('./updateDiff.cjs');

const BLOCK = 16 * 1024;

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function checksum(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('base64');
}

function makeBlockmap(buffer) {
  const checksums = [];
  const sizes = [];
  for (let offset = 0; offset < buffer.length; offset += BLOCK) {
    const chunk = buffer.subarray(offset, Math.min(buffer.length, offset + BLOCK));
    checksums.push(checksum(chunk));
    sizes.push(chunk.length);
  }
  return {
    version: '2',
    files: [{ name: 'file', offset: 0, checksums, sizes }],
  };
}

function makeBlockmapFile(buffer) {
  return zlib.gzipSync(Buffer.from(JSON.stringify(makeBlockmap(buffer))));
}

function makeOldBuffer() {
  const buffer = crypto.randomBytes(BLOCK * 12);
  return buffer;
}

function makeNewBuffer(oldBuffer, { addLength = BLOCK * 2 } = {}) {
  // 前 4 个块保持、中间 1 个块改写、尾部追加新内容。
  const changed = Buffer.from(oldBuffer);
  changed.write('XINGFULI404-DIFF-TEST', 4 * BLOCK + 100, 'utf8');
  const appended = crypto.randomBytes(addLength);
  return Buffer.concat([changed, appended]);
}

function startStaticServer(rootDir, { supportRange = true } = {}) {
  const server = http.createServer((req, res) => {
    const name = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname).replace(/^\/+/, '');
    const filePath = path.join(rootDir, name);
    if (!filePath.startsWith(rootDir) || !fs.existsSync(filePath)) {
      res.writeHead(404);
      res.end();
      return;
    }
    const stat = fs.statSync(filePath);
    const range = supportRange ? req.headers.range : null;
    if (!range) {
      res.writeHead(200, { 'Content-Length': stat.size, 'Accept-Ranges': supportRange ? 'bytes' : 'none' });
      fs.createReadStream(filePath).pipe(res);
      return;
    }
    const match = /^bytes=(\d+)-(\d+)$/.exec(range);
    if (!match) {
      res.writeHead(416);
      res.end();
      return;
    }
    const start = Number(match[1]);
    const end = Number(match[2]);
    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${stat.size}`,
      'Content-Length': end - start + 1,
      'Accept-Ranges': 'bytes',
    });
    fs.createReadStream(filePath, { start, end }).pipe(res);
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

test('planDifferentialUpdate reuses unchanged blocks and merges gaps', () => {
  const oldBuffer = makeOldBuffer();
  const newBuffer = makeNewBuffer(oldBuffer);
  const oldMap = parseBlockmapBuffer(makeBlockmapFile(oldBuffer));
  const newMap = parseBlockmapBuffer(makeBlockmapFile(newBuffer));
  const plan = planDifferentialUpdate({
    oldBlockmap: oldMap,
    newBlockmap: newMap,
    oldSize: oldBuffer.length,
    newSize: newBuffer.length,
    mergeGapBytes: 0,
  });

  assert.equal(plan.totalBytes, newBuffer.length);
  assert.equal(plan.downloadBytes + plan.reuseBytes, newBuffer.length);
  assert.ok(plan.downloadBytes < newBuffer.length / 2, `download=${plan.downloadBytes}`);
  assert.ok(plan.reuseBytes >= oldBuffer.length - BLOCK * 2);
  assert.ok(plan.requestCount >= 1);
  assert.ok(plan.worthwhile);
});

test('planDifferentialUpdate marks tiny deltas as not worthwhile', () => {
  const oldBuffer = makeOldBuffer();
  const newBuffer = makeNewBuffer(oldBuffer);
  const oldMap = parseBlockmapBuffer(makeBlockmapFile(oldBuffer));
  const newMap = parseBlockmapBuffer(makeBlockmapFile(newBuffer));
  const plan = planDifferentialUpdate({
    oldBlockmap: oldMap,
    newBlockmap: newMap,
    oldSize: oldBuffer.length,
    newSize: newBuffer.length,
    maxDownloadRatio: 0.01,
  });
  assert.equal(plan.worthwhile, false);
});

test('downloadDifferential downloads only changed ranges and assembles exact file', async (t) => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'xfl-diff-'));
  t.after(() => fsp.rm(dir, { recursive: true, force: true }));

  const oldBuffer = makeOldBuffer();
  const newBuffer = makeNewBuffer(oldBuffer);
  const oldPath = path.join(dir, 'old.exe');
  const newPath = path.join(dir, 'new.exe');
  const outPath = path.join(dir, 'out.exe.part');
  const oldMapPath = path.join(dir, 'old.exe.blockmap');
  const newMapPath = path.join(dir, 'new.exe.blockmap');
  await fsp.writeFile(oldPath, oldBuffer);
  await fsp.writeFile(newPath, newBuffer);
  await fsp.writeFile(oldMapPath, makeBlockmapFile(oldBuffer));
  await fsp.writeFile(newMapPath, makeBlockmapFile(newBuffer));

  const { server, port } = await startStaticServer(dir);
  t.after(() => server.close());

  const progress = [];
  const result = await downloadDifferential({
    fetchImpl: fetch,
    newUrl: `http://127.0.0.1:${port}/new.exe`,
    blockmapCandidates: [`http://127.0.0.1:${port}/new.exe.blockmap`],
    oldFilePath: oldPath,
    oldBlockmapBuffer: await fsp.readFile(oldMapPath),
    outputPath: outPath,
    tempDir: dir,
    expectedSize: newBuffer.length,
    expectedSha256: sha256(newBuffer),
    onProgress: (received, total) => progress.push([received, total]),
    onPhase: () => {},
  });

  assert.equal(result.differential, true);
  assert.ok(result.receivedBytes < newBuffer.length / 2, `received=${result.receivedBytes}`);
  assert.equal(result.totalBytes, newBuffer.length);
  assert.deepEqual(await fsp.readFile(outPath), newBuffer);
  assert.ok(progress.length > 0);
  assert.equal(progress[progress.length - 1][0], result.downloadBytes);
  assert.equal(fs.readdirSync(dir).filter((name) => name.startsWith('diff-')).length, 0);
});

test('downloadDifferential falls back when server ignores Range', async (t) => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'xfl-diff-'));
  t.after(() => fsp.rm(dir, { recursive: true, force: true }));
  const oldBuffer = makeOldBuffer();
  const newBuffer = makeNewBuffer(oldBuffer);
  const oldPath = path.join(dir, 'old.exe');
  const newPath = path.join(dir, 'new.exe');
  await fsp.writeFile(oldPath, oldBuffer);
  await fsp.writeFile(newPath, newBuffer);
  await fsp.writeFile(path.join(dir, 'new.exe.blockmap'), makeBlockmapFile(newBuffer));

  const { server, port } = await startStaticServer(dir, { supportRange: false });
  t.after(() => server.close());

  await assert.rejects(
    downloadDifferential({
      fetchImpl: fetch,
      newUrl: `http://127.0.0.1:${port}/new.exe`,
      blockmapCandidates: [`http://127.0.0.1:${port}/new.exe.blockmap`],
      oldFilePath: oldPath,
      oldBlockmapBuffer: makeBlockmapFile(oldBuffer),
      outputPath: path.join(dir, 'out.part'),
      tempDir: dir,
      expectedSize: newBuffer.length,
      expectedSha256: sha256(newBuffer),
    }),
    (error) => error instanceof DiffUnavailableError && error.code === 'DIFF_RANGE_UNSUPPORTED',
  );
});

test('downloadDifferential rejects mismatched target hash', async (t) => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'xfl-diff-'));
  t.after(() => fsp.rm(dir, { recursive: true, force: true }));
  const oldBuffer = makeOldBuffer();
  const newBuffer = makeNewBuffer(oldBuffer);
  const oldPath = path.join(dir, 'old.exe');
  const newPath = path.join(dir, 'new.exe');
  await fsp.writeFile(oldPath, oldBuffer);
  await fsp.writeFile(newPath, newBuffer);
  await fsp.writeFile(path.join(dir, 'new.exe.blockmap'), makeBlockmapFile(newBuffer));

  const { server, port } = await startStaticServer(dir);
  t.after(() => server.close());

  await assert.rejects(
    downloadDifferential({
      fetchImpl: fetch,
      newUrl: `http://127.0.0.1:${port}/new.exe`,
      blockmapCandidates: [`http://127.0.0.1:${port}/new.exe.blockmap`],
      oldFilePath: oldPath,
      oldBlockmapBuffer: makeBlockmapFile(oldBuffer),
      outputPath: path.join(dir, 'out.part'),
      tempDir: dir,
      expectedSize: newBuffer.length,
      expectedSha256: '0'.repeat(64),
    }),
    (error) => error instanceof DiffUnavailableError && error.code === 'DIFF_OUTPUT_HASH',
  );
});
