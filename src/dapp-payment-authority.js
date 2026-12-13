export function isCurrentDappPaymentConnection(pending, connection) {
  return Boolean(pending && connection
    && typeof pending.connectionId === 'string'
    && connection.origin === pending.origin
    && connection.connectionId === pending.connectionId);
}

export function isLiveDappPaymentRequester(pending, connections) {
  return typeof pending?.resolve === 'function'
    && isCurrentDappPaymentConnection(pending, connections?.[pending.tabId]);
}
