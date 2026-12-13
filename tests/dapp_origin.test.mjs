import assert from 'node:assert/strict';
import test from 'node:test';
import { isSupportedDappSender, isSupportedDappUrl } from '../src/dapp-origin.js';

test('allows HTTPS sites and the local HTTP development hosts', () => {
  assert.equal(isSupportedDappUrl('https://wallet.example/path'), true);
  assert.equal(isSupportedDappUrl('http://localhost:8000/dapp/'), true);
  assert.equal(isSupportedDappUrl('http://127.0.0.1:8000/dapp/'), true);
});

test('rejects public HTTP, deceptive local names, malformed URLs, and unsupported schemes', () => {
  assert.equal(isSupportedDappUrl('http://wallet.example'), false);
  assert.equal(isSupportedDappUrl('http://localhost.example'), false);
  assert.equal(isSupportedDappUrl('http://127.0.0.2'), false);
  assert.equal(isSupportedDappUrl('file:///tmp/dapp.html'), false);
  assert.equal(isSupportedDappUrl('not a URL'), false);
});

test('accepts only top-level tabs from supported origins', () => {
  assert.equal(isSupportedDappSender({ tab: { id: 1 }, frameId: 0, url: 'https://wallet.example' }), true);
  assert.equal(isSupportedDappSender({ tab: { id: 1 }, frameId: 0, url: 'http://localhost:8000/' }), true);
  assert.equal(isSupportedDappSender({ tab: { id: 1 }, frameId: 0, url: 'http://wallet.example' }), false);
  assert.equal(isSupportedDappSender({ tab: { id: 1 }, frameId: 1, url: 'https://wallet.example' }), false);
  assert.equal(isSupportedDappSender(null), false);
});
