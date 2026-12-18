import assert from 'node:assert/strict';
import test from 'node:test';
import { observeBalanceCardForRefreshPosition } from '../src/home-refresh-position.js';

test('refresh indicators stay below the balance card as its height changes', () => {
  const card = { offsetHeight: 0 };
  const peek = { style: {} };
  const retry = { style: {} };
  let resize;
  class FakeResizeObserver {
    constructor(callback) { resize = callback; }
    observe() {}
  }

  observeBalanceCardForRefreshPosition(card, [peek, retry], FakeResizeObserver);
  assert.equal(peek.style.top, '8px');
  assert.equal(retry.style.top, '8px');

  card.offsetHeight = 446;
  resize();
  assert.equal(peek.style.top, '454px');
  assert.equal(retry.style.top, '454px');
});

test('refresh indicator positioning still initializes without ResizeObserver support', () => {
  const card = { offsetHeight: 176 };
  const peek = { style: {} };

  assert.equal(observeBalanceCardForRefreshPosition(card, [peek], null), null);
  assert.equal(peek.style.top, '184px');
});
