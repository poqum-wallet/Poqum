import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import {
  applyUnsavedConfirmations, confirmationKey, createHistoryObservationScopes, inferSelfTransferAmount, mergeHistoryPreservingConfirmation,
  reconcileStoredConfirmations, recordConfirmationObservation, recordHistoryListObservation,
  recheckHistoryConfirmations, selectHistoryObservation,
} from '../src/history-merge.js';
import { createHistoryStore } from '../src/history-storage.js';

const source = await readFile(new URL('../popup.js', import.meta.url), 'utf8');
const refreshStart = source.indexOf('async function refreshBalances(');
const refreshEnd = source.indexOf('\nasync function reconcileDappBroadcasts(', refreshStart);
const writeStart = source.indexOf('async function writeHistoryUpdate(');
const writeEnd = source.indexOf('\nchrome.storage.onChanged?.addListener', writeStart);
const listenersEnd = source.indexOf('\nasync function sendMessageWithTimeout(', writeEnd);
assert.ok(refreshStart >= 0 && refreshEnd > refreshStart && writeStart >= 0 && writeEnd > writeStart);

function environment(initialHistory) {
  let stored = { history: { mainnet: structuredClone(initialHistory) } };
  const listeners = [];
  const local = {
    get: async (keys) => Object.fromEntries((Array.isArray(keys) ? keys : [keys])
      .map((key) => [key, structuredClone(stored[key])])),
    set: async (value) => {
      const changes = Object.fromEntries(Object.entries(value).map(([key, next]) => [
        key, { oldValue: structuredClone(stored[key]), newValue: structuredClone(next) },
      ]));
      stored = { ...stored, ...structuredClone(value) };
      for (const listener of listeners) listener(changes, 'local');
    },
  };
  const worker = createHistoryStore(local, 'history', 'snapshots');
  const sendMessage = async (message) => {
    if (message.type === 'pqsb:begin-history-observation') return { ok: true, revision: await worker.beginObservation() };
    if (message.type === 'pqsb:update-history') return { ok: true, ...await worker.withRevalidation(message) };
    return { ok: true };
  };
  function surface({ transactions = [], status = async () => ({ confirmed: false }) } = {}) {
    const context = {
      activeNetworkId: 'mainnet', activity: structuredClone(initialHistory), activeTransactionDetails: null,
      refreshGeneration: 0, historyRefreshRequests: new Map(), refreshIndicatorRequestGeneration: 0,
      networkSnapshots: {}, historyStorageRevision: 0, unsavedConfirmations: new Map(), confirmationObservations: new Map(),
      walletDataEpoch: 'epoch-one',
      HISTORY_KEY: 'history', BALANCE_PROVIDER_PREFERENCE_KEY: 'providers',
      chrome: { storage: { local, session: { get: async () => ({}), set: async () => {} },
        onChanged: { addListener: (listener) => listeners.push(listener) } } },
      balanceProviderBases: [{ mainnet: 'https://example.test' }], balanceProviderNames: ['Example'],
      apiBases: { mainnet: 'https://example.test' }, sendMessage,
      beginHistoryObservation: async () => (await sendMessage({ type: 'pqsb:begin-history-observation' })).revision,
      sendMessageWithTimeout: async () => ({ ok: true, locks: {
        lock: { id: 'lock', networkId: 'mainnet', address: 'mine' },
      }, walletDataEpoch: 'epoch-one' }),
      fetch: async (url) => {
        let body;
        if (url.endsWith('/txs/mempool')) body = [];
        else if (url.endsWith('/txs')) body = await transactions;
        else if (url.endsWith('/utxo')) body = [];
        else body = {};
        return { ok: true, json: async () => body };
      },
      fetchJsonWithTimeout: status,
      refreshBitcoinPrice: async () => {}, setRefreshIndicator() {}, renderHistory() {}, renderTransactionDetails() {},
      applyUnsavedConfirmations, confirmationKey, inferSelfTransferAmount, mergeHistoryPreservingConfirmation,
      reconcileStoredConfirmations, recordConfirmationObservation, recordHistoryListObservation,
      recheckHistoryConfirmations, selectHistoryObservation,
      historyDirection: (tx) => tx.direction, compareHistoryActivity: () => 0,
      isConfirmedStatus: (value) => value?.confirmed === true && Number.isSafeInteger(value.block_height) && value.block_height > 0,
      persistNetworkState: async () => {}, reconcileDappBroadcasts: async () => {}, loadLocks: async () => {},
      settingsDrawer: { classList: { contains: () => false } }, byId: () => ({ dataset: {} }),
      AbortController, setTimeout, clearTimeout,
    };
    context.historyObservationScopes = createHistoryObservationScopes(
      context.confirmationObservations, context.unsavedConfirmations,
      async (networkId) => (await local.get('history')).history?.[networkId],
    );
    const api = vm.runInNewContext(source.slice(writeStart, listenersEnd) + '\n' +
      source.slice(refreshStart, refreshEnd) + '\n({ refreshBalances, writeHistoryUpdate });', context);
    return { context, ...api };
  }
  return { surface, worker, read: async () => (await local.get('history')).history.mainnet };
}

