import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { compileFloorLayout } from './buildingLayouts';
import {
  FLOOR_1_FURNITURE_PLACEMENTS,
  FLOOR_2_FURNITURE_PLACEMENTS,
  FLOOR_3_FURNITURE_PLACEMENTS,
  FLOOR_4_FURNITURE_PLACEMENTS,
  FLOOR_5_FURNITURE_PLACEMENTS,
  FLOOR_6_FURNITURE_PLACEMENTS,
  FLOOR_7_FURNITURE_PLACEMENTS,
  type FloorFurniturePlacement,
} from './floorFurnitureLayout';
import type { PropProgressionStage, ReactivePropCategory } from './propProgressionEngine';
import {
  SILENT_MUTATION_AUDIO_CATEGORIES,
  SILENT_MUTATION_CUE_COOLDOWN_SEC,
  SILENT_MUTATION_CUE_MAX_DIST_M,
  SPATIAL_AUDIO_ASSET_PATHS,
  SPATIAL_LOOP_EMITTERS,
  computeSpatialStereoPan,
  createEmptySpatialCueEvalOutput,
  createEmptySpatialEmitterMixOutput,
  evaluateSilentMutationCue,
  evaluateSpatialLoopEmitter,
  getFloorSpatialLoopEmitters,
  type SpatialAudioAssetId,
  type SpatialListenerInput,
  type SpatialLoopEmitterSpec,
} from './spatialAudioEngine';

const STAGES: readonly PropProgressionStage[] = [0, 1, 2, 3];

function makeListener(
  x: number,
  z: number,
  yaw: number,
  roomKey: string | null,
  stage: PropProgressionStage = 0
): SpatialListenerInput {
  return { x, z, yaw, roomKey, stage };
}

function emitterById(id: string): SpatialLoopEmitterSpec {
  const found = SPATIAL_LOOP_EMITTERS.find((e) => e.id === id);
  if (!found) throw new Error(`missing emitter: ${id}`);
  return found;
}

function placementById(
  list: readonly FloorFurniturePlacement[],
  id: string
): FloorFurniturePlacement {
  const found = list.find((p) => p.id === id);
  if (!found) throw new Error(`missing placement: ${id}`);
  return found;
}

function assertClose(actual: number, expected: number, eps = 1e-9): void {
  assert.ok(
    Math.abs(actual - expected) <= eps,
    `expected ≈ ${expected}, got ${actual}`
  );
}

/** 距离滚降二次曲线（测试内独立复算，用于交叉校验）。 */
function expectedDistFactor(spec: SpatialLoopEmitterSpec, dist: number): number {
  if (dist <= spec.refDistance) return 1;
  const t = (dist - spec.refDistance) / Math.max(0.001, spec.maxDistance - spec.refDistance);
  return (1 - t) * (1 - t);
}

