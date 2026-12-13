const $ = (id) => document.getElementById(id);
let provider = null;
let connectedAddress = '';
let busyAction = '';
const completedSteps = { access: false, identity: false, payment: false, blind: false };
const paymentRetryKeys = new Map();

function safeRetryKeyGet(key) {
  try {
    const stored = sessionStorage.getItem(key);
    if (stored) paymentRetryKeys.set(key, stored);
    return stored || paymentRetryKeys.get(key) || null;
  } catch {
    return paymentRetryKeys.get(key) || null;
  }
}

function safeRetryKeySet(key, value) {
  paymentRetryKeys.set(key, value);
  try { sessionStorage.setItem(key, value); } catch { /* The in-memory key still supports retries in this page. */ }
}

function safeRetryKeyRemove(key) {
  paymentRetryKeys.delete(key);
  try { sessionStorage.removeItem(key); } catch { /* A successful wallet result must not become a reported failure. */ }
}

function canonicalRecipientForRetry(address) {
  return address === address.toUpperCase() || address === address.toLowerCase()
    ? address.toLowerCase()
    : address;
}

function discoverProvider() {
  if (window.poqum && typeof window.poqum === 'object') return { api: window.poqum, name: 'Poqum' };
  if (window.unisat && typeof window.unisat === 'object') return { api: window.unisat, name: 'UniSat-compatible' };
  return null;
}

function renderProvider() {
  provider = discoverProvider();
  const dot = $('provider-dot');
  const label = $('provider-label');
  dot.className = `status-dot ${provider ? 'online' : 'offline'}`;
  $('provider-pill').classList.toggle('online', !!provider);
  label.textContent = provider ? `${provider.name} provider detected` : 'No compatible wallet provider found';
  $('connect').disabled = !provider || !!busyAction;
  $('connect').classList.toggle('connected', !!connectedAddress);
  $('connect-label').textContent = busyAction === 'connect' ? 'Waiting for approval in Poqum…' : connectedAddress ? 'Connected' : 'Connect Poqum';
  $('sign-message').textContent = busyAction === 'sign' ? 'Waiting for approval in Poqum…' : completedSteps.identity ? 'Sign again' : 'Sign message';
  $('message-label').hidden = completedSteps.identity;
  $('send-label').textContent = busyAction === 'payment' ? 'Waiting for approval in Poqum…' : completedSteps.payment ? 'Request again' : 'Request payment';
  $('try-blind-signing').textContent = busyAction === 'blind' ? 'Sending unreadable request…' : completedSteps.blind ? 'Try again' : 'Try blind signing';
  for (const id of ['connect', 'sign-message', 'send', 'try-blind-signing']) $(id).classList.toggle('busy', !!busyAction && busyAction === ({ connect: 'connect', 'sign-message': 'sign', send: 'payment', 'try-blind-signing': 'blind' })[id]);
  $('sign-message').disabled = !connectedAddress || !!busyAction;
  $('send').disabled = !provider || !connectedAddress || !!busyAction;
  $('try-blind-signing').disabled = !provider || !connectedAddress || !!busyAction;
  setCardState('access-card', 'access-status', false, completedSteps.access);
  setCardState('identity-card', 'identity-status', !connectedAddress, completedSteps.identity);
  setCardState('payment-card', 'payment-status', !connectedAddress, completedSteps.payment);
  setCardState('blind-card', 'blind-status', !connectedAddress, completedSteps.blind);
}

function log(message, data) {
  const list = $('request-log');
  const row = document.createElement('div');
  row.className = 'log-row';
  const time = document.createElement('time');
  time.textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
  const tag = document.createElement('strong');
  if (/blocked|blind signing/i.test(message)) {
    tag.className = 'bad';
    tag.textContent = 'blocked';
  } else if (/transaction|payment/i.test(message)) {
    tag.className = /reject|fail|error/i.test(message) ? 'warn' : 'ok';
    tag.textContent = 'payment';
  } else if (/signature|message signed/i.test(message)) {
    tag.className = /reject|fail|error/i.test(message) ? 'warn' : 'ok';
    tag.textContent = 'sign';
  } else if (/address access|connected|disconnect/i.test(message)) {
    tag.className = /reject|fail|error/i.test(message) ? 'warn' : 'ok';
    tag.textContent = /disconnect/i.test(message) ? 'disconnect' : 'connect';
  } else {
    tag.className = 'info';
    tag.textContent = 'request';
  }
  const text = document.createElement('span');
  text.textContent = message;
  row.append(time, tag, text);
  list.prepend(row);
  while (list.children.length > 8) list.lastElementChild.remove();
  if (/address access was approved/i.test(message)) completedSteps.access = true;
  if (/message signature returned/i.test(message)) completedSteps.identity = true;
  if (/signed transaction returned|wallet returned a payment result/i.test(message)) completedSteps.payment = true;
  if (/blind signing was blocked/i.test(message)) completedSteps.blind = true;
  renderProvider();
}

