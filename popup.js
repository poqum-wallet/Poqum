import { isValidSegwitAddress } from './src/bitcoin-address.js';
import { applyUnsavedConfirmations, confirmationKey, createHistoryObservationScopes, inferSelfTransferAmount, mergeHistoryFee, mergeHistoryPreservingConfirmation, reconcileStoredConfirmations, recordConfirmationObservation, recordHistoryListObservation, recheckHistoryConfirmations, selectHistoryObservation } from './src/history-merge.js';
import { isSupportedDappUrl } from './src/dapp-origin.js';
import { maximumRecipientSats } from './src/send-amount.js';
import { isReusableReceiveVault, supportsMultiVaultSpend } from './src/pqsb-spend-compatibility.js';
import { formatHiddenHistoryAmount, formatSignedHistoryAmount } from './src/history-amount.js';
import { enableBiometricUnlock, getBiometricPassphrase, hasBiometricUnlock } from './src/biometric-unlock.js';
import { isMainScrollAtTop } from './src/home-history-scroll.js';
import { observeBalanceCardForRefreshPosition } from './src/home-refresh-position.js';
import { initializeLocalization } from './src/localization.js';
import { FIAT_CURRENCY_KEY, currencyGroups, formatFiatAmount, formatFiatSats, freshFiatPrice, isFiatCurrency } from './src/fiat-currency.js';
import { inertCurrencyBackground, moveCurrencyRadioFocus } from './src/currency-picker.js';
import { createFiatPriceCache, FIAT_PRICE_CACHE_KEY, FIAT_PRICE_TTL_MS } from './src/fiat-price-cache.js';

const localization = await initializeLocalization();

const popupQuery = new URLSearchParams(location.search);
const fingerprintFlow = popupQuery.get('fingerprint-flow');
const DIAGNOSTICS_KEY = 'pq-wallet-diagnostics-enabled';
const DIAGNOSTICS_NOTICE_KEY = 'pq-wallet-diagnostics-first-open-notice-shown';
const firefoxDataPermissionSupported = typeof globalThis.browser?.runtime?.getBrowserInfo === 'function';
let sentryUiModulePromise = null;
async function getSentryUiModule() {
  sentryUiModulePromise ||= import('./sentry-ui.js');
  return sentryUiModulePromise;
}
async function initializeSentryUi() {
  const stored = await chrome.storage.local.get(DIAGNOSTICS_KEY);
  if (stored[DIAGNOSTICS_KEY] === false) return false;
  if (firefoxDataPermissionSupported) {
    const permissions = await browser.permissions.getAll();
    if (!permissions.data_collection?.includes('technicalAndInteraction')) return false;
  }
  return (await getSentryUiModule()).initializeSentryUi();
}
async function stopSentryUi() {
  if (sentryUiModulePromise) await (await sentryUiModulePromise).stopSentryUi();
}
void initializeSentryUi().catch(() => {});
chrome.storage.onChanged?.addListener((changes, areaName) => {
  if (areaName !== 'local' || !changes[DIAGNOSTICS_KEY]) return;
  const action = changes[DIAGNOSTICS_KEY].newValue === true ? initializeSentryUi : stopSentryUi;
  void action().catch(() => {});
  void loadDrawerDiagnostics().catch(() => {});
});
const isFirefoxActionPopup = Boolean(globalThis.browser?.sidebarAction)
  && !popupQuery.has('fullscreen') && popupQuery.get('surface') !== 'sidepanel';
if (popupQuery.has('fullscreen')) document.body.classList.add('tabbed');

function openPersistentFingerprintPage(flow) {
  const target = new URL(chrome.runtime.getURL('popup.html'));
  target.searchParams.set('fullscreen', '1');
  target.searchParams.set('fingerprint-flow', flow);
  return chrome.tabs.create({ url: target.href });
}

async function injectDappProviderForActiveTab() {
  if (!chrome.scripting?.executeScript || !chrome.tabs?.query) {
    console.warn('[Poqum] dApp provider injection is unavailable: the scripting API is missing.');
    return;
  }
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!Number.isInteger(tab?.id)) throw new Error('No active browser tab was found.');
    if (!isSupportedDappUrl(tab.url || '')) return;
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['src/dapp-content.js'] });
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, world: 'MAIN', files: ['src/dapp-provider.js'] });
    const [check] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      world: 'MAIN',
      func: () => Boolean(window.poqum?.isPoqum || window.unisat?.isPoqum),
    });
    if (!check?.result) throw new Error('The provider script ran, but no Poqum provider was exposed to the page.');
  } catch (error) {
    // The browser grants activeTab only after the user opens the extension on a web page.
    // Restricted browser pages and tabs without that grant cannot be injected into.
    console.warn('[Poqum] Could not inject the dApp provider into the active tab.', error);
  }
}

injectDappProviderForActiveTab();

const NETWORK_KEY = 'pq-wallet-active-network-v1';
const DAPP_CONNECTIONS_KEY = 'pq-wallet-active-dapp-connections-v1';
const DAPP_PENDING_KEY = 'pq-wallet-pending-dapp-requests-v1';
const LEVEL_KEY = 'pq-wallet-default-pqsb-level-v1';
const BALANCE_UNIT_KEY = 'pq-wallet-balance-unit-sats-v1';
const HISTORY_KEY = 'pq-wallet-transaction-history-v1';
const SNAPSHOT_KEY = 'pq-wallet-network-snapshots-v1';
const BALANCE_PROVIDER_PREFERENCE_KEY = 'pq-wallet-balance-provider-preference-v1';
const BTC_PRICE_CACHE_TTL_MS = FIAT_PRICE_TTL_MS;
const SUPPORTED_LEVELS = [64, 72, 80, 87, 88, 95];
const explorerBases = {
  mainnet: 'https://mempool.space/address/',
  testnet4: 'https://mempool.space/testnet4/address/',
};
const explorerTxBases = {
  mainnet: 'https://mempool.space/tx/',
  testnet4: 'https://mempool.space/testnet4/tx/',
};
const apiBases = {
  mainnet: 'https://mempool.space/api',
  testnet4: 'https://mempool.space/testnet4/api',
};
const esploraApiBases = {
  mainnet: 'https://blockstream.info/api',
  testnet4: 'https://blockstream.info/testnet4/api',
};
const balanceProviderBases = [apiBases, esploraApiBases];
const balanceProviderNames = ['Mempool.space', 'Blockstream Esplora'];
const networkNames = { mainnet: 'Bitcoin Mainnet', testnet4: 'Testnet 4' };
const byId = (id) => document.getElementById(id);
byId('help-about-version').textContent = `Version ${chrome.runtime.getManifest().version}`;
const homeRefreshPositionObserver = observeBalanceCardForRefreshPosition(
  byId('balance-card'),
  [byId('home-refresh-peek'), byId('home-refresh-retry')],
);
const setDisabled = (id, disabled) => {
  const element = byId(id);
  if (element) element.disabled = disabled;
};
const sats = (value) => `${Number(value || 0).toLocaleString()} sats`;
let activeNetworkId = 'testnet4';
let allLocks = [];
let currentLocks = [];
let currentSpend = null;
let defaultLevel = 72;
let activity = [];
const historyConfirmationChecks = new Map();
const unsavedConfirmations = new Map();
const confirmationObservations = new Map();
const historyObservationScopes = createHistoryObservationScopes(confirmationObservations, unsavedConfirmations, async (networkId) => {
  const stored = await chrome.storage.local.get([HISTORY_KEY, SNAPSHOT_KEY]);
  return stored[HISTORY_KEY]?.[networkId] ?? stored[SNAPSHOT_KEY]?.[networkId]?.history ?? [];
});
let networkSnapshots = {};
let walletDataEpoch = null;
let storageWriteQueue = Promise.resolve();
let networkSnapshotRevision = 0;
let historyStorageRevision = 0;
let balanceHidden = false;
let balanceInSats = false;
let sendStage = 'recipient';
let recipientMode = 'entry';
let recipientEditing = false;
let applyingQrResult = false;
let pendingQrAmountSats = null;
let qrCameraStream = null;
let qrScanSession = 0;
let qrScanFrameId = 0;
let qrScanMessageTimer = null;
let qrCameraResumePromise = null;
let sendFeeEstimateSats = 1_100;
let sendFeeRate = 1;
let sendFeeRates = null;
let sendFeeChoice = 'normal';
let customSendFeeRate = 1;
let sendFeeEstimateReady = false;
let sendRecoveryAvailable = false;
let sendFeeEstimateRequestId = 0;
let receiveCopyResetTimer = null;
let refreshGeneration = 0;
const historyRefreshRequests = new Map();
let refreshIndicatorGeneration = 0;
let refreshIndicatorRequestGeneration = 0;
let btcUsdPrice = 0;
let selectedCurrency = 'USD';
const fiatPrices = new Map();
let fiatLoadingCode = 'USD';
const fiatPriceCache = createFiatPriceCache({ storage: chrome.storage.local });
let fiatExpiryTimer = null;
let restoreCurrencyBackground = null;
let currencyDraft = null;
let bitcoinPriceRequest = null;
let connectedDappTabId = null;
let connectedDappConnectionId = null;
let connectedDappHostname = null;
let connectedDappBadgeGeneration = 0;
let dappPaymentRequestId = new URLSearchParams(location.search).get('surface') === 'dapp-payment'
  ? new URLSearchParams(location.search).get('request') : null;
let dappPaymentDetails = null;
let activeTransactionDetails = null;
let transactionSheetAnimation = null;
let transactionDetailsClosing = false;
let onboardingMnemonic = '';

function showView(view) {
  byId('security-view').hidden = true;
  for (const id of ['home-view', 'receive-view', 'send-view']) byId(id).hidden = id !== `${view}-view`;
  byId(`${view}-view`).scrollTop = 0;
  if (view === 'home' && activeNetworkId === 'mainnet'
    && !freshFiatPrice(fiatPrices.get('USD'), BTC_PRICE_CACHE_TTL_MS)) {
    void refreshBitcoinPrice();
  }
}

let activeUnlockReveal = null;
function cancelUnlockReveal() {
  if (!activeUnlockReveal) return;
  const reveal = activeUnlockReveal;
  activeUnlockReveal = null;
  reveal.animations.forEach((animation) => animation.cancel());
  document.body.classList.remove('unlock-transition-running');
  byId('home-view').style.opacity = '';
  byId('security-view').style.opacity = '';
  byId('unlock-reveal-pulse').hidden = true;
}

async function revealUnlockedHome(origin) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    showView('home');
    return true;
  }

  cancelUnlockReveal();
  const body = document.body;
  const security = byId('security-view');
  const home = byId('home-view');
  const pulse = byId('unlock-reveal-pulse');
  const bodyRect = body.getBoundingClientRect();
  const originRect = (origin || byId('unlock-wallet')).getBoundingClientRect();
  const x = originRect.left + originRect.width / 2 - bodyRect.left;
  const y = originRect.top + originRect.height / 2 - bodyRect.top;
  const radius = Math.ceil(Math.hypot(Math.max(x, bodyRect.width - x), Math.max(y, bodyRect.height - y)));
  const animations = [];

  security.hidden = false;
  home.hidden = false;
  for (const id of ['receive-view', 'send-view']) byId(id).hidden = true;
  home.scrollTop = 0;
  body.classList.add('unlock-transition-running');
  pulse.hidden = false;
  pulse.style.left = `${x - 20}px`;
  pulse.style.top = `${y - 20}px`;

  animations.push(home.animate([
    { opacity: 1, clipPath: `circle(0px at ${x}px ${y}px)` },
    { opacity: 1, clipPath: `circle(${radius}px at ${x}px ${y}px)` },
  ], { duration: 950, easing: 'cubic-bezier(.65,0,.2,1)', fill: 'both' }));
  const pulseAnimation = pulse.animate([
    { transform: 'scale(0)', opacity: 1 },
    { transform: 'scale(40)', opacity: 0 },
  ], { duration: 950, easing: 'cubic-bezier(.65,0,.2,1)', fill: 'both' });
  animations.push(pulseAnimation);
  animations.push(security.animate([
    { transform: 'scale(1)', opacity: 1 },
    { transform: 'scale(.94)', opacity: 0 },
  ], { duration: 900, easing: 'cubic-bezier(.65,0,.2,1)', fill: 'both' }));
  for (const [index, selector] of ['.topbar', '.balance-card', '.history-section'].entries()) {
    const element = home.querySelector(selector);
    if (!element) continue;
    animations.push(element.animate([
      { transform: 'translateY(28px)', opacity: 0 },
      { transform: 'translateY(0)', opacity: 1 },
    ], { duration: 600, delay: 380 + index * 90, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'both' }));
  }

  const reveal = { animations };
  activeUnlockReveal = reveal;
  await Promise.all(animations.map((animation) => animation.finished.catch(() => {})));
  if (activeUnlockReveal !== reveal) return false;
  security.hidden = true;
  security.style.opacity = '';
  body.classList.remove('unlock-transition-running');
  pulse.hidden = true;
  pulse.style.left = '';
  pulse.style.top = '';
  animations.forEach((animation) => animation.cancel());
  activeUnlockReveal = null;
  return true;
}

let fingerprintUnlockAvailable = false;
let unlockPasswordNotice = '';
let fingerprintLoginBusy = false;
let fingerprintLoginGeneration = 0;
let passwordUnlockGeneration = 0;
function renderUnlockDescription() {
  const description = byId('unlock-description');
  description.textContent = unlockPasswordNotice || localization.t(fingerprintUnlockAvailable
    ? 'Use your fingerprint or password.'
    : 'Enter your password to unlock.');
  description.classList.toggle('is-error', Boolean(unlockPasswordNotice));
}

function showSecurity(mode) {
  if (mode === 'unlock') {
    cancelUnlockReveal();
    passwordUnlockGeneration += 1;
  }
  byId('security-view').hidden = false;
  byId('security-loading').hidden = true;
  byId('password-setup').hidden = mode !== 'setup';
  byId('seed-setup').hidden = mode !== 'seed';
  byId('password-unlock').hidden = mode !== 'unlock';
  byId('password-success').hidden = mode !== 'success';
  for (const id of ['home-view', 'receive-view', 'send-view']) byId(id).hidden = true;
  if (mode === 'unlock') {
    const unlockButton = byId('unlock-wallet');
    unlockButton.disabled = false;
    unlockButton.classList.remove('is-loading');
    unlockButton.querySelector('span').textContent = 'Unlock wallet';
    byId('unlock-password').value = '';
    fingerprintLoginGeneration += 1;
    fingerprintLoginBusy = false;
    fingerprintUnlockAvailable = false;
    unlockPasswordNotice = '';
    renderUnlockDescription();
    byId('fingerprint-login-status').textContent = '';
    byId('fingerprint-login-status').dataset.state = 'idle';
    byId('fingerprint-login-status').hidden = true;
    byId('unlock-fingerprint').dataset.state = 'idle';
    byId('unlock-fingerprint').disabled = false;
    byId('unlock-fingerprint').hidden = true;
    byId('unlock-fingerprint').innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 10a2 2 0 0 0-2 2c0 1.02-.1 2.51-.26 4 M14 13.12c0 2.38 0 6.38-1 8.88 M17.29 21.02c.12-.6.43-2.3.5-3.02 M2 12a10 10 0 0 1 18-6 M21.8 16c.2-2 .131-5.354 0-6 M5 19.5C5.5 18 6 15 6 12a6 6 0 0 1 .34-2 M8.65 22c.21-.66.45-1.32.57-2 M9 6.8a6 6 0 0 1 9 5.2v2"/></svg>';
    void hasBiometricUnlock().then((enabled) => {
      fingerprintUnlockAvailable = enabled;
      byId('unlock-fingerprint').hidden = !enabled;
      renderUnlockDescription();
      if (enabled && fingerprintFlow === 'unlock') {
        const status = byId('fingerprint-login-status');
        status.textContent = 'Click fingerprint to continue in this tab.';
        status.hidden = false;
        byId('unlock-fingerprint').focus();
      }
    }).catch(() => {
      fingerprintUnlockAvailable = false;
      byId('unlock-fingerprint').hidden = true;
      renderUnlockDescription();
    });
    const video = byId('unlock-logo-video');
    video.pause();
    try { video.currentTime = 0; } catch {}
    requestAnimationFrame(() => {
      if (!byId('password-unlock').hidden) video.play().catch(() => {});
    });
  }
}

function sendMessage(message) { return chrome.runtime.sendMessage(message); }
async function beginHistoryObservation(walletEpoch = walletDataEpoch) {
  if (typeof walletEpoch !== 'string') throw new Error('Wallet data is not ready. Reload Poqum and try again.');
  const result = await sendMessage({ type: 'pqsb:begin-history-observation', walletDataEpoch: walletEpoch });
  if (!result?.ok || !Number.isSafeInteger(result.revision) || result.walletDataEpoch !== walletEpoch) {
    throw new Error(result?.error || 'Could not start history observation.');
  }
  return result.revision;
}

async function writeHistoryUpdate(networkId, update, { onRevalidationCandidates, walletEpoch = walletDataEpoch } = {}) {
  if (typeof walletEpoch !== 'string') throw new Error('Wallet data is not ready. Reload Poqum and try again.');
  const stamp = (tx) => {
    const observation = confirmationObservations.get(confirmationKey(networkId, tx.txid));
    if (!observation) return tx;
    return {
      ...tx, confirmed: observation.confirmed !== false, blockHeight: observation.blockHeight,
      blockTime: observation.blockTime, confirmationRevision: observation.observedAt,
    };
  };
  const stamped = update.patch
    ? { patch: { ...update.patch, changes: stamp({ ...update.patch.changes, txid: update.patch.txid }) } }
    : { ...update, entries: (update.entries || []).map(stamp) };
  const result = await sendMessage({ type: 'pqsb:update-history', networkId, ...stamped, walletDataEpoch: walletEpoch });
  if (!result?.ok || !Array.isArray(result.history)) throw new Error(result?.error || 'Could not save transaction history.');
  reconcileStoredConfirmations(result.history, networkId, unsavedConfirmations, confirmationObservations);
  onRevalidationCandidates?.(Array.isArray(result.revalidationCandidates) ? result.revalidationCandidates : []);
  return result.history;
}

function reconcileHistoryStorage(histories) {
  for (const networkId of ['mainnet', 'testnet4']) {
    if (Array.isArray(histories?.[networkId])) {
      reconcileStoredConfirmations(histories[networkId], networkId, unsavedConfirmations, confirmationObservations);
    }
  }
}

chrome.storage.onChanged?.addListener((changes, area) => {
  if (area !== 'local' || !changes[HISTORY_KEY]) return;
  historyStorageRevision++;
  for (const networkId of ['mainnet', 'testnet4']) void historyObservationScopes.invalidate(networkId);
  if (!changes[HISTORY_KEY].newValue) return;
  const histories = changes[HISTORY_KEY].newValue;
  reconcileHistoryStorage(histories);
  if (Array.isArray(histories[activeNetworkId])) {
    activity = applyUnsavedConfirmations(histories[activeNetworkId], activeNetworkId, unsavedConfirmations, confirmationObservations)
      .sort(compareHistoryActivity).slice(0, 10);
    renderHistory();
    if (activeTransactionDetails && (activeTransactionDetails.networkId || activeNetworkId) === activeNetworkId) {
      const current = activity.find((tx) => tx.txid === activeTransactionDetails.txid
        && historyDirection(tx) === historyDirection(activeTransactionDetails));
      if (current) Object.assign(activeTransactionDetails, mergeHistoryFee(activeTransactionDetails, current));
      renderTransactionDetails(activeTransactionDetails);
    }
  }
});

async function sendMessageWithTimeout(message, timeoutMs, timeoutMessage) {
  let timeoutId;
  try {
    return await Promise.race([
      sendMessage(message),
      new Promise((_, reject) => {
        timeoutId = setTimeout(() => reject(new Error(timeoutMessage)), timeoutMs);
      }),
    ]);
  } finally {
    clearTimeout(timeoutId);
  }
}

