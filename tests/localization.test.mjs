import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { LANGUAGE_KEY, SUPPORTED_LOCALES, initializeLocalization, translateMessage } from '../src/localization.js';
import { createLocalePreferenceCoordinator, LANGUAGE_PREFERENCE_COMMIT_KEY, LANGUAGE_PREFERENCE_KEY } from '../src/locale-preference.js';

const readLocale = async (locale) => JSON.parse(await readFile(new URL(`../language/${locale}.json`, import.meta.url), 'utf8'));

test('all supported locale files use the same English message catalog', async () => {
  const catalogs = await Promise.all(SUPPORTED_LOCALES.map(readLocale));
  const expected = Object.keys(catalogs[0]).sort();
  for (const catalog of catalogs.slice(1)) assert.deepEqual(Object.keys(catalog).sort(), expected);
});

test('English catalog uses blank values as source strings', async () => {
  const english = await readLocale('en');
  assert.ok(Object.keys(english).length > 100);
  assert.ok(Object.values(english).every((value) => value === ''));
});

test('balance refresh status messages are translated in every supported locale', async () => {
  const messages = [
    'Refreshing balance…',
    'Up to date',
    'Refreshing balance.',
    'Balance updated.',
    'Couldn’t update the balance. Retry is available.',
  ];
  for (const locale of SUPPORTED_LOCALES.filter((item) => item !== 'en')) {
    const catalog = await readLocale(locale);
    for (const message of messages) assert.ok(catalog[message], `${locale} is missing: ${message}`);
  }
});

