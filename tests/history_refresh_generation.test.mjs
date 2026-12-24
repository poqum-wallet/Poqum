import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import {
  applyUnsavedConfirmations, confirmationKey, mergeHistoryPreservingConfirmation,
  recordConfirmationObservation, recheckHistoryConfirmations,
} from '../src/history-merge.js';

const source = await readFile(new URL('../popup.js', import.meta.url), 'utf8');
const start = source.indexOf('async function refreshBalances(');
const end = source.indexOf('\nasync function reconcileDappBroadcasts(', start);
assert.ok(start >= 0 && end > start);

function setup(writeHistoryUpdate) {
  const loads = [];
  const context = {
    historyObservationScopes: { begin: () => async () => {}, invalidate: async () => {} },
    activeNetworkId: 'mainnet', activity: [{ txid: 'initial' }],
    refreshGeneration: 0, historyRefreshRequests: new Map(), refreshIndicatorRequestGeneration: 0,
    networkSnapshots: {}, unsavedConfirmations: new Map(), confirmationObservations: new Map(),
    confirmationObservationSequence: 0, HISTORY_KEY: 'history', BALANCE_PROVIDER_PREFERENCE_KEY: 'providers',
    chrome: { storage: { session: { get: async () => ({}) }, local: { get: async () => ({ history: {} }) } } },
    sendMessageWithTimeout: async () => ({ ok: true, locks: {} }),
    refreshBitcoinPrice: async () => {}, setRefreshIndicator() {}, writeHistoryUpdate,
    beginHistoryObservation: () => ++context.confirmationObservationSequence, reconcileHistoryStorage() {},
    fetchJsonWithTimeout: async () => ({ confirmed: false }),
    apiBases: { mainnet: 'https://example.test' },
    applyUnsavedConfirmations, confirmationKey, mergeHistoryPreservingConfirmation, recheckHistoryConfirmations,
    recordConfirmationObservation,
    compareHistoryActivity: () => 0, historyDirection: (tx) => tx.direction,
    persistNetworkState: async () => {}, reconcileDappBroadcasts: async () => {},
    loadLocks: async (options) => { if (!options || options.isCurrent()) loads.push(context.activeNetworkId); },
    settingsDrawer: { classList: { contains: () => false } }, byId: () => ({ dataset: {} }),
    AbortController, setTimeout, clearTimeout,
  };
  const refresh = vm.runInNewContext(source.slice(start, end) + '\nrefreshBalances;', context);
  return { context, refresh, loads };
}

test('a refresh finishing after a network switch leaves the visible history alone', async () => {
  let release;
  let started;
  const writing = new Promise((resolve) => { started = resolve; });
  const { context, refresh, loads } = setup(() => {
    started();
    return new Promise((resolve) => { release = resolve; });
  });
  const running = refresh({ networkId: 'mainnet', networkOnly: true });
  await writing;
  context.activeNetworkId = 'testnet4';
  context.activity = [{ txid: 'testnet-visible' }];
  release([{ txid: 'mainnet' }]);
  await running;
  assert.equal(context.activity[0].txid, 'testnet-visible');
  assert.deepEqual(loads, []);
});

test('an older refresh cannot replace a newer refresh on the same network', async () => {
  let release;
  let started;
  let writes = 0;
  const writing = new Promise((resolve) => { started = resolve; });
  const { context, refresh, loads } = setup(() => {
    if (++writes === 1) {
      started();
      return new Promise((resolve) => { release = resolve; });
    }
    return Promise.resolve([{ txid: 'newer' }]);
  });
  const older = refresh({ networkId: 'mainnet' });
  await writing;
  await refresh({ networkId: 'mainnet' });
  release([{ txid: 'older' }]);
  await older;
  assert.equal(context.activity[0].txid, 'newer');
  assert.deepEqual(loads, ['mainnet']);
});

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

for (const pausePoint of ['revalidation', 'dApp reconciliation']) {
  test(`an older refresh paused at ${pausePoint} cannot replace newer activity or snapshot history`, async () => {
    const oldHistory = [{ txid: 'older-refresh', direction: 'received' }];
    const newHistory = [{ txid: 'newer-refresh', direction: 'received' }];
    const candidate = { txid: 'older-refresh', direction: 'received', confirmed: false, blockHeight: 0, blockTime: 0 };
    const reachedPause = deferred();
    const resumeOlder = deferred();
    let writeCount = 0;
    const { context, refresh } = setup(async (_networkId, _update, options = {}) => {
      writeCount += 1;
      if (writeCount === 1 && pausePoint === 'revalidation') {
        options.onRevalidationCandidates([candidate]);
      }
      return writeCount === 1 ? oldHistory : newHistory;
    });
    context.persistNetworkState = async (_locks, networkId, history) => {
      context.networkSnapshots[networkId] = { ...context.networkSnapshots[networkId], history };
    };

    let reconciliationCount = 0;
    context.reconcileDappBroadcasts = async () => {
      reconciliationCount += 1;
      if (pausePoint === 'dApp reconciliation' && reconciliationCount === 1) {
        reachedPause.resolve();
        await resumeOlder.promise;
      }
    };
    let statusCount = 0;
    context.fetchJsonWithTimeout = async () => {
      statusCount += 1;
      if (pausePoint === 'revalidation' && statusCount === 1) {
        reachedPause.resolve();
        await resumeOlder.promise;
      }
      return { confirmed: false };
    };

    const older = refresh({ networkId: 'mainnet' });
    const paused = await Promise.race([reachedPause.promise.then(() => true), older.then(() => false)]);
    assert.equal(paused, true, `older refresh did not reach ${pausePoint} (writes ${writeCount}, statuses ${statusCount})`);
    await refresh({ networkId: 'mainnet' });
    assert.equal(context.activity[0].txid, 'newer-refresh');
    assert.equal(context.networkSnapshots.mainnet.history[0].txid, 'newer-refresh');

    resumeOlder.resolve();
    await older;
    assert.equal(context.activity[0].txid, 'newer-refresh');
    assert.equal(context.networkSnapshots.mainnet.history[0].txid, 'newer-refresh');
  });
}
