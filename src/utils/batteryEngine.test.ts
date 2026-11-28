import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyBatteryPickup,
  BATTERY_CONFIG,
  canCollectPickup,
  computeFlashlightOutput,
  computeLowBatteryWarningState,
  drainBattery,
  estimateBatteryRemainingSec,
  findNearestPickup,
  INITIAL_BATTERY_PICKUPS,
  isPlayerInDarkness,
} from './batteryEngine';

test('drainBattery depletes only when flashlight is on and clamps at zero', () => {
  const afterFiveSec = drainBattery(100, true, 5);
  assert.equal(afterFiveSec, Number((100 - BATTERY_CONFIG.drainPerSec * 5).toFixed(2)));

  const unchangedWhenOff = drainBattery(afterFiveSec, false, 10);
  assert.equal(unchangedWhenOff, afterFiveSec);

  const floored = drainBattery(2, true, 5);
  assert.equal(floored, 0);
});

test('applyBatteryPickup restores charge and caps at 100 percent', () => {
  assert.equal(applyBatteryPickup(20, 35), 55);
  assert.equal(applyBatteryPickup(82, 35), 100);
  assert.equal(applyBatteryPickup(0, 35), 35);
});

test('estimateBatteryRemainingSec computes whole seconds remaining at active drain rate', () => {
  assert.equal(estimateBatteryRemainingSec(0), 0);
  assert.equal(estimateBatteryRemainingSec(100, 2), 50);
  assert.ok(estimateBatteryRemainingSec(100) > estimateBatteryRemainingSec(25));
});

test('computeFlashlightOutput fades intensity, narrows range, and warms filament as battery drains', () => {
  const full = computeFlashlightOutput(100, true, 1.0);
  const low = computeFlashlightOutput(20, true, 1.0);
  const critical = computeFlashlightOutput(6, true, 1.0);
  const dead = computeFlashlightOutput(0, true, 1.0);
  const switchedOff = computeFlashlightOutput(90, false, 1.0);

  assert.equal(full.effectiveOn, true);
  assert.equal(full.intensityMultiplier, 1);
  assert.equal(full.rangeMultiplier, 1);
  assert.equal(low.isLow, true);
  assert.equal(low.isCritical, false);
  assert.ok(low.intensityMultiplier < full.intensityMultiplier);
  assert.ok(low.warmthShift > full.warmthShift);
  assert.ok(low.rangeMultiplier < full.rangeMultiplier);
  assert.equal(critical.isCritical, true);
  assert.ok(critical.intensityMultiplier < low.intensityMultiplier);
  assert.ok(critical.warmthShift > low.warmthShift);
  assert.equal(dead.effectiveOn, false);
  assert.equal(dead.intensityMultiplier, 0);
  assert.equal(dead.isDead, true);
  assert.equal(switchedOff.effectiveOn, false);
  assert.equal(switchedOff.intensityMultiplier, 0);
});

test('computeLowBatteryWarningState triggers strictly below 15% when lit, accelerates urgency, and produces sputter flicker dips', () => {
  assert.equal(BATTERY_CONFIG.criticalThreshold, 15);

  // At or above 15%, off, or depleted -> warning stays inactive
  assert.equal(computeLowBatteryWarningState(15, true, 1.0).isWarningActive, false);
  assert.equal(computeLowBatteryWarningState(14.5, false, 1.0).isWarningActive, false);
  assert.equal(computeLowBatteryWarningState(0, true, 1.0).isWarningActive, false);

  // Strictly below 15% while flashlight is on -> active with accelerating cadence
  const mild = computeLowBatteryWarningState(14, true, 1.0);
  const severe = computeLowBatteryWarningState(3, true, 1.0);
  assert.equal(mild.isWarningActive, true);
  assert.equal(severe.isWarningActive, true);
  assert.ok(severe.severity > mild.severity);
  assert.ok(severe.warningIntervalMs < mild.warningIntervalMs);

  // Sampling over 2 seconds produces real erratic sputter dips & cone contraction
  let maxDip = 0;
  let minCone = 1;
  for (let t = 0; t < 2.0; t += 0.05) {
    const out = computeFlashlightOutput(8, true, t);
    if (out.flickerDip > maxDip) maxDip = out.flickerDip;
    if (out.coneMultiplier < minCone) minCone = out.coneMultiplier;
  }
  assert.ok(maxDip >= 0.7, `expected sharp sputter dip >= 0.7, got ${maxDip}`);
  assert.ok(minCone < 0.9, `expected spotlight cone contraction < 0.9, got ${minCone}`);
});

test('isPlayerInDarkness returns true when flashlight is off or battery is depleted', () => {
  assert.equal(isPlayerInDarkness(true, 45), false);
  assert.equal(isPlayerInDarkness(false, 45), true);
  assert.equal(isPlayerInDarkness(true, 0), true);
});

test('findNearestPickup and canCollectPickup validate reach and ignore collected batteries', () => {
  const nearFirst = findNearestPickup(0.85, 1.0, INITIAL_BATTERY_PICKUPS, new Set());
  assert.ok(nearFirst);
  assert.equal(nearFirst.pickup.id, 'bat-near-right');

  const afterCollect = findNearestPickup(
    0.85,
    1.0,
    INITIAL_BATTERY_PICKUPS,
    new Set(['bat-near-right'])
  );
  assert.equal(afterCollect, null);

  // Direct 3D raycast interaction within reach succeeds, rejects when too far or already collected
  const rayHit = canCollectPickup('bat-foyer-mailbox', 0, 4.95, INITIAL_BATTERY_PICKUPS, new Set());
  assert.ok(rayHit && rayHit.id === 'bat-foyer-mailbox');

  const tooFar = canCollectPickup('bat-east-stair', 0, 4.95, INITIAL_BATTERY_PICKUPS, new Set());
  assert.equal(tooFar, null);

  const alreadyCollected = canCollectPickup(
    'bat-foyer-mailbox',
    0,
    4.95,
    INITIAL_BATTERY_PICKUPS,
    new Set(['bat-foyer-mailbox'])
  );
  assert.equal(alreadyCollected, null);
});