async function refreshConnectedDappBadge() {
  const generation = ++connectedDappBadgeGeneration;
  const control = byId('dapp-connection-control');
  const badge = byId('dapp-connection-badge');
  if (!control || !badge) return;
  try {
    const [activeTab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    const result = await sendMessage({ type: 'pqsb:get-dapp-connections' });
    if (generation !== connectedDappBadgeGeneration) return;
    const connections = result?.ok && Array.isArray(result.connections) ? result.connections : [];
    const connection = connections.find((item) => item.tabId === activeTab?.id) || connections[0];
    if (!connection) {
      closeDappConnectionMenu();
      control.hidden = true;
      connectedDappTabId = null;
      connectedDappConnectionId = null;
      connectedDappHostname = null;
      return;
    }
    renderDappConnectionBadge(connection.origin, connection.tabId, connection.connectionId);
  } catch {
    if (generation !== connectedDappBadgeGeneration) return;
    closeDappConnectionMenu();
    control.hidden = true;
    connectedDappTabId = null;
    connectedDappConnectionId = null;
    connectedDappHostname = null;
  }
}

function renderDappConnectionBadge(origin, tabId, connectionId) {
  const control = byId('dapp-connection-control');
  const badge = byId('dapp-connection-badge');
  if (!control || !badge) return;
  try {
    const hostname = new URL(origin).hostname.replace(/^www\./i, '');
    if (!hostname) throw new Error('Invalid dApp origin.');
    const nextTabId = Number.isInteger(tabId) ? tabId : null;
    if (connectedDappTabId !== nextTabId || connectedDappHostname !== hostname
      || connectedDappConnectionId !== connectionId) closeDappConnectionMenu();
    byId('dapp-connection-mark').textContent = hostname.charAt(0).toUpperCase();
    byId('dapp-connection-name').textContent = hostname;
    byId('dapp-connection-menu-site').textContent = hostname;
    connectedDappTabId = nextTabId;
    connectedDappConnectionId = typeof connectionId === 'string' ? connectionId : null;
    connectedDappHostname = hostname;
    badge.setAttribute('aria-label', `Connected to ${hostname}`);
    badge.title = `Connected to ${hostname}`;
    control.hidden = false;
  } catch {
    closeDappConnectionMenu();
    control.hidden = true;
    connectedDappTabId = null;
    connectedDappConnectionId = null;
    connectedDappHostname = null;
  }
}

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === 'session' && changes[DAPP_CONNECTIONS_KEY]) void refreshConnectedDappBadge();
});
chrome.tabs.onActivated?.addListener(() => { void refreshConnectedDappBadge(); });
chrome.tabs.onUpdated?.addListener((tabId, changeInfo) => {
  if (changeInfo.status === 'complete' || changeInfo.url) void refreshConnectedDappBadge();
});
chrome.windows?.onFocusChanged?.addListener(() => { void refreshConnectedDappBadge(); });
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) void refreshConnectedDappBadge();
});
byId('dapp-connection-badge').addEventListener('click', () => {
  const menu = byId('dapp-connection-menu');
  const open = menu.hidden;
  menu.hidden = !open;
  byId('dapp-connection-badge').setAttribute('aria-expanded', String(open));
});
document.addEventListener('click', (event) => {
  if (!byId('dapp-connection-control').contains(event.target)) closeDappConnectionMenu();
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') closeDappConnectionMenu();
});
function closeDappConnectionMenu() {
  const menu = byId('dapp-connection-menu');
  menu.hidden = true;
  byId('dapp-connection-badge').setAttribute('aria-expanded', 'false');
}
byId('dapp-disconnect').addEventListener('click', async () => {
  const button = byId('dapp-disconnect');
  button.disabled = true;
  try {
    if (!Number.isInteger(connectedDappTabId) || !connectedDappConnectionId) throw new Error('Refresh the connected site details and try again.');
    const result = await sendMessage({
      type: 'pqsb:dapp-disconnect-from-wallet',
      tabId: connectedDappTabId,
      connectionId: connectedDappConnectionId,
    });
    if (!result?.ok) throw new Error(result?.error || 'Could not disconnect this site.');
    closeDappConnectionMenu();
    await refreshConnectedDappBadge();
  } catch (error) {
    showBalanceStatus(error instanceof Error ? error.message : 'Could not disconnect this site.');
  } finally {
    button.disabled = false;
  }
});
byId('home').addEventListener('scroll', (event) => {
  const progress = Math.min(1, event.currentTarget.scrollTop / 215);
  const card = byId('balance-card');
  card.style.opacity = String(Math.max(0, 1 - 1.4 * progress));
  card.style.transform = `scale(${1 - 0.06 * progress})`;
  const historyTitle = byId('history-title').closest('.section-title');
  historyTitle.classList.toggle('is-pinned', historyTitle.getBoundingClientRect().top <= event.currentTarget.getBoundingClientRect().top + 1);
}, { passive: true });
function parseSats(value) {
  const text = String(value).trim();
  if (!/^\d+$/.test(text)) return null;
  const amount = BigInt(text);
  if (amount <= 0n || amount > 2_100_000_000_000_000n) return null;
  return Number(amount);
}
function parseSendAmount(value) {
  const text = String(value).trim();
  if (balanceInSats) return parseSats(text);
  if (!/^\d+(?:\.\d{0,8})?$/.test(text)) return null;
  const [whole, fraction = ''] = text.split('.');
  const amount = BigInt(whole) * 100_000_000n + BigInt((fraction + '00000000').slice(0, 8));
  if (amount <= 0n || amount > 2_100_000_000_000_000n) return null;
  return Number(amount);
}
function limitBtcAmountPrecision(input) {
  const raw = input.value;
  const cursor = input.selectionStart ?? raw.length;
  const clean = (value) => {
    let result = '';
    let hasDecimal = false;
    let fractionalDigits = 0;
    for (const char of value) {
      if (char >= '0' && char <= '9') {
        if (hasDecimal && fractionalDigits >= 8) continue;
        result += char;
        if (hasDecimal) fractionalDigits += 1;
      } else if (char === '.' && !hasDecimal) {
        result += char;
        hasDecimal = true;
      }
    }
    return result;
  };
  const next = clean(raw);
  if (next === raw) return;
  const nextCursor = clean(raw.slice(0, cursor)).length;
  input.value = next;
  input.setSelectionRange(nextCursor, nextCursor);
}
function formatSendAmount(amountSats) {
  return balanceInSats ? String(Number(amountSats)) : (Number(amountSats) / 100_000_000).toFixed(8);
}
function formatCoinAmount(satoshi) {
  return (Number(satoshi) / 100_000_000).toFixed(8).replace(/(\.\d*?[1-9])0+$/, '$1').replace(/\.0+$/, '');
}
function coinAmount(satoshi, networkId) { return `${formatCoinAmount(satoshi)} ${coinUnit(networkId)}`; }
function setRecipientButtonState(hasAddress) {
  const button = byId('paste-destination');
  button.classList.toggle('is-clear', hasAddress);
  button.setAttribute('aria-label', hasAddress ? 'Clear address' : 'Paste address');
  button.title = hasAddress ? 'Clear address' : 'Paste address';
  button.innerHTML = hasAddress
    ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg><span>Clear</span>'
    : '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="4" width="12" height="16" rx="2"/><path d="M16 4V3a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h2"/></svg><span>Paste</span>';
}
function isRecipientAddressValid(address, networkId = activeNetworkId) {
  return isValidSegwitAddress(address, networkId);
}
function renderRecipientAddressCard(address) {
  const groups = byId('recipient-address-groups');
  groups.setAttribute('data-no-localize', '');
  groups.replaceChildren();
  for (let index = 0; index < address.length; index += 4) {
    const group = document.createElement('span');
    group.textContent = address.slice(index, index + 4);
    if (index === 0) group.classList.add('address-edge');
    if (index + 4 >= address.length) group.classList.add('address-edge');
    groups.append(group);
  }
  byId('recipient-valid-network').textContent = `Valid ${activeNetworkId === 'mainnet' ? 'Mainnet' : 'Testnet 4'} SegWit address`;
}
function renderRecipientEntry() {
  const address = byId('destination').value.trim();
  const valid = isRecipientAddressValid(address);
  const showVerified = valid && !recipientEditing;
  const input = document.querySelector('.send-recipient-input');
  const validation = byId('destination-validation');
  input.hidden = showVerified;
  byId('recipient-valid-card').hidden = !showVerified;
  byId('recipient-warning').hidden = !showVerified;
  byId('one-deposit-note').hidden = showVerified;
  if (showVerified) {
    validation.hidden = true;
    validation.replaceChildren();
    renderRecipientAddressCard(address);
  } else if (address) {
    validation.textContent = valid
      ? `Valid ${activeNetworkId === 'mainnet' ? 'Mainnet' : 'Testnet 4'} SegWit address.`
      : activeNetworkId === 'mainnet'
        ? 'Enter a bc1… SegWit address for Bitcoin Mainnet.'
        : 'Enter a tb1… SegWit address for Testnet 4.';
    validation.className = `address-validation ${valid ? 'valid' : 'invalid'}`;
    validation.hidden = false;
  } else {
    validation.replaceChildren();
    validation.className = 'address-validation';
    validation.hidden = true;
  }
  setDisabled('continue-recipient', !valid || !currentSpend || !currentSpend.sourceCanCover);
}
function parseBitcoinPaymentCode(rawValue) {
  const raw = String(rawValue || '').trim();
  if (!/^bitcoin:/i.test(raw)) return { address: raw, amountSats: null };
  const [encodedAddress, ...queryParts] = raw.slice(raw.indexOf(':') + 1).replace(/^\/\//, '').split('?');
  const address = decodeURIComponent(encodedAddress).trim();
  const parameters = new URLSearchParams(queryParts.join('?'));
  for (const key of parameters.keys()) {
    if (key.toLowerCase().startsWith('req-') && !['req-network'].includes(key.toLowerCase())) {
      throw new Error('This Bitcoin payment link has a required option Poqum Wallet does not support.');
    }
  }
  let amountSats = null;
  const amount = parameters.get('amount');
  if (amount !== null) {
    if (!/^\d+(?:\.\d{1,8})?$/.test(amount)) throw new Error('This QR code contains an invalid Bitcoin amount.');
    const [whole, fraction = ''] = amount.split('.');
    amountSats = Number(BigInt(whole) * 100_000_000n + BigInt(fraction.padEnd(8, '0')));
    if (!Number.isSafeInteger(amountSats) || amountSats <= 0 || amountSats > 2_100_000_000_000_000) {
      throw new Error('This QR code contains an invalid Bitcoin amount.');
    }
  }
  return { address, amountSats };
}
function stopQrCamera() {
  qrScanSession += 1;
  if (qrScanFrameId) cancelAnimationFrame(qrScanFrameId);
  qrScanFrameId = 0;
  clearTimeout(qrScanMessageTimer);
  qrScanMessageTimer = null;
  if (qrCameraStream) {
    for (const track of qrCameraStream.getTracks()) track.stop();
    qrCameraStream = null;
  }
  const video = byId('qr-camera-preview');
  if (video) video.srcObject = null;
}
function exitQrScan() {
  stopQrCamera();
  recipientMode = 'entry';
  byId('qr-camera-error').hidden = true;
  byId('qr-scan-message').textContent = 'Looking for a QR code…';
  setStage('recipient');
}
function showQrScanMessage(message) {
  const label = byId('qr-scan-message');
  label.textContent = message;
  clearTimeout(qrScanMessageTimer);
  qrScanMessageTimer = setTimeout(() => {
    if (recipientMode === 'scanning') label.textContent = 'Looking for a QR code…';
  }, 2_500);
}
async function startQrCamera() {
  if (recipientMode !== 'permission') return;
  const allowButton = byId('allow-camera-access');
  allowButton.disabled = true;
  byId('qr-camera-error').hidden = true;
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera access is not available here. Paste the recipient address instead.');
    if (typeof BarcodeDetector !== 'function') throw new Error('QR scanning is not supported by this browser. Paste the recipient address instead.');
    const detector = new BarcodeDetector({ formats: ['qr_code'] });
    const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
    if (recipientMode !== 'permission') {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    qrCameraStream = stream;
    const video = byId('qr-camera-preview');
    video.srcObject = stream;
    recipientMode = 'scanning';
    setStage('recipient');
    try {
      await video.play();
    } catch {
      throw new Error('Camera access was granted, but the preview could not start. Close other apps using the camera and try again.');
    }
    const session = qrScanSession;
    const scanFrame = async () => {
      if (session !== qrScanSession || recipientMode !== 'scanning' || !qrCameraStream) return;
      try {
        if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
          const [code] = await detector.detect(video);
          if (code?.rawValue) {
            let payment;
            try {
              payment = parseBitcoinPaymentCode(code.rawValue);
              if (!isRecipientAddressValid(payment.address)) throw new Error(`This QR code is not a ${networkNames[activeNetworkId]} address.`);
            } catch (error) {
              showQrScanMessage(error instanceof Error ? error.message : 'This QR code is not a Bitcoin address.');
              qrScanFrameId = requestAnimationFrame(() => { void scanFrame(); });
              return;
            }
            stopQrCamera();
            recipientMode = 'entry';
            recipientEditing = false;
            pendingQrAmountSats = payment.amountSats;
            applyingQrResult = true;
            byId('destination').value = payment.address;
            byId('destination').dispatchEvent(new Event('input', { bubbles: true }));
            applyingQrResult = false;
            setStage('recipient');
            return;
          }
        }
      } catch {
        stopQrCamera();
        recipientMode = 'permission';
        setStage('recipient');
        byId('qr-camera-error').textContent = 'Camera scanning stopped. Allow camera access and try again.';
        byId('qr-camera-error').hidden = false;
        return;
      }
      qrScanFrameId = requestAnimationFrame(() => { void scanFrame(); });
    };
    qrScanFrameId = requestAnimationFrame(() => { void scanFrame(); });
  } catch (error) {
    if (!['permission', 'scanning'].includes(recipientMode)) return;
    if (recipientMode === 'scanning') {
      stopQrCamera();
      recipientMode = 'permission';
      setStage('recipient');
    }
    const message = error?.name === 'NotAllowedError'
      ? 'Camera access was denied. Allow camera access in Chrome, then try again.'
      : error?.name === 'NotFoundError'
        ? 'No camera was found. Paste the recipient address instead.'
        : error instanceof Error ? error.message : 'Could not open the camera. Paste the recipient address instead.';
    byId('qr-camera-error').textContent = message;
    byId('qr-camera-error').hidden = false;
  } finally {
    allowButton.disabled = false;
  }
}
async function requestQrCameraAccess() {
  if (recipientMode !== 'permission') return;
  byId('qr-camera-error').hidden = true;
  let permissionState = 'unknown';
  try {
    permissionState = (await navigator.permissions.query({ name: 'camera' })).state;
  } catch {}
  if (permissionState === 'granted') {
    await startQrCamera();
    return;
  }
  try {
    await chrome.storage.local.set({ 'pq-wallet-camera-permission-pending': true });
    await chrome.tabs.create({ url: chrome.runtime.getURL('camera-permission.html'), active: true });
  } catch (error) {
    await chrome.storage.local.remove('pq-wallet-camera-permission-pending');
    byId('qr-camera-error').textContent = error instanceof Error ? error.message : 'Could not open Chrome camera permissions.';
    byId('qr-camera-error').hidden = false;
  }
}
async function resumeQrCameraAfterPermission() {
  if (qrCameraResumePromise) return qrCameraResumePromise;
  qrCameraResumePromise = (async () => {
    const key = 'pq-wallet-camera-permission-ready';
    const { [key]: cameraPermissionReady } = await chrome.storage.local.get(key);
    if (!cameraPermissionReady) return;
    if (diagnosticsFirstOpenShowing) await diagnosticsFirstOpenDismissal;
    await chrome.storage.local.remove([key, 'pq-wallet-camera-permission-pending']);
    if (diagnosticsFirstOpenShowing) await diagnosticsFirstOpenDismissal;
    if (byId('send-view').hidden || sendStage !== 'recipient') openSend();
    recipientMode = 'permission';
    setStage('recipient');
    void startQrCamera();
  })();
  try { await qrCameraResumePromise; }
  finally { qrCameraResumePromise = null; }
}
function renderReceiveCopyButton(copied = false) {
  const button = byId('copy-receive');
  button.classList.toggle('is-copied', copied);
  button.setAttribute('aria-label', copied ? 'Address copied' : 'Copy address');
  button.title = copied ? 'Address copied' : 'Copy address';
  button.innerHTML = copied
    ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg><span>Copied</span>'
    : '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/></svg><span>Copy address</span>';
}
async function fetchJsonWithTimeout(url, timeoutMs = 30_000, purpose = 'the request', provider = 'Mempool.space', externalSignal = null) {
  const controller = new AbortController();
  const abortForExternalSignal = () => controller.abort();
  if (externalSignal?.aborted) controller.abort();
  else externalSignal?.addEventListener('abort', abortForExternalSignal, { once: true });
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { cache: 'no-store', signal: controller.signal });
    if (!response.ok) throw new Error(`${provider} returned HTTP ${response.status}.`);
    return await response.json();
  } catch (error) {
    if (externalSignal?.aborted) throw new Error('Refresh timed out.');
    if (controller.signal.aborted) {
      throw new Error(`${provider} timed out while checking ${purpose} after ${Math.round(timeoutMs / 1_000)} seconds. Try again or check your connection.`);
    }
    if (error instanceof TypeError) {
      throw new Error(`Could not reach ${provider} while checking ${purpose}. Check your connection and try again.`);
    }
    throw error;
  } finally {
    clearTimeout(timeout);
    externalSignal?.removeEventListener('abort', abortForExternalSignal);
  }
}
async function fetchRecommendedFeeRates(network, timeoutMs) {
  const providers = [
    {
      name: 'Mempool.space',
      url: `${apiBases[network]}/v1/fees/recommended`,
      rates: (fees) => ({ slow: fees.economyFee ?? fees.hourFee, normal: fees.halfHourFee ?? fees.hourFee, fast: fees.fastestFee ?? fees.halfHourFee }),
    },
    {
      name: 'Blockstream Esplora',
      url: `${esploraApiBases[network]}/fee-estimates`,
      rates: (fees) => ({ slow: fees['6'] ?? fees['25'], normal: fees['3'] ?? fees['6'], fast: fees['1'] ?? fees['2'] }),
    },
  ];
  const errors = [];
  for (const provider of providers) {
    try {
      const fees = await fetchJsonWithTimeout(provider.url, timeoutMs, 'the current fee estimate', provider.name);
      const rates = Object.fromEntries(Object.entries(provider.rates(fees)).map(([tier, value]) => [tier, Number(value)]));
      if (Object.values(rates).some((rate) => Number.isFinite(rate) && rate > 0)) {
        const normal = Math.max(1, rates.normal || rates.slow || rates.fast);
        return { slow: Math.max(1, rates.slow || normal), normal, fast: Math.max(normal, 1, rates.fast || normal) };
      }
      throw new Error(`${provider.name} returned no usable fee estimate.`);
    } catch (error) {
      errors.push(error instanceof Error ? error.message : `${provider.name} failed.`);
    }
  }
  console.warn('Fee estimate lookup failed for all providers.', errors);
  throw new Error('Couldn’t get the network fee. Check your connection and try again.');
}
function withTimeout(promise, timeoutMs, message) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error(message)), timeoutMs);
    Promise.resolve(promise).then(
      (value) => { clearTimeout(timeout); resolve(value); },
      (error) => { clearTimeout(timeout); reject(error); },
    );
  });
}
function showBalanceStatus(message, success = false) {
  const status = byId('balance-status');
  status.textContent = message;
  status.className = `balance-status${success ? ' ok' : ''}`;
}
function setRefreshIndicator(state, { preserveError = false, showChecking = true } = {}) {
  const indicatorGeneration = ++refreshIndicatorGeneration;
  const icon = byId('drawer-network-icon');
  if (icon) {
    icon.classList.toggle('is-refreshing', state === 'refreshing');
    icon.classList.toggle('is-refreshed', state === 'refreshed');
  }
  const home = byId('home-view');
  const peek = byId('home-refresh-peek');
  const text = byId('home-refresh-peek-text');
  const retry = byId('home-refresh-retry');
  const live = byId('home-refresh-live');
  if (!home || !peek || !text || !retry || !live) return;
  const refreshIndicatorTop = `${byId('balance-card').offsetHeight + 8}px`;
  peek.style.top = refreshIndicatorTop;
  retry.style.top = refreshIndicatorTop;
  home.dataset.refreshState = state;
  if (state !== 'refreshing') byId('home-refresh-button').removeAttribute('data-refreshing');
  if (state === 'refreshing' && !showChecking) home.dataset.refreshIndicatorSuppressed = 'true';
  else delete home.dataset.refreshIndicatorSuppressed;
  if (state === 'failed') home.dataset.refreshError = 'true';
  else if (state === 'refreshing' || state === 'refreshed' || !preserveError) delete home.dataset.refreshError;
  peek.hidden = !['refreshing', 'refreshed'].includes(state) || (state === 'refreshing' && !showChecking);
  retry.hidden = state !== 'failed';
  text.textContent = state === 'refreshing'
    ? 'Refreshing balance…'
    : state === 'refreshed' ? 'Up to date' : '';
  live.textContent = state === 'refreshing'
    ? 'Refreshing balance.'
    : state === 'refreshed' ? 'Balance updated.'
      : state === 'failed' ? 'Couldn’t update the balance. Retry is available.' : '';
  if (state === 'refreshed') {
    window.setTimeout(() => {
      if (indicatorGeneration === refreshIndicatorGeneration && home.dataset.refreshState === 'refreshed') setRefreshIndicator('idle');
    }, 1_600);
  } else if (state === 'failed') {
    window.setTimeout(() => {
      if (indicatorGeneration === refreshIndicatorGeneration && home.dataset.refreshState === 'failed') {
        setRefreshIndicator('idle', { preserveError: true });
      }
    }, 3_000);
  }
}
function renderDrawerNetwork() {
  const label = byId('drawer-network-label');
  const icon = byId('drawer-network-icon');
  if (!label || !icon) return;
  label.textContent = activeNetworkId === 'mainnet' ? 'Mainnet' : 'Testnet 4';
  icon.classList.toggle('mainnet-icon', activeNetworkId === 'mainnet');
  icon.classList.toggle('testnet4-icon', activeNetworkId === 'testnet4');
  document.querySelectorAll('[data-network-option]').forEach((option) => {
    const selected = option.dataset.networkOption === activeNetworkId;
    option.classList.toggle('is-selected', selected);
    option.setAttribute('aria-checked', String(selected));
  });
}
function setNetworkSheetOpen(open, restoreFocus = true) {
  const sheet = byId('network-sheet');
  const trigger = byId('drawer-network-open');
  if (!sheet || !trigger) return;
  sheet.hidden = !open;
  trigger.setAttribute('aria-expanded', String(open));
  if (open) requestAnimationFrame(() => document.querySelector('[data-network-option].is-selected')?.focus());
  else if (restoreFocus) trigger.focus({ preventScroll: true });
}
function setSendStatus(message, success = false, warning = false) {
  const inSearch = sendStage === 'search';
  if (sendStage === 'broadcast' && success) {
    byId('sent-description').textContent = message;
    return;
  }
  if (inSearch) {
    const searchMessage = byId('signing-status-message');
    if (searchMessage) searchMessage.textContent = message || 'Searching PQSB transaction values. Keep this window open.';
    return;
  }
  const status = byId('send-error');
  const warningIcon = byId('send-warning-icon');
  byId('send-error-text').textContent = message;
  warningIcon.hidden = !warning;
  status.hidden = !message;
  status.className = `flow-status${success ? ' ok' : ''}${warning ? ' warning' : ''}`;
}
function renderTryCounter(value) {
  const display = byId('tries-display');
  const prefix = byId('tries-prefix');
  const label = byId('tries-label');
  const accessible = byId('tries-accessible');
  if (!display) return;
  const currentValue = Math.max(0, Math.floor(Number(value) || 0));
  const formatted = currentValue.toLocaleString('en-US');
  const oldValue = Math.max(0, Math.floor(Number(display.dataset.value || 0)));
  const digitCount = formatted.replace(/\D/g, '').length;
  const oldDigits = String(oldValue).padStart(digitCount, '0');
  let digitIndex = 0;
  display.replaceChildren();
  for (const character of formatted) {
    if (character === ',') {
      const comma = document.createElement('span');
      comma.className = 'tries-comma';
      comma.textContent = ',';
      display.append(comma);
      continue;
    }
    const previousDigit = Number(oldDigits[digitIndex] || 0);
    const nextDigit = Number(character);
    const wheel = document.createElement('span');
    wheel.className = 'tries-digit-window';
    const reel = document.createElement('span');
    reel.className = 'tries-digit-reel';
    for (let cycle = 0; cycle < 3; cycle += 1) {
      for (let digit = 0; digit < 10; digit += 1) {
        const cell = document.createElement('span');
        cell.textContent = String(digit);
        reel.append(cell);
      }
    }
    const start = 10 + previousDigit;
    const roll = (nextDigit - previousDigit + 10) % 10;
    reel.style.transform = `translateY(-${start}em)`;
    wheel.append(reel);
    display.append(wheel);
    requestAnimationFrame(() => { reel.style.transform = `translateY(-${start + roll}em)`; });
    digitIndex += 1;
  }
  display.dataset.value = String(currentValue);
  const countMarker = '__TRY_COUNT__';
  const localizedCounter = localization.t('{count} tries…', { count: countMarker });
  const markerIndex = localizedCounter.indexOf(countMarker);
  if (markerIndex >= 0) {
    if (prefix) prefix.textContent = localizedCounter.slice(0, markerIndex);
    if (label) label.textContent = localizedCounter.slice(markerIndex + countMarker.length);
  }
  if (accessible) accessible.textContent = localization.t('{count} tries…', { count: formatted });
}
function coinUnit(networkId = activeNetworkId) { return networkId === 'mainnet' ? 'BTC' : 'tBTC'; }
function compactAddress(address) { return address.length > 30 ? `${address.slice(0, 13)}…${address.slice(-10)}` : address; }
function displayAddress(address) { return address.length > 24 ? `${address.slice(0, 10)}…${address.slice(-8)}` : address; }
function isConfirmedStatus(status) {
  return status?.confirmed === true && Number.isSafeInteger(status.block_height) && status.block_height > 0;
}
function transactionSortTime(tx) { return tx.confirmed ? Number(tx.blockTime || 0) * 1_000 : Number(tx.firstSeen || 0); }
function transactionDateLabel(tx) {
  const timestamp = transactionSortTime(tx);
  if (!timestamp) return 'Earlier';
  const date = new Date(timestamp);
  const today = new Date();
  const startOfDay = (value) => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
  const dayDiff = Math.round((startOfDay(today) - startOfDay(date)) / 86_400_000);
  if (dayDiff === 0) return 'Today';
  if (dayDiff === 1) return 'Yesterday';
  return date.toLocaleDateString(document.documentElement.lang || undefined, { month: 'short', day: 'numeric' });
}
function transactionTimeLabel(tx) {
  const timestamp = transactionSortTime(tx);
  if (!timestamp) return 'Time unavailable';
  return new Date(timestamp).toLocaleTimeString(document.documentElement.lang || undefined, { hour: 'numeric', minute: '2-digit' });
}
function usdForSats(amountSats, networkId = activeNetworkId) {
  if (networkId !== 'mainnet') return '≈ $0.00';
  if (!Number.isFinite(btcUsdPrice) || btcUsdPrice <= 0) return '';
  return `≈ $${((Number(amountSats || 0) / 100_000_000) * btcUsdPrice).toFixed(2)}`;
}
function homeFiatForSats(amountSats) {
  if (selectedCurrency === 'none') return '';
  const price = activeNetworkId !== 'mainnet' ? 0
    : fiatPrices.get(selectedCurrency)?.price || 0;
  return formatFiatAmount(amountSats, selectedCurrency, price, { allowZero: activeNetworkId !== 'mainnet' });
}


function renderCurrencyOptions() {
  const list = byId('currency-options');
  list.replaceChildren();
  for (const group of currencyGroups(byId('currency-search').value)) {
    if (!group.currencies.length) continue;
    if (group.label) {
      const heading = document.createElement('div');
      heading.className = 'currency-group-label';
      heading.textContent = group.label;
      list.append(heading);
    }
    for (const currency of group.currencies) {
      const option = document.createElement('button');
      option.type = 'button';
      option.className = 'currency-option';
      option.dataset.currency = currency.code;
      option.setAttribute('role', 'radio');
      option.setAttribute('aria-checked', String(currency.code === selectedCurrency));
      const symbol = document.createElement('span');
      symbol.className = 'currency-symbol';
      symbol.textContent = currency.symbol;
      symbol.setAttribute('aria-hidden', 'true');
      const copy = document.createElement('span');
      copy.className = 'currency-copy';
      const code = document.createElement('strong');
      code.textContent = currency.code === 'none' ? 'None' : currency.code;
      const name = document.createElement('small');
      name.textContent = currency.name;
      copy.append(code, name);
      const radio = document.createElement('span');
      radio.className = 'currency-radio';
      radio.setAttribute('aria-hidden', 'true');
      option.append(symbol, copy, radio);
      option.addEventListener('click', async () => {
        try {
          await chrome.storage.local.set({ [FIAT_CURRENCY_KEY]: currency.code });
          selectedCurrency = currency.code;
          renderBalance();
          renderSendFeeFiat();
          refreshFeeOptionFiat();
          closeCurrencySheet();
          void refreshBitcoinPrice();
        } catch {
          // Keep the picker open if the preference could not be saved.
        }
      });
      list.append(option);
    }
  }
  updateCurrencyRadioStates();
}

function updateCurrencyRadioStates() {
  const options = [...byId('currency-options').querySelectorAll('.currency-option')];
  const selected = options.find((option) => option.dataset.currency === (currencyDraft ?? selectedCurrency));
  const focusTarget = options.includes(document.activeElement) ? document.activeElement : selected || options[0];
  for (const option of options) {
    option.setAttribute('aria-checked', String(option === selected));
    option.tabIndex = option === focusTarget ? 0 : -1;
  }
}

function closeCurrencySheet(restoreFocus = true) {
  byId('currency-sheet').hidden = true;
  restoreCurrencyBackground?.();
  restoreCurrencyBackground = null;
  currencyDraft = null;
  byId('currency-open').setAttribute('aria-expanded', 'false');
  byId('currency-search').value = '';
  if (restoreFocus) byId('currency-open').focus({ preventScroll: true });
}

byId('currency-open').addEventListener('click', () => {
  currencyDraft = selectedCurrency;
  renderCurrencyOptions();
  byId('currency-sheet').hidden = false;
  const sheet = byId('currency-sheet');
  restoreCurrencyBackground?.();
  restoreCurrencyBackground = inertCurrencyBackground(sheet);
  byId('currency-open').setAttribute('aria-expanded', 'true');
  byId('currency-search').focus();
});
byId('currency-search').addEventListener('input', renderCurrencyOptions);
byId('currency-close').addEventListener('click', closeCurrencySheet);
byId('currency-backdrop').addEventListener('click', closeCurrencySheet);
byId('currency-sheet').addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    event.preventDefault();
    closeCurrencySheet();
    return;
  }
  const options = [...byId('currency-options').querySelectorAll('.currency-option')];
  const index = options.indexOf(document.activeElement);
  if (index >= 0) {
    const next = moveCurrencyRadioFocus(options, document.activeElement, event.key);
    if (next !== null) {
      event.preventDefault();
      currencyDraft = next;
      return;
    }
  }
  if (event.key === 'Tab') {
    const focusable = [...byId('currency-sheet').querySelector('.currency-panel').querySelectorAll('button, input')]
      .filter((element) => element.tabIndex >= 0 && !element.disabled);
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first?.focus();
    }
  }
});
new MutationObserver(() => {
  if (byId('home-view').hidden && !byId('currency-sheet').hidden) closeCurrencySheet(false);
}).observe(byId('home-view'), { attributes: true, attributeFilter: ['hidden'] });
chrome.storage.onChanged?.addListener((changes, area) => {
  if (area === 'local' && changes[FIAT_PRICE_CACHE_KEY]?.newValue?.prices) {
    void fiatPriceCache.read().then((cache) => { if (cache) applyFiatQuotes(cache); }).catch(() => {});
  }
  if (area !== 'local' || !changes[FIAT_CURRENCY_KEY]) return;
  const value = changes[FIAT_CURRENCY_KEY].newValue;
  selectedCurrency = isFiatCurrency(value) ? value : 'USD';
  currencyDraft = selectedCurrency;
  if (!byId('currency-sheet').hidden) updateCurrencyRadioStates();
  renderBalance();
  renderSendFeeFiat();
  refreshFeeOptionFiat();
  void refreshBitcoinPrice();
});
function applyFiatQuotes(cache) {
  if (!cache) return;
  btcUsdPrice = Number(cache.prices?.USD) || 0;
  fiatPrices.clear();
  if (cache) {
    for (const [code, price] of Object.entries(cache.prices)) {
      fiatPrices.set(code, { price, fetchedAt: cache.fetchedAt });
    }
  }
  clearTimeout(fiatExpiryTimer);
  const remaining = cache.fetchedAt + BTC_PRICE_CACHE_TTL_MS - Date.now();
  if (remaining > 0) fiatExpiryTimer = setTimeout(refreshVisibleFiatQuotes, remaining);
  renderHistory();
  renderBalance();
  renderDappReviewFiatQuote();
  renderSendFeeFiat();
  refreshFeeOptionFiat();
  if (activeTransactionDetails) renderTransactionDetails(activeTransactionDetails);
}

function renderDappReviewFiatQuote() {
  if (!dappPaymentRequestId || sendStage !== 'review' || byId('send-view').hidden || !currentSpend) return;
  const amountUsd = byId('send-summary').querySelector('.review-amount-usd');
  if (!amountUsd) return;
  const fiat = usdForSats(currentSpend.recipientSats, currentSpend.lock.networkId);
  amountUsd.textContent = fiat;
  amountUsd.hidden = !fiat;
}

function refreshVisibleFiatQuotes() {
  const reviewVisible = dappPaymentRequestId && sendStage === 'review' && !byId('send-view').hidden;
  if (activeNetworkId === 'mainnet' && (!byId('home-view').hidden || reviewVisible)) void refreshBitcoinPrice();
}

async function loadCachedBitcoinPrice() {
  const cached = await fiatPriceCache.read({ allowStale: true }).catch(() => null);
  applyFiatQuotes(cached);
}

async function refreshBitcoinPrice() {
  fiatLoadingCode = selectedCurrency;
  if (bitcoinPriceRequest) {
    renderBalance();
    return bitcoinPriceRequest;
  }
  bitcoinPriceRequest = fiatPriceCache.refresh().catch(() => null);
  renderBalance();
  try {
    const cache = await bitcoinPriceRequest;
    if (cache) applyFiatQuotes(cache);
    else {
      clearTimeout(fiatExpiryTimer);
      fiatExpiryTimer = setTimeout(refreshVisibleFiatQuotes,
        Math.min(2_147_483_647, Math.max(1_000, fiatPriceCache.retryDelay() || 15_000)));
    }
    return btcUsdPrice;
  } finally {
    bitcoinPriceRequest = null;
    fiatLoadingCode = null;
    renderBalance();
  }
}
function historyDirection(tx) {
  if (tx?.direction === 'sent' || tx?.direction === 'received') return tx.direction;
  if (tx?.direction === 'moved') return null;
  const netSats = Number(tx?.netSats || 0);
  return netSats < 0 ? 'sent' : netSats > 0 ? 'received' : null;
}
function compareHistoryActivity(a, b) {
  const timeDifference = transactionSortTime(b) - transactionSortTime(a);
  if (timeDifference !== 0) return timeDifference;
  if (a.txid !== b.txid) return 0;
  const directionOrder = { received: 0, sent: 1 };
  return (directionOrder[historyDirection(a)] ?? 2) - (directionOrder[historyDirection(b)] ?? 2);
}
function availableReceiveLock(locks) {
  return locks.find(isReusableReceiveVault);
}

function countsTowardTotalBalance(lock) {
  return !lock.spentBy && !lock.lock?.spent_by && !lock.spendCommitment;
}

function persistNetworkState(locks, networkId, history = undefined, walletEpoch = walletDataEpoch) {
  const networkLocks = Object.values(locks).filter((lock) => lock.networkId === networkId && countsTowardTotalBalance(lock));
  const confirmed = networkLocks.reduce((sum, lock) => sum + Number(lock.balance?.confirmed || 0), 0);
  const unconfirmed = networkLocks.reduce((sum, lock) => sum + Number(lock.balance?.unconfirmed || 0), 0);
  const previous = networkSnapshots[networkId] || {};
  const checkedAt = networkLocks.map((lock) => lock.balance?.checkedAt).filter(Boolean).sort().at(-1) || previous.checkedAt || new Date().toISOString();
  networkSnapshots[networkId] = {
    ...previous,
    confirmed,
    unconfirmed,
    total: confirmed + unconfirmed,
    checkedAt,
    ...(Array.isArray(history) ? { history: history.slice(0, 10) } : {}),
  };
  return queueNetworkSnapshotsWrite(networkId, walletEpoch);
}

