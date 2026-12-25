import assert from 'node:assert/strict';
import test from 'node:test';
import { createNetworkSnapshotStore } from '../src/network-snapshot-storage.js';

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

function memoryStorage(initial = {}, beforeSet = async () => {}) {
  const data = structuredClone(initial);
  return {
    data,
    get: async (key) => ({ [key]: structuredClone(data[key]) }),
    set: async (value) => {
      await beforeSet();
      Object.assign(data, structuredClone(value));
    },
    remove: async (keys) => { for (const key of keys) delete data[key]; },
  };
}

test('snapshot saves preserve the other network and copy the submitted payload', async () => {
  const storage = memoryStorage({ snapshots: { testnet4: { confirmed: 5 } } });
  const save = createNetworkSnapshotStore(storage, 'snapshots');
  const snapshot = { history: [{ txid: 'mainnet-tx' }] };
  await save('mainnet', snapshot);
  snapshot.history[0].txid = 'mutated';
  assert.deepEqual(storage.data.snapshots, {
    testnet4: { confirmed: 5 }, mainnet: { history: [{ txid: 'mainnet-tx' }] },
  });
});

test('snapshot erasure drains active saves and rejects queued or new saves', async () => {
  const enteredSet = deferred();
  const releaseSet = deferred();
  let blockFirstSet = true;
  const storage = memoryStorage({}, async () => {
    if (!blockFirstSet) return;
    blockFirstSet = false;
    enteredSet.resolve();
    await releaseSet.promise;
  });
  const save = createNetworkSnapshotStore(storage, 'snapshots');
  const active = save('mainnet', { confirmed: 100 });
  await enteredSet.promise;
  const queued = save('testnet4', { confirmed: 200 });
  const draining = save.pauseAndDrain();
  await assert.rejects(save('mainnet', { confirmed: 300 }), /paused/);
  releaseSet.resolve();
  await active;
  await draining;
  await assert.rejects(queued, /paused/);
  await storage.remove(['snapshots']);
  assert.equal(storage.data.snapshots, undefined);
  save.resume();
  await save('mainnet', { confirmed: 400 });
  assert.equal(storage.data.snapshots.mainnet.confirmed, 400);
});

test('snapshot queue drains even when an in-flight save fails', async () => {
  const enteredSet = deferred();
  const releaseSet = deferred();
  let fail = true;
  const storage = memoryStorage({}, async () => {
    if (!fail) return;
    fail = false;
    enteredSet.resolve();
    await releaseSet.promise;
    throw new Error('Storage unavailable');
  });
  const save = createNetworkSnapshotStore(storage, 'snapshots');
  const active = save('mainnet', { confirmed: 100 });
  await enteredSet.promise;
  const draining = save.pauseAndDrain();
  releaseSet.resolve();
  await assert.rejects(active, /Storage unavailable/);
  await draining;
  assert.equal(storage.data.snapshots, undefined);
});
