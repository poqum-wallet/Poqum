import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { currencyGroups, currencyRadioIndex, fiatCurrencySymbol, formatFiatSats, freshFiatPrice, isFiatCurrency } from '../src/fiat-currency.js';

test('currency picker groups popular currencies and searches by code or name', () => {
  const groups = currencyGroups();
  assert.deepEqual(groups[0].currencies.map(({ code }) => code), ['none']);
  assert.deepEqual(groups[1].currencies.map(({ code }) => code), ['USD', 'EUR', 'GBP']);
  assert.deepEqual(currencyGroups('yen')[0].currencies.map(({ code }) => code), ['JPY']);
  assert.deepEqual(currencyGroups('eur')[0].currencies.map(({ code }) => code), ['EUR']);
  assert.equal(currencyGroups('missing')[0].currencies.length, 0);
});

test('fiat amounts use the selected currency and support hiding values', () => {
  assert.equal(formatFiatSats(100_000_000, 'USD', 12345), '≈ $12,345.00 USD');
  assert.equal(formatFiatSats(100_000_000, 'JPY', 12345), '≈ ¥12,345 JPY');
  assert.equal(formatFiatSats(100_000_000, 'TRY', 824.26), '≈ ₺824.26 TRY');
  assert.equal(formatFiatSats(100_000_000, 'EUR', 15.98), '≈ €15.98 EUR');
  assert.equal(formatFiatSats(100_000_000, 'CAD', 15.98), '≈ C$15.98 CAD');
  assert.equal(formatFiatSats(100_000_000, 'none', 12345), '');
  assert.equal(formatFiatSats(100_000_000, 'EUR', undefined), '');
  assert.equal(formatFiatSats(100_000_000, 'USD', 0), '');
  assert.equal(formatFiatSats(100_000_000, 'USD', 0, { allowZero: true }), '≈ $0.00 USD');
  assert.equal(isFiatCurrency('unsupported'), false);
});

test('fiat quotes expire at the freshness limit', () => {
  assert.equal(freshFiatPrice({ price: 10, fetchedAt: 1000 }, 60, 1059), 10);
  assert.equal(freshFiatPrice({ price: 10, fetchedAt: 1000 }, 60, 1060), 0);
  assert.equal(freshFiatPrice({ price: 10, fetchedAt: 1100 }, 60, 1060), 0);
  assert.equal(freshFiatPrice(undefined, 60, 1060), 0);
});

test('currency radio navigation wraps and supports Home and End', () => {
  assert.equal(currencyRadioIndex(2, 3, 'ArrowDown'), 0);
  assert.equal(currencyRadioIndex(0, 3, 'ArrowLeft'), 2);
  assert.equal(currencyRadioIndex(1, 3, 'Home'), 0);
  assert.equal(currencyRadioIndex(1, 3, 'End'), 2);
  assert.equal(currencyRadioIndex(0, 0, 'ArrowRight'), -1);
});

test('currency dialog contains focus and updates checked options on storage changes', async () => {
  const js = await readFile(new URL('../popup.js', import.meta.url), 'utf8');
  assert.match(js, /inertCurrencyBackground\(sheet\)/);
  assert.match(js, /restoreCurrencyBackground\?\.\(\)/);
  assert.match(js, /if \(event\.key === 'Tab'\)/);
  assert.match(js, /if \(!byId\('currency-sheet'\)\.hidden\) updateCurrencyRadioStates\(\)/);
  assert.match(js, /option\.setAttribute\('aria-checked', String\(option === selected\)\)/);
});

test('Home includes an accessible currency sheet and search', async () => {
  const html = await readFile(new URL('../popup.html', import.meta.url), 'utf8');
  assert.match(html, /id="currency-open"[^>]*aria-haspopup="dialog"/);
  assert.match(html, /class="currency-panel" role="dialog" aria-modal="true"/);
  assert.match(html, /id="currency-search"[^>]*type="search"/);
  assert.match(html, /id="currency-options"[^>]*role="radiogroup"/);
  assert.match(html, /<\/section>\s*<div id="currency-sheet"[\s\S]*?<main id="home">/);
  assert.ok(html.indexOf('id="currency-sheet"') > html.indexOf('id="drawer-fingerprint-sheet"'));
});

test('Home fiat loading uses a reduced motion aware skeleton', async () => {
  const js = await readFile(new URL('../popup.js', import.meta.url), 'utf8');
  const css = await readFile(new URL('../popup.css', import.meta.url), 'utf8');
  assert.equal(fiatCurrencySymbol('JPY'), '¥');
  assert.equal(fiatCurrencySymbol('USD'), '$');
  assert.match(js, /fiatCurrencySymbol\(selectedCurrency\)/);
  assert.match(js, /skeleton\.className = 'fiat-loading'/);
  assert.match(js, /balanceUsd\.setAttribute\('aria-busy', String\(showFiatSkeleton\)\)/);
  assert.match(css, /\.currency-open \.fiat-loading\s*\{[^}]*animation: fiat-skeleton/);
  assert.match(css, /prefers-reduced-motion: reduce\)\s*\{\s*\.currency-open \.fiat-loading\s*\{\s*animation: none/);
});

test('currency button keeps a consistent pointer over its text and chevron', async () => {
  const css = await readFile(new URL('../popup.css', import.meta.url), 'utf8');
  assert.match(css, /\.currency-open \*\s*\{\s*cursor: pointer/);
  assert.match(css, /\.currency-open svg\s*\{[^}]*pointer-events: none/);
});
