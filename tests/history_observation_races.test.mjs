import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import {
  applyUnsavedConfirmations, confirmationKey, reconcileStoredConfirmations, recordConfirmationObservation,
} from '../src/history-merge.js';
import { createHistoryStore } from '../src/history-storage.js';

function connectHistoryWriter(context) {
  context.beginHistoryObservation = () => ++context.confirmationObservationSequence;
  const update = createHistoryStore(context.chrome.storage.local, 'history');
  context.writeHistoryUpdate = (networkId, change) => update({ networkId, ...change });
}

const source = await readFile(new URL('../popup.js', import.meta.url), 'utf8');

test('a delayed lock reload rereads history when other windows update it', async () => {
  const listenerStart = source.indexOf('function reconcileHistoryStorage(');
  const listenerEnd = source.indexOf('\nasync function sendMessageWithTimeout(', listenerStart);
  const loadStart = source.indexOf('async function loadLocks(');
  const loadEnd = source.indexOf('\nasync function refreshBalances(', loadStart);
  let history = [{ txid: 'old', direction: 'received' }];
  let listener, releaseLocks;
  const reads = [];
  const readStarted = [];
  const context = {
    historyObservationScopes: { begin: () => async () => {}, invalidate: async () => {} },
    activeNetworkId: 'mainnet', HISTORY_KEY: 'history', SNAPSHOT_KEY: 'snapshots',
    walletDataEpoch: 'epoch-one',
    storageWriteQueue: Promise.resolve(), networkSnapshotRevision: 0, historyStorageRevision: 0,
    networkSnapshots: {}, unsavedConfirmations: new Map(), confirmationObservations: new Map(),
    applyUnsavedConfirmations, reconcileStoredConfirmations, compareHistoryActivity: () => 0,
    renderHistory() {}, renderVaults() {}, activeTransactionDetails: null,
    sendMessage: () => new Promise((resolve) => { releaseLocks = () => resolve({ ok: true, locks: {}, walletDataEpoch: 'epoch-one' }); }),
    chrome: { storage: {
      onChanged: { addListener: (fn) => { listener = fn; } },
      local: { get: () => {
        const snapshot = { history: { mainnet: structuredClone(history) } };
        const index = reads.length;
        if (index >= 2) { reads.push(null); return Promise.resolve(snapshot); }
        return new Promise((resolve) => {
          reads.push(() => resolve(snapshot));
          readStarted[index]?.();
        });
      } },
    } },
  };
  const waitForRead = (index) => reads.length > index ? Promise.resolve() : new Promise((resolve) => { readStarted[index] = resolve; });
  const load = vm.runInNewContext(source.slice(listenerStart, listenerEnd) + '\n' + source.slice(loadStart, loadEnd) + '\nloadLocks;', context);
  const loading = load();
  await waitForRead(0);
  history = [{ txid: 'new', direction: 'received' }, ...history];
  listener({ history: { newValue: { mainnet: history } } }, 'local');
  reads[0]();
  releaseLocks();
  await waitForRead(1);
  history = [{ txid: 'newest', direction: 'received' }, ...history];
  listener({ history: { newValue: { mainnet: history } } }, 'local');
  reads[1]();
  await loading;
  assert.deepEqual(Array.from(context.activity, (tx) => tx.txid), ['newest', 'new', 'old']);
  assert.equal(reads.length, 3);
});

