import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import {
  applyUnsavedConfirmations, confirmationKey, recordPendingConfirmation,
  updateUnsavedConfirmation,
} from '../src/history-merge.js';

const source = await readFile(new URL('../popup.js', import.meta.url), 'utf8');

test('queued snapshot writes capture their own payload', async () => {
  const start = source.indexOf('function queueNetworkSnapshotsWrite(');
  const end = source.indexOf('\nfunction renderBalance(', start);
  assert.ok(start >= 0 && end > start);
  let release;
  const writes = [];
  const original = { mainnet: { history: [{ txid: 'tx-1', confirmed: true }] } };
  const context = {
    networkSnapshots: original, networkSnapshotRevision: 0, SNAPSHOT_KEY: 'snapshots',
    storageWriteQueue: new Promise((resolve) => { release = resolve; }),
    structuredClone,
    chrome: { storage: { local: { set: async (value) => { writes.push(value); } } } },
  };
  const enqueue = vm.runInNewContext(source.slice(start, end) + '\nqueueNetworkSnapshotsWrite;', context);
  const write = enqueue();
  original.mainnet.history[0].confirmed = false;
  context.networkSnapshots = { mainnet: { history: [] } };
  release();
  await write;
  assert.equal(writes[0].snapshots.mainnet.history[0].confirmed, true);
  assert.equal(context.networkSnapshotRevision, 1);
});

test('a late lock reload cannot replace a newer snapshot', async () => {
  const start = source.indexOf('async function loadLocks(');
  const end = source.indexOf('\nasync function refreshBalances(', start);
  assert.ok(start >= 0 && end > start);
  let release;
  let readStarted;
  const started = new Promise((resolve) => { readStarted = resolve; });
  const context = {
    activeNetworkId: 'mainnet', HISTORY_KEY: 'history', SNAPSHOT_KEY: 'snapshots',
    storageWriteQueue: Promise.resolve(), networkSnapshotRevision: 0,
    networkSnapshots: {}, unsavedConfirmations: new Map(), applyUnsavedConfirmations,
    sendMessage: async () => ({ ok: true, locks: {} }),
    chrome: { storage: { local: { get: () => {
      readStarted();
      return new Promise((resolve) => { release = resolve; });
    } } } },
    compareHistoryActivity: () => 0, renderVaults() {},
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
    activeNetworkId: 'mainnet', activeTransactionDetails: null, confirmationObservationSequence: 1,
    unsavedConfirmations: confirmations, applyUnsavedConfirmations, updateUnsavedConfirmation,
    recordPendingConfirmation, isConfirmedStatus: (status) => status.confirmed === true,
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
  const show = vm.runInNewContext(source.slice(start, end) + '\nshowTransactionDetails;', context);
  const showing = show(tx);
  await tipStarted;
  updateUnsavedConfirmation('mainnet', {
    txid: tx.txid, confirmed: true, blockHeight: 899, blockTime: 789,
  }, confirmations, ++context.confirmationObservationSequence, { create: true });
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
    activeNetworkId: 'mainnet', activeTransactionDetails: null, confirmationObservationSequence: 0,
    unsavedConfirmations: confirmations, applyUnsavedConfirmations, updateUnsavedConfirmation,
    recordPendingConfirmation, isConfirmedStatus: (status) => status.confirmed === true,
    activity: [tx], apiBases: { mainnet: 'https://example.test' }, HISTORY_KEY: 'history',
    byId: () => ({ open: true, classList: { add() {} }, setAttribute() {} }),
    renderTransactionDetails() {}, renderHistory() {},
    fetchJsonWithTimeout: async (url) => {
      if (url.endsWith('/blocks/tip/height')) return 910;
      return new Promise((resolve) => { release = resolve; });
    },
    chrome: { storage: { local: { get: async () => ({ history: {} }), set: async () => {} } } },
  };
  const show = vm.runInNewContext(source.slice(start, end) + '\nshowTransactionDetails;', context);
  const showing = show(tx);
  updateUnsavedConfirmation('mainnet', {
    txid: tx.txid, confirmed: true, blockHeight: 901, blockTime: 456,
  }, confirmations, ++context.confirmationObservationSequence, { create: true });
  release({ status: { confirmed: false } });
  await showing;
  assert.equal(tx.confirmed, true);
  assert.equal(tx.blockHeight, 901);
  assert.equal(confirmations.get(confirmationKey('mainnet', tx.txid)).observedAt, 2);
});
