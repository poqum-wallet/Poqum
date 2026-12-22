import { FIAT_CURRENCIES, freshFiatPrice } from './fiat-currency.js';

export const FIAT_PRICE_CACHE_KEY = 'pq-wallet-fiat-prices-v1';
export const FIAT_PRICE_TTL_MS = 60_000;
const codes = FIAT_CURRENCIES.map(({ code }) => code.toLowerCase());
export const FIAT_PRICE_URL = `https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=${codes.join(',')}`;

export function createFiatPriceCache({ storage, fetchPrice = (...args) => fetch(...args), now = Date.now, locks = globalThis.navigator?.locks }) {
  let pending = null;
  let retryAfter = 0;
  async function read({ allowStale = false } = {}) {
    const stored = await storage.get(FIAT_PRICE_CACHE_KEY);
    const cache = stored[FIAT_PRICE_CACHE_KEY];
    if (!cache || !Number.isFinite(cache.prices?.USD) || cache.prices.USD <= 0
      || !Number.isFinite(cache.fetchedAt) || cache.fetchedAt > now()) return null;
    if (!allowStale && !freshFiatPrice({ price: cache.prices.USD, fetchedAt: cache.fetchedAt }, FIAT_PRICE_TTL_MS, now())) return null;
    return cache;
  }
  async function refresh() {
    if (pending) return pending;
    const fetchCachedPrices = async () => {
      const stored = await storage.get(FIAT_PRICE_CACHE_KEY);
      const cache = stored[FIAT_PRICE_CACHE_KEY];
      if (cache && freshFiatPrice({ price: cache.prices?.USD, fetchedAt: cache.fetchedAt }, FIAT_PRICE_TTL_MS, now())) return cache;
      retryAfter = Math.max(retryAfter, Number(cache?.retryAfter) || 0);
      if (retryAfter > now()) return null;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8_000);
      try {
        const response = await fetchPrice(FIAT_PRICE_URL, { cache: 'no-store', signal: controller.signal });
        if (!response.ok) {
          const error = new Error(`CoinGecko HTTP ${response.status}`);
          if (response.status === 429) {
            const header = response.headers?.get('Retry-After');
            const seconds = Number(header);
            const date = Date.parse(header || '');
            error.retryMs = Math.max(60_000, header && Number.isFinite(seconds) ? seconds * 1000 : Number.isFinite(date) ? date - now() : 0);
          }
          throw error;
        }
        const data = (await response.json())?.bitcoin;
        const prices = {};
        for (const code of codes) {
          const price = Number(data?.[code]);
          if (Number.isFinite(price) && price > 0) prices[code.toUpperCase()] = price;
        }
        if (!prices.USD) throw new Error('Invalid Bitcoin price response');
        const next = { prices, fetchedAt: now() };
        retryAfter = 0;
        try {
          await storage.set({ [FIAT_PRICE_CACHE_KEY]: next });
        } catch {
          // A cache write failure should not discard a valid live quote.
        }
        return next;
      } catch (error) {
        const failures = Math.min(6, (Number(cache?.failures) || 0) + 1);
        const delay = error.retryMs || Math.min(300_000, 15_000 * 2 ** (failures - 1));
        retryAfter = now() + delay;
        try {
          await storage.set({ [FIAT_PRICE_CACHE_KEY]: { ...cache, failures, retryAfter } });
        } catch {
          // Keep the retry delay in memory if storage is unavailable.
        }
        return null;
      } finally {
        clearTimeout(timeout);
      }
    };
    // Extension pages share this lock when Web Locks is available.
    pending = locks?.request ? locks.request('poqum-fiat-price-cache', fetchCachedPrices) : fetchCachedPrices();
    try { return await pending; }
    finally { pending = null; }
  }
  return { read, refresh, retryDelay: () => Math.max(0, retryAfter - now()) };
}
