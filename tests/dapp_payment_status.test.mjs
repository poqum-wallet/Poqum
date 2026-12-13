import assert from 'node:assert/strict';
import test from 'node:test';
import { isStatusCheckOnly, updateStatusCheckTimestamp } from '../src/dapp-payment-id.js';

test('timestamp-only explorer check does not claim that a spend was broadcast', () => {
  const locks = {
    vault: {
      spentBy: undefined,
      lock: { spent_by: undefined },
      spendCommitment: { state: 'signed', txid: 'a'.repeat(64), lastStatusCheckAt: 10 },
    },
  };

  const message = { checkedAt: 20 };
  assert.equal(isStatusCheckOnly(message), true);
  updateStatusCheckTimestamp(locks, ['vault'], message.checkedAt);

  assert.equal(locks.vault.spendCommitment.lastStatusCheckAt, 20);
  assert.equal(locks.vault.spendCommitment.state, 'signed');
  assert.equal(locks.vault.spentBy, undefined);
  assert.equal(locks.vault.lock.spent_by, undefined);
});

test('explorer confirmation status and broadcast updates are not timestamp-only checks', () => {
  assert.equal(isStatusCheckOnly({ checkedAt: 20, confirmed: false }), false);
  assert.equal(isStatusCheckOnly({ checkedAt: 20, confirmed: true }), false);
  assert.equal(isStatusCheckOnly({ checkedAt: '20' }), false);
  assert.equal(isStatusCheckOnly({ checkedAt: null }), false);
});

test('status check timestamp only advances for valid newer timestamps', () => {
  const locks = { vault: { spendCommitment: { lastStatusCheckAt: 20, state: 'signed' } } };
  updateStatusCheckTimestamp(locks, ['vault'], 15);
  updateStatusCheckTimestamp(locks, ['vault'], Number.NaN);

  assert.equal(locks.vault.spendCommitment.lastStatusCheckAt, 20);
  assert.equal(locks.vault.spendCommitment.state, 'signed');
});
