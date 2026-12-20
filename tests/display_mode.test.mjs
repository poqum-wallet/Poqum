import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { applyWalletDisplayMode, createDisplayModeQueue, WALLET_DISPLAY_MODE_KEY } from '../src/display-mode.js';

function createApis() {
  const calls = [];
  return {
    calls,
    storage: { get: async () => ({}), set: async (value) => calls.push(['storage', value]) },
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

test('opposite display-mode requests apply and persist in request order', async () => {
  const queue = createDisplayModeQueue();
  const calls = [];
  const state = { popup: 'popup.html', panelEnabled: false, panelOnAction: false, saved: 'popup' };
  let releasePanelEnable;
  const panelEnableGate = new Promise((resolve) => { releasePanelEnable = resolve; });
  const apis = {
    storage: { set: async (value) => { state.saved = value[WALLET_DISPLAY_MODE_KEY]; calls.push(`storage:${state.saved}`); } },
    action: { setPopup: async ({ popup }) => { state.popup = popup; calls.push(`popup:${popup}`); } },
    sidePanel: {
      setOptions: async ({ enabled }) => {
        calls.push(`options:start:${enabled}`);
        if (enabled) await panelEnableGate;
        state.panelEnabled = enabled;
        calls.push(`options:end:${enabled}`);
      },
      setPanelBehavior: async ({ openPanelOnActionClick }) => {
        state.panelOnAction = openPanelOnActionClick;
        calls.push(`behavior:${openPanelOnActionClick}`);
      },
    },
  };
  const sidePanel = queue(() => applyWalletDisplayMode('sidepanel', apis));
  const popup = queue(() => applyWalletDisplayMode('popup', apis));
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(calls, ['popup:', 'options:start:true']);
  releasePanelEnable();
  await Promise.all([sidePanel, popup]);
  assert.deepEqual(state, { popup: 'popup.html', panelEnabled: false, panelOnAction: false, saved: 'popup' });
  assert.ok(calls.indexOf('storage:sidepanel') < calls.indexOf('behavior:false'));
});

test('a failed side panel setup restores the previous popup configuration', async () => {
  const calls = [];
  const state = { popup: 'popup.html', panelEnabled: false, panelOnAction: false, saved: 'popup' };
  const apis = {
    storage: {
      get: async () => ({ [WALLET_DISPLAY_MODE_KEY]: state.saved }),
      set: async (value) => { state.saved = value[WALLET_DISPLAY_MODE_KEY]; calls.push(`storage:${state.saved}`); },
    },
    action: { setPopup: async ({ popup }) => { state.popup = popup; calls.push(`popup:${popup}`); } },
    sidePanel: {
      setOptions: async ({ enabled }) => {
        calls.push(`options:${enabled}`);
        if (enabled) throw new Error('Side panel setup was rejected');
        state.panelEnabled = enabled;
      },
      setPanelBehavior: async ({ openPanelOnActionClick }) => {
        state.panelOnAction = openPanelOnActionClick;
        calls.push(`behavior:${openPanelOnActionClick}`);
      },
    },
  };
  await assert.rejects(applyWalletDisplayMode('sidepanel', apis), /Side panel setup was rejected/);
  assert.deepEqual(state, { popup: 'popup.html', panelEnabled: false, panelOnAction: false, saved: 'popup' });
  assert.deepEqual(calls, ['popup:', 'options:true', 'behavior:false', 'options:false', 'popup:popup.html']);
});

test('a failed rollback step does not prevent restoring the action popup', async () => {
  const calls = [];
  const apis = {
    storage: {
      get: async () => ({ [WALLET_DISPLAY_MODE_KEY]: 'popup' }),
      set: async (value) => calls.push(`storage:${value[WALLET_DISPLAY_MODE_KEY]}`),
    },
    action: { setPopup: async ({ popup }) => calls.push(`popup:${popup}`) },
    sidePanel: {
      setOptions: async ({ enabled }) => {
        calls.push(`options:${enabled}`);
        if (enabled) throw new Error('Side panel setup was rejected');
      },
      setPanelBehavior: async ({ openPanelOnActionClick }) => {
        calls.push(`behavior:${openPanelOnActionClick}`);
        if (!openPanelOnActionClick) throw new Error('Popup rollback behavior was rejected');
      },
    },
  };

  await assert.rejects(applyWalletDisplayMode('sidepanel', apis), /Side panel setup was rejected/);
  assert.deepEqual(calls, [
    'popup:',
    'options:true',
    'behavior:false',
    'options:false',
    'popup:popup.html',
  ]);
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
  assert.match(worker, /previousMode: 'popup'/);
  assert.match(popup, /let sidePanelModeApplied = false[\s\S]*await chrome\.sidePanel\.open\([\s\S]*if \(sidePanelModeApplied\)[\s\S]*mode: 'popup'/);
  assert.match(html, /id="switch-side-panel"[^>]*><svg[^]*?<span>Switch to side panel<\/span><\/button>/);
  assert.doesNotMatch(css, /html\.sidepanel #switch-side-panel\s*\{\s*display:\s*none/);
  const viewSection = html.slice(html.indexOf('<div class="settings-menu-group">'), html.indexOf('<div class="settings-menu-divider"></div>', html.indexOf('<div class="settings-menu-group">')));
  assert.doesNotMatch(viewSection, /class="menu-chevron"/);
});
