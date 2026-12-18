import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import test from 'node:test';

const popupHtml = await readFile(new URL('../popup.html', import.meta.url), 'utf8');
const popupCss = await readFile(new URL('../popup.css', import.meta.url), 'utf8');
const popupJs = await readFile(new URL('../popup.js', import.meta.url), 'utf8');

test('wallet startup screen displays the local crystalline owl above its status text', async () => {
  assert.match(popupHtml, /id="security-loading"[^>]*>Loading your wallet…<\/p>/);
  assert.match(popupCss, /\.security-loading::before\s*\{[^}]*width:\s*220px;[^}]*height:\s*220px;[^}]*background:\s*url\("icons\/crystalline-blue-purple-owl\.png"\)/);
  await access(new URL('../icons/crystalline-blue-purple-owl.png', import.meta.url));
});

test('startup loading view reveals home with an owl pulse and reduced-motion fallback', () => {
  const revealStart = popupJs.indexOf('async function revealLoadingHome()');
  const revealEnd = popupJs.indexOf('\nlet fingerprintUnlockAvailable', revealStart);
  const startupReveal = popupJs.slice(revealStart, revealEnd);
  assert.match(popupJs, /async function revealLoadingHome\(\)/);
  assert.match(popupJs, /matchMedia\('\(prefers-reduced-motion: reduce\)'\)\.matches[\s\S]*?showView\('home'\)/);
  assert.match(startupReveal, /loading\.animate\(/);
  assert.match(startupReveal, /home\.animate\(/);
  assert.doesNotMatch(startupReveal, /pulse\.animate\(/);
  assert.match(popupJs, /else await revealLoadingHome\(\)/);
  assert.match(popupCss, /\.wallet-startup-transition > #home-view\s*\{[^}]*z-index:\s*2/);
  assert.match(popupCss, /\.wallet-startup-transition \.security-loading::before\s*\{[^}]*animation:\s*wallet-startup-owl-pulse/);
});
