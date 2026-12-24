import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatClockForFloor,
  isDoorTransitionDisabledFromUrl,
  parseCorruptIntroFromUrl,
  parseDebugAllMetersFromUrl,
  parseDisableRandomTriggersFromUrl,
  parseDoorTransitionForcedCauseFromUrl,
  parseInitialBatteryFromUrl,
  parseInitialFloorFromUrl,
  parseInitialStressFromUrl,
  parseInitialTabooFromUrl,
} from './corridorUrlParams';

describe('corridorUrlParams', () => {
  it('clamps battery, stress, and floor safely', () => {
    assert.equal(parseInitialBatteryFromUrl(''), 100);
    assert.equal(parseInitialBatteryFromUrl('?battery=42.567'), 42.57);
    assert.equal(parseInitialBatteryFromUrl('?battery=-10'), 0);
    assert.equal(parseInitialBatteryFromUrl('?battery=999'), 100);

    assert.equal(parseInitialStressFromUrl(''), 0);
    assert.equal(parseInitialStressFromUrl('?stress=0.65'), 0.65);
    assert.equal(parseInitialStressFromUrl('?stress=3'), 1);

    assert.equal(parseInitialFloorFromUrl(''), 1);
    assert.equal(parseInitialFloorFromUrl('?floor=6'), 6);
    assert.equal(parseInitialFloorFromUrl('?floor=99'), 7);
    assert.equal(parseInitialFloorFromUrl('?floor=-2'), 1);
  });

  it('parses taboo and automation debug flags', () => {
    assert.equal(parseInitialTabooFromUrl(''), null);
    assert.equal(parseInitialTabooFromUrl('?taboo=red')?.type, 'red_light_freeze');
    assert.equal(parseInitialTabooFromUrl('?taboo=opera')?.type, 'opera_look_down');

    assert.equal(parseDebugAllMetersFromUrl('?debugmeters=1'), true);
    assert.equal(parseDebugAllMetersFromUrl(''), false);
    assert.equal(parseDisableRandomTriggersFromUrl('?notriggers=1'), true);
    assert.equal(isDoorTransitionDisabledFromUrl('?doortransition=0'), true);
    assert.equal(isDoorTransitionDisabledFromUrl('?skipboot=1'), true);
    assert.equal(isDoorTransitionDisabledFromUrl(''), false);
    assert.equal(parseDoorTransitionForcedCauseFromUrl('?doortransition=swap'), 'floor_swap');
    assert.equal(parseDoorTransitionForcedCauseFromUrl('?doortransition=0'), null);
    assert.equal(parseCorruptIntroFromUrl('?corruptintro=1'), true);
    assert.equal(parseCorruptIntroFromUrl('?corruptintro=0'), false);
    assert.equal(parseCorruptIntroFromUrl('?autostart=1'), false);
    assert.equal(parseCorruptIntroFromUrl(''), false);
  });

  it('formats 1F to 7F patrol clock monotonically', () => {
    assert.equal(formatClockForFloor(1), '1999-11-27 00:05');
    assert.equal(formatClockForFloor(7), '1999-11-27 05:55');
  });
});
