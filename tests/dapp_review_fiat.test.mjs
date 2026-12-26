import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import { FIAT_PRICE_TTL_MS } from '../src/fiat-price-cache.js';

const source = await readFile(new URL('../popup.js', import.meta.url), 'utf8');

test('visible dApp review refreshes quotes and updates its amount without rebuilding', () => {
  const usdStart = source.indexOf('function usdForSats(');
  const usdEnd = source.indexOf('\nfunction homeFiatForSats(', usdStart);
  const start = source.indexOf('function applyFiatQuotes(');
  const end = source.indexOf('\nasync function loadCachedBitcoinPrice(', start);
  assert.ok(usdStart >= 0 && usdEnd > usdStart && start >= 0 && end > start);
  const amount = { textContent: '', hidden: true };
  const views = {
    'home-view': { hidden: true },
    'send-view': { hidden: false },
    'send-summary': { querySelector: () => amount },
  };
  let requests = 0;
  const context = {
    dappPaymentRequestId: 'request', sendStage: 'review', activeNetworkId: 'mainnet',
    currentSpend: { recipientSats: 100_000_000, lock: { networkId: 'mainnet' } },
    btcUsdPrice: 0, fiatPrices: new Map(), fiatExpiryTimer: null,
    BTC_PRICE_CACHE_TTL_MS: FIAT_PRICE_TTL_MS, activeTransactionDetails: null,
    byId: (id) => views[id], refreshBitcoinPrice: () => { requests++; },
    renderSendFeeFiat() {}, refreshFeeOptionFiat() {}, renderHistory() {}, renderBalance() {}, clearTimeout() {}, setTimeout() {},
  };
  const api = vm.runInNewContext(source.slice(usdStart, usdEnd) + '\n' + source.slice(start, end)
    + '\n({ applyFiatQuotes, refreshVisibleFiatQuotes });', context);
  api.refreshVisibleFiatQuotes();
  assert.equal(requests, 1);
  api.applyFiatQuotes({ prices: { USD: 100 }, fetchedAt: Date.now() });
  assert.equal(amount.textContent, '≈ $100.00');
  assert.equal(amount.hidden, false);
  api.applyFiatQuotes({ prices: { USD: 120 }, fetchedAt: Date.now() });
  assert.equal(amount.textContent, '≈ $120.00');
  context.sendStage = 'search';
  api.refreshVisibleFiatQuotes();
  context.sendStage = 'review';
  views['send-view'].hidden = true;
  api.refreshVisibleFiatQuotes();
  views['send-view'].hidden = false;
  context.activeNetworkId = 'testnet4';
  api.refreshVisibleFiatQuotes();
  assert.equal(requests, 1);
});