test('snapshot writes capture one network payload for the worker queue', async () => {
  const start = source.indexOf('function queueNetworkSnapshotsWrite(');
  const end = source.indexOf('\nfunction renderBalance(', start);
  assert.ok(start >= 0 && end > start);
  const writes = [];
  const original = { mainnet: { history: [{ txid: 'tx-1', confirmed: true }] } };
  const context = {
    networkSnapshots: original, networkSnapshotRevision: 0, SNAPSHOT_KEY: 'snapshots', walletDataEpoch: 'epoch-one',
    storageWriteQueue: Promise.resolve(),
    structuredClone,
    sendMessage: async (message) => { writes.push(message); return { ok: true }; },
  };
  const enqueue = vm.runInNewContext(source.slice(start, end) + '\nqueueNetworkSnapshotsWrite;', context);
  const write = enqueue('mainnet');
  original.mainnet.history[0].confirmed = false;
  context.networkSnapshots = { mainnet: { history: [] } };
  await write;
  assert.equal(writes[0].type, 'pqsb:update-network-snapshot');
  assert.equal(writes[0].networkId, 'mainnet');
  assert.equal(writes[0].snapshot.history[0].confirmed, true);
  assert.equal(context.networkSnapshotRevision, 1);
});

test('snapshot tracking absorbs failures while the caller still receives the save error', async () => {
  const start = source.indexOf('function queueNetworkSnapshotsWrite(');
  const end = source.indexOf('\nfunction renderBalance(', start);
  assert.ok(start >= 0 && end > start);
  const context = {
    networkSnapshots: { mainnet: { confirmed: 10 } }, networkSnapshotRevision: 0, walletDataEpoch: 'epoch-one',
    storageWriteQueue: Promise.resolve(), structuredClone,
    sendMessage: async () => ({ ok: false, error: 'Snapshot save failed.' }),
  };
  const enqueue = vm.runInNewContext(source.slice(start, end) + '\nqueueNetworkSnapshotsWrite;', context);
  const write = enqueue('mainnet');
  await assert.rejects(write, /Snapshot save failed/);
  await assert.doesNotReject(context.storageWriteQueue);
});

test('a late lock reload cannot replace a newer snapshot', async () => {
  const start = source.indexOf('async function loadLocks(');
  const end = source.indexOf('\nasync function refreshBalances(', start);
  assert.ok(start >= 0 && end > start);
  let release;
  let readStarted;
  const started = new Promise((resolve) => { readStarted = resolve; });
  const context = {
    historyObservationScopes: { begin: () => async () => {}, invalidate: async () => {} },
    activeNetworkId: 'mainnet', HISTORY_KEY: 'history', SNAPSHOT_KEY: 'snapshots',
    walletDataEpoch: 'epoch-one',
    storageWriteQueue: Promise.resolve(), networkSnapshotRevision: 0, historyStorageRevision: 0,
    networkSnapshots: {}, unsavedConfirmations: new Map(), confirmationObservations: new Map(), applyUnsavedConfirmations,
    sendMessage: async () => ({ ok: true, locks: {}, walletDataEpoch: 'epoch-one' }),
    chrome: { storage: { local: { get: () => {
      readStarted();
      return new Promise((resolve) => { release = resolve; });
    } } } },
    reconcileHistoryStorage() {}, compareHistoryActivity: () => 0, renderVaults() {},
  };
  const load = vm.runInNewContext(source.slice(start, end) + '\nloadLocks;', context);
  const loading = load();
  await started;
  context.networkSnapshotRevision++;
  context.networkSnapshots = { mainnet: { history: [{ txid: 'new', confirmed: true }] } };
  release({ history: {}, snapshots: { mainnet: { history: [{ txid: 'old', confirmed: false }] } } });
  await loading;
  assert.equal(context.activity[0].txid, 'new');
});

