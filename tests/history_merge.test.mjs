import assert from 'node:assert/strict';
import test from 'node:test';
import { applyUnsavedConfirmations, confirmationKey, inferSelfTransferAmount, mergeHistoryPreservingConfirmation, recordPendingConfirmation, recheckHistoryConfirmations, reconcileConfirmationStatus, selectHistoryObservation, updateUnsavedConfirmation } from '../src/history-merge.js';

test('refresh keeps a confirmation already established by a transaction status check', () => {
  const fresh = [{
    txid: 'tx-1', direction: 'received', amountSats: 227_163, confirmed: false, blockHeight: 0,
  }];
  const previous = [{
    txid: 'tx-1', direction: 'received', amountSats: 227_163, confirmed: true,
    blockHeight: 900, blockTime: 1_700_000_000, firstSeen: 123,
  }];

  const merged = mergeHistoryPreservingConfirmation(fresh, previous).get('tx-1:received');

  assert.equal(merged.confirmed, true);
  assert.equal(merged.blockHeight, 900);
  assert.equal(merged.blockTime, 1_700_000_000);
  assert.equal(merged.firstSeen, 123);
  assert.equal(merged.confirmationNeedsRecheck, true);
});

test('fresh confirmation data replaces stale pending state and metadata', () => {
  const fresh = [{ txid: 'tx-2', direction: 'received', confirmed: true, blockHeight: 901, blockTime: 1_700_000_100 }];
  const previous = [{ txid: 'tx-2', direction: 'received', confirmed: false, firstSeen: 456 }];

  const merged = mergeHistoryPreservingConfirmation(fresh, previous).get('tx-2:received');

  assert.equal(merged.confirmed, true);
  assert.equal(merged.blockHeight, 901);
  assert.equal(merged.firstSeen, 456);
});

test('authoritative pending status clears cached confirmation after a reorg', () => {
  const cached = mergeHistoryPreservingConfirmation(
    [{ txid: 'tx-reorg', direction: 'received', confirmed: false, blockHeight: 0, blockTime: 0 }],
    [{ txid: 'tx-reorg', direction: 'received', confirmed: true, blockHeight: 900, blockTime: 1_700_000_000 }],
  ).get('tx-reorg:received');

  const reconciled = reconcileConfirmationStatus(cached, { confirmed: false });

  assert.equal(reconciled.confirmed, false);
  assert.equal(reconciled.blockHeight, 0);
  assert.equal(reconciled.blockTime, 0);
  assert.equal('confirmationNeedsRecheck' in reconciled, false);
});

test('failed or inconclusive reorg recheck preserves cached confirmation', () => {
  const cached = { txid: 'tx-reorg', confirmed: true, blockHeight: 900, blockTime: 1_700_000_000, confirmationNeedsRecheck: true };

  const reconciled = reconcileConfirmationStatus(cached, {});

  assert.equal(reconciled.confirmed, true);
  assert.equal(reconciled.blockHeight, 900);
  assert.equal(reconciled.blockTime, 1_700_000_000);
});

test('reloading stale history preserves unsaved confirmations for both directions on the matching network', () => {
  const saved = [
    { txid: 'tx-self', direction: 'sent', confirmed: false },
    { txid: 'tx-self', direction: 'received', confirmed: false },
    { txid: 'tx-other', direction: 'received', confirmed: false },
  ];
  const confirmations = new Map([
    [confirmationKey('mainnet', 'tx-self'), { blockHeight: 900, blockTime: 123 }],
  ]);
  const reloaded = applyUnsavedConfirmations(saved, 'mainnet', confirmations);
  assert.deepEqual(reloaded.map((tx) => tx.confirmed), [true, true, false]);
  assert.deepEqual(reloaded.slice(0, 2).map((tx) => tx.direction), ['sent', 'received']);
  assert.equal(reloaded[0].blockHeight, 900);
  assert.deepEqual(applyUnsavedConfirmations(saved, 'testnet4', confirmations), saved);
  assert.equal(saved[0].confirmed, false);
});

