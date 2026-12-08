import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateBreakerPull,
  isBreakerChainComplete,
  nextBreakerInChain,
  type BreakerChainLink,
} from './breakerChain';

const CHAIN: readonly BreakerChainLink[] = [
  { id: 'breaker-4f-sub', label: '4F 403 副闸', role: 'sub', requiresBreakerId: null },
  {
    id: 'breaker-4f-main',
    label: '4F 弱电机房主闸',
    role: 'main',
    requiresBreakerId: 'breaker-4f-sub',
  },
];

test('4F 双闸链：先副后主才完成，缺一把都上不了楼', () => {
  assert.equal(isBreakerChainComplete(CHAIN, []), false);
  assert.equal(isBreakerChainComplete(CHAIN, ['breaker-4f-sub']), false);
  assert.equal(
    isBreakerChainComplete(CHAIN, ['breaker-4f-sub', 'breaker-4f-main']),
    true
  );
  assert.equal(nextBreakerInChain(CHAIN, [])?.id, 'breaker-4f-sub');
  assert.equal(nextBreakerInChain(CHAIN, ['breaker-4f-sub'])?.id, 'breaker-4f-main');
  assert.equal(nextBreakerInChain(CHAIN, ['breaker-4f-sub', 'breaker-4f-main']), null);
});

test('4F 双闸链：先拉主闸 → 不合闸 + 整层断电惩罚（不新增死法）', () => {
  const r = evaluateBreakerPull(CHAIN, [], 'breaker-4f-main');
  assert.equal(r.outcome, 'out_of_order');
  assert.equal(r.blackoutPenalty, true);
  assert.equal(r.chainComplete, false);
  assert.deepEqual(r.pulledIds, []);
  assert.equal(r.missingBreakerId, 'breaker-4f-sub');
  assert.equal(r.missingBreakerLabel, '4F 403 副闸');
});

test('4F 双闸链：按顺序拉合 → 拉满才解锁楼梯间', () => {
  const sub = evaluateBreakerPull(CHAIN, [], 'breaker-4f-sub');
  assert.equal(sub.outcome, 'pulled');
  assert.equal(sub.blackoutPenalty, false);
  assert.equal(sub.chainComplete, false);
  assert.deepEqual(sub.pulledIds, ['breaker-4f-sub']);

  const main = evaluateBreakerPull(CHAIN, sub.pulledIds, 'breaker-4f-main');
  assert.equal(main.outcome, 'pulled');
  assert.equal(main.chainComplete, true);
  assert.deepEqual(main.pulledIds, ['breaker-4f-sub', 'breaker-4f-main']);

  const again = evaluateBreakerPull(CHAIN, main.pulledIds, 'breaker-4f-main');
  assert.equal(again.outcome, 'already_pulled');
  assert.equal(again.chainComplete, true);

  const unknown = evaluateBreakerPull(CHAIN, [], 'breaker-4f-nope');
  assert.equal(unknown.outcome, 'unknown_breaker');
  assert.equal(unknown.blackoutPenalty, false);
});