test('1F–7F 全楼 13 处声源；越界楼层返回共享冻结空数组；坐标与遮挡门对齐楼层布局', () => {
  const shared = getFloorSpatialLoopEmitters(0);
  assert.equal(shared.length, 0);
  assert.equal(Object.isFrozen(shared), true);
  assert.equal(getFloorSpatialLoopEmitters(8), shared);
  assert.equal(getFloorSpatialLoopEmitters(-1), shared);
  assert.equal(getFloorSpatialLoopEmitters(99), shared);

  const expectedCounts = [2, 2, 2, 3, 1, 1, 2] as const;
  for (let floor = 1; floor <= 7; floor++) {
    const list = getFloorSpatialLoopEmitters(floor);
    assert.equal(list.length, expectedCounts[floor - 1], `${floor}F 声源数量不符`);
    assert.equal(list, getFloorSpatialLoopEmitters(floor), `${floor}F 应命中同一缓存引用`);
  }
  assert.equal(SPATIAL_LOOP_EMITTERS.length, 13);

  for (const emitter of SPATIAL_LOOP_EMITTERS) {
    assert.equal(getFloorSpatialLoopEmitters(emitter.floorNumber).includes(emitter), true);
    assert.ok(
      SPATIAL_AUDIO_ASSET_PATHS[emitter.assetId].endsWith('.ogg'),
      `${emitter.id} 资产路径异常`
    );
  }

  const pairs = [
    {
      emitterId: 'spatial-f1-duty-office',
      list: FLOOR_1_FURNITURE_PLACEMENTS,
      placementId: 'duty-desk',
    },
    {
      emitterId: 'spatial-f1-101-parlor',
      list: FLOOR_1_FURNITURE_PLACEMENTS,
      placementId: 'living-lantern',
    },
    {
      emitterId: 'spatial-f2-bath-pool',
      list: FLOOR_2_FURNITURE_PLACEMENTS,
      placementId: 'f2-bath-pool',
    },
    {
      emitterId: 'spatial-f2-study-radio',
      list: FLOOR_2_FURNITURE_PLACEMENTS,
      placementId: 'f2-study-bookshelf-radio',
    },
    {
      emitterId: 'spatial-f3-elec-cabinet',
      list: FLOOR_3_FURNITURE_PLACEMENTS,
      placementId: 'f3-elec-cabinet',
    },
    {
      emitterId: 'spatial-f4-401-brazier',
      list: FLOOR_4_FURNITURE_PLACEMENTS,
      placementId: 'f4-401-brazier',
    },
    {
      emitterId: 'spatial-f4-405-effigy',
      list: FLOOR_4_FURNITURE_PLACEMENTS,
      placementId: 'f4-405-paper-effigy',
    },
    {
      emitterId: 'spatial-f4-obs-radio',
      list: FLOOR_4_FURNITURE_PLACEMENTS,
      placementId: 'f4-obs-bookshelf',
    },
    {
      emitterId: 'spatial-f5-mourning-altar',
      list: FLOOR_5_FURNITURE_PLACEMENTS,
      placementId: 'f5-501-altar',
    },
    {
      emitterId: 'spatial-f6-404-radio',
      list: FLOOR_6_FURNITURE_PLACEMENTS,
      placementId: 'f6-404-shrine',
    },
    {
      emitterId: 'spatial-f7-master-console',
      list: FLOOR_7_FURNITURE_PLACEMENTS,
      placementId: 'f7-master-console',
    },
    {
      emitterId: 'spatial-f7-tank-pump',
      list: FLOOR_7_FURNITURE_PLACEMENTS,
      placementId: 'f7-tank-main',
    },
  ] as const;

  for (const pair of pairs) {
    const emitter = emitterById(pair.emitterId);
    const placement = placementById(pair.list, pair.placementId);
    assert.equal(emitter.x, placement.x, `${pair.emitterId} x 未对齐 ${pair.placementId}`);
    assert.equal(emitter.z, placement.z, `${pair.emitterId} z 未对齐 ${pair.placementId}`);
    assert.equal(emitter.interiorRoomKey, placement.roomKey);
  }

  // 所有遮挡门（单门 / 多门）在 compileFloorLayout(f).doors 中真实存在
  for (const emitter of SPATIAL_LOOP_EMITTERS) {
    const doors = compileFloorLayout(emitter.floorNumber).doors;
    const doorIds: readonly string[] =
      emitter.occludingDoorIds && emitter.occludingDoorIds.length > 0
        ? emitter.occludingDoorIds
        : emitter.occludingDoorId !== null
          ? [emitter.occludingDoorId]
          : [];
    for (const doorId of doorIds) {
      const door = doors.find((d) => d.id === doorId);
      if (!door) {
        throw new Error(`${doorId} 不存在于 ${emitter.floorNumber}F doors`);
      }
      assert.equal(door.roomKey, emitter.interiorRoomKey, `${doorId} roomKey 不匹配 ${emitter.id}`);
    }
  }
});

