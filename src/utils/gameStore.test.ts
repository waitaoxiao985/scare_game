import test from 'node:test';
import assert from 'node:assert/strict';
import {
  collectGameplayDataset,
  createDatasetMirror,
  createGameStore,
  createInitialGameState,
  quantizeBreathStamina,
  selectBatteryPercentRounded,
  selectBpm,
  selectDarknessSecFloored,
  selectGazeWarning,
  selectWardrobeStealthView,
  shallowEqual,
  tupleEqual,
  type DatasetTarget,
} from './gameStore';
import { computeHeartbeatState } from './heartbeatEngine';

const calmHeartbeat = () =>
  computeHeartbeatState({ corridorElapsedSec: 0, triggerTimestampsMs: [], nowMs: 100_000 });

test('setState 合并补丁并通知订阅者，写同值时不通知', () => {
  const store = createGameStore();
  let calls = 0;
  const unsubscribe = store.subscribe(() => {
    calls += 1;
  });

  store.setState({ batteryPercent: 80 });
  assert.equal(store.getState().batteryPercent, 80);
  assert.equal(calls, 1);

  // 与旧值完全相同 -> 不通知（这是「心跳不触发重渲染」的前提）
  store.setState({ batteryPercent: 80 });
  assert.equal(calls, 1);

  // 空补丁也不通知
  store.setState({});
  assert.equal(calls, 1);

  unsubscribe();
  store.setState({ batteryPercent: 70 });
  assert.equal(calls, 1);
});

test('setState 支持函数式补丁，读到的是合并前的状态', () => {
  const store = createGameStore();
  store.setState({ encounterCount: 3 });
  store.setState((prev) => ({ encounterCount: prev.encounterCount + 1 }));
  assert.equal(store.getState().encounterCount, 4);
});

test('subscribeSelector 只在选择值变化时回调', () => {
  const store = createGameStore();
  let bpmCalls = 0;
  const legacy = calmHeartbeat();
  store.setState({ heartbeat: legacy });

  store.subscribeSelector(selectBpm, () => {
    bpmCalls += 1;
  });

  // 无关字段变化：selector 结果不变，不应回调
  store.setState({ nearbyMeterId: 'meter-1' });
  store.setState({ batteryPercent: 64 });
  assert.equal(bpmCalls, 0);

  // BPM 变化：回调一次
  store.setState({ heartbeat: { ...legacy, bpm: 132 } });
  assert.equal(bpmCalls, 1);

  // tension/volume 变化但 BPM 不变：仍不回调
  store.setState({ heartbeat: { ...legacy, bpm: 132, tension: 0.7, volume: 0.6 } });
  assert.equal(bpmCalls, 1);
});

test('subscribeSelector 支持自定义 isEqual（元组/浅比较）', () => {
  const store = createGameStore();
  const pick = (s: ReturnType<typeof store.getState>) => [s.batteryPercent, s.isSprinting] as const;
  let calls = 0;
  store.subscribeSelector(pick, () => {
    calls += 1;
  }, tupleEqual);

  store.setState({ batteryPercent: 55 });
  assert.equal(calls, 1);
  store.setState({ batteryPercent: 55, isSprinting: true });
  assert.equal(calls, 2);
  store.setState({ nearbyKeyId: 'k1' }); // 元组不变
  assert.equal(calls, 2);
});

test('HUD 显示值切片只在取整后变化时才变（电量/BPM/暗处秒）', () => {
  const store = createGameStore({ batteryPercent: 100 });
  let batteryCalls = 0;
  store.subscribeSelector(selectBatteryPercentRounded, () => {
    batteryCalls += 1;
  });

  // 1.85%/s * 0.05s = 0.0925%/步：5 步后仍是 99.5375%，取整还是 100%
  for (let i = 0; i < 5; i++) {
    store.setState((s) => ({ batteryPercent: s.batteryPercent - 0.0925 }));
  }
  assert.equal(batteryCalls, 0, '连续小数变化不应触发 HUD 重渲染');
  store.setState({ batteryPercent: 94.4 });
  assert.equal(batteryCalls, 1);
});

