import test from 'node:test';
import assert from 'node:assert/strict';
import {
  advanceAcuteStress,
  advanceCardiacOverload,
  applyBatteryCalmRelief,
  canPlayHeartbeat,
  computeHeartbeatState,
  HEARTBEAT_CONFIG,
} from './heartbeatEngine';

test('heartbeat starts calm with resting BPM and low volume at patrol entry', () => {
  const state = computeHeartbeatState({
    corridorElapsedSec: 0,
    triggerTimestampsMs: [],
    nowMs: 100_000,
  });
  assert.equal(state.bpm, HEARTBEAT_CONFIG.minBpm);
  assert.equal(state.volume, HEARTBEAT_CONFIG.minVolume);
  assert.equal(state.level, 'calm');
  assert.equal(state.isCriticalOverload, false);
  assert.equal(state.intervalMs, Math.round(60_000 / HEARTBEAT_CONFIG.minBpm));
});

test('staying longer in the corridor increases BPM without unfairly crossing 180 BPM on dwell alone', () => {
  const t0 = computeHeartbeatState({ corridorElapsedSec: 0, triggerTimestampsMs: [], nowMs: 100_000 });
  const t30 = computeHeartbeatState({ corridorElapsedSec: 30, triggerTimestampsMs: [], nowMs: 130_000 });
  const t120 = computeHeartbeatState({ corridorElapsedSec: 120, triggerTimestampsMs: [], nowMs: 220_000 });

  assert.ok(t30.bpm > t0.bpm);
  assert.ok(t120.bpm > t30.bpm);
  assert.ok(t120.bpm < HEARTBEAT_CONFIG.lethalBpmThreshold, 'Passive dwell alone should stay below lethal 180 BPM');
});

test('staring directly at the pale ghost spikes acute stress past 180 BPM; standstill and battery pickup calm it down', () => {
  // Moving while staring straight at her -> rapid spike (the lethal behaviour)
  let stress = 0.1;
  for (let i = 0; i < 20; i++) {
    stress = advanceAcuteStress(stress, {
      ghostGazeIntensity: 0.92,
      ghostDistance: 3.6,
      activeTrigger: false,
      isStationary: false,
      inDarkness: false,
      dtSec: 0.1,
    });
  }
  assert.ok(stress >= 0.95, `Expected high acute stress after ghost stare, got ${stress}`);

  // Freezing in place while staring climbs more gently (panic-freeze is forgiving)
  let frozen = 0.1;
  for (let i = 0; i < 20; i++) {
    frozen = advanceAcuteStress(frozen, {
      ghostGazeIntensity: 0.92,
      ghostDistance: 3.6,
      activeTrigger: false,
      isStationary: true,
      inDarkness: false,
      dtSec: 0.1,
    });
  }
  assert.ok(frozen < stress, `Expected freezing to climb slower than moving (${frozen} vs ${stress})`);

  const peakHb = computeHeartbeatState({
    corridorElapsedSec: 25,
    triggerTimestampsMs: [198_000],
    nowMs: 200_000,
    acuteStress: stress,
    ghostGazeIntensity: 0.92,
  });
  assert.ok(
    peakHb.bpm >= HEARTBEAT_CONFIG.lethalBpmThreshold,
    `Expected BPM >= 180 during sustained ghost stare, got ${peakHb.bpm}`
  );
  assert.equal(peakHb.isCriticalOverload, true);
  assert.equal(peakHb.level, 'critical');

  // Picking up a battery gives immediate calming drop
  const afterBattery = applyBatteryCalmRelief(stress);
  assert.ok(afterBattery <= stress - HEARTBEAT_CONFIG.batteryCalmDrop + 1e-4);

  // Standing still & looking away calms acute stress further
  let calmed = afterBattery;
  for (let i = 0; i < 30; i++) {
    calmed = advanceAcuteStress(calmed, {
      ghostGazeIntensity: 0,
      ghostDistance: Infinity,
      activeTrigger: false,
      isStationary: true,
      inDarkness: false,
      dtSec: 0.1,
    });
  }
  assert.ok(calmed < afterBattery - 0.35, `Expected standstill calming, got ${calmed}`);
});

test('advanceCardiacOverload triggers sudden cardiac death after the configured lethal hold at >=180 BPM and decays below 180', () => {
  let overload = 0;
  const hold = HEARTBEAT_CONFIG.lethalHoldSeconds;

  // Just under the lethal hold at 184 BPM -> critical warning, not yet dead
  const preSteps = Math.floor((hold - 0.5) / 0.1);
  for (let i = 0; i < preSteps; i++) {
    const step = advanceCardiacOverload(overload, 184, 0.1);
    overload = step.overloadSec;
    assert.equal(step.isCardiacArrest, false);
  }
  assert.ok(Math.abs(overload - preSteps * 0.1) < 0.05);

  // Drop below 180 BPM for 1.0s -> overload drains smoothly
  const cooled = advanceCardiacOverload(overload, 162, 1.0);
  assert.ok(cooled.overloadSec < overload - 1.0);
  assert.equal(cooled.isCardiacArrest, false);

  // Hold >= 180 BPM for the full lethal hold from 0 -> triggers cardiac arrest Game Over
  let lethalTimer = 0;
  let arrested = false;
  const lethalSteps = Math.ceil(hold / 0.1);
  for (let i = 0; i < lethalSteps; i++) {
    const step = advanceCardiacOverload(lethalTimer, 182, 0.1);
    lethalTimer = step.overloadSec;
    arrested = step.isCardiacArrest;
  }
  assert.equal(arrested, true);
  assert.equal(lethalTimer, HEARTBEAT_CONFIG.lethalHoldSeconds);
});

test('canPlayHeartbeat permits playback only during unobstructed playing phase', () => {
  assert.equal(canPlayHeartbeat('playing', false, false), true);
  assert.equal(canPlayHeartbeat('title', false, false), false);
  assert.equal(canPlayHeartbeat('paused', false, false), false);
  assert.equal(canPlayHeartbeat('gameover', false, false), false);
  assert.equal(canPlayHeartbeat('playing', true, false), false);
  assert.equal(canPlayHeartbeat('playing', false, true), false);
});

test('advanceAcuteStress exempts darkness penalty and boosts calm recovery by 1.35x when isHiding is true', () => {
  const startStress = 0.8;
  const dtSec = 1.0;

  const normalLight = advanceAcuteStress(startStress, {
    ghostGazeIntensity: 0,
    ghostDistance: Infinity,
    activeTrigger: false,
    isStationary: true,
    inDarkness: false,
    dtSec,
  });
  const normalDark = advanceAcuteStress(startStress, {
    ghostGazeIntensity: 0,
    ghostDistance: Infinity,
    activeTrigger: false,
    isStationary: true,
    inDarkness: true,
    dtSec,
  });
  const hidingDark = advanceAcuteStress(startStress, {
    ghostGazeIntensity: 0,
    ghostDistance: Infinity,
    activeTrigger: false,
    isStationary: true,
    inDarkness: true,
    dtSec,
    isHiding: true,
  });

  const lightDrop = Number((startStress - normalLight).toFixed(4));
  const darkDrop = Number((startStress - normalDark).toFixed(4));
  const hidingDrop = Number((startStress - hidingDark).toFixed(4));

  assert.ok(darkDrop < lightDrop, 'Outside darkness should penalize calm recovery');
  assert.equal(
    hidingDrop,
    Number((HEARTBEAT_CONFIG.standstillCalmRatePerSec * 1.35 * dtSec).toFixed(4)),
    'Wardrobe hiding should exempt darkness penalty and recover at 1.35x rate'
  );
});
