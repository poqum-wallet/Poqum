function historyKey(transaction) {
  const direction = transaction.direction || (Number(transaction.netSats || 0) < 0 ? 'sent' : 'received');
  return `${transaction.txid}:${direction}`;
}

export function confirmationKey(networkId, txid) {
  return `${networkId}:${txid}`;
}

export function updateUnsavedConfirmation(networkId, transaction, confirmations, observedAt, { create = false } = {}) {
  const key = confirmationKey(networkId, transaction.txid);
  const previous = confirmations.get(key);
  const blockHeight = Number(transaction.blockHeight);
  if ((!previous && !create) || !Number.isSafeInteger(observedAt)
    || (previous?.observedAt ?? -1) > observedAt || transaction.confirmed !== true
    || !Number.isSafeInteger(blockHeight) || blockHeight <= 0) return;
  const blockTime = Number(transaction.blockTime) || (previous?.blockHeight === blockHeight ? previous.blockTime : 0);
  confirmations.set(key, { blockHeight, blockTime, observedAt });
}

export function recordPendingConfirmation(networkId, txid, confirmations, observedAt, { create = false } = {}) {
  const key = confirmationKey(networkId, txid);
  const previous = confirmations.get(key);
  if ((!previous && !create) || !Number.isSafeInteger(observedAt) || (previous?.observedAt ?? -1) > observedAt) return;
  confirmations.set(key, { confirmed: false, blockHeight: 0, blockTime: 0, observedAt });
}

export function applyUnsavedConfirmations(history, networkId, confirmations) {
  return history.map((transaction) => {
    const confirmation = confirmations.get(confirmationKey(networkId, transaction.txid));
    return confirmation ? {
      ...transaction, confirmed: confirmation.confirmed !== false,
      blockHeight: confirmation.blockHeight, blockTime: confirmation.blockTime,
    } : transaction;
  });
}

export function selectHistoryObservation(previous, next) {
  if (!previous) return next;
  const conflict = previous.confirmed !== next.confirmed;
  const selected = previous.confirmed !== next.confirmed
    ? (previous.confirmed ? previous : next)
    : ((next.confirmationObservedAt ?? -1) > (previous.confirmationObservedAt ?? -1) ? next : previous);
  return { ...selected, confirmationConflict: Boolean(previous.confirmationConflict || next.confirmationConflict || conflict) };
}

export function mergeHistoryPreservingConfirmation(freshHistory, previousHistory) {
  const previousByKey = new Map(previousHistory.map((transaction) => [historyKey(transaction), transaction]));
  return new Map(freshHistory.map((transaction) => {
    const key = historyKey(transaction);
    const previous = previousByKey.get(key);
    return [key, {
      ...previous,
      ...transaction,
      confirmed: transaction.confirmed || previous?.confirmed === true,
      blockHeight: Number(transaction.blockHeight || previous?.blockHeight || 0),
      blockTime: Number(transaction.blockTime || previous?.blockTime || 0),
      firstSeen: previous?.firstSeen || transaction.firstSeen || 0,
      confirmationNeedsRecheck: previous?.confirmed === true && transaction.confirmed !== true,
    }];
  }));
}

export function reconcileConfirmationStatus(transaction, status) {
  const updated = { ...transaction };
  if (status?.confirmed === true || Number(status?.block_height) > 0) {
    updated.confirmed = true;
    updated.blockHeight = Number(status.block_height || updated.blockHeight || 0);
    updated.blockTime = Number(status.block_time || 0);
  } else if (updated.confirmationNeedsRecheck && status?.confirmed === false) {
    updated.confirmed = false;
    updated.blockHeight = 0;
    updated.blockTime = 0;
  }
  delete updated.confirmationNeedsRecheck;
  return updated;
}
