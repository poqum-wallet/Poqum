import assert from 'node:assert/strict';
import test from 'node:test';
import {
  bindPendingDappConnection,
  isActivePendingDappRequest,
  isPendingDappRequestForConnection,
  matchesPendingDappConnectionCancellation,
} from '../src/dapp-pending-state.js';

test('signed requests without a live requester do not remain in the active approval queue', () => {
  assert.equal(isActivePendingDappRequest({ kind: 'payment' }), true);
  assert.equal(isActivePendingDappRequest({ kind: 'payment', requesterUnavailable: true }), false);
  assert.equal(isActivePendingDappRequest({ kind: 'payment', invalidated: true }), false);
});

test('disconnect cancellation matches only request IDs from the same tab and origin', () => {
  const pending = { tabId: 7, origin: 'https://dapp.example', clientRequestId: 'request-1' };
  const cancellation = { tabId: 7, origin: 'https://dapp.example', requestIds: ['request-1'] };

  assert.equal(matchesPendingDappConnectionCancellation(pending, cancellation), true);
  assert.equal(matchesPendingDappConnectionCancellation(pending, { ...cancellation, tabId: 8 }), false);
  assert.equal(matchesPendingDappConnectionCancellation(pending, { ...cancellation, origin: 'https://other.example' }), false);
  assert.equal(matchesPendingDappConnectionCancellation(pending, { ...cancellation, requestIds: ['request-2'] }), false);
});

test('connection approval binds its ID before revocation can match the pending request', () => {
  const pending = { tabId: 7, origin: 'https://dapp.example' };

  bindPendingDappConnection(pending, 'connection-2');

  assert.equal(isPendingDappRequestForConnection(pending, 7, 'connection-2'), true);
  assert.equal(isPendingDappRequestForConnection(pending, 7, 'connection-1'), false);
  assert.equal(isPendingDappRequestForConnection(pending, 8, 'connection-2'), false);
});
