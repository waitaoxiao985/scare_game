import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeFpArmsCameraOffset,
  computeFpArmsVisibility,
  createInitialFpArmsQueueState,
  FP_ARMS_REQUIRED_CLIPS,
  resolveFpLocomotionClip,
  stepFpArmsActionQueue,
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
