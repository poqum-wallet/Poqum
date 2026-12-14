import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import {
  disableBiometricUnlock,
  enableBiometricUnlock,
  getBiometricPassphrase,
  hasBiometricUnlock,
} from '../src/biometric-unlock.js';

const STORAGE_KEY = 'pq-wallet-biometric-unlock-v1';

function makeStorage(initial = {}) {
  const values = { ...initial };
  return {
    values,
    async get(key) { return { [key]: values[key] }; },
    async set(entries) { Object.assign(values, entries); },
    async remove(key) { delete values[key]; },
  };
}

function makeCredentials(prfOutput = new Uint8Array(32).fill(0x5a)) {
  const calls = [];
  const rawId = Uint8Array.from([1, 2, 3, 4]).buffer;
  const credentials = {
    calls,
    async create(options) {
      calls.push(['create', options]);
      return {
        rawId,
        getClientExtensionResults: () => ({ prf: { enabled: true, results: { first: prfOutput.buffer.slice(prfOutput.byteOffset, prfOutput.byteOffset + prfOutput.byteLength) } } }),
      };
    },
    async get(options) {
      calls.push(['get', options]);
      return {
        getClientExtensionResults: () => ({ prf: { results: { first: prfOutput.buffer.slice(prfOutput.byteOffset, prfOutput.byteOffset + prfOutput.byteLength) } } }),
      };
    },
  };
  return credentials;
}

test('fingerprint unlock wraps and recovers the wallet password with the credential PRF', async () => {
  const storage = makeStorage();
  const credentials = makeCredentials();
  await enableBiometricUnlock('Correct-Horse-42!', { storage, credentials, cryptoApi: webcrypto });

  assert.equal(await hasBiometricUnlock(storage), true);
  assert.equal(storage.values[STORAGE_KEY].ciphertext.includes('Correct-Horse'), false);
  assert.equal(credentials.calls[0][0], 'create');
  assert.equal(credentials.calls[0][1].publicKey.authenticatorSelection.authenticatorAttachment, 'platform');
  assert.equal(credentials.calls[0][1].publicKey.authenticatorSelection.userVerification, 'required');
  assert.equal(await getBiometricPassphrase({ storage, credentials, cryptoApi: webcrypto }), 'Correct-Horse-42!');
  assert.equal(credentials.calls[1][0], 'get');
});

test('a different authenticator PRF cannot decrypt the saved password', async () => {
  const storage = makeStorage();
  await enableBiometricUnlock('Correct-Horse-42!', {
    storage,
    credentials: makeCredentials(new Uint8Array(32).fill(0x5a)),
    cryptoApi: webcrypto,
  });

  await assert.rejects(getBiometricPassphrase({
    storage,
    credentials: makeCredentials(new Uint8Array(32).fill(0x33)),
    cryptoApi: webcrypto,
  }));
});

test('unsupported PRF does not save a biometric unlock record', async () => {
  const storage = makeStorage();
  const credentials = makeCredentials();
  credentials.create = async () => ({
    rawId: Uint8Array.from([1, 2, 3, 4]).buffer,
    getClientExtensionResults: () => ({ prf: { enabled: false } }),
  });

  await assert.rejects(
    enableBiometricUnlock('Correct-Horse-42!', { storage, credentials, cryptoApi: webcrypto }),
    /can’t securely unlock/,
  );
  assert.equal(await hasBiometricUnlock(storage), false);
});

test('disabling fingerprint unlock removes the encrypted credential record', async () => {
  const storage = makeStorage({ [STORAGE_KEY]: { credentialId: 'abc' } });
  await disableBiometricUnlock(storage);
  assert.equal(await hasBiometricUnlock(storage), false);
});
