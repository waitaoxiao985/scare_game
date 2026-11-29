import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeThemeFogScale,
  FLOOR_THEMES,
  getFloorTheme,
  MAX_FLOOR,
} from '../scene/floorTheme';

test('FLOOR_THEMES covers exactly 1..7 with unique names and only 7F opens the sky', () => {
  assert.equal(FLOOR_THEMES.length, MAX_FLOOR);
  FLOOR_THEMES.forEach((theme, idx) => {
    assert.equal(theme.floor, idx + 1);
    assert.ok(theme.name.length > 0);
    assert.ok(theme.tagline.length > 0);
  });

  const names = new Set(FLOOR_THEMES.map((t) => t.name));
  assert.equal(names.size, FLOOR_THEMES.length, '每层主题名必须唯一');

  const skyFloors = FLOOR_THEMES.filter((t) => t.openSky).map((t) => t.floor);
  assert.deepEqual(skyFloors, [7], '只有 7F 天台掀掉天花板');

  // 雨幕只在 openSky 楼层启用
  for (const theme of FLOOR_THEMES) {
    if (!theme.openSky) assert.equal(theme.rainIntensity, 0);
  }
});

test('getFloorTheme clamps out-of-range and non-finite floor numbers', () => {
  assert.equal(getFloorTheme(1).floor, 1);
  assert.equal(getFloorTheme(7).floor, 7);
  assert.equal(getFloorTheme(0).floor, 1);
  assert.equal(getFloorTheme(-12).floor, 1);
  assert.equal(getFloorTheme(99).floor, MAX_FLOOR);
  assert.equal(getFloorTheme(Number.NaN).floor, 1);
  assert.equal(getFloorTheme(Number.POSITIVE_INFINITY).floor, 1);
  // 小数四舍五入
  assert.equal(getFloorTheme(3.6).floor, 4);
});

test('3F 断电层是全楼最暗的一层，7F 天台雾最稀薄', () => {
  const darkest = FLOOR_THEMES.reduce((a, b) => (b.lampIntensity < a.lampIntensity ? b : a));
  assert.equal(darkest.floor, 3);

  const rooftop = getFloorTheme(7);
  const heaviest = Math.max(...FLOOR_THEMES.map((t) => t.fogScale));
  assert.ok(rooftop.fogScale < heaviest);
});

test('computeThemeFogScale 随雨量单调下降并夹紧在 [0,1]', () => {
  const rooftop = getFloorTheme(7);
  const dry = computeThemeFogScale(rooftop, 0);
  const soaked = computeThemeFogScale(rooftop, 1);
  assert.equal(dry, rooftop.fogScale);
  assert.ok(soaked < dry);
  assert.equal(computeThemeFogScale(rooftop, -5), rooftop.fogScale);
  assert.equal(computeThemeFogScale(rooftop, 5), soaked);
});
