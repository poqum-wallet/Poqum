import assert from 'node:assert/strict';
import test from 'node:test';
import { createHistoryStore } from '../src/history-storage.js';

function memoryStorage(initial) {
  let data = structuredClone(initial);
  return {
    get: async (keys) => Object.fromEntries((Array.isArray(keys) ? keys : [keys])
      .map((key) => [key, structuredClone(data[key])])),
    set: async (value) => { data = { ...data, ...structuredClone(value) }; },
  };
}

const states = [
  { confirmed: true, blockHeight: 900, blockTime: 123, confirmationRevision: 1 },
  { confirmed: false, blockHeight: 0, blockTime: 0, confirmationRevision: 2 },
  { confirmed: true, blockHeight: 899, blockTime: 124, confirmationRevision: 3 },
];
const orders = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
const selfRows = () => ['sent', 'received'].map((direction) => ({
  txid: 'self', direction, confirmed: false, blockHeight: 0, blockTime: 0, firstSeen: 2_000_000,
}));

for (const order of orders) {
  for (const mode of ['partial-list', 'patch', 'mixed']) {
    test(`self-transfer status stays synchronized for ${mode}, order ${order}`, async () => {
      const original = selfRows();
      const storage = memoryStorage({ history: { mainnet: original } });
      const update = createHistoryStore(storage, 'history');
      let newest = -1;
      for (const index of order) {
        const state = states[index];
        const direction = index % 2 ? 'sent' : 'received';
        const patch = mode === 'patch' || (mode === 'mixed' && index % 2 === 0);
        const rows = await update(patch
          ? { networkId: 'mainnet', patch: { txid: 'self', changes: state } }
          : { networkId: 'mainnet', base: original, entries: [{ txid: 'self', direction, ...state }] });
        newest = Math.max(newest, index);
        assert.equal(rows.length, 2);
        for (const row of rows) {
          for (const [field, value] of Object.entries(states[newest])) {
            assert.equal(row[field], value, `${field}, ${direction}, ${order}`);
          }
        }
      }
    });
  }
}

test('a confirmed self-transfer is ranked after both directions are updated at the history limit', async () => {
  const self = selfRows();
  const others = Array.from({ length: 9 }, (_, i) => ({
    txid: `other-${i}`, direction: 'received', confirmed: true, blockHeight: 800 + i, blockTime: 1_991 + i,
  }));
  const original = [...self, ...others.slice(0, 8)];
  const storage = memoryStorage({ history: { mainnet: original } });
  const update = createHistoryStore(storage, 'history');
  const rows = await update({
    networkId: 'mainnet', base: original,
    entries: [...others, { ...self[0], confirmed: true, blockHeight: 799, blockTime: 1_990, confirmationRevision: 1 }],
  });
  assert.equal(rows.length, 10);
  assert.ok(rows.every((row) => row.confirmed));
  assert.equal(rows.filter((row) => row.txid === 'self').length, 1);
  assert.equal(rows.find((row) => row.txid === 'self').blockHeight, 799);
});

test('a failed write leaves saved rows intact and later updates still synchronize', async () => {
  const original = selfRows();
  const storage = memoryStorage({ history: { mainnet: original } });
  const set = storage.set;
  let fail = true;
  storage.set = async (value) => {
    if (fail) { fail = false; throw new Error('Storage unavailable'); }
    return set(value);
  };
  const update = createHistoryStore(storage, 'history');
  await assert.rejects(update({ networkId: 'mainnet', patch: { txid: 'self', changes: states[0] } }));
  assert.deepEqual((await storage.get('history')).history.mainnet, original);
  const rows = await update({ networkId: 'mainnet', patch: { txid: 'self', changes: states[2] } });
  assert.ok(rows.every((row) => row.blockHeight === 899 && row.confirmationRevision === 3));
});