function received(txid, blockTime) {
  return {
    txid, vin: [{ prevout: { scriptpubkey_address: 'external', value: 1_000 } }],
    vout: [{ scriptpubkey_address: 'mine', value: 900 }], fee: 100,
    status: { confirmed: true, block_height: 800, block_time: blockTime },
  };
}

for (const outcome of ['confirmed', 'unavailable']) {
  test(`a discovery behind the compaction floor is rechecked when status is ${outcome}`, async () => {
    const env = environment([]);
    let release, started;
    const fetching = new Promise((resolve) => { started = resolve; });
    const older = env.surface({ transactions: new Promise((resolve) => {
      release = () => resolve([received('discovered', 2_000)]);
    }), status: async () => {
      if (outcome === 'unavailable') throw new Error('Status unavailable');
      return { confirmed: true, block_height: 801, block_time: 2_000 };
    } });
    const fetch = older.context.fetch;
    older.context.fetch = async (...args) => {
      if (args[0].endsWith('/txs')) started();
      return fetch(...args);
    };
    const running = older.refreshBalances();
    await fetching;
    const newer = env.surface({ transactions: Array.from({ length: 300 }, (_, i) => received(`other-${i}`, 1_000 + i)) });
    await newer.refreshBalances();
    release();
    await running;
    const found = (await env.read()).find((tx) => tx.txid === 'discovered');
    assert.equal(Boolean(found), outcome === 'confirmed');
    if (found) assert.equal(found.blockHeight, 801);
  });
}

test('a long refresh retains observations only for saved history after it settles', async () => {
  const env = environment([]);
  const ui = env.surface({ transactions: Array.from({ length: 250 }, (_, i) => received(`tx-${i}`, 1_000 + i)) });
  await ui.refreshBalances();
  assert.equal((await env.read()).length, 10);
  assert.equal(ui.context.confirmationObservations.size, 10);
});

test('successful trimming releases confirmation markers for rows no longer shown', async () => {
  const initial = Array.from({ length: 10 }, (_, i) => ({
    txid: `old-${i}`, direction: 'received', confirmed: true, blockHeight: 800, blockTime: 1_000 + i, amountSats: 900,
  }));
  const env = environment(initial);
  const ui = env.surface({
    transactions: [
      ...initial.map((tx) => ({ ...received(tx.txid, tx.blockTime), status: { confirmed: false } })),
      ...Array.from({ length: 10 }, (_, i) => received(`new-${i}`, 2_000 + i)),
    ],
    status: async () => ({ confirmed: true, block_height: 800, block_time: 1_000 }),
  });
  await ui.refreshBalances();
  assert.ok((await env.read()).every((tx) => tx.txid.startsWith('new-')));
  assert.equal(ui.context.unsavedConfirmations.size, 0);
  assert.equal(ui.context.confirmationObservations.size, 10);
});

