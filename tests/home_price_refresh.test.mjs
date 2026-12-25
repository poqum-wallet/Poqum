import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import { freshFiatPrice } from '../src/fiat-currency.js';
import { FIAT_PRICE_TTL_MS } from '../src/fiat-price-cache.js';

const source = await readFile(new URL('../popup.js', import.meta.url), 'utf8');
const start = source.indexOf('function showView(');
const end = source.indexOf('\nlet activeUnlockReveal', start);
assert.ok(start >= 0 && end > start);

test('returning Home refreshes missing or expired mainnet quotes only', () => {
  const views = Object.fromEntries(['security', 'home', 'receive', 'send'].map((name) => [
    `${name}-view`, { hidden: true, scrollTop: 10 },
  ]));
  const prices = new Map();
  let requests = 0;
  const context = {
    byId: (id) => views[id],
    activeNetworkId: 'mainnet',
    fiatPrices: prices,
    freshFiatPrice,
    BTC_PRICE_CACHE_TTL_MS: FIAT_PRICE_TTL_MS,
    refreshBitcoinPrice: () => { requests++; },
  };
  const showView = vm.runInNewContext(`${source.slice(start, end)}\nshowView;`, context);
  showView('receive');
  assert.equal(requests, 0);
  showView('home');
  assert.equal(views['home-view'].hidden, false);
  assert.equal(requests, 1);
  prices.set('USD', { price: 100, fetchedAt: Date.now() });
  showView('home');
  assert.equal(requests, 1);
  prices.set('USD', { price: 100, fetchedAt: Date.now() - FIAT_PRICE_TTL_MS });
  showView('home');
  assert.equal(requests, 2);
  context.activeNetworkId = 'testnet4';
  showView('home');
  assert.equal(requests, 2);
});
