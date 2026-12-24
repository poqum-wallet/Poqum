import assert from 'node:assert/strict';
import test from 'node:test';
import { createHistoryStore } from '../src/history-storage.js';
import { confirmationKey, recordHistoryListObservation } from '../src/history-merge.js';

function storageWith(initial = {}) {
  let data = structuredClone(initial);
  return {
    get: async (keys) => Object.fromEntries((Array.isArray(keys) ? keys : [keys]).map((key) => [key, structuredClone(data[key])])),
    set: async (value) => { data = { ...data, ...structuredClone(value) }; },
  };
}

test('overlapping writes preserve both networks and both self-transfer rows', async () => {
  const storage = storageWith();
  const update = createHistoryStore(storage, 'history');
  await Promise.all([
    update({ networkId: 'mainnet', entries: [
      { txid: 'self', direction: 'sent', confirmed: false, firstSeen: 10 },
      { txid: 'self', direction: 'received', confirmed: false, firstSeen: 10 },
    ] }),
    update({ networkId: 'testnet4', entries: [{ txid: 'other', direction: 'received', firstSeen: 20 }] }),
    update({ networkId: 'mainnet', patch: {
      txid: 'self', changes: { confirmed: true, blockHeight: 901, blockTime: 123 },
    } }),
  ]);
  const { history } = await storage.get('history');
  assert.equal(history.testnet4[0].txid, 'other');
  assert.equal(history.mainnet.length, 2);
  assert.ok(history.mainnet.every((tx) => tx.confirmed && tx.blockHeight === 901));
});

test('a stale refresh preserves a newly saved confirmation and a newly added transaction', async () => {
  const original = { txid: 'old', direction: 'received', confirmed: false, firstSeen: 10, blockHeight: 0 };
  const storage = storageWith({ history: { mainnet: [original] } });
  const update = createHistoryStore(storage, 'history');
  await update({ networkId: 'mainnet', patch: {
    txid: 'old', changes: { confirmed: true, blockHeight: 901, blockTime: 123 },
  } });
  await update({ networkId: 'mainnet', entries: [
    { txid: 'new', direction: 'sent', confirmed: false, firstSeen: 200_000 },
  ] });
  const rows = await update({ networkId: 'mainnet', base: [original], entries: [original] });
  assert.equal(rows.find((tx) => tx.txid === 'old').blockHeight, 901);
  assert.ok(rows.some((tx) => tx.txid === 'new'));
});

test('a failed write does not block the next history update', async () => {
  const storage = storageWith();
  const set = storage.set;
  let fail = true;
  storage.set = async (value) => {
    if (fail) { fail = false; throw new Error('Storage unavailable'); }
    return set(value);
  };
  const update = createHistoryStore(storage, 'history');
  const first = update({ networkId: 'mainnet', entries: [{ txid: 'a', direction: 'sent' }] });
  const second = update({ networkId: 'testnet4', entries: [{ txid: 'b', direction: 'received' }] });
  await assert.rejects(first, /Storage unavailable/);
  await second;
  assert.equal((await storage.get('history')).history.testnet4[0].txid, 'b');
});

test('changing a block clears a confirmation count calculated for the old block', async () => {
  const storage = storageWith({ history: { mainnet: [
    { txid: 'tx', direction: 'received', confirmed: true, blockHeight: 900, confirmations: 5 },
  ] } });
  const update = createHistoryStore(storage, 'history');
  const rows = await update({ networkId: 'mainnet', patch: {
    txid: 'tx', changes: { confirmed: true, blockHeight: 899, blockTime: 123 },
  } });
  assert.equal(rows[0].blockHeight, 899);
  assert.equal(rows[0].confirmations, 0);
});

test('patching snapshot-only history restores every row before applying the patch', async () => {
  const storage = storageWith({ snapshots: { mainnet: { history: [
    { txid: 'a', direction: 'sent', confirmed: false },
    { txid: 'a', direction: 'received', confirmed: false },
    { txid: 'b', direction: 'received', confirmed: true, blockHeight: 900 },
  ] } } });
  const update = createHistoryStore(storage, 'history', 'snapshots');
  const rows = await update({ networkId: 'mainnet', patch: {
    txid: 'a', changes: { confirmed: true, blockHeight: 901, blockTime: 123, confirmationRevision: 1 },
  } });
  assert.equal(rows.length, 3);
  assert.ok(rows.filter((tx) => tx.txid === 'a').every((tx) => tx.blockHeight === 901));
  assert.equal((await storage.get('history')).history.mainnet.length, 3);
});

test('a patch without any saved or snapshot history does not create an empty history', async () => {
  const storage = storageWith();
  const update = createHistoryStore(storage, 'history', 'snapshots');
  assert.deepEqual(await update({ networkId: 'mainnet', patch: {
    txid: 'missing', changes: { confirmed: true, blockHeight: 901 },
  } }), []);
  assert.equal((await storage.get('history')).history, undefined);
});

