import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const html = await readFile(new URL('../popup.html', import.meta.url), 'utf8');
const css = await readFile(new URL('../popup.css', import.meta.url), 'utf8');
const js = await readFile(new URL('../popup.js', import.meta.url), 'utf8');
const terms = await readFile(new URL('../TERMS.md', import.meta.url), 'utf8');

test('menu routes social links into Help & about while keeping Lock fixed below the scroll area', () => {
  const menuStart = html.indexOf('<div id="settings-menu-home"');
  const scrollStart = html.indexOf('<div class="settings-menu-scroll">', menuStart);
  const scrollEnd = html.indexOf('</div>\n        <button id="lock-wallet-menu"', scrollStart);
  const lock = html.indexOf('id="lock-wallet-menu"', scrollEnd);
  const helpAbout = html.indexOf('id="drawer-help-about"');
  const socialLinks = html.indexOf('class="help-about-social"', helpAbout);

  assert.ok(menuStart >= 0 && scrollStart > menuStart);
  assert.ok(scrollEnd > scrollStart);
  assert.ok(lock > scrollEnd);
  assert.ok(helpAbout > lock && socialLinks > helpAbout);
  assert.match(html, /id="open-settings-page"[^]*?id="open-help-about-page"/);
  assert.match(html, /<strong>Help &amp; about<\/strong>/);
  assert.match(html, /<section id="drawer-help-about"[^]*?<header class="drawer-subpage-header">[^]*?<strong>Help &amp; about<\/strong>/);
  assert.match(html, /<span>Support<\/span>/);
  assert.match(html, /<span>Privacy policy<\/span>/);
  assert.match(html, /href="https:\/\/github\.com\/poqum-wallet\/Poqum\/blob\/main\/TERMS\.md"[^>]*><svg[^]*?<span>Terms of use<\/span>/);
  assert.match(terms, /^# Terms of Use/m);
  assert.match(terms, /By using it, you agree to these terms/);
  assert.match(html, /href="https:\/\/poqum-wallet\.github\.io\/"[^>]*aria-label="Poqum website"/);
  assert.match(html, /href="https:\/\/x\.com\/Poqum_wallet"[^>]*aria-label="Poqum on X"/);
  assert.match(html, /href="https:\/\/github\.com\/poqum-wallet\/Poqum"[^>]*aria-label="Poqum on GitHub"/);
  assert.doesNotMatch(html, /discord\.gg|discord\.com/);
  assert.match(css, /\.settings-menu-scroll\{[^}]*flex:1;min-height:0;overflow-y:auto/);
  assert.match(css, /\.drawer-subpage-header\{display:grid;grid-template-columns:40px minmax\(0,1fr\) 40px/);
  assert.match(css, /\.drawer-subpage-header strong\{grid-column:2;justify-self:center;text-align:center/);
  assert.match(css, /\.help-about-links a\{[^}]*font-size:15px;[^}]*font-weight:500/);
  assert.match(css, /\.help-about-links a\{height:56px;min-height:56px/);
  assert.match(css, /\.help-about-links a>svg:first-child\{width:20px;height:20px;flex:none/);
  assert.match(css, /\.help-about-links \.help-about-external\{width:18px;height:18px/);
  assert.match(css, /\.help-about-social\{[^}]*margin-top:6px/);
  assert.match(css, /#settings-menu-home>#lock-wallet-menu\{flex:none;margin-top:8px\}/);
  assert.match(js, /byId\('help-about-version'\)\.textContent = `Version \$\{chrome\.runtime\.getManifest\(\)\.version\}`;/);
  assert.match(js, /'help-about': 'drawer-help-about'/);
  assert.match(js, /byId\('open-help-about-page'\)\.addEventListener\('click', \(\) => showDrawerPage\('help-about'\)\)/);
});
