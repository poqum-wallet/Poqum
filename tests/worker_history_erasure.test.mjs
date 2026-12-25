import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import { createHistoryStore } from '../src/history-storage.js';
import { createNetworkSnapshotStore } from '../src/network-snapshot-storage.js';

const source = await readFile(new URL('../src/worker.js', import.meta.url), 'utf8');
const eraseStart = source.indexOf('async function eraseWallet(');
const eraseEnd = source.indexOf('\nasync function getOnboardingPhrase(', eraseStart);
const guardStart = source.indexOf('async function runWalletDataOperation(');
const guardEnd = source.indexOf('\n\nconst pendingDappMaps', guardStart);
assert.ok(eraseStart >= 0 && eraseEnd > eraseStart);
assert.ok(guardStart >= 0 && guardEnd > guardStart);

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

function memoryStorage(beforeSet = async () => {}) {
  const data = {};
  const removals = [];
  return {
    data,
    removals,
    get: async (keys) => Object.fromEntries((Array.isArray(keys) ? keys : [keys])
      .map((key) => [key, structuredClone(data[key])])),
    set: async (value) => {
      await beforeSet();
      Object.assign(data, structuredClone(value));
    },
    remove: async (keys) => {
      removals.push([...keys]);
      for (const key of keys) delete data[key];
    },
  };
}

function workerWithHistory(updateHistory, updateNetworkSnapshot, storage, { failConnectionDrain = false } = {}) {
  const epoch = { value: 'epoch-before-erase', sequence: 0 };
  const walletDataEpoch = {
    get: async () => epoch.value,
    advance: async () => {
      epoch.sequence += 1;
      epoch.value = `epoch-after-erase-${epoch.sequence}`;
      return epoch.value;
    },
  };
  const context = {
    updateHistory,
    updateNetworkSnapshot,
    walletDataEpoch,
    updateDappConnections: async () => {
      if (failConnectionDrain) throw new Error('Connection storage unavailable');
    },
    pendingDappWriteQueue: Promise.resolve(),
    pendingDappMaps: { connect: new Map(), message: new Map(), payment: new Map() },
    lockWriteQueue: Promise.resolve(),
    walletErasing: false,
    walletEraseGeneration: 0,
    cachedPassphrase: 'cached',
    cachedKey: 'key',
    updatePendingDappBadge: async () => {},
    chrome: { storage: { local: storage, session: { remove: async () => {} } } },
  };
  return vm.runInNewContext(`
    let updateHistory = globalThis.updateHistory;
    let updateNetworkSnapshot = globalThis.updateNetworkSnapshot;
    let walletDataEpoch = globalThis.walletDataEpoch;
    let updateDappConnections = globalThis.updateDappConnections;
    let pendingDappWriteQueue = globalThis.pendingDappWriteQueue;
    let pendingDappMaps = globalThis.pendingDappMaps;
    let lockWriteQueue = globalThis.lockWriteQueue;
    let walletErasing = globalThis.walletErasing;
    let walletEraseGeneration = globalThis.walletEraseGeneration;
    let cachedPassphrase = globalThis.cachedPassphrase;
    let cachedKey = globalThis.cachedKey;
    const WALLET_KEY = 'wallet'; const LOCKS_KEY = 'locks';
    const HISTORY_KEY = 'pq-wallet-transaction-history-v1'; const SNAPSHOT_KEY = 'snapshots';
    const SIGNED_DAPP_REQUESTS_KEY = 'signed'; const DAPP_PAYMENT_RESULTS_KEY = 'payment-results';
    const BIOMETRIC_UNLOCK_KEY = 'biometric'; const SESSION_KEY = 'session';
    const DAPP_PENDING_KEY = 'pending'; const BIOMETRIC_SETUP_GENERATION_KEY = 'biometric-generation';
    const chrome = globalThis.chrome; const updatePendingDappBadge = globalThis.updatePendingDappBadge;
    ${source.slice(guardStart, guardEnd)}
    ${source.slice(eraseStart, eraseEnd)}
    ({ eraseWallet, runWalletDataOperation, getEpoch: () => walletDataEpoch.get(), isErasing: () => walletErasing });
  `, context);
}

