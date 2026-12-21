import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const workerSource = await readFile(new URL('../src/worker.js', import.meta.url), 'utf8');
const start = workerSource.indexOf('async function signSpend(message) {');
const end = workerSource.indexOf('\nasync function buildSpend(message)', start);
assert.notEqual(start, -1, 'signSpend handler should exist');
assert.notEqual(end, -1, 'signSpend handler should have a clear end');
const signSpendSource = workerSource.slice(start, end);

async function runSignSpend({ includeChange, inputs = [{ lockId: 'funding-lock', txid: '12'.repeat(32), vout: 0, amountSats: 100_000 }] }) {
  const lock = {
    id: 'funding-lock', address: 'tb1qfunding', networkId: 'testnet4',
    signatureVersion: 2, lock: { sighashType: 0x81 },
  };
  const changeLock = {
    id: 'change-lock', address: 'tb1qchange', networkId: 'testnet4', lock: {},
  };
  const legacyLock = {
    id: 'legacy-lock', address: 'tb1qlegacy', networkId: 'testnet4', signatureVersion: 1,
    lock: { sighashType: 1 },
  };
  let coreRequest;
  const context = {
    getLocks: async () => ({ [lock.id]: lock, [changeLock.id]: changeLock, [legacyLock.id]: legacyLock }),
    supportsMultiVaultSpend: (candidate) => Number(candidate?.signatureVersion ?? candidate?.lock?.signatureVersion) === 2
      && Number(candidate?.lock?.sighashType) === 0x81,
    loadPqsbWasm: async () => ({ run: (request) => { coreRequest = request; return { complete: false }; } }),
  };
  const signSpend = vm.runInNewContext(`let corePromise = null; ${signSpendSource}\nsignSpend;`, context);
  const message = {
    lockId: lock.id,
    inputs,
    inputIndex: 0, recipientSats: 98_500, feeSats: 1_500, destination: 'tb1qrecipient',
    txHex: '00', startSequence: 1, startLocktime: 500_000_000,
    ...(includeChange ? { changeLockId: changeLock.id, changeDestination: changeLock.address } : {}),
  };
  await signSpend(message);
  return coreRequest;
}

test('service worker signs a Max transaction without requiring a change vault', async () => {
  const request = await runSignSpend({ includeChange: false });
  assert.equal(request.changeDestination, undefined);
  assert.equal(request.recipientSats, 98_500);
});

test('service worker still binds regular change to its saved fresh vault', async () => {
  const request = await runSignSpend({ includeChange: true });
  assert.equal(request.changeDestination, 'tb1qchange');
});

test('service worker rejects mixed-version inputs before loading WASM', async () => {
  await assert.rejects(() => runSignSpend({ inputs: [
    { lockId: 'funding-lock', txid: '12'.repeat(32), vout: 0, amountSats: 100_000 },
    { lockId: 'legacy-lock', txid: '34'.repeat(32), vout: 0, amountSats: 100_000 },
  ] }), /compatible PQSB vaults/);
});
