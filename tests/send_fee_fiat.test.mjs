import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { formatFiatSats } from '../src/fiat-currency.js';

test('fee fiat follows the selected currency and hides unavailable estimates', async () => {
  const source = await readFile(new URL('../popup.js', import.meta.url), 'utf8');
  const start = source.indexOf('function renderSendFeeFiat()');
  const end = source.indexOf('\n}', start) + 2;
  assert.ok(start >= 0 && end > start);
  const element = {};
  const context = {
    byId: () => element, formatFiatSats, activeNetworkId: 'mainnet',
    selectedCurrency: 'EUR', fiatPrices: new Map([['EUR', { price: 90000 }], ['USD', { price: 100000 }]]),
    sendFeeEstimateReady: true, sendFeeEstimateSats: 1136, currentSpend: { lock: { networkId: 'mainnet' } },
  };
  const render = runInNewContext(source.slice(start, end) + '\nrenderSendFeeFiat', context);
  render();
  assert.equal(element.textContent, '≈ €1.02 EUR');
  assert.equal(element.hidden, false);
  context.selectedCurrency = 'USD';
  render();
  assert.equal(element.textContent, '≈ $1.14 USD');
  context.selectedCurrency = 'none';
  render();
  assert.equal(element.hidden, true);
  context.selectedCurrency = 'USD';
  context.sendFeeEstimateReady = false;
  render();
  assert.equal(element.textContent, '');
  context.sendFeeEstimateReady = true;
  context.fiatPrices.clear();
  render();
  assert.equal(element.hidden, true);
});

test('fee fiat is displayed below the sats inside the fee picker button', async () => {
  const html = await readFile(new URL('../popup.html', import.meta.url), 'utf8');
  const css = await readFile(new URL('../popup.css', import.meta.url), 'utf8');
  assert.match(html, /class="fee-estimate-amounts"><strong id="send-fee-preview">[^<]*<\/strong><small id="send-fee-fiat" hidden>/);
  assert.match(css, /\.fee-estimate-amounts\s*\{[^}]*flex-direction: column;[^}]*align-items: flex-end/);
});

test('fee options show their own fiat values and refresh when the currency changes', async () => {
  const source = await readFile(new URL('../popup.js', import.meta.url), 'utf8');
  const html = await readFile(new URL('../popup.html', import.meta.url), 'utf8');
  const start = source.indexOf('function renderFeeOptionFiat(');
  const end = source.indexOf('\nfunction renderAmountStep(', start);
  assert.ok(start >= 0 && end > start);
  const elements = {};
  for (const [tier, fee] of [['slow', 1000], ['normal', 1200], ['fast', 1500]]) {
    elements[`fee-${tier}-value`] = { dataset: { feeSats: String(fee) } };
    elements[`fee-${tier}-fiat`] = {};
    assert.match(html, new RegExp(`id="fee-${tier}-value">—</b><small id="fee-${tier}-fiat" hidden>`));
  }
  const context = {
    byId: (id) => elements[id], formatFiatSats, activeNetworkId: 'mainnet',
    selectedCurrency: 'EUR', fiatPrices: new Map([['EUR', { price: 90000 }], ['USD', { price: 100000 }]]),
    currentSpend: { lock: { networkId: 'mainnet' } },
  };
  const refresh = runInNewContext(source.slice(start, end) + '\nrefreshFeeOptionFiat', context);
  refresh();
  assert.equal(elements['fee-slow-fiat'].textContent, '≈ €0.90 EUR');
  assert.equal(elements['fee-fast-fiat'].textContent, '≈ €1.35 EUR');
  context.selectedCurrency = 'USD';
  refresh();
  assert.equal(elements['fee-normal-fiat'].textContent, '≈ $1.20 USD');
  context.selectedCurrency = 'none';
  refresh();
  assert.equal(elements['fee-fast-fiat'].hidden, true);
});