test('2F 205 澡堂双门遮挡：全关遮挡 / 任一门开启即解除 / 室内免遮挡', () => {
  const spec = emitterById('spatial-f2-bath-pool');
  assert.deepEqual(spec.occludingDoorIds, ['door-2f-205-w', 'door-2f-205-e']);
  const out = createEmptySpatialEmitterMixOutput();
  const outside = makeListener(2.0, 6.4, 0, '');

  evaluateSpatialLoopEmitter(spec, outside, new Set<string>(), out);
  assert.equal(out.occluded, true);
  assertClose(out.lowpassHz, spec.occludedLowpassHz, 1e-9);

  evaluateSpatialLoopEmitter(spec, outside, new Set<string>(['door-2f-205-w']), out);
  assert.equal(out.occluded, false);
  assertClose(out.lowpassHz, spec.openLowpassHz, 1e-9);

  evaluateSpatialLoopEmitter(spec, outside, new Set<string>(['door-2f-205-e']), out);
  assert.equal(out.occluded, false);
  assertClose(out.lowpassHz, spec.openLowpassHz, 1e-9);

  evaluateSpatialLoopEmitter(
    spec,
    outside,
    new Set<string>(['door-2f-205-w', 'door-2f-205-e']),
    out
  );
  assert.equal(out.occluded, false);

  // 人在 205 室内（roomKey='G'）即使双门全关也不遮挡
  evaluateSpatialLoopEmitter(spec, makeListener(9.6, 8.0, 0, 'G'), new Set<string>(), out);
  assert.equal(out.occluded, false);
  assertClose(out.lowpassHz, spec.openLowpassHz, 1e-9);
});

test('3F 天井露天暴雨永不遮挡；inner_altar 纳入背身突变异响白名单', () => {
  const spec = emitterById('spatial-f3-courtyard-rain');
  assert.equal(spec.occludingDoorId, null);
  assert.equal(spec.interiorRoomKey, null);
  const out = createEmptySpatialEmitterMixOutput();

  evaluateSpatialLoopEmitter(spec, makeListener(3, 3, 0, ''), new Set<string>(), out);
  assert.equal(out.occluded, false);
  assertClose(out.lowpassHz, spec.openLowpassHz, 1e-9);
  assert.equal(out.audible, true);

  // 任取门全开也不遮挡
  evaluateSpatialLoopEmitter(
    spec,
    makeListener(-3, -3, 0, 'A'),
    new Set<string>(['door-3f-elec', 'door-3f-301']),
    out
  );
  assert.equal(out.occluded, false);

  assert.equal(SILENT_MUTATION_AUDIO_CATEGORIES.has('inner_altar'), true);
});

test('8 个 Flow Music 资产在 public/audio 真实存在且体积介于 10 KiB 与 900 KiB', () => {
  const publicDir = path.resolve(process.cwd(), 'public');
  const assetIds = Object.keys(SPATIAL_AUDIO_ASSET_PATHS) as SpatialAudioAssetId[];
  assert.equal(assetIds.length, 8);

  for (const assetId of assetIds) {
    const relPath = SPATIAL_AUDIO_ASSET_PATHS[assetId];
    assert.ok(relPath.endsWith('.ogg'), `${assetId} 应为 .ogg`);
    const abs = path.resolve(publicDir, relPath);
    assert.equal(fs.existsSync(abs), true, `${assetId} 缺失: ${abs}`);
    const size = fs.statSync(abs).size;
    assert.ok(size > 10 * 1024, `${assetId} 体积过小: ${size} B`);
    assert.ok(size < 900 * 1024, `${assetId} 体积过大: ${size} B`);
  }

  for (const emitter of SPATIAL_LOOP_EMITTERS) {
    const abs = path.resolve(publicDir, SPATIAL_AUDIO_ASSET_PATHS[emitter.assetId]);
    assert.equal(fs.existsSync(abs), true, `${emitter.id} 引用的资产不存在`);
  }
});

