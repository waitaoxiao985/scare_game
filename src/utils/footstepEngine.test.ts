import test from 'node:test';
import assert from 'node:assert/strict';
import {
  advanceStepCadence,
  computeFootstepPitchScale,
  FOOTSTEP_CADENCE_RAD,
  pickRandomFootstep,
  type FootstepVariant,
} from './footstepEngine';

test('pickRandomFootstep covers concrete floor, damp floor, and distant creak', () => {
  const seen = new Set<FootstepVariant>();
  const samples = [0.05, 0.25, 0.55, 0.72, 0.88, 0.96];
  for (const s of samples) {
    seen.add(pickRandomFootstep(null, () => s));
  }
  assert.equal(seen.has('concrete floor'), true);
  assert.equal(seen.has('damp floor'), true);
  assert.equal(seen.has('distant creak'), true);
});

test('pickRandomFootstep never repeats distant creak twice in a row', () => {
  for (const s of [0.01, 0.45, 0.85, 0.99]) {
    const next = pickRandomFootstep('distant creak', () => s);
    assert.notEqual(next, 'distant creak');
  }
});

test('computeFootstepPitchScale stays within organic ±8 percent range', () => {
  assert.equal(computeFootstepPitchScale(() => 0), 0.92);
  assert.equal(computeFootstepPitchScale(() => 0.5), 1);
  assert.equal(computeFootstepPitchScale(() => 1), 1.08);
});

test('advanceStepCadence triggers footfalls when accumulated walk phase crosses PI', () => {
  const step1 = advanceStepCadence(0, FOOTSTEP_CADENCE_RAD * 0.6);
  assert.equal(step1.didStep, false);

  const step2 = advanceStepCadence(step1.nextPhase, FOOTSTEP_CADENCE_RAD * 0.6);
  assert.equal(step2.didStep, true);
  assert.ok(step2.nextPhase >= 0 && step2.nextPhase < FOOTSTEP_CADENCE_RAD);
});