test('reloading prefers saved history over an older snapshot, including an empty saved history', async () => {
  const start = source.indexOf('async function loadLocks(');
  const end = source.indexOf('\nasync function refreshBalances(', start);
  let history = [{ txid: 'tx', confirmed: true, blockHeight: 901 }];
  const context = {
    historyObservationScopes: { begin: () => async () => {}, invalidate: async () => {} },
    activeNetworkId: 'mainnet', HISTORY_KEY: 'history', SNAPSHOT_KEY: 'snapshots',
    walletDataEpoch: 'epoch-one',
    storageWriteQueue: Promise.resolve(), networkSnapshotRevision: 0, historyStorageRevision: 0, networkSnapshots: {},
    unsavedConfirmations: new Map(), confirmationObservations: new Map(), applyUnsavedConfirmations,
    sendMessage: async () => ({ ok: true, locks: {}, walletDataEpoch: 'epoch-one' }),
    chrome: { storage: { local: { get: async () => ({
      history: { mainnet: history },
      snapshots: { mainnet: { history: [{ txid: 'tx', confirmed: false }] } },
    }) } } },
    reconcileHistoryStorage() {}, compareHistoryActivity: () => 0, renderVaults() {},
  };
  const load = vm.runInNewContext(source.slice(start, end) + '\nloadLocks;', context);
  await load();
  assert.equal(context.activity[0].blockHeight, 901);
  history = [];
  await load();
  assert.equal(context.activity.length, 0);
});

test('details retain the newest confirmation when a later read fails to save', async () => {
  const start = source.indexOf('async function showTransactionDetails(');
  const end = source.indexOf('\nfunction closeTransactionDetails(', start);
  assert.ok(start >= 0 && end > start);
  const tx = { txid: 'tx-1', networkId: 'mainnet', confirmed: true, blockHeight: 900, blockTime: 123 };
  const confirmations = new Map([
    [confirmationKey('mainnet', tx.txid), { blockHeight: 900, blockTime: 123, observedAt: 1 }],
  ]);
  let resolveTip;
  let tipRequested;
  const tipStarted = new Promise((resolve) => { tipRequested = resolve; });
  const rendered = [];
  const context = {
    walletDataEpoch: 'epoch-one',
    historyObservationScopes: { begin: () => async () => {}, invalidate: async () => {} },
    activeNetworkId: 'mainnet', activeTransactionDetails: null, confirmationObservationSequence: 1,
    unsavedConfirmations: confirmations, confirmationObservations: new Map(), applyUnsavedConfirmations,
    recordConfirmationObservation,
    activity: [tx], apiBases: { mainnet: 'https://example.test' }, HISTORY_KEY: 'history',
    byId: () => ({ open: true, classList: { add() {} }, setAttribute() {} }),
    renderTransactionDetails: (entry) => rendered.push({ ...entry }), renderHistory() {},
    fetchJsonWithTimeout: async (url) => {
      if (url.endsWith('/blocks/tip/height')) {
        tipRequested();
        return new Promise((resolve) => { resolveTip = resolve; });
      }
      return { status: { confirmed: true, block_height: 901, block_time: 456 } };
    },
    chrome: { storage: { local: { get: async () => { throw new Error('Storage unavailable'); } } } },
  };
  connectHistoryWriter(context);
  const show = vm.runInNewContext(source.slice(start, end) + '\nshowTransactionDetails;', context);
  const showing = show(tx);
  await tipStarted;
  recordConfirmationObservation('mainnet', {
    txid: tx.txid, confirmed: true, blockHeight: 899, blockTime: 789,
  }, confirmations, context.confirmationObservations, ++context.confirmationObservationSequence);
  resolveTip(910);
  await showing;
  assert.equal(tx.blockHeight, 899);
  assert.equal(rendered.at(-1).blockTime, 789);
  assert.equal(context.activity[0].blockHeight, 899);
});

