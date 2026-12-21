import assert from 'node:assert/strict';
import test from 'node:test';
import { chooseDappPaymentInputs, MAX_DAPP_PAYMENT_INPUTS } from '../src/dapp-payment-planner.js';
import { supportsMultiVaultSpend } from '../src/pqsb-spend-compatibility.js';

const estimateFee = (locks) => locks.length * 100;
const makeLock = (id, value, level = 72) => ({
  id,
  level,
  signatureVersion: 2,
  lock: { sighashType: 0x81 },
  confirmedUtxos: [{ value }],
});

test('dApp payment planner never selects more than the signer input limit', () => {
  let largestFeeInputCount = 0;
  const fee = (locks) => {
    largestFeeInputCount = Math.max(largestFeeInputCount, locks.length);
    return locks.length * 100;
  };
  const locks = Array.from({ length: MAX_DAPP_PAYMENT_INPUTS + 1 }, (_, index) => makeLock(`lock-${index}`, 1_000));

  assert.throws(
    () => chooseDappPaymentInputs(locks, 20_000, { estimateFee: fee, supportsMulti: supportsMultiVaultSpend }),
    /within the 16-input limit/,
  );
  assert.equal(largestFeeInputCount, MAX_DAPP_PAYMENT_INPUTS);
});

test('dApp payment planner can fund a payment within the signer input limit', () => {
  const locks = Array.from({ length: MAX_DAPP_PAYMENT_INPUTS }, (_, index) => makeLock(`lock-${index}`, 2_000));
  const plan = chooseDappPaymentInputs(locks, 10_000, { estimateFee, supportsMulti: supportsMultiVaultSpend });
  assert.equal(plan.locks.length, 6);
  assert.equal(plan.total, 12_000);
});

test('dApp payment planner ignores committed vaults when selecting inputs', () => {
  const locks = [
    { ...makeLock('committed', 100_000), spendCommitment: { txid: 'signed' } },
    makeLock('available', 2_000),
  ];
  const plan = chooseDappPaymentInputs(locks, 1_000, { estimateFee, supportsMulti: supportsMultiVaultSpend });
  assert.deepEqual(plan.locks.map((lock) => lock.id), ['available']);
});

test('planner rejects a funded legacy vault even when it could cover the payment alone', () => {
  const legacyLock = (id, value) => ({ id, confirmedUtxos: [{ value }] });

  assert.throws(
    () => chooseDappPaymentInputs([legacyLock('legacy-a', 100_000)], 1_000, { estimateFee, supportsMulti: supportsMultiVaultSpend }),
    /There isn’t enough confirmed money in compatible vaults/,
  );
});

test('planner combines supported vaults at different PQSB levels', () => {
  const plan = chooseDappPaymentInputs([
    makeLock('level-64', 1_300, 64),
    makeLock('level-95', 1_300, 95),
  ], 1_500, { estimateFee, supportsMulti: supportsMultiVaultSpend });

  assert.deepEqual(plan.locks.map((lock) => lock.level), [64, 95]);
});

test('multi-vault compatibility requires explicit version 2 and SIGHASH_ALL|ANYONECANPAY', () => {
  assert.equal(supportsMultiVaultSpend({ signatureVersion: 1, lock: { sighashType: 1 } }), false);
  assert.equal(supportsMultiVaultSpend({ lock: { sighashType: 0x81 } }), false);
  assert.equal(supportsMultiVaultSpend(makeLock('current', 1_000)), true);
});
