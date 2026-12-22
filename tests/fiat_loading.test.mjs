import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const source = await readFile(new URL('../popup.js', import.meta.url), 'utf8');
const start = source.indexOf('async function refreshBitcoinPrice(');
const end = source.indexOf('\nfunction historyDirection(', start);
assert.ok(start >= 0 && end > start);

test('switching currency updates loading state while reusing the pending price request', async () => {
  let resolvePrices;
  let requests = 0;
  const renders = [];
  const applied = [];
  const context = {
    selectedCurrency: 'USD',
    fiatLoadingCode: null,
    bitcoinPriceRequest: null,
    btcUsdPrice: 0,
    fiatPriceCache: {
      refresh() {
        requests++;
        return new Promise((resolve) => { resolvePrices = resolve; });
      },
    },
    renderBalance() { renders.push(context.fiatLoadingCode); },
    applyFiatQuotes(cache) { applied.push(cache); },
  };
  const refresh = vm.runInNewContext(`${source.slice(start, end)}\nrefreshBitcoinPrice;`, context);
  const first = refresh();
  context.selectedCurrency = 'EUR';
  const second = refresh();
  assert.equal(requests, 1);
  assert.deepEqual(renders, ['USD', 'EUR']);
  const prices = { prices: { USD: 100, EUR: 90 } };
  resolvePrices(prices);
  await Promise.all([first, second]);
  assert.deepEqual(applied, [prices]);
  assert.equal(context.fiatLoadingCode, null);
});