function setCardState(cardId, chipId, locked, done) {
  const card = $(cardId);
  const chip = $(chipId);
  if (!card || !chip) return;
  card.classList.toggle('locked', locked);
  card.classList.toggle('done', done);
  chip.hidden = !locked && !done;
  chip.className = `chip${done ? ' ok' : ''}${locked ? ' mute' : ''}`;
  chip.textContent = done ? '✓ Done' : locked ? 'Locked' : '';
}

function renderConnection(accounts = []) {
  connectedAddress = Array.isArray(accounts) ? (accounts[0] || '') : '';
  $('wallet-address').textContent = connectedAddress ? shortenAddress(connectedAddress) : 'Not connected. Connect Poqum to begin.';
  $('wallet-label').textContent = connectedAddress ? 'CONNECTED ADDRESS' : 'WALLET';
  $('wallet-dot').classList.toggle('on', !!connectedAddress);
  $('wallet-dot').hidden = !connectedAddress;
  $('disconnect').hidden = !connectedAddress;
  completedSteps.access = !!connectedAddress;
  if (!connectedAddress) {
    completedSteps.identity = false;
    completedSteps.payment = false;
    completedSteps.blind = false;
  }
  renderProvider();
}

function shortenAddress(address) {
  return address.length > 18 ? `${address.slice(0, 10)}…${address.slice(-5)}` : address;
}

async function connect() {
  renderProvider();
  if (!provider || busyAction) return log('No provider is available.');
  busyAction = 'connect';
  renderProvider();
  try {
    let accounts;
    if (typeof provider.api.requestAccounts === 'function') {
      accounts = await provider.api.requestAccounts();
    } else if (typeof provider.api.request === 'function') {
      const response = await provider.api.request('getAccounts', { purposes: ['payment'], message: 'Connect to the Poqum connection lab.' });
      if (response?.status === 'error') throw new Error(response.error?.message || 'Connection was rejected.');
      accounts = response?.result?.addresses?.map((item) => item.address) || response?.addresses?.map((item) => item.address) || [];
    } else {
      throw new Error('This provider does not expose a supported account connection method.');
    }
    const address = Array.isArray(accounts) ? accounts[0] : accounts;
    if (!address) throw new Error('The wallet returned no receiving address.');
    renderConnection([address]);
    renderProvider();
    log('Wallet connected. Address access was approved.', { provider: provider.name, address });
  } catch (error) {
    log(error instanceof Error ? error.message : 'Connection request failed.');
  } finally {
    busyAction = '';
    renderProvider();
  }
}

async function signMessage() {
  renderProvider();
  if (!provider || !connectedAddress || busyAction) return;
  busyAction = 'sign';
  renderProvider();
  const message = $('message').value;
  try {
    let result;
    if (typeof provider.api.signMessage === 'function') result = await provider.api.signMessage(message, 'ecdsa');
    else if (typeof provider.api.request === 'function') {
      result = await provider.api.request('signMessage', { address: connectedAddress, message });
      if (result?.status === 'error') throw new Error(result.error?.message || 'Signature was rejected.');
    } else throw new Error('Message signing is not supported by this provider.');
    const signature = typeof result === 'string' ? result : result?.signature;
    $('signature-result').textContent = `✓  Signature returned${typeof signature === 'string' && signature.length > 8 ? ` · ${signature.slice(0, 4)}…${signature.slice(-4)}` : ''}`;
    $('signature-result').hidden = false;
    completedSteps.identity = true;
    renderProvider();
    log('Message signature returned.', result);
  } catch (error) {
    $('signature-result').hidden = true;
    log(error instanceof Error ? error.message : 'Message signing failed.');
  } finally {
    busyAction = '';
    renderProvider();
  }
}

