import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import { applyUnsavedConfirmations, confirmationKey, recordConfirmationObservation } from '../src/history-merge.js';
import { createHistoryStore } from '../src/history-storage.js';

function connectObservation(context) {
  context.beginHistoryObservation = () => ++context.confirmationObservationSequence;
}

function historyWriter(storage, key) {
  const update = createHistoryStore(storage, key);
  return (networkId, change) => update({ networkId, ...change });
}

const popupSource = await readFile(new URL('../popup.js', import.meta.url), 'utf8');
const start = popupSource.indexOf('function historyCheckId(');
const end = popupSource.indexOf('\nfunction setHistorySubtitle(', start);
assert.notEqual(start, -1, 'confirmation handler should exist');
assert.notEqual(end, -1, 'confirmation handler should have a clear end');
const confirmationSource = `${popupSource.slice(start, end)}\n({ checkTransactionConfirmation, applyHistoryCheckState, historyCheckId });`;

test('confirmed history row refreshes vault balances and persists the confirmed status', async () => {
  const tx = { txid: 'a'.repeat(64), networkId: 'testnet4', confirmed: false };
  const subtitle = { textContent: 'Just now · Unconfirmed', title: '' };
  const row = {
    classList: { add() {}, remove() {} },
    setAttribute() {},
    removeAttribute() {},
    querySelector(selector) { return selector === '.history-content span' ? subtitle : null; },
  };
  const wrap = {
    dataset: {},
    classList: { add() {}, remove() {} },
    get offsetWidth() { return 0; },
  };
  const checkButton = {
    disabled: false,
    innerHTML: '<svg></svg>',
    setAttribute() {},
  };
  const storedHistory = { testnet4: [{ ...tx, direction: 'received' }] };
  let savedHistory;
  let refreshedBalances = false;
  const context = {
    walletDataEpoch: 'epoch-one',
    historyObservationScopes: { begin: () => async () => {}, invalidate: async () => {} },
    activeNetworkId: 'testnet4',
    apiBases: { testnet4: 'https://explorer.example/api' },
    fetchJsonWithTimeout: async () => ({ confirmed: true, block_height: 123, block_time: 456 }),
    chrome: { storage: { local: {
      get: async () => ({ 'history-key': storedHistory }),
      set: async (value) => { savedHistory = value['history-key']; },
    } } },
    HISTORY_KEY: 'history-key',
    activity: [tx],
    historyConfirmationChecks: new Map(),
    unsavedConfirmations: new Map(),
    confirmationKey,
    recordConfirmationObservation, confirmationObservations: new Map(), applyUnsavedConfirmations, confirmationObservationSequence: 0,
    document: { querySelectorAll: () => [] },
    renderHistory() {},
    refreshBalances: async () => { refreshedBalances = true; },
    setHistorySubtitle: (_row, text) => { subtitle.textContent = text; },
    transactionTimeLabel: () => 'Today',
    window: { setTimeout() {} },
  };
  connectObservation(context);
  context.writeHistoryUpdate = historyWriter(context.chrome.storage.local, 'history-key');
  const { checkTransactionConfirmation: handler } = vm.runInNewContext(confirmationSource, context);

  await handler(tx, row, wrap, checkButton);

  assert.equal(tx.confirmed, true);
  assert.equal(tx.blockHeight, 123);
  assert.equal(savedHistory.testnet4[0].confirmed, true);
  assert.equal(refreshedBalances, true);
  assert.equal(checkButton.disabled, false);
});

