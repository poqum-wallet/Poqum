import assert from 'node:assert/strict';
import test from 'node:test';
import { isCurrentDappPaymentConnection, isLiveDappPaymentRequester } from '../src/dapp-payment-authority.js';
import { createDappConnectionWriteQueue } from '../src/dapp-connection-queue.js';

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

test('only delivers a replay to the original requester while its exact connection is live', () => {
  const requester = { ...pending, tabId: 7, resolve() {} };
  assert.equal(isLiveDappPaymentRequester(requester, {
    7: { origin: requester.origin, connectionId: requester.connectionId },
  }), true);
  assert.equal(isLiveDappPaymentRequester(requester, {
    7: { origin: requester.origin, connectionId: 'revoked-connection' },
  }), false);
  assert.equal(isLiveDappPaymentRequester({ ...requester, resolve: null }, {
    7: { origin: requester.origin, connectionId: requester.connectionId },
  }), false);
});

test('a same-key replay and disconnect have one serialized authorization order', async () => {
  const queue = createDappConnectionWriteQueue();
  const request = { origin: 'https://shop.example', connectionId: 'connection-1' };
  let connection = { origin: request.origin, connectionId: request.connectionId };
  let startReplay;
  let continueReplay;
  const replayStarted = new Promise((resolve) => { startReplay = resolve; });
  const replayCanFinish = new Promise((resolve) => { continueReplay = resolve; });

  const replay = queue.run(async () => {
    startReplay();
    await replayCanFinish;
    assert.equal(isCurrentDappPaymentConnection(request, connection), true);
    return 'saved signed transaction';
  });
  await replayStarted;
  const disconnect = queue.run(() => { connection = null; });
  continueReplay();

  assert.equal(await replay, 'saved signed transaction');
  await disconnect;
  await assert.rejects(queue.run(async () => {
    assert.equal(isCurrentDappPaymentConnection(request, connection), false);
    throw new Error('This site is no longer connected to Poqum.');
  }), /no longer connected/);
});

test('a failed connection write does not block later disconnects', async () => {
  const queue = createDappConnectionWriteQueue();
  await assert.rejects(queue.run(() => { throw new Error('storage failed'); }), /storage failed/);
  let disconnected = false;
  await queue.run(() => { disconnected = true; });
  assert.equal(disconnected, true);
});

test('connection readers observe the previous state when approval cleanup fails', async () => {
  const queue = createDappConnectionWriteQueue();
  let connection = 'previous';
  let releaseCleanup;
  let announceWrite;
  const writeStarted = new Promise((resolve) => { announceWrite = resolve; });
  const cleanupCanFinish = new Promise((resolve) => { releaseCleanup = resolve; });

  const approval = queue.run(async () => {
    connection = 'new';
    announceWrite();
    try {
      await cleanupCanFinish;
      throw new Error('pending cleanup failed');
    } catch (error) {
      connection = 'previous';
      throw error;
    }
  });
  await writeStarted;
  const reader = queue.run(() => connection);
  releaseCleanup();
  await assert.rejects(approval, /pending cleanup failed/);
  assert.equal(await reader, 'previous');
});