function queueNetworkSnapshotsWrite(networkId, walletEpoch = walletDataEpoch) {
  if (typeof walletEpoch !== 'string') return Promise.reject(new Error('Wallet data is not ready. Reload Poqum and try again.'));
  networkSnapshotRevision++;
  const snapshot = structuredClone(networkSnapshots[networkId] || {});
  const write = sendMessage({ type: 'pqsb:update-network-snapshot', networkId, snapshot, walletDataEpoch: walletEpoch }).then((result) => {
    if (!result?.ok) throw new Error(result?.error || 'Could not save the network snapshot.');
  });
  storageWriteQueue = Promise.all([storageWriteQueue.catch(() => {}), write]).then(() => undefined).catch(() => {});
  return write;
}

function renderBalance() {
  const networkPill = byId('balance-network-pill');
  if (networkPill) {
    networkPill.hidden = activeNetworkId !== 'testnet4';
    networkPill.dataset.network = activeNetworkId;
    byId('balance-network-label').textContent = activeNetworkId === 'mainnet' ? 'Mainnet' : 'Testnet 4';
  }
  const snapshot = networkSnapshots[activeNetworkId];
  const balanceLocks = currentLocks.filter(countsTowardTotalBalance);
  const hasExcludedLocks = balanceLocks.length !== currentLocks.length;
  const allLocksChecked = balanceLocks.length > 0 && balanceLocks.every((lock) => lock.balance?.checkedAt);
  const useSnapshot = !hasExcludedLocks && !allLocksChecked;
  const confirmed = useSnapshot && Number.isFinite(Number(snapshot?.confirmed))
    ? Number(snapshot.confirmed)
    : balanceLocks.reduce((sum, lock) => sum + Number(lock.balance?.confirmed || 0), 0);
  const pending = useSnapshot && Number.isFinite(Number(snapshot?.unconfirmed))
    ? Number(snapshot.unconfirmed)
    : balanceLocks.reduce((sum, lock) => sum + Number(lock.balance?.unconfirmed || 0), 0);
  const total = confirmed + pending;
  byId('total-balance').textContent = balanceHidden
    ? '••••••••'
    : balanceInSats ? Number(total).toLocaleString() : (total / 100_000_000).toFixed(8);
  const balanceUsd = byId('total-balance-usd');
  const currencyButton = byId('currency-open');
  currencyButton.textContent = selectedCurrency === 'none' ? 'Show fiat value' : selectedCurrency;
  currencyButton.setAttribute('aria-label', selectedCurrency === 'none' ? 'Show fiat value' : `Change currency, ${selectedCurrency}`);
  const fiatPrice = fiatPrices.get(selectedCurrency)?.price || 0;
  const showFiatSkeleton = !balanceHidden && activeNetworkId === 'mainnet'
    && selectedCurrency !== 'none' && fiatLoadingCode === selectedCurrency && !(fiatPrice > 0);
  balanceUsd.setAttribute('aria-busy', String(showFiatSkeleton));
  if (showFiatSkeleton) {
    const skeleton = document.createElement('span');
    skeleton.className = 'fiat-loading';
    skeleton.setAttribute('aria-hidden', 'true');
    balanceUsd.replaceChildren(skeleton);
  } else {
    balanceUsd.textContent = selectedCurrency === 'none' ? '' : balanceHidden ? '••••' : homeFiatForSats(total);
  }
  byId('coin-unit').textContent = balanceInSats ? 'sats' : coinUnit();
  byId('coin-unit').setAttribute('aria-label', balanceInSats ? 'Show balance in BTC' : 'Show balance in satoshis');
  byId('pending-total').textContent = balanceHidden ? '•••••• sats' : sats(pending);
  byId('balance-details').hidden = pending <= 0;
  byId('balance-progress').hidden = pending <= 0;
  byId('confirmed-progress').style.width = total > 0 ? `${(confirmed / total) * 100}%` : '0%';
  byId('pending-progress').style.width = total > 0 ? `${(pending / total) * 100}%` : '0%';
  byId('visibility-toggle').setAttribute('aria-label', balanceHidden ? 'Show balance' : 'Hide balance');
  byId('visibility-toggle').title = balanceHidden ? 'Show balance' : 'Hide balance';
  byId('visibility-icon').innerHTML = balanceHidden
    ? '<path d="m3 3 18 18"/><path d="M10.6 5.1A10.4 10.4 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.2M6.6 6.6A17 17 0 0 0 2 12s3.5 7 10 7c1.6 0 3-.4 4.3-1"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>'
    : '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>';

  const checked = currentLocks.filter((lock) => lock.balance?.checkedAt);
  if (!currentLocks.length && !snapshot?.checkedAt) showBalanceStatus('');
  else if (!checked.length && !snapshot?.checkedAt) showBalanceStatus('Balance has not been checked yet.');
  else showBalanceStatus('');
}

function renderHistory() {
  const list = byId('history-list');
  list.replaceChildren();
  const pendingBalances = currentLocks.map((lock) => Number(lock.balance?.unconfirmed || 0));
  const pendingReceived = pendingBalances.reduce((sum, value) => sum + Math.max(0, value), 0);
  const pendingSent = pendingBalances.reduce((sum, value) => sum + Math.min(0, value), 0);
  const visibleActivity = activity.filter((tx) => historyDirection(tx)).sort(compareHistoryActivity);
  const hasPendingActivity = visibleActivity.some((tx) => !tx.confirmed);
  byId('history-empty').hidden = visibleActivity.length > 0 || pendingReceived !== 0 || pendingSent !== 0;
  byId('history-empty-copy').textContent = activeNetworkId === 'testnet4'
    ? localization.t('Get free test coins from the Testnet 4 faucet and they will show up here.')
    : localization.t('Your Bitcoin transactions will show up here.');
  byId('history-empty-faucet').hidden = activeNetworkId !== 'testnet4';
  for (const pendingBalance of !hasPendingActivity ? [pendingReceived, pendingSent].filter(Boolean) : []) {
    const item = document.createElement('button');
    item.type = 'button';
    const direction = pendingBalance > 0 ? 'received' : 'sent';
    item.className = `history-item pending-balance ${direction}`;
    item.title = 'Aggregate unconfirmed balance across your vaults';
    const icon = document.createElement('div');
    icon.className = 'history-icon';
    icon.innerHTML = direction === 'received'
      ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17 7 7 17M16 17H7V8"/></svg>'
      : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 17 17 7M8 7h9v9"/></svg>';
    const content = document.createElement('div');
    content.className = 'history-content';
    const title = document.createElement('strong');
    title.textContent = direction === 'received' ? 'Received' : 'Sent';
    content.append(title);
    const amountBox = document.createElement('div');
    amountBox.className = 'history-value';
    const amount = document.createElement('span');
    amount.className = 'history-amount';
    amount.textContent = formatSignedHistoryAmount(Math.abs(pendingBalance), direction, {
      networkId: activeNetworkId, showSats: balanceInSats,
    });
    const state = document.createElement('span');
    state.className = 'history-state pending';
    state.setAttribute('aria-label', 'Unconfirmed');
    const clock = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    clock.setAttribute('viewBox', '0 0 24 24');
    clock.setAttribute('aria-hidden', 'true');
    clock.innerHTML = '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>';
    const label = document.createElement('span');
    label.className = 'pending-caption';
    label.textContent = 'Unconfirmed';
    state.append(clock, label);
    amountBox.append(amount, state);
    item.append(icon, content, amountBox);
    item.setAttribute('aria-label', `${direction === 'received' ? 'Received' : 'Sent'} ${formatSignedHistoryAmount(Math.abs(pendingBalance), direction, {
      networkId: activeNetworkId, showSats: balanceInSats,
    })}, unconfirmed. Tap to refresh transaction status.`);
    const checkWrap = document.createElement('div');
    checkWrap.className = 'history-check-wrap';
    item.addEventListener('click', async () => {
      if (item.disabled || checkWrap.dataset.checkState === 'checking') return;
      item.disabled = true;
      checkWrap.dataset.checkState = 'checking';
      label.textContent = 'Checking confirmation…';
      try {
        const refreshed = await refreshBalances();
        if (refreshed === false) throw new Error('Refresh failed.');
        const stillPending = currentLocks.some((lock) => Number(lock.balance?.unconfirmed || 0) !== 0);
        if (stillPending) {
          const liveWrap = document.querySelector(`.pending-balance.${direction}`)?.closest('.history-check-wrap') || checkWrap;
          const liveLabel = liveWrap.querySelector('.pending-caption');
          liveWrap.dataset.checkState = 'waiting';
          liveWrap.classList.remove('shake');
          void liveWrap.offsetWidth;
          liveWrap.classList.add('shake');
          if (liveLabel) liveLabel.textContent = 'Still unconfirmed · checked just now';
          window.setTimeout(() => { delete liveWrap.dataset.checkState; renderHistory(); }, 1_200);
        } else {
          checkWrap.dataset.checkState = 'confirmed';
        }
      } catch {
        const liveWrap = document.querySelector(`.pending-balance.${direction}`)?.closest('.history-check-wrap') || checkWrap;
        liveWrap.dataset.checkState = 'waiting';
        liveWrap.classList.remove('shake');
        void liveWrap.offsetWidth;
        liveWrap.classList.add('shake');
        const liveLabel = liveWrap.querySelector('.pending-caption') || label;
        liveLabel.textContent = 'Could not check · tap to retry';
        window.setTimeout(() => { delete liveWrap.dataset.checkState; renderHistory(); }, 1_200);
      } finally {
        item.disabled = false;
      }
    });
    checkWrap.append(item);
    list.append(checkWrap);
  }
  const groups = new Map();
  for (const tx of visibleActivity.slice(0, 10)) {
    const label = transactionDateLabel(tx);
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push(tx);
  }
  for (const [label, transactions] of groups) {
    const group = document.createElement('section');
    group.className = 'history-group';
    const heading = document.createElement('h3');
    heading.className = 'history-group-label';
    heading.textContent = label;
    group.append(heading);
    for (const tx of transactions) {
      const direction = historyDirection(tx);
      const amountSats = Number.isSafeInteger(tx.amountSats) ? tx.amountSats : Math.abs(Number(tx.netSats || 0));
      const item = document.createElement(tx.confirmed ? 'button' : 'div');
      if (tx.confirmed) item.type = 'button';
      item.className = `history-item ${direction}${tx.confirmed ? ' confirmed' : ' pending pending-interactive'}`;
      if (tx.confirmed) item.setAttribute('aria-label', `${direction === 'sent' ? 'Sent' : 'Received'} ${balanceHidden ? 'hidden amount' : formatSignedHistoryAmount(amountSats, direction, {
        networkId: tx.networkId || activeNetworkId, showSats: balanceInSats,
      })}, confirmed. Open transaction details.`);
      else {
        item.setAttribute('role', 'group');
        item.setAttribute('aria-label', `${direction === 'sent' ? 'Sent' : 'Received'} transaction, unconfirmed`);
      }
      const icon = document.createElement(tx.confirmed ? 'span' : 'button');
      if (!tx.confirmed) {
        icon.type = 'button';
        icon.setAttribute('aria-label', 'Check whether this transaction is confirmed');
        icon.title = 'Check confirmation status';
      }
      icon.className = 'history-icon';
      icon.innerHTML = !tx.confirmed
        ? '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>'
        : direction === 'sent'
          ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 17 17 7M8 7h9v9"/></svg>'
          : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17 7 7 17M16 17H7V8"/></svg>';
      const content = document.createElement('span');
      content.className = 'history-content';
      const title = document.createElement('strong');
      title.textContent = direction === 'sent' ? 'Sent' : 'Received';
      const when = document.createElement('span');
      when.textContent = `${tx.confirmed ? transactionTimeLabel(tx) : 'Just now'}${tx.confirmed ? '' : ' · Unconfirmed'}`;
      when.title = when.textContent;
      content.append(title, when);
      const amountBox = document.createElement('span');
      amountBox.className = 'history-value';
      const amount = document.createElement('span');
      amount.className = 'history-amount';
      amount.textContent = balanceHidden
        ? formatHiddenHistoryAmount({ networkId: tx.networkId || activeNetworkId, showSats: balanceInSats })
        : formatSignedHistoryAmount(amountSats, direction, {
          networkId: tx.networkId || activeNetworkId, showSats: balanceInSats,
        });
      const usd = document.createElement('span');
      usd.className = 'history-usd';
      usd.textContent = balanceHidden ? '••••' : usdForSats(amountSats);
      usd.hidden = !usd.textContent;
      amountBox.append(amount, usd);
      if (tx.confirmed) {
        item.append(icon, content, amountBox);
        item.addEventListener('click', () => { void showTransactionDetails(tx); });
        group.append(item);
      } else {
        const checkWrap = document.createElement('div');
        checkWrap.className = 'history-check-wrap';
        const checkId = historyCheckId(tx);
        checkWrap.id = `${checkId}-${direction}`;
        checkWrap.dataset.historyCheckKey = checkId;
        const detailsButton = document.createElement('button');
        detailsButton.type = 'button';
        detailsButton.className = 'history-details-button';
        detailsButton.title = when.textContent;
        detailsButton.setAttribute('aria-label', `${direction === 'sent' ? 'Sent' : 'Received'} ${balanceHidden ? 'hidden amount' : formatSignedHistoryAmount(amountSats, direction, {
          networkId: tx.networkId || activeNetworkId, showSats: balanceInSats,
        })}, unconfirmed. Open transaction details.`);
        detailsButton.append(content, amountBox);
        icon.classList.add('history-check-button');
        item.addEventListener('click', () => { void showTransactionDetails(tx); });
        icon.addEventListener('click', (event) => {
          event.stopPropagation();
          void checkTransactionConfirmation(tx);
        });
        detailsButton.addEventListener('click', (event) => {
          event.stopPropagation();
          void showTransactionDetails(tx);
        });
        item.append(icon, detailsButton);
        checkWrap.append(item);
        applyHistoryCheckState(checkWrap, historyConfirmationChecks.get(checkId));
        group.append(checkWrap);
      }
    }
    list.append(group);
  }
}

function historyCheckId(tx) {
  return `history-check-${tx.networkId || activeNetworkId}-${tx.txid}`;
}

function historyCheckWraps(id) {
  return [...document.querySelectorAll('[data-history-check-key]')]
    .filter((wrap) => wrap.dataset.historyCheckKey === id);
}

function applyHistoryCheckState(wrap, state) {
  if (!state) return;
  const row = wrap.querySelector('.history-item');
  const icon = wrap.querySelector('.history-check-button');
  if (!row || !icon) return;
  wrap.dataset.checkState = state.phase;
  icon.disabled = state.phase === 'checking';
  if (state.phase === 'checking') {
    row.setAttribute('aria-busy', 'true');
    icon.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12a9 9 0 1 1-3-6.7M21 4v5h-5"/></svg>';
  } else {
    row.removeAttribute('aria-busy');
    icon.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';
    icon.setAttribute('aria-label', state.phase === 'waiting'
      ? 'Still unconfirmed. Activate the clock icon to check again.'
      : 'Could not check confirmation. Activate the clock icon to try again.');
  }
  setHistorySubtitle(row, state.message);
}

async function checkTransactionConfirmation(tx) {
  const id = historyCheckId(tx);
  if (historyConfirmationChecks.get(id)?.phase === 'checking' || tx.confirmed) return;
  const checking = { phase: 'checking', message: 'Checking confirmation…' };
  historyConfirmationChecks.set(id, checking);
  const updateLive = (state) => {
    for (const wrap of historyCheckWraps(id)) applyHistoryCheckState(wrap, state);
  };
  updateLive(checking);
  const networkId = tx.networkId || activeNetworkId;
  const operationWalletEpoch = walletDataEpoch;
  const finishObservation = historyObservationScopes.begin(networkId);
  let feedback;
  try {
    const observedAt = await beginHistoryObservation(operationWalletEpoch);
    const status = await fetchJsonWithTimeout(
      `${apiBases[networkId]}/tx/${encodeURIComponent(tx.txid)}/status`,
      8_000,
      'transaction confirmation check',
    );
    if (walletDataEpoch !== operationWalletEpoch) return;
    if (typeof status?.confirmed !== 'boolean'
      || (status.confirmed && !(Number.isSafeInteger(status.block_height) && status.block_height > 0))) {
      throw new Error('Invalid confirmation response.');
    }
    const accepted = recordConfirmationObservation(networkId, {
      txid: tx.txid, confirmed: status?.confirmed,
      blockHeight: status?.block_height, blockTime: status?.block_time,
    }, unsavedConfirmations, confirmationObservations, observedAt);
    if (accepted) Object.assign(tx, applyUnsavedConfirmations([tx], networkId, unsavedConfirmations, confirmationObservations)[0]);
    if (accepted && tx.confirmed) {
      try {
        await writeHistoryUpdate(networkId, { patch: {
          txid: tx.txid, changes: { confirmed: tx.confirmed, blockHeight: tx.blockHeight, blockTime: tx.blockTime },
        } }, { walletEpoch: operationWalletEpoch });
      } catch {
        // The network confirmation remains valid if local persistence fails.
      }
      if (walletDataEpoch !== operationWalletEpoch) return;
      if (activeNetworkId === networkId) activity = applyUnsavedConfirmations(activity, networkId, unsavedConfirmations, confirmationObservations);
      historyConfirmationChecks.delete(id);
      renderHistory();
      void refreshBalances({ networkId, networkOnly: true, walletEpoch: operationWalletEpoch });
      return;
    }
    feedback = { phase: 'waiting', message: 'Still unconfirmed · checked just now' };
  } catch {
    feedback = { phase: 'error', message: 'Could not check · select clock to retry' };
  } finally {
    await finishObservation();
  }
  if (walletDataEpoch !== operationWalletEpoch) return;
  historyConfirmationChecks.set(id, feedback);
  updateLive(feedback);
  for (const wrap of historyCheckWraps(id)) {
    wrap.classList.remove('shake');
    void wrap.offsetWidth;
    wrap.classList.add('shake');
  }
  window.setTimeout(() => {
    if (historyConfirmationChecks.get(id) !== feedback) return;
    historyConfirmationChecks.delete(id);
    for (const wrap of historyCheckWraps(id)) delete wrap.dataset.checkState;
    if (activeNetworkId === networkId) renderHistory();
  }, 1_200);
}

function setHistorySubtitle(row, text) {
  const subtitle = row.querySelector('.history-content span');
  if (!subtitle) return;
  subtitle.textContent = text;
  subtitle.title = text;
  const detailsButton = row.querySelector('.history-details-button');
  if (detailsButton) detailsButton.title = text;
}

async function showTransactionDetails(tx) {
  const dialog = byId('transaction-dialog');
  activeTransactionDetails = tx;
  byId('transaction-detail-copy-status').textContent = '';
  byId('transaction-detail-copy').setAttribute('aria-label', 'Copy transaction ID');
  renderTransactionDetails(tx);
  if (!dialog.open) {
    dialog.showModal();
    transactionDetailsClosing = false;
    dialog.classList.add('is-visible');
    animateTransactionSheet(true);
  } else {
    dialog.classList.add('is-visible');
  }
  const networkId = tx.networkId || activeNetworkId;
  const operationWalletEpoch = walletDataEpoch;
  const finishObservation = historyObservationScopes.begin(networkId);
  try {
    const observedAt = await beginHistoryObservation(operationWalletEpoch);
    const details = await fetchJsonWithTimeout(
      `${apiBases[networkId]}/tx/${encodeURIComponent(tx.txid)}`,
      8_000,
      'transaction details',
    );
    if (walletDataEpoch !== operationWalletEpoch) return;
    if (activeTransactionDetails !== tx) return;
    const feeRevision = tx.feeRevision ?? (tx.feeSats != null ? tx.metadataRevision || 0 : 0);
    if (details?.fee != null && Number.isSafeInteger(Number(details.fee)) && Number(details.fee) >= 0 && observedAt >= feeRevision) {
      tx.feeSats = Number(details.fee);
      tx.feeRevision = observedAt;
    }
    if (details?.status) {
      recordConfirmationObservation(networkId, {
        txid: tx.txid, confirmed: details.status.confirmed, blockHeight: details.status.block_height,
        blockTime: details.status.block_time,
      }, unsavedConfirmations, confirmationObservations, observedAt);
      Object.assign(tx, applyUnsavedConfirmations([tx], networkId, unsavedConfirmations, confirmationObservations)[0]);
    }
    let tip = null;
    if (tx.confirmed && tx.blockHeight) {
      try {
        tip = Number(await fetchJsonWithTimeout(`${apiBases[networkId]}/blocks/tip/height`, 5_000, 'block height'));
      } catch {}
    }
    if (walletDataEpoch !== operationWalletEpoch) return;
    if (activeTransactionDetails !== tx) return;
    Object.assign(tx, applyUnsavedConfirmations([tx], networkId, unsavedConfirmations, confirmationObservations)[0]);
    tx.confirmations = tx.confirmed && Number.isSafeInteger(tip) && tip >= tx.blockHeight
      ? tip - tx.blockHeight + 1
      : tx.confirmed && Number.isSafeInteger(tx.confirmations) && tx.confirmations > 0 ? tx.confirmations : 0;
    if (activeNetworkId === networkId) activity = applyUnsavedConfirmations(activity, networkId, unsavedConfirmations, confirmationObservations);
    renderTransactionDetails(tx);
    renderHistory();
    await writeHistoryUpdate(networkId, { patch: {
      txid: tx.txid, changes: {
        confirmed: tx.confirmed, blockHeight: tx.blockHeight, blockTime: tx.blockTime,
        feeSats: tx.feeSats, feeRevision: tx.feeRevision, metadataRevision: tx.metadataRevision, confirmations: tx.confirmations,
      },
    } }, { walletEpoch: operationWalletEpoch });
    if (walletDataEpoch !== operationWalletEpoch) return;
    renderHistory();
  } catch {
    // Keep the transaction sheet usable with cached history when details are unavailable.
  } finally {
    await finishObservation();
  }
}

function closeTransactionDetails() {
  const dialog = byId('transaction-dialog');
  if (!dialog.open || transactionDetailsClosing) return;
  transactionDetailsClosing = true;
  dialog.classList.remove('is-visible');
  animateTransactionSheet(false);
}

function animateTransactionSheet(open) {
  const dialog = byId('transaction-dialog');
  const sheet = dialog.querySelector('.transaction-sheet');
  if (transactionSheetAnimation) {
    transactionSheetAnimation.cancel();
    transactionSheetAnimation = null;
  }
  const animation = sheet.animate(
    open
      ? [{ transform: 'translate3d(0, 100%, 0)' }, { transform: 'translate3d(0, 0, 0)' }]
      : [{ transform: 'translate3d(0, 0, 0)' }, { transform: 'translate3d(0, 100%, 0)' }],
    {
      duration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 300,
      easing: 'cubic-bezier(.22,.61,.36,1)',
      fill: 'both',
    },
  );
  transactionSheetAnimation = animation;
  animation.onfinish = () => {
    if (transactionSheetAnimation !== animation) return;
    transactionSheetAnimation = null;
    animation.cancel();
    if (!open && dialog.open) dialog.close();
  };
}

function renderTransactionDetails(tx) {
  tx = applyUnsavedConfirmations([tx], tx.networkId || activeNetworkId, unsavedConfirmations, confirmationObservations)[0];
  const direction = historyDirection(tx);
  const amountSats = Number.isSafeInteger(tx.amountSats) ? tx.amountSats : Math.abs(Number(tx.netSats || 0));
  const sign = direction === 'received' ? '+' : '−';
  const icon = byId('transaction-detail-icon');
  icon.className = `history-icon ${direction}`;
  icon.innerHTML = direction === 'sent'
    ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 17 17 7M8 7h9v9"/></svg>'
    : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17 7 7 17M16 17H7V8"/></svg>';
  byId('transaction-detail-title').textContent = direction === 'sent' ? 'Sent' : 'Received';
  const pill = byId('transaction-detail-pill');
  pill.classList.toggle('pending', !tx.confirmed);
  pill.querySelector('span').textContent = tx.confirmed ? 'Confirmed' : 'Unconfirmed';
  byId('transaction-detail-btc').textContent = balanceHidden
    ? '••••••••'
    : balanceInSats ? `${sign}${amountSats.toLocaleString()}` : `${sign}${(amountSats / 100_000_000).toFixed(8)}`;
  byId('transaction-detail-btc').style.color = direction === 'sent' ? '#fb7185' : '#38bdf8';
  byId('transaction-detail-unit').textContent = balanceInSats ? 'sats' : coinUnit(tx.networkId || activeNetworkId);
  byId('transaction-detail-usd').textContent = balanceHidden ? '••••' : usdForSats(amountSats) ? `${usdForSats(amountSats)} USD` : '';
  byId('transaction-detail-usd').hidden = !byId('transaction-detail-usd').textContent;
  byId('transaction-detail-status').textContent = tx.confirmed ? (tx.confirmations ? `${tx.confirmations} confirmations` : 'Confirmed') : 'Waiting for a block';
  byId('transaction-detail-status-sub').textContent = tx.confirmed && tx.blockHeight ? `Block ${Number(tx.blockHeight).toLocaleString()}` : tx.confirmed ? '' : 'No confirmations yet';
  byId('transaction-detail-date-label').textContent = tx.confirmed ? 'Date' : 'First seen';
  byId('transaction-detail-date').textContent = `${new Date(transactionSortTime(tx) || Date.now()).toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })}`;
  const fee = tx.feeSats == null ? NaN : Number(tx.feeSats);
  byId('transaction-detail-fee').textContent = balanceHidden ? '•••• sats' : Number.isSafeInteger(fee) && fee >= 0 ? sats(fee) : 'Unavailable';
  byId('transaction-detail-fee-usd').textContent = !balanceHidden && Number.isSafeInteger(fee) && fee >= 0 ? usdForSats(fee) : '';
  byId('transaction-detail-txid').textContent = compactAddress(tx.txid);
  byId('transaction-detail-txid').title = tx.txid;
  byId('transaction-detail-explorer').href = `${explorerTxBases[tx.networkId || activeNetworkId]}${encodeURIComponent(tx.txid)}`;
}

function renderVaults() {
  currentLocks = allLocks.filter((lock) => lock.networkId === activeNetworkId);
  renderHistory();
  renderBalance();
}

async function loadLocks({ isCurrent = () => true, walletEpoch = null } = {}) {
  let pendingWrites;
  do {
    pendingWrites = storageWriteQueue;
    await pendingWrites.catch(() => {});
  } while (pendingWrites !== storageWriteQueue);
  const snapshotRevision = networkSnapshotRevision;
  let historyRevision = historyStorageRevision;
  const [lockResult, initialStored] = await Promise.all([
    sendMessage({ type: 'pqsb:get-locks', ...(typeof walletEpoch === 'string' ? { walletDataEpoch: walletEpoch } : {}) }),
    chrome.storage.local.get([HISTORY_KEY, SNAPSHOT_KEY]),
  ]);
  let stored = initialStored;
  while (historyRevision !== historyStorageRevision) {
    if (!isCurrent()) return allLocks;
    historyRevision = historyStorageRevision;
    stored = await chrome.storage.local.get([HISTORY_KEY, SNAPSHOT_KEY]);
  }
  if (!isCurrent()) return allLocks;
  if (!lockResult?.ok) throw new Error(lockResult?.error || 'Could not unlock vault records.');
  if (typeof lockResult.walletDataEpoch !== 'string'
    || (typeof walletEpoch === 'string' && lockResult.walletDataEpoch !== walletEpoch)) {
    throw new Error('The wallet changed while loading. Reload Poqum and try again.');
  }
  const previousWalletDataEpoch = walletDataEpoch;
  walletDataEpoch = lockResult.walletDataEpoch;
  if (previousWalletDataEpoch !== walletDataEpoch) {
    unsavedConfirmations.clear();
    confirmationObservations.clear();
    historyConfirmationChecks.clear();
  }
  const saved = lockResult.locks && typeof lockResult.locks === 'object' && !Array.isArray(lockResult.locks) ? lockResult.locks : {};
  allLocks = Object.values(saved).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  if (snapshotRevision === networkSnapshotRevision) {
    networkSnapshots = stored[SNAPSHOT_KEY] && typeof stored[SNAPSHOT_KEY] === 'object' && !Array.isArray(stored[SNAPSHOT_KEY]) ? stored[SNAPSHOT_KEY] : {};
  }
  const savedHistory = stored[HISTORY_KEY] && typeof stored[HISTORY_KEY] === 'object' ? stored[HISTORY_KEY] : {};
  reconcileHistoryStorage(savedHistory);
  const cachedHistory = networkSnapshots[activeNetworkId]?.history;
  const history = Array.isArray(savedHistory[activeNetworkId]) ? savedHistory[activeNetworkId] : Array.isArray(cachedHistory) ? cachedHistory : [];
  activity = applyUnsavedConfirmations(history, activeNetworkId, unsavedConfirmations, confirmationObservations)
    .sort(compareHistoryActivity)
    .slice(0, 10);
  renderVaults();
  return allLocks;
}