test('a rebuilt history row retains an in-flight check and receives its result', async () => {
  const tx = { txid: 'b'.repeat(64), networkId: 'testnet4', confirmed: false };
  const makeWrap = () => {
    const row = {
      attributes: {},
      setAttribute(key, value) { this.attributes[key] = value; },
      removeAttribute(key) { delete this.attributes[key]; },
      classList: { add() {}, remove() {} },
    };
    const icon = {
      disabled: false,
      innerHTML: '',
      setAttribute(key, value) { this[key] = value; },
    };
    return {
      dataset: { historyCheckKey: `history-check-${tx.networkId}-${tx.txid}` },
      classList: { add() {}, remove() {} },
      querySelector(selector) { return selector === '.history-item' ? row : icon; },
      row, icon,
    };
  };
  let liveWrap = makeWrap();
  let otherWrap = makeWrap();
  const unrelatedWrap = makeWrap();
  unrelatedWrap.dataset.historyCheckKey = 'another-transaction';
  let resolveStatus;
  let requests = 0;
  const checks = new Map();
  const timers = [];
  const context = {
    walletDataEpoch: 'epoch-one',
    historyObservationScopes: { begin: () => async () => {}, invalidate: async () => {} },
    activeNetworkId: 'testnet4',
    historyConfirmationChecks: checks,
    confirmationObservationSequence: 0,
    confirmationObservations: new Map(), unsavedConfirmations: new Map(), recordConfirmationObservation, applyUnsavedConfirmations,
    apiBases: { testnet4: 'https://explorer.example/api' },
    document: { querySelectorAll: () => [liveWrap, otherWrap, unrelatedWrap] },
    fetchJsonWithTimeout: () => {
      requests++;
      return new Promise((resolve) => { resolveStatus = resolve; });
    },
    setHistorySubtitle: (row, message) => { row.subtitle = message; },
    renderHistory() {},
    window: { setTimeout: (callback) => timers.push(callback) },
  };
  connectObservation(context);
  const { checkTransactionConfirmation, applyHistoryCheckState, historyCheckId } = vm.runInNewContext(confirmationSource, context);
  const pending = checkTransactionConfirmation(tx);
  await Promise.resolve();
  assert.equal(liveWrap.icon.disabled, true);
  assert.equal(otherWrap.icon.disabled, true);
  assert.equal(unrelatedWrap.icon.disabled, false);
  liveWrap = makeWrap();
  otherWrap = makeWrap();
  applyHistoryCheckState(liveWrap, checks.get(historyCheckId(tx)));
  applyHistoryCheckState(otherWrap, checks.get(historyCheckId(tx)));
  assert.equal(liveWrap.icon.disabled, true);
  assert.equal(liveWrap.row.subtitle, 'Checking confirmation…');
  await checkTransactionConfirmation({ ...tx });
  assert.equal(requests, 1);
  resolveStatus({ confirmed: false });
  await pending;
  assert.equal(liveWrap.icon.disabled, false);
  assert.equal(liveWrap.row.subtitle, 'Still unconfirmed · checked just now');
  assert.equal(otherWrap.icon.disabled, false);
  assert.equal(otherWrap.row.subtitle, 'Still unconfirmed · checked just now');
  const rebuilt = makeWrap();
  applyHistoryCheckState(rebuilt, checks.get(historyCheckId(tx)));
  assert.equal(rebuilt.row.subtitle, 'Still unconfirmed · checked just now');
  timers[0]();
  assert.equal(checks.size, 0);
  assert.equal(liveWrap.dataset.checkState, undefined);
  assert.equal(otherWrap.dataset.checkState, undefined);
});

test('a late confirmation response from an old wallet cannot repopulate cleared state', async () => {
  const tx = { txid: 'd'.repeat(64), networkId: 'testnet4', confirmed: false };
  const confirmationObservations = new Map();
  const unsavedConfirmations = new Map();
  const checks = new Map();
  let releaseStatus, markStarted;
  const statusStarted = new Promise((resolve) => { markStarted = resolve; });
  let renders = 0;
  const context = {
    walletDataEpoch: 'old-wallet',
    historyObservationScopes: { begin: () => async () => {}, invalidate: async () => {} },
    activeNetworkId: 'testnet4', historyConfirmationChecks: checks,
    confirmationObservationSequence: 0, confirmationObservations, unsavedConfirmations,
    recordConfirmationObservation, applyUnsavedConfirmations, confirmationKey,
    apiBases: { testnet4: 'https://explorer.example/api' },
    document: { querySelectorAll: () => [] },
    fetchJsonWithTimeout: () => {
      markStarted();
      return new Promise((resolve) => { releaseStatus = resolve; });
    },
    beginHistoryObservation: async () => 1,
    writeHistoryUpdate: async () => { throw new Error('Old wallet epoch must be rejected'); },
    renderHistory: () => { renders += 1; }, refreshBalances: async () => {},
    window: { setTimeout() {} },
  };
  connectObservation(context);
  const { checkTransactionConfirmation } = vm.runInNewContext(confirmationSource, context);
  const checking = checkTransactionConfirmation(tx);
  await statusStarted;
  context.walletDataEpoch = 'new-wallet';
  checks.clear();
  confirmationObservations.clear();
  unsavedConfirmations.clear();
  releaseStatus({ confirmed: true, block_height: 901, block_time: 456 });
  await checking;
  assert.equal(confirmationObservations.size, 0);
  assert.equal(unsavedConfirmations.size, 0);
  assert.equal(checks.size, 0);
  assert.equal(renders, 0);
});

