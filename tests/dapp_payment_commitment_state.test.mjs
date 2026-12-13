import assert from 'node:assert/strict';
import test from 'node:test';
import { signedDappPaymentCommitmentState } from '../src/dapp-payment-commitment-state.js';

const requestId = 'payment-request-1';

test('reports a signed request index entry as committed without reading locks', async () => {
  let locksRead = false;
  const state = await signedDappPaymentCommitmentState(requestId, {
    readSignedRequests: async () => ({ [requestId]: { txid: 'a'.repeat(64) } }),
    readLocks: async () => { locksRead = true; return {}; },
  });
  assert.equal(state, true);
  assert.equal(locksRead, false);
});

test('reports an unsigned request only after both commitment sources are readable', async () => {
  assert.equal(await signedDappPaymentCommitmentState(requestId, {
    readSignedRequests: async () => ({}),
    readLocks: async () => ({ vault: { spendCommitment: { requestId } } }),
  }), false);
  assert.equal(await signedDappPaymentCommitmentState(requestId, {
    readSignedRequests: async () => ({}),
    readLocks: async () => ({ vault: { spendCommitment: { requestId, signedTransactionHex: '00' } } }),
  }), true);
});

test('does not classify a request as unsigned when either storage read fails', async () => {
  assert.equal(await signedDappPaymentCommitmentState(requestId, {
    readSignedRequests: async () => { throw new Error('local storage unavailable'); },
    readLocks: async () => ({}),
  }), null);
  assert.equal(await signedDappPaymentCommitmentState(requestId, {
    readSignedRequests: async () => ({}),
    readLocks: async () => { throw new Error('wallet locked'); },
  }), null);
});
