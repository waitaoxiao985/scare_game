'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  compareVersions,
  isNewer,
  requiresMandatoryUpdate,
  parseManifest,
  safeFileName,
} = require('./updateManifest.cjs');

test('compareVersions 处理补零、v 前缀与多位小版本', () => {
  assert.equal(compareVersions('2.7.0', '2.6.0'), 1);
  assert.equal(compareVersions('v2.6.0', '2.6.0'), 0);
  assert.equal(compareVersions('2.10.0', '2.9.9'), 1);
  assert.equal(compareVersions('2.6', '2.6.0'), 0);
  assert.equal(compareVersions('2.5.9', '2.6.0'), -1);
  assert.equal(isNewer('2.6.0', '2.6.0'), false);
});

test('requiresMandatoryUpdate 兼容 mandatory 与 minVersion', () => {
  assert.equal(requiresMandatoryUpdate({ mandatory: true }, '2.0.0'), true);
  assert.equal(requiresMandatoryUpdate({ mandatory: false, minVersion: '2.12.0' }, '2.11.0'), true);
  assert.equal(requiresMandatoryUpdate({ mandatory: false, minVersion: '2.12.0' }, '2.12.0'), false);
  assert.equal(requiresMandatoryUpdate({ mandatory: false, minVersion: 'v2.12.0' }, '2.13.0'), false);
  assert.equal(requiresMandatoryUpdate({ mandatory: false, minVersion: '' }, '1.0.0'), false);
  assert.equal(requiresMandatoryUpdate(null, '1.0.0'), false);
});

test('parseManifest 解析扁平清单并用清单地址解析相对路径', () => {
  const manifest = parseManifest(
    { version: '2.7.0', url: 'Xingfuli404-Portable-2.7.0.exe', size: 10, sha256: 'AB' },
    { manifestUrl: 'https://cdn.example.com/game/latest.json', platform: 'win32', arch: 'x64' },
  );
  assert.ok(manifest);
  assert.equal(manifest.version, '2.7.0');
  assert.equal(manifest.asset.url, 'https://cdn.example.com/game/Xingfuli404-Portable-2.7.0.exe');
  assert.equal(manifest.asset.sha256, 'ab');
  assert.equal(manifest.asset.fileName, 'Xingfuli404-Portable-2.7.0.exe');
});

test('parseManifest 优先选中平台 + 架构的条目', () => {
  const manifest = parseManifest(
    {
      version: '2.7.0',
      platforms: {
        win32: { url: 'https://a.example.com/portable.exe', kind: 'portable' },
        'win32-x64': { url: 'https://a.example.com/portable-x64.exe', kind: 'portable' },
      },
    },
    { platform: 'win32', arch: 'x64' },
  );
  assert.equal(manifest.asset.url, 'https://a.example.com/portable-x64.exe');
});

test('parseManifest 拒绝非法版本号与非 http(s) 协议', () => {
  assert.equal(parseManifest({ version: 'latest', url: 'https://a/b.exe' }), null);
  assert.equal(parseManifest({ version: '2.7.0', url: 'file:///C:/b.exe' }), null);
  assert.equal(parseManifest({ version: '2.7.0', url: 'javascript:alert(1)' }), null);
  assert.equal(parseManifest({ version: '2.7.0' }), null);
});

test('parseManifest 归一化更新说明与强制更新标记', () => {
  const manifest = parseManifest(
    {
      version: '2.7.0',
      notes: ['修复甲', '', '修复乙'],
      mandatory: true,
      platforms: { win32: { url: 'https://a.example.com/b.exe', kind: 'installer' } },
    },
    { platform: 'win32', arch: 'x64' },
  );
  assert.equal(manifest.notes, '修复甲\n修复乙');
  assert.equal(manifest.mandatory, true);
  assert.equal(manifest.asset.kind, 'installer');
});

test('safeFileName 去掉目录穿越字符', () => {
  assert.equal(safeFileName('../../evil.exe'), 'evil.exe');
  assert.equal(safeFileName('幸福里404.exe'), '幸福里404.exe');
});

test('parseManifest 解析 blockmap 与上一版本回滚信息', () => {
  const manifest = parseManifest(
    {
      version: '2.13.0',
      previous: {
        version: '2.12.1',
        url: 'Xingfuli404-Setup-2.12.1.exe',
        size: 123,
        sha256: 'AABB',
      },
      platforms: {
        win32: {
          url: 'Xingfuli404-Setup-2.13.0.exe',
          size: 456,
          sha256: 'CCDD',
          blockmapUrl: 'Xingfuli404-Setup-2.13.0.exe.blockmap',
          blockmapMirrors: ['https://mirror.example.com/Xingfuli404-Setup-2.13.0.exe.blockmap'],
          blockmapSize: 789,
        },
      },
    },
    { manifestUrl: 'https://cdn.example.com/game/latest.json', platform: 'win32', arch: 'x64' },
  );
  assert.ok(manifest);
  assert.equal(
    manifest.asset.blockmapUrl,
    'https://cdn.example.com/game/Xingfuli404-Setup-2.13.0.exe.blockmap',
  );
  assert.deepEqual(manifest.asset.blockmapMirrors, [
    'https://mirror.example.com/Xingfuli404-Setup-2.13.0.exe.blockmap',
  ]);
  assert.equal(manifest.asset.blockmapSize, 789);
  assert.equal(manifest.previous.version, '2.12.1');
  assert.equal(
    manifest.previous.url,
    'https://cdn.example.com/game/Xingfuli404-Setup-2.12.1.exe',
  );
  assert.equal(manifest.previous.sha256, 'aabb');
});

test('parseManifest 忽略缺失或非法的 previous', () => {
  const base = {
    version: '2.13.0',
    platforms: { win32: { url: 'https://a.example.com/b.exe' } },
  };
  assert.equal(parseManifest(base, { platform: 'win32' }).previous, null);
  assert.equal(
    parseManifest({ ...base, previous: { version: '2.12.1', url: 'file:///bad.exe' } }, { platform: 'win32' })
      .previous,
    null,
  );
});

test('parseManifest 解析镜像并去重 / 过滤非法协议', () => {
  const manifest = parseManifest(
    {
      version: '2.7.0',
      platforms: {
        win32: {
          url: 'https://a.example.com/b.exe',
          mirrors: [
            'https://mirror.example.com/b.exe',
            'ftp://bad.example.com/b.exe',
            'https://a.example.com/b.exe',
          ],
        },
      },
    },
    { platform: 'win32', arch: 'x64' },
  );
  assert.deepEqual(manifest.asset.mirrors, ['https://mirror.example.com/b.exe']);
});
