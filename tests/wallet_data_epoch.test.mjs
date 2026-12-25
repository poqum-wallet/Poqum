import assert from 'node:assert/strict';
import test from 'node:test';
import { createWalletDataEpoch } from '../src/wallet-data-epoch.js';

function memoryStorage(initial = {}) {
  const data = structuredClone(initial);
  return {
    data,
    get: async (key) => ({ [key]: structuredClone(data[key]) }),
    set: async (value) => Object.assign(data, structuredClone(value)),
  };
}

test('wallet data epoch initializes once and survives a worker restart', async () => {
  const storage = memoryStorage();
  const first = createWalletDataEpoch(storage, 'epoch', () => 'epoch-one');
  assert.equal(await first.get(), 'epoch-one');
  const restarted = createWalletDataEpoch(storage, 'epoch', () => 'unexpected');
  assert.equal(await restarted.get(), 'epoch-one');
});

test('advancing the epoch persists a new value for restarted workers', async () => {
  const storage = memoryStorage({ epoch: 'epoch-one' });
  let nextId = 0;
  const first = createWalletDataEpoch(storage, 'epoch', () => `epoch-${++nextId + 1}`);
  assert.equal(await first.advance(), 'epoch-2');
  const restarted = createWalletDataEpoch(storage, 'epoch', () => 'unexpected');
  assert.equal(await restarted.get(), 'epoch-2');
});

test('a failed epoch rotation leaves the current epoch intact', async () => {
  const storage = memoryStorage({ epoch: 'epoch-one' });
  storage.set = async () => { throw new Error('Storage unavailable'); };
  const epochs = createWalletDataEpoch(storage, 'epoch', () => 'epoch-two');
  await assert.rejects(epochs.advance(), /Storage unavailable/);
  assert.equal(await epochs.get(), 'epoch-one');
});

test('a failed initial epoch save can be retried', async () => {
  const storage = memoryStorage();
  let attempts = 0;
  storage.set = async (value) => {
    attempts += 1;
    if (attempts === 1) throw new Error('Storage unavailable');
    Object.assign(storage.data, structuredClone(value));
  };
  const epochs = createWalletDataEpoch(storage, 'epoch', () => 'epoch-one');
  await assert.rejects(epochs.get(), /Storage unavailable/);
  assert.equal(await epochs.get(), 'epoch-one');
  assert.equal(attempts, 2);
});
