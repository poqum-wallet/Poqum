import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import * as history from '../src/history-merge.js';

const source = await readFile(new URL('../popup.js', import.meta.url), 'utf8');

for (const failure of ['history', 'snapshot']) {
  test(`accepted submission stays successful when ${failure} persistence fails`, async () => {
    const spend = {
      signedTx: 'signed', txid: 'tx', lock: { networkId: 'mainnet' }, inputs: [{ lock: { id: 'lock' } }],
      recipientSats: 100, feeSats: 1, destination: 'recipient',
    };
    let stage, posts = 0;
    const context = {
      walletDataEpoch: 'epoch-one',
      historyObservationScopes: { begin: () => async () => {}, invalidate: async () => {} },
      ...history, currentSpend: spend, apiBases: { mainnet: 'https://example.test' },
      fetch: async () => { posts++; return { ok: true, text: async () => 'tx' }; },
      sendMessage: async () => ({ ok: true }),
      writeHistoryUpdate: async () => { if (failure === 'history') throw new Error('Unavailable'); return []; },
      queueNetworkSnapshotsWrite: async () => { throw new Error('Unavailable'); },
      allLocks: [], networkSnapshots: {}, activeNetworkId: 'mainnet', applyUnsavedConfirmations: (rows) => rows,
      explorerTxBases: { mainnet: 'https://example.test/tx/' },
      unsavedConfirmations: new Map(), confirmationObservations: new Map(),
      byId: () => ({ innerHTML: '' }), setStage: (value) => { stage = value; }, setSendStatus() {},
      renderHistory() {}, refreshBalances: async () => true, AbortController, setTimeout, clearTimeout,
    };
    const start = source.indexOf('async function submitSignedSpend(');
    const end = source.indexOf("byId('retry-submit').addEventListener", start);
    const submit = vm.runInNewContext(source.slice(start, end) + '\nsubmitSignedSpend;', context);
    await submit(spend);
    assert.equal(posts, 1);
    assert.equal(stage, 'broadcast');
    assert.equal(spend.networkAccepted, true);
    assert.equal(spend.submissionFailed, false);
  });
}

test('invalid confirmation responses show retry feedback and clear it after the timer', async () => {
  let timer, renders = 0;
  const states = [];
  const row = { setAttribute() {}, removeAttribute() {}, querySelector: () => ({}) };
  const icon = { setAttribute() {} };
  const wrap = {
    dataset: { historyCheckKey: 'history-check-mainnet-tx' }, classList: { add() {}, remove() {} },
    querySelector: (selector) => selector === '.history-item' ? row : icon,
  };
  const context = {
    walletDataEpoch: 'epoch-one',
    historyObservationScopes: { begin: () => async () => {}, invalidate: async () => {} },
    ...history, activeNetworkId: 'mainnet', historyConfirmationChecks: new Map(),
    unsavedConfirmations: new Map(), confirmationObservations: new Map(), beginHistoryObservation: async () => 1,
    apiBases: { mainnet: 'https://example.test' }, fetchJsonWithTimeout: async () => ({}),
    document: { querySelectorAll: () => [wrap] }, setHistorySubtitle: (_, text) => states.push(text),
    window: { setTimeout: (callback) => { timer = callback; } }, renderHistory: () => { renders++; },
  };
  const start = source.indexOf('function historyCheckId(');
  const end = source.indexOf('\nfunction setHistorySubtitle(', start);
  const check = vm.runInNewContext(source.slice(start, end) + '\ncheckTransactionConfirmation;', context);
  await check({ txid: 'tx', networkId: 'mainnet', confirmed: false });
  assert.equal(context.historyConfirmationChecks.values().next().value.phase, 'error');
  assert.ok(states.at(-1).includes('Could not check'));
  timer();
  assert.equal(context.historyConfirmationChecks.size, 0);
  assert.equal(renders, 1);
});