test('暗处秒数与对视告警都是量化后的布尔/整数', () => {
  const store = createGameStore();
  let darkCalls = 0;
  let gazeCalls = 0;
  store.subscribeSelector(selectDarknessSecFloored, () => {
    darkCalls += 1;
  });
  store.subscribeSelector(selectGazeWarning, () => {
    gazeCalls += 1;
  });

  store.setState({ darknessSec: 0.4 });
  store.setState({ darknessSec: 0.9 });
  assert.equal(darkCalls, 0);
  store.setState({ darknessSec: 1.0 });
  assert.equal(darkCalls, 1);

  store.setState({ ghostGazeLevel: 0.2 });
  assert.equal(gazeCalls, 0);
  store.setState({ ghostGazeLevel: 0.25 });
  assert.equal(gazeCalls, 1);
  store.setState({ ghostGazeLevel: 0.98 }); // 仍然是「超过阈值」
  assert.equal(gazeCalls, 1);
});

test('createInitialGameState 允许 URL 参数覆盖并给出安全默认值', () => {
  const state = createInitialGameState({
    batteryPercent: 42,
    acuteStress: 0.83,
    floorNumber: 5,
    locationLabel: '五楼西廊',
  });
  assert.equal(state.batteryPercent, 42);
  assert.equal(state.acuteStress, 0.83);
  assert.equal(state.floorNumber, 5);
  assert.equal(state.locationLabel, '五楼西廊');
  assert.equal(state.nearbyMeterId, null);
  assert.equal(state.hidingWardrobeId, null);
  assert.equal(state.ghostGazeLevel, 0);
});

test('dataset 镜像只写变化的键，并清理消失的键', () => {
  const store = createGameStore({ batteryPercent: 100, floorNumber: 1 });
  const target: DatasetTarget = {};
  const mirror = createDatasetMirror(() => store.getState(), target);

  mirror.sync();
  assert.equal(target.battery, '100');
  assert.equal(target.floor, '1');
  assert.equal(target.nearbyMeter, 'none');

  // 电量仍在同一整数：不应重写
  target.battery = 'MUTATED-BUT-SAME';
  store.setState({ batteryPercent: 99.6 });
  mirror.sync();
  // 99.6 仍然 round 成 100，键没有变化 -> 保留外部写入，不覆盖
  assert.equal(target.battery, 'MUTATED-BUT-SAME');

  store.setState({ batteryPercent: 60 });
  mirror.sync();
  assert.equal(target.battery, '60');

  // 出现目标物体
  store.setState({ nearbyMeterId: 'meter-7' });
  mirror.sync();
  assert.equal(target.nearbyMeter, 'meter-7');

  // 目标消失：投影里仍然有该键（值为 'none'），写成默认值
  store.setState({ nearbyMeterId: null });
  mirror.sync();
  assert.equal(target.nearbyMeter, 'none');

  mirror.dispose();
});

test('collectGameplayDataset 保持脚本依赖的键名与格式', () => {
  const store = createGameStore({ batteryPercent: 12.7, floorNumber: 3 });
  store.setState({
    heartbeat: { ...calmHeartbeat(), bpm: 183, volume: 0.912, level: 'critical' },
    cardiacOverloadSec: 1.2345,
    darknessSec: 4.8,
    locationLabel: '三楼水房',
  });
  const ds = collectGameplayDataset(store.getState());

  // scripts/verify-fixes.mjs 读取的键
  assert.equal(ds.heartbeatBpm, '183');
  assert.equal(ds.heartbeatVolume, '0.91'); // toFixed(2)
  assert.equal(ds.heartbeatLevel, 'critical');
  assert.equal(ds.cardiacOverloadSec, '1.23'); // toFixed(2)

  // 低电/暗处/楼层
  assert.equal(ds.battery, '13'); // Math.round
  assert.equal(ds.darknessSec, '4'); // Math.floor
  assert.equal(ds.floor, '3');
  assert.equal(ds.location, '三楼水房');
  assert.equal(ds.lowBatteryWarning, 'idle');
  assert.equal(ds.hallucination, 'none');
  assert.equal(ds.horrorTrigger, 'idle');
  assert.equal(ds.lastFootstep, 'none');
});

