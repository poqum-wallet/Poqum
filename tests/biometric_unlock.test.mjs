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
const WALLET_KEY = 'pq-wallet-encrypted-wallet-v1';
const WALLET_REVISION = 'test-wallet-revision';

function makeStorage(initial = {}) {
  const values = { [WALLET_KEY]: { salt: WALLET_REVISION }, ...initial };
  return {
    values,
    async get(keys) {
      const requested = Array.isArray(keys) ? keys : [keys];
      return Object.fromEntries(requested.map((key) => [key, values[key]]));
    },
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
  await enableBiometricUnlock('Correct-Horse-42!', { storage, credentials, cryptoApi: webcrypto, walletRevision: WALLET_REVISION });

  assert.equal(await hasBiometricUnlock(storage), true);
  assert.equal(storage.values[STORAGE_KEY].ciphertext.includes('Correct-Horse'), false);
  assert.equal(credentials.calls[0][0], 'create');
  assert.equal(credentials.calls[0][1].publicKey.rp.id, 'poqum-wallet.github.io');
  assert.equal(credentials.calls[0][1].publicKey.authenticatorSelection.authenticatorAttachment, 'platform');
  assert.equal(credentials.calls[0][1].publicKey.authenticatorSelection.userVerification, 'required');
  assert.equal(await getBiometricPassphrase({ storage, credentials, cryptoApi: webcrypto }), 'Correct-Horse-42!');
  assert.equal(credentials.calls[1][0], 'get');
  assert.equal(credentials.calls[1][1].publicKey.rpId, 'poqum-wallet.github.io');
});

test('a different authenticator PRF cannot decrypt the saved password', async () => {
  const storage = makeStorage();
  await enableBiometricUnlock('Correct-Horse-42!', {
    storage,
    credentials: makeCredentials(new Uint8Array(32).fill(0x5a)),
    cryptoApi: webcrypto,
    walletRevision: WALLET_REVISION,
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
    enableBiometricUnlock('Correct-Horse-42!', { storage, credentials, cryptoApi: webcrypto, walletRevision: WALLET_REVISION }),
    /can’t securely unlock/,
  );
  assert.equal(await hasBiometricUnlock(storage), false);
});

test('a biometric record cannot unlock a replacement wallet', async () => {
  const storage = makeStorage();
  const credentials = makeCredentials();
  await enableBiometricUnlock('Correct-Horse-42!', { storage, credentials, cryptoApi: webcrypto, walletRevision: WALLET_REVISION });

  storage.values[WALLET_KEY] = { salt: 'replacement-wallet-revision' };
  assert.equal(await hasBiometricUnlock(storage), false);
  await assert.rejects(getBiometricPassphrase({ storage, credentials, cryptoApi: webcrypto }), /different wallet/i);
});

test('disabling fingerprint unlock removes the encrypted credential record', async () => {
  const storage = makeStorage({ [STORAGE_KEY]: { credentialId: 'abc' } });
  await disableBiometricUnlock(storage);
  assert.equal(await hasBiometricUnlock(storage), false);
});
