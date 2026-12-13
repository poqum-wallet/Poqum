import assert from 'node:assert/strict';
import test from 'node:test';
import { isCurrentDappPaymentConnection } from '../src/dapp-payment-authority.js';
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