test('storage changes update other surfaces without replacing a newer unsaved observation', async () => {
  const initial = [{
    txid: 'tx', direction: 'received', confirmed: false, blockHeight: 0, blockTime: 0, amountSats: 900,
  }];
  const env = environment(initial);
  const popup = env.surface();
  const panel = env.surface();
  const older = await env.worker.beginObservation();
  const newer = await env.worker.beginObservation();
  recordConfirmationObservation('mainnet', { txid: 'tx', confirmed: true, blockHeight: 901, blockTime: 123 },
    popup.context.unsavedConfirmations, popup.context.confirmationObservations, newer);
  recordConfirmationObservation('mainnet', { txid: 'tx', confirmed: false },
    panel.context.unsavedConfirmations, panel.context.confirmationObservations, older);
  await panel.writeHistoryUpdate('mainnet', { patch: { txid: 'tx', changes: { confirmed: false } } });
  assert.equal((await env.read())[0].confirmed, false);
  assert.equal(popup.context.activity[0].confirmed, true);
  assert.equal(popup.context.activity[0].blockHeight, 901);
  assert.equal(panel.context.activity[0].confirmed, false);
  await popup.writeHistoryUpdate('mainnet', { patch: { txid: 'tx', changes: { confirmed: true } } });
  assert.equal((await env.read())[0].blockHeight, 901);
  assert.equal(panel.context.activity[0].blockHeight, 901);
});

test('refresh updates self-transfer status before the ten-row cutoff', async () => {
  const self = ['sent', 'received'].map((direction) => ({
    txid: 'self', networkId: 'mainnet', direction, confirmed: false, blockHeight: 0, blockTime: 0,
    firstSeen: 2_000_000, amountSats: 900, netSats: direction === 'sent' ? -900 : 900, destination: 'mine',
  }));
  const others = Array.from({ length: 10 }, (_, i) => received(`other-${i}`, 1_991 + i));
  const original = [...self, ...others.slice(0, 8).map((tx) => ({
    txid: tx.txid, direction: 'received', confirmed: true, blockHeight: 800,
    blockTime: tx.status.block_time, amountSats: 900,
  }))];
  const selfTx = {
    txid: 'self', vin: [{ prevout: { scriptpubkey_address: 'mine', value: 1_000 } }],
    vout: [{ scriptpubkey_address: 'mine', value: 900 }], fee: 100,
    status: { confirmed: true, block_height: 799, block_time: 1_990 },
  };
  const env = environment(original);
  const surface = env.surface({ transactions: [...others, selfTx] });
  await surface.refreshBalances();
  const saved = await env.read();
  assert.equal(saved.length, 10);
  assert.ok(saved.every((tx) => tx.confirmed));
  assert.ok(saved.every((tx) => tx.txid !== 'self'));
});

for (const result of ['pending', 'unavailable']) {
  test(`a known confirmation survives a pending address list when status is ${result}`, async () => {
    const initial = [{
      txid: 'tx', direction: 'received', confirmed: true, blockHeight: 800, blockTime: 1_990,
      confirmationRevision: 1, amountSats: 900,
    }];
    const env = environment(initial);
    const tx = { ...received('tx', 0), status: { confirmed: false } };
    const surface = env.surface({
      transactions: [tx],
      status: async () => {
        if (result === 'unavailable') throw new Error('Status unavailable');
        return { confirmed: false };
      },
    });
    await surface.refreshBalances();
    const [saved] = await env.read();
    assert.equal(saved.confirmed, result === 'unavailable');
    assert.equal(saved.blockHeight, result === 'unavailable' ? 800 : 0);
  });
}

test('a late refresh cannot replace a newer pending result from another surface', async () => {
  const initial = [{ txid: 'tx', direction: 'received', confirmed: false, blockHeight: 0, blockTime: 0, amountSats: 900 }];
  const env = environment(initial);
  let release;
  let started;
  const fetching = new Promise((resolve) => { started = resolve; });
  const older = env.surface({ transactions: new Promise((resolve) => {
    release = () => resolve([received('tx', 1_990)]);
  }) });
  const originalFetch = older.context.fetch;
  older.context.fetch = async (...args) => {
    if (args[0].endsWith('/txs')) started();
    return originalFetch(...args);
  };
  const newer = env.surface({ transactions: [{ ...received('tx', 0), status: { confirmed: false } }] });
  const running = older.refreshBalances();
  await Promise.race([fetching, running.then(() => { throw new Error('Refresh ended before the history request.'); })]);
  await newer.refreshBalances();
  release();
  await running;
  const [saved] = await env.read();
  assert.equal(saved.confirmed, false);
  assert.equal(saved.blockHeight, 0);
});