test('computeSpatialStereoPan 四向验证：+ 右耳 / - 左耳，近距离平滑归零', () => {
  // 面北 yaw=0：东侧 +X 为右耳，西侧 -X 为左耳
  assertClose(computeSpatialStereoPan(0, 0, 0, 5, 0), 0.85);
  assertClose(computeSpatialStereoPan(0, 0, 0, -5, 0), -0.85);
  assert.ok(computeSpatialStereoPan(0, 0, 0, 5, 0) > 0);
  assert.ok(computeSpatialStereoPan(0, 0, 0, -5, 0) < 0);

  // 面西 yaw=π/2：北侧 -Z 为右耳，南侧 +Z 为左耳
  assertClose(computeSpatialStereoPan(0, 0, Math.PI / 2, 0, -5), 0.85);
  assertClose(computeSpatialStereoPan(0, 0, Math.PI / 2, 0, 5), -0.85);
  assert.ok(computeSpatialStereoPan(0, 0, Math.PI / 2, 0, -5) > 0);
  assert.ok(computeSpatialStereoPan(0, 0, Math.PI / 2, 0, 5) < 0);

  // 正前方居中
  assertClose(computeSpatialStereoPan(0, 0, 0, 0, -5), 0);

  // 脚下极近距离平滑归零
  assert.equal(computeSpatialStereoPan(0, 0, 0, 0.04, 0), 0);
  assert.equal(computeSpatialStereoPan(0, 0, 0, 0, 0), 0);
  assertClose(computeSpatialStereoPan(0, 0, 0, 0.3, 0), 0.85 * 0.25);
  assertClose(computeSpatialStereoPan(0, 0, 0, 0.6, 0), 0.85 * 0.5);
  assertClose(computeSpatialStereoPan(0, 0, 0, 1.2, 0), 0.85);
  assertClose(computeSpatialStereoPan(0, 0, 0, 3, 0), 0.85);

  // maxPan 夹紧 + 非有限值安全回退
  assertClose(computeSpatialStereoPan(0, 0, 0, 5, 0, 0.5), 0.5);
  assert.equal(computeSpatialStereoPan(0, 0, 0, Number.NaN, 0), 0);
  assert.equal(computeSpatialStereoPan(0, 0, Number.NaN, 3, 0), 0);
});

test('6F 404 老收音机：关门隔音 / 开门豁然清晰 / 进屋免遮挡', () => {
  const spec = emitterById('spatial-f6-404-radio');
  const outside = makeListener(0, -5.0, 0, '');
  const closedDoors = new Set<string>();
  const openedDoors = new Set<string>(['door-6f-404']);
  const out = createEmptySpatialEmitterMixOutput();

  evaluateSpatialLoopEmitter(spec, outside, closedDoors, out);
  assert.equal(out.occluded, true);
  assert.ok(out.lowpassHz < 900, `关门低通应 < 900Hz，实际 ${out.lowpassHz}`);
  const closedGain = out.gain;
  const closedCutoff = out.lowpassHz;

  evaluateSpatialLoopEmitter(spec, outside, openedDoors, out);
  assert.equal(out.occluded, false);
  assert.ok(out.lowpassHz >= 4600, `开门低通应 >= 4600Hz，实际 ${out.lowpassHz}`);
  const openGain = out.gain;

  assert.ok(openGain > closedGain * 2, `开门增益应显著抬升：${openGain} vs ${closedGain}`);
  assert.ok(out.lowpassHz > closedCutoff * 4);
  assert.equal(out.audible, true);
  assertClose(out.pan, 0);

  // 身处 404 室内（roomKey='E'）即使门关着也不遮挡
  evaluateSpatialLoopEmitter(spec, makeListener(0, -9.5, 0, 'E'), closedDoors, out);
  assert.equal(out.occluded, false);
  assert.ok(out.lowpassHz >= 4600);
  assertClose(out.gain, (spec.baseGain) * expectedDistFactor(spec, Math.abs(spec.z - -9.5)));
});

test('距离平滑滚降：refDistance 内满载、maxDistance 处严格归零、中间严格单调递减', () => {
  const spec = emitterById('spatial-f6-404-radio');
  const openedDoors = new Set<string>(['door-6f-404']);
  const out = createEmptySpatialEmitterMixOutput();

  for (const dist of [0, 0.5, 1.0, 2.2]) {
    evaluateSpatialLoopEmitter(spec, makeListener(spec.x, spec.z + dist, 0, 'E'), openedDoors, out);
    assertClose(out.gain, spec.baseGain, 1e-12);
    assert.equal(out.audible, true);
    assert.equal(out.occluded, false);
  }

  let prev = Number.POSITIVE_INFINITY;
  for (const dist of [2.2, 3.5, 5, 7, 9, 11, 13, 14.4]) {
    evaluateSpatialLoopEmitter(spec, makeListener(spec.x, spec.z + dist, 0, 'E'), openedDoors, out);
    assert.ok(out.gain < prev, `dist=${dist} 应严格递减：${out.gain} >= ${prev}`);
    assertClose(out.gain, spec.baseGain * expectedDistFactor(spec, dist), 1e-12);
    prev = out.gain;
  }
  // 贴近边界无断崖：14.4m 仍有非零余量但已低于可闻门限
  assert.ok(prev > 0);
  assert.equal(out.audible, false);

  // maxDistance 处严格归零
  evaluateSpatialLoopEmitter(spec, makeListener(spec.x, spec.z + spec.maxDistance, 0, 'E'), openedDoors, out);
  assert.equal(out.gain, 0);
  assert.equal(out.pan, 0);
  assert.equal(out.audible, false);
  assert.equal(out.occluded, false);
  assert.equal(out.lowpassHz, spec.occludedLowpassHz);

  // 超出 maxDistance 同样归零
  evaluateSpatialLoopEmitter(spec, makeListener(spec.x, spec.z + spec.maxDistance + 3, 0, 'E'), openedDoors, out);
  assert.equal(out.gain, 0);
  assert.equal(out.audible, false);

  // 非有限距离安全归零
  evaluateSpatialLoopEmitter(spec, makeListener(Number.NaN, 0, 0, 'E'), openedDoors, out);
  assert.equal(out.gain, 0);
  assert.equal(out.audible, false);
});