test('an open detail sheet adopts updated history metadata from another surface', () => {
  const nodes = new Map();
  const byId = (id) => {
    if (!nodes.has(id)) nodes.set(id, { style: {}, classList: { toggle() {} }, querySelector: () => ({}) });
    return nodes.get(id);
  };
  let listener;
  const tx = { txid: 'tx', networkId: 'mainnet', direction: 'received', confirmed: true, blockHeight: 900,
    blockTime: 123, amountSats: 900, feeSats: 100 };
  const context = {
    historyObservationScopes: { begin: () => async () => {}, invalidate: async () => {} },
    ...history, activeNetworkId: 'mainnet', activeTransactionDetails: tx, activity: [tx],
    historyStorageRevision: 0, HISTORY_KEY: 'history', unsavedConfirmations: new Map(), confirmationObservations: new Map(),
    compareHistoryActivity: () => 0, historyDirection: (item) => item.direction,
    transactionSortTime: (item) => item.blockTime * 1000, balanceHidden: false, balanceInSats: true,
    byId, coinUnit: () => 'BTC', usdForSats: () => '', sats: (n) => `${n} sats`, compactAddress: (v) => v,
    explorerTxBases: { mainnet: 'https://example.test/' }, renderHistory() {},
    chrome: { storage: { onChanged: { addListener: (fn) => { listener = fn; } } } },
  };
  vm.runInNewContext(source.slice(source.indexOf('function reconcileHistoryStorage('), source.indexOf('async function sendMessageWithTimeout('))
    + '\n' + source.slice(source.indexOf('function renderTransactionDetails('), source.indexOf('\nfunction renderVaults(')), context);
  listener({ history: { newValue: { mainnet: [{ ...tx, amountSats: 800, feeSats: 200 }] } } }, 'local');
  assert.equal(byId('transaction-detail-btc').textContent, '+800');
  assert.equal(byId('transaction-detail-fee').textContent, '200 sats');
});

test('transaction details distinguish missing fees from a zero fee', () => {
  const nodes = new Map();
  const byId = (id) => {
    if (!nodes.has(id)) nodes.set(id, { style: {}, classList: { toggle() {} }, querySelector: () => ({}) });
    return nodes.get(id);
  };
  const context = {
    ...history, activeNetworkId: 'mainnet', unsavedConfirmations: new Map(), confirmationObservations: new Map(),
    historyDirection: () => 'received', transactionSortTime: () => 123, balanceHidden: false, balanceInSats: true,
    byId, coinUnit: () => 'BTC', usdForSats: (n) => `USD ${n}`, sats: (n) => `${n} sats`, compactAddress: (v) => v,
    explorerTxBases: { mainnet: 'https://example.test/' },
  };
  const render = vm.runInNewContext(source.slice(source.indexOf('function renderTransactionDetails('),
    source.indexOf('\nfunction renderVaults(')) + '\nrenderTransactionDetails;', context);
  for (const [feeSats, label, fiat] of [[null, 'Unavailable', ''], [undefined, 'Unavailable', ''],
    [0, '0 sats', 'USD 0'], [100, '100 sats', 'USD 100']]) {
    render({ txid: 'tx', confirmed: true, amountSats: 900, feeSats });
    assert.equal(byId('transaction-detail-fee').textContent, label);
    assert.equal(byId('transaction-detail-fee-usd').textContent, fiat);
  }
  context.balanceHidden = true;
  render({ txid: 'tx', confirmed: true, amountSats: 900, feeSats: null });
  assert.equal(byId('transaction-detail-fee').textContent, '•••• sats');
  assert.equal(byId('transaction-detail-fee-usd').textContent, '');
});

for (const [storedFee, expectedFee, expectedRevision] of [[{ feeSats: 100, feeRevision: 1 }, 200, 3],
  [{ feeSats: null, metadataRevision: 8 }, 200, 3], [{ feeSats: 300, feeRevision: 4 }, 300, 4]]) {
  test(`open details keep the newest known fee after a storage update ${JSON.stringify(storedFee)}`, async () => {
    let listener, tipStarted, releaseTip, saved;
    const waitingForTip = new Promise((resolve) => { tipStarted = resolve; });
    const tx = { txid: 'tx', networkId: 'mainnet', direction: 'received', confirmed: true,
      blockHeight: 900, blockTime: 123, feeSats: 100, feeRevision: 1, metadataRevision: 1 };
    const context = {
      walletDataEpoch: 'epoch-one',
      ...history, activeNetworkId: 'mainnet', activeTransactionDetails: null, activity: [tx],
      historyStorageRevision: 0, HISTORY_KEY: 'history', unsavedConfirmations: new Map(), confirmationObservations: new Map(),
      historyObservationScopes: { begin: () => async () => {}, invalidate: async () => {} },
      chrome: { storage: { onChanged: { addListener: (fn) => { listener = fn; } } } },
      compareHistoryActivity: () => 0, historyDirection: (item) => item.direction,
      byId: () => ({ open: true, classList: { add() {} }, setAttribute() {} }),
      renderTransactionDetails() {}, renderHistory() {}, beginHistoryObservation: async () => 3,
      apiBases: { mainnet: 'https://example.test' },
      fetchJsonWithTimeout: async (url) => {
        if (url.includes('/blocks/tip/')) {
          tipStarted();
          return new Promise((resolve) => { releaseTip = resolve; });
        }
        return { fee: 200 };
      },
      writeHistoryUpdate: async (_, update) => { saved = update; },
    };
    vm.runInNewContext(source.slice(source.indexOf('function reconcileHistoryStorage('),
      source.indexOf('async function sendMessageWithTimeout(')), context);
    const show = vm.runInNewContext(source.slice(source.indexOf('async function showTransactionDetails('),
      source.indexOf('\nfunction closeTransactionDetails(')) + '\nshowTransactionDetails;', context);
    const showing = show(tx);
    await waitingForTip;
    listener({ history: { newValue: { mainnet: [{ ...tx, ...storedFee }] } } }, 'local');
    releaseTip(905);
    await showing;
    assert.equal(tx.feeSats, expectedFee);
    assert.equal(tx.feeRevision, expectedRevision);
    assert.equal(saved.patch.changes.feeSats, expectedFee);
    assert.equal(saved.patch.changes.feeRevision, expectedRevision);
  });
}