test('a delayed pending details response does not reverse a newer confirmation', async () => {
  const start = source.indexOf('async function showTransactionDetails(');
  const end = source.indexOf('\nfunction closeTransactionDetails(', start);
  const tx = { txid: 'tx-race', networkId: 'mainnet', confirmed: false, blockHeight: 0 };
  const confirmations = new Map();
  let release;
  const context = {
    walletDataEpoch: 'epoch-one',
    historyObservationScopes: { begin: () => async () => {}, invalidate: async () => {} },
    activeNetworkId: 'mainnet', activeTransactionDetails: null, confirmationObservationSequence: 0,
    unsavedConfirmations: confirmations, confirmationObservations: new Map(), applyUnsavedConfirmations,
    recordConfirmationObservation,
    activity: [tx], apiBases: { mainnet: 'https://example.test' }, HISTORY_KEY: 'history',
    byId: () => ({ open: true, classList: { add() {} }, setAttribute() {} }),
    renderTransactionDetails() {}, renderHistory() {},
    fetchJsonWithTimeout: async (url) => {
      if (url.endsWith('/blocks/tip/height')) return 910;
      return new Promise((resolve) => { release = resolve; });
    },
    chrome: { storage: { local: { get: async () => ({ history: {} }), set: async () => {} } } },
  };
  connectHistoryWriter(context);
  const show = vm.runInNewContext(source.slice(start, end) + '\nshowTransactionDetails;', context);
  const showing = show(tx);
  await Promise.resolve();
  recordConfirmationObservation('mainnet', {
    txid: tx.txid, confirmed: true, blockHeight: 901, blockTime: 456,
  }, confirmations, context.confirmationObservations, ++context.confirmationObservationSequence);
  release({ status: { confirmed: false } });
  await showing;
  assert.equal(tx.confirmed, true);
  assert.equal(tx.blockHeight, 901);
  assert.equal(confirmations.get(confirmationKey('mainnet', tx.txid)).observedAt, 2);
});

test('a late clock check cannot mutate the open details after its newer status was saved', async () => {
  const checkStart = source.indexOf('function historyCheckId(');
  const checkEnd = source.indexOf('\nfunction setHistorySubtitle(', checkStart);
  const detailStart = source.indexOf('async function showTransactionDetails(');
  const detailEnd = source.indexOf('\nfunction closeTransactionDetails(', detailStart);
  const tx = { txid: 'tx-race', networkId: 'mainnet', confirmed: false };
  const unsaved = new Map();
  const observations = new Map();
  let release;
  const rendered = [];
  const context = {
    walletDataEpoch: 'epoch-one',
    historyObservationScopes: { begin: () => async () => {}, invalidate: async () => {} },
    activeNetworkId: 'mainnet', activeTransactionDetails: null, confirmationObservationSequence: 0,
    unsavedConfirmations: unsaved, confirmationObservations: observations, recordConfirmationObservation,
    applyUnsavedConfirmations, activity: [tx], historyConfirmationChecks: new Map(),
    apiBases: { mainnet: 'https://example.test' }, HISTORY_KEY: 'history',
    document: { querySelectorAll: () => [] },
    byId: () => ({ open: true, classList: { add() {} }, setAttribute() {} }),
    renderTransactionDetails: (entry) => rendered.push({ ...entry }), renderHistory() {}, refreshBalances: async () => {},
    window: { setTimeout() {} },
    fetchJsonWithTimeout: async (url) => {
      if (url.endsWith('/status')) return new Promise((resolve) => { release = resolve; });
      if (url.endsWith('/blocks/tip/height')) return 910;
      return { status: { confirmed: true, block_height: 901, block_time: 456 } };
    },
    chrome: { storage: { local: { get: async () => ({ history: { mainnet: [tx] } }), set: async () => {} } } },
  };
  connectHistoryWriter(context);
  const api = vm.runInNewContext(source.slice(checkStart, checkEnd) + '\n' +
    source.slice(detailStart, detailEnd) + '\n({ checkTransactionConfirmation, showTransactionDetails });', context);
  const checking = api.checkTransactionConfirmation(tx);
  await api.showTransactionDetails(tx);
  unsaved.delete(confirmationKey('mainnet', tx.txid));
  release({ confirmed: true, block_height: 900, block_time: 123 });
  await checking;
  assert.equal(tx.blockHeight, 901);
  assert.equal(rendered.at(-1).blockHeight, 901);
  assert.equal(context.activity[0].blockHeight, 901);
  assert.equal(unsaved.size, 0);
});