test('阶段恶化 stage 0→3 单调抬升增益与低通截止频率', () => {
  const spec = emitterById('spatial-f6-404-radio');
  const openedDoors = new Set<string>(['door-6f-404']);
  const closedDoors = new Set<string>();
  const listenerZ = -6.0;
  const dist = Math.abs(spec.z - listenerZ);
  const distFactor = expectedDistFactor(spec, dist);
  const out = createEmptySpatialEmitterMixOutput();

  const openGains: number[] = [];
  const openCutoffs: number[] = [];
  const closedCutoffs: number[] = [];
  for (const stage of STAGES) {
    evaluateSpatialLoopEmitter(spec, makeListener(0, listenerZ, 0, '', stage), openedDoors, out);
    openGains.push(out.gain);
    openCutoffs.push(out.lowpassHz);

    evaluateSpatialLoopEmitter(spec, makeListener(0, listenerZ, 0, '', stage), closedDoors, out);
    closedCutoffs.push(out.lowpassHz);
  }

  for (let i = 1; i < STAGES.length; i++) {
    assert.ok(openGains[i] > openGains[i - 1], `增益应随阶段递增：${openGains.join(', ')}`);
    assert.ok(openCutoffs[i] > openCutoffs[i - 1], `截止应随阶段递增：${openCutoffs.join(', ')}`);
    assert.ok(closedCutoffs[i] > closedCutoffs[i - 1]);
  }

  assertClose(openGains[0], spec.baseGain * distFactor, 1e-12);
  assertClose(openGains[3], (spec.baseGain + spec.stageGainBoost) * distFactor, 1e-12);
  assertClose(openCutoffs[0], spec.openLowpassHz, 1e-9);
  assertClose(openCutoffs[3], spec.openLowpassHz + spec.stageCutoffBoostHz, 1e-9);
  // 遮挡状态下阶段抬升被压到 35%
  assertClose(closedCutoffs[0], spec.occludedLowpassHz, 1e-9);
  assertClose(closedCutoffs[3], spec.occludedLowpassHz + spec.stageCutoffBoostHz * 0.35, 1e-9);
});

