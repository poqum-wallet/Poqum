import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { isReusableReceiveVault, supportsMultiVaultSpend } from '../src/pqsb-spend-compatibility.js';

const currentVault = (overrides = {}) => ({
  networkId: 'testnet4',
  signatureVersion: 2,
  lock: { sighashType: 0x81 },
  balance: { confirmed: 0, unconfirmed: 0 },
  ...overrides,
});

test('only empty, unspent version-2 vaults are reused for Receive', () => {
  assert.equal(isReusableReceiveVault(currentVault()), true);
  assert.equal(isReusableReceiveVault(currentVault({ signatureVersion: 1, lock: { sighashType: 1 } })), false);
  assert.equal(isReusableReceiveVault(currentVault({ balance: { confirmed: 1, unconfirmed: 0 } })), false);
  assert.equal(isReusableReceiveVault(currentVault({ spentBy: 'txid' })), false);
  assert.equal(isReusableReceiveVault(currentVault({ spendCommitment: { state: 'signed' } })), false);
});

test('Receive selects reusable vaults through the spend-compatibility policy', async () => {
  const popup = await readFile(new URL('../popup.js', import.meta.url), 'utf8');
  assert.match(popup, /function availableReceiveLock\(locks\) \{\s*return locks\.find\(isReusableReceiveVault\);\s*\}/);
});

test('multi-vault compatibility requires explicit version 2 and SIGHASH_ALL|ANYONECANPAY', () => {
  assert.equal(supportsMultiVaultSpend(currentVault()), true);
  assert.equal(supportsMultiVaultSpend({ signatureVersion: 1, lock: { sighashType: 1 } }), false);
  assert.equal(supportsMultiVaultSpend({ signatureVersion: 2, lock: { sighashType: 1 } }), false);
  assert.equal(supportsMultiVaultSpend({ lock: { sighashType: 0x81 } }), false);
});