test('opening details accepts a newer pending status after a saved confirmation', async () => {
  const start = source.indexOf('async function showTransactionDetails(');
  const end = source.indexOf('\nfunction closeTransactionDetails(', start);
  const tx = { txid: 'tx-reorg', networkId: 'mainnet', confirmed: true, blockHeight: 900, blockTime: 123 };
  const unsaved = new Map();
  const observations = new Map();
  recordConfirmationObservation('mainnet', tx, unsaved, observations, 1);
  unsaved.clear();
  let saved;
  const context = {
    walletDataEpoch: 'epoch-one',
    historyObservationScopes: { begin: () => async () => {}, invalidate: async () => {} },
    activeNetworkId: 'mainnet', activeTransactionDetails: null, confirmationObservationSequence: 1,
    unsavedConfirmations: unsaved, confirmationObservations: observations, recordConfirmationObservation,
    applyUnsavedConfirmations, activity: [tx], apiBases: { mainnet: 'https://example.test' }, HISTORY_KEY: 'history',
    byId: () => ({ open: true, classList: { add() {} }, setAttribute() {} }),
    renderTransactionDetails() {}, renderHistory() {},
    fetchJsonWithTimeout: async () => ({ status: { confirmed: false } }),
    chrome: { storage: { local: {
      get: async () => ({ history: { mainnet: [tx] } }),
      set: async (value) => { saved = value.history; },
    } } },
  };
  connectHistoryWriter(context);
  const show = vm.runInNewContext(source.slice(start, end) + '\nshowTransactionDetails;', context);
  await show(tx);
  assert.equal(tx.confirmed, false);
  assert.equal(context.activity[0].confirmed, false);
  assert.equal(saved.mainnet[0].blockHeight, 0);
});

test('a late popup write adopts the newer side-panel status returned by the worker', async () => {
  const start = source.indexOf('async function writeHistoryUpdate(');
  const end = source.indexOf('\nfunction reconcileHistoryStorage(', start);
  let stored = { history: { mainnet: [
    { txid: 'tx', direction: 'received', confirmed: false, blockHeight: 0 },
  ] } };
  const storage = {
    get: async (keys) => Object.fromEntries((Array.isArray(keys) ? keys : [keys])
      .map((key) => [key, structuredClone(stored[key])])),
    set: async (value) => { stored = { ...stored, ...structuredClone(value) }; },
  };
  const worker = createHistoryStore(storage, 'history', 'snapshots');
  const older = await worker.beginObservation();
  const newer = await worker.beginObservation();
  function surface() {
    const context = {
      walletDataEpoch: 'epoch-one',
      historyObservationScopes: { begin: () => async () => {}, invalidate: async () => {} },
      confirmationObservations: new Map(), unsavedConfirmations: new Map(),
      confirmationKey, reconcileStoredConfirmations,
      sendMessage: async (message) => ({ ok: true, history: await worker(message) }),
    };
    const write = vm.runInNewContext(source.slice(start, end) + '\nwriteHistoryUpdate;', context);
    return { context, write };
  }
  const popup = surface();
  const panel = surface();
  recordConfirmationObservation('mainnet', { txid: 'tx', confirmed: true, blockHeight: 900, blockTime: 123 },
    popup.context.unsavedConfirmations, popup.context.confirmationObservations, older);
  recordConfirmationObservation('mainnet', { txid: 'tx', confirmed: false },
    panel.context.unsavedConfirmations, panel.context.confirmationObservations, newer);
  await panel.write('mainnet', { patch: { txid: 'tx', changes: { confirmed: false, blockHeight: 0 } } });
  const rows = await popup.write('mainnet', { patch: { txid: 'tx', changes: { confirmed: true, blockHeight: 900 } } });
  assert.equal(rows[0].confirmed, false);
  assert.equal(popup.context.confirmationObservations.get(confirmationKey('mainnet', 'tx')).observedAt, newer);
  assert.equal(popup.context.unsavedConfirmations.size, 0);
});
