import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { applyWalletDisplayMode, WALLET_DISPLAY_MODE_KEY } from '../src/display-mode.js';

function createApis() {
  const calls = [];
  return {
    calls,
    storage: { set: async (value) => calls.push(['storage', value]) },
    action: { setPopup: async (value) => calls.push(['popup', value]) },
    sidePanel: {
      setOptions: async (value) => calls.push(['options', value]),
      setPanelBehavior: async (value) => calls.push(['behavior', value]),
    },
  };
}

test('side panel mode removes the action popup and persists the selection', async () => {
  const apis = createApis();
  await applyWalletDisplayMode('sidepanel', apis);
  assert.deepEqual(apis.calls, [
    ['popup', { popup: '' }],
    ['options', { enabled: true }],
    ['behavior', { openPanelOnActionClick: true }],
    ['storage', { [WALLET_DISPLAY_MODE_KEY]: 'sidepanel' }],
  ]);
});

test('popup mode disables the side panel, restores the popup, and persists the selection', async () => {
  const apis = createApis();
  await applyWalletDisplayMode('popup', apis);
  assert.deepEqual(apis.calls, [
    ['behavior', { openPanelOnActionClick: false }],
    ['options', { enabled: false }],
    ['popup', { popup: 'popup.html' }],
    ['storage', { [WALLET_DISPLAY_MODE_KEY]: 'popup' }],
  ]);
});

test('unsupported display modes are rejected without changing browser state', async () => {
  const apis = createApis();
  await assert.rejects(applyWalletDisplayMode('fullscreen', apis), /Unsupported wallet display mode/);
  assert.deepEqual(apis.calls, []);
});

test('the menu switches both directions and the worker restores the saved mode', async () => {
  const popup = await readFile(new URL('../popup.js', import.meta.url), 'utf8');
  const worker = await readFile(new URL('../src/worker.js', import.meta.url), 'utf8');
  const html = await readFile(new URL('../popup.html', import.meta.url), 'utf8');
  const css = await readFile(new URL('../popup.css', import.meta.url), 'utf8');
  assert.match(popup, /if \(sidePanelSurface\) switchSidePanelLabel\.textContent = localization\.t\('Switch to popup'\)/);
  assert.match(popup, /type: 'pqsb:set-display-mode', mode: 'popup'/);
  assert.match(popup, /type: 'pqsb:set-display-mode', mode: 'sidepanel'/);
  assert.match(worker, /chrome\.storage\.local\.get\(WALLET_DISPLAY_MODE_KEY\)/);
  assert.match(worker, /message\?\.type === 'pqsb:set-display-mode'/);
  assert.match(html, /id="switch-side-panel"[^>]*><svg[^]*?<span>Switch to side panel<\/span><\/button>/);
  assert.doesNotMatch(css, /html\.sidepanel #switch-side-panel\s*\{\s*display:\s*none/);
  const viewSection = html.slice(html.indexOf('<div class="settings-menu-group">'), html.indexOf('<div class="settings-menu-divider"></div>', html.indexOf('<div class="settings-menu-group">')));
  assert.doesNotMatch(viewSection, /class="menu-chevron"/);
});
