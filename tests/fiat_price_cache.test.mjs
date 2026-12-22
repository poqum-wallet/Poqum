import test from 'node:test';
import assert from 'node:assert/strict';
import { createFiatPriceCache, FIAT_PRICE_CACHE_KEY, FIAT_PRICE_URL, FIAT_PRICE_TTL_MS } from '../src/fiat-price-cache.js';
import { FIAT_CURRENCIES } from '../src/fiat-currency.js';

function storageMock() {
  const data = {};
  return {
    async get(key) { return { [key]: data[key] }; },
    async set(values) { Object.assign(data, values); },
  };
}

test('returns a live quote when saving it fails without recording a provider retry', async () => {
  const writes = [];
  const cache = createFiatPriceCache({
    locks: null,
    now: () => 1000,
    storage: {
      get: async () => ({}),
      set: async (value) => {
        writes.push(value);
        throw new Error('Storage unavailable');
      },
    },
    fetchPrice: async () => ({ ok: true, json: async () => ({ bitcoin: { usd: 100, eur: 90 } }) }),
  });
  const quote = await cache.refresh();
  assert.equal(quote.prices.USD, 100);
  assert.equal(quote.prices.EUR, 90);
  assert.equal(quote.fetchedAt, 1000);
  assert.equal(writes.length, 1);
  assert.equal(writes[0][FIAT_PRICE_CACHE_KEY].retryAfter, undefined);
});

test('all supported currencies share one request and a 60 second cache', async () => {
  let time = 1000;
  let calls = 0;
  const storage = storageMock();
  const prices = Object.fromEntries(FIAT_CURRENCIES.map(({ code }) => [code.toLowerCase(), 100]));
  const cache = createFiatPriceCache({
    storage, locks: null, now: () => time,
    fetchPrice: async (url) => {
      calls += 1;
      assert.equal(url, FIAT_PRICE_URL);
      for (const { code } of FIAT_CURRENCIES) assert.ok(url.includes(code.toLowerCase()));
      return { ok: true, json: async () => ({ bitcoin: prices }) };
    },
  });
  const [a, b] = await Promise.all([cache.refresh(), cache.refresh()]);
  assert.deepEqual(a, b);
  assert.equal(calls, 1);
  assert.equal(a.prices.JPY, 100);
  time += FIAT_PRICE_TTL_MS - 1;
  assert.equal((await cache.refresh()).prices.EUR, 100);
  assert.equal(calls, 1);
  time += 1;
  await cache.refresh();
  assert.equal(calls, 2);
});

test('rate limiting persists a retry delay across cache instances', async () => {
  let time = 1000;
  let calls = 0;
  const storage = storageMock();
  const options = {
    storage, locks: null, now: () => time,
    fetchPrice: async () => {
      calls += 1;
      return { ok: false, status: 429, headers: new Headers({ 'Retry-After': '120' }) };
    },
  };
  assert.equal(await createFiatPriceCache(options).refresh(), null);
  const other = createFiatPriceCache(options);
  assert.equal(await other.refresh(), null);
  assert.equal(calls, 1);
  assert.equal((await storage.get(FIAT_PRICE_CACHE_KEY))[FIAT_PRICE_CACHE_KEY].retryAfter, 121000);
  time += 120_000;
  await other.refresh();
  assert.equal(calls, 2);
});

test('keeps the last quote through failures and replaces it after the backoff', async () => {
  let time = 1000;
  let calls = 0;
  const storage = storageMock();
  const cache = createFiatPriceCache({
    storage, locks: null, now: () => time,
    fetchPrice: async () => {
      calls++;
      if (calls === 2) throw new Error('Offline');
      return { ok: true, json: async () => ({ bitcoin: { usd: calls * 100, eur: calls * 90 } }) };
    },
  });
  const first = await cache.refresh();
  time += FIAT_PRICE_TTL_MS;
  assert.equal(await cache.read(), null);
  assert.equal(await cache.refresh(), null);
  assert.equal(cache.retryDelay(), 15_000);
  assert.deepEqual((await cache.read({ allowStale: true })).prices, first.prices);
  assert.equal(await cache.refresh(), null);
  assert.equal(calls, 2);
  time += 15_000;
  const next = await cache.refresh();
  assert.equal(next.prices.USD, 300);
  assert.deepEqual((await cache.read()).prices, next.prices);
  assert.equal(cache.retryDelay(), 0);
});
