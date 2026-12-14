const BIOMETRIC_UNLOCK_KEY = 'pq-wallet-biometric-unlock-v1';
const WALLET_KEY = 'pq-wallet-encrypted-wallet-v1';
const BIOMETRIC_INFO = new TextEncoder().encode('Poqum Wallet biometric unlock v1');
const BIOMETRIC_RP_ID = 'poqum-wallet.github.io';

function toBase64Url(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(value) {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(base64 + '='.repeat((4 - base64.length % 4) % 4));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function randomBytes(cryptoApi, length) {
  return cryptoApi.getRandomValues(new Uint8Array(length));
}

function bytesBuffer(bytes) {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

async function deriveEncryptionKey(cryptoApi, prfOutput, salt) {
  const material = await cryptoApi.subtle.importKey('raw', prfOutput, 'HKDF', false, ['deriveKey']);
  return cryptoApi.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt, info: BIOMETRIC_INFO },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

function getPrfOutput(credential) {
  const output = credential?.getClientExtensionResults?.()?.prf?.results?.first;
  if (!(output instanceof ArrayBuffer) && !ArrayBuffer.isView(output)) return null;
  const bytes = output instanceof ArrayBuffer
    ? new Uint8Array(output)
    : new Uint8Array(output.buffer, output.byteOffset, output.byteLength);
  return bytes.length === 32 ? bytes : null;
}

function requireAuthenticator(credentials, cryptoApi) {
  if (!credentials?.create || !credentials?.get || !cryptoApi?.subtle) {
    throw new Error('Fingerprint unlock isn’t available in this browser. Use your password instead.');
  }
}

export async function hasBiometricUnlock(storage = chrome.storage.local) {
  const stored = await storage.get([BIOMETRIC_UNLOCK_KEY, WALLET_KEY]);
  const record = stored[BIOMETRIC_UNLOCK_KEY];
  return Boolean(record?.credentialId && record.walletRevision
    && stored[WALLET_KEY]?.salt === record.walletRevision);
}

export async function disableBiometricUnlock(storage = chrome.storage.local) {
  await storage.remove(BIOMETRIC_UNLOCK_KEY);
}

export async function enableBiometricUnlock(passphrase, {
  credentials = navigator.credentials,
  storage = chrome.storage.local,
  cryptoApi = crypto,
  signal,
  walletRevision,
  persist = (record) => storage.set({ [BIOMETRIC_UNLOCK_KEY]: record }),
} = {}) {
  requireAuthenticator(credentials, cryptoApi);
  if (typeof passphrase !== 'string' || passphrase.length === 0) throw new Error('Enter your password.');
  if (typeof walletRevision !== 'string' || walletRevision.length === 0) throw new Error('The wallet changed during fingerprint setup. Try again.');
  if (await hasBiometricUnlock(storage)) throw new Error('Fingerprint unlock is already enabled.');
  if (typeof credentials.create !== 'function') throw new Error('Fingerprint unlock isn’t available in this browser. Use your password instead.');

  const challenge = randomBytes(cryptoApi, 32);
  const prfSalt = randomBytes(cryptoApi, 32);
  const userId = randomBytes(cryptoApi, 16);
  throwIfAborted(signal);
  const credential = await credentials.create({
    publicKey: {
      challenge: bytesBuffer(challenge),
      rp: { id: BIOMETRIC_RP_ID, name: 'Poqum Wallet' },
      user: { id: bytesBuffer(userId), name: 'poqum-wallet', displayName: 'Poqum Wallet' },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: {
        authenticatorAttachment: 'platform',
        residentKey: 'required',
        userVerification: 'required',
      },
      timeout: 60_000,
      extensions: { prf: { eval: { first: bytesBuffer(prfSalt) } } },
    },
    signal,
  });
  throwIfAborted(signal);
  if (!credential?.rawId) throw new Error('Fingerprint unlock wasn’t completed. Use your password instead.');

  let prfOutput = getPrfOutput(credential);
  if (!prfOutput && credential.getClientExtensionResults?.()?.prf?.enabled === true) {
    const assertion = await credentials.get({
      publicKey: {
        challenge: bytesBuffer(randomBytes(cryptoApi, 32)),
        rpId: BIOMETRIC_RP_ID,
        allowCredentials: [{ type: 'public-key', id: new Uint8Array(credential.rawId) }],
        userVerification: 'required',
        timeout: 60_000,
        extensions: { prf: { eval: { first: bytesBuffer(prfSalt) } } },
      },
      signal,
    });
    throwIfAborted(signal);
    prfOutput = getPrfOutput(assertion);
  }
  if (!prfOutput) throw new Error('This device can’t securely unlock Poqum with fingerprint. Use your password instead.');

  const keySalt = randomBytes(cryptoApi, 32);
  const iv = randomBytes(cryptoApi, 12);
  const key = await deriveEncryptionKey(cryptoApi, prfOutput, keySalt);
  throwIfAborted(signal);
  const ciphertext = await cryptoApi.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    new TextEncoder().encode(passphrase),
  );
  throwIfAborted(signal);
  await persist({
    version: 1,
    walletRevision,
    credentialId: toBase64Url(new Uint8Array(credential.rawId)),
    prfSalt: toBase64Url(prfSalt),
    keySalt: toBase64Url(keySalt),
    iv: toBase64Url(iv),
    ciphertext: toBase64Url(new Uint8Array(ciphertext)),
  }, walletRevision);
}

function throwIfAborted(signal) {
  if (!signal?.aborted) return;
  throw signal.reason || new DOMException('Fingerprint setup was cancelled.', 'AbortError');
}

export async function getBiometricPassphrase({
  credentials = navigator.credentials,
  storage = chrome.storage.local,
  cryptoApi = crypto,
  signal,
} = {}) {
  requireAuthenticator(credentials, cryptoApi);
  const stored = await storage.get([BIOMETRIC_UNLOCK_KEY, WALLET_KEY]);
  const record = stored[BIOMETRIC_UNLOCK_KEY];
  if (!record?.credentialId || record.version !== 1) throw new Error('Fingerprint unlock isn’t set up. Enter your password instead.');
  if (!record.walletRevision || stored[WALLET_KEY]?.salt !== record.walletRevision) {
    throw new Error('Fingerprint unlock belongs to a different wallet. Enter your password instead.');
  }

  const credentialId = fromBase64Url(record.credentialId);
  const assertion = await credentials.get({
    publicKey: {
      challenge: bytesBuffer(randomBytes(cryptoApi, 32)),
      rpId: BIOMETRIC_RP_ID,
      allowCredentials: [{ type: 'public-key', id: bytesBuffer(credentialId) }],
      userVerification: 'required',
      timeout: 60_000,
      extensions: { prf: { eval: { first: bytesBuffer(fromBase64Url(record.prfSalt)) } } },
    },
    signal,
  });
  const prfOutput = getPrfOutput(assertion);
  if (!prfOutput) throw new Error('Fingerprint unlock isn’t available. Enter your password instead.');
  const key = await deriveEncryptionKey(cryptoApi, prfOutput, fromBase64Url(record.keySalt));
  const plaintext = await cryptoApi.subtle.decrypt(
    { name: 'AES-GCM', iv: fromBase64Url(record.iv) },
    key,
    fromBase64Url(record.ciphertext),
  );
  return new TextDecoder().decode(plaintext);
}
