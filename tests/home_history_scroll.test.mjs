import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import {
  isMainScrollAtTop,
  shouldPullToRefreshWithTouch,
  shouldPullToRefreshWithWheel,
} from '../src/home-history-scroll.js';

const css = await readFile(new URL('../popup.css', import.meta.url), 'utf8');
const popupSource = await readFile(new URL('../popup.js', import.meta.url), 'utf8');

function cssRule(selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = css.match(new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{([^}]*)\\}`));
  assert.ok(match, `expected CSS rule for ${selector}`);
  return match[1];
}

test('home history scrolls over the sticky balance card in the shared main scroller', () => {
  const mainRule = cssRule('.home-view main');
  const balanceRule = cssRule('.home-view .balance-card');
  const historyBaseRule = cssRule('.history-section');
  const historyRule = cssRule('.home-view .history-section');
  const historyTitleRule = cssRule('.home-view .section-title');

  assert.match(mainRule, /overflow-y:\s*auto/);
  assert.match(balanceRule, /position:\s*sticky/);
  assert.match(balanceRule, /z-index:\s*1/);
  assert.match(historyBaseRule, /z-index:\s*2/);
  assert.match(historyRule, /overflow:\s*visible/);
  assert.match(historyRule, /flex:\s*0\s+0\s+auto/);
  assert.match(historyTitleRule, /position:\s*sticky/);
  assert.match(historyTitleRule, /top:\s*0/);
  assert.match(popupSource, /byId\('home'\)\.addEventListener\('scroll'/);
  assert.match(popupSource, /const homeMain = byId\('home'\)/);
  assert.match(popupSource, /homeMain\.scrollTop/);
});

test('pull-to-refresh only captures downward gestures at the top of the main scroller', () => {
  assert.equal(isMainScrollAtTop(0), true);
  assert.equal(isMainScrollAtTop(-0.5), true);
  assert.equal(isMainScrollAtTop(1), false);
  assert.equal(isMainScrollAtTop(Number.NaN), false);

  assert.equal(shouldPullToRefreshWithTouch(0, 20), true);
  assert.equal(shouldPullToRefreshWithTouch(1, 20), false);
  assert.equal(shouldPullToRefreshWithTouch(0, -20), false);
  assert.equal(shouldPullToRefreshWithWheel(0, -20), true);
  assert.equal(shouldPullToRefreshWithWheel(1, -20), false);
  assert.equal(shouldPullToRefreshWithWheel(0, 20), false);
});

test('send recipient and amount stages share the same header and network badge styles', () => {
  assert.doesNotMatch(css, /\.send-view\[data-stage="recipient"\] \.send-flow-topbar\s*\{/);
  assert.doesNotMatch(css, /\.send-view\[data-stage="recipient"\] \.flow-network\s*\{/);
  assert.match(cssRule('.send-flow-topbar'), /grid-template-columns:\s*44px minmax\(0, 1fr\) 108px/);
  assert.match(cssRule('.flow-network'), /height:\s*40px/);
  assert.match(cssRule('.flow-network'), /font-size:\s*12px/);
});
