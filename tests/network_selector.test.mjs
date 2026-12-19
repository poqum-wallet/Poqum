import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const html = await readFile(new URL('../popup.html', import.meta.url), 'utf8');
const css = await readFile(new URL('../popup.css', import.meta.url), 'utf8');
const js = await readFile(new URL('../popup.js', import.meta.url), 'utf8');
const bitcoinSvg = await readFile(new URL('../icons/bitcoin.svg', import.meta.url), 'utf8');

test('network selector shows orange Bitcoin and gray Testnet Bitcoin icons', () => {
  const mainnet = html.match(/data-network-option="mainnet">([\s\S]*?)<\/button>/)?.[1] || '';
  const testnet = html.match(/data-network-option="testnet4">([\s\S]*?)<\/button>/)?.[1] || '';
  assert.match(mainnet, /class="network-sheet-coin-icon"[^]*?<img src="icons\/bitcoin\.svg"/);
  assert.match(testnet, /class="network-sheet-coin-icon"[^]*?<img src="icons\/bitcoin\.svg"/);
  assert.match(mainnet, /<strong>Mainnet<\/strong>/);
  assert.match(testnet, /<strong>Testnet 4<\/strong>/);
  assert.match(css, /\.network-sheet-coin-icon\{width:32px;height:32px/);
  assert.match(css, /\.testnet4-option \.network-sheet-coin-icon img\{filter:grayscale\(1\) brightness\(\.88\)\}/);
  assert.match(bitcoinSvg, /fill="#f7931a"/);
  assert.match(css, /\.network-sheet-option>span:not\(\.network-sheet-coin-icon\)/);
});

test('network menu row shows a smaller Bitcoin icon for the active network', () => {
  const drawerRow = html.match(/id="drawer-network-open"[^>]*>([\s\S]*?)<\/button>/)?.[1] || '';
  assert.match(drawerRow, /id="drawer-network-icon" class="drawer-network-coin-icon testnet4-icon"[^]*?<img src="icons\/bitcoin\.svg"/);
  assert.match(css, /\.drawer-network-coin-icon\{width:24px;height:24px/);
  assert.match(css, /\.drawer-network-coin-icon\.testnet4-icon img\{filter:grayscale\(1\) brightness\(\.88\)\}/);
  assert.match(js, /icon\.classList\.toggle\('mainnet-icon', activeNetworkId === 'mainnet'\)/);
  assert.match(js, /icon\.classList\.toggle\('testnet4-icon', activeNetworkId === 'testnet4'\)/);
});

test('balance refresh updates the active network icon in the drawer', () => {
  assert.match(js, /const icon = byId\('drawer-network-icon'\);[\s\S]*?icon\.classList\.toggle\('is-refreshing'/);
  assert.match(css, /\.drawer-network-coin-icon\.is-refreshing\{animation:network-dot-pulse 1\.8s ease-in-out infinite\}/);
});

test('network dots use yellow for Mainnet and gray for Testnet 4 across wallet surfaces', () => {
  assert.match(css, /\.balance-network-pill\[data-network="mainnet"\] i \{ background: #f2b84b; \}/);
  assert.match(css, /\.balance-network-pill\[data-network="testnet4"\] i \{ background: #8c8c8c; \}/);
  assert.match(css, /\.receive-view \.flow-network\[data-network="mainnet"\] i,[\s\n]*\.send-view\[data-network="mainnet"\] \.flow-network i \{ background: #f2b84b; \}/);
  assert.match(css, /\.receive-view \.flow-network\[data-network="testnet4"\] i,[\s\n]*\.send-view\[data-network="testnet4"\] \.flow-network i \{ background: #8c8c8c; \}/);
  assert.match(css, /\.dapp-payment-header\[data-network="mainnet"\] \.dapp-payment-network i \{ background: #f2b84b; \}/);
  assert.match(css, /\.dapp-payment-header\[data-network="testnet4"\] \.dapp-payment-network i \{ background: #8c8c8c; \}/);
});

test('Testnet balance badge uses neutral gray for its full pill', () => {
  assert.match(css, /\.balance-network-pill\[data-network="testnet4"\] \{ color: #c4c4ca; border-color: transparent; background: rgba\(140,140,140,\.10\); \}/);
  assert.match(css, /\.home-view \.balance-network-pill \{[^}]*border-color: transparent; color: #c4c4ca; background: rgba\(140,140,140,\.10\);/);
});