async function sendPayment() {
  renderProvider();
  if (!provider || !connectedAddress || busyAction) return;
  const submittedRecipient = $('recipient').value.trim();
  const recipient = canonicalRecipientForRetry(submittedRecipient);
  const amount = Number($('amount').value);
  if (!recipient || !Number.isSafeInteger(amount) || amount < 1) return log('Enter a recipient and a positive whole number of sats.');
  busyAction = 'payment';
  renderProvider();
  try {
    const retryKeyStorage = `poqum-payment-retry:${recipient}:${amount}`;
    let idempotencyKey = safeRetryKeyGet(retryKeyStorage);
    if (!idempotencyKey) {
      idempotencyKey = crypto.randomUUID();
      safeRetryKeySet(retryKeyStorage, idempotencyKey);
    }
    let result;
    if (typeof provider.api.sendBitcoin === 'function') result = await provider.api.sendBitcoin(submittedRecipient, amount, { idempotencyKey });
    else if (typeof provider.api.request === 'function') {
      result = await provider.api.request('sendTransfer', { recipients: [{ address: submittedRecipient, amountSats: BigInt(amount) }], senderAddress: connectedAddress, network: { type: 'Testnet' }, idempotencyKey });
      if (result?.status === 'error') throw new Error(result.error?.message || 'Payment was rejected.');
    } else throw new Error('Payments are not supported by this provider.');
    if (safeRetryKeyGet(retryKeyStorage) === idempotencyKey) safeRetryKeyRemove(retryKeyStorage);
    $('payment-fields').hidden = true;
    $('payment-result').textContent = '✓  Signed transaction returned';
    $('payment-result').hidden = false;
    completedSteps.payment = true;
    renderProvider();
    log(result?.signedTransactionHex
      ? 'Signed transaction returned to the dApp. It can now broadcast it.'
      : 'Wallet returned a payment result.', result);
  } catch (error) {
    log(error instanceof Error ? error.message : 'Payment request failed.');
  } finally {
    busyAction = '';
    renderProvider();
  }
}

async function tryBlindSigning() {
  renderProvider();
  if (!provider || !connectedAddress || busyAction) return log('No wallet provider is available.');
  busyAction = 'blind';
  renderProvider();
  const rawData = '0x9f3a21c97b84e0d1c5a6f2b97e3d40a18c6b5f7249d0e3a1b86c4f5d2e07a9b1';
  const label = $('blind-blocked-copy');
  try {
    await provider.api.request('signPsbt', { psbtHex: rawData });
    label.textContent = 'Unexpected response · review wallet behavior';
    $('blind-blocked-label').hidden = false;
    $('blind-not-tested').hidden = true;
    log('The wallet returned from the blind-signing request.', { method: 'signPsbt' });
  } catch (error) {
    completedSteps.blind = true;
    label.textContent = 'Unreadable request · blocked';
    $('blind-blocked-label').hidden = false;
    $('blind-not-tested').hidden = true;
    completedSteps.blind = true;
    $('try-blind-signing').textContent = 'Try again';
    log(error instanceof Error ? error.message : 'Blind signing was blocked.', {
      method: 'signPsbt',
      payload: rawData,
      result: 'Rejected in the dApp provider; no wallet approval was requested.',
    });
  }
  busyAction = '';
  renderProvider();
}

$('connect').addEventListener('click', connect);
$('sign-message').addEventListener('click', signMessage);
$('send').addEventListener('click', sendPayment);
$('try-blind-signing').addEventListener('click', tryBlindSigning);
$('clear-log').addEventListener('click', () => {
  $('request-log').replaceChildren();
});
$('disconnect').addEventListener('click', async () => {
  if (typeof provider?.api?.disconnect !== 'function') {
    return log('This wallet provider does not support disconnecting from the page.');
  }
  try {
    await provider.api.disconnect();
    renderConnection([]);
    renderProvider();
    log('Disconnected from Poqum. Connect again to request access.');
  } catch (error) {
    log(error instanceof Error ? error.message : 'Could not disconnect from Poqum.');
  }
});

window.addEventListener('poqum#initialized', renderProvider);
window.addEventListener('unisat#initialized', renderProvider);
window.addEventListener('load', () => {
  const activeProvider = discoverProvider()?.api;
  if (typeof activeProvider?.on === 'function') {
    activeProvider.on('accountsChanged', (accounts) => {
      renderConnection(accounts);
      renderProvider();
    });
    activeProvider.getAccounts?.().then((accounts) => {
      renderConnection(accounts);
      renderProvider();
    }).catch(() => {});
  }
});

renderProvider();