async function refreshBalances({ networkId = activeNetworkId, networkOnly = false, showChecking = true,
  walletEpoch = walletDataEpoch } = {}) {
  const historyNetworkId = networkId;
  const refreshWalletEpoch = walletEpoch;
  const finishObservation = historyObservationScopes.begin(historyNetworkId);
  const requestId = ++refreshGeneration;
  historyRefreshRequests.set(historyNetworkId, requestId);
  const isLatestHistoryRefresh = () => historyRefreshRequests.get(historyNetworkId) === requestId
    && walletDataEpoch === refreshWalletEpoch;
  const indicatorRequestId = historyNetworkId === activeNetworkId ? ++refreshIndicatorRequestGeneration : null;
  const refreshController = new AbortController();
  const refreshTimeout = setTimeout(() => refreshController.abort(), 20_000);
  if (indicatorRequestId !== null) setRefreshIndicator('refreshing', { showChecking });
  void refreshBitcoinPrice();
  try {
    const refreshObservation = await beginHistoryObservation(refreshWalletEpoch);
    const lockResult = await sendMessageWithTimeout(
      { type: 'pqsb:get-locks', walletDataEpoch: refreshWalletEpoch },
      20_000,
      'Refresh timed out.',
    );
    if (!lockResult?.ok || lockResult.walletDataEpoch !== refreshWalletEpoch) {
      throw new Error(lockResult?.error || 'The wallet changed during refresh. Reload Poqum and try again.');
    }
    const locks = lockResult.locks && typeof lockResult.locks === 'object' ? lockResult.locks : {};
    const allRefreshLocks = Object.values(locks);
    if (!networkOnly) {
      for (const otherNetwork of new Set(allRefreshLocks.map((lock) => lock.networkId))) {
        if (otherNetwork !== historyNetworkId) void refreshBalances({ networkId: otherNetwork, networkOnly: true, showChecking: false });
      }
    }
    const lockList = allRefreshLocks.filter((lock) => lock.networkId === historyNetworkId);
    const providerPreferenceResult = await chrome.storage.session.get(BALANCE_PROVIDER_PREFERENCE_KEY).catch(() => ({}));
    const providerPreferences = providerPreferenceResult[BALANCE_PROVIDER_PREFERENCE_KEY]
      && typeof providerPreferenceResult[BALANCE_PROVIDER_PREFERENCE_KEY] === 'object'
      ? providerPreferenceResult[BALANCE_PROVIDER_PREFERENCE_KEY]
      : {};
    const providerIndexes = Object.fromEntries([...new Set(lockList.map((lock) => lock.networkId))].map((id) => [
      id,
      Number.isInteger(providerPreferences[id]) && providerPreferences[id] >= 0
        ? providerPreferences[id] % balanceProviderBases.length
        : 0,
    ]));
    const results = await Promise.allSettled(lockList.map(async (lock) => {
      const supersededResult = () => ({
        lock, txs: [], historyError: false, balanceError: false, balanceProviderError: false, superseded: true,
      });
      if (!isLatestHistoryRefresh()) return supersededResult();
      const providerIndex = providerIndexes[lock.networkId] || 0;
      const providerName = balanceProviderNames[providerIndex];
      const base = balanceProviderBases[providerIndex]?.[lock.networkId];
      if (!base) throw new Error(`Unsupported network for ${lock.address}.`);
      const loadTransactions = async (path) => {
        const response = await fetch(`${base}/address/${encodeURIComponent(lock.address)}/${path}`, { cache: 'no-store', signal: refreshController.signal });
        if (!response.ok) throw new Error(`${providerName} returned HTTP ${response.status}.`);
        const transactions = await response.json();
        if (!Array.isArray(transactions) || transactions.some((tx) => !tx || typeof tx.txid !== 'string'
          || !Array.isArray(tx.vin) || !Array.isArray(tx.vout) || typeof tx.status?.confirmed !== 'boolean'
          || (tx.status.confirmed && !isConfirmedStatus(tx.status)))) {
          throw new Error('Invalid transaction history response.');
        }
        return transactions.map((tx) => ({ ...tx, confirmationObservedAt: refreshObservation }));
      };
      const historyRequest = Promise.allSettled([loadTransactions('txs'), loadTransactions('txs/mempool')]);
      let balanceError = false;
      let balanceProviderError = false;
      try {
      let stats;
      try {
        const addressResponse = await fetch(`${base}/address/${encodeURIComponent(lock.address)}`, { cache: 'no-store', signal: refreshController.signal });
        if (!addressResponse.ok) throw new Error(`${providerName} returned HTTP ${addressResponse.status}.`);
        stats = await addressResponse.json();
        if (!stats || typeof stats !== 'object') throw new Error('Invalid balance response.');
      } catch (error) {
        balanceProviderError = true;
        throw error;
      }
      const confirmed = (stats.chain_stats?.funded_txo_sum || 0) - (stats.chain_stats?.spent_txo_sum || 0);
      const unconfirmed = (stats.mempool_stats?.funded_txo_sum || 0) - (stats.mempool_stats?.spent_txo_sum || 0);
      if (!isLatestHistoryRefresh()) return supersededResult();
      lock.balance = { confirmed, unconfirmed, checkedAt: new Date().toISOString() };
      const balanceSaved = await sendMessage({ type: 'pqsb:update-lock-state', lockId: lock.id, balance: lock.balance,
        walletDataEpoch: refreshWalletEpoch });
      if (!balanceSaved?.ok) throw new Error(balanceSaved?.error || 'Could not save refreshed vault balance.');
      if (!isLatestHistoryRefresh()) return supersededResult();
      await persistNetworkState(locks, lock.networkId, undefined, refreshWalletEpoch);
      if (!isLatestHistoryRefresh()) return supersededResult();
      try {
        const utxoResponse = await fetch(`${base}/address/${encodeURIComponent(lock.address)}/utxo`, { cache: 'no-store', signal: refreshController.signal });
        if (utxoResponse.ok) {
          const utxos = await utxoResponse.json();
          if (!isLatestHistoryRefresh()) return supersededResult();
          lock.confirmedUtxos = Array.isArray(utxos) ? utxos.filter((utxo) => utxo.status?.confirmed && Number.isSafeInteger(utxo.value) && utxo.value > 0) : [];
          const utxosSaved = await sendMessage({ type: 'pqsb:update-lock-state', lockId: lock.id,
            confirmedUtxos: lock.confirmedUtxos, walletDataEpoch: refreshWalletEpoch });
          if (!utxosSaved?.ok) throw new Error(utxosSaved?.error || 'Could not save refreshed vault outputs.');
          if (!isLatestHistoryRefresh()) return supersededResult();
          await persistNetworkState(locks, lock.networkId, undefined, refreshWalletEpoch);
        }
      } catch {
        // A UTXO lookup failure must not discard a successfully refreshed balance.
        if (refreshController.signal.aborted) throw new Error('Refresh timed out.');
      }
      } catch {
        balanceError = true;
      }
      const [chainResult, mempoolResult] = await historyRequest;
        const chainTxs = chainResult.status === 'fulfilled' && Array.isArray(chainResult.value) ? chainResult.value : [];
        const mempoolTxs = mempoolResult.status === 'fulfilled' && Array.isArray(mempoolResult.value) ? mempoolResult.value : [];
        const historyError = chainResult.status === 'rejected' || mempoolResult.status === 'rejected';
        const txs = [...chainTxs, ...mempoolTxs];
      return { lock, txs, historyError, balanceError, balanceProviderError };
    }));
    if (!isLatestHistoryRefresh()) return false;
    const failedProviderNetworks = new Set();
    results.forEach((result, index) => {
      if (result.status === 'rejected' || result.value.historyError || result.value.balanceProviderError) failedProviderNetworks.add(lockList[index].networkId);
    });
    if (failedProviderNetworks.size && isLatestHistoryRefresh()) {
      const nextProviderPreferences = { ...providerPreferences };
      for (const failedNetworkId of failedProviderNetworks) {
        nextProviderPreferences[failedNetworkId] = (providerIndexes[failedNetworkId] + 1) % balanceProviderBases.length;
      }
      try { await chrome.storage.session.set({ [BALANCE_PROVIDER_PREFERENCE_KEY]: nextProviderPreferences }); } catch {}
    }
    const selectedNetworkFailures = results.filter((result, index) => lockList[index].networkId === historyNetworkId
      && (result.status === 'rejected' || result.value?.historyError || result.value?.balanceError)).length;
    const relevantResults = results.filter((result) => result.status === 'fulfilled' && result.value.lock.networkId === historyNetworkId);
    let refreshedHistory = null;
    let savedConfirmationMarkers = null;
    {
      const historyData = await chrome.storage.local.get(HISTORY_KEY);
      if (!isLatestHistoryRefresh()) return false;
      const savedHistory = historyData[HISTORY_KEY] && typeof historyData[HISTORY_KEY] === 'object' ? historyData[HISTORY_KEY] : {};
      reconcileHistoryStorage(savedHistory);
      const storedHistory = savedHistory[historyNetworkId];
      const snapshotHistory = networkSnapshots[historyNetworkId]?.history;
      const previousHistory = applyUnsavedConfirmations((Array.isArray(storedHistory) ? storedHistory
        : Array.isArray(snapshotHistory) ? snapshotHistory : []).filter((tx) => tx?.txid && historyDirection(tx)),
      historyNetworkId, unsavedConfirmations, confirmationObservations);
      const previousByTxid = new Map(previousHistory.map((tx) => [tx.txid, tx]));
      const previousSentByTxid = new Map(previousHistory
        .filter((tx) => historyDirection(tx) === 'sent')
        .map((tx) => [tx.txid, tx]));
      const byTxid = new Map();
      const networkLocks = lockList.filter((lock) => lock.networkId === historyNetworkId);
      const ownedAddresses = new Set(networkLocks.map((lock) => lock.address));
      const ownedLocksByAddress = new Map(networkLocks.map((lock) => [lock.address, lock]));
      for (const result of relevantResults) {
        const { txs } = result.value;
        for (const tx of Array.isArray(txs) ? txs : []) {
          const walletInputSats = (tx.vin || []).reduce((sum, input) => sum
            + (ownedAddresses.has(input.prevout?.scriptpubkey_address) ? Number(input.prevout?.value || 0) : 0), 0);
          const walletOutputSats = (tx.vout || []).reduce((sum, output) => sum
            + (ownedAddresses.has(output.scriptpubkey_address) ? Number(output.value || 0) : 0), 0);
          const externalOutputSats = (tx.vout || []).reduce((sum, output) => sum
            + (!ownedAddresses.has(output.scriptpubkey_address) ? Number(output.value || 0) : 0), 0);
          const entry = {
            txid: tx.txid,
            confirmationObservedAt: tx.confirmationObservedAt,
            walletInputSats,
            walletOutputSats,
            externalOutputSats,
            vout: tx.vout,
            feeSats: tx.fee != null && Number.isSafeInteger(Number(tx.fee)) && Number(tx.fee) >= 0 ? Number(tx.fee) : null,
            confirmed: isConfirmedStatus(tx.status),
            blockTime: Number(tx.status?.block_time || 0),
            blockHeight: Number(tx.status?.block_height || 0),
          };
          if (isConfirmedStatus(tx.status)) {
            entry.confirmed = true;
            entry.blockTime = Math.max(entry.blockTime, Number(tx.status?.block_time || 0));
          }
          byTxid.set(tx.txid, selectHistoryObservation(byTxid.get(tx.txid), entry));
        }
      }
      const freshActivity = [...byTxid.values()].flatMap((tx) => {
        const previousSent = previousSentByTxid.get(tx.txid);
        const common = {
          txid: tx.txid,
          networkId: historyNetworkId,
          confirmed: tx.confirmed,
          blockTime: tx.blockTime,
          blockHeight: tx.blockHeight || 0,
          feeSats: tx.feeSats,
          feeRevision: tx.feeSats != null ? refreshObservation : undefined,
          metadataRevision: refreshObservation,
          firstSeen: previousByTxid.get(tx.txid)?.firstSeen || (tx.confirmed ? 0 : Date.now()),
        };
        if (tx.walletInputSats > 0 && tx.walletOutputSats > 0 && tx.externalOutputSats === 0) {
          const transferSats = inferSelfTransferAmount(tx, previousSent, ownedAddresses, ownedLocksByAddress);

          // If this wallet cannot identify the intended self-recipient, avoid
          // displaying input totals as the amount the user chose to send.
          if (!transferSats) return [];
          return [
            { ...common, direction: 'sent', amountSats: transferSats, netSats: -transferSats },
            { ...common, direction: 'received', amountSats: transferSats, netSats: transferSats },
          ];
        }
        if (tx.walletInputSats > 0 && tx.externalOutputSats > 0) {
          return [{ ...common, direction: 'sent', amountSats: tx.externalOutputSats, netSats: tx.walletOutputSats - tx.walletInputSats }];
        }
        if (tx.walletOutputSats > 0) {
          return [{ ...common, direction: 'received', amountSats: tx.walletOutputSats, netSats: tx.walletOutputSats }];
        }
        return [];
      }).filter((tx) => Number.isSafeInteger(tx.amountSats) && tx.amountSats > 0);
      for (const tx of freshActivity) {
        const listed = byTxid.get(tx.txid);
        if (!recordHistoryListObservation(historyNetworkId, tx, previousByTxid.get(tx.txid),
          unsavedConfirmations, confirmationObservations, listed?.confirmationObservedAt) && listed) {
          listed.confirmationConflict = true;
        }
      }
      const historyKey = (tx) => `${tx.txid}:${historyDirection(tx)}`;
      const mergedHistory = mergeHistoryPreservingConfirmation(freshActivity, previousHistory);
      for (const tx of mergedHistory.values()) {
        if (byTxid.get(tx.txid)?.confirmationConflict) tx.confirmationNeedsRecheck = true;
      }
      for (const tx of Array.isArray(previousHistory) ? previousHistory : []) {
        if (!mergedHistory.has(historyKey(tx))) mergedHistory.set(historyKey(tx), {
          ...tx,
          firstSeen: tx.firstSeen || (tx.confirmed ? 0 : Date.now()),
          confirmationNeedsRecheck: false,
        });
      }
      await recheckHistoryConfirmations([...mergedHistory.values()], {
        networkId: historyNetworkId,
        confirmations: unsavedConfirmations,
        observations: confirmationObservations,
        isCurrent: isLatestHistoryRefresh,
        shouldCheck: (tx) => tx.confirmationNeedsRecheck || !byTxid.has(tx.txid),
        nextObservation: () => refreshObservation,
        fetchStatus: (txid) => fetchJsonWithTimeout(
          `${apiBases[historyNetworkId]}/tx/${encodeURIComponent(txid)}/status`,
          7_000, 'cached transaction status', 'Mempool.space', refreshController.signal,
        ),
      });
      for (const tx of mergedHistory.values()) delete tx.confirmationNeedsRecheck;
      const nextHistory = applyUnsavedConfirmations([...mergedHistory.values()], historyNetworkId, unsavedConfirmations, confirmationObservations)
        .sort(compareHistoryActivity);
      savedConfirmationMarkers = new Map(unsavedConfirmations);
      let candidates = [];
      let updated = await writeHistoryUpdate(historyNetworkId, {
        entries: nextHistory, base: Array.isArray(storedHistory) ? storedHistory : [], refreshRevision: refreshObservation,
        refreshComplete: networkLocks.length > 0 && selectedNetworkFailures === 0,
      }, { onRevalidationCandidates: (rows) => { candidates = rows; }, walletEpoch: refreshWalletEpoch });
      if (!isLatestHistoryRefresh()) return false;
      for (let offset = 0; offset < candidates.length && !refreshController.signal.aborted; offset += 10) {
        const revision = await beginHistoryObservation(refreshWalletEpoch);
        const checks = await Promise.allSettled(candidates.slice(offset, offset + 10).map(async (tx) => {
          const status = await fetchJsonWithTimeout(
            `${apiBases[historyNetworkId]}/tx/${encodeURIComponent(tx.txid)}/status`,
            7_000, 'compacted transaction status', 'Mempool.space', refreshController.signal,
          );
          if (typeof status?.confirmed !== 'boolean'
            || (status.confirmed && !(Number.isSafeInteger(status.block_height) && status.block_height > 0))) return null;
          recordConfirmationObservation(historyNetworkId, {
            txid: tx.txid, confirmed: status.confirmed, blockHeight: status.block_height, blockTime: status.block_time,
          }, unsavedConfirmations, confirmationObservations, revision, { markUnsaved: false });
          return applyUnsavedConfirmations([tx], historyNetworkId, unsavedConfirmations, confirmationObservations)[0];
        }));
        const entries = checks.filter((check) => check.status === 'fulfilled' && check.value).map((check) => check.value);
        if (entries.length && isLatestHistoryRefresh()) {
          updated = await writeHistoryUpdate(historyNetworkId,
            { entries, refreshRevision: revision, refreshComplete: false }, { walletEpoch: refreshWalletEpoch });
        }
      }
      if (!isLatestHistoryRefresh()) return false;
      refreshedHistory = applyUnsavedConfirmations(updated, historyNetworkId, unsavedConfirmations, confirmationObservations);
      const retainedTxids = new Set(refreshedHistory.map((tx) => tx.txid));
      const submittedTxids = new Set(nextHistory.map((tx) => tx.txid));
      for (const txid of submittedTxids) {
        const key = confirmationKey(historyNetworkId, txid);
        const marker = savedConfirmationMarkers.get(key);
        const openDetails = activeTransactionDetails?.txid === txid
          && (activeTransactionDetails.networkId || activeNetworkId) === historyNetworkId;
        // A successful history write may deliberately discard older rows.
        if (!retainedTxids.has(txid) && !openDetails && marker && unsavedConfirmations.get(key) === marker) {
          unsavedConfirmations.delete(key);
        }
      }
      if (activeNetworkId === historyNetworkId) activity = refreshedHistory;
    }
    if (!refreshController.signal.aborted) {
      await reconcileDappBroadcasts(lockList, refreshController.signal, refreshWalletEpoch).catch(() => {});
    }
    if (!isLatestHistoryRefresh()) return false;
    await persistNetworkState(locks, historyNetworkId, refreshedHistory ?? undefined, refreshWalletEpoch);
    for (const tx of refreshedHistory || []) {
      const key = confirmationKey(historyNetworkId, tx.txid);
      const marker = savedConfirmationMarkers?.get(key);
      if (marker && tx.confirmed === (marker.confirmed !== false)
        && tx.blockHeight === marker.blockHeight && tx.blockTime === marker.blockTime
        && unsavedConfirmations.get(key) === marker) unsavedConfirmations.delete(key);
    }
    if (activeNetworkId === historyNetworkId && isLatestHistoryRefresh()) {
      await loadLocks({ isCurrent: () => activeNetworkId === historyNetworkId && isLatestHistoryRefresh(), walletEpoch: refreshWalletEpoch });
    }
    if (settingsDrawer.classList.contains('is-open') && !byId('drawer-addresses').hidden) renderDrawerAddresses();
    if (indicatorRequestId === refreshIndicatorRequestGeneration && activeNetworkId === historyNetworkId) {
      const state = selectedNetworkFailures === 0 ? 'refreshed' : 'failed';
      setRefreshIndicator(state === 'refreshed' && byId('home-view').dataset.refreshIndicatorSuppressed === 'true'
        ? 'idle' : state);
    }
    return selectedNetworkFailures === 0;
  } catch {
    if (indicatorRequestId === refreshIndicatorRequestGeneration && activeNetworkId === historyNetworkId) {
      setRefreshIndicator('failed');
    }
    if (isLatestHistoryRefresh() && activeNetworkId === historyNetworkId) {
      await loadLocks({ isCurrent: () => isLatestHistoryRefresh() && activeNetworkId === historyNetworkId,
        walletEpoch: refreshWalletEpoch }).catch(() => {});
    }
    return false;
  } finally {
    clearTimeout(refreshTimeout);
    await finishObservation();
  }
}

async function reconcileDappBroadcasts(locks, signal = null, walletEpoch = walletDataEpoch) {
  const commitments = new Map();
  for (const lock of locks) {
    const commitment = lock.spendCommitment;
    if (!commitment?.requestId || !['signed', 'broadcast'].includes(commitment.state)
      || commitment.confirmed === true || !commitment.txid) continue;
    if (!commitments.has(commitment.txid)) commitments.set(commitment.txid, commitment);
  }
  const recentCommitments = [...commitments.values()]
    .sort((a, b) => {
      const lastCheckedA = Number(a.lastStatusCheckAt) || Date.parse(a.signedAt || '') || 0;
      const lastCheckedB = Number(b.lastStatusCheckAt) || Date.parse(b.signedAt || '') || 0;
      return lastCheckedA - lastCheckedB;
    })
    .slice(0, 10);
  await Promise.allSettled(recentCommitments.map(async (commitment) => {
    const networkId = commitment.networkId;
    if (!apiBases[networkId]) return;
    const lockIds = Array.isArray(commitment.lockIds) && commitment.lockIds.length
      ? commitment.lockIds
      : locks.filter((lock) => lock.spendCommitment?.txid === commitment.txid).map((lock) => lock.id);
    const checkedAt = Date.now();
    await sendMessage({ type: 'pqsb:mark-broadcast', lockIds, txid: commitment.txid, checkedAt, walletDataEpoch: walletEpoch });
    const status = await fetchJsonWithTimeout(
      `${apiBases[networkId]}/tx/${encodeURIComponent(commitment.txid)}/status`,
      7_000,
      'dApp transaction broadcast check',
      'Mempool.space',
      signal,
    );
    if (typeof status?.confirmed !== 'boolean') return;
    await sendMessage({
      type: 'pqsb:mark-broadcast',
      lockIds,
      txid: commitment.txid,
      confirmed: status.confirmed,
      checkedAt,
      blockHeight: Number(status.block_height || 0),
      blockTime: Number(status.block_time || 0),
      walletDataEpoch: walletEpoch,
    });
  }));
}

async function createVault({ reveal = true } = {}) {
  const button = byId('create');
  button.disabled = true;
  button.textContent = 'Creating vault…';
  byId('create-status').textContent = 'Generating fresh PQSB signing keys…';
  try {
    const stored = await chrome.storage.local.get(LEVEL_KEY);
    const candidateLevel = Number(stored[LEVEL_KEY]);
    const level = SUPPORTED_LEVELS.includes(candidateLevel) ? candidateLevel : defaultLevel;
    const result = await sendMessage({
      type: 'pqsb:create-lock', level, networkId: activeNetworkId,
      label: `PQSB vault · Level ${level}`,
    });
    if (!result?.ok) throw new Error(result?.error || 'Could not create the vault.');
    await loadLocks();
    byId('create-dialog').close();
    if (reveal) showReceive(result);
    return result;
  } catch (error) {
    byId('create-status').textContent = error instanceof Error ? error.message : 'Could not create the vault.';
    throw error;
  } finally {
    button.disabled = false;
    button.textContent = 'Create vault address';
  }
}

function showReceive(lock) {
  byId('receive-network-pill').textContent = networkNames[lock.networkId];
  byId('receive-network-pill').closest('.flow-network').dataset.network = lock.networkId;
  byId('receive-warning-text').textContent = `Send only ${networkNames[lock.networkId]} ${coinUnit(lock.networkId)}. This vault takes one deposit; the next Receive creates a fresh one.`;
  const addressNode = byId('receive-address');
  addressNode.dataset.address = lock.address;
  addressNode.setAttribute('aria-label', `Copy vault address ${lock.address}`);
  addressNode.replaceChildren();
  const groups = lock.address.match(/.{1,4}/g) || [lock.address];
  groups.forEach((group, index) => {
    const chunk = document.createElement('span');
    chunk.textContent = group;
    if (index === 0) chunk.className = 'address-prefix';
    if (index === groups.length - 1) chunk.className = 'address-suffix';
    addressNode.append(chunk);
  });
  byId('receive-explorer').href = `${explorerBases[lock.networkId]}${encodeURIComponent(lock.address)}`;
  byId('receive-status').textContent = '';
  byId('share-sheet').hidden = true;
  clearTimeout(receiveCopyResetTimer);
  renderReceiveCopyButton();
  const qrCanvas = byId('receive-qr');
  globalThis.QRCode.toCanvas(qrCanvas, lock.address, {
    width: 148, margin: 1, errorCorrectionLevel: 'H',
    color: { dark: '#0b0b14', light: '#ffffff' },
  }).then(() => {
    const context = qrCanvas.getContext('2d');
    const badge = 32;
    const left = (qrCanvas.width - badge) / 2;
    context.fillStyle = '#ffffff';
    context.beginPath();
    context.roundRect(left, left, badge, badge, 10);
    context.fill();
    const mark = new Image();
    mark.onload = () => context.drawImage(mark, left + 5, left + 5, badge - 10, badge - 10);
    mark.src = chrome.runtime.getURL('icons/pq-owl-mark.svg');
  }).catch(() => { byId('receive-status').textContent = 'Could not generate the address QR code. You can still copy the address.'; });
  showView('receive');
}

async function receive() {
  const reusable = availableReceiveLock(currentLocks);
  if (reusable) return showReceive(reusable);
  const created = await createVault({ reveal: false });
  showReceive(created);
}

function openCreate() {
  byId('create-network').textContent = networkNames[activeNetworkId];
  byId('create-level').textContent = `New vaults use PQSB level ${defaultLevel}.`;
  byId('create-status').textContent = '';
  byId('create-dialog').showModal();
}

function animateSendStep(direction) {
  const targets = ['send-recipient-section', 'send-amount-panel', 'send-summary', 'signing-progress', 'sent-result']
    .map(byId);
  for (const target of targets) {
    target.classList.remove('send-step-enter-forward', 'send-step-enter-backward');
  }
  const activeTargets = targets.filter((target) => !target.hidden);
  requestAnimationFrame(() => {
    for (const target of activeTargets) target.classList.add(`send-step-enter-${direction}`);
  });
}

function canEditSendRecipient() {
  return !dappPaymentRequestId && ['recipient', 'amount', 'review'].includes(sendStage);
}