test('shared observation revisions reject older patches and refreshes from another surface', async () => {
  const storage = storageWith();
  const worker = createHistoryStore(storage, 'history');
  const older = await worker.beginObservation();
  const newer = await worker.beginObservation();
  const initial = { txid: 'tx', direction: 'received', confirmed: true, blockHeight: 900, blockTime: 123 };
  await worker({ networkId: 'mainnet', entries: [initial] });
  await worker({ networkId: 'mainnet', patch: {
    txid: 'tx', changes: { confirmed: false, blockHeight: 0, blockTime: 0, confirmationRevision: newer },
  } });
  const afterPatch = await worker({ networkId: 'mainnet', patch: {
    txid: 'tx', changes: { confirmed: true, blockHeight: 900, blockTime: 123, confirmationRevision: older },
  } });
  assert.equal(afterPatch[0].confirmed, false);
  const afterRefresh = await worker({ networkId: 'mainnet', base: [initial], entries: [
    { ...initial, confirmationRevision: older },
  ] });
  assert.equal(afterRefresh[0].confirmationRevision, newer);
  assert.equal(afterRefresh[0].confirmed, false);
  const restarted = createHistoryStore(storage, 'history');
  assert.ok(await restarted.beginObservation() > newer);
});

test('a missing sequence resumes above revisions already saved in history or snapshots', async () => {
  const storage = storageWith({
    history: { mainnet: [{ txid: 'a', confirmationRevision: 42 }] },
    snapshots: { testnet4: { history: [{ txid: 'b', confirmationRevision: 51 }] } },
  });
  const update = createHistoryStore(storage, 'history', 'snapshots');
  assert.equal(await update.beginObservation(), 52);
  assert.equal(await update.beginObservation(), 53);
});

test('trim records stay bounded and evicted records cannot return from older refreshes', async () => {
  const storage = storageWith();
  const update = createHistoryStore(storage, 'history');
  const older = await update.beginObservation();
  const newer = await update.beginObservation();
  const entries = Array.from({ length: 1_000 }, (_, i) => ({
    txid: `tx-${i}`, direction: 'received', confirmed: true, blockTime: i + 1,
    blockHeight: 800, confirmationRevision: newer,
  }));
  await update({ networkId: 'mainnet', refreshRevision: newer, entries });
  const saved = await storage.get(['history-trimmed-rows', 'history-trimmed-floor']);
  assert.ok(Object.keys(saved['history-trimmed-rows'].mainnet).length <= 256);
  assert.equal(saved['history-trimmed-floor'].mainnet, newer);
  const rows = await update({ networkId: 'mainnet', refreshRevision: older, entries: [
    { ...entries[0], confirmed: false, firstSeen: 9_000_000, confirmationRevision: older },
  ] });
  assert.ok(rows.every((row) => row.txid !== 'tx-0'));
  const fresh = await update.beginObservation();
  const updated = await update({ networkId: 'mainnet', refreshRevision: fresh, entries: [
    { txid: 'fresh', direction: 'received', confirmed: true, blockTime: 2_000, confirmationRevision: fresh },
  ] });
  assert.equal(updated[0].txid, 'fresh');
});

test('existing oversized trim records are compacted on the next write', async () => {
  const storage = storageWith({ 'history-trimmed-rows': { mainnet: Object.fromEntries(
    Array.from({ length: 500 }, (_, i) => [`tx-${i}:received`, i + 1]),
  ) } });
  const update = createHistoryStore(storage, 'history');
  await update({ networkId: 'mainnet', entries: [] });
  const saved = await storage.get(['history-trimmed-rows', 'history-trimmed-floor']);
  assert.equal(Object.keys(saved['history-trimmed-rows'].mainnet).length, 256);
  assert.equal(saved['history-trimmed-floor'].mainnet, 244);
});

test('compaction requests a fresh check for an unknown competitive row without admitting stale data', async () => {
  const storage = storageWith();
  const update = createHistoryStore(storage, 'history');
  const older = await update.beginObservation();
  const newer = await update.beginObservation();
  const entries = Array.from({ length: 300 }, (_, i) => ({
    txid: `tx-${i}`, direction: 'received', confirmed: true, blockTime: 1_000 + i,
    blockHeight: 800, confirmationRevision: newer,
  }));
  await update({ networkId: 'mainnet', refreshRevision: newer, entries });
  const discovery = { txid: 'discovered', direction: 'received', confirmed: true,
    blockTime: 2_000, blockHeight: 900, confirmationRevision: older };
  const result = await update.withRevalidation({ networkId: 'mainnet', refreshRevision: older, entries: [
    discovery, { ...entries[299 - 20], confirmationRevision: older },
  ] });
  assert.ok(result.history.every((row) => row.txid !== 'discovered'));
  assert.deepEqual(result.revalidationCandidates.map((row) => row.txid), ['discovered']);
  const fresh = await update.beginObservation();
  const rows = await update({ networkId: 'mainnet', refreshRevision: fresh, refreshComplete: false,
    entries: [{ ...discovery, confirmationRevision: fresh }] });
  assert.equal(rows[0].txid, 'discovered');
});

