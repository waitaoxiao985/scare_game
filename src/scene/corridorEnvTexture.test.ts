import assert from 'node:assert/strict';
import test from 'node:test';
import { buildCorridorEnvData } from './corridorEnvTexture';

const samplePixel = (data: Float32Array, width: number, x: number, y: number) => {
  const i = (y * width + x) * 4;
  return [data[i], data[i + 1], data[i + 2], data[i + 3]] as const;
};

test('buildCorridorEnvData produces a full RGBA equirectangular buffer', () => {
  const data = buildCorridorEnvData();
  assert.equal(data.length, 32 * 16 * 4);
  assert.equal(data.length % 4, 0);
  for (let i = 3; i < data.length; i += 4) {
    assert.equal(data[i], 1, 'alpha must be fully opaque');
  }
});

test('buildCorridorEnvData is brightest at the ceiling and darkest at the floor', () => {
  const width = 32;
  const height = 16;
  const data = buildCorridorEnvData({ width, height });

  const luminance = (y: number) => {
    const [r, g, b] = samplePixel(data, width, width / 2, y);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };

  const floor = luminance(0);
  const middle = luminance(height / 2);
  const ceiling = luminance(height - 1);

  assert.ok(ceiling > middle, 'ceiling bounce must exceed mid-wall bounce');
  assert.ok(middle > floor, 'mid-wall bounce must exceed the dark wet floor');
  assert.ok(floor > 0, 'floor must not be pure black');
});

test('buildCorridorEnvData stays in a sane HDR range', () => {
  const data = buildCorridorEnvData();
  let max = 0;
  for (let i = 0; i < data.length; i++) {
    if (i % 4 === 3) continue;
    assert.ok(Number.isFinite(data[i]), 'radiance must be finite');
    assert.ok(data[i] >= 0, 'radiance must be non-negative');
    max = Math.max(max, data[i]);
  }
  // Warm lamp band is the hottest part; it should be HDR but not blown out.
  assert.ok(max > 1, 'warm ceiling lamps should reach HDR range');
  assert.ok(max < 6, 'radiance must stay within a plausible exposure range');
});

test('buildCorridorEnvData is horizontally uniform (no seams when wrapped)', () => {
  const width = 32;
  const height = 16;
  const data = buildCorridorEnvData({ width, height });
  for (let y = 0; y < height; y++) {
    const left = samplePixel(data, width, 0, y);
    const right = samplePixel(data, width, width - 1, y);
    assert.deepEqual(left, right, `row ${y} must wrap seamlessly`);
  }
});

test('buildCorridorEnvData respects custom dimensions', () => {
  const data = buildCorridorEnvData({ width: 64, height: 32 });
  assert.equal(data.length, 64 * 32 * 4);
});
