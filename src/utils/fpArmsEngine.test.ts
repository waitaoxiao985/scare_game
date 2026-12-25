import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeFpArmsCameraOffset,
  computeFpArmsVisibility,
  createInitialFpArmsQueueState,
  createInitialSprintStaminaState,
  FP_ARMS_REQUIRED_CLIPS,
  resolveFpLocomotionClip,
  SPRINT_STAMINA_CONFIG,
  stepFpArmsActionQueue,
  stepSprintStamina,
} from './fpArmsEngine';

test('resolveFpLocomotionClip maps stationary/walk/sprint to idle/walk/run', () => {
  assert.equal(resolveFpLocomotionClip({ isStationary: true, isSprinting: false }), 'idle');
  assert.equal(resolveFpLocomotionClip({ isStationary: true, isSprinting: true }), 'idle');
  assert.equal(resolveFpLocomotionClip({ isStationary: false, isSprinting: false }), 'walk');
  assert.equal(resolveFpLocomotionClip({ isStationary: false, isSprinting: true }), 'run');
});

test('computeFpArmsVisibility hides arms during wardrobe hide, door cutscene, and scares', () => {
  assert.equal(
    computeFpArmsVisibility({
      hidingWardrobe: false,
      doorFxActive: false,
      isPrologueJumpScare: false,
      isDeathScare: false,
    }),
    true
  );
  assert.equal(
    computeFpArmsVisibility({
      hidingWardrobe: true,
      doorFxActive: false,
      isPrologueJumpScare: false,
      isDeathScare: false,
    }),
    false
  );
  assert.equal(
    computeFpArmsVisibility({
      hidingWardrobe: false,
      doorFxActive: true,
      isPrologueJumpScare: false,
      isDeathScare: false,
    }),
    false
  );
  assert.equal(
    computeFpArmsVisibility({
      hidingWardrobe: false,
      doorFxActive: false,
      isPrologueJumpScare: true,
      isDeathScare: false,
    }),
    false
  );
  assert.equal(
    computeFpArmsVisibility({
      hidingWardrobe: false,
      doorFxActive: false,
      isPrologueJumpScare: false,
      isDeathScare: true,
    }),
    false
  );
});

test('computeFpArmsCameraOffset damps sway, respects reducedMotion, and dips slightly when torch is off', () => {
  const lit = computeFpArmsCameraOffset({
    swayRight: 0.04,
    swayUp: -0.02,
    flashEffectivelyOn: true,
    reducedMotion: false,
  });
  assert.equal(lit.x, 0.014);
  assert.equal(lit.y, -0.007);
  assert.equal(lit.z, 0);

  const offReduced = computeFpArmsCameraOffset({
    swayRight: 0.04,
    swayUp: 0.03,
    flashEffectivelyOn: false,
    reducedMotion: true,
  });
  assert.equal(offReduced.x, 0);
  assert.equal(offReduced.y, -0.014);
});

test('stepFpArmsActionQueue deduplicates seq, prioritizes discrete actions over flashlight_on, and clears on finish', () => {
  let q = createInitialFpArmsQueueState();

  // Trigger knock seq=1
  let step = stepFpArmsActionQueue(q, {
    incomingEvent: { seq: 1, action: 'knock' },
    justTurnedFlashlightOn: false,
    oneShotFinished: false,
  });
  assert.equal(step.triggerAction, 'knock');
  assert.equal(step.state.activeOneShot, 'knock');
  q = step.state;

  // Same seq=1 does not re-trigger, and flashlight_on does not interrupt active knock
  step = stepFpArmsActionQueue(q, {
    incomingEvent: { seq: 1, action: 'knock' },
    justTurnedFlashlightOn: true,
    oneShotFinished: false,
  });
  assert.equal(step.triggerAction, null);
  assert.equal(step.state.activeOneShot, 'knock');
  q = step.state;

  // Newer discrete action seq=2 supersedes cleanly
  step = stepFpArmsActionQueue(q, {
    incomingEvent: { seq: 2, action: 'pull_breaker' },
    justTurnedFlashlightOn: false,
    oneShotFinished: false,
  });
  assert.equal(step.triggerAction, 'pull_breaker');
  assert.equal(step.state.activeOneShot, 'pull_breaker');
  q = step.state;

  // Finishing clears activeOneShot, allowing next flashlight_on
  step = stepFpArmsActionQueue(q, {
    incomingEvent: { seq: 2, action: 'pull_breaker' },
    justTurnedFlashlightOn: true,
    oneShotFinished: true,
  });
  assert.equal(step.triggerAction, 'flashlight_on');
  assert.equal(step.state.activeOneShot, 'flashlight_on');

  assert.equal(FP_ARMS_REQUIRED_CLIPS.length, 7);
});

test('stepSprintStamina never oscillates walk<->run when holding Shift at 0 stamina until Shift is released & stamina recovers', () => {
  let state = createInitialSprintStaminaState();
  let flipsAfterExhausted = 0;
  let sawExhausted = false;

  // Hold Shift + W continuously for 12 full seconds at 60fps (720 frames)
  for (let i = 0; i < 720; i++) {
    const res = stepSprintStamina(state, { wantsMove: true, holdingShift: true, dt: 1 / 60 });
    state = res.state;
    if (sawExhausted && res.isSprinting) {
      flipsAfterExhausted += 1;
    }
    if (state.exhausted) {
      sawExhausted = true;
    }
  }
  assert.equal(sawExhausted, true, 'Must reach exhaustion when sprinting continuously');
  assert.equal(
    flipsAfterExhausted,
    0,
    'Holding Shift after exhaustion must stay cleanly in walk with ZERO run oscillation!'
  );
  assert.equal(state.mustReleaseShift, true);

  // Release Shift once after stamina has recovered past threshold -> can sprint cleanly again!
  const released = stepSprintStamina(state, { wantsMove: true, holdingShift: false, dt: 0.05 });
  assert.equal(released.state.mustReleaseShift, false);
  assert.ok(released.state.stamina >= SPRINT_STAMINA_CONFIG.recoverThreshold);
  assert.equal(released.state.exhausted, false);

  const reSprint = stepSprintStamina(released.state, { wantsMove: true, holdingShift: true, dt: 0.05 });
  assert.equal(reSprint.isSprinting, true);
});
