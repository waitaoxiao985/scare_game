import assert from 'node:assert/strict';
import test from 'node:test';
import { nextMenuFocusIndex } from './titleMenuNav';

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