for (const failingOperation of ['get', 'set']) {
  test(`confirmed status is rendered when history storage ${failingOperation} fails`, async () => {
    const tx = { txid: 'c'.repeat(64), networkId: 'testnet4', confirmed: false };
    const checks = new Map();
    let renders = 0;
    let refreshes = 0;
    const context = {
      walletDataEpoch: 'epoch-one',
      historyObservationScopes: { begin: () => async () => {}, invalidate: async () => {} },
      unsavedConfirmations: new Map(),
      confirmationKey,
      recordConfirmationObservation, confirmationObservations: new Map(), applyUnsavedConfirmations, confirmationObservationSequence: 0,
      activeNetworkId: 'testnet4',
      apiBases: { testnet4: 'https://explorer.example/api' },
      fetchJsonWithTimeout: async () => ({ confirmed: true, block_height: 123, block_time: 456 }),
      chrome: { storage: { local: {
        get: async () => {
          if (failingOperation === 'get') throw new Error('Storage unavailable');
          return { 'history-key': { testnet4: [tx] } };
        },
        set: async () => { throw new Error('Storage unavailable'); },
      } } },
      HISTORY_KEY: 'history-key',
      activity: [{ ...tx, direction: 'sent' }, { ...tx, direction: 'received' }],
      historyConfirmationChecks: checks,
      document: { querySelectorAll: () => [] },
      renderHistory: () => { renders++; },
      refreshBalances: async () => { refreshes++; },
    };
    connectObservation(context);
  context.writeHistoryUpdate = historyWriter(context.chrome.storage.local, 'history-key');
    const { checkTransactionConfirmation } = vm.runInNewContext(confirmationSource, context);
    await checkTransactionConfirmation(tx);
    assert.equal(tx.confirmed, true);
    assert.equal(renders, 1);
    assert.equal(refreshes, 1);
    assert.equal(checks.size, 0);
    assert.equal(context.unsavedConfirmations.get(confirmationKey('testnet4', tx.txid)).blockHeight, 123);
    assert.ok(context.activity.every((entry) => entry.confirmed));
    assert.equal(context.activity[1].direction, 'received');
  });
}

test('reloading locks keeps an unsaved confirmation over an older snapshot', async () => {
  const start = popupSource.indexOf('async function loadLocks(');
  const end = popupSource.indexOf('\nasync function refreshBalances(', start);
  assert.ok(start >= 0 && end > start);
  const pending = { txid: 'tx-self', direction: 'received', confirmed: false };
  const context = {
    walletDataEpoch: 'epoch-one',
    historyObservationScopes: { begin: () => async () => {}, invalidate: async () => {} },
    activeNetworkId: 'mainnet', HISTORY_KEY: 'history', SNAPSHOT_KEY: 'snapshots',
    storageWriteQueue: Promise.resolve(), networkSnapshotRevision: 0, historyStorageRevision: 0,
    sendMessage: async () => ({ ok: true, locks: {}, walletDataEpoch: 'epoch-one' }),
    chrome: { storage: { local: { get: async () => ({
      history: { mainnet: [pending] },
      snapshots: { mainnet: { history: [pending] } },
    }) } } },
    unsavedConfirmations: new Map([[confirmationKey('mainnet', 'tx-self'), { blockHeight: 900, blockTime: 123 }]]),
    confirmationObservations: new Map(), reconcileHistoryStorage() {}, applyUnsavedConfirmations, compareHistoryActivity: () => 0, renderVaults() {},
  };
  const loadLocks = vm.runInNewContext(popupSource.slice(start, end) + '\nloadLocks;', context);
  await loadLocks();
  assert.equal(context.activity[0].confirmed, true);
  assert.equal(context.activity[0].blockHeight, 900);
  assert.equal(pending.confirmed, false);
});

test('adopting a different wallet epoch clears confirmation state before loading history', async () => {
  const start = popupSource.indexOf('async function loadLocks(');
  const end = popupSource.indexOf('\nasync function refreshBalances(', start);
  const pending = { txid: 'same-txid', direction: 'received', confirmed: false, blockHeight: 0 };
  const unsavedConfirmations = new Map([
    [confirmationKey('mainnet', pending.txid), { confirmed: true, blockHeight: 900, blockTime: 123, observedAt: 8 }],
  ]);
  const confirmationObservations = new Map([
    [confirmationKey('mainnet', pending.txid), { confirmed: true, blockHeight: 900, blockTime: 123, observedAt: 8 }],
  ]);
  const historyConfirmationChecks = new Map([
    [`history-check-mainnet-${pending.txid}`, { phase: 'checking', message: 'Checking confirmation…' }],
  ]);
  const context = {
    walletDataEpoch: 'old-wallet',
    historyObservationScopes: { begin: () => async () => {}, invalidate: async () => {} },
    activeNetworkId: 'mainnet', HISTORY_KEY: 'history', SNAPSHOT_KEY: 'snapshots',
    storageWriteQueue: Promise.resolve(), networkSnapshotRevision: 0, historyStorageRevision: 0,
    allLocks: [], networkSnapshots: {}, unsavedConfirmations, confirmationObservations, historyConfirmationChecks,
    sendMessage: async () => ({ ok: true, locks: {}, walletDataEpoch: 'new-wallet' }),
    chrome: { storage: { local: { get: async () => ({ history: { mainnet: [pending] } }) } } },
    reconcileHistoryStorage() {}, applyUnsavedConfirmations, compareHistoryActivity: () => 0, renderVaults() {},
  };
  const loadLocks = vm.runInNewContext(popupSource.slice(start, end) + '\nloadLocks;', context);
  await loadLocks();
  assert.equal(context.walletDataEpoch, 'new-wallet');
  assert.equal(unsavedConfirmations.size, 0);
  assert.equal(confirmationObservations.size, 0);
  assert.equal(historyConfirmationChecks.size, 0);
  assert.equal(context.activity[0].confirmed, false);
});