function setStage(stage) {
  const sendView = byId('send-view');
  const previousStep = Number(sendView.dataset.step || 0);
  const shouldAnimateStep = !sendView.hidden && previousStep > 0;
  if (stage !== sendStage && !byId('fee-picker').hidden) closeFeePicker(false);
  if (stage !== 'recipient' && recipientMode === 'scanning') {
    stopQrCamera();
    recipientMode = 'entry';
  }
  sendStage = stage;
  byId('edit-recipient').disabled = !canEditSendRecipient();
  if (stage === 'recipient') {
    byId('edit-recipient').setAttribute('aria-current', 'step');
    byId('edit-recipient').setAttribute('aria-label', localization.t('Recipient'));
  } else {
    byId('edit-recipient').removeAttribute('aria-current');
  }
  const steps = { recipient: 1, amount: 2, review: 3, search: 4, submitting: 4, broadcast: 4 };
  const step = steps[stage] || 1;
  byId('send-view').dataset.step = String(step);
  byId('send-view').dataset.stage = stage;
  byId('signing-progress').setAttribute('aria-label', stage === 'submitting' ? 'Submitting Bitcoin transaction' : 'Finding a valid PQSB spend');
  byId('send-back').hidden = Boolean(dappPaymentRequestId) || ['search', 'submitting', 'broadcast'].includes(stage);
  byId('send-back').setAttribute('aria-label', stage === 'recipient' ? 'Back to wallet' : 'Back to previous send step');
  const isRecipientStage = stage === 'recipient';
  const showingQrPermission = isRecipientStage && recipientMode === 'permission';
  const showingQrScanner = isRecipientStage && recipientMode === 'scanning';
  byId('send-recipient-section').hidden = !isRecipientStage;
  byId('send-recipient-section').setAttribute('aria-labelledby', showingQrPermission ? 'qr-permission-heading' : showingQrScanner ? 'qr-scanner-heading' : 'recipient-heading');
  byId('recipient-entry-state').hidden = !isRecipientStage || recipientMode !== 'entry';
  byId('qr-permission-state').hidden = !showingQrPermission;
  byId('qr-scanner-state').hidden = !showingQrScanner;
  byId('send-amount-panel').hidden = stage !== 'amount';
  byId('continue-recipient').hidden = !isRecipientStage || recipientMode !== 'entry';
  byId('cancel-qr-scan').hidden = !isRecipientStage || recipientMode === 'entry';
  byId('preview-spend').hidden = stage !== 'amount';
  byId('send-summary').hidden = stage !== 'review';
  if (stage === 'review' && dappPaymentRequestId) {
    renderDappReviewFiatQuote();
    if (!freshFiatPrice(fiatPrices.get('USD'), BTC_PRICE_CACHE_TTL_MS)) refreshVisibleFiatQuotes();
  }
  byId('sign-spend').hidden = stage !== 'review';
  byId('retry-submit').hidden = stage !== 'submitting' || !currentSpend?.submissionFailed;
  byId('start-new-send').hidden = stage !== 'submitting' || !sendRecoveryAvailable || !currentSpend?.submissionFailed;
  byId('done-send').hidden = stage !== 'broadcast';
  byId('sent-result').hidden = stage !== 'broadcast';
  byId('signing-progress').hidden = !['search', 'submitting'].includes(stage);
  const submitting = stage === 'submitting';
  const paymentSite = dappPaymentDetails ? new URL(dappPaymentDetails.origin).host : '';
  byId('submit-progress-title').textContent = submitting
    ? dappPaymentRequestId ? 'Returning signed transaction' : 'Submitting transaction'
    : 'Finding a valid PQSB spend';
  byId('signing-status-message').textContent = submitting
    ? dappPaymentRequestId
      ? `Sending the signed transaction to ${paymentSite}. The dApp will broadcast it.`
      : 'Signing and sending to the network. Almost there.'
    : dappPaymentRequestId
      ? 'Searching PQSB transaction values for the payment you approved. Keep this window open.'
      : 'Searching PQSB transaction values. Keep this window open.';
  if (dappPaymentRequestId) byId('dapp-payment-context').hidden = ['search', 'submitting', 'broadcast'].includes(stage);
  byId('signing-key-icon').hidden = submitting;
  byId('submitting-arrow-icon').hidden = !submitting;
  byId('send-status').hidden = submitting;
  if (stage === 'search') renderTryCounter(currentSpend?.tries || 0);
  byId('send-error').hidden = ['search', 'submitting'].includes(stage);
  byId('cancel-spend').hidden = stage !== 'search';
  byId('reject-dapp-payment').hidden = !dappPaymentRequestId || ['search', 'submitting', 'broadcast'].includes(stage);
  byId('sign-spend').childNodes[0].textContent = dappPaymentRequestId ? 'Approve & sign ' : 'Sign and submit ';
  if (shouldAnimateStep && step !== previousStep) {
    animateSendStep(step > previousStep ? 'forward' : 'backward');
  } else {
    for (const id of ['send-recipient-section', 'send-amount-panel', 'send-summary', 'signing-progress', 'sent-result']) {
      byId(id).classList.remove('send-step-enter-forward', 'send-step-enter-backward');
    }
  }
}

function compactSizeLength(value) {
  return value < 0xfd ? 1 : value <= 0xffff ? 3 : value <= 0xffff_ffff ? 5 : 9;
}

function estimatePqsbWitnessBytes(lock) {
  const parsed = lock.lock || {};
  const scriptBytes = typeof parsed.script === 'string' ? Math.floor(parsed.script.length / 2) : 0;
  const slots = Array.isArray(parsed.limits) ? parsed.limits.length : 0;
  const pins = Number.isSafeInteger(parsed.pins) ? parsed.pins : 0;
  if (!scriptBytes || !slots) return 4_700;
  const itemLengths = [73];
  for (let index = 0; index < slots; index += 1) {
    if (index < pins) itemLengths.push(32);
    itemLengths.push(73, 33, 73, 33, 2);
  }
  const stackBytes = compactSizeLength(itemLengths.length)
    + itemLengths.reduce((total, length) => total + compactSizeLength(length) + length, 0);
  return stackBytes + compactSizeLength(scriptBytes) + scriptBytes;
}

function estimateSpendVsize(locks, outputCount = 2) {
  if (!locks.length) return 0;
  const inputCount = locks.length;
  // Each output is conservatively budgeted for a 34-byte witness script hash.
  const strippedBytes = 4 + compactSizeLength(inputCount) + inputCount * 41 + 1 + outputCount * 43 + 4;
  const witnessBytes = 2 + locks.reduce((total, lock) => total + estimatePqsbWitnessBytes(lock), 0);
  return Math.ceil((strippedBytes * 4 + witnessBytes) / 4);
}

function estimateSpendFee(locks, outputCount = 2) {
  return estimateSpendFeeAtRate(locks, outputCount, sendFeeRate);
}

function estimateSpendFeeAtRate(locks, outputCount, feeRate) {
  return Math.max(1_000, Math.ceil(Math.max(1, feeRate) * estimateSpendVsize(locks, outputCount)));
}

function getSingleSpendableOutput(lock) {
  if (!Array.isArray(lock.confirmedUtxos)) return null;
  const outputs = lock.confirmedUtxos.filter((utxo) => utxo?.status?.confirmed
    && typeof utxo.txid === 'string' && /^[0-9a-f]{64}$/i.test(utxo.txid)
    && Number.isSafeInteger(utxo.vout) && utxo.vout >= 0
    && Number.isSafeInteger(utxo.value) && utxo.value > 0);
  return outputs.length === 1 ? outputs[0] : null;
}

function spendableValueSats(lock) {
  return Number(getSingleSpendableOutput(lock)?.value || 0);
}

function getFundedSpendLocks(preferredLockId = null) {
  const funded = currentLocks
    .filter((lock) => lock.networkId === activeNetworkId
      && spendableValueSats(lock) > 0 && !lock.spentBy && !lock.lock?.spent_by && !lock.spendCommitment
      && supportsMultiVaultSpend(lock))
    .sort((a, b) => spendableValueSats(b) - spendableValueSats(a));
  if (preferredLockId) {
    const index = funded.findIndex((lock) => lock.id === preferredLockId);
    if (index > 0) funded.unshift(funded.splice(index, 1)[0]);
  }
  return funded.slice(0, 16);
}

function findSignedSpendRecovery() {
  const committedLock = currentLocks.find((lock) => lock.spendCommitment?.state === 'signed'
    && !lock.spendCommitment.requestId && lock.spendCommitment.signedTransactionHex);
  if (!committedLock) return null;
  const commitment = committedLock.spendCommitment;
  const ids = Array.isArray(commitment.lockIds) && commitment.lockIds.length
    ? commitment.lockIds
    : currentLocks.filter((lock) => lock.spendCommitment?.txid === commitment.txid).map((lock) => lock.id);
  const locks = ids.map((id) => currentLocks.find((lock) => lock.id === id));
  if (!locks.length || locks.some((lock) => !lock || lock.spendCommitment?.txid !== commitment.txid)) return null;
  if (!['mainnet', 'testnet4'].includes(commitment.networkId || committedLock.networkId)) return null;
  const recoveryMetadataAvailable = typeof commitment.destination === 'string'
    && Number.isSafeInteger(Number(commitment.amountSats)) && Number.isSafeInteger(Number(commitment.feeSats));
  return {
    lock: committedLock,
    inputs: locks.map((lock) => ({ lock })),
    signedTx: commitment.signedTransactionHex,
    txid: commitment.txid,
    recipientSats: recoveryMetadataAvailable ? Number(commitment.amountSats) : 0,
    feeSats: recoveryMetadataAvailable ? Number(commitment.feeSats) : 0,
    destination: recoveryMetadataAvailable ? commitment.destination : '',
    networkId: commitment.networkId || committedLock.networkId,
    recoveryMetadataAvailable,
    submissionFailed: true,
    networkAccepted: false,
  };
}

function chooseSpendPlan(amountSats = null, preferredLockId = null, allowNoChange = false, feeRate = sendFeeRate) {
  const funded = getFundedSpendLocks(preferredLockId);
  if (!funded.length) return { locks: [], total: 0, fee: 0, canCover: false };
  if (amountSats === null) {
    const outputCount = allowNoChange ? 1 : 2;
    const lock = funded.find((candidate) => spendableValueSats(candidate) >= estimateSpendFeeAtRate([candidate], outputCount, feeRate) + 547) || funded[0];
    const total = spendableValueSats(lock);
    const fee = estimateSpendFeeAtRate([lock], outputCount, feeRate);
    return { locks: [lock], total, fee, canCover: total >= fee + 547 };
  }
  const outputCount = allowNoChange ? 1 : 2;
  const minChange = allowNoChange ? 0 : 546;
  for (const lock of funded) {
    const locks = [lock];
    const total = spendableValueSats(lock);
    const fee = estimateSpendFeeAtRate(locks, outputCount, feeRate);
    if (total >= amountSats + fee + minChange) return { locks, total, fee, canCover: true };
  }
  const locks = [];
  let total = 0;
  let fee = 0;
  for (const lock of funded) {
    locks.push(lock);
    total += spendableValueSats(lock);
    fee = estimateSpendFeeAtRate(locks, outputCount, feeRate);
    if (total >= amountSats + fee + minChange) return { locks, total, fee, canCover: true };
  }
  return { locks, total, fee, canCover: false };
}

function getMaximumSpend(feeRate = sendFeeRate) {
  const locks = getFundedSpendLocks();
  const singleMaximum = locks.reduce((maximum, lock) => Math.max(
    maximum,
    maximumRecipientSats(spendableValueSats(lock), estimateSpendFeeAtRate([lock], 1, feeRate)),
  ), 0);
  let multiTotal = 0;
  let multiMaximum = 0;
  const selected = [];
  for (const lock of locks) {
    selected.push(lock);
    multiTotal += spendableValueSats(lock);
    multiMaximum = Math.max(multiMaximum, maximumRecipientSats(multiTotal, estimateSpendFeeAtRate(selected, 1, feeRate)));
  }
  return Math.max(singleMaximum, multiMaximum, 0);
}

function refreshMaxSpendAmount() {
  if (currentSpend?.maxSpend) byId('send-amount').value = formatSendAmount(getMaximumSpend());
}

function renderSendFeeFiat() {
  const element = byId('send-fee-fiat');
  const price = activeNetworkId === 'mainnet' ? fiatPrices.get(selectedCurrency)?.price || 0 : 0;
  const fiat = sendFeeEstimateReady && currentSpend && currentSpend.lock.networkId === activeNetworkId
    ? formatFiatSats(sendFeeEstimateSats, selectedCurrency, price, { allowZero: activeNetworkId !== 'mainnet' })
    : '';
  element.textContent = fiat;
  element.hidden = !fiat;
}

function renderFeeOptionFiat(tier, fee) {
  const element = byId(`fee-${tier}-fiat`);
  const price = activeNetworkId === 'mainnet' ? fiatPrices.get(selectedCurrency)?.price || 0 : 0;
  const fiat = currentSpend && currentSpend.lock.networkId === activeNetworkId
    ? formatFiatSats(fee, selectedCurrency, price, { allowZero: activeNetworkId !== 'mainnet' })
    : '';
  element.textContent = fiat;
  element.hidden = !fiat;
}

function refreshFeeOptionFiat() {
  for (const tier of ['slow', 'normal', 'fast']) {
    const value = byId(`fee-${tier}-value`);
    if (value.dataset.feeSats !== undefined) renderFeeOptionFiat(tier, Number(value.dataset.feeSats));
  }
}

function renderAmountStep() {
  const amountValue = parseSendAmount(byId('send-amount').value);
  const plan = chooseSpendPlan(amountValue, currentSpend?.preferredLockId, currentSpend?.maxSpend === true);
  const lock = plan.locks[0] || currentSpend?.lock || null;
  const maxAmount = getMaximumSpend();
  if (currentSpend) {
    if (lock) currentSpend.lock = lock;
    currentSpend.sourceCanCover = maxAmount > 0;
    currentSpend.selectedLocks = plan.locks;
  }
  const amount = amountValue || 0;
  const amountInput = byId('send-amount');
  amountInput.inputMode = balanceInSats ? 'numeric' : 'decimal';
  const amountText = amountInput.value || amountInput.placeholder;
  const amountLine = amountInput.closest('.amount-entry-line');
  const availableWidth = Math.max(80, amountLine.clientWidth - 8);
  const baseFontSize = 60;
  const estimatedWidthAtBaseSize = amountText.length * baseFontSize * 0.66;
  const fontSize = Math.min(baseFontSize, baseFontSize * (availableWidth - 12) / Math.max(1, estimatedWidthAtBaseSize));
  amountInput.style.fontSize = `${Math.max(28, fontSize)}px`;
  amountInput.style.width = '100%';
  const recipientAddress = byId('destination').value.trim();
  const showRecipientEdges = recipientAddress.length > 12;
  byId('recipient-preview-prefix').textContent = showRecipientEdges ? recipientAddress.slice(0, 6) : recipientAddress;
  byId('recipient-preview-suffix').textContent = showRecipientEdges ? recipientAddress.slice(-4) : '';
  byId('recipient-preview-ellipsis').hidden = !showRecipientEdges;
  byId('edit-recipient').setAttribute('aria-label', recipientAddress ? `Edit recipient ${recipientAddress}` : 'Edit recipient');
  byId('send-amount-unit').textContent = balanceInSats ? 'sats' : coinUnit(lock?.networkId);
  byId('amount-btc-equivalent').textContent = balanceInSats
    ? `≈ ${formatCoinAmount(amount)} ${coinUnit(lock?.networkId)}`
    : `≈ ${amount.toLocaleString()} sats`;
  byId('amount-chips').hidden = true;
  byId('amount-available-row').hidden = Boolean(dappPaymentRequestId);
  byId('amount-available-sats').textContent = maxAmount.toLocaleString();
  byId('amount-available-max').disabled = !sendFeeEstimateReady || maxAmount <= 0;
  if (dappPaymentRequestId) {
    const fiat = usdForSats(amount, lock?.networkId || activeNetworkId);
    byId('dapp-payment-fiat').textContent = fiat;
    byId('dapp-payment-fiat').hidden = !fiat;
  }
  sendFeeEstimateSats = plan.fee || 0;
  byId('send-fee-preview').textContent = sendFeeEstimateReady ? `${sendFeeEstimateSats.toLocaleString()} sats` : 'Checking…';
  renderSendFeeFiat();
  if (sendFeeRates && sendFeeEstimateReady) renderFeePicker();
  else byId('send-fee-tier-label').textContent = ({ slow: 'Slow', normal: 'Normal', fast: 'Fast', custom: 'Custom' })[sendFeeChoice] || 'Normal';
  document.querySelectorAll('[data-amount]').forEach((button) => {
    const raw = button.dataset.amount;
    const value = raw === 'max' ? maxAmount : Number(raw);
    button.disabled = !sendFeeEstimateReady || (raw === 'max' ? maxAmount <= 0 : value > maxAmount);
    button.classList.toggle('is-selected', amount > 0 && value === amount);
  });
  const fits = sendFeeEstimateReady && amount > 0 && plan.canCover && plan.fee <= 20_000;
  setDisabled('preview-spend', !fits);
}

function clearRecipientStepPreview() {
  byId('recipient-preview-prefix').textContent = '';
  byId('recipient-preview-suffix').textContent = '';
  byId('recipient-preview-ellipsis').hidden = true;
  byId('edit-recipient').setAttribute('aria-label', localization.t('Recipient'));
}

function renderAmountValidation() {
  const validation = byId('amount-validation');
  const raw = byId('send-amount').value.trim();
  if (!raw) {
    validation.textContent = '';
    validation.className = 'field-validation';
    validation.hidden = true;
    return;
  }
  const amount = parseSendAmount(raw);
  const plan = chooseSpendPlan(amount, currentSpend?.preferredLockId, currentSpend?.maxSpend === true);
  const valid = amount !== null && plan.canCover && plan.fee <= 20_000;
  validation.textContent = amount === null
    ? balanceInSats ? 'Enter a positive whole number of sats.' : 'Enter a positive BTC amount with up to 8 decimal places.'
    : valid ? '' : !currentSpend?.sourceCanCover
      ? 'Not enough confirmed funds across compatible vaults for this amount, fees, and change.'
      : amount > getMaximumSpend()
        ? 'Amount exceeds the available spendable balance.'
      : plan.fee > 20_000
        ? 'The estimated network fee exceeds the 20,000 sat send limit.'
        : 'Amount plus the estimated fee must leave enough for a fresh vault.';
  validation.className = `field-validation${valid ? '' : ' invalid'}`;
  validation.hidden = valid;
}

async function loadSendFeeEstimate(spend = currentSpend) {
  if (!spend) return false;
  const requestId = ++sendFeeEstimateRequestId;
  sendFeeEstimateReady = false;
  byId('send-fee-preview').textContent = 'Checking…';
  byId('retry-fee').hidden = true;
  byId('open-fee-picker').disabled = true;
  renderAmountStep();
  try {
    const network = spend.lock.networkId;
    const feeRates = await fetchRecommendedFeeRates(network, 10_000);
    if (requestId !== sendFeeEstimateRequestId || currentSpend !== spend || sendStage !== 'amount') return false;
    sendFeeRates = feeRates;
    if (sendFeeChoice !== 'custom') sendFeeChoice = 'normal';
    sendFeeRate = sendFeeChoice === 'custom' ? customSendFeeRate : feeRates[sendFeeChoice];
    const maxSpend = spend.maxSpend === true;
    if (maxSpend) {
      const maxAmount = getMaximumSpend();
      byId('send-amount').value = maxAmount ? formatSendAmount(maxAmount) : '';
    }
    sendFeeEstimateSats = estimateSpendFee(
      chooseSpendPlan(parseSendAmount(byId('send-amount').value), spend.preferredLockId, maxSpend).locks,
      maxSpend ? 1 : 2,
    );
    byId('open-fee-picker').disabled = false;
    renderFeePicker();
    sendFeeEstimateReady = true;
    setSendStatus('');
    renderAmountStep();
    renderAmountValidation();
    return true;
  } catch (error) {
    if (requestId !== sendFeeEstimateRequestId || currentSpend !== spend || sendStage !== 'amount') return false;
    byId('send-fee-preview').textContent = 'Unavailable';
    byId('retry-fee').hidden = false;
    byId('open-fee-picker').disabled = true;
    setSendStatus(error instanceof Error ? error.message : 'Could not check the current fee.');
    return false;
  }
}

function renderFeePicker() {
  if (!sendFeeRates) return;
  const maxSpend = currentSpend?.maxSpend === true;
  const amount = parseSendAmount(byId('send-amount').value);
  const outputCount = maxSpend ? 1 : 2;
  const labels = { slow: 'Slow', normal: 'Normal', fast: 'Fast', custom: 'Custom' };
  const eta = { slow: '~1 hour', normal: '~30 min', fast: '~10 min' };
  for (const tier of ['slow', 'normal', 'fast']) {
    const rate = sendFeeRates[tier];
    const tierAmount = maxSpend ? getMaximumSpend(rate) : amount;
    const locks = chooseSpendPlan(tierAmount, currentSpend?.preferredLockId, maxSpend, rate).locks;
    byId(`fee-${tier}-eta`).textContent = localization.t(eta[tier]);
    const fee = estimateSpendFeeAtRate(locks, outputCount, rate);
    const value = byId(`fee-${tier}-value`);
    value.textContent = `${fee.toLocaleString()} sats`;
    value.dataset.feeSats = String(fee);
    renderFeeOptionFiat(tier, fee);
    document.querySelector(`[data-fee-speed="${tier}"]`).setAttribute('aria-pressed', String(sendFeeChoice === tier));
  }
  const selectedTier = localization.t(labels[sendFeeChoice]);
  byId('send-fee-tier-label').textContent = `${selectedTier} · ${sendFeeRate.toLocaleString()} sat/vB`;
  byId('custom-fee-rate').textContent = customSendFeeRate.toLocaleString();
  byId('custom-fee-controls').hidden = sendFeeChoice !== 'custom';
  byId('toggle-custom-fee').textContent = sendFeeChoice === 'custom' ? 'Hide custom rate' : 'Set custom rate ›';
  byId('apply-fee-choice').textContent = localization.t('Use {tier} · {amount} sats', {
    tier: selectedTier,
    amount: sendFeeEstimateSats.toLocaleString(),
  });
  byId('open-fee-picker').disabled = !sendFeeEstimateReady;
}

function openSend(preferredLockId = null, { skipRecovery = false } = {}) {
  stopQrCamera();
  const savedSpend = skipRecovery ? null : findSignedSpendRecovery();
  sendRecoveryAvailable = Boolean(savedSpend);
  if (savedSpend) {
    activeNetworkId = savedSpend.networkId;
    currentSpend = savedSpend;
    byId('send-view').dataset.network = activeNetworkId;
    byId('send-network').textContent = activeNetworkId === 'mainnet' ? 'Mainnet' : 'Testnet 4';
    byId('progress-send-amount').textContent = savedSpend.recoveryMetadataAvailable
      ? sats(savedSpend.recipientSats) : 'Unavailable';
    byId('progress-send-recipient').textContent = savedSpend.recoveryMetadataAvailable
      ? displayAddress(savedSpend.destination) : 'Unavailable';
    byId('progress-send-recipient').title = savedSpend.recoveryMetadataAvailable ? savedSpend.destination : '';
    byId('send-error-text').textContent = savedSpend.recoveryMetadataAvailable
      ? 'A signed transaction is saved and waiting to be submitted. Retry sends this exact transaction without signing again.'
      : 'A signed transaction is saved. Retry submits this exact transaction without signing it again.';
    byId('send-error').hidden = false;
    byId('send-error').className = 'flow-status warning';
    setStage('submitting');
    setSendStatus('Retry the saved transaction to submit it to the network.');
    showView('send');
    return;
  }
  recipientMode = 'entry';
  recipientEditing = false;
  pendingQrAmountSats = null;
  sendFeeEstimateRequestId += 1;
  sendFeeEstimateSats = 1_100;
  sendFeeRate = 1;
  sendFeeRates = null;
  sendFeeChoice = 'normal';
  customSendFeeRate = 1;
  sendFeeEstimateReady = false;
  const plan = chooseSpendPlan(null, preferredLockId);
  const selected = plan.locks[0] || null;
  const initialMax = getMaximumSpend();
  currentSpend = selected ? { lock: selected, preferredLockId, tries: 0, sourceCanCover: initialMax > 0, selectedLocks: plan.locks, maxSpend: false } : null;
  byId('send-view').dataset.network = activeNetworkId;
  byId('send-network').textContent = activeNetworkId === 'mainnet' ? 'Mainnet' : 'Testnet 4';
  byId('recipient-helper').textContent = 'Paste or scan a SegWit address.';
  byId('destination').value = '';
  clearRecipientStepPreview();
  byId('send-amount').value = '';
  byId('amount-validation').textContent = '';
  byId('amount-validation').hidden = true;
  byId('destination-validation').textContent = '';
  byId('destination-validation').hidden = true;
  byId('destination-validation').className = 'address-validation';
  byId('recipient-valid-card').hidden = true;
  byId('recipient-warning').hidden = true;
  byId('one-deposit-note').hidden = false;
  byId('qr-camera-error').hidden = true;
  byId('qr-scan-message').textContent = 'Looking for a QR code…';
  setRecipientButtonState(false);
  renderRecipientEntry();
  byId('send-summary').replaceChildren();
  byId('send-error-text').textContent = '';
  byId('send-error').hidden = true;
  byId('send-error').className = 'flow-status';
  setStage('recipient');
  setDisabled('continue-recipient', !selected || initialMax <= 0);
  const hasCachedConfirmedBalance = currentLocks.some((lock) => Number(lock.balance?.confirmed || 0) > 0 && !lock.spentBy && !lock.lock?.spent_by);
  const hasMultiOutputVault = currentLocks.some((lock) => Array.isArray(lock.confirmedUtxos)
    && lock.confirmedUtxos.filter((utxo) => utxo?.status?.confirmed && Number(utxo.value) > 0).length > 1);
  setSendStatus(!selected
    ? hasMultiOutputVault
      ? 'A funded vault has multiple confirmed outputs and cannot be spent with the current signer.'
      : hasCachedConfirmedBalance
        ? 'Could not verify one spendable confirmed output for these vaults. Refresh balances and try again.'
        : 'No confirmed vault balance is available on this network. Receive funds and refresh first.'
    : initialMax <= 0 ? 'No available vault outputs can cover the estimated fee and a fresh change output.' : '');
  showView('send');
}

async function openDappPaymentReview() {
  if (!dappPaymentRequestId || !dappPaymentDetails) return;
  const site = new URL(dappPaymentDetails.origin);
  const originHost = site.host;
  byId('send-view').dataset.dappPayment = 'true';
  byId('dapp-payment-header').hidden = false;
  byId('dapp-payment-mark').textContent = (site.hostname.replace(/^www\./i, '').charAt(0) || '?').toUpperCase();
  byId('dapp-payment-host').textContent = site.hostname.replace(/^www\./i, '');
  byId('dapp-payment-url').textContent = site.origin;
  byId('dapp-payment-network-name').textContent = networkNames[dappPaymentDetails.networkId] || 'Bitcoin';
  byId('dapp-payment-header').dataset.network = dappPaymentDetails.networkId;
  byId('dapp-payment-context').hidden = false;
  byId('dapp-payment-description').textContent = `${originHost} asks you to sign a payment.`;
  byId('send-title').textContent = 'Approve this payment?';
  byId('recipient-heading').textContent = 'Payment recipient';
  byId('recipient-helper').textContent = `Requested by ${originHost}. Check the payment details before approving.`;
  openSend();
  byId('send-title').textContent = 'Approve this payment?';
  byId('destination').value = dappPaymentDetails.address;
  byId('destination').readOnly = true;
  byId('destination').dispatchEvent(new Event('input', { bubbles: true }));
  byId('send-amount').value = formatSendAmount(dappPaymentDetails.amountSats);
  byId('send-amount').readOnly = true;
  byId('edit-recipient').hidden = true;
  document.querySelectorAll('.amount-chips [data-amount]').forEach((button) => { button.hidden = true; });
  if (!isRecipientAddressValid(dappPaymentDetails.address, dappPaymentDetails.networkId)) {
    setSendStatus('This payment request has an invalid recipient for the connected Bitcoin network.');
    return;
  }
  if (!currentSpend) return;
  setStage('amount');
  byId('send-amount').dispatchEvent(new Event('input', { bubbles: true }));
  if (!await loadSendFeeEstimate(currentSpend)) return;
  const reviewed = await previewCurrentSpend();
  if (!reviewed) return;
  byId('send-title').textContent = 'Approve this payment?';
  byId('send-stepper').setAttribute('aria-label', 'Payment approval progress');
}

byId('reject-dapp-payment').addEventListener('click', async () => {
  if (dappPaymentRequestId) {
    try { await sendMessage({ type: 'pqsb:dapp-payment-reject', requestId: dappPaymentRequestId }); } catch {}
  }
  window.close();
});