test('a failed tip request preserves the known confirmation count for the same block', async () => {
  const tx = { txid: 'tx', networkId: 'mainnet', direction: 'received', confirmed: true,
    blockHeight: 900, blockTime: 123, confirmations: 6 };
  let saved;
  const dialog = { open: true, classList: { add() {} } };
  const context = {
    walletDataEpoch: 'epoch-one',
    historyObservationScopes: { begin: () => async () => {}, invalidate: async () => {} },
    ...history, activeTransactionDetails: null, activeNetworkId: 'mainnet', activity: [tx],
    unsavedConfirmations: new Map(), confirmationObservations: new Map(),
    byId: (id) => id === 'transaction-dialog' ? dialog : { setAttribute() {}, textContent: '' },
    renderTransactionDetails() {}, renderHistory() {}, beginHistoryObservation: async () => 2,
    apiBases: { mainnet: 'https://example.test' },
    fetchJsonWithTimeout: async (url) => {
      if (url.includes('/blocks/tip/')) throw new Error('Tip unavailable');
      return { status: { confirmed: true, block_height: 900, block_time: 123 } };
    },
    writeHistoryUpdate: async (_, update) => { saved = update; },
  };
  const show = vm.runInNewContext(source.slice(source.indexOf('async function showTransactionDetails('),
    source.indexOf('\nfunction closeTransactionDetails(')) + '\nshowTransactionDetails;', context);
  await show(tx);
  assert.equal(tx.confirmations, 6);
  assert.equal(saved.patch.changes.confirmations, 6);
});

test('offsetting pending balances remain visible and a failed refresh reports failure', async () => {
  class Element {
    constructor() {
      this.dataset = {}; this.children = []; this.events = {}; this.className = '';
      this.classList = { add() {}, remove() {} };
    }
    append(...children) { for (const child of children) { child.parent = this; this.children.push(child); } }
    replaceChildren() { this.children = []; }
    setAttribute() {}
    addEventListener(name, callback) { this.events[name] = callback; }
    closest() { return this.parent; }
    querySelector(selector) { return this.children.flatMap((child) => [child, child.querySelector(selector)]).find((child) =>
      child && selector.split('.').filter(Boolean).every((part) => child.className.split(' ').includes(part))) || null; }
  }
  const nodes = new Map();
  const byId = (id) => {
    if (!nodes.has(id)) nodes.set(id, new Element());
    return nodes.get(id);
  };
  const list = byId('history-list');
  const document = {
    createElement: () => new Element(), createElementNS: () => new Element(),
    querySelector: (selector) => list.querySelector(selector),
  };
  const timers = [];
  const context = {
    historyObservationScopes: { begin: () => async () => {}, invalidate: async () => {} },
    byId, document, activeNetworkId: 'mainnet', balanceInSats: true, activity: [],
    currentLocks: [{ balance: { unconfirmed: 1_000 } }, { balance: { unconfirmed: -1_000 } }],
    localization: { t: (value) => value }, historyDirection: () => null, compareHistoryActivity: () => 0,
    formatSignedHistoryAmount: (amount, direction) => `${direction} ${amount}`,
    refreshBalances: async () => false, window: { setTimeout: (callback) => timers.push(callback) },
  };
  const render = vm.runInNewContext(source.slice(source.indexOf('function renderHistory('), source.indexOf('\nfunction historyCheckId('))
    + '\nrenderHistory;', context);
  render();
  assert.equal(byId('history-empty').hidden, true);
  assert.equal(list.children.length, 2);
  const received = document.querySelector('.pending-balance.received');
  assert.ok(received);
  assert.ok(document.querySelector('.pending-balance.sent'));
  await received.events.click();
  assert.equal(received.querySelector('.pending-caption').textContent, 'Could not check · tap to retry');
  timers[0]();
  assert.equal(document.querySelector('.pending-balance.received').querySelector('.pending-caption').textContent, 'Unconfirmed');
});