test('known fees retain their own revision when newer metadata has no fee', async () => {
  const storage = storageWith();
  const update = createHistoryStore(storage, 'history');
  const row = { txid: 'tx', direction: 'received', confirmed: true, blockTime: 123 };
  await update({ networkId: 'mainnet', entries: [{ ...row, feeSats: null, metadataRevision: 3 }] });
  let rows = await update({ networkId: 'mainnet', entries: [{ ...row, feeSats: 100, metadataRevision: 1 }] });
  assert.equal(rows[0].feeSats, 100);
  assert.equal(rows[0].feeRevision, 1);
  assert.equal(rows[0].metadataRevision, 3);
  rows = await update({ networkId: 'mainnet', entries: [{ ...row, feeSats: 200, metadataRevision: 2 }] });
  assert.equal(rows[0].feeSats, 200);
  rows = await update({ networkId: 'mainnet', entries: [{ ...row, feeSats: 50, metadataRevision: 1 }] });
  assert.equal(rows[0].feeSats, 200);
  rows = await update({ networkId: 'mainnet', entries: [{ ...row, feeSats: null, metadataRevision: 4 }] });
  assert.equal(rows[0].feeSats, 200);
  assert.equal(rows[0].feeRevision, 2);
});

test('pausing history rejects new work and drains queued writes before erase removes keys', async () => {
  let data = {};
  let enteredSet;
  let releaseSet;
  const setEntered = new Promise((resolve) => { enteredSet = resolve; });
  const blockedSet = new Promise((resolve) => { releaseSet = resolve; });
  let shouldBlock = true;
  const storage = {
    get: async (keys) => Object.fromEntries(keys.map((key) => [key, structuredClone(data[key])])),
    set: async (value) => {
      if (shouldBlock) {
        shouldBlock = false;
        enteredSet();
        await blockedSet;
      }
      data = { ...data, ...structuredClone(value) };
    },
    remove: async (keys) => { for (const key of keys) delete data[key]; },
  };
  const update = createHistoryStore(storage, 'history');
  const inFlight = update({ networkId: 'mainnet', entries: [{ txid: 'erased', direction: 'received' }] });
  await setEntered;
  const queuedUpdate = update({ networkId: 'testnet4', entries: [{ txid: 'queued', direction: 'received' }] });
  const queuedObservation = update.beginObservation();
  const draining = update.pauseAndDrain();
  await assert.rejects(update({ networkId: 'mainnet', entries: [] }), /paused/);
  await assert.rejects(update.beginObservation(), /paused/);
  releaseSet();
  await inFlight;
  await draining;
  await assert.rejects(queuedUpdate, /paused/);
  await assert.rejects(queuedObservation, /paused/);
  await storage.remove(['history', 'history-observation-sequence', 'history-network-watermarks',
    'history-refresh-watermarks', 'history-trimmed-rows', 'history-trimmed-floor']);
  assert.equal(data.history, undefined);
  assert.equal(data['history-observation-sequence'], undefined);
  update.resume();
  await update({ networkId: 'mainnet', entries: [{ txid: 'new-wallet', direction: 'received' }] });
  assert.equal(data.history.mainnet[0].txid, 'new-wallet');
});

for (const order of ['older-first', 'newer-first']) {
  test(`a newer pending refresh wins over an older confirmed refresh when ${order}`, async () => {
    const pending = { txid: 'tx', direction: 'received', confirmed: false, blockHeight: 0, blockTime: 0 };
    const confirmed = { ...pending, confirmed: true, blockHeight: 900, blockTime: 123 };
    const storage = storageWith({ history: { mainnet: [pending] } });
    const update = createHistoryStore(storage, 'history');
    const older = await update.beginObservation();
    const newer = await update.beginObservation();
    function listResult(tx, revision) {
      const observations = new Map();
      recordHistoryListObservation('mainnet', tx, pending, new Map(), observations, revision);
      return { ...tx, confirmationRevision: observations.get(confirmationKey('mainnet', 'tx')).observedAt };
    }
    const oldResult = listResult(confirmed, older);
    const newResult = listResult(pending, newer);
    for (const result of order === 'older-first' ? [oldResult, newResult] : [newResult, oldResult]) {
      await update({ networkId: 'mainnet', entries: [result], base: [pending] });
    }
    const [saved] = (await storage.get('history')).history.mainnet;
    assert.equal(saved.confirmed, false);
    assert.equal(saved.confirmationRevision, newer);
  });
}
