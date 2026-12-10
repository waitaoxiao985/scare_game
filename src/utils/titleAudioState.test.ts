import assert from 'node:assert/strict';
import test from 'node:test';
import {
  resolveTitleAudioSync,
  shouldTriggerTitleGestureAudio,
} from './titleAudioState.ts';

test('resolveTitleAudioSync stays idle before first user gesture on title boot', () => {
  const plan = resolveTitleAudioSync({
    phase: 'title',
    bootComplete: true,
    hasUserGesture: false,
    titleAudioDismissed: false,
    audioOn: false,
    contextUnlocked: false,
  });
  assert.deepEqual(plan, { titleBgmAction: 'none', nextAudioOn: null });
});

test('resolveTitleAudioSync waits for bootComplete even if user clicked during boot', () => {
  const duringBoot = resolveTitleAudioSync({
    phase: 'title',
    bootComplete: false,
    hasUserGesture: true,
    titleAudioDismissed: false,
    audioOn: false,
    contextUnlocked: true,
  });
  assert.deepEqual(duringBoot, { titleBgmAction: 'none', nextAudioOn: null });

  const afterBoot = resolveTitleAudioSync({
    phase: 'title',
    bootComplete: true,
    hasUserGesture: true,
    titleAudioDismissed: false,
    audioOn: false,
    contextUnlocked: true,
  });
  assert.deepEqual(afterBoot, { titleBgmAction: 'start', nextAudioOn: true });
});

test('resolveTitleAudioSync respects explicit user dismissal on title and pause menu', () => {
  const dismissed = resolveTitleAudioSync({
    phase: 'title',
    bootComplete: true,
    hasUserGesture: true,
    titleAudioDismissed: true,
    audioOn: false,
    contextUnlocked: true,
  });
  assert.deepEqual(dismissed, { titleBgmAction: 'stop', nextAudioOn: null });

  const dismissedWhileAudioOn = resolveTitleAudioSync({
    phase: 'title',
    bootComplete: true,
    hasUserGesture: true,
    titleAudioDismissed: true,
    audioOn: true,
    contextUnlocked: true,
  });
  assert.deepEqual(dismissedWhileAudioOn, { titleBgmAction: 'stop', nextAudioOn: false });
});

test('resolveTitleAudioSync fades out title BGM when leaving title phase', () => {
  for (const phase of ['intro', 'playing', 'paused', 'gameover'] as const) {
    const plan = resolveTitleAudioSync({
      phase,
      bootComplete: true,
      hasUserGesture: true,
      titleAudioDismissed: false,
      audioOn: true,
      contextUnlocked: true,
    });
    assert.deepEqual(plan, { titleBgmAction: 'stop', nextAudioOn: null });
  }
});

test('resolveTitleAudioSync resumes title BGM when returning from gameover if not dismissed', () => {
  const plan = resolveTitleAudioSync({
    phase: 'title',
    bootComplete: true,
    hasUserGesture: false,
    titleAudioDismissed: false,
    audioOn: true,
    contextUnlocked: true,
  });
  assert.deepEqual(plan, { titleBgmAction: 'start', nextAudioOn: true });
});

test('shouldTriggerTitleGestureAudio skips audio toggle, start buttons, and bare Enter/Space', () => {
  assert.equal(
    shouldTriggerTitleGestureAudio({
      isAudioToggleTarget: true,
      isStartActionTarget: false,
    }),
    false
  );
  assert.equal(
    shouldTriggerTitleGestureAudio({
      isAudioToggleTarget: false,
      isStartActionTarget: true,
    }),
    false
  );
  assert.equal(
    shouldTriggerTitleGestureAudio({
      isAudioToggleTarget: false,
      isStartActionTarget: false,
      key: 'Enter',
      targetIsInteractiveControl: false,
    }),
    false
  );
  assert.equal(
    shouldTriggerTitleGestureAudio({
      isAudioToggleTarget: false,
      isStartActionTarget: false,
      key: ' ',
      targetIsInteractiveControl: true,
    }),
    true
  );
  assert.equal(
    shouldTriggerTitleGestureAudio({
      isAudioToggleTarget: false,
      isStartActionTarget: false,
      key: 'f',
      targetIsInteractiveControl: false,
    }),
    true
  );
});
