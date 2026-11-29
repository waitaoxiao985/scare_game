import test from 'node:test';
import assert from 'node:assert/strict';
import { DRESSING_PLACEMENTS, buildDressingColliders } from '../scene/floorDressing';
import {
  ALL_COLLIDERS,
  FLOOR_METER_BOXES,
  FLOOR_SLABS,
  OBSTACLE_COLLIDERS,
  PLAYER_RADIUS,
  PLAYER_SPAWN,
  WALL_COLLIDERS,
  resolveCircleWallCollision,
} from './floorLayout';
import { INITIAL_BATTERY_PICKUPS } from './batteryEngine';
import { FLOOR_THEMES } from '../scene/floorTheme';

/** 判断点是否落在任一可行走板块内（留出 0.12m 安全余量）。 */
function isOnWalkableSlab(x: number, z: number, margin = 0.12): boolean {
  return FLOOR_SLABS.some(
    (s) =>
      x >= s.centerX - s.width / 2 + margin &&
      x <= s.centerX + s.width / 2 - margin &&
      z >= s.centerZ - s.depth / 2 + margin &&
      z <= s.centerZ + s.depth / 2 - margin
  );
}

test('每个装饰组都恰好覆盖一种主题，且坐标全部落在可行走区域内', () => {
  for (const theme of FLOOR_THEMES) {
    const placements = DRESSING_PLACEMENTS[theme.dressing];
    assert.ok(placements.length > 0, `${theme.floor}F 的装饰组不应为空`);
    for (const p of placements) {
      assert.ok(
        isOnWalkableSlab(p.x, p.z, 0),
        `${theme.floor}F 装饰 ${p.kind}@(${p.x},${p.z}) 落在走廊外`
      );
    }
  }
});

test('装饰物碰撞体不与出生点、电池或电表交互点重叠', () => {
  for (const theme of FLOOR_THEMES) {
    const colliders = buildDressingColliders(theme.dressing);

    // 出生点必须可站立
    const spawnCheck = resolveCircleWallCollision(
      PLAYER_SPAWN.x,
      PLAYER_SPAWN.z,
      0,
      0,
      PLAYER_RADIUS,
      colliders
    );
    assert.equal(spawnCheck.collided, false, `${theme.floor}F 出生点被装饰物挡住`);

    // 电池拾取点不能被装饰物覆盖
    for (const bat of INITIAL_BATTERY_PICKUPS) {
      const check = resolveCircleWallCollision(bat.x, bat.z, 0, 0, 0.2, colliders);
      assert.equal(check.collided, false, `${theme.floor}F 电池 ${bat.id} 被装饰物挡住`);
    }

    // 电表交互点不能被装饰物覆盖
    for (const m of FLOOR_METER_BOXES) {
      const check = resolveCircleWallCollision(m.interactX, m.interactZ, 0, 0, PLAYER_RADIUS, colliders);
      assert.equal(check.collided, false, `${theme.floor}F 电表 ${m.id} 交互点被装饰物挡住`);
    }
  }
});

test('装饰物碰撞体不会与墙体碰撞体重复占位（不互相吞掉走廊宽度）', () => {
  for (const theme of FLOOR_THEMES) {
    for (const dc of buildDressingColliders(theme.dressing)) {
      for (const wc of WALL_COLLIDERS) {
        const overlapX = Math.min(dc.maxX, wc.maxX) - Math.max(dc.minX, wc.minX);
        const overlapZ = Math.min(dc.maxZ, wc.maxZ) - Math.max(dc.minZ, wc.minZ);
        if (overlapX > 0 && overlapZ > 0) {
          // 允许贴墙，但重叠面积不得超过装饰物自身占地的一半
          const dcArea = (dc.maxX - dc.minX) * (dc.maxZ - dc.minZ);
          assert.ok(
            overlapX * overlapZ <= dcArea * 0.5,
            `${theme.floor}F ${dc.id} 与墙 ${wc.id} 重叠过多`
          );
        }
      }
    }
  }
});

test('只有落地家具生成碰撞体，晾衣绳 / 漏水 / 脚印不占位', () => {
  const rooftop = buildDressingColliders('rooftop');
  assert.equal(rooftop.length, 5, '天台应为水箱 + 2 天线 + 1 水缸 + 1 煤炉 = 5 个碰撞体');
  assert.ok(rooftop.every((c) => !c.id.includes('laundry')));

  const damp = buildDressingColliders('damp');
  assert.ok(damp.every((c) => !c.id.includes('drip')));
  assert.ok(damp.every((c) => !c.id.includes('footprints')));

  // 原有障碍物列表不应被改动
  assert.ok(OBSTACLE_COLLIDERS.length > 0);
  assert.equal(ALL_COLLIDERS.length, WALL_COLLIDERS.length + OBSTACLE_COLLIDERS.length);
});
