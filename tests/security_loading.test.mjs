import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import test from 'node:test';

const popupHtml = await readFile(new URL('../popup.html', import.meta.url), 'utf8');
const popupCss = await readFile(new URL('../popup.css', import.meta.url), 'utf8');

test('wallet startup screen displays the local crystalline owl above its status text', async () => {
  assert.match(popupHtml, /id="security-loading"[^>]*>Loading your wallet…<\/p>/);
  assert.match(popupCss, /\.security-loading::before\s*\{[^}]*width:\s*220px;[^}]*height:\s*220px;[^}]*background:\s*url\("icons\/crystalline-blue-purple-owl\.png"\)/);
  await access(new URL('../icons/crystalline-blue-purple-owl.png', import.meta.url));
});
