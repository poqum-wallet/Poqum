import test from 'node:test';
import assert from 'node:assert/strict';
import { inertCurrencyBackground, moveCurrencyRadioFocus } from '../src/currency-picker.js';

test('opening and closing the picker leaves its ancestors and controls usable', () => {
  const body = { inert: false };
  const home = { inert: false, parentElement: body };
  const balance = { inert: false };
  const alreadyInert = { inert: true };
  const search = { inert: false };
  const sheet = { inert: false, parentElement: home, children: [search] };
  home.children = [balance, sheet, alreadyInert];
  const close = inertCurrencyBackground(sheet);
  assert.equal(balance.inert, true);
  assert.equal(body.inert || home.inert || sheet.inert || search.inert, false);
  close();
  assert.equal(balance.inert, false);
  assert.equal(alreadyInert.inert, true);
});

test('arrow navigation changes the checked option and focus without activating it', () => {
  let focused = null;
  const options = ['USD', 'EUR', 'GBP'].map((currency) => ({
    dataset: { currency }, attributes: {}, tabIndex: -1,
    setAttribute(name, value) { this.attributes[name] = value; },
    focus() { focused = this; },
    click() { throw new Error('Navigation must not save or close the picker'); },
  }));
  assert.equal(moveCurrencyRadioFocus(options, options[0], 'ArrowRight'), 'EUR');
  assert.equal(focused, options[1]);
  assert.deepEqual(options.map((option) => option.attributes['aria-checked']), ['false', 'true', 'false']);
  assert.deepEqual(options.map((option) => option.tabIndex), [-1, 0, -1]);
  assert.equal(moveCurrencyRadioFocus(options, options[1], 'Enter'), null);
});
