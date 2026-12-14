import assert from 'node:assert/strict';
import test from 'node:test';
import { formatHiddenHistoryAmount, formatHistoryAmount, formatSignedHistoryAmount } from '../src/history-amount.js';

test('history amount follows the selected sats or coin unit', () => {
  assert.equal(formatHistoryAmount(14_900, { showSats: true }), '14,900 sats');
  assert.equal(formatHistoryAmount(14_900, { networkId: 'mainnet' }), '0.00014900 BTC');
  assert.equal(formatHistoryAmount(14_900), '0.00014900 tBTC');
});

test('signed and hidden history amounts preserve direction and selected unit', () => {
  assert.equal(formatSignedHistoryAmount(14_900, 'received', { showSats: true }), '+14,900 sats');
  assert.equal(formatSignedHistoryAmount(14_900, 'sent', { networkId: 'mainnet' }), '−0.00014900 BTC');
  assert.equal(formatHiddenHistoryAmount({ showSats: true }), '•••••• sats');
  assert.equal(formatHiddenHistoryAmount({ networkId: 'mainnet' }), '•••••••• BTC');
});
