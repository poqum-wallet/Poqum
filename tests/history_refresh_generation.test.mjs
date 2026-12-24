import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import { applyUnsavedConfirmations, confirmationKey, mergeHistoryPreservingConfirmation, recheckHistoryConfirmations } from '../src/history-merge.js';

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
    applyUnsavedConfirmations, confirmationKey, mergeHistoryPreservingConfirmation, recheckHistoryConfirmations,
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
