import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const source = await readFile(new URL('../popup.js', import.meta.url), 'utf8');

test('opening the picker during the notice delay restores the notice before focus', async () => {
  const start = source.indexOf('async function showDiagnosticsFirstOpenNotice(');
  const end = source.indexOf('\nasync function dismissDiagnosticsFirstOpenNotice(', start);
  assert.ok(start >= 0 && end > start);
  const elements = {
    'home-view': { hidden: false },
    'currency-sheet': { hidden: true },
    'diagnostics-first-open': { hidden: true, inert: false },
    'diagnostics-first-open-done': {
      focus() {
        assert.equal(elements['diagnostics-first-open'].inert, false);
        assert.equal(elements['diagnostics-first-open'].hidden, false);
        focused = true;
      },
    },
  };
  let focused = false;
  let timer;
  const context = {
    diagnosticsFirstOpenShowing: false,
    popupQuery: new URLSearchParams(), dappPaymentRequestId: null,
    DIAGNOSTICS_KEY: 'enabled', DIAGNOSTICS_NOTICE_KEY: 'shown',
    chrome: { storage: { local: { get: async () => ({ enabled: true }) } } },
    byId: (id) => elements[id],
    window: { setTimeout: (callback) => { timer = callback; } },
    closeCurrencySheet(restoreFocus) {
      assert.equal(restoreFocus, false);
      elements['currency-sheet'].hidden = true;
      elements['diagnostics-first-open'].inert = false;
    },
  };
  const showNotice = vm.runInNewContext(source.slice(start, end) + '\nshowDiagnosticsFirstOpenNotice;', context);
  const showing = showNotice();
  await new Promise((resolve) => setImmediate(resolve));
  elements['currency-sheet'].hidden = false;
  elements['diagnostics-first-open'].inert = true;
  timer();
  await showing;
  assert.equal(elements['currency-sheet'].hidden, true);
  assert.equal(focused, true);
});