byId('receive-back').addEventListener('click', () => { byId('share-sheet').hidden = true; showView('home'); });
byId('send-back').addEventListener('click', () => {
  if (sendStage === 'recipient') {
    stopQrCamera();
    recipientMode = 'entry';
    clearRecipientStepPreview();
    showView('home');
  }
  else if (sendStage === 'amount') { setSendStatus(''); setStage('recipient'); }
  else if (sendStage === 'review') { setSendStatus(''); setStage('amount'); }
});
byId('share-receive').addEventListener('click', () => { byId('share-sheet').hidden = false; });
byId('share-overlay').addEventListener('click', () => { byId('share-sheet').hidden = true; });
byId('share-close').addEventListener('click', () => { byId('share-sheet').hidden = true; });
byId('save-qr').addEventListener('click', () => {
  const link = document.createElement('a');
  link.download = 'pq-wallet-receive-qr.png';
  link.href = byId('receive-qr').toDataURL('image/png');
  link.click();
  byId('share-sheet').hidden = true;
});
byId('copy-payment-link').addEventListener('click', async () => {
  await navigator.clipboard.writeText(`bitcoin:${byId('receive-address').dataset.address}`);
  byId('receive-status').textContent = 'Payment link copied.';
  byId('share-sheet').hidden = true;
});
byId('paste-destination').addEventListener('click', async () => {
  const destination = byId('destination');
  if (destination.value.trim()) {
    destination.value = '';
    destination.dispatchEvent(new Event('input', { bubbles: true }));
    destination.focus();
    setSendStatus('');
    return;
  }
  try {
    const granted = await chrome.permissions.request({ permissions: ['clipboardRead'] });
    if (!granted) throw new Error('Clipboard permission was not granted.');
    const text = (await navigator.clipboard.readText()).trim();
    if (!text) {
      destination.focus();
      setSendStatus('Clipboard is empty. Paste the address with ⌘V or Ctrl+V.');
      return;
    }
    destination.value = text;
    destination.dispatchEvent(new Event('input', { bubbles: true }));
    destination.focus();
  } catch {
    destination.focus();
    const shortcut = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘V' : 'Ctrl+V';
    setSendStatus(`Paste the address with ${shortcut}.`);
  }
});
byId('scan-qr').addEventListener('click', async () => {
  recipientMode = 'permission';
  byId('qr-camera-error').hidden = true;
  setStage('recipient');
  try {
    const permission = await navigator.permissions.query({ name: 'camera' });
    if (permission.state === 'granted') void startQrCamera();
  } catch {}
});
byId('allow-camera-access').addEventListener('click', () => { void requestQrCameraAccess(); });
byId('cancel-qr-scan').addEventListener('click', exitQrScan);
byId('edit-recipient-address').addEventListener('click', () => {
  recipientEditing = true;
  renderRecipientEntry();
  byId('destination').focus();
});
byId('destination').addEventListener('input', () => {
  const value = byId('destination').value.trim();
  if (!applyingQrResult) pendingQrAmountSats = null;
  setRecipientButtonState(Boolean(value));
  if (!value) recipientEditing = false;
  renderRecipientEntry();
});
byId('continue-recipient').addEventListener('click', async () => {
  if (!currentSpend) return;
  const destination = byId('destination').value.trim();
  const network = currentSpend.lock.networkId;
  if (!isRecipientAddressValid(destination, network)) {
    setSendStatus('Enter a valid address for the selected Bitcoin network.');
    return;
  }
  setSendStatus('');
  const spend = currentSpend;
  sendFeeEstimateReady = false;
  byId('amount-validation').hidden = true;
  byId('amount-validation').textContent = '';
  byId('send-amount').value = pendingQrAmountSats ? formatSendAmount(pendingQrAmountSats) : '';
  pendingQrAmountSats = null;
  setStage('amount');
  byId('send-amount').dispatchEvent(new Event('input', { bubbles: true }));
  void loadSendFeeEstimate(spend);
});
byId('retry-fee').addEventListener('click', () => {
  setSendStatus('');
  void loadSendFeeEstimate();
});
function openFeePicker() {
  if (!sendFeeEstimateReady) return;
  renderFeePicker();
  byId('fee-picker').hidden = false;
  byId('open-fee-picker').setAttribute('aria-expanded', 'true');
  const initialFocus = sendFeeChoice === 'custom'
    ? byId('toggle-custom-fee')
    : document.querySelector(`[data-fee-speed="${sendFeeChoice}"]`);
  (initialFocus || byId('apply-fee-choice')).focus();
}
byId('open-fee-picker').addEventListener('click', openFeePicker);
byId('amount-fee-row').addEventListener('click', (event) => {
  if (!event.target.closest('button')) openFeePicker();
});
function closeFeePicker(restoreFocus = true) {
  byId('fee-picker').hidden = true;
  byId('open-fee-picker').setAttribute('aria-expanded', 'false');
  if (restoreFocus) byId('open-fee-picker').focus();
}
byId('fee-picker-backdrop').addEventListener('click', () => closeFeePicker());
byId('fee-picker').addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    event.preventDefault();
    closeFeePicker();
    return;
  }
  if (event.key !== 'Tab') return;
  const sheet = byId('fee-picker').querySelector('.fee-picker-sheet');
  const focusable = [...sheet.querySelectorAll('button:not(:disabled)')]
    .filter((element) => !element.closest('[hidden]') && element.getClientRects().length > 0);
  if (!focusable.length) {
    event.preventDefault();
    sheet.focus();
    return;
  }
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (event.shiftKey && (document.activeElement === first || !sheet.contains(document.activeElement))) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && (document.activeElement === last || !sheet.contains(document.activeElement))) {
    event.preventDefault();
    first.focus();
  }
});
document.querySelectorAll('[data-fee-speed]').forEach((button) => button.addEventListener('click', () => {
  sendFeeChoice = button.dataset.feeSpeed;
  sendFeeRate = sendFeeRates[sendFeeChoice];
  refreshMaxSpendAmount();
  sendFeeEstimateSats = estimateSpendFee(chooseSpendPlan(parseSendAmount(byId('send-amount').value), currentSpend?.preferredLockId, currentSpend?.maxSpend === true).locks, currentSpend?.maxSpend ? 1 : 2);
  sendFeeEstimateReady = true;
  renderAmountStep();
  renderAmountValidation();
}));
byId('toggle-custom-fee').addEventListener('click', () => {
  sendFeeChoice = sendFeeChoice === 'custom' ? 'normal' : 'custom';
  sendFeeRate = sendFeeChoice === 'custom' ? customSendFeeRate : sendFeeRates.normal;
  refreshMaxSpendAmount();
  sendFeeEstimateSats = estimateSpendFee(chooseSpendPlan(parseSendAmount(byId('send-amount').value), currentSpend?.preferredLockId, currentSpend?.maxSpend === true).locks, currentSpend?.maxSpend ? 1 : 2);
  renderAmountStep();
  renderAmountValidation();
});
for (const [id, delta] of [['custom-fee-decrease', -0.1], ['custom-fee-increase', 0.1]]) {
  byId(id).addEventListener('click', () => {
    customSendFeeRate = Math.max(1, Math.round((customSendFeeRate + delta) * 10) / 10);
    sendFeeRate = customSendFeeRate;
    refreshMaxSpendAmount();
    sendFeeEstimateSats = estimateSpendFee(chooseSpendPlan(parseSendAmount(byId('send-amount').value), currentSpend?.preferredLockId, currentSpend?.maxSpend === true).locks, currentSpend?.maxSpend ? 1 : 2);
    renderAmountStep();
    renderAmountValidation();
  });
}
byId('apply-fee-choice').addEventListener('click', () => closeFeePicker());
byId('edit-recipient').addEventListener('click', () => {
  if (!canEditSendRecipient()) return;
  setSendStatus('');
  setStage('recipient');
});
document.querySelectorAll('[data-amount]').forEach((button) => button.addEventListener('click', () => {
  if (button.dataset.amount === 'max') {
    const max = getMaximumSpend();
    if (currentSpend) currentSpend.maxSpend = true;
    byId('send-amount').value = max ? formatSendAmount(max) : '';
  } else {
    if (currentSpend) currentSpend.maxSpend = false;
    byId('send-amount').value = formatSendAmount(Number(button.dataset.amount));
  }
  byId('send-amount').dispatchEvent(new Event('input', { bubbles: true }));
}));
byId('amount-available-max').addEventListener('click', () => {
  const max = getMaximumSpend();
  if (currentSpend) currentSpend.maxSpend = true;
  byId('send-amount').value = max ? formatSendAmount(max) : '';
  byId('send-amount').dispatchEvent(new Event('input', { bubbles: true }));
});
byId('send-amount').addEventListener('beforeinput', (event) => {
  if (event.inputType.startsWith('delete') || typeof event.data !== 'string') return;
  const input = byId('send-amount');
  const start = input.selectionStart ?? input.value.length;
  const end = input.selectionEnd ?? start;
  const proposed = `${input.value.slice(0, start)}${event.data}${input.value.slice(end)}`;
  const valid = balanceInSats ? /^\d*$/.test(proposed) : /^\d*(?:\.\d{0,8})?$/.test(proposed);
  if (!valid) event.preventDefault();
});
byId('send-amount').addEventListener('input', (event) => {
  if (!balanceInSats) limitBtcAmountPrecision(byId('send-amount'));
  if (event.isTrusted && currentSpend) currentSpend.maxSpend = false;
  renderAmountStep();
  renderAmountValidation();
});
byId('amount-info').addEventListener('click', () => {
  const row = byId('amount-info').parentElement;
  const open = !row.classList.contains('is-open');
  row.classList.toggle('is-open', open);
  byId('amount-info').setAttribute('aria-expanded', String(open));
});
document.addEventListener('click', (event) => {
  const row = byId('amount-info').parentElement;
  if (!row.contains(event.target)) {
    row.classList.remove('is-open');
    byId('amount-info').setAttribute('aria-expanded', 'false');
  }
});
byId('amount-info').addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    byId('amount-info').parentElement.classList.remove('is-open');
    byId('amount-info').setAttribute('aria-expanded', 'false');
  }
});
byId('visibility-toggle').addEventListener('click', () => {
  balanceHidden = !balanceHidden;
  renderBalance();
  renderHistory();
});
byId('home-refresh-button').addEventListener('click', () => {
  byId('home-refresh-button').setAttribute('data-refreshing', 'true');
  const home = byId('home-view');
  if (home.dataset.refreshState === 'refreshing') {
    if (home.dataset.refreshIndicatorSuppressed === 'true') setRefreshIndicator('refreshing');
    return;
  }
  void refreshBalances();
});
const homeMain = byId('home');
const homeScrollView = byId('home-view');
const updateHistoryScrolledState = () => {
  homeScrollView.dataset.historyScrolled = String(!isMainScrollAtTop(homeMain.scrollTop));
};
homeMain.addEventListener('scroll', updateHistoryScrolledState, { passive: true });
updateHistoryScrolledState();
byId('home-refresh-retry').addEventListener('click', () => {
  if (byId('home-view').dataset.refreshState !== 'failed') return;
  byId('home-refresh-button').setAttribute('data-refreshing', 'true');
  void refreshBalances();
});
byId('coin-unit').addEventListener('click', () => {
  balanceInSats = !balanceInSats;
  chrome.storage.local.set({ [BALANCE_UNIT_KEY]: balanceInSats }).catch(() => {});
  renderBalance();
  renderHistory();
});
byId('network').addEventListener('change', async () => {
  activeNetworkId = byId('network').value;
  renderDrawerNetwork();
  refreshIndicatorRequestGeneration += 1;
  setRefreshIndicator('idle');
  await chrome.storage.local.set({ [NETWORK_KEY]: activeNetworkId });
  await loadLocks();
  renderVaults();
  renderDrawerAddresses();
  void refreshBitcoinPrice();
  if (currentLocks.length) refreshBalances();
});
byId('drawer-network-open').addEventListener('click', () => setNetworkSheetOpen(true));
document.querySelectorAll('[data-network-option]').forEach((option) => option.addEventListener('click', () => {
  const network = option.dataset.networkOption;
  if (!networkNames[network] || network === activeNetworkId) {
    setNetworkSheetOpen(false);
    return;
  }
  byId('network').value = network;
  byId('network').dispatchEvent(new Event('change', { bubbles: true }));
  setNetworkSheetOpen(false);
}));
byId('network-sheet-backdrop').addEventListener('click', () => setNetworkSheetOpen(false));
byId('network-sheet').addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    event.preventDefault();
    setNetworkSheetOpen(false);
  }
});
byId('send-open').addEventListener('click', () => openSend());
byId('receive-open').addEventListener('click', () => receive().catch((error) => showBalanceStatus(error.message || 'Could not open receive.')));
const settingsDrawer = byId('settings-drawer');
chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === 'pq-wallet:camera-permission-granted') {
    void resumeQrCameraAfterPermission();
    return;
  }
  if (message?.type === 'pq-wallet:camera-permission-failed') {
    if (!byId('send-view').hidden && sendStage === 'recipient' && recipientMode === 'permission') {
      byId('qr-camera-error').textContent = message.message || 'Chrome did not grant camera access. Open the permission tab to allow it, then try again.';
      byId('qr-camera-error').hidden = false;
    }
    return;
  }
  if (message?.type !== 'pqsb:wallet-auto-locked') return;
  closeSettingsDrawer();
  closeFingerprintSheet(true);
  showSecurity('unlock');
  byId('unlock-password').value = '';
  byId('unlock-error').textContent = 'Wallet locked after inactivity.';
  byId('unlock-error').hidden = false;
});
function closeSettingsDrawer() {
  setNetworkSheetOpen(false, false);
  if (settingsDrawer.contains(document.activeElement)) byId('settings-open').focus({ preventScroll: true });
  settingsDrawer.classList.remove('is-open');
  settingsDrawer.setAttribute('aria-hidden', 'true');
  settingsDrawer.inert = true;
}
byId('settings-open').addEventListener('click', () => { settingsDrawer.inert = false; settingsDrawer.setAttribute('aria-hidden', 'false'); requestAnimationFrame(() => settingsDrawer.classList.add('is-open')); });
byId('drawer-close').addEventListener('click', closeSettingsDrawer);
byId('settings-drawer-backdrop').addEventListener('click', closeSettingsDrawer);
byId('open-fullscreen').addEventListener('click', () => chrome.tabs.create({ url: chrome.runtime.getURL('popup.html?fullscreen=1') }));
const switchSidePanelLabel = byId('switch-side-panel').querySelector('span');
const firefoxSidebarAction = globalThis.browser?.sidebarAction;
const sidePanelSurface = popupQuery.get('surface') === 'sidepanel';
if (sidePanelSurface) switchSidePanelLabel.textContent = localization.t('Switch to popup');
else if (typeof firefoxSidebarAction?.open === 'function') switchSidePanelLabel.textContent = localization.t('Open sidebar');
byId('switch-side-panel').addEventListener('click', async () => {
  if (typeof firefoxSidebarAction?.open === 'function') {
    firefoxSidebarAction.open().catch((error) => {
      console.error('Could not open the Poqum Wallet sidebar.', error);
      showBalanceStatus('Could not open the sidebar. Try again from a regular browser tab.');
    });
    return;
  }
  if (sidePanelSurface) {
    try {
      const response = await sendMessage({ type: 'pqsb:set-display-mode', mode: 'popup' });
      if (!response?.ok) throw new Error(response?.error || 'Could not switch to popup mode.');
    } catch (error) {
      console.error('Could not switch Poqum Wallet to popup mode.', error);
      showBalanceStatus('Could not switch to popup mode. Try again.');
    }
    return;
  }
  if (!chrome.sidePanel?.open) {
    showBalanceStatus('Side panel is unavailable in this version of Chrome.');
    return;
  }
  let sidePanelModeApplied = false;
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.windowId) throw new Error('Could not find the active browser window.');
    const response = await sendMessage({ type: 'pqsb:set-display-mode', mode: 'sidepanel' });
    if (!response?.ok) throw new Error(response?.error || 'Could not set side panel mode.');
    sidePanelModeApplied = true;
    await chrome.sidePanel.open({ windowId: tab.windowId });
  } catch (error) {
    console.error('Could not open the Poqum Wallet side panel.', error);
    if (sidePanelModeApplied) {
      try { await sendMessage({ type: 'pqsb:set-display-mode', mode: 'popup' }); }
      catch (rollbackError) { console.error('Could not restore popup mode after the side panel failed to open.', rollbackError); }
    }
    showBalanceStatus('Could not open the side panel. Try again from a regular browser tab.');
  }
});
chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === 'local' && changes['pq-wallet-camera-permission-ready']?.newValue) {
    void resumeQrCameraAfterPermission();
  }
});
byId('open-settings-page').addEventListener('click', () => showDrawerPage('settings'));
byId('open-help-about-page').addEventListener('click', () => showDrawerPage('help-about'));
byId('open-addresses-page').addEventListener('click', () => {
  showDrawerPage('addresses');
  loadLocks().then(renderDrawerAddresses).catch((error) => {
    const list = byId('drawer-address-list');
    list.replaceChildren();
    const message = document.createElement('p');
    message.className = 'drawer-description drawer-status error';
    message.textContent = error instanceof Error ? error.message : 'Could not load addresses.';
    list.append(message);
  });
});
byId('open-backup-page').addEventListener('click', () => showDrawerPage('backup'));
byId('lock-wallet-menu').addEventListener('click', async () => { await sendMessage({ type: 'pqsb:lock-wallet' }); closeSettingsDrawer(); closeFingerprintSheet(true); showSecurity('unlock'); });
byId('create-settings').addEventListener('click', () => {
  byId('create-dialog').close();
  settingsDrawer.inert = false;
  settingsDrawer.setAttribute('aria-hidden', 'false');
  requestAnimationFrame(() => {
    settingsDrawer.classList.add('is-open');
    showDrawerPage('settings');
  });
});
byId('create').addEventListener('click', () => createVault().catch(() => {}));
byId('copy-receive').addEventListener('click', async () => {
  await copyReceiveAddress();
});
byId('receive-address').addEventListener('click', async () => {
  await copyReceiveAddress();
});
async function copyReceiveAddress() {
  try {
    await navigator.clipboard.writeText(byId('receive-address').dataset.address);
    byId('receive-status').textContent = '';
    renderReceiveCopyButton(true);
    clearTimeout(receiveCopyResetTimer);
    receiveCopyResetTimer = setTimeout(() => {
      if (!byId('receive-view').hidden) renderReceiveCopyButton();
    }, 1_800);
  } catch {
    byId('receive-status').textContent = 'Could not copy the address. Select and copy it manually.';
  }
}
document.querySelectorAll('[data-close]').forEach((button) => button.addEventListener('click', () => byId(button.dataset.close).close()));
document.querySelectorAll('dialog').forEach((element) => element.addEventListener('click', (event) => {
  if (event.target !== element) return;
  if (element.id === 'transaction-dialog') closeTransactionDetails();
  else element.close();
}));
byId('transaction-detail-close').addEventListener('click', closeTransactionDetails);
byId('transaction-dialog').addEventListener('cancel', (event) => {
  event.preventDefault();
  closeTransactionDetails();
});
byId('transaction-dialog').addEventListener('close', () => {
  if (transactionSheetAnimation) transactionSheetAnimation.cancel();
  transactionSheetAnimation = null;
  transactionDetailsClosing = false;
  activeTransactionDetails = null;
  byId('transaction-dialog').classList.remove('is-visible');
});
byId('transaction-detail-copy').addEventListener('click', async () => {
  if (!activeTransactionDetails?.txid) return;
  const status = byId('transaction-detail-copy-status');
  try {
    await navigator.clipboard.writeText(activeTransactionDetails.txid);
    status.textContent = 'Transaction ID copied.';
    byId('transaction-detail-copy').setAttribute('aria-label', 'Transaction ID copied');
  } catch {
    status.textContent = 'Could not copy the transaction ID.';
  }
});

async function previewCurrentSpend() {
  if (!currentSpend) return;
  const destination = byId('destination').value.trim();
  let recipientSats = parseSendAmount(byId('send-amount').value);
  const maxSpend = currentSpend.maxSpend === true;
  let plan = chooseSpendPlan(recipientSats, currentSpend.preferredLockId, maxSpend);
  let lock = plan.locks[0] || currentSpend.lock;
  let base = apiBases[lock.networkId];
  const button = byId('preview-spend');
  const originalButtonContent = button.innerHTML;
  const showLoading = (label) => {
    const spinner = document.createElement('span');
    spinner.className = 'button-spinner';
    spinner.setAttribute('aria-hidden', 'true');
    const text = document.createElement('span');
    text.textContent = label;
    button.replaceChildren(spinner, text);
    button.setAttribute('aria-busy', 'true');
  };
  button.disabled = true;
  showLoading('Checking funding and fees…');
  setSendStatus('');
  try {
    if (!isRecipientAddressValid(destination, lock.networkId)) throw new Error(`Enter a valid ${networkNames[lock.networkId]} SegWit address.`);
    if (recipientSats === null) throw new Error('Enter a positive whole number of sats.');
    if (!plan.canCover) {
      throw new Error(maxSpend
          ? 'Not enough confirmed funds across compatible vaults for this amount and the network fee.'
          : 'Not enough confirmed funds across compatible vaults for this amount, the network fee, and a fresh change vault.');
    }
    if (!sendFeeEstimateReady || !Number.isFinite(sendFeeRate) || sendFeeRate < 1) {
      throw new Error('Choose a valid network fee before reviewing this spend.');
    }
    if (maxSpend) {
      recipientSats = getMaximumSpend();
      byId('send-amount').value = recipientSats ? formatSendAmount(recipientSats) : '';
      plan = chooseSpendPlan(recipientSats, currentSpend.preferredLockId, true);
      if (!plan.canCover) throw new Error('Not enough confirmed funds across compatible vaults for this amount and the network fee.');
      lock = plan.locks[0] || currentSpend.lock;
      base = apiBases[lock.networkId];
    }
    const selectedInputs = [];
    const seenOutpoints = new Set();
    let inputTotalSats = 0;
    let feeSats = 0;
    let vaultsWithMultipleOutputs = 0;
    for (const candidate of plan.locks) {
      const utxos = await fetchJsonWithTimeout(
        `${base}/address/${encodeURIComponent(candidate.address)}/utxo`,
        30_000,
        'confirmed vault funding',
      );
      const confirmed = Array.isArray(utxos)
        ? utxos.filter((utxo) => utxo.status?.confirmed && Number.isSafeInteger(utxo.value) && utxo.value > 0)
        : [];
      if (confirmed.length !== 1) {
        if (confirmed.length > 1) vaultsWithMultipleOutputs += 1;
        continue;
      }
      const funding = confirmed[0];
      const outpoint = `${String(funding.txid).toLowerCase()}:${Number(funding.vout)}`;
      if (seenOutpoints.has(outpoint)) continue;
      seenOutpoints.add(outpoint);
      selectedInputs.push({ lock: candidate, funding });
      inputTotalSats += funding.value;
      feeSats = estimateSpendFee(selectedInputs.map((input) => input.lock), maxSpend ? 1 : 2);
      if (inputTotalSats >= recipientSats + feeSats + (maxSpend ? 0 : 546)) break;
    }
    if (inputTotalSats < recipientSats + feeSats + (maxSpend ? 0 : 546)) {
      const note = vaultsWithMultipleOutputs
        ? ' This vault has multiple confirmed outputs and cannot be spent with the current one-time signer.'
        : '';
      throw new Error(`The selected vault does not have one confirmed output with enough balance for this amount and the network fee.${note}`);
    }
    if (feeSats > 20_000) throw new Error(`Current estimated fee is ${sats(feeSats)}, above the 20,000 sat limit.`);
    const changeSats = maxSpend ? 0 : inputTotalSats - recipientSats - feeSats;
    if (!maxSpend && changeSats < 546) throw new Error('This amount leaves too little for a fresh PQSB change vault after the network fee. Lower the amount.');
    const signingLock = selectedInputs[0].lock;
    let changeLock = maxSpend ? null : currentSpend.changeLock;
    if (!maxSpend && changeLock) {
      const savedChangeLock = await sendMessage({ type: 'pqsb:get-lock-info', lockId: changeLock.id });
      if (!savedChangeLock?.ok || !savedChangeLock.found || savedChangeLock.address !== changeLock.address) changeLock = null;
    }
    if (!maxSpend && !changeLock) {
      showLoading('Creating fresh change vault…');
      const created = await sendMessage({
        type: 'pqsb:create-lock', level: signingLock.level, networkId: signingLock.networkId,
        label: `Change vault · Level ${signingLock.level}`,
      });
      if (!created?.ok) throw new Error(created?.error || 'Could not create the fresh PQSB change vault.');
      changeLock = created;
      await loadLocks();
    }
    currentSpend.changeLock = maxSpend ? null : changeLock;
    currentSpend.changeLockId = maxSpend ? null : changeLock?.id || null;
    currentSpend.changeDestination = maxSpend ? null : changeLock?.address || null;
    showLoading('Preparing transaction…');
    const randomValues = crypto.getRandomValues(new Uint32Array(selectedInputs.length + 1));
    const locktime = 500_000_000 + (randomValues[0] % 536_870_912);
    const fundingOutputs = selectedInputs.map(({ funding }) => ({
      txid: funding.txid,
      vout: Number(funding.vout),
      amountSats: Number(funding.value),
    }));
    const buildRequest = {
      fundingOutputs, locktime, feeSats, destination, networkId: signingLock.networkId,
      ...(maxSpend ? {} : { recipientSats, changeDestination: changeLock.address }),
    };
    const built = await withTimeout(sendMessage({
      type: 'pqsb:build-spend',
      request: buildRequest,
    }), 30_000, 'PQSB preview took too long. Close and reopen the send form, then try again.');
    if (!built?.ok) throw new Error(built?.error || 'Could not prepare the spend transaction.');
    currentSpend = {
      ...currentSpend,
      lock: signingLock,
      maxSpend,
      destination,
      recipientSats: built.sendSats,
      inputs: selectedInputs.map(({ lock: inputLock, funding }, index) => {
        const sequence = 1 + (randomValues[index + 1] % 0x7fff_fffe);
        return { lock: inputLock, funding, cursor: sequence, signed: false };
      }),
      fundingOutputs,
      feeSats,
      inputTotalSats,
      changeSats: built.changeSats,
      txHex: built.txHex,
      locktime,
      tries: 0,
    };
    const summary = byId('send-summary');
    summary.replaceChildren();
    const amountCard = document.createElement('div');
    amountCard.className = 'review-amount-card';
    const amountLabel = document.createElement('span');
    amountLabel.className = 'review-amount-label';
    amountLabel.textContent = dappPaymentRequestId ? 'AMOUNT' : 'YOU SEND';
    const amountValue = document.createElement('strong');
    amountValue.textContent = balanceInSats
      ? Number(built.sendSats).toLocaleString()
      : formatCoinAmount(built.sendSats);
    const amountUnit = document.createElement('span');
    amountUnit.textContent = balanceInSats ? 'sats' : coinUnit(signingLock.networkId);
    const amountCoin = document.createElement('small');
    amountCoin.textContent = balanceInSats
      ? coinAmount(built.sendSats, signingLock.networkId)
      : `≈ ${Number(built.sendSats).toLocaleString()} sats`;
    amountCard.append(amountLabel, amountValue, amountUnit, amountCoin);
    if (dappPaymentRequestId) {
      const amountUsd = document.createElement('small');
      amountUsd.className = 'review-amount-usd';
      amountUsd.textContent = usdForSats(built.sendSats, signingLock.networkId);
      amountUsd.hidden = !amountUsd.textContent;
      amountCard.append(amountUsd);
    }
    summary.append(amountCard);
    const recipient = document.createElement('div');
    recipient.className = 'review-recipient-card';
    const recipientLabel = document.createElement('span');
    recipientLabel.className = 'send-summary-label';
    recipientLabel.textContent = 'TO';
    const recipientAddress = document.createElement('span');
    recipientAddress.className = 'review-address';
    recipientAddress.setAttribute('data-no-localize', '');
    const chunks = destination.match(/.{1,4}/g) || [destination];
    chunks.forEach((chunk, index) => {
      const part = document.createElement('span');
      part.textContent = chunk;
      if (index < 2 || index >= chunks.length - 2) part.className = 'address-edge';
      recipientAddress.append(part);
    });
    recipient.append(recipientLabel, recipientAddress);
    summary.append(recipient);
    if (dappPaymentRequestId) {
      const changeRow = document.createElement('div');
      changeRow.className = 'review-fee-row';
      const changeLabel = document.createElement('span');
      changeLabel.textContent = 'Change to fresh vault';
      const changeAmount = document.createElement('strong');
      changeAmount.textContent = coinAmount(built.changeSats, signingLock.networkId);
      changeRow.append(changeLabel, changeAmount);
      summary.append(changeRow);
    }
    const feeRow = document.createElement('div');
    feeRow.className = 'review-fee-row';
    feeRow.innerHTML = `<span>Network fee</span><strong>${feeSats.toLocaleString()} sats</strong>`;
    summary.append(feeRow);
    const advanced = document.createElement('details');
    advanced.className = 'send-advanced';
    const advancedLabel = document.createElement('summary');
    advancedLabel.textContent = 'Advanced details';
    advanced.append(advancedLabel);
    const details = document.createElement('div');
    details.className = 'send-summary-details';
    for (const [label, value] of [
      ['Vaults used', selectedInputs.length === 1 ? '1 separate PQSB vault' : `${selectedInputs.length} separate PQSB vaults`],
      ...selectedInputs.map(({ lock: inputLock }, index) => [`Vault ${index + 1}`, `Level ${inputLock.level} · ${inputLock.address}`]),
      ...(!maxSpend ? [['Change to fresh vault', changeLock.address]] : []),
      ...(!maxSpend && !dappPaymentRequestId ? [['Returned amount', coinAmount(built.changeSats, signingLock.networkId)]] : []),
    ]) {
      const row = document.createElement('div');
      row.className = 'send-summary-row';
      const name = document.createElement('span');
      name.textContent = label;
      const content = document.createElement('span');
      content.textContent = value;
      row.append(name, content);
      details.append(row);
    }
    advanced.append(details);
    summary.append(advanced);
    setStage('review');
    setSendStatus(dappPaymentRequestId
      ? 'Double-check the address. PQSB vault addresses are one-time use.'
      : 'Check the start and end of the address. This can’t be undone.', false, true);
    return true;
  } catch (error) {
    setSendStatus(error instanceof Error ? error.message : 'Could not review PQSB spend.');
    return false;
  } finally {
    button.innerHTML = originalButtonContent;
    button.disabled = false;
    button.removeAttribute('aria-busy');
  }
}
byId('preview-spend').addEventListener('click', () => { void previewCurrentSpend(); });