test('shallowEqual / tupleEqual 语义正确', () => {
  assert.equal(shallowEqual({ a: 1, b: 'x' }, { a: 1, b: 'x' }), true);
  assert.equal(shallowEqual({ a: 1 }, { a: 2 }), false);
  assert.equal(shallowEqual({ a: 1 }, { a: 1, b: 2 }), false);
  assert.equal(tupleEqual([1, 2, 3], [1, 2, 3]), true);
  assert.equal(tupleEqual([1, 2], [1, 2, 3]), false);
});

test('selectWardrobeStealthView 与 breathStamina 按 0.05 量化防抖，且不改动 dataset 既有键名', () => {
  const store = createGameStore();
  assert.equal(store.getState().ghostMode, 'hidden');
  assert.equal(store.getState().isHoldingBreath, false);
  assert.equal(store.getState().breathStamina, 1);
  assert.equal(quantizeBreathStamina(0.82), 0.8);
  assert.equal(quantizeBreathStamina(0.83), 0.85);
  assert.equal(quantizeBreathStamina(-0.4), 0);
  assert.equal(quantizeBreathStamina(1.7), 1);

  let stealthCalls = 0;
  store.subscribeSelector(
    selectWardrobeStealthView,
    () => {
      stealthCalls += 1;
    },
    shallowEqual
  );

  // 同一个 0.05 量化桶内的微抖（0.99 / 0.98 均量化为 1.0）不应触发通知
  store.setState({ breathStamina: 0.99 });
  store.setState({ breathStamina: 0.98 });
  assert.equal(stealthCalls, 0);

  // 跨过 0.05 桶触发一次
  store.setState({ breathStamina: 0.94 });
  assert.equal(store.getState().breathStamina, 0.95);
  assert.equal(stealthCalls, 1);

  // 进入柜内屏息 + 鬼影切换至 wardrobe_stalk
  store.setState({
    hidingWardrobeId: 'wardrobe-1f-corridor',
    ghostMode: 'wardrobe_stalk',
    isHoldingBreath: true,
    breathStamina: 0.62,
  });
  assert.equal(stealthCalls, 2);
  const view = selectWardrobeStealthView(store.getState());
  assert.deepEqual(view, {
    isHiding: true,
    hidingWardrobeId: 'wardrobe-1f-corridor',
    ghostMode: 'wardrobe_stalk',
    isGhostPursuing: false,
    isGhostStalkingWardrobe: true,
    isHoldingBreath: true,
    breathStamina: 0.6,
  });

  // 无关字段变动不触发 stealth selector
  store.setState({ batteryPercent: 45, footstepCount: 12 });
  assert.equal(stealthCalls, 2);

  // collectGameplayDataset 既有键集合保持不变，且 ghostMode 同步输出新状态值
  const ds = collectGameplayDataset(store.getState());
  assert.equal(ds.ghostMode, 'wardrobe_stalk');
  assert.equal(ds.hidingWardrobe, 'wardrobe-1f-corridor');
  assert.deepEqual(Object.keys(ds).sort(), [
    'battery',
    'cardiacOverloadSec',
    'darknessSec',
    'floor',
    'footstepCount',
    'ghostGaze',
    'ghostMode',
    'hallucination',
    'heartbeatBpm',
    'heartbeatLevel',
    'heartbeatVolume',
    'hidingWardrobe',
    'horrorTrigger',
    'hoveredPickup',
    'lastFootstep',
    'location',
    'lowBatteryWarning',
    'nearbyBreaker',
    'nearbyDoor',
    'nearbyKey',
    'nearbyMeter',
    'nearbyPickup',
    'nearbyWardrobe',
  ]);
});
