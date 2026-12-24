import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyUnsavedConfirmations, confirmationKey, createHistoryObservationScopes, reconcileStoredConfirmations, recordConfirmationObservation, recordHistoryListObservation, recheckHistoryConfirmations,
} from '../src/history-merge.js';

const confirmed = (height) => ({ txid: 'tx', confirmed: true, blockHeight: height, blockTime: height * 10 });
const pending = { txid: 'tx', confirmed: false };

test('observation cleanup waits for overlapping operations and preserves unsaved and other-network markers', async () => {
  const observations = new Map([
    ['mainnet:saved', {}], ['mainnet:unsaved', {}], ['mainnet:old', {}], ['testnet4:other', {}],
  ]);
  const unsaved = new Map([['mainnet:unsaved', {}]]);
  const scopes = createHistoryObservationScopes(observations, unsaved, async () => [{ txid: 'saved' }]);
  const first = scopes.begin('mainnet');
  const second = scopes.begin('mainnet');
  await first();
  assert.equal(observations.size, 4);
  await second();
  assert.deepEqual([...observations.keys()], ['mainnet:saved', 'mainnet:unsaved', 'testnet4:other']);
  await second();
});

test('a stale cleanup read cannot delete observations after a new operation or storage change', async () => {
  const observations = new Map([['mainnet:old', {}], ['mainnet:new', {}]]);
  const reads = [];
  const scopes = createHistoryObservationScopes(observations, new Map(), () => new Promise((resolve) => reads.push(resolve)));
  const finishing = scopes.begin('mainnet')();
  const invalidating = scopes.invalidate('mainnet');
  reads[0]([]);
  await finishing;
  assert.equal(observations.size, 2);
  const finishNew = scopes.begin('mainnet');
  reads[1]([]);
  await invalidating;
  assert.equal(observations.size, 2);
  const finished = finishNew();
  reads[2]([{ txid: 'new' }]);
  await finished;
  assert.deepEqual([...observations.keys()], ['mainnet:new']);
});

test('a failed history read leaves observations intact', async () => {
  const observations = new Map([['mainnet:tx', {}]]);
  const scopes = createHistoryObservationScopes(observations, new Map(), async () => { throw new Error('Unavailable'); });
  await scopes.begin('mainnet')();
  assert.equal(observations.size, 1);
});

for (const old of [pending, confirmed(900)]) {
  for (const latest of [pending, confirmed(899)]) {
    test(`older ${old.confirmed ? 'confirmed' : 'pending'} cannot replace saved newer ${latest.confirmed ? 'confirmed' : 'pending'}`, () => {
      const unsaved = new Map();
      const observations = new Map();
      const key = confirmationKey('mainnet', 'tx');
      recordConfirmationObservation('mainnet', latest, unsaved, observations, 2);
      unsaved.delete(key);
      recordConfirmationObservation('mainnet', old, unsaved, observations, 1);
      const [row] = applyUnsavedConfirmations([{ txid: 'tx', confirmed: !latest.confirmed }], 'mainnet', unsaved, observations);
      assert.equal(row.confirmed, latest.confirmed);
      assert.equal(row.blockHeight, latest.blockHeight || 0);
      assert.equal(observations.get(key).observedAt, 2);
      assert.equal(unsaved.has(key), false);
    });
  }
}

test('a fresh pending result after cleanup replaces a confirmed state and stays isolated by network', () => {
  const unsaved = new Map();
  const observations = new Map();
  const key = confirmationKey('mainnet', 'tx');
  recordConfirmationObservation('mainnet', confirmed(900), unsaved, observations, 1);
  unsaved.delete(key);
  recordConfirmationObservation('mainnet', pending, unsaved, observations, 2);
  const rows = [{ txid: 'tx', confirmed: true, blockHeight: 900 }];
  assert.equal(applyUnsavedConfirmations(rows, 'mainnet', unsaved, observations)[0].confirmed, false);
  assert.equal(applyUnsavedConfirmations(rows, 'testnet4', unsaved, observations)[0].blockHeight, 900);
});