test('a late refresh cannot resurrect a row trimmed by a newer surface', async () => {
  const initial = [{
    txid: 'tx', direction: 'received', confirmed: false, blockHeight: 0, blockTime: 0,
    firstSeen: 2_000_000, amountSats: 900,
  }];
  const env = environment(initial);
  let release;
  let started;
  const fetching = new Promise((resolve) => { started = resolve; });
  const older = env.surface({ transactions: new Promise((resolve) => {
    release = () => resolve([{ ...received('tx', 0), status: { confirmed: false } }]);
  }) });
  const originalFetch = older.context.fetch;
  older.context.fetch = async (...args) => {
    if (args[0].endsWith('/txs')) started();
    return originalFetch(...args);
  };
  const newer = env.surface({ transactions: [
    ...Array.from({ length: 10 }, (_, i) => received(`other-${i}`, 1_991 + i)),
    received('tx', 1_990),
  ] });
  const running = older.refreshBalances();
  await Promise.race([fetching, running.then(() => { throw new Error('Refresh ended before the history request.'); })]);
  await newer.refreshBalances();
  assert.ok((await env.read()).every((tx) => tx.txid !== 'tx'));
  release();
  await running;
  const saved = await env.read();
  assert.equal(saved.length, 10);
  assert.ok(saved.every((tx) => tx.txid !== 'tx'));
});

for (const interruption of ['confirmation check', 'failed refresh']) {
  test(`a ${interruption} cannot hide an unrelated discovery from an older refresh`, async () => {
    const initial = [{ txid: 'known', direction: 'received', confirmed: false, blockHeight: 0, blockTime: 0 }];
    const env = environment(initial);
    let release;
    let started;
    const fetching = new Promise((resolve) => { started = resolve; });
    const older = env.surface({ transactions: new Promise((resolve) => {
      release = () => resolve([received('discovered', 1_990)]);
    }) });
    const originalFetch = older.context.fetch;
    older.context.fetch = async (...args) => {
      if (args[0].endsWith('/txs')) started();
      return originalFetch(...args);
    };
    const running = older.refreshBalances();
    await Promise.race([fetching, running.then(() => { throw new Error('Refresh ended too early.'); })]);
    const newer = env.surface();
    if (interruption === 'confirmation check') {
      const revision = await newer.context.beginHistoryObservation();
      recordConfirmationObservation('mainnet', { txid: 'known', confirmed: true, blockHeight: 801, blockTime: 1_991 },
        newer.context.unsavedConfirmations, newer.context.confirmationObservations, revision);
      await newer.writeHistoryUpdate('mainnet', { patch: { txid: 'known', changes: { confirmed: true } } });
    } else {
      const fetch = newer.context.fetch;
      newer.context.fetch = async (...args) => {
        if (args[0].endsWith('/txs')) throw new Error('History unavailable');
        return fetch(...args);
      };
      await newer.refreshBalances();
    }
    release();
    await running;
    const rows = await env.read();
    assert.ok(rows.some((tx) => tx.txid === 'discovered'));
    if (interruption === 'confirmation check') assert.equal(rows.find((tx) => tx.txid === 'known').blockHeight, 801);
  });
}

test('malformed newer history does not discard an older valid discovery', async () => {
  const env = environment([]);
  let release, started;
  const fetching = new Promise((resolve) => { started = resolve; });
  const older = env.surface({ transactions: new Promise((resolve) => {
    release = () => resolve([received('discovered', 1_990)]);
  }) });
  const fetch = older.context.fetch;
  older.context.fetch = async (...args) => {
    if (args[0].endsWith('/txs')) started();
    return fetch(...args);
  };
  const running = older.refreshBalances();
  await fetching;
  const newer = env.surface({ transactions: { error: 'Unavailable' } });
  assert.equal(await newer.refreshBalances(), false);
  release();
  await running;
  assert.ok((await env.read()).some((tx) => tx.txid === 'discovered'));
});