test('背身静默突变提示音：类别白名单 / 4.5s 冷却 / 14m 门限 / 左右耳方位', () => {
  const out = createEmptySpatialCueEvalOutput();
  const listener = makeListener(0, 0, 0, '', 1);

  assert.equal(SILENT_MUTATION_CUE_COOLDOWN_SEC, 4.5);
  assert.equal(SILENT_MUTATION_CUE_MAX_DIST_M, 14.0);
  assert.equal(SILENT_MUTATION_AUDIO_CATEGORIES.size, 7);

  const targets: readonly ReactivePropCategory[] = [
    'costume_rack',
    'funeral_wreath',
    'paper_effigy',
    'mourning_altar',
    'burnt_shrine',
    'drying_rack',
    'inner_altar',
  ];
  for (const category of targets) {
    evaluateSilentMutationCue(category, 0, -3, listener, 100, -1, out);
    assert.equal(out.shouldPlay, true, `${category} 应触发提示音`);
    assert.ok(out.gain > 0.02 && out.gain <= 0.75);
    assert.ok(out.lowpassHz >= 1800 && out.lowpassHz <= 4400);
  }

  // 非目标类别忽略
  evaluateSilentMutationCue('ceiling_fan', 0, -3, listener, 100, -1, out);
  assert.equal(out.shouldPlay, false);
  assert.equal(out.gain, 0);
  assert.equal(out.pan, 0);
  assert.equal(out.lowpassHz, 2800);

  // 冷却防刷屏：2s / 4.0s 在冷却内，4.5s 恰好放行
  evaluateSilentMutationCue('costume_rack', 0, -3, listener, 100, 98, out);
  assert.equal(out.shouldPlay, false);
  evaluateSilentMutationCue('costume_rack', 0, -3, listener, 100, 96, out);
  assert.equal(out.shouldPlay, false);
  evaluateSilentMutationCue('costume_rack', 0, -3, listener, 100, 95.5, out);
  assert.equal(out.shouldPlay, true);

  // 超 14m 不触发
  evaluateSilentMutationCue('costume_rack', 0, -SILENT_MUTATION_CUE_MAX_DIST_M, listener, 100, -1, out);
  assert.equal(out.shouldPlay, false);
  assert.equal(out.gain, 0);
  // 贴近边界增益跌破门限同样不触发
  evaluateSilentMutationCue('costume_rack', 0, -13.9, listener, 100, -1, out);
  assert.equal(out.shouldPlay, false);

  // 左右耳方位：面北时东侧右耳、西侧左耳
  evaluateSilentMutationCue('costume_rack', 3, 0, listener, 100, -1, out);
  assert.equal(out.shouldPlay, true);
  assert.ok(out.pan > 0, `东侧应偏右耳，实际 pan=${out.pan}`);
  evaluateSilentMutationCue('funeral_wreath', -3, 0, listener, 100, -1, out);
  assert.equal(out.shouldPlay, true);
  assert.ok(out.pan < 0, `西侧应偏左耳，实际 pan=${out.pan}`);

  // 阶段恶化抬升提示音增益
  const stage0 = createEmptySpatialCueEvalOutput();
  const stage3 = createEmptySpatialCueEvalOutput();
  evaluateSilentMutationCue('costume_rack', 0, -6, makeListener(0, 0, 0, '', 0), 100, -1, stage0);
  evaluateSilentMutationCue('costume_rack', 0, -6, makeListener(0, 0, 0, '', 3), 100, -1, stage3);
  assert.ok(stage3.gain > stage0.gain);
});

test('out 结构体引用复用：60Hz 热路径零额外对象分配', () => {
  const mixOut = createEmptySpatialEmitterMixOutput();
  const cueOut = createEmptySpatialCueEvalOutput();

  assert.equal(mixOut.gain, 0);
  assert.equal(mixOut.pan, 0);
  assert.equal(mixOut.lowpassHz, 0);
  assert.equal(mixOut.occluded, false);
  assert.equal(mixOut.audible, false);
  assert.equal(cueOut.shouldPlay, false);
  assert.equal(cueOut.gain, 0);
  assert.equal(cueOut.pan, 0);
  assert.equal(cueOut.lowpassHz, 0);

  const spec = emitterById('spatial-f6-404-radio');
  const listener = makeListener(0, -5, 0, '', 2);
  const doors = new Set<string>(['door-6f-404']);

  for (let i = 0; i < 240; i++) {
    assert.equal(evaluateSpatialLoopEmitter(spec, listener, doors, mixOut), mixOut);
    assert.equal(
      evaluateSilentMutationCue('costume_rack', 1, -2, listener, i * 10, -1, cueOut),
      cueOut
    );
  }

  // 楼层缓存表同样零分配
  assert.equal(getFloorSpatialLoopEmitters(0), getFloorSpatialLoopEmitters(8));
  assert.equal(getFloorSpatialLoopEmitters(7), getFloorSpatialLoopEmitters(7));
});

test('引擎源码零 React / Three.js / Web Audio DOM 依赖', () => {
  const src = fs.readFileSync(
    path.resolve(process.cwd(), 'src', 'utils', 'spatialAudioEngine.ts'),
    'utf8'
  );
  assert.equal(/from\s+['"](react|three)['"]/.test(src), false);
  assert.equal(/AudioContext|AudioNode|document\.|window\./.test(src), false);
  assert.equal(/@module spatialAudioEngine/.test(src), true);
});
