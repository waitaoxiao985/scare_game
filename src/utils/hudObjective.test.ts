import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { computePrimaryObjective, formatShortInteractPrompt } from './hudObjective';

describe('hudObjective', () => {
  const basePatrol = {
    isPrologue: false,
    floorNumber: 2,
    maxFloor: 7,
    checkedMeters: 1,
    totalMeters: 4,
    collectedKeys: 0,
    totalKeys: 1,
    hasBreaker: true,
    powerRestored: false,
    hasBlackoutTarget: false,
    blackoutVerified: false,
    ascendAllowed: false,
    isHiding: false,
  };

  it('progresses cleanly through a single concise objective per phase', () => {
    assert.deepEqual(computePrimaryObjective(basePatrol), { text: '查电表 1/4' });

    assert.deepEqual(
      computePrimaryObjective({ ...basePatrol, checkedMeters: 4, collectedKeys: 0 }),
      { text: '找钥匙 0/1' }
    );

    assert.deepEqual(
      computePrimaryObjective({ ...basePatrol, checkedMeters: 4, collectedKeys: 1 }),
      { text: '拉配电闸' }
    );

    assert.deepEqual(
      computePrimaryObjective({
        ...basePatrol,
        checkedMeters: 4,
        collectedKeys: 1,
        powerRestored: true,
        hasBlackoutTarget: true,
        blackoutVerified: false,
      }),
      { text: '敲红灯户门' }
    );

    assert.deepEqual(
      computePrimaryObjective({
        ...basePatrol,
        checkedMeters: 4,
        collectedKeys: 1,
        powerRestored: true,
        ascendAllowed: true,
      }),
      { text: '录像带退仓中', done: true }
    );

    assert.deepEqual(
      computePrimaryObjective({
        ...basePatrol,
        floorNumber: 7,
        checkedMeters: 4,
        collectedKeys: 1,
        powerRestored: true,
        ascendAllowed: true,
      }),
      { text: '核结全楼总表', done: true }
    );
  });

  it('switches to concise hiding objective and prologue title', () => {
    assert.deepEqual(computePrimaryObjective({ ...basePatrol, isHiding: true }), {
      text: '屏息躲避',
      urgent: undefined,
    });
    assert.deepEqual(
      computePrimaryObjective({
        ...basePatrol,
        isPrologue: true,
        prologueTitle: '躲进走廊铁柜',
        prologueUrgent: true,
      }),
      { text: '躲进走廊铁柜', urgent: true }
    );
  });

  it('formats crisp crosshair-adjacent interaction verbs', () => {
    const empty = {
      hidingWardrobe: false,
      nearbyNote: false,
      nearbyKey: false,
      nearbyBattery: false,
      nearbyBreakerUnpulled: false,
      nearbyMeter: false,
      nearbyDoorState: 'none' as const,
      nearbyWardrobe: false,
      nearbyStairDoor: false,
      isAtStairwell: false,
      ascendAllowed: false,
      floorNumber: 1,
      maxFloor: 7,
    };

    assert.equal(formatShortInteractPrompt(empty), null);
    assert.equal(formatShortInteractPrompt({ ...empty, nearbyMeter: true })?.label, '[E] 查表');
    assert.equal(formatShortInteractPrompt({ ...empty, nearbyDoorState: 'closed' })?.label, '[E] 推门');
    assert.equal(formatShortInteractPrompt({ ...empty, nearbyDoorState: 'open' })?.label, '[E] 关门');
    assert.equal(formatShortInteractPrompt({ ...empty, nearbyDoorState: 'unlockable' })?.label, '[E] 开锁');
    assert.equal(
      formatShortInteractPrompt({
        ...empty,
        nearbyDoorState: 'locked',
        nearbyDoorRequiredKey: '工具房钥匙',
      })?.label,
      '[E] 已上锁 · 需工具房钥匙'
    );
    assert.equal(formatShortInteractPrompt({ ...empty, nearbyWardrobe: true })?.label, '[E] 躲入');
    assert.equal(formatShortInteractPrompt({ ...empty, hidingWardrobe: true })?.label, '[E] 出柜');
    // Stairwell fire doors, behind-spawn unit entrance doors & stair ascend prompts are retired
    assert.equal(
      formatShortInteractPrompt({ ...empty, nearbyStairDoor: true }),
      null
    );
    assert.equal(
      formatShortInteractPrompt({ ...empty, isAtStairwell: true, ascendAllowed: true }),
      null
    );
    assert.equal(
      formatShortInteractPrompt({ ...empty, nearbyEntranceDoor: true }),
      null
    );
    assert.equal(
      formatShortInteractPrompt({
        ...empty,
        nearbyEntranceDoor: true,
        nearbyEntranceDoorOpen: true,
      }),
      null
    );
  });
});
