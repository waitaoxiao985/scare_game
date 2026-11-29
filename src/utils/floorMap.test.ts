import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFloorMapData,
  computeFloorMapBounds,
  computePlayerArrow,
  createMapProjection,
  getZoneShortLabel,
} from './floorMap';
import { FLOOR_SLABS, PLAYER_SPAWN } from './floorLayout';
import { INITIAL_BATTERY_PICKUPS } from './batteryEngine';

test('computeFloorMapBounds 覆盖所有可行走板块', () => {
  const bounds = computeFloorMapBounds();
  for (const slab of FLOOR_SLABS) {
    assert.ok(bounds.minX <= slab.centerX - slab.width / 2 + 1e-6);
    assert.ok(bounds.maxX >= slab.centerX + slab.width / 2 - 1e-6);
    assert.ok(bounds.minZ <= slab.centerZ - slab.depth / 2 + 1e-6);
    assert.ok(bounds.maxZ >= slab.centerZ + slab.depth / 2 - 1e-6);
  }
});

test('createMapProjection 保持等比缩放并把整层装进视口内边距', () => {
  const proj = createMapProjection(168, 208, 7);
  const corners = [
    proj.toSvg(proj.minX, proj.minZ),
    proj.toSvg(proj.maxX, proj.minZ),
    proj.toSvg(proj.minX, proj.maxZ),
    proj.toSvg(proj.maxX, proj.maxZ),
  ];
  for (const c of corners) {
    assert.ok(c.sx >= 6.9 && c.sx <= 168 - 6.9 + 0.01, `x 越界: ${c.sx}`);
    assert.ok(c.sy >= 6.9 && c.sy <= 208 - 6.9 + 0.01, `y 越界: ${c.sy}`);
  }
  // 等比：世界 x 跨度与 z 跨度按同一 scale 映射
  const spanX = (proj.maxX - proj.minX) * proj.scale;
  const spanZ = (proj.maxZ - proj.minZ) * proj.scale;
  assert.ok(spanX <= 168 - 14 + 0.01);
  assert.ok(spanZ <= 208 - 14 + 0.01);
});

test('buildFloorMapData 输出全部墙体、电表与电池标记', () => {
  const data = buildFloorMapData(168, 208, 7);
  assert.ok(data.walls.length > 20);
  assert.equal(data.meters.length, 4);
  assert.equal(data.batteries.length, INITIAL_BATTERY_PICKUPS.length);
  assert.equal(data.slabs.length, FLOOR_SLABS.length);

  for (const m of data.meters) {
    assert.ok(Number.isFinite(m.x) && Number.isFinite(m.y));
  }
  for (const b of data.batteries) {
    assert.ok(Number.isFinite(b.x) && Number.isFinite(b.y));
  }
});

test('玩家箭头：yaw=0 指向屏幕上方（-Z 为北）', () => {
  const proj = createMapProjection(168, 208, 7);
  const arrow = computePlayerArrow(proj, PLAYER_SPAWN.x, PLAYER_SPAWN.z, 0, 5);
  const pts = arrow.points.trim().split(/\s+/).map((p) => p.split(',').map(Number));
  assert.equal(pts.length, 3);
  const [tip] = pts;
  // 箭尖的 y 必须小于中心点 y（屏幕上方）
  assert.ok(tip[1] < arrow.cy, 'yaw=0 时箭尖应朝屏幕上方');
  // 箭尖 x 应与中心基本对齐
  assert.ok(Math.abs(tip[0] - arrow.cx) < 0.5);
});

test('玩家箭头：yaw=π/2（面向西）时箭尖朝屏幕左侧', () => {
  const proj = createMapProjection(168, 208, 7);
  const arrow = computePlayerArrow(proj, 0, -8, Math.PI / 2, 5);
  const [tip] = arrow.points.trim().split(/\s+/).map((p) => p.split(',').map(Number));
  assert.ok(tip[0] < arrow.cx, 'yaw=π/2 时箭尖应朝屏幕左侧');
});

test('getZoneShortLabel 返回带楼层前缀的短标签', () => {
  assert.ok(getZoneShortLabel('foyer').includes('门厅'));
  assert.ok(getZoneShortLabel('main_corridor').includes('主走廊'));
});
