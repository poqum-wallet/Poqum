import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const popupSource = await readFile(new URL('../popup.js', import.meta.url), 'utf8');
const start = popupSource.indexOf('async function checkTransactionConfirmation(');
const end = popupSource.indexOf('\nfunction setHistorySubtitle(', start);
assert.notEqual(start, -1, 'confirmation handler should exist');
assert.notEqual(end, -1, 'confirmation handler should have a clear end');
const confirmationSource = `${popupSource.slice(start, end)}\ncheckTransactionConfirmation;`;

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
  const handler = vm.runInNewContext(confirmationSource, {
    activeNetworkId: 'testnet4',
    apiBases: { testnet4: 'https://explorer.example/api' },
    fetchJsonWithTimeout: async () => ({ confirmed: true, block_height: 123, block_time: 456 }),
    chrome: { storage: { local: {
      get: async () => ({ 'history-key': storedHistory }),
      set: async (value) => { savedHistory = value['history-key']; },
    } } },
    HISTORY_KEY: 'history-key',
    activity: [tx],
    refreshBalances: async () => { refreshedBalances = true; },
    setHistorySubtitle: (_row, text) => { subtitle.textContent = text; },
    transactionTimeLabel: () => 'Today',
    window: { setTimeout() {} },
  });

  await handler(tx, row, wrap, checkButton);

  assert.equal(tx.confirmed, true);
  assert.equal(tx.blockHeight, 123);
  assert.equal(savedHistory.testnet4[0].confirmed, true);
  assert.equal(refreshedBalances, true);
  assert.equal(checkButton.disabled, false);
});