test('partial refresh trims stay protected from older pending results', async () => {
  const initial = [{ txid: 'old', direction: 'received', confirmed: false, firstSeen: 2_000_000 }];
  const env = environment(initial);
  let release, started;
  const fetching = new Promise((resolve) => { started = resolve; });
  const older = env.surface({ transactions: new Promise((resolve) => {
    release = () => resolve([{ ...received('old', 0), status: { confirmed: false } }]);
  }) });
  const fetch = older.context.fetch;
  older.context.fetch = async (...args) => {
    if (args[0].endsWith('/txs')) started();
    return fetch(...args);
  };
  const running = older.refreshBalances();
  await fetching;
  const newer = env.surface({ transactions: [
    ...Array.from({ length: 10 }, (_, i) => received(`other-${i}`, 1_991 + i)), received('old', 1_990),
  ] });
  const newerFetch = newer.context.fetch;
  newer.context.fetch = async (...args) => {
    if (args[0].endsWith('/txs/mempool')) throw new Error('Unavailable');
    return newerFetch(...args);
  };
  await newer.refreshBalances();
  assert.ok((await env.read()).every((tx) => tx.txid !== 'old'));
  release();
  await running;
  assert.ok((await env.read()).every((tx) => tx.txid !== 'old'));
});

test('stored history takes precedence over an obsolete snapshot', async () => {
  const initial = Array.from({ length: 10 }, (_, i) => ({
    txid: `new-${i}`, direction: 'received', confirmed: true, blockHeight: 800, blockTime: 1_991 + i,
  }));
  const env = environment(initial);
  const ui = env.surface({ status: async () => { throw new Error('Unavailable'); } });
  ui.context.networkSnapshots = { mainnet: { history: [
    { txid: 'old', direction: 'received', confirmed: false, firstSeen: 2_000_000 },
  ] } };
  await ui.refreshBalances();
  assert.ok((await env.read()).every((tx) => tx.txid !== 'old'));
});

test('a confirmed transaction absent from the address list is checked for a reorg', async () => {
  const env = environment([{ txid: 'tx', direction: 'received', confirmed: true, blockHeight: 900, blockTime: 123 }]);
  let checks = 0;
  await env.surface({ status: async () => { checks++; return { confirmed: false }; } }).refreshBalances();
  assert.equal(checks, 1);
  assert.equal((await env.read())[0].confirmed, false);
});

test('a single owned output can be recovered as a self-transfer without saved recipient metadata', async () => {
  const env = environment([]);
  const ui = env.surface({ transactions: [{
    txid: 'self', vin: [{ prevout: { scriptpubkey_address: 'mine', value: 1_000 } }],
    vout: [{ scriptpubkey_address: 'mine2', value: 900 }], fee: 100,
    status: { confirmed: true, block_height: 800, block_time: 1_990 },
  }] });
  ui.context.sendMessageWithTimeout = async () => ({ ok: true, locks: {
    a: { id: 'a', networkId: 'mainnet', address: 'mine' }, b: { id: 'b', networkId: 'mainnet', address: 'mine2' },
  }, walletDataEpoch: 'epoch-one' });
  await ui.refreshBalances();
  assert.deepEqual((await env.read()).map((tx) => [tx.direction, tx.amountSats]).sort(), [['received', 900], ['sent', 900]]);
});

test('a balance persistence failure does not prevent history discovery', async () => {
  const env = environment([]);
  const ui = env.surface({ transactions: [received('new', 1_990)] });
  const send = ui.context.sendMessage;
  const providerWrites = [];
  ui.context.chrome.storage.session.set = async (value) => providerWrites.push(value);
  ui.context.sendMessage = async (message) => message.type === 'pqsb:update-lock-state'
    ? { ok: false, error: 'Balance save failed' } : send(message);
  assert.equal(await ui.refreshBalances(), false);
  assert.equal((await env.read())[0].txid, 'new');
  assert.equal(providerWrites.length, 0);
});

