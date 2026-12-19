import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const html = await readFile(new URL('../popup.html', import.meta.url), 'utf8');
const css = await readFile(new URL('../popup.css', import.meta.url), 'utf8');
const js = await readFile(new URL('../popup.js', import.meta.url), 'utf8');

test('menu social links are inside the scrollable list and Lock stays below it', () => {
  const menuStart = html.indexOf('<div id="settings-menu-home"');
  const scrollStart = html.indexOf('<div class="settings-menu-scroll">', menuStart);
  const socialFooter = html.indexOf('<footer class="settings-menu-social"', scrollStart);
  const scrollEnd = html.indexOf('</div>\n        <button id="lock-wallet-menu"', socialFooter);
  const lock = html.indexOf('id="lock-wallet-menu"', scrollEnd);

  assert.ok(menuStart >= 0 && scrollStart > menuStart);
  assert.ok(socialFooter > scrollStart && scrollEnd > socialFooter);
  assert.ok(lock > scrollEnd);
  assert.match(html, /href="https:\/\/poqum-wallet\.github\.io\/"[^>]*aria-label="Poqum website"/);
  assert.match(html, /href="https:\/\/x\.com\/Poqum_wallet"[^>]*aria-label="Poqum on X"/);
  assert.match(html, /href="https:\/\/github\.com\/poqum-wallet\/Poqum"[^>]*aria-label="Poqum on GitHub"/);
  assert.doesNotMatch(html, /discord\.gg|discord\.com/);
  assert.match(css, /\.settings-menu-scroll\{[^}]*flex:1;min-height:0;overflow-y:auto/);
  assert.match(css, /#settings-menu-home>#lock-wallet-menu\{flex:none;margin-top:8px\}/);
  assert.match(js, /byId\('menu-version'\)\.textContent = `Version \$\{chrome\.runtime\.getManifest\(\)\.version\}`;/);
});