test('fresh confirmed metadata updates the marker before it overlays stale history', () => {
  const confirmations = new Map([
    [confirmationKey('mainnet', 'tx-1'), { blockHeight: 900, blockTime: 123 }],
  ]);
  updateUnsavedConfirmation('mainnet', {
    txid: 'tx-1', confirmed: true, blockHeight: 901, blockTime: 456,
  }, confirmations, 2);
  const [reloaded] = applyUnsavedConfirmations([{ txid: 'tx-1', confirmed: false }], 'mainnet', confirmations);
  assert.equal(reloaded.confirmed, true);
  assert.equal(reloaded.blockHeight, 901);
  assert.equal(reloaded.blockTime, 456);
  updateUnsavedConfirmation('mainnet', {
    txid: 'tx-1', confirmed: false, blockHeight: 0,
  }, confirmations, 3);
  assert.equal(confirmations.get(confirmationKey('mainnet', 'tx-1')).blockHeight, 901);
});

test('older observations cannot overwrite newer confirmations, including lower reorg heights', () => {
  const confirmations = new Map();
  const key = confirmationKey('mainnet', 'tx-race');
  const observe = (blockHeight, blockTime, observedAt, create = false) => updateUnsavedConfirmation(
    'mainnet', { txid: 'tx-race', confirmed: true, blockHeight, blockTime }, confirmations, observedAt, { create },
  );
  observe(901, 456, 2, true);
  observe(900, 123, 1);
  assert.deepEqual(confirmations.get(key), { blockHeight: 901, blockTime: 456, observedAt: 2 });
  observe(899, 789, 3);
  assert.deepEqual(confirmations.get(key), { blockHeight: 899, blockTime: 789, observedAt: 3 });
  const [history] = applyUnsavedConfirmations([{ txid: 'tx-race', confirmed: false }], 'mainnet', confirmations);
  assert.deepEqual(history, { txid: 'tx-race', confirmed: true, blockHeight: 899, blockTime: 789 });
});

test('a newer pending observation survives older confirmations and reloads', () => {
  const confirmations = new Map();
  const key = confirmationKey('mainnet', 'tx-reorg');
  updateUnsavedConfirmation('mainnet', {
    txid: 'tx-reorg', confirmed: true, blockHeight: 900, blockTime: 123,
  }, confirmations, 1, { create: true });
  recordPendingConfirmation('mainnet', 'tx-reorg', confirmations, 3);
  updateUnsavedConfirmation('mainnet', {
    txid: 'tx-reorg', confirmed: true, blockHeight: 901, blockTime: 456,
  }, confirmations, 2, { create: true });
  assert.equal(confirmations.get(key).observedAt, 3);
  assert.deepEqual(applyUnsavedConfirmations([
    { txid: 'tx-reorg', confirmed: true, blockHeight: 900 },
  ], 'mainnet', confirmations), [{ txid: 'tx-reorg', confirmed: false, blockHeight: 0, blockTime: 0 }]);
});

test('duplicate address observations retain confirmation and flag disagreements for recheck', () => {
  const pending = { txid: 'tx-1', confirmed: false, confirmationObservedAt: 1 };
  const confirmed = { txid: 'tx-1', confirmed: true, blockHeight: 901, confirmationObservedAt: 2 };
  const later = { ...confirmed, blockHeight: 899, confirmationObservedAt: 3 };
  const result = selectHistoryObservation(selectHistoryObservation(pending, confirmed), later);
  assert.equal(result.confirmed, true);
  assert.equal(result.blockHeight, 899);
  assert.equal(result.confirmationConflict, true);
  assert.equal(selectHistoryObservation(confirmed, pending).confirmed, true);
});