for (const status of [{ confirmed: false }, { confirmed: true, block_height: 900, block_time: 123 }]) {
  test(`a delayed ${status.confirmed ? 'confirmed' : 'pending'} recheck cannot recreate a cleared marker`, async () => {
    const unsaved = new Map();
    const observations = new Map();
    const history = [{ txid: 'tx', confirmed: false }];
    let release;
    const checking = recheckHistoryConfirmations(history, {
      networkId: 'mainnet', confirmations: unsaved, observations, shouldCheck: () => true,
      nextObservation: () => 1,
      fetchStatus: () => new Promise((resolve) => { release = resolve; }),
    });
    recordConfirmationObservation('mainnet', confirmed(899), unsaved, observations, 2);
    unsaved.delete(confirmationKey('mainnet', 'tx'));
    release(status);
    await checking;
    assert.equal(history[0].confirmed, true);
    assert.equal(history[0].blockHeight, 899);
    assert.equal(unsaved.size, 0);
  });
}

test('invalid observations do not replace a known status or advance its watermark', () => {
  const unsaved = new Map();
  const observations = new Map();
  const key = confirmationKey('mainnet', 'tx');
  recordConfirmationObservation('mainnet', confirmed(900), unsaved, observations, 1);
  recordConfirmationObservation('mainnet', { txid: 'tx', confirmed: true, blockHeight: 0 }, unsaved, observations, 3);
  recordConfirmationObservation('mainnet', pending, unsaved, observations, 2);
  assert.equal(observations.get(key).confirmed, false);
  assert.equal(observations.get(key).observedAt, 2);
});

test('a changed block does not keep a confirmation count calculated for the old block', () => {
  const unsaved = new Map();
  const observations = new Map();
  recordConfirmationObservation('mainnet', confirmed(899), unsaved, observations, 2);
  const [row] = applyUnsavedConfirmations([
    { txid: 'tx', confirmed: true, blockHeight: 900, confirmations: 5 },
  ], 'mainnet', unsaved, observations);
  assert.equal(row.blockHeight, 899);
  assert.equal(row.confirmations, 0);
});

test('all response orders retain the latest observation across repeated saves', () => {
  const responses = [confirmed(900), pending, confirmed(899)];
  for (const order of [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]) {
    const unsaved = new Map();
    const observations = new Map();
    const key = confirmationKey('mainnet', 'tx');
    let newest = -1;
    for (const index of order) {
      recordConfirmationObservation('mainnet', responses[index], unsaved, observations, index + 1);
      newest = Math.max(newest, index);
      const [row] = applyUnsavedConfirmations([{ txid: 'tx' }], 'mainnet', unsaved, observations);
      assert.equal(row.confirmed, responses[newest].confirmed, `response order ${order}`);
      assert.equal(row.blockHeight, responses[newest].blockHeight || 0);
      unsaved.delete(key);
    }
  }
});

test('a saved update from another surface replaces a local watermark without discarding newer unsaved work', () => {
  const unsaved = new Map();
  const observations = new Map();
  const key = confirmationKey('mainnet', 'tx');
  recordConfirmationObservation('mainnet', confirmed(900), unsaved, observations, 1);
  reconcileStoredConfirmations([{ ...pending, confirmationRevision: 2 }], 'mainnet', unsaved, observations);
  const [row] = applyUnsavedConfirmations([confirmed(900)], 'mainnet', unsaved, observations);
  assert.equal(row.confirmed, false);
  assert.equal(unsaved.has(key), false);

  recordConfirmationObservation('mainnet', confirmed(899), unsaved, observations, 3);
  reconcileStoredConfirmations([{ ...pending, confirmationRevision: 2 }], 'mainnet', unsaved, observations);
  assert.equal(observations.get(key).observedAt, 3);
  assert.equal(unsaved.get(key).blockHeight, 899);
});

test('a pending address-list result cannot downgrade a known confirmation without a status recheck', async () => {
  const unsaved = new Map();
  const observations = new Map();
  const known = confirmed(900);
  recordConfirmationObservation('mainnet', known, unsaved, observations, 1);
  const accepted = recordHistoryListObservation('mainnet', pending, known, unsaved, observations, 2);
  assert.equal(accepted, false);
  const rows = [known];
  await recheckHistoryConfirmations(rows, {
    networkId: 'mainnet', confirmations: unsaved, observations, shouldCheck: () => true,
    nextObservation: () => 2, fetchStatus: async () => { throw new Error('Unavailable'); },
  });
  assert.equal(applyUnsavedConfirmations(rows, 'mainnet', unsaved, observations)[0].confirmed, true);
  await recheckHistoryConfirmations(rows, {
    networkId: 'mainnet', confirmations: unsaved, observations, shouldCheck: () => true,
    nextObservation: () => 3, fetchStatus: async () => ({ confirmed: false }),
  });
  assert.equal(rows[0].confirmed, false);
});
