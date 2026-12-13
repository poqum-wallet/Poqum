export function isActivePendingDappRequest(request) {
  return Boolean(request && request.invalidated !== true && request.requesterUnavailable !== true);
}

export function matchesPendingDappConnectionCancellation(pending, { tabId, origin, requestIds }) {
  return Boolean(pending
    && pending.tabId === tabId
    && pending.origin === origin
    && Array.isArray(requestIds)
    && requestIds.includes(pending.clientRequestId));
}

export function bindPendingDappConnection(pending, connectionId) {
  if (!pending || typeof connectionId !== 'string' || !connectionId) {
    throw new Error('A pending connection requires a connection ID before it is published.');
  }
  pending.connectionId = connectionId;
  return pending;
}

export function isPendingDappRequestForConnection(pending, tabId, connectionId) {
  return Boolean(pending && pending.tabId === tabId
    && (!connectionId || pending.connectionId === connectionId));
}
