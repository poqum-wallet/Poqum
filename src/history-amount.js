function unitForNetwork(networkId) {
  return networkId === 'mainnet' ? 'BTC' : 'tBTC';
}

export function formatHistoryAmount(amountSats, { networkId = 'testnet4', showSats = false } = {}) {
  const amount = Math.abs(Number(amountSats) || 0);
  return showSats
    ? `${amount.toLocaleString()} sats`
    : `${(amount / 100_000_000).toFixed(8)} ${unitForNetwork(networkId)}`;
}

export function formatSignedHistoryAmount(amountSats, direction, options = {}) {
  const sign = direction === 'received' ? '+' : '−';
  return `${sign}${formatHistoryAmount(amountSats, options)}`;
}

export function formatHiddenHistoryAmount({ networkId = 'testnet4', showSats = false } = {}) {
  return showSats ? '•••••• sats' : `•••••••• ${unitForNetwork(networkId)}`;
}