test('incomplete confirmed status is treated as an invalid history response', async () => {
  const env = environment([]);
  const ui = env.surface({ transactions: [{ ...received('tx', 1_990), status: { confirmed: true } }] });
  assert.equal(await ui.refreshBalances(), false);
  assert.deepEqual(await env.read(), []);
});

test('a missing fee does not replace a known fee with zero', async () => {
  const env = environment([{ txid: 'tx', direction: 'received', confirmed: true,
    blockHeight: 800, blockTime: 1_990, feeSats: 100 }]);
  await env.surface({ transactions: [{ ...received('tx', 1_990), fee: null }] }).refreshBalances();
  assert.equal((await env.read())[0].feeSats, 100);
});

test('a failed provider request still selects the next provider', async () => {
  const env = environment([]);
  const ui = env.surface();
  ui.context.balanceProviderBases.push({ mainnet: 'https://other.test' });
  const fetch = ui.context.fetch;
  ui.context.fetch = async (url, options) => {
    if (url.endsWith('/txs')) throw new Error('Provider unavailable');
    return fetch(url, options);
  };
  const writes = [];
  ui.context.chrome.storage.session.set = async (value) => writes.push(value);
  assert.equal(await ui.refreshBalances(), false);
  assert.equal(writes[0].providers.mainnet, 1);
});

test('an older refresh cannot overwrite newer fee metadata', async () => {
  const initial = [{ txid: 'tx', direction: 'received', confirmed: true, blockHeight: 800, blockTime: 1_990, feeSats: 100 }];
  const env = environment(initial);
  let release, started;
  const fetching = new Promise((resolve) => { started = resolve; });
  const older = env.surface({ transactions: new Promise((resolve) => {
    release = () => resolve([{ ...received('tx', 1_990), fee: undefined }]);
  }) });
  const fetch = older.context.fetch;
  older.context.fetch = async (...args) => {
    if (args[0].endsWith('/txs')) started();
    return fetch(...args);
  };
  const running = older.refreshBalances();
  await fetching;
  const newer = env.surface();
  const revision = await newer.context.beginHistoryObservation();
  recordConfirmationObservation('mainnet', initial[0], newer.context.unsavedConfirmations,
    newer.context.confirmationObservations, revision);
  await newer.writeHistoryUpdate('mainnet', { patch: { txid: 'tx', changes: {
    feeSats: 200, metadataRevision: revision, confirmed: true, blockHeight: 800, blockTime: 1_990,
  } } });
  release();
  await running;
  assert.equal((await env.read())[0].feeSats, 200);
});

test('a slow second network does not hold up the selected network history', async () => {
  const env = environment([]);
  const ui = env.surface({ transactions: [received('selected', 1_990)] });
  ui.context.balanceProviderBases = [{ mainnet: 'https://example.test', testnet4: 'https://other.test' }];
  ui.context.sendMessageWithTimeout = async () => ({ ok: true, locks: {
    a: { id: 'a', networkId: 'mainnet', address: 'mine' },
    b: { id: 'b', networkId: 'testnet4', address: 'other' },
  }, walletDataEpoch: 'epoch-one' });
  let release, started;
  const waiting = new Promise((resolve) => { started = resolve; });
  const slow = new Promise((resolve) => { release = () => resolve({ ok: true, json: async () => [] }); });
  const fetch = ui.context.fetch;
  ui.context.fetch = async (...args) => {
    try {
      const requestUrl = new URL(args[0]);
      if (requestUrl.protocol === 'https:' && requestUrl.hostname === 'other.test') { started(); return slow; }
    } catch {}
    return fetch(...args);
  };
  let timeout;
  try {
    const refreshing = ui.refreshBalances();
    await waiting;
    await Promise.race([refreshing, new Promise((_, reject) => {
      timeout = setTimeout(() => reject(new Error('Selected network was blocked')), 1_000);
    })]);
    assert.equal((await env.read())[0].txid, 'selected');
  } finally {
    clearTimeout(timeout);
    release();
  }
});