test('transaction date labels are translated and dates follow the selected locale', async () => {
  const messages = ['Today', 'Yesterday', 'Earlier', 'Time unavailable'];
  for (const locale of SUPPORTED_LOCALES.filter((item) => item !== 'en')) {
    const catalog = await readLocale(locale);
    for (const message of messages) assert.ok(catalog[message], `${locale} is missing: ${message}`);
  }
  const popup = await readFile(new URL('../popup.js', import.meta.url), 'utf8');
  assert.match(popup, /date\.toLocaleDateString\(document\.documentElement\.lang/);
  assert.match(popup, /toLocaleTimeString\(document\.documentElement\.lang/);
});

test('network-specific recipient errors are translated and long button labels can expand', async () => {
  const messages = [
    'Enter a tb1… SegWit address for Testnet 4.',
    'Enter a bc1… SegWit address for Bitcoin Mainnet.',
    'Camera access was denied. Allow camera access in Chrome, then try again.',
    '~1 hour',
    '~30 min',
    '~10 min',
  ];
  for (const locale of SUPPORTED_LOCALES.filter((item) => item !== 'en')) {
    const catalog = await readLocale(locale);
    for (const message of messages) assert.ok(catalog[message], `${locale} is missing: ${message}`);
  }
  const css = await readFile(new URL('../popup.css', import.meta.url), 'utf8');
  const popup = await readFile(new URL('../popup.js', import.meta.url), 'utf8');
  assert.match(popup, /Enter a tb1… SegWit address for Testnet 4\./);
  assert.match(css, /\.send-view\[data-stage="recipient"\] \.recipient-input-actions\s*\{\s*width:\s*max-content;\s*max-width:\s*52%;\s*align-items:\s*flex-end;/);
  assert.match(css, /\.send-view\[data-stage="recipient"\] \.recipient-input-actions \.paste-button\s*\{\s*box-sizing:\s*border-box;\s*width:\s*max-content;\s*min-width:\s*84px;\s*max-width:\s*100%;/);
});

test('fee tier, estimate timing, and apply button use the selected language', async () => {
  const popup = await readFile(new URL('../popup.js', import.meta.url), 'utf8');
  assert.match(popup, /localization\.t\(eta\[tier\]\)/);
  assert.match(popup, /const selectedTier = localization\.t\(labels\[sendFeeChoice\]\)/);
  assert.match(popup, /localization\.t\('Use \{tier\} · \{amount\} sats'/);
  for (const locale of SUPPORTED_LOCALES.filter((item) => item !== 'en')) {
    const catalog = await readLocale(locale);
    for (const message of ['Slow', 'Normal', 'Fast', 'Custom', 'Use {tier} · {amount} sats', '~1 hour', '~30 min', '~10 min']) {
      assert.ok(catalog[message], `${locale} is missing: ${message}`);
    }
    const tier = translateMessage('Use {tier} · {amount} sats', catalog, {
      tier: translateMessage('Fast', catalog),
      amount: '1,179',
    });
    assert.notEqual(tier, 'Use Fast · 1,179 sats', `${locale} did not translate the apply button`);
  }
});

test('animated signing try counter localizes its text around the count', async () => {
  const popup = await readFile(new URL('../popup.js', import.meta.url), 'utf8');
  const html = await readFile(new URL('../popup.html', import.meta.url), 'utf8');
  assert.match(popup, /localization\.t\('\{count\} tries…', \{ count: countMarker \}\)/);
  assert.match(popup, /accessible\.textContent = localization\.t\('\{count\} tries…'/);
  assert.match(html, /id="tries-prefix"[\s\S]*id="tries-display"[\s\S]*id="tries-label"/);
  for (const locale of SUPPORTED_LOCALES.filter((item) => item !== 'en')) {
    const catalog = await readLocale(locale);
    assert.ok(catalog['{count} tries…'], `${locale} is missing the translated try counter`);
    const counter = translateMessage('{count} tries…', catalog, { count: '500,000' });
    assert.notEqual(counter, '500,000 tries…', `${locale} did not translate the try counter`);
    assert.ok(counter.includes('500,000'), `${locale} dropped the try count`);
  }
});

test('recipient is named on the first step and its previous address is cleared when closing the flow', async () => {
  const html = await readFile(new URL('../popup.html', import.meta.url), 'utf8');
  const css = await readFile(new URL('../popup.css', import.meta.url), 'utf8');
  const popup = await readFile(new URL('../popup.js', import.meta.url), 'utf8');
  assert.match(html, /class="recipient-step-title">Recipient<\/span>/);
  assert.match(css, /#send-view\[data-stage="recipient"\] \.recipient-step-title\s*\{\s*display:\s*inline;/);
  assert.match(css, /#send-view\[data-stage="recipient"\] \.recipient-step-address,\s*#send-view\[data-stage="recipient"\] \.send-recipient-step-edit svg\s*\{\s*display:\s*none;/);
  assert.match(popup, /setAttribute\('aria-current', 'step'\)/);
  assert.match(popup, /function clearRecipientStepPreview\(\)[\s\S]*recipient-preview-prefix[\s\S]*recipient-preview-suffix[\s\S]*recipient-preview-ellipsis/);
  assert.match(popup, /recipientMode = 'entry';\s*clearRecipientStepPreview\(\);\s*showView\('home'\)/);
  for (const locale of SUPPORTED_LOCALES.filter((item) => item !== 'en')) {
    const catalog = await readLocale(locale);
    assert.ok(catalog.Recipient, `${locale} is missing the translated Recipient step label`);
  }
});

test('send review, settings, and password strings are translated in every locale', async () => {
  const messages = [
    'Checking funding and fees…',
    'YOU SEND',
    'AMOUNT',
    'TO',
    'On · unlock with your fingerprint',
    'Check the start and end of the address. This can’t be undone.',
    'Applies to new vaults only. Vaults you already created don’t change.',
    'Normal',
    'Use Normal',
    'Vaults used',
    '1 separate PQSB vault',
    '{count} separate PQSB vaults',
    'Vault {number}',
    'Level {level} · {address}',
    'Current password',
    'New password',
    'New password (8+ characters)',
    'Confirm new password',
    'Use your fingerprint or password.',
  ];
  for (const locale of SUPPORTED_LOCALES.filter((item) => item !== 'en')) {
    const catalog = await readLocale(locale);
    for (const message of messages) assert.ok(catalog[message], `${locale} is missing: ${message}`);
    assert.notEqual(translateMessage('2 separate PQSB vaults', catalog), '2 separate PQSB vaults', `${locale} did not translate the vault count`);
    assert.notEqual(translateMessage('Vault 1', catalog), 'Vault 1', `${locale} did not translate the vault label`);
    assert.notEqual(translateMessage('Level 72 · tb1qexample', catalog), 'Level 72 · tb1qexample', `${locale} did not translate the level and address label`);
  }
  const popup = await readFile(new URL('../popup.js', import.meta.url), 'utf8');
  assert.match(popup, /description\.textContent = unlockPasswordNotice \|\| localization\.t\(fingerprintUnlockAvailable/);
});

test('restore completion title, copy, and import steps are localized', async () => {
  const messages = [
    'Welcome',
    'Import',
    'Password',
    'Restore',
    'Ready',
    'Welcome back.',
    'Your wallet is restored with your recovered keys and saved vaults. Pin Poqum Wallet to your toolbar so it’s always one click away.',
  ];
  for (const locale of SUPPORTED_LOCALES.filter((item) => item !== 'en')) {
    const catalog = await readLocale(locale);
    for (const message of messages) assert.ok(catalog[message], `${locale} is missing: ${message}`);
  }
  const onboarding = await readFile(new URL('../onboarding.js', import.meta.url), 'utf8');
  assert.match(onboarding, /label\.textContent = localization\.t\(name\)/);
  assert.match(onboarding, /localization\.t\('Welcome back\.'\)/);
  assert.match(onboarding, /localization\.t\(importFlow\s*\?[\s\S]*Your wallet is restored with your recovered keys and saved vaults/);
});

test('empty transaction history copy follows the selected network language', async () => {
  const messages = [
    'Get free test coins from the Testnet 4 faucet and they will show up here.',
    'Your Bitcoin transactions will show up here.',
  ];
  for (const locale of SUPPORTED_LOCALES.filter((item) => item !== 'en')) {
    const catalog = await readLocale(locale);
    for (const message of messages) assert.ok(catalog[message], `${locale} is missing: ${message}`);
  }
  const popup = await readFile(new URL('../popup.js', import.meta.url), 'utf8');
  assert.match(popup, /localization\.t\('Get free test coins from the Testnet 4 faucet and they will show up here\.'\)/);
  assert.match(popup, /localization\.t\('Your Bitcoin transactions will show up here\.'\)/);
});

test('dApp host prompts and payment cancellation are translated with the host preserved', async () => {
  const messages = [
    '{site} wants to connect to your wallet.',
    '{site} asks you to sign a message to prove it’s you.',
    '{site} asks you to sign a payment.',
    'Cancelling…',
  ];
  for (const locale of SUPPORTED_LOCALES.filter((item) => item !== 'en')) {
    const catalog = await readLocale(locale);
    for (const message of messages) assert.ok(catalog[message], `${locale} is missing: ${message}`);
    for (const message of messages.slice(0, 3)) {
      assert.notEqual(translateMessage(message, catalog, { site: '127.0.0.1:8000' }), message, `${locale} did not translate: ${message}`);
      assert.match(translateMessage(message, catalog, { site: '127.0.0.1:8000' }), /127\.0\.0\.1:8000/);
    }
  }
  const approval = await readFile(new URL('../dapp-approval.js', import.meta.url), 'utf8');
  const payment = await readFile(new URL('../dapp-payment.js', import.meta.url), 'utf8');
  const approvalHtml = await readFile(new URL('../dapp-approval.html', import.meta.url), 'utf8');
  const paymentHtml = await readFile(new URL('../dapp-payment.html', import.meta.url), 'utf8');
  assert.match(approval, /localization\.t\('\{site\} wants to connect to your wallet\.'/);
  assert.match(approval, /localization\.t\('\{site\} asks you to sign a message to prove it’s you\.'/);
  assert.match(payment, /localization\.t\('\{site\} asks you to sign a payment\.'/);
  assert.match(payment, /localization\.t\('Cancelling…'\)/);
  assert.match(approvalHtml, /id="message-text"[^>]*data-no-localize/);
  assert.match(paymentHtml, /id="recipient"[^>]*data-no-localize/);
  assert.ok(approval.indexOf('await initializeLocalization()') < approval.indexOf('loadRequest().catch('), 'localization must initialize before loading a signed-message request');
});

test('reported recipient, receive, fee, and spendable-balance messages are localized', async () => {
  const messages = [
    'Clear',
    'Send only {network} {unit}. This vault takes one deposit; the next Receive creates a fresh one.',
    'Couldn’t get the network fee. Check your connection and try again.',
    'Amount exceeds the available spendable balance.',
    'Enter a positive BTC amount with up to 8 decimal places.',
    'Click fingerprint to continue in this tab.',
    'Clear address',
    'Show balance in BTC',
    'Show balance',
    'Aggregate unconfirmed balance across your vaults',
    'hidden amount',
    'Check whether this transaction is confirmed',
    'Check confirmation status',
    'Just now',
    'Still unconfirmed. Activate the clock icon to check again.',
    'Could not check confirmation. Activate the clock icon to try again.',
    'Submitting Bitcoin transaction',
    'Back to previous send step',
    'Payment recipient',
    'Payment approval progress',
    'Payment link copied.',
    'Transaction ID copied',
    'Change to fresh vault',
    'Signed transaction returned',
    'Clipboard unavailable. Write down the words in order.',
    'Creating password…',
    'Could not unlock this wallet.',
    'Erasing wallet…',
    'Do not reuse',
    'Lock after',
    'Encrypting vault keys…',
    'Updating password…',
    'Password updated.',
    'Wallet is protected, but could not be opened.',
    'Preparing payment review…',
    'Could not load wallet.',
    'Restoring your',
    '05 — Ready',
    '✗  CHECK YOUR PAPER',
    'Hide file password',
    'Not estimated',
    'Save and return signed transaction',
    'Returning signed transaction',
    'Signed payment saved',
    'Return signed transaction',
    'Could not reject this payment. Try again.',
  ];
  for (const locale of SUPPORTED_LOCALES.filter((item) => item !== 'en')) {
    const catalog = await readLocale(locale);
    for (const message of messages) assert.ok(catalog[message], `${locale} is missing: ${message}`);
  }
  assert.equal(translateMessage('Send only Testnet 4 tBTC. This vault takes one deposit; the next Receive creates a fresh one.', {
    'Send only {network} {unit}. This vault takes one deposit; the next Receive creates a fresh one.': 'Envía solo {network} {unit}. Próxima recepción crea una bóveda nueva.',
  }), 'Envía solo Testnet 4 tBTC. Próxima recepción crea una bóveda nueva.');
});

test('localized strings interpolate dynamic values and preserve unmatched English', () => {
  const messages = {
    'After {minutes} min · Change': 'Après {minutes} min · Modifier',
    '{count} confirmations': '{count} confirmations',
    'Untranslated source': '',
  };
  assert.equal(translateMessage('After 5 min · Change', messages), 'Après 5 min · Modifier');
  assert.equal(translateMessage('3 confirmations', messages), '3 confirmations');
  assert.equal(translateMessage('Untranslated source', messages), 'Untranslated source');
  assert.equal(translateMessage('  Settings  ', { Settings: 'Paramètres' }), '  Paramètres  ');
  assert.equal(translateMessage('UNLOCKED · 1 ACCOUNT FOUND', {
    'UNLOCKED · {count} ACCOUNT{plural} FOUND': 'DÉVERROUILLÉ · {count} COMPTE{plural} TROUVÉ{plural}',
  }), 'DÉVERROUILLÉ · 1 COMPTE TROUVÉ');
  assert.equal(translateMessage('Pending {count}', {}, { count: 3 }), 'Pending 3');
});

test('localization preserves opaque dApp messages and tracks application-updated labels', async () => {
  const descriptors = new Map(['Node', 'NodeFilter', 'MutationObserver', 'fetch'].map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  const attrs = new Map([['aria-label', 'Show password']]);
  const element = {
    nodeType: 1,
    hasAttribute: (name) => attrs.has(name),
    getAttribute: (name) => attrs.get(name),
    setAttribute: (name, value) => attrs.set(name, value),
    closest: () => null,
  };
  const text = { nodeType: 3, nodeValue: 'Show password', parentElement: element };
  const opaque = { nodeType: 1, closest() { return this; } };
  const protectedText = { nodeType: 3, nodeValue: 'Welcome', parentElement: opaque };
  const root = { nodeType: 1, lang: '', closest: () => null };
  const walk = [element, text, opaque, protectedText];
  let observerCallback;
  const document = {
    nodeType: 9,
    documentElement: root,
    createTreeWalker: () => {
      let index = 0;
      return { currentNode: null, nextNode() { if (index >= walk.length) return false; this.currentNode = walk[index++]; return true; } };
    },
  };
  try {
    globalThis.Node = { TEXT_NODE: 3, ELEMENT_NODE: 1, DOCUMENT_NODE: 9 };
    globalThis.NodeFilter = { SHOW_ELEMENT: 1, SHOW_TEXT: 4 };
    globalThis.MutationObserver = class { constructor(callback) { observerCallback = callback; } observe() {} disconnect() {} };
    globalThis.fetch = async (url) => {
      const locale = String(url).match(/language\/(.+)\.json/)?.[1];
      const catalogs = {
        en: {},
        fr: { 'Show password': 'Afficher le mot de passe', 'Hide password': 'Masquer le mot de passe', Welcome: 'Bienvenue' },
        ja: { 'Show password': 'パスワードを表示', 'Hide password': 'パスワードを隠す', Welcome: 'ようこそ' },
      };
      return { ok: true, json: async () => catalogs[locale] };
    };
    const localization = await initializeLocalization({
      document,
      storage: { get: async () => ({ [LANGUAGE_KEY]: 'en' }), set: async () => {} },
      runtime: { getURL: (path) => path },
    });
    await localization.setLocale('fr');
    assert.equal(text.nodeValue, 'Afficher le mot de passe');
    assert.equal(attrs.get('aria-label'), 'Afficher le mot de passe');
    assert.equal(protectedText.nodeValue, 'Welcome');

    text.nodeValue = 'Hide password';
    attrs.set('aria-label', 'Hide password');
    observerCallback([{ type: 'characterData', target: text }, { type: 'attributes', target: element }]);
    assert.equal(text.nodeValue, 'Masquer le mot de passe');
    assert.equal(attrs.get('aria-label'), 'Masquer le mot de passe');

    await localization.setLocale('ja');
    assert.equal(text.nodeValue, 'パスワードを隠す');
    assert.equal(attrs.get('aria-label'), 'パスワードを隠す');
    assert.equal(protectedText.nodeValue, 'Welcome');
  } finally {
    for (const [key, descriptor] of descriptors) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
});

test('language buttons stay keyboard reachable and locale changes refresh history', async () => {
  const popup = await readFile(new URL('../popup.js', import.meta.url), 'utf8');
  assert.match(popup, /option\.tabIndex = 0/);
  assert.match(popup, /const changed = await localization\.setLocale\(option\.dataset\.locale\);[\s\S]*renderHistory\(\)/);
  const localization = await readFile(new URL('../src/localization.js', import.meta.url), 'utf8');
  assert.match(localization, /localeCommitQueue/);
  assert.match(localization, /request !== localeRequestSequence/);
  assert.match(localization, /type: 'pqsb:set-language'/);
  assert.match(localization, /type: 'pqsb:restore-language-if-current'/);
  const worker = await readFile(new URL('../src/worker.js', import.meta.url), 'utf8');
  assert.match(worker, /localePreferenceCoordinator\.commit\(message\.locale\)/);
  assert.match(worker, /localePreferenceCoordinator\.restoreIfCurrent\(message\.expectedLocale, message\.restoreLocale, message\.expectedCommitId\)/);
  assert.match(popup, /groups\.setAttribute\('data-no-localize', ''\)/);
  assert.match(popup, /recipientAddress\.setAttribute\('data-no-localize', ''\)/);
});

test('a slower earlier locale load cannot overwrite the latest language selection', async () => {
  const descriptors = new Map(['Node', 'NodeFilter', 'MutationObserver', 'fetch'].map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  const root = { nodeType: 1, lang: '', closest: () => null };
  const document = { nodeType: 9, documentElement: root, createTreeWalker: () => ({ nextNode: () => false }) };
  const pending = new Map();
  const writes = [];
  try {
    globalThis.Node = { TEXT_NODE: 3, ELEMENT_NODE: 1, DOCUMENT_NODE: 9 };
    globalThis.NodeFilter = { SHOW_ELEMENT: 1, SHOW_TEXT: 4 };
    globalThis.MutationObserver = class { observe() {} disconnect() {} };
    globalThis.fetch = async (url) => {
      const locale = String(url).match(/language\/(.+)\.json/)?.[1];
      if (locale === 'en') return { ok: true, json: async () => ({}) };
      return new Promise((resolve) => pending.set(locale, () => resolve({ ok: true, json: async () => ({ locale }) })));
    };
    const localization = await initializeLocalization({
      document,
      storage: { get: async () => ({ [LANGUAGE_KEY]: 'en' }), set: async (value) => { writes.push(value[LANGUAGE_KEY]); } },
      runtime: { getURL: (path) => path },
    });
    const french = localization.setLocale('fr');
    const japanese = localization.setLocale('ja');
    pending.get('ja')();
    assert.equal(await japanese, true);
    pending.get('fr')();
    assert.equal(await french, false);
    assert.equal(localization.locale(), 'ja');
    assert.deepEqual(writes, ['ja']);
  } finally {
    for (const [key, descriptor] of descriptors) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
});

test('a failed newer locale load rolls back an older in-flight storage write', async () => {
  const descriptors = new Map(['Node', 'NodeFilter', 'MutationObserver', 'fetch'].map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  const root = { nodeType: 1, lang: '', closest: () => null };
  const document = { nodeType: 9, documentElement: root, createTreeWalker: () => ({ nextNode: () => false }) };
  const writes = [];
  let storedLocale = 'en';
  let releaseFrench;
  try {
    globalThis.Node = { TEXT_NODE: 3, ELEMENT_NODE: 1, DOCUMENT_NODE: 9 };
    globalThis.NodeFilter = { SHOW_ELEMENT: 1, SHOW_TEXT: 4 };
    globalThis.MutationObserver = class { observe() {} disconnect() {} };
    globalThis.fetch = async (url) => {
      const locale = String(url).match(/language\/(.+)\.json/)?.[1];
      if (locale === 'en' || locale === 'fr') return { ok: true, json: async () => ({ locale }) };
      throw new Error('Japanese catalog unavailable');
    };
    const localization = await initializeLocalization({
      document,
      storage: {
        get: async () => ({ [LANGUAGE_KEY]: storedLocale }),
        set: async (value) => {
          const locale = value[LANGUAGE_KEY];
          writes.push(locale);
          if (locale === 'fr') await new Promise((resolve) => { releaseFrench = resolve; });
          storedLocale = locale;
        },
      },
      runtime: { getURL: (path) => path },
    });
    const french = localization.setLocale('fr');
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(typeof releaseFrench, 'function');
    const japanese = localization.setLocale('ja').catch((error) => error);
    await new Promise((resolve) => setImmediate(resolve));
    releaseFrench();
    assert.equal(await french, false);
    assert.match((await japanese).message, /Japanese catalog unavailable/);
    assert.deepEqual(writes, ['fr', 'en']);
    assert.equal(localization.locale(), 'en');
  } finally {
    for (const [key, descriptor] of descriptors) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
});

test('a failed locale load in another surface preserves the newer shared preference', async () => {
  const descriptors = new Map(['Node', 'NodeFilter', 'MutationObserver', 'fetch'].map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  const makeDocument = () => {
    const root = { nodeType: 1, lang: '', closest: () => null };
    return { nodeType: 9, documentElement: root, createTreeWalker: () => ({ nextNode: () => false }) };
  };
  let storedLocale = 'en';
  try {
    globalThis.Node = { TEXT_NODE: 3, ELEMENT_NODE: 1, DOCUMENT_NODE: 9 };
    globalThis.NodeFilter = { SHOW_ELEMENT: 1, SHOW_TEXT: 4 };
    globalThis.MutationObserver = class { observe() {} disconnect() {} };
    globalThis.fetch = async (url) => {
      const locale = String(url).match(/language\/(.+)\.json/)?.[1];
      if (locale === 'ja') throw new Error('Japanese catalog unavailable');
      return { ok: true, json: async () => ({ locale }) };
    };
    const storage = {
      get: async () => ({ [LANGUAGE_KEY]: storedLocale }),
      set: async (value) => { storedLocale = value[LANGUAGE_KEY]; },
    };
    const first = await initializeLocalization({ document: makeDocument(), storage, runtime: { getURL: (path) => path } });
    const secondModule = await import('../src/localization.js?other-wallet-surface');
    const second = await secondModule.initializeLocalization({ document: makeDocument(), storage, runtime: { getURL: (path) => path } });

    assert.equal(await first.setLocale('fr'), true);
    assert.equal(storedLocale, 'fr');
    await assert.rejects(second.setLocale('ja'), /Japanese catalog unavailable/);
    assert.equal(second.locale(), 'en');
    assert.equal(storedLocale, 'fr');
  } finally {
    for (const [key, descriptor] of descriptors) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
});

test('message-backed superseded locale writes retain rollback ownership without direct storage', async () => {
  const descriptors = new Map(['Node', 'NodeFilter', 'MutationObserver', 'fetch'].map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  const root = { nodeType: 1, lang: '', closest: () => null };
  const document = { nodeType: 9, documentElement: root, createTreeWalker: () => ({ nextNode: () => false }) };
  const stored = { [LANGUAGE_PREFERENCE_KEY]: 'en' };
  let markFrenchWriteStarted;
  let releaseFrenchWrite;
  const frenchWriteStarted = new Promise((resolve) => { markFrenchWriteStarted = resolve; });
  const frenchWriteGate = new Promise((resolve) => { releaseFrenchWrite = resolve; });
  const storage = {
    get: async () => ({ ...stored }),
    set: async (value) => {
      const locale = value[LANGUAGE_PREFERENCE_KEY];
      if (locale === 'fr') {
        markFrenchWriteStarted();
        await frenchWriteGate;
      }
      Object.assign(stored, value);
    },
  };
  const coordinator = createLocalePreferenceCoordinator(storage);
  const messages = [];
  const runtime = {
    getURL: (path) => path,
    async sendMessage(message) {
      messages.push(message);
      if (message.type === 'pqsb:set-language') return { ok: true, ...(await coordinator.commit(message.locale)) };
      if (message.type === 'pqsb:restore-language-if-current') {
        return { ok: true, ...(await coordinator.restoreIfCurrent(message.expectedLocale, message.restoreLocale, message.expectedCommitId)) };
      }
      return { ok: false, error: 'Unexpected localization message.' };
    },
  };
  try {
    globalThis.Node = { TEXT_NODE: 3, ELEMENT_NODE: 1, DOCUMENT_NODE: 9 };
    globalThis.NodeFilter = { SHOW_ELEMENT: 1, SHOW_TEXT: 4 };
    globalThis.MutationObserver = class { observe() {} disconnect() {} };
    globalThis.fetch = async (url) => {
      const locale = String(url).match(/language\/(.+)\.json/)?.[1];
      if (locale === 'ja') throw new Error('Japanese catalog unavailable');
      return { ok: true, json: async () => ({ locale }) };
    };
    const isolatedLocalization = await import('../src/localization.js?message-backed-rollback');
    const localization = await isolatedLocalization.initializeLocalization({ document, runtime });
    const french = localization.setLocale('fr');
    await frenchWriteStarted;
    const japanese = localization.setLocale('ja').catch((error) => error);
    releaseFrenchWrite();

    assert.equal(await french, false);
    assert.match((await japanese).message, /Japanese catalog unavailable/);
    assert.equal(stored[LANGUAGE_PREFERENCE_KEY], 'en');
    assert.equal(typeof stored[LANGUAGE_PREFERENCE_COMMIT_KEY], 'string');
    assert.equal(messages[0].type, 'pqsb:set-language');
    assert.equal(messages[1].type, 'pqsb:restore-language-if-current');
    assert.equal(typeof messages[1].expectedCommitId, 'string');
  } finally {
    for (const [key, descriptor] of descriptors) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
});

test('a failed newer locale save rolls back an earlier superseded write', async () => {
  const descriptors = new Map(['Node', 'NodeFilter', 'MutationObserver', 'fetch'].map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  const root = { nodeType: 1, lang: '', closest: () => null };
  const document = { nodeType: 9, documentElement: root, createTreeWalker: () => ({ nextNode: () => false }) };
  const stored = { [LANGUAGE_PREFERENCE_KEY]: 'en' };
  let markFrenchWriteStarted;
  let releaseFrenchWrite;
  const frenchWriteStarted = new Promise((resolve) => { markFrenchWriteStarted = resolve; });
  const frenchWriteGate = new Promise((resolve) => { releaseFrenchWrite = resolve; });
  const storage = {
    get: async () => ({ ...stored }),
    set: async (value) => {
      const locale = value[LANGUAGE_PREFERENCE_KEY];
      if (locale === 'fr') {
        markFrenchWriteStarted();
        await frenchWriteGate;
      }
      if (locale === 'ja') throw new Error('Japanese preference could not be saved');
      Object.assign(stored, value);
    },
  };
  const coordinator = createLocalePreferenceCoordinator(storage);
  const messages = [];
  const runtime = {
    getURL: (path) => path,
    async sendMessage(message) {
      messages.push(message);
      if (message.type === 'pqsb:set-language') return { ok: true, ...(await coordinator.commit(message.locale)) };
      if (message.type === 'pqsb:restore-language-if-current') {
        return { ok: true, ...(await coordinator.restoreIfCurrent(message.expectedLocale, message.restoreLocale, message.expectedCommitId)) };
      }
      return { ok: false, error: 'Unexpected localization message.' };
    },
  };
  try {
    globalThis.Node = { TEXT_NODE: 3, ELEMENT_NODE: 1, DOCUMENT_NODE: 9 };
    globalThis.NodeFilter = { SHOW_ELEMENT: 1, SHOW_TEXT: 4 };
    globalThis.MutationObserver = class { observe() {} disconnect() {} };
    globalThis.fetch = async () => ({ ok: true, json: async () => ({}) });
    const isolatedLocalization = await import('../src/localization.js?failed-message-backed-save');
    const localization = await isolatedLocalization.initializeLocalization({ document, runtime });
    const french = localization.setLocale('fr');
    await frenchWriteStarted;
    const japanese = localization.setLocale('ja');
    releaseFrenchWrite();

    assert.equal(await french, false);
    await assert.rejects(japanese, /Japanese preference could not be saved/);
    assert.equal(stored[LANGUAGE_PREFERENCE_KEY], 'en');
    assert.equal(typeof stored[LANGUAGE_PREFERENCE_COMMIT_KEY], 'string');
    assert.deepEqual(messages.map(({ type }) => type), [
      'pqsb:set-language',
      'pqsb:set-language',
      'pqsb:restore-language-if-current',
    ]);
  } finally {
    for (const [key, descriptor] of descriptors) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
});

test('settings includes a persisted-language picker for every supported locale', async () => {
  const html = await readFile(new URL('../popup.html', import.meta.url), 'utf8');
  const css = await readFile(new URL('../popup.css', import.meta.url), 'utf8');
  const popup = await readFile(new URL('../popup.js', import.meta.url), 'utf8');
  for (const locale of SUPPORTED_LOCALES) assert.match(html, new RegExp(`data-locale="${locale}"`));
  assert.match(html, /id="drawer-open-language"/);
  assert.match(html, /id="language-sheet"/);
  assert.match(css, /\.drawer-card\.drawer-language-card\s*\{\s*padding:\s*2px 16px\s*\}/);
  assert.match(css, /\.drawer-language-card>\.drawer-language-row\s*\{\s*height:\s*56px;\s*min-height:\s*56px\s*\}/);
  assert.ok(css.indexOf('.drawer-card.drawer-language-card') > css.indexOf('.drawer-card{padding:16px;'));
  assert.ok(css.indexOf('.drawer-language-card>.drawer-language-row') > css.indexOf('.drawer-row{height:48px;'));
  assert.match(css, /\.drawer-settings-scroll \.drawer-row,\.drawer-settings-scroll \.drawer-row strong\s*\{font-size:15px\}/);
  assert.match(css, /\.drawer-settings-scroll\s*\{flex:1 1 auto;min-height:0;gap:0;overflow-y:auto;overscroll-behavior:contain\}/);
  assert.match(popup, /if \(page === 'settings'\) \{\s*renderLanguageOptions\(\);/);
});

test('fingerprint setting description wraps before the fixed-width toggle', async () => {
  const css = await readFile(new URL('../popup.css', import.meta.url), 'utf8');
  assert.match(css, /\.drawer-fingerprint-copy\s*\{[^}]*min-width:\s*0;[^}]*flex:\s*1/);
  assert.match(css, /\.drawer-fingerprint-copy small\s*\{[^}]*white-space:\s*normal;[^}]*overflow-wrap:\s*anywhere/);
  assert.match(css, /\.drawer-switch\s*\{[^}]*width:\s*44px;[^}]*flex:\s*none/);
});

test('security level and diagnostics settings have aligned 20px icons', async () => {
  const html = await readFile(new URL('../popup.html', import.meta.url), 'utf8');
  const css = await readFile(new URL('../popup.css', import.meta.url), 'utf8');
  assert.match(html, /id="drawer-open-level-options"[^>]*><svg class="drawer-level-icon"/);
  assert.match(html, /class="drawer-diagnostics-row">\s*<svg class="drawer-diagnostics-icon"/);
  assert.match(css, /\.drawer-level-summary>\.drawer-level-icon\{width:20px;height:20px;flex:none/);
  assert.match(css, /\.drawer-diagnostics-icon\{width:20px;height:20px;flex:none/);
});

test('release packaging keeps the language folder in runtime builds', async () => {
  const script = await readFile(new URL('../scripts/package-release.mjs', import.meta.url), 'utf8');
  assert.match(script, /function isStoreRuntimeFile\(relative\)/);
  assert.doesNotMatch(script, /excludedDirectory\s*=\s*\[[^\]]*['"]language['"]/);
});

test('initial localization translates placeholders and labels on nested static inputs', async () => {
  const descriptors = new Map(['Node', 'NodeFilter', 'MutationObserver', 'fetch'].map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  const input = (attributes) => {
    const values = new Map(Object.entries(attributes));
    return {
      nodeType: 1,
      children: [],
      hasAttribute: (name) => values.has(name),
      getAttribute: (name) => values.get(name) ?? null,
      setAttribute: (name, value) => values.set(name, value),
    };
  };
  const passwordInputs = [
    input({ placeholder: 'Current password', 'aria-label': 'Current password' }),
    input({ placeholder: 'New password (8+ characters)', 'aria-label': 'New password' }),
    input({ placeholder: 'Confirm new password', 'aria-label': 'Confirm new password' }),
  ];
  const root = input({ lang: 'en' });
  root.children = passwordInputs;
  const walk = [root, ...passwordInputs];
  const document = {
    nodeType: 9,
    documentElement: root,
    createTreeWalker: (_root, filter) => {
      let index = 0;
      return {
        currentNode: null,
        nextNode() {
          while (index < walk.length) {
            const node = walk[index++];
            if (filter & 1) { this.currentNode = node; return true; }
          }
          return false;
        },
      };
    },
  };
  try {
    globalThis.Node = { TEXT_NODE: 3, ELEMENT_NODE: 1, DOCUMENT_NODE: 9 };
    globalThis.NodeFilter = { SHOW_ELEMENT: 1, SHOW_TEXT: 4 };
    globalThis.MutationObserver = class { observe() {} disconnect() {} };
    globalThis.fetch = async () => ({ ok: true, json: async () => readLocale('ru') });
    await initializeLocalization({
      document,
      storage: { get: async () => ({ [LANGUAGE_KEY]: 'ru' }) },
      runtime: { getURL: (path) => path },
    });
    assert.equal(passwordInputs[0].getAttribute('placeholder'), 'Текущий пароль');
    assert.equal(passwordInputs[1].getAttribute('placeholder'), 'Новый пароль (не менее 8 символов)');
    assert.equal(passwordInputs[1].getAttribute('aria-label'), 'Новый пароль');
    assert.equal(passwordInputs[2].getAttribute('placeholder'), 'Подтвердите новый пароль');
  } finally {
    for (const [key, descriptor] of descriptors) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
});
