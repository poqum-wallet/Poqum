import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const workerSource = await readFile(new URL('../src/worker.js', import.meta.url), 'utf8');

function functionSource(name, nextName) {
  const start = workerSource.indexOf(`async function ${name}(`);
  const end = workerSource.indexOf(`\nasync function ${nextName}(`, start);
  assert.notEqual(start, -1, `${name} should exist`);
  assert.notEqual(end, -1, `${name} should have a clear end`);
  return workerSource.slice(start, end);
}

const lockStart = workerSource.indexOf('async function lockWalletSession(');
const lockEnd = workerSource.indexOf('\nchrome.alarms?.onAlarm', lockStart);
assert.notEqual(lockStart, -1, 'lockWalletSession should exist');
assert.notEqual(lockEnd, -1, 'lockWalletSession should have a clear end');
const lockWalletSessionSource = workerSource.slice(lockStart, lockEnd);
const unlockWalletSource = functionSource('unlockWallet', 'saveBiometricUnlock');
const verifyWalletPasswordSource = functionSource('verifyWalletPassword', 'saveBiometricUnlock');
const saveBiometricUnlockSource = functionSource('saveBiometricUnlock', 'changeWalletPassword');
const disableBiometricUnlockSource = functionSource('disableBiometricUnlock', 'changeWalletPassword');

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

function makeSessionWorker({ localGet, passphrase = null } = {}) {
  const local = { 'wallet': { salt: 'wallet-salt' } };
  const session = { 'session': passphrase };
  let getLocal = localGet || (async () => ({ 'wallet': local.wallet }));
  const context = {
    local,
    session,
    localGet: (...args) => getLocal(...args),
    setLocalGet: (next) => { getLocal = next; },
    decryptWallet: async () => ({ key: 'decrypted-key' }),
    touchWalletSession: async () => ({ touched: true }),
    walletErasing: false,
    chrome: {
      storage: {
        local: {
          get: async (key) => context.localGet(key),
          set: async (values) => Object.assign(local, values),
          remove: async (key) => { delete local[key]; },
        },
        session: {
          set: async (values) => Object.assign(session, values),
          remove: async (key) => { delete session[key]; },
        },
      },
      alarms: { clear: async () => {} },
      runtime: { sendMessage: async () => {} },
    },
  };
  const worker = vm.runInNewContext(`
    let lockWriteQueue = Promise.resolve();
    let walletLockGeneration = 0;
    let walletSessionQueue = Promise.resolve();
    let biometricSetupGeneration = 0;
    let cachedPassphrase = ${JSON.stringify(passphrase)};
    let cachedKey = ${passphrase ? "'existing-key'" : 'null'};
    const SESSION_KEY = 'session';
    const WALLET_KEY = 'wallet';
    const BIOMETRIC_UNLOCK_KEY = 'biometric';
    const AUTO_LOCK_ALARM = 'auto-lock';
    ${lockWalletSessionSource}
    ${unlockWalletSource}
    ${verifyWalletPasswordSource}
    ${saveBiometricUnlockSource}
    ${disableBiometricUnlockSource}
    ({ lockWalletSession, unlockWallet, verifyWalletPassword, saveBiometricUnlock, disableBiometricUnlock });
  `, context);
  return { ...worker, context };
}

test('a lock during wallet decryption prevents the pending unlock from restoring the session', async () => {
  const enteredGet = deferred();
  const releaseGet = deferred();
  const worker = makeSessionWorker({
    localGet: async () => {
      enteredGet.resolve();
      await releaseGet.promise;
      return { wallet: { salt: 'wallet-salt' } };
    },
  });

  const unlock = worker.unlockWallet({ passphrase: 'correct password' });
  await enteredGet.promise;
  await worker.lockWalletSession();
  releaseGet.resolve();

  await assert.rejects(unlock, /wallet locked during unlock/i);
  assert.equal(worker.context.session.session, undefined);
});

test('password confirmation for fingerprint setup never creates a wallet session', async () => {
  const enteredGet = deferred();
  const releaseGet = deferred();
  const worker = makeSessionWorker({
    localGet: async () => {
      enteredGet.resolve();
      await releaseGet.promise;
      return { wallet: { salt: 'wallet-salt' } };
    },
  });

  const verification = worker.verifyWalletPassword({ passphrase: 'correct password' });
  await enteredGet.promise;
  await worker.lockWalletSession();
  releaseGet.resolve();

  assert.equal((await verification).verified, true);
  assert.equal(worker.context.session.session, undefined);
});

test('a lock while biometric enrollment persistence is waiting prevents the save', async () => {
  const enteredGet = deferred();
  const releaseGet = deferred();
  const worker = makeSessionWorker({
    passphrase: 'correct password',
    localGet: async () => {
      enteredGet.resolve();
      await releaseGet.promise;
      return { wallet: { salt: 'wallet-salt' } };
    },
  });

  const save = worker.saveBiometricUnlock({
    walletRevision: 'wallet-salt',
    setupGeneration: 0,
    record: { version: 1, credentialId: 'credential-id' },
  });
  await enteredGet.promise;
  await worker.lockWalletSession();
  releaseGet.resolve();

  await assert.rejects(save, /wallet locked during fingerprint setup/i);
  assert.equal(worker.context.local.biometric, undefined);
});

test('unlocking again does not revive an enrollment canceled by an intervening lock', async () => {
  const enteredGet = deferred();
  const releaseGet = deferred();
  let localGetCount = 0;
  const worker = makeSessionWorker({
    passphrase: 'correct password',
    localGet: async () => {
      localGetCount += 1;
      if (localGetCount === 1) {
        enteredGet.resolve();
        await releaseGet.promise;
      }
      return { wallet: { salt: 'wallet-salt' } };
    },
  });

  const save = worker.saveBiometricUnlock({
    walletRevision: 'wallet-salt',
    setupGeneration: 0,
    record: { version: 1, credentialId: 'stale-credential' },
  });
  await enteredGet.promise;
  await worker.lockWalletSession();
  const unlock = worker.unlockWallet({ passphrase: 'correct password' });
  releaseGet.resolve();

  await assert.rejects(save, /wallet locked during fingerprint setup/i);
  assert.equal((await unlock).unlocked, true);
  assert.equal(worker.context.local.biometric, undefined);
});

test('disabling fingerprint unlock invalidates an enrollment waiting to save', async () => {
  const enteredGet = deferred();
  const releaseGet = deferred();
  const worker = makeSessionWorker({
    passphrase: 'correct password',
    localGet: async () => {
      enteredGet.resolve();
      await releaseGet.promise;
      return { wallet: { salt: 'wallet-salt' } };
    },
  });

  const save = worker.saveBiometricUnlock({
    walletRevision: 'wallet-salt',
    setupGeneration: 0,
    record: { version: 1, credentialId: 'stale-credential', walletRevision: 'wallet-salt' },
  });
  await enteredGet.promise;
  const disable = worker.disableBiometricUnlock();
  releaseGet.resolve();

  await assert.rejects(save, /setup was cancelled/i);
  await disable;
  assert.equal(worker.context.local.biometric, undefined);
});
