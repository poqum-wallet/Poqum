import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import { formatFiatAmount } from '../src/fiat-currency.js';
import { FIAT_PRICE_TTL_MS } from '../src/fiat-price-cache.js';

const source = await readFile(new URL('../popup.js', import.meta.url), 'utf8');

test('Home keeps the last amount through a failed refresh and replaces it on success', async () => {
  const homeStart = source.indexOf('function homeFiatForSats(');
  const homeEnd = source.indexOf('\nfunction renderCurrencyOptions(', homeStart);
  const start = source.indexOf('function applyFiatQuotes(');
  const end = source.indexOf('\nfunction historyDirection(', start);
  assert.ok(homeStart >= 0 && homeEnd > homeStart && start >= 0 && end > start);
  let response = null;
  const timers = [];
  const context = {
    selectedCurrency: 'EUR', activeNetworkId: 'mainnet', btcUsdPrice: 0, activeTransactionDetails: null,
    dappPaymentRequestId: null,
    fiatPrices: new Map(), fiatExpiryTimer: null, bitcoinPriceRequest: null,
    BTC_PRICE_CACHE_TTL_MS: FIAT_PRICE_TTL_MS, formatFiatAmount,
    fiatPriceCache: { refresh: async () => response, retryDelay: () => 30_000 },
    renderBalance() {}, renderSendFeeFiat() {}, refreshFeeOptionFiat() {}, renderHistory() {}, renderDappReviewFiatQuote() {}, clearTimeout() {},
    setTimeout: (_callback, delay) => { timers.push(delay); return timers.length; },
  };
  const api = vm.runInNewContext(source.slice(homeStart, homeEnd) + '\n' + source.slice(start, end)
    + '\n({ homeFiatForSats, applyFiatQuotes, refreshBitcoinPrice });', context);
  api.applyFiatQuotes({ prices: { USD: 100, EUR: 90 }, fetchedAt: Date.now() - FIAT_PRICE_TTL_MS });
  const previous = api.homeFiatForSats(100_000_000);
  await api.refreshBitcoinPrice();
  assert.equal(api.homeFiatForSats(100_000_000), previous);
  assert.equal(timers.at(-1), 30_000);
  response = { prices: { USD: 200, EUR: 180 }, fetchedAt: Date.now() };
  await api.refreshBitcoinPrice();
  assert.notEqual(api.homeFiatForSats(100_000_000), previous);
});
