import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildTitleMenuItems,
  nextMenuFocusIndex,
  shouldShowOpeningReplayEntry,
} from './titleMenuNav';

test('nextMenuFocusIndex wraps forward and backward through the menu', () => {
  assert.equal(nextMenuFocusIndex(0, 4, 'ArrowDown'), 1);
  assert.equal(nextMenuFocusIndex(3, 4, 'ArrowDown'), 0);
  assert.equal(nextMenuFocusIndex(0, 4, 'ArrowRight'), 1);
  assert.equal(nextMenuFocusIndex(0, 4, 'ArrowUp'), 3);
  assert.equal(nextMenuFocusIndex(2, 4, 'ArrowLeft'), 1);
});

test('nextMenuFocusIndex handles Home/End and unknown keys', () => {
  assert.equal(nextMenuFocusIndex(2, 4, 'Home'), 0);
  assert.equal(nextMenuFocusIndex(1, 4, 'End'), 3);
  assert.equal(nextMenuFocusIndex(1, 4, 'Tab'), null);
  assert.equal(nextMenuFocusIndex(1, 4, 'Enter'), null);
});

test('nextMenuFocusIndex starts from the right edge when focus is not on an item', () => {
  assert.equal(nextMenuFocusIndex(null, 4, 'ArrowDown'), 0);
  assert.equal(nextMenuFocusIndex(null, 4, 'ArrowUp'), 3);
  assert.equal(nextMenuFocusIndex(-1, 4, 'ArrowRight'), 0);
  assert.equal(nextMenuFocusIndex(9, 4, 'ArrowLeft'), 3);
});

test('nextMenuFocusIndex refuses empty or invalid menus', () => {
  assert.equal(nextMenuFocusIndex(0, 0, 'ArrowDown'), null);
  assert.equal(nextMenuFocusIndex(0, -3, 'ArrowUp'), null);
  assert.equal(nextMenuFocusIndex(0, Number.NaN, 'ArrowDown'), null);
});

test('shouldShowOpeningReplayEntry enables replay button only outside webDownloadOnly with handler', () => {
  assert.equal(
    shouldShowOpeningReplayEntry({ webDownloadOnly: false, hasReplayOpeningHandler: true }),
    true
  );
  assert.equal(
    shouldShowOpeningReplayEntry({ webDownloadOnly: true, hasReplayOpeningHandler: true }),
    false
  );
  assert.equal(
    shouldShowOpeningReplayEntry({ webDownloadOnly: false, hasReplayOpeningHandler: false }),
    false
  );
});

test('buildTitleMenuItems hides multiplayer by default and appends it after start when enabled', () => {
  const defaultItems = buildTitleMenuItems({ showTutorial: false, isDesktop: false });
  assert.deepEqual(
    defaultItems.map((item) => item.id),
    ['start', 'archive', 'settings']
  );

  const mpItems = buildTitleMenuItems({
    showTutorial: false,
    isDesktop: true,
    hasMultiplayerHandler: true,
  });
  assert.deepEqual(
    mpItems.map((item) => item.id),
    ['start', 'multiplayer', 'archive', 'settings', 'quit']
  );
  assert.equal(mpItems[0].id, 'start');
  assert.equal(mpItems[0].isPrimary, true);
  assert.equal(mpItems[0].dataStart, true);
  assert.equal(mpItems[1].label, '联机模式 · 百鬼夜签');
  assert.equal(mpItems[1].testId, 'open-multiplayer-btn');
  assert.equal(mpItems[1].isPrimary, false);
  assert.equal(mpItems[1].navStart, true);
});