test('duplicate address observations retain a known fee in either order', () => {
  const missing = { txid: 'tx', confirmed: true, confirmationObservedAt: 2, feeSats: null };
  const known = { ...missing, feeSats: 100 };
  assert.equal(selectHistoryObservation(missing, known).feeSats, 100);
  assert.equal(selectHistoryObservation(known, missing).feeSats, 100);
  assert.equal(selectHistoryObservation({ ...missing, confirmed: false, feeSats: 0 }, missing).feeSats, 0);
  assert.equal(selectHistoryObservation(missing, { ...known, feeSats: -1 }).feeSats, null);
  assert.equal(selectHistoryObservation({ ...known, feeSats: 200 }, known).feeSats, 200);
});

test('self-transfer inference uses the transaction outputs to exclude the change vault', () => {
  const transaction = {
    walletInputSats: 10_000, walletOutputSats: 9_000, blockTime: 1_700_000_000,
    vout: [
      { scriptpubkey_address: 'recipient', value: 3_000 },
      { scriptpubkey_address: 'change', value: 6_000 },
    ],
  };
  const addresses = new Set(['recipient', 'change']);
  const locks = new Map([
    ['change', { label: 'Change vault 1', createdAt: new Date(1_700_000_000_000).toISOString() }],
  ]);
  assert.equal(inferSelfTransferAmount(transaction, undefined, addresses, locks), 3_000);
  assert.equal(inferSelfTransferAmount({ ...transaction, vout: [] }, undefined, addresses, locks), 0);
  assert.equal(inferSelfTransferAmount(transaction, { amountSats: 2_500, destination: 'recipient' }, addresses, locks), 2_500);
});

test('self-transfer rows share one status request and the newest observation wins', async () => {
  const history = [
    { txid: 'self', direction: 'sent', confirmed: true, blockHeight: 900 },
    { txid: 'self', direction: 'received', confirmed: false, blockHeight: 0 },
  ];
  const confirmations = new Map();
  let release;
  let calls = 0;
  let sequence = 0;
  const checking = recheckHistoryConfirmations(history, {
    networkId: 'mainnet', confirmations, shouldCheck: () => true,
    nextObservation: () => ++sequence,
    fetchStatus: () => {
      calls++;
      return new Promise((resolve) => { release = resolve; });
    },
  });
  updateUnsavedConfirmation('mainnet', {
    txid: 'self', confirmed: true, blockHeight: 901, blockTime: 456,
  }, confirmations, ++sequence, { create: true });
  release({ confirmed: false });
  await checking;
  assert.equal(calls, 1);
  for (const row of history) {
    assert.equal(row.confirmed, true);
    assert.equal(row.blockHeight, 901);
    assert.equal(row.blockTime, 456);
  }
});

test('a pending status recheck updates every row for a self-transfer', async () => {
  const history = ['sent', 'received'].map((direction) => ({
    txid: 'self', direction, confirmed: true, blockHeight: 900, blockTime: 123,
  }));
  await recheckHistoryConfirmations(history, {
    networkId: 'mainnet', confirmations: new Map(), shouldCheck: () => true,
    nextObservation: () => 1, fetchStatus: async () => ({ confirmed: false }),
  });
  assert.deepEqual(history.map(({ confirmed, blockHeight }) => [confirmed, blockHeight]), [
    [false, 0], [false, 0],
  ]);
});

test('a stale wallet status response cannot restore cleared confirmation state', async () => {
  const history = [{ txid: 'same-txid', direction: 'received', confirmed: false, blockHeight: 0 }];
  const confirmations = new Map();
  const observations = new Map();
  let current = true;
  let release;
  const checking = recheckHistoryConfirmations(history, {
    networkId: 'mainnet', confirmations, observations, shouldCheck: () => true,
    nextObservation: () => 1, isCurrent: () => current,
    fetchStatus: () => new Promise((resolve) => { release = resolve; }),
  });
  current = false;
  release({ confirmed: true, block_height: 901, block_time: 456 });
  await checking;
  assert.equal(confirmations.size, 0);
  assert.equal(observations.size, 0);
  assert.equal(history[0].confirmed, false);
});
