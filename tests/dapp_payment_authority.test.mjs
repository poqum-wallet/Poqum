import assert from 'node:assert/strict';
import test from 'node:test';
import { isCurrentDappPaymentConnection } from '../src/dapp-payment-authority.js';

const pending = { origin: 'https://shop.example', connectionId: 'connection-1' };

test('accepts only the live connection instance that opened the payment request', () => {
  assert.equal(isCurrentDappPaymentConnection(pending, {
    origin: pending.origin,
    connectionId: pending.connectionId,
  }), true);
  assert.equal(isCurrentDappPaymentConnection(pending, null), false);
  assert.equal(isCurrentDappPaymentConnection(pending, {
    origin: pending.origin,
    connectionId: 'connection-2',
  }), false);
  assert.equal(isCurrentDappPaymentConnection(pending, {
    origin: 'https://other.example',
    connectionId: pending.connectionId,
  }), false);
});

test('rejects legacy pending requests without a connection identity', () => {
  assert.equal(isCurrentDappPaymentConnection(
    { origin: pending.origin },
    { origin: pending.origin, connectionId: 'connection-1' },
  ), false);
});