test('wallet erase drains history operations, rejects new ones, removes their keys, and resumes afterward', async () => {
  const enteredSet = deferred();
  const releaseSet = deferred();
  let blockFirstSet = true;
  const storage = memoryStorage(async () => {
    if (!blockFirstSet) return;
    blockFirstSet = false;
    enteredSet.resolve();
    await releaseSet.promise;
  });
  const updateHistory = createHistoryStore(storage, 'pq-wallet-transaction-history-v1', 'snapshots');
  const updateNetworkSnapshot = createNetworkSnapshotStore(storage, 'snapshots');
  const worker = workerWithHistory(updateHistory, updateNetworkSnapshot, storage);
  const inFlight = updateHistory({ networkId: 'mainnet', entries: [{ txid: 'erased', direction: 'received' }] });
  await enteredSet.promise;

  const erasing = worker.eraseWallet();
  assert.equal(worker.isErasing(), true);
  await assert.rejects(worker.runWalletDataOperation({ walletDataEpoch: 'epoch-before-erase' },
    () => updateHistory.withRevalidation({ networkId: 'mainnet' })), /being erased/);
  await assert.rejects(worker.runWalletDataOperation({ walletDataEpoch: 'epoch-before-erase' },
    () => updateHistory.beginObservation()), /being erased/);
  await assert.rejects(updateHistory.beginObservation(), /paused/);

  releaseSet.resolve();
  await inFlight;
  await erasing;
  assert.equal(worker.isErasing(), false);
  const newEpoch = await worker.getEpoch();
  assert.notEqual(newEpoch, 'epoch-before-erase');
  assert.equal(storage.data['pq-wallet-transaction-history-v1'], undefined);
  assert.equal(storage.data['pq-wallet-transaction-history-v1-observation-sequence'], undefined);
  assert.equal(storage.removals.length, 1);

  await assert.rejects(worker.runWalletDataOperation({ walletDataEpoch: 'epoch-before-erase' },
    () => updateHistory.beginObservation()), /wallet changed/);
  await assert.rejects(worker.runWalletDataOperation({ walletDataEpoch: 'epoch-before-erase' },
    () => updateNetworkSnapshot('mainnet', { confirmed: 500 })), /wallet changed/);
  assert.equal(storage.data['pq-wallet-transaction-history-v1-observation-sequence'], undefined);
  assert.equal(storage.data.snapshots, undefined);

  await updateHistory({ networkId: 'mainnet', entries: [{ txid: 'new-wallet', direction: 'received' }] });
  assert.equal(storage.data['pq-wallet-transaction-history-v1'].mainnet[0].txid, 'new-wallet');
  await assert.rejects(worker.runWalletDataOperation({ walletDataEpoch: 'epoch-before-erase' },
    () => updateHistory.withRevalidation({ networkId: 'mainnet', entries: [{ txid: 'stale', direction: 'received' }] })), /wallet changed/);
  await worker.runWalletDataOperation({ walletDataEpoch: newEpoch },
    () => updateHistory.withRevalidation({ networkId: 'mainnet', entries: [{ txid: 'current', direction: 'received' }] }));
  const survivingTxids = storage.data['pq-wallet-transaction-history-v1'].mainnet.map((entry) => entry.txid);
  assert.ok(survivingTxids.includes('current'));
  assert.ok(!survivingTxids.includes('stale'));
});

test('history writes resume when wallet erasure fails before storage removal', async () => {
  const storage = memoryStorage();
  const updateHistory = createHistoryStore(storage, 'pq-wallet-transaction-history-v1', 'snapshots');
  const updateNetworkSnapshot = createNetworkSnapshotStore(storage, 'snapshots');
  const worker = workerWithHistory(updateHistory, updateNetworkSnapshot, storage, { failConnectionDrain: true });
  await assert.rejects(worker.eraseWallet(), /Connection storage unavailable/);
  await updateHistory({ networkId: 'mainnet', entries: [{ txid: 'after-failure', direction: 'received' }] });
  await updateNetworkSnapshot('mainnet', { confirmed: 500 });
  assert.equal(storage.data['pq-wallet-transaction-history-v1'].mainnet[0].txid, 'after-failure');
  assert.equal(storage.data.snapshots.mainnet.confirmed, 500);
});

test('wallet erase drains and invalidates worker-owned network snapshot writes', async () => {
  const enteredSet = deferred();
  const releaseSet = deferred();
  let blockFirstSet = true;
  const storage = memoryStorage(async () => {
    if (!blockFirstSet) return;
    blockFirstSet = false;
    enteredSet.resolve();
    await releaseSet.promise;
  });
  const updateHistory = createHistoryStore(storage, 'pq-wallet-transaction-history-v1', 'snapshots');
  const updateNetworkSnapshot = createNetworkSnapshotStore(storage, 'snapshots');
  const worker = workerWithHistory(updateHistory, updateNetworkSnapshot, storage);
  const inFlight = updateNetworkSnapshot('mainnet', { confirmed: 700 });
  await enteredSet.promise;
  const erasing = worker.eraseWallet();
  await assert.rejects(updateNetworkSnapshot('testnet4', { confirmed: 800 }), /paused/);
  releaseSet.resolve();
  await inFlight;
  await erasing;
  assert.equal(storage.data.snapshots, undefined);
  await updateNetworkSnapshot('mainnet', { confirmed: 900 });
  assert.equal(storage.data.snapshots.mainnet.confirmed, 900);
});