byId('sign-spend').addEventListener('click', async () => {
  if (!currentSpend) return;
  const spend = currentSpend;
  const button = byId('sign-spend');
  button.disabled = true;
  byId('progress-send-amount').textContent = sats(spend.recipientSats);
  byId('progress-send-recipient').textContent = displayAddress(spend.destination || '');
  byId('progress-send-recipient').title = spend.destination || '';
  setStage('search');
  try {
    for (let inputIndex = 0; inputIndex < spend.inputs.length; inputIndex += 1) {
      const input = spend.inputs[inputIndex];
      if (input.signed) continue;
      while (spend.tries < 100_000_000 && !spend.cancelled) {
        renderTryCounter(spend.tries);
        const result = await sendMessage({
          type: 'pqsb:sign-spend',
          lockId: input.lock.id,
          inputs: spend.inputs.map(({ lock: inputLock, funding }) => ({
            lockId: inputLock.id,
            txid: funding.txid,
            vout: Number(funding.vout),
            amountSats: Number(funding.value),
          })),
          inputIndex,
          amountSats: input.funding.value,
          recipientSats: spend.recipientSats,
          feeSats: spend.feeSats,
          destination: spend.destination,
          ...(spend.maxSpend ? {} : {
            changeLockId: spend.changeLockId,
            changeDestination: spend.changeDestination || spend.changeLock?.address,
          }),
          txHex: spend.txHex,
          startSequence: input.cursor,
          startLocktime: spend.locktime,
          maxTries: 500_000,
          maxFeeSats: 20_000,
        });
        if (spend.cancelled || currentSpend !== spend) return;
        if (!result?.ok) throw new Error(result?.error || 'PQSB signer failed.');
        spend.tries += Number(result.tries || 0);
        if (result.complete) {
          input.signed = true;
          input.cursor = result.nextSequence;
          spend.txHex = result.signedTx;
          spend.txid = result.txid;
          break;
        }
        input.cursor = result.nextSequence;
        if (input.cursor > 0x7fff_ffff) {
          throw new Error(`Vault ${inputIndex + 1} exhausted its signing search range. Review the spend again to generate a fresh search nonce.`);
        }
      }
      if (spend.cancelled || currentSpend !== spend) return;
      if (spend.tries >= 100_000_000 && !input.signed) break;
    }
    if (spend.cancelled || currentSpend !== spend) return;
    if (spend.inputs.every((input) => input.signed)) {
      spend.signedTx = spend.txHex;
      const commitment = await sendMessage({
        type: 'pqsb:mark-spend-signed',
        lockIds: spend.inputs.map((input) => input.lock.id),
        txid: spend.txid,
        signedTransactionHex: spend.signedTx,
        requestId: dappPaymentRequestId || undefined,
        networkId: spend.lock.networkId,
        destination: spend.destination,
        amountSats: spend.recipientSats,
        feeSats: spend.feeSats,
      });
      if (!commitment?.ok) throw new Error(commitment?.error || 'Could not save the signed transaction commitment.');
      if (dappPaymentRequestId) {
        await returnDappSignedSpend(spend);
        return;
      }
      await submitSignedSpend(spend);
      return;
    }
    setStage('review');
    setSendStatus('Search paused after 100 million tries. Click Sign and submit to continue.');
  } catch (error) {
    setStage('review');
    setSendStatus(error instanceof Error ? error.message : 'PQSB signing failed.');
  } finally {
    button.disabled = false;
  }
});

async function returnDappSignedSpend(spend) {
  if (!spend?.signedTx || currentSpend !== spend || !dappPaymentRequestId) return;
  setStage('submitting');
  const completion = await sendMessage({
    type: 'pqsb:dapp-payment-complete',
    requestId: dappPaymentRequestId,
    txid: spend.txid,
    signedTransactionHex: spend.signedTx,
  });
  if (!completion?.ok) throw new Error(completion?.error || 'Could not return the signed transaction to the dApp. The exact signed transaction remains saved in Poqum.');
  byId('sent-txid').textContent = spend.txid;
  byId('sent-explorer').href = `${explorerTxBases[spend.lock.networkId]}${spend.txid}`;
  byId('sent-result').querySelector('.sent-hero h2').textContent = 'Signed transaction returned';
  byId('sent-description').textContent = completion.delivered
    ? `${new URL(dappPaymentDetails.origin).host} received the signed transaction and can broadcast it. It is not confirmed yet.`
    : 'The signed transaction is saved. The dApp can retrieve this exact transaction by retrying with the same idempotency key.';
  setStage('broadcast');
  setSendStatus(completion.delivered
    ? 'Signed transaction returned to the dApp. The dApp controls broadcast.'
    : 'Signed transaction saved for recovery. Retry from the dApp with the same request key.', true);
}

async function submitSignedSpend(spend) {
  if (!spend?.signedTx || currentSpend !== spend) return;
  const operationWalletEpoch = walletDataEpoch;
  const button = byId('retry-submit');
  const originalContent = button.innerHTML;
  spend.submissionFailed = false;
  button.disabled = true;
  button.innerHTML = '<span class="button-spinner" aria-hidden="true"></span><span>Submitting</span>';
  setStage('submitting');
  setSendStatus('');
  try {
    const base = apiBases[spend.lock.networkId];
    let submittedTxid = spend.txid;
    if (!spend.networkAccepted) {
      let submitFailure = null;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 30_000);
      try {
        const response = await fetch(`${base}/tx`, {
          method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: spend.signedTx, signal: controller.signal,
        });
        submittedTxid = (await response.text()).trim().toLowerCase();
        if (!response.ok) submitFailure = new Error(`Mempool.space returned HTTP ${response.status}: ${submittedTxid.slice(0, 180)}`);
      } catch (error) {
        submitFailure = error;
      } finally {
        clearTimeout(timeout);
      }
      if (submitFailure) {
        // A retry can reach the explorer after the first POST was accepted but its
        // response was lost. Only this exact txid can recover the submitted state.
        try {
          const status = await fetchJsonWithTimeout(`${base}/tx/${encodeURIComponent(spend.txid)}/status`, 8_000, 'signed transaction recovery');
          if (typeof status?.confirmed !== 'boolean') throw submitFailure;
          submittedTxid = spend.txid;
          spend.submissionStatus = status;
        } catch {
          if (controller.signal.aborted) throw new Error('Mempool.space timed out while submitting. Retry to check whether this exact transaction was accepted.');
          throw submitFailure;
        }
      }
      if (submittedTxid !== spend.txid) throw new Error('Explorer returned a different transaction ID than the signed transaction.');
      spend.networkAccepted = true;
    }
    const marked = await sendMessage({
      type: 'pqsb:mark-broadcast',
      lockIds: spend.inputs.map((input) => input.lock.id),
      txid: submittedTxid,
      walletDataEpoch: operationWalletEpoch,
      ...(typeof spend.submissionStatus?.confirmed === 'boolean' ? {
        confirmed: spend.submissionStatus.confirmed,
        blockHeight: Number(spend.submissionStatus.block_height || 0),
        blockTime: Number(spend.submissionStatus.block_time || 0),
      } : {}),
    });
    if (!marked?.ok) throw new Error(marked?.error || 'Submitted, but the local vault status could not be updated.');
    const sentHistoryItem = spend.recoveryMetadataAvailable === false ? null : {
      txid: submittedTxid,
      networkId: spend.lock.networkId,
      direction: 'sent',
      amountSats: spend.recipientSats,
      netSats: -(Number(spend.recipientSats) + Number(spend.feeSats)),
      destination: spend.destination?.toLowerCase(),
      feeSats: Number(spend.feeSats),
      confirmed: spend.submissionStatus?.confirmed === true,
      blockHeight: Number(spend.submissionStatus?.block_height || 0),
      blockTime: Number(spend.submissionStatus?.block_time || 0),
      firstSeen: Date.now(),
    };
    const selfTransfer = sentHistoryItem && allLocks.some((lock) => lock.networkId === spend.lock.networkId
      && lock.address?.toLowerCase() === spend.destination?.toLowerCase());
    const receivedHistoryItem = selfTransfer ? {
      ...sentHistoryItem,
      direction: 'received',
      amountSats: spend.recipientSats,
      netSats: Number(spend.recipientSats),
    } : null;
    if (sentHistoryItem) {
      try {
        const entries = [sentHistoryItem, ...(receivedHistoryItem ? [receivedHistoryItem] : [])];
        const history = await writeHistoryUpdate(spend.lock.networkId, { entries }, { walletEpoch: operationWalletEpoch });
        if (activeNetworkId === spend.lock.networkId) {
          activity = applyUnsavedConfirmations(history, spend.lock.networkId, unsavedConfirmations, confirmationObservations);
          renderHistory();
        }
        networkSnapshots[spend.lock.networkId] = { ...networkSnapshots[spend.lock.networkId], history };
        await queueNetworkSnapshotsWrite(spend.lock.networkId, operationWalletEpoch);
      } catch {
        // The network already accepted the transaction. A later refresh can recover its history.
      }
    }
    byId('sent-txid').textContent = submittedTxid;
    byId('sent-explorer').href = `${explorerTxBases[spend.lock.networkId]}${submittedTxid}`;
    byId('send-error-text').textContent = '';
    byId('send-error').className = 'flow-status';
    setStage('broadcast');
    setSendStatus(spend.submissionStatus?.confirmed === true
      ? 'Transaction confirmed by the network.'
      : 'Submitted to Mempool.space. Submission is not confirmation.', true);
    await refreshBalances({ walletEpoch: operationWalletEpoch });
  } catch (error) {
    if (currentSpend !== spend) return;
    spend.submissionFailed = true;
    setStage('submitting');
    setSendStatus(error instanceof Error ? error.message : 'Could not submit the signed transaction.');
  } finally {
    button.innerHTML = originalContent;
    button.disabled = false;
  }
}
byId('retry-submit').addEventListener('click', () => {
  if (currentSpend?.submissionFailed) void submitSignedSpend(currentSpend);
});
byId('start-new-send').addEventListener('click', () => {
  sendRecoveryAvailable = false;
  openSend(null, { skipRecovery: true });
});
byId('done-send').addEventListener('click', () => {
  if (dappPaymentRequestId) window.close();
  else showView('home');
});
byId('cancel-spend').addEventListener('click', () => {
  if (currentSpend) currentSpend.cancelled = true;
  currentSpend = null;
  if (dappPaymentRequestId) {
    sendMessage({ type: 'pqsb:dapp-payment-reject', requestId: dappPaymentRequestId }).catch(() => {});
    window.close();
    return;
  }
  showView('home');
});

function updatePasswordSetup() {
  const password = byId('setup-password').value;
  const confirmation = byId('confirm-password').value;
  const checks = [password.length >= 8, /[a-z]/.test(password) && /[A-Z]/.test(password), /[0-9]/.test(password) || /[^A-Za-z0-9]/.test(password)];
  const score = password ? (checks[0] ? 1 + Number(checks[1]) + Number(checks[2]) + Number(password.length >= 12) : 1) : 0;
  const colors = ['#23233a', '#fb7185', '#f5b83d', '#7cc4ff', '#52d6a0'];
  const labels = ['', 'Weak', 'Fair', 'Good', 'Strong'];
  document.querySelectorAll('.password-strength i').forEach((bar, index) => {
    bar.style.background = index < score ? colors[score] : '#23233a';
  });
  byId('password-strength-label').textContent = password ? labels[score] : '';
  const guidance = !password ? 'Use 8+ characters with upper and lower case letters and a number or symbol. 12+ characters is stronger.'
    : !checks[0] ? 'Use at least 8 characters.'
      : !checks[1] ? 'Mix upper and lower case letters.'
        : !checks[2] ? 'Add a number or symbol.'
          : password.length < 12 ? 'Good. Use 12+ characters for a stronger password.' : 'Strong password.';
  byId('password-guidance').textContent = guidance;
  byId('password-guidance').className = `security-hint${checks.every(Boolean) ? ' success' : ''}`;
  const matches = confirmation.length > 0 && confirmation === password;
  byId('password-match').textContent = !confirmation ? '' : matches ? 'Passwords match.' : 'Passwords don’t match.';
  byId('password-match').className = `security-hint${confirmation ? matches ? ' success' : ' error' : ''}`;
  setDisabled('create-wallet-password', !checks.every(Boolean) || !matches || !byId('password-ack').checked);
}

function beginSeedSetup() {
  onboardingMnemonic = generateMnemonic(wordlist, 256);
  byId('seed-setup-title').textContent = 'Back up your wallet';
  byId('seed-setup-description').textContent = 'These 24 words derive your PQSB vault keys. Write them down in order and store them offline.';
  byId('seed-continue').querySelector('span').textContent = 'Continue';
  byId('seed-words').replaceChildren(...onboardingMnemonic.split(' ').map((word, index) => {
    const item = document.createElement('li');
    item.innerHTML = `<span>${index + 1}</span><strong></strong>`;
    item.querySelector('strong').textContent = word;
    return item;
  }));
  byId('seed-saved').checked = false;
  setDisabled('seed-continue', true);
  showSecurity('seed');
}
byId('seed-saved').addEventListener('change', () => { setDisabled('seed-continue', !byId('seed-saved').checked); });
byId('seed-continue').addEventListener('click', async () => {
  if (!byId('seed-saved').checked) return;
  showSecurity('setup');
  byId('setup-password').focus();
});
byId('copy-seed').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(onboardingMnemonic); byId('copy-seed').textContent = 'Copied'; }
  catch { byId('seed-error').textContent = 'Clipboard unavailable. Write down the words in order.'; byId('seed-error').hidden = false; }
});

for (const id of ['setup-password', 'confirm-password']) byId(id).addEventListener('input', updatePasswordSetup);
byId('password-ack').addEventListener('change', updatePasswordSetup);
document.querySelectorAll('.password-visibility').forEach((button) => button.addEventListener('click', () => {
  const input = byId(button.dataset.passwordTarget);
  const visible = input.type === 'password';
  input.type = visible ? 'text' : 'password';
  button.setAttribute('aria-label', visible ? 'Hide password' : 'Show password');
  button.innerHTML = visible
    ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3l18 18M10.6 5.1A10.4 10.4 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.2M6.6 6.6A17 17 0 0 0 2 12s3.5 7 10 7c1.6 0 3-.4 4.3-1M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>'
    : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>';
}));
byId('create-wallet-password').addEventListener('click', async () => {
  const button = byId('create-wallet-password');
  const passphrase = byId('setup-password').value;
  let walletCreated = false;
  button.disabled = true;
  button.querySelector('span').textContent = 'Creating password…';
  byId('setup-error').hidden = true;
  try {
    const result = await sendMessage({ type: 'pqsb:create-wallet-password', passphrase, mnemonic: onboardingMnemonic });
    if (!result?.ok) throw new Error(result?.error || 'Could not encrypt this wallet.');
    walletCreated = true;
    onboardingMnemonic = '';
    byId('seed-words').replaceChildren();
    byId('copy-seed').textContent = 'Copy phrase';
    byId('setup-password').value = '';
    byId('confirm-password').value = '';
    byId('password-ack').checked = false;
    showSecurity('success');
  } catch (error) {
    if (walletCreated) {
      showSecurity('unlock');
      byId('unlock-error').textContent = `Wallet encrypted. Reopen Poqum Wallet to continue. ${error instanceof Error ? error.message : ''}`.trim();
      byId('unlock-error').hidden = false;
      return;
    }
    byId('setup-error').textContent = error instanceof Error ? error.message : 'Could not encrypt this wallet.';
    byId('setup-error').hidden = false;
    button.querySelector('span').textContent = 'Create password';
    updatePasswordSetup();
  }
});
byId('unlock-password').addEventListener('keydown', (event) => {
  if (event.key === 'Enter') byId('unlock-wallet').click();
});
byId('unlock-password').addEventListener('input', () => {
  byId('unlock-error').hidden = true;
  byId('unlock-password-field').querySelector('.security-input').classList.remove('has-error');
  unlockPasswordNotice = '';
  renderUnlockDescription();
});
byId('unlock-wallet').addEventListener('click', async () => {
  const button = byId('unlock-wallet');
  const attempt = ++passwordUnlockGeneration;
  const passphrase = byId('unlock-password').value;
  if (!passphrase) {
    unlockPasswordNotice = 'Enter your password.';
    renderUnlockDescription();
    byId('unlock-error').hidden = true;
    byId('unlock-password-field').querySelector('.security-input').classList.add('has-error');
    return;
  }
  button.disabled = true;
  button.classList.add('is-loading');
  button.querySelector('span').textContent = 'Unlocking…';
  byId('unlock-error').hidden = true;
  try {
    const result = await sendMessage({ type: 'pqsb:unlock-wallet', passphrase });
    if (attempt !== passwordUnlockGeneration) return;
    if (!result?.ok) throw new Error(result?.error || 'Could not unlock this wallet.');
    byId('unlock-password').value = '';
    const state = await sendMessage({ type: 'pqsb:wallet-state' });
    if (attempt !== passwordUnlockGeneration) return;
    if (!state?.ok) throw new Error(state?.error || 'Could not check the wallet profile.');
    if (state.onboardingComplete === false) {
      await chrome.tabs.create({ url: chrome.runtime.getURL('onboarding.html?resume=1') });
      return;
    }
    await initializeWalletContent({ revealFrom: button, isCurrent: () => attempt === passwordUnlockGeneration });
  } catch (error) {
    if (attempt !== passwordUnlockGeneration) return;
    const incorrectPassword = error instanceof Error && error.message === 'That password did not unlock this wallet. Try again.';
    unlockPasswordNotice = incorrectPassword ? 'Incorrect password. Try again.' : '';
    renderUnlockDescription();
    if (incorrectPassword) {
      byId('unlock-error').querySelector('span').textContent = 'Incorrect password. Try again.';
      byId('unlock-error').hidden = false;
    } else {
      byId('unlock-error').querySelector('span').textContent = error instanceof Error ? error.message : 'Could not unlock this wallet.';
      byId('unlock-error').hidden = false;
    }
    byId('unlock-password-field').querySelector('.security-input').classList.add('has-error');
    button.querySelector('span').textContent = 'Unlock wallet';
  } finally {
    if (attempt === passwordUnlockGeneration) {
      button.classList.remove('is-loading');
      button.disabled = false;
    }
  }
});
byId('unlock-fingerprint').addEventListener('click', async () => {
  if (isFirefoxActionPopup) {
    void openPersistentFingerprintPage('unlock').catch(() => {
      const status = byId('fingerprint-login-status');
      status.dataset.state = 'failed';
      status.textContent = 'Could not open the fingerprint unlock tab. Try again.';
      status.hidden = false;
    });
    return;
  }
  if (fingerprintLoginBusy) return;
  fingerprintLoginBusy = true;
  const attempt = ++fingerprintLoginGeneration;
  const button = byId('unlock-fingerprint');
  const status = byId('fingerprint-login-status');
  button.disabled = true;
  button.dataset.state = 'scanning';
  status.dataset.state = 'scanning';
  status.hidden = false;
  status.textContent = 'Scanning…';
  try {
    const passphrase = await getBiometricPassphrase();
    if (attempt !== fingerprintLoginGeneration) return;
    const unlocked = await sendMessage({ type: 'pqsb:unlock-wallet', passphrase });
    if (attempt !== fingerprintLoginGeneration) return;
    if (!unlocked?.ok) throw new Error(unlocked?.error || 'Could not unlock this wallet.');
    byId('unlock-password').value = '';
    status.dataset.state = 'success';
    status.textContent = 'Unlocked';
    button.dataset.state = 'success';
    button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
    const state = await sendMessage({ type: 'pqsb:wallet-state' });
    if (attempt !== fingerprintLoginGeneration) return;
    if (!state?.ok) throw new Error(state?.error || 'Could not check the wallet profile.');
    if (state.onboardingComplete === false) {
      await chrome.tabs.create({ url: chrome.runtime.getURL('onboarding.html?resume=1') });
      return;
    }
    await initializeWalletContent({ revealFrom: button, isCurrent: () => attempt === fingerprintLoginGeneration });
  } catch {
    if (attempt !== fingerprintLoginGeneration) return;
    button.disabled = false;
    button.dataset.state = 'failed';
    status.dataset.state = 'failed';
    status.textContent = 'Fingerprint not recognised. Try again or use your password.';
    button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 10a2 2 0 0 0-2 2c0 1.02-.1 2.51-.26 4 M14 13.12c0 2.38 0 6.38-1 8.88 M17.29 21.02c.12-.6.43-2.3.5-3.02 M2 12a10 10 0 0 1 18-6 M21.8 16c.2-2 .131-5.354 0-6 M5 19.5C5.5 18 6 15 6 12a6 6 0 0 1 .34-2 M8.65 22c.21-.66.45-1.32.57-2 M9 6.8a6 6 0 0 1 9 5.2v2"/></svg>';
  } finally {
    if (attempt === fingerprintLoginGeneration) fingerprintLoginBusy = false;
  }
});
byId('forgot-password').addEventListener('click', () => byId('forgot-password-dialog').showModal());
byId('forgot-password-close').addEventListener('click', () => byId('forgot-password-dialog').close());
byId('forgot-password-erase').addEventListener('click', async (event) => {
  const button = event.currentTarget;
  const copy = byId('forgot-password-copy');
  const originalCopy = copy.textContent;
  button.disabled = true;
  button.textContent = 'Erasing wallet…';
  try {
    const response = await new Promise((resolve, reject) => {
      chrome.runtime.sendMessage({ type: 'pqsb:erase-wallet' }, (result) => {
        const error = chrome.runtime.lastError;
        if (error) reject(new Error(error.message));
        else resolve(result);
      });
    });
    if (!response?.ok || response.erased !== true) throw new Error(response?.error || 'Could not erase this wallet.');
    byId('forgot-password-dialog').close();
    await chrome.tabs.create({ url: chrome.runtime.getURL('onboarding.html?restore=1') });
  } catch (error) {
    copy.textContent = error instanceof Error ? error.message : 'Could not erase this wallet. Try again.';
    button.textContent = 'Try again';
    button.disabled = false;
  }
  if (!button.disabled) setTimeout(() => {
    copy.textContent = originalCopy;
    button.textContent = 'Erase wallet and restore';
  }, 4000);
});
byId('forgot-password-dialog').addEventListener('click', (event) => {
  if (event.target === byId('forgot-password-dialog')) byId('forgot-password-dialog').close();
});

const BACKUP_FORMAT = 'pq-wallet-encrypted-backup';
const BACKUP_PAYLOAD_FORMAT = 'pq-wallet-backup-payload';
const BACKUP_VERSION = 1;
const BACKUP_ITERATIONS = 600_000;
let drawerAddressFilter = 'all';
let drawerBackupBlob = null;

function showDrawerPage(page) {
  const views = { home: 'settings-menu-home', addresses: 'drawer-addresses', backup: 'drawer-backup', settings: 'drawer-settings', 'help-about': 'drawer-help-about' };
  for (const [name, id] of Object.entries(views)) byId(id).hidden = name !== page;
  byId('drawer-close').hidden = page !== 'home';
  if (page === 'settings') {
    renderLanguageOptions();
    loadDrawerLevel();
    loadDrawerAutoLock();
    loadDrawerFingerprint().catch(() => {});
    loadDrawerDiagnostics().catch(() => {});
  }
}

function renderLanguageOptions() {
  const selected = localization.locale();
  byId('drawer-language-name').textContent = localization.displayName(selected);
  document.querySelectorAll('.language-option').forEach((option) => {
    const isSelected = option.dataset.locale === selected;
    option.setAttribute('aria-selected', String(isSelected));
    option.tabIndex = 0;
  });
}

byId('drawer-open-language').addEventListener('click', () => {
  renderLanguageOptions();
  byId('language-sheet').hidden = false;
  byId('drawer-open-language').setAttribute('aria-expanded', 'true');
  document.querySelector('.language-option[aria-selected="true"]')?.focus();
});
function closeLanguageSheet() {
  byId('language-sheet').hidden = true;
  byId('drawer-open-language').setAttribute('aria-expanded', 'false');
  byId('drawer-open-language').focus({ preventScroll: true });
}
byId('language-sheet-backdrop').addEventListener('click', closeLanguageSheet);
document.querySelectorAll('.language-option').forEach((option) => option.addEventListener('click', async () => {
  try {
    const changed = await localization.setLocale(option.dataset.locale);
    if (changed === false) return;
    renderHistory();
    renderLanguageOptions();
    closeLanguageSheet();
  } catch {
    // Keep the picker open if the selected locale could not be loaded or saved.
  }
}));

let persistentFingerprintSetupStarted = false;
function showPersistentFingerprintSetup() {
  if (fingerprintFlow !== 'setup' || !popupQuery.has('fullscreen') || persistentFingerprintSetupStarted) return;
  persistentFingerprintSetupStarted = true;
  settingsDrawer.inert = false;
  settingsDrawer.setAttribute('aria-hidden', 'false');
  showDrawerPage('settings');
  requestAnimationFrame(() => {
    settingsDrawer.classList.add('is-open');
    byId('drawer-fingerprint-sheet').hidden = false;
    byId('drawer-fingerprint-password').focus();
  });
  const cleanUrl = new URL(location.href);
  cleanUrl.searchParams.delete('fingerprint-flow');
  history.replaceState(history.state, '', cleanUrl.href);
}

function showDrawerStatus(id, message) {
  const target = byId(id);
  target.textContent = message;
  target.className = 'drawer-status error';
}

function drawerAddressState(lock) {
  if (lock.spentBy || lock.lock?.spent_by) return 'spent';
  if (lock.spendCommitment) return 'committed';
  return Number(lock.balance?.confirmed || 0) + Number(lock.balance?.unconfirmed || 0) > 0 ? 'funded' : 'fresh';
}

function renderDrawerAddresses() {
  const list = byId('drawer-address-list');
  const networkRows = allLocks.filter((lock) => lock.networkId === activeNetworkId);
  const rows = networkRows.filter((lock) => drawerAddressFilter === 'all' || drawerAddressState(lock) === drawerAddressFilter);
  list.replaceChildren();
  if (!rows.length) {
    const empty = document.createElement('p');
    empty.className = 'drawer-description';
    empty.textContent = networkRows.length === 0
      ? `No addresses on ${activeNetworkId === 'mainnet' ? 'Mainnet' : 'Testnet 4'} yet.`
      : drawerAddressFilter === 'all' ? 'No addresses on this chain yet.' : `No ${drawerAddressFilter} addresses on this chain.`;
    list.append(empty);
    return;
  }
  for (const lock of rows) {
    const state = drawerAddressState(lock);
    const card = document.createElement('article');
    card.className = `drawer-address-card ${state}`;
    const top = document.createElement('div');
    top.className = 'drawer-address-top';
    const badge = document.createElement('span');
    badge.className = 'drawer-address-state';
    badge.textContent = state.toUpperCase();
    top.append(badge);
    if (state !== 'spent' && state !== 'committed') {
      const copy = document.createElement('button');
      copy.className = 'drawer-address-copy';
      copy.type = 'button';
      copy.setAttribute('aria-label', 'Copy address');
      const copyIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/></svg>';
      const copiedIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';
      let copyFeedbackTimer;
      copy.innerHTML = copyIcon;
      copy.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(lock.address);
          clearTimeout(copyFeedbackTimer);
          copy.classList.add('is-copied');
          copy.setAttribute('aria-label', 'Address copied');
          copy.title = 'Address copied';
          copy.innerHTML = copiedIcon;
          copyFeedbackTimer = setTimeout(() => {
            copy.classList.remove('is-copied');
            copy.setAttribute('aria-label', 'Copy address');
            copy.removeAttribute('title');
            copy.innerHTML = copyIcon;
          }, 1400);
        }
        catch { showBalanceStatus('Could not copy the address.'); }
      });
      top.append(copy);
    } else {
      const warning = document.createElement('span');
      warning.className = 'drawer-address-balance';
      warning.textContent = 'Do not reuse';
      top.append(warning);
    }
    const address = document.createElement('div');
    address.className = 'drawer-address-value';
    address.textContent = lock.address || '';
    const balance = document.createElement('div');
    balance.className = 'drawer-address-balance';
    const commitmentStatus = lock.spendCommitment?.confirmed === true
      ? `confirmed${lock.spendCommitment.blockHeight ? ` · block ${lock.spendCommitment.blockHeight}` : ''}`
      : lock.spendCommitment?.confirmed === false
        ? 'seen by network · unconfirmed'
        : lock.spendCommitment?.state === 'broadcast' && !lock.spendCommitment.requestId
          ? 'submitted · confirmation not checked'
          : 'broadcast status unknown';
    balance.textContent = state === 'spent'
      ? lock.spendCommitment ? `Spent · ${commitmentStatus} · never receive here again` : 'Spent · never receive here again'
      : state === 'committed'
        ? `Signed transaction · ${commitmentStatus} · do not reuse`
        : `${Number(lock.balance?.confirmed || 0).toLocaleString()} sats confirmed${Number(lock.balance?.unconfirmed || 0) ? ` · ${Number(lock.balance.unconfirmed).toLocaleString()} sats unconfirmed` : ''}`;
    card.append(top, address, balance);
    list.append(card);
  }
}

