export function isCurrentDappPaymentConnection(pending, connection) {
  return Boolean(pending && connection
    && typeof pending.connectionId === 'string'
    && connection.origin === pending.origin
    && connection.connectionId === pending.connectionId);
}
