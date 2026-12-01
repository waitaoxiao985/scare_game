import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createFixedStepAccumulator,
  FIXED_STEP_SEC,
  MAX_FIXED_STEPS_PER_FRAME,
} from './fixedStep';

test('60fps 帧下每 4 帧执行 1 步（1/60 * 4 ≈ 1/15 秒累积后不足 1/20… 逐帧校验）', () => {
  const acc = createFixedStepAccumulator();
  const dts: number[] = [];
  let total = 0;
  for (let i = 0; i < 12; i++) {
    total += acc.advance(1 / 60, (dt) => dts.push(dt));
  }
  // 12 帧 × 1/60 = 0.2s -> 恰好 4 个 1/20s 逻辑步
  assert.equal(total, 4);
  assert.equal(dts.length, 4);
  for (const dt of dts) assert.equal(dt, FIXED_STEP_SEC);
});

test('固定步长与帧率解耦：30fps 与 60fps 跑同一段真实时间得到相同步数', () => {
  const run = (fps: number, totalSec: number) => {
    const acc = createFixedStepAccumulator({ maxStepsPerFrame: 1000 });
    let steps = 0;
    const frames = Math.round(totalSec * fps);
    for (let i = 0; i < frames; i++) {
      acc.advance(1 / fps, () => {
        steps += 1;
      });
    }
    return steps;
  };
  assert.equal(run(60, 2), run(30, 2));
  assert.equal(run(60, 2), 40); // 2s / 0.05s
});

test('不足一步的时间会累积，跨帧后补上', () => {
  const acc = createFixedStepAccumulator();
  let steps = 0;
  assert.equal(acc.advance(0.04, () => (steps += 1)), 0);
  assert.equal(steps, 0);
  assert.ok(acc.pendingSec > 0.03);
  // 再来 0.04s -> 累积 0.08s，够一步
  assert.equal(acc.advance(0.04, () => (steps += 1)), 1);
  assert.equal(steps, 1);
});

test('掉帧时最多追赶 MAX_FIXED_STEPS_PER_FRAME 步，剩余欠账被丢弃', () => {
  const acc = createFixedStepAccumulator();
  let steps = 0;
  // 卡了 2 秒（例如切回标签页）
  const executed = acc.advance(2, () => (steps += 1));
  assert.equal(executed, MAX_FIXED_STEPS_PER_FRAME);
  assert.equal(steps, MAX_FIXED_STEPS_PER_FRAME);
  // 剩余 1.75s 被丢弃，不会在下一帧继续补
  assert.ok(acc.droppedSec > 1.7, `droppedSec=${acc.droppedSec}`);
  assert.ok(acc.pendingSec < FIXED_STEP_SEC);
  assert.equal(acc.advance(0.05, () => (steps += 1)), 1);
});

test('非法 delta（负数 / NaN / Infinity）不推进时间', () => {
  const acc = createFixedStepAccumulator();
  let steps = 0;
  for (const bad of [0, -1, NaN, Infinity, -Infinity]) {
    assert.equal(acc.advance(bad, () => (steps += 1)), 0);
  }
  assert.equal(steps, 0);
  assert.equal(acc.pendingSec, 0);
});

test('reset 清空累加器与诊断统计', () => {
  const acc = createFixedStepAccumulator();
  acc.advance(0.03, () => {});
  acc.advance(5, () => {});
  assert.ok(acc.droppedSec > 0);
  assert.ok(acc.steps > 0);

  acc.reset();
  assert.equal(acc.pendingSec, 0);
  assert.equal(acc.droppedSec, 0);
  assert.equal(acc.steps, 0);
});

test('自定义步长（例如 60Hz 物理）同样成立', () => {
  const acc = createFixedStepAccumulator({ stepSec: 1 / 60, maxStepsPerFrame: 1000 });
  const dts: number[] = [];
  acc.advance(0.1, (dt) => dts.push(dt));
  assert.equal(dts.length, 6);
  assert.ok(Math.abs(dts[0] - 1 / 60) < 1e-12);
});