function encodeBackupBytes(bytes) {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  return btoa(binary);
}

async function deriveBackupKey(passphrase, salt, usages, iterations = BACKUP_ITERATIONS) {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations, hash: 'SHA-256' }, material, { name: 'AES-GCM', length: 256 }, false, usages);
}

async function createDrawerBackup() {
  const passphrase = byId('drawer-backup-passphrase').value;
  const confirmation = byId('drawer-backup-confirm').value;
  const status = byId('drawer-backup-create-status');
  if (passphrase.length < 12) return showDrawerStatus(status.id, 'Use a passphrase with at least 12 characters.');
  if (passphrase !== confirmation) return showDrawerStatus(status.id, 'Passphrases don’t match.');
  const [vaultResult, stored] = await Promise.all([
    sendMessage({ type: 'pqsb:get-locks' }),
    chrome.storage.local.get([LEVEL_KEY, NETWORK_KEY, HISTORY_KEY, SNAPSHOT_KEY]),
  ]);
  if (!vaultResult?.ok) throw new Error(vaultResult?.error || 'Unlock the wallet before creating a backup.');
  const payload = {
    format: BACKUP_PAYLOAD_FORMAT, version: BACKUP_VERSION, createdAt: new Date().toISOString(),
    locks: vaultResult.locks && typeof vaultResult.locks === 'object' ? vaultResult.locks : {},
    settings: { defaultLevel: SUPPORTED_LEVELS.includes(Number(stored[LEVEL_KEY])) ? Number(stored[LEVEL_KEY]) : 72, networkId: networkNames[stored[NETWORK_KEY]] ? stored[NETWORK_KEY] : 'testnet4' },
    history: stored[HISTORY_KEY] && typeof stored[HISTORY_KEY] === 'object' ? stored[HISTORY_KEY] : {},
    snapshots: stored[SNAPSHOT_KEY] && typeof stored[SNAPSHOT_KEY] === 'object' ? stored[SNAPSHOT_KEY] : {},
  };
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveBackupKey(passphrase, salt, ['encrypt']);
  const plaintext = new TextEncoder().encode(JSON.stringify(payload));
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext);
  const backup = {
    format: BACKUP_FORMAT, version: BACKUP_VERSION,
    kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: BACKUP_ITERATIONS, salt: encodeBackupBytes(salt) },
    cipher: { name: 'AES-GCM', iv: encodeBackupBytes(iv) }, ciphertext: encodeBackupBytes(new Uint8Array(ciphertext)),
  };
  drawerBackupBlob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
  byId('drawer-backup-passphrase').value = '';
  byId('drawer-backup-confirm').value = '';
  status.textContent = '';
  status.className = 'drawer-status';
  byId('drawer-backup-form').hidden = true;
  byId('drawer-backup-done').hidden = false;
}

function saveDrawerBackup() {
  if (!drawerBackupBlob) return;
  const url = URL.createObjectURL(drawerBackupBlob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `pq-wallet-backup-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

async function loadDrawerLevel() {
  const stored = await chrome.storage.local.get(LEVEL_KEY);
  const selected = Number(stored[LEVEL_KEY]);
  const level = SUPPORTED_LEVELS.includes(selected) ? selected : 72;
  document.querySelectorAll('.drawer-level').forEach((button) => {
    button.classList.toggle('active', Number(button.dataset.level) === level);
    button.dataset.saved = String(level);
  });
  byId('drawer-level-summary').textContent = level === 72 ? '72 · default' : String(level);
  byId('drawer-level-status').textContent = '';
  byId('drawer-level-status').className = 'drawer-status';
}

async function loadDrawerAutoLock() {
  const result = await sendMessage({ type: 'pqsb:get-auto-lock-settings' });
  if (!result?.ok) return;
  const enabled = result.enabled !== false;
  const minutes = [1, 5, 15, 30].includes(Number(result.minutes)) ? Number(result.minutes) : 5;
  const toggle = byId('drawer-auto-lock-toggle');
  toggle.setAttribute('aria-checked', String(enabled));
  toggle.classList.toggle('enabled', enabled);
  const summary = byId('drawer-auto-lock-summary');
  summary.disabled = !enabled;
  summary.hidden = !enabled;
  summary.textContent = enabled ? `After ${minutes} min · Change` : '';
  document.querySelectorAll('[data-auto-lock-min]').forEach((button) => button.classList.toggle('active', Number(button.dataset.autoLockMin) === minutes));
  for (const id of ['drawer-auto-lock-status', 'drawer-auto-lock-options-status']) {
    byId(id).textContent = '';
    byId(id).className = 'drawer-status';
  }
}

let drawerOptionsMode = null;
function openDrawerOptionsSheet(mode) {
  drawerOptionsMode = mode;
  const isLevel = mode === 'level';
  byId('drawer-options-title').textContent = isLevel ? 'Security level for new vaults' : 'Lock after';
  byId('drawer-options-description').textContent = isLevel
    ? 'Applies to new vaults only. Vaults you already created don’t change.'
    : 'Wallet locks after this much inactivity.';
  byId('drawer-auto-lock-options').hidden = isLevel;
  byId('drawer-level-options').hidden = !isLevel;
  byId('drawer-level-status').textContent = '';
  byId('drawer-level-status').className = 'drawer-status';
  byId('drawer-auto-lock-options-status').textContent = '';
  byId('drawer-auto-lock-options-status').className = 'drawer-status';
  byId('drawer-options-sheet').hidden = false;
  byId('drawer-options-done').focus();
}

function closeDrawerOptionsSheet() {
  byId('drawer-options-sheet').hidden = true;
  if (drawerOptionsMode === 'level') byId('drawer-open-level-options').focus({ preventScroll: true });
  else byId('drawer-auto-lock-summary').focus({ preventScroll: true });
  drawerOptionsMode = null;
}

async function loadDrawerFingerprint() {
  const enabled = await hasBiometricUnlock();
  const toggle = byId('drawer-fingerprint-toggle');
  toggle.setAttribute('aria-checked', String(enabled));
  toggle.classList.toggle('enabled', enabled);
  byId('drawer-fingerprint-description').textContent = enabled
    ? 'On · unlock with your fingerprint'
    : 'Unlock without typing your password';
}

async function loadDrawerDiagnostics() {
  const stored = await chrome.storage.local.get(DIAGNOSTICS_KEY);
  let enabled = stored[DIAGNOSTICS_KEY] !== false;
  if (firefoxDataPermissionSupported) {
    const permissions = await browser.permissions.getAll();
    enabled = enabled && permissions.data_collection?.includes('technicalAndInteraction') === true;
  }
  const toggle = byId('drawer-diagnostics-toggle');
  toggle.setAttribute('aria-checked', String(enabled));
  toggle.classList.toggle('enabled', enabled);
  const status = byId('drawer-diagnostics-status');
  status.textContent = '';
  status.className = 'drawer-status';
}

let diagnosticsFirstOpenShowing = false;
let diagnosticsFirstOpenDismissal = Promise.resolve();
let resolveDiagnosticsFirstOpenDismissal = null;
async function showDiagnosticsFirstOpenNotice() {
  if (diagnosticsFirstOpenShowing || popupQuery.has('fingerprint-flow') || dappPaymentRequestId) return;
  const stored = await chrome.storage.local.get([DIAGNOSTICS_KEY, DIAGNOSTICS_NOTICE_KEY]);
  if (stored[DIAGNOSTICS_NOTICE_KEY] === true) return;

  let enabled = stored[DIAGNOSTICS_KEY];
  if (enabled === undefined) {
    enabled = true;
    if (firefoxDataPermissionSupported) {
      const permissions = await browser.permissions.getAll();
      enabled = permissions.data_collection?.includes('technicalAndInteraction') === true;
    }
    await chrome.storage.local.set({ [DIAGNOSTICS_KEY]: enabled });
    if (enabled) await initializeSentryUi();
  }
  if (!enabled) {
    await chrome.storage.local.set({ [DIAGNOSTICS_NOTICE_KEY]: true });
    return;
  }

  await new Promise((resolve) => window.setTimeout(resolve, 650));
  if (byId('home-view').hidden) return;
  if (!byId('currency-sheet').hidden) closeCurrencySheet(false);
  diagnosticsFirstOpenDismissal = new Promise((resolve) => { resolveDiagnosticsFirstOpenDismissal = resolve; });
  diagnosticsFirstOpenShowing = true;
  byId('diagnostics-first-open').hidden = false;
  byId('diagnostics-first-open-done').focus();
}

async function dismissDiagnosticsFirstOpenNotice() {
  await chrome.storage.local.set({ [DIAGNOSTICS_NOTICE_KEY]: true });
  diagnosticsFirstOpenShowing = false;
  byId('diagnostics-first-open').hidden = true;
  resolveDiagnosticsFirstOpenDismissal?.();
  resolveDiagnosticsFirstOpenDismissal = null;
  diagnosticsFirstOpenDismissal = Promise.resolve();
}

async function setDrawerDiagnostics(enabled) {
  if (firefoxDataPermissionSupported) {
    const permission = { data_collection: ['technicalAndInteraction'] };
    if (enabled) {
      const granted = await browser.permissions.request(permission);
      if (!granted) throw new Error('Firefox did not grant permission to share diagnostics.');
    }
  }
  await chrome.storage.local.set({ [DIAGNOSTICS_KEY]: enabled });
  if (enabled) await initializeSentryUi();
  else {
    await stopSentryUi();
    if (firefoxDataPermissionSupported) await browser.permissions.remove({ data_collection: ['technicalAndInteraction'] });
  }
  await loadDrawerDiagnostics();
}

async function saveDrawerAutoLock(enabled, minutes) {
  const result = await sendMessage({ type: 'pqsb:set-auto-lock-settings', enabled, minutes });
  if (!result?.ok) throw new Error(result?.error || 'Could not save auto-lock settings.');
  await loadDrawerAutoLock();
}

document.querySelectorAll('.drawer-back').forEach((button) => button.addEventListener('click', () => showDrawerPage('home')));
byId('drawer-diagnostics-toggle').addEventListener('click', async () => {
  const toggle = byId('drawer-diagnostics-toggle');
  const enabled = toggle.getAttribute('aria-checked') !== 'true';
  const status = byId('drawer-diagnostics-status');
  toggle.disabled = true;
  status.textContent = '';
  try { await setDrawerDiagnostics(enabled); }
  catch (error) {
    await loadDrawerDiagnostics();
    status.textContent = error instanceof Error ? error.message : 'Could not update diagnostics settings.';
    status.className = 'drawer-status error';
  } finally { toggle.disabled = false; }
});
byId('diagnostics-first-open-done').addEventListener('click', () => {
  void dismissDiagnosticsFirstOpenNotice().catch(() => {});
});
byId('diagnostics-first-open-off').addEventListener('click', async () => {
  const button = byId('diagnostics-first-open-off');
  const status = byId('diagnostics-first-open-status');
  button.disabled = true;
  status.textContent = '';
  try {
    await setDrawerDiagnostics(false);
    await dismissDiagnosticsFirstOpenNotice();
  } catch (error) {
    status.textContent = error instanceof Error ? error.message : 'Could not turn off diagnostics.';
    status.className = 'drawer-status error';
  } finally { button.disabled = false; }
});
document.querySelectorAll('[data-address-filter]').forEach((button) => button.addEventListener('click', () => {
  drawerAddressFilter = button.dataset.addressFilter;
  document.querySelectorAll('[data-address-filter]').forEach((item) => item.classList.toggle('active', item === button));
  renderDrawerAddresses();
}));
byId('drawer-new-address').addEventListener('click', async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  try { await createVault({ reveal: false }); await loadLocks(); renderDrawerAddresses(); }
  catch (error) { showBalanceStatus(error instanceof Error ? error.message : 'Could not create an address.'); }
  finally { button.disabled = false; }
});
byId('drawer-create-backup').addEventListener('click', async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  const status = byId('drawer-backup-create-status');
  status.textContent = 'Encrypting vault keys…';
  try { await createDrawerBackup(); }
  catch (error) { showDrawerStatus(status.id, error instanceof Error ? error.message : 'Could not create backup.'); }
  finally { button.disabled = false; }
});
byId('drawer-save-backup').addEventListener('click', saveDrawerBackup);
byId('drawer-backup-again').addEventListener('click', () => { drawerBackupBlob = null; byId('drawer-backup-done').hidden = true; byId('drawer-backup-form').hidden = false; });
byId('drawer-open-restore').addEventListener('click', () => chrome.tabs.create({ url: chrome.runtime.getURL('onboarding.html?restore=1') }));
byId('drawer-change-password').addEventListener('click', () => {
  byId('drawer-password-sheet').hidden = false;
  byId('drawer-current-password').focus();
});
byId('drawer-auto-lock-toggle').addEventListener('click', async () => {
  const enabled = byId('drawer-auto-lock-toggle').getAttribute('aria-checked') !== 'true';
  try { await saveDrawerAutoLock(enabled, Number(document.querySelector('[data-auto-lock-min].active')?.dataset.autoLockMin) || 5); }
  catch (error) { showDrawerStatus('drawer-auto-lock-status', error instanceof Error ? error.message : 'Could not save auto-lock settings.'); }
});
byId('drawer-auto-lock-summary').addEventListener('click', () => openDrawerOptionsSheet('auto-lock'));
byId('drawer-open-level-options').addEventListener('click', async () => {
  await loadDrawerLevel();
  openDrawerOptionsSheet('level');
});
byId('drawer-options-backdrop').addEventListener('click', closeDrawerOptionsSheet);
byId('drawer-options-done').addEventListener('click', async () => {
  if (drawerOptionsMode !== 'level') return closeDrawerOptionsSheet();
  const selected = document.querySelector('.drawer-level.active');
  const level = Number(selected?.dataset.level);
  if (!SUPPORTED_LEVELS.includes(level)) return;
  try {
    if (level === Number(selected.dataset.saved)) {
      await loadDrawerLevel();
      closeDrawerOptionsSheet();
      return;
    }
    await chrome.storage.local.set({ [LEVEL_KEY]: level });
    defaultLevel = level;
    await loadDrawerLevel();
    closeDrawerOptionsSheet();
  } catch (error) {
    showDrawerStatus('drawer-level-status', error instanceof Error ? error.message : 'Could not save the default security level.');
  }
});
document.querySelectorAll('[data-auto-lock-min]').forEach((button) => button.addEventListener('click', async () => {
  if (byId('drawer-auto-lock-toggle').getAttribute('aria-checked') !== 'true') return;
  try { await saveDrawerAutoLock(true, Number(button.dataset.autoLockMin)); }
  catch (error) { showDrawerStatus('drawer-auto-lock-options-status', error instanceof Error ? error.message : 'Could not save auto-lock settings.'); }
}));
let fingerprintSetupController = null;
let fingerprintSetupGeneration = 0;
let fingerprintSetupCommitting = false;
function closeFingerprintSheet(force = false) {
  if (fingerprintSetupCommitting && force !== true) return;
  fingerprintSetupCommitting = false;
  fingerprintSetupGeneration += 1;
  fingerprintSetupController?.abort();
  fingerprintSetupController = null;
  byId('drawer-fingerprint-cancel-scan').disabled = false;
  byId('drawer-fingerprint-sheet').hidden = true;
  byId('fingerprint-password-step').hidden = false;
  byId('fingerprint-scan-step').hidden = true;
  byId('fingerprint-done-step').hidden = true;
  byId('drawer-fingerprint-password').value = '';
  byId('drawer-fingerprint-error').hidden = true;
  byId('drawer-fingerprint-continue').disabled = false;
}
byId('drawer-fingerprint-backdrop').addEventListener('click', closeFingerprintSheet);
byId('drawer-fingerprint-cancel-scan').addEventListener('click', closeFingerprintSheet);
byId('drawer-fingerprint-done').addEventListener('click', () => {
  fingerprintSetupCommitting = false;
  closeFingerprintSheet();
  void loadDrawerFingerprint();
});
byId('drawer-fingerprint-toggle').addEventListener('click', async () => {
  const toggle = byId('drawer-fingerprint-toggle');
  const enabled = toggle.getAttribute('aria-checked') === 'true';
  if (!enabled && isFirefoxActionPopup) {
    void openPersistentFingerprintPage('setup').catch(() => {
      showDrawerStatus('drawer-level-status', 'Could not open the fingerprint setup tab. Try again.');
    });
    return;
  }
  if (enabled) {
    try {
      const result = await sendMessage({ type: 'pqsb:disable-biometric-unlock' });
      if (!result?.ok) throw new Error(result?.error || 'Could not turn off fingerprint unlock.');
      await loadDrawerFingerprint();
    } catch (error) {
      showDrawerStatus('drawer-level-status', error instanceof Error ? error.message : 'Could not turn off fingerprint unlock.');
    }
    return;
  }
  byId('drawer-fingerprint-sheet').hidden = false;
  byId('drawer-fingerprint-password').focus();
});
byId('drawer-fingerprint-password').addEventListener('keydown', (event) => {
  if (event.key !== 'Enter' || event.isComposing) return;
  event.preventDefault();
  if (!byId('drawer-fingerprint-continue').disabled) byId('drawer-fingerprint-continue').click();
});
byId('drawer-fingerprint-continue').addEventListener('click', async (event) => {
  const button = event.currentTarget;
  const password = byId('drawer-fingerprint-password').value;
  const error = byId('drawer-fingerprint-error');
  error.hidden = true;
  if (!password) {
    error.textContent = 'Enter your current password.';
    error.hidden = false;
    return;
  }
  button.disabled = true;
  const attempt = ++fingerprintSetupGeneration;
  fingerprintSetupCommitting = false;
  try {
    const result = await sendMessage({ type: 'pqsb:verify-wallet-password', passphrase: password });
    if (attempt !== fingerprintSetupGeneration) return;
    if (!result?.ok) throw new Error(result?.error || 'Could not confirm your password.');
    byId('fingerprint-password-step').hidden = true;
    byId('fingerprint-scan-step').hidden = false;
    byId('fingerprint-scan-status').textContent = 'Scanning…';
    fingerprintSetupController = new AbortController();
    await enableBiometricUnlock(password, {
      signal: fingerprintSetupController.signal,
      walletRevision: result.walletRevision,
      persist: async (record, walletRevision) => {
        fingerprintSetupCommitting = true;
        byId('drawer-fingerprint-cancel-scan').disabled = true;
        const saved = await sendMessage({ type: 'pqsb:save-biometric-unlock', record, walletRevision, setupGeneration: result.setupGeneration });
        if (!saved?.ok) throw new Error(saved?.error || 'Could not save fingerprint unlock.');
      },
    });
    if (attempt !== fingerprintSetupGeneration) return;
    fingerprintSetupCommitting = false;
    byId('drawer-fingerprint-cancel-scan').disabled = false;
    fingerprintSetupController = null;
    byId('fingerprint-scan-step').hidden = true;
    byId('fingerprint-done-step').hidden = false;
  } catch (caught) {
    if (attempt !== fingerprintSetupGeneration) return;
    fingerprintSetupCommitting = false;
    byId('drawer-fingerprint-cancel-scan').disabled = false;
    fingerprintSetupController = null;
    if (byId('drawer-fingerprint-sheet').hidden) return;
    byId('fingerprint-password-step').hidden = false;
    byId('fingerprint-scan-step').hidden = true;
    error.textContent = caught instanceof Error
      ? caught.name === 'NotAllowedError' ? 'Fingerprint wasn’t recognised. Try again or use your password.' : caught.message
      : 'Could not turn on fingerprint unlock. Use your password instead.';
    error.hidden = false;
  } finally {
    if (attempt === fingerprintSetupGeneration) button.disabled = false;
  }
});
function closeDrawerPasswordSheet() {
  byId('drawer-password-sheet').hidden = true;
  for (const id of ['drawer-current-password','drawer-new-password','drawer-confirm-password']) byId(id).value = '';
  byId('drawer-password-status').textContent = '';
}
byId('drawer-password-backdrop').addEventListener('click', closeDrawerPasswordSheet);
byId('drawer-save-password').addEventListener('click', async (event) => {
  const button = event.currentTarget;
  const status = byId('drawer-password-status');
  const currentPassphrase = byId('drawer-current-password').value;
  const newPassphrase = byId('drawer-new-password').value;
  if (!currentPassphrase) return showDrawerStatus(status.id, 'Enter your current password.');
  if (newPassphrase !== byId('drawer-confirm-password').value) return showDrawerStatus(status.id, 'New passwords don’t match.');
  button.disabled = true;
  status.textContent = 'Updating password…';
  status.className = 'drawer-status';
  try {
    const result = await sendMessage({ type: 'pqsb:change-wallet-password', currentPassphrase, newPassphrase });
    if (!result?.ok || !result.changed) throw new Error(result?.error || 'Could not change password.');
    status.textContent = 'Password updated.';
    status.className = 'drawer-status success';
    setTimeout(closeDrawerPasswordSheet, 900);
  } catch (error) { showDrawerStatus(status.id, error instanceof Error ? error.message : 'Could not change password.'); }
  finally { button.disabled = false; }
});
document.querySelectorAll('.drawer-level').forEach((button) => button.addEventListener('click', () => {
  document.querySelectorAll('.drawer-level').forEach((item) => item.classList.toggle('active', item === button));
  byId('drawer-level-status').textContent = '';
  byId('drawer-level-status').className = 'drawer-status';
}));
document.querySelectorAll('.drawer-backup-form input').forEach((input) => input.addEventListener('input', () => {
  const passphrase = byId('drawer-backup-passphrase');
  const confirmation = byId('drawer-backup-confirm');
  if (!passphrase || !confirmation) return;
  setDisabled('drawer-create-backup', passphrase.value.length < 12 || passphrase.value !== confirmation.value);
}));

let lastSessionTouch = 0;
for (const eventName of ['pointerdown', 'keydown', 'touchstart']) document.addEventListener(eventName, () => {
  const now = Date.now();
  if (now - lastSessionTouch < 10_000) return;
  lastSessionTouch = now;
  sendMessage({ type: 'pqsb:touch-wallet-session' }).catch(() => {});
}, { passive: true });
byId('open-wallet-after-setup').addEventListener('click', () => initializeWalletContent().catch((error) => {
  showSecurity('success');
  byId('success-error').textContent = error instanceof Error ? error.message : 'Wallet is protected, but could not be opened.';
  byId('success-error').hidden = false;
}));

async function initializeWalletContent({ revealFrom = null, isCurrent = () => true } = {}) {
  void refreshConnectedDappBadge();
  if (dappPaymentRequestId) {
    byId('security-view').hidden = false;
    byId('security-loading').hidden = false;
    byId('security-loading').textContent = 'Preparing payment review…';
    for (const id of ['home-view', 'receive-view', 'send-view']) byId(id).hidden = true;
  }
  if (dappPaymentRequestId) {
    const request = await sendMessageWithTimeout(
      { type: 'pqsb:dapp-payment-details', requestId: dappPaymentRequestId },
      10_000,
      'Payment request took too long to load. Reload Poqum and try again.',
    );
    if (!isCurrent()) return;
    if (!request?.ok) throw new Error(request?.error || 'Could not load the dApp payment request.');
    dappPaymentDetails = request;
    activeNetworkId = request.networkId;
  }
  const stored = await chrome.storage.local.get([NETWORK_KEY, LEVEL_KEY, BALANCE_UNIT_KEY, FIAT_CURRENCY_KEY]);
  if (!isCurrent()) return;
  selectedCurrency = isFiatCurrency(stored[FIAT_CURRENCY_KEY]) ? stored[FIAT_CURRENCY_KEY] : 'USD';
  balanceInSats = stored[BALANCE_UNIT_KEY] === true;
  const savedNetwork = stored[NETWORK_KEY];
  if (!dappPaymentRequestId && networkNames[savedNetwork]) activeNetworkId = savedNetwork;
  const savedLevel = Number(stored[LEVEL_KEY]);
  if (SUPPORTED_LEVELS.includes(savedLevel)) defaultLevel = savedLevel;
  byId('network').value = activeNetworkId;
  renderDrawerNetwork();
  await loadCachedBitcoinPrice();
  if (!isCurrent()) return;
  void refreshBitcoinPrice();
  const locks = await loadLocks();
  if (!isCurrent()) return;
  void refreshConnectedDappBadge();
  if (dappPaymentRequestId) {
    if (locks.length) void refreshBalances({ showChecking: false }).catch(() => {});
    else renderHistory();
    await openDappPaymentReview();
  } else {
    if (revealFrom) {
      if (!(await revealUnlockedHome(revealFrom))) return;
    } else showView('home');
    if (!isCurrent()) return;
    showPersistentFingerprintSetup();
    await showDiagnosticsFirstOpenNotice().catch(() => {});
    if (!isCurrent()) return;
    if (locks.length) await refreshBalances({ showChecking: false });
    else renderHistory();
    if (!isCurrent()) return;
    await resumeQrCameraAfterPermission();
  }
}

async function initialize() {
  byId('security-loading').hidden = false;
  try {
    const currentRequestId = new URLSearchParams(location.search).get('request');
    let pending = null;
    try {
      const response = await sendMessage({ type: 'pqsb:get-pending-dapp-request', requestId: currentRequestId || undefined });
      if (!response?.ok) throw new Error(response?.error || 'Could not check pending dApp approvals.');
      pending = response?.pending || null;
    } catch (workerError) {
      const stored = await chrome.storage.session.get(DAPP_PENDING_KEY);
      const requests = stored[DAPP_PENDING_KEY] && typeof stored[DAPP_PENDING_KEY] === 'object' ? stored[DAPP_PENDING_KEY] : {};
      pending = currentRequestId
        ? (requests[currentRequestId]?.requesterUnavailable ? null : requests[currentRequestId]) || null
        : Object.values(requests).filter((request) => !request?.requesterUnavailable && !request?.invalidated)
          .sort((a, b) => Number(a.createdAt || 0) - Number(b.createdAt || 0))[0] || null;
      if (pending && !pending.requestId) pending = { requestId: pending.id, kind: pending.kind };
      if (!pending && workerError && currentRequestId) throw workerError;
    }
    if (pending?.requestId) {
      const sidepanelLayout = document.documentElement.classList.contains('sidepanel')
        || new URLSearchParams(location.search).get('surface') === 'sidepanel';
      const actionPopupLayout = !sidepanelLayout && !new URLSearchParams(location.search).has('fullscreen');
      const target = pending.kind === 'payment'
        ? chrome.runtime.getURL(`dapp-payment.html?request=${encodeURIComponent(pending.requestId)}${sidepanelLayout ? '&layout=sidepanel' : ''}&surface=extension`)
        : chrome.runtime.getURL(`dapp-approval.html?request=${encodeURIComponent(pending.requestId)}${pending.kind === 'message' ? '&type=message' : ''}${sidepanelLayout ? '&layout=sidepanel' : actionPopupLayout ? '&layout=popup' : ''}&surface=extension`);
      if (location.href !== target) {
        location.replace(target);
        return;
      }
    } else if (dappPaymentRequestId) {
      location.replace(chrome.runtime.getURL('popup.html'));
      return;
    }
  } catch (error) {
    byId('security-loading').textContent = error instanceof Error
      ? `${error.message} Reload Poqum to try again.`
      : 'Could not check for pending dApp approvals. Reload Poqum to try again.';
    byId('security-loading').hidden = false;
    return;
  }
  const state = await sendMessage({ type: 'pqsb:wallet-state' });
  if (!state?.ok) throw new Error(state?.error || 'Could not check wallet security.');
  if (!state.initialized) {
    if (!state.hasLegacyVaults) {
      await chrome.tabs.create({ url: chrome.runtime.getURL('onboarding.html') });
      return;
    }
    beginSeedSetup();
    return;
  }
  if (!state.unlocked) {
    showSecurity('unlock');
    byId('unlock-password').focus();
    return;
  }
  if (state.onboardingComplete === false) {
    await chrome.tabs.create({ url: chrome.runtime.getURL('onboarding.html?resume=1') });
    return;
  }
  await initializeWalletContent();
}

initialize().catch((error) => {
  byId('security-loading').textContent = error instanceof Error ? error.message : 'Could not load wallet.';
  byId('security-loading').hidden = false;
});
import { generateMnemonic, wordlist } from './src/bip39.js';
