import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { isMainScrollAtTop } from '../src/home-history-scroll.js';

const css = await readFile(new URL('../popup.css', import.meta.url), 'utf8');
const popupSource = await readFile(new URL('../popup.js', import.meta.url), 'utf8');
const popupHtml = await readFile(new URL('../popup.html', import.meta.url), 'utf8');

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

test('balance refresh stays click-triggered on the history handle', () => {
  assert.equal(isMainScrollAtTop(0), true);
  assert.equal(isMainScrollAtTop(-0.5), true);
  assert.equal(isMainScrollAtTop(1), false);
  assert.equal(isMainScrollAtTop(Number.NaN), false);
  assert.match(popupHtml, /id="home-refresh-button"[^>]*type="button"[^>]*aria-label="Refresh balances"/);
  assert.match(popupHtml, /class="history-sheet-handle-track"[^>]*aria-hidden="true"><i><\/i>/);
  assert.match(css, /\.home-view \.history-sheet-handle-track\s*\{[^}]*width:\s*54px;[^}]*height:\s*10px/);
  assert.match(css, /\.history-sheet-handle\[data-refreshing="true"\] \.history-sheet-handle-track i\s*\{[^}]*transform:\s*translateX\(24px\)/);
  assert.match(css, /prefers-reduced-motion:\s*reduce[^}]*history-sheet-handle-track i\s*\{\s*transition:\s*none/);
  assert.match(popupSource, /byId\('home-refresh-button'\)\.setAttribute\('data-refreshing', 'true'\)/);
  assert.match(popupSource, /if \(state !== 'refreshing'\) byId\('home-refresh-button'\)\.removeAttribute\('data-refreshing'\)/);
  assert.match(popupSource, /text\.textContent = state === 'refreshing'\s*\? 'Refreshing balance…'/);
  assert.match(popupSource, /live\.textContent = state === 'refreshing'\s*\? 'Refreshing balance\.'/);
  assert.match(popupSource, /const indicatorRequestId = historyNetworkId === activeNetworkId \? \+\+refreshIndicatorRequestGeneration : null;/);
  assert.match(popupSource, /if \(indicatorRequestId !== null\) setRefreshIndicator\('refreshing', \{ showChecking \}\);/);
  assert.match(popupSource, /if \(indicatorRequestId === refreshIndicatorRequestGeneration && activeNetworkId === historyNetworkId\) \{\s*const state = selectedNetworkFailures/);
  assert.match(popupSource, /if \(indicatorRequestId === refreshIndicatorRequestGeneration && activeNetworkId === historyNetworkId\) \{\s*setRefreshIndicator\('failed'\);/);
  assert.match(popupSource, /byId\('network'\)\.addEventListener\('change',[\s\S]*?refreshIndicatorRequestGeneration \+= 1;\s*setRefreshIndicator\('idle'\);/);
  assert.match(popupSource, /byId\('home-refresh-button'\)\.addEventListener\('click',[\s\S]*?void refreshBalances\(\);[\s\S]*?\}\);/);
  assert.match(popupSource, /byId\('home-refresh-retry'\)\.addEventListener\('click',\s*\(\) => \{\s*if \(byId\('home-view'\)\.dataset\.refreshState !== 'failed'\) return;\s*byId\('home-refresh-button'\)\.setAttribute\('data-refreshing', 'true'\);\s*void refreshBalances\(\);\s*\}\);/);
  assert.doesNotMatch(popupSource, /homeHistorySection\.addEventListener\('(touchstart|touchmove|touchend|touchcancel|wheel)'/);
});

test('balance checking row hides while history scrolls over the balance card', () => {
  assert.match(popupSource, /homeMain\.addEventListener\('scroll', updateHistoryScrolledState, \{ passive: true \}\)/);
  assert.match(popupSource, /homeScrollView\.dataset\.historyScrolled = String\(!isMainScrollAtTop\(homeMain\.scrollTop\)\)/);
  assert.match(css, /#home-view\[data-history-scrolled="true"\] #home-refresh-peek\s*\{[^}]*opacity:\s*0;[^}]*visibility:\s*hidden;/);
  assert.match(css, /\[data-refresh-state="refreshing"\]:not\(\[data-refresh-indicator-suppressed="true"\]\):not\(\[data-history-scrolled="true"\]\) \.history-section/);
  assert.match(css, /\[data-refresh-state="refreshed"\]:not\(\[data-history-scrolled="true"\]\) \.history-section/);
  assert.match(css, /\[data-refresh-state="failed"\]:not\(\[data-history-scrolled="true"\]\) \.history-section/);
});

test('send recipient and amount stages share the same header and network badge styles', () => {
  assert.doesNotMatch(css, /\.send-view\[data-stage="recipient"\] \.send-flow-topbar\s*\{/);
  assert.doesNotMatch(css, /\.send-view\[data-stage="recipient"\] \.flow-network\s*\{/);
  assert.match(cssRule('.send-flow-topbar'), /grid-template-columns:\s*44px minmax\(0, 1fr\) 108px/);
  assert.match(cssRule('.flow-network'), /height:\s*40px/);
  assert.match(cssRule('.flow-network'), /font-size:\s*12px/);
});