test('an older refresh cannot reinsert a pending row that a newer refresh trimmed', async () => {
  const pending = { txid: 'self', direction: 'received', confirmed: false, blockHeight: 0, blockTime: 0, firstSeen: 2_000_000 };
  const others = Array.from({ length: 10 }, (_, i) => ({
    txid: `other-${i}`, direction: 'received', confirmed: true, blockHeight: 800 + i, blockTime: 1_991 + i,
  }));
  const storage = memoryStorage({ history: { mainnet: [pending, ...others.slice(0, 9)] } });
  const update = createHistoryStore(storage, 'history');
  const older = await update.beginObservation();
  const newer = await update.beginObservation();
  const confirmed = { ...pending, confirmed: true, blockHeight: 799, blockTime: 1_990, confirmationRevision: newer };
  await update({ networkId: 'mainnet', refreshRevision: newer, entries: [...others, confirmed] });
  const rows = await update({
    networkId: 'mainnet', refreshRevision: older,
    entries: [{ ...pending, confirmationRevision: older }],
  });
  assert.equal(rows.length, 10);
  assert.ok(rows.every((row) => row.txid !== 'self'));
});

test('trim watermarks survive worker restart and remain network-specific', async () => {
  const pending = { txid: 'old', direction: 'received', confirmed: false, firstSeen: 2_000_000 };
  const others = Array.from({ length: 10 }, (_, i) => ({
    txid: `other-${i}`, direction: 'received', confirmed: true, blockTime: 1_991 + i, blockHeight: 800 + i,
  }));
  const storage = memoryStorage({ history: { mainnet: [pending, ...others.slice(0, 9)], testnet4: [] } });
  const firstWorker = createHistoryStore(storage, 'history');
  const oldRevision = await firstWorker.beginObservation();
  const newRevision = await firstWorker.beginObservation();
  await firstWorker({ networkId: 'mainnet', refreshRevision: newRevision, entries: [
    ...others, { ...pending, confirmed: true, blockTime: 1_990, blockHeight: 799, confirmationRevision: newRevision },
  ] });
  const restarted = createHistoryStore(storage, 'history');
  const mainnet = await restarted({ networkId: 'mainnet', refreshRevision: oldRevision, entries: [
    { ...pending, confirmationRevision: oldRevision },
  ] });
  assert.ok(mainnet.every((row) => row.txid !== 'old'));
  const testnet = await restarted({ networkId: 'testnet4', refreshRevision: oldRevision, entries: [
    { ...pending, confirmationRevision: oldRevision },
  ] });
  assert.equal(testnet[0].txid, 'old');
});

test('failed writes do not advance the saved network watermark', async () => {
  const storage = memoryStorage({ history: { mainnet: [] } });
  const update = createHistoryStore(storage, 'history');
  const older = await update.beginObservation();
  const newer = await update.beginObservation();
  const set = storage.set;
  let fail = true;
  storage.set = async (value) => {
    if (fail) { fail = false; throw new Error('Storage unavailable'); }
    return set(value);
  };
  await assert.rejects(update({ networkId: 'mainnet', refreshRevision: newer, entries: [] }));
  const rows = await update({ networkId: 'mainnet', refreshRevision: older, entries: [
    { txid: 'visible', direction: 'received', confirmed: false, firstSeen: 123, confirmationRevision: older },
  ] });
  assert.equal(rows[0].txid, 'visible');
});

test('deterministic mixed updates keep both directions at the newest revision on each network', async () => {
  const initial = { mainnet: selfRows(), testnet4: selfRows() };
  const storage = memoryStorage({ history: initial });
  const update = createHistoryStore(storage, 'history');
  const newest = { mainnet: -1, testnet4: -1 };
  let seed = 0x12345678;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed;
  };
  for (let step = 0; step < 150; step++) {
    const networkId = ((random() >>> 16) & 1) ? 'mainnet' : 'testnet4';
    const index = (random() >>> 16) % states.length;
    const state = states[index];
    const isPatch = (random() >>> 16) % 2 === 0;
    const direction = (random() >>> 16) % 2 ? 'sent' : 'received';
    await update(isPatch
      ? { networkId, patch: { txid: 'self', changes: state } }
      : { networkId, entries: [{ txid: 'self', direction, ...state }], base: initial[networkId] });
    newest[networkId] = Math.max(newest[networkId], index);
    const saved = (await storage.get('history')).history;
    for (const id of ['mainnet', 'testnet4']) {
      assert.equal(saved[id].length, 2);
      if (newest[id] < 0) continue;
      for (const row of saved[id]) {
        for (const [field, value] of Object.entries(states[newest[id]])) {
          assert.equal(row[field], value, `step ${step}, ${id}, ${field}`);
        }
      }
    }
  }
});
