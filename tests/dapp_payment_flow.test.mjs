import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import { supportsMultiVaultSpend } from '../src/pqsb-spend-compatibility.js';
import { createFiatPriceCache } from '../src/fiat-price-cache.js';

const paymentSource = (await readFile(new URL('../dapp-payment.js', import.meta.url), 'utf8'))
  .replace(/^import .*;\n/gm, '');

test('opening payment review checks the fee without renewing the session or creating a change vault', async () => {
  const nodes = new Map();
  const sentMessages = [];
  const getNode = (id) => {
    if (!nodes.has(id)) {
      nodes.set(id, {
        hidden: false,
        disabled: false,
        textContent: '',
        title: '',
        value: '',
        dataset: {},
        classList: { add() {}, remove() {}, toggle() {} },
        setAttribute() {},
        addEventListener() {},
        querySelector() { return getNode(`${id}:child`); },
        replaceChildren() {},
        focus() {},
      });
    }
    return nodes.get(id);
  };
  const lock = {
    id: 'funding-lock',
    address: 'tb1qexampleaddress',
    networkId: 'testnet4',
    level: 72,
    signatureVersion: 2,
    lock: { sighashType: 0x81 },
    confirmedUtxos: [],
  };
  const chrome = {
    runtime: {
      sendMessage(message) {
        sentMessages.push(message);
        if (message.type === 'pqsb:dapp-payment-details') {
          return Promise.resolve({ ok: true, origin: 'https://dapp.example', amountSats: 1000, address: lock.address, networkId: 'testnet4' });
        }
        if (message.type === 'pqsb:wallet-state') return Promise.resolve({ ok: true, initialized: true, unlocked: true });
        if (message.type === 'pqsb:get-locks') return Promise.resolve({
          ok: true, locks: { [lock.id]: lock }, walletDataEpoch: 'wallet-epoch-one',
        });
        if (message.type === 'pqsb:update-lock-state') {
          assert.equal(message.walletDataEpoch, 'wallet-epoch-one');
          return Promise.resolve({ ok: true });
        }
        throw new Error(`Unexpected wallet request: ${message.type}`);
      },
    },
    storage: { local: { get: async () => ({}) } },
  };
  const fetch = async (url) => ({
    ok: true,
    json: async () => String(url).includes('/address/')
      ? [{ txid: 'f'.repeat(64), vout: 0, value: 50_000, status: { confirmed: true } }]
      : String(url).includes('/fee-estimates')
        ? { '3': 2 }
        : { halfHourFee: 2, hourFee: 1 },
  });
  const window = { close() {} };
  const document = {
    getElementById: getNode,
    createElement() { return { textContent: '', className: '' }; },
  };

  vm.runInNewContext(paymentSource, {
    createFiatPriceCache,
    AbortController,
    URL,
    URLSearchParams,
    chrome,
    document,
    fetch,
    location: { search: `?request=${'a'.repeat(8)}-${'b'.repeat(4)}-${'c'.repeat(4)}-${'d'.repeat(4)}-${'e'.repeat(12)}` },
    window,
    console,
    setTimeout,
    clearTimeout,
    setInterval: () => 1,
    clearInterval() {},
    initializeLocalization: async () => ({}),
    isValidSegwitAddress: () => true,
    supportsMultiVaultSpend,
    chooseDappPaymentInputs: (locks) => ({ locks, total: 50_000, fee: 1_000 }),
    randomIntegerBelow: () => 1,
  });

  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(getNode('network-fee').textContent, '1,000 sats');
  assert.equal(sentMessages.some(({ type }) => type === 'pqsb:touch-wallet-session'), false);
  assert.equal(sentMessages.filter(({ type }) => type === 'pqsb:update-lock-state').length, 1);
  assert.equal(sentMessages.some(({ type }) => type === 'pqsb:create-lock'), false);
  assert.equal(sentMessages.some(({ type }) => type === 'pqsb:build-spend'), false);
  assert.equal(getNode('approve-button').disabled, false);
});
