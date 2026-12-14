import assert from 'node:assert/strict';
import test from 'node:test';
import { maximumRecipientSats } from '../src/send-amount.js';

test('Max sends all input value after the estimated fee', () => {
  assert.equal(maximumRecipientSats(21_669, 1_179), 20_490);
});

test('Max is unavailable when the fee leaves no valid recipient output', () => {
  assert.equal(maximumRecipientSats(1_000, 1_000), 0);
  assert.equal(maximumRecipientSats(1_545, 1_000), 0);
});
