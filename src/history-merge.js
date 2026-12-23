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

export function inferSelfTransferAmount(transaction, previousSent, ownedAddresses, ownedLocksByAddress) {
  const savedAmount = Number(previousSent?.amountSats);
  if (Number.isSafeInteger(savedAmount) && savedAmount > 0 && savedAmount < transaction.walletInputSats
    && ownedAddresses.has(previousSent?.destination)) return savedAmount;

  const txTime = Number(transaction.blockTime || 0) * 1_000 || Number(previousSent?.firstSeen || 0);
  const changeOutputs = (transaction.vout || []).filter((output) => {
    const lock = ownedLocksByAddress.get(output.scriptpubkey_address);
    if (!lock || !/^Change vault\b/i.test(String(lock.label || ''))) return false;
    const createdAt = Date.parse(lock.createdAt || '');
    return txTime > 0 && Number.isFinite(createdAt) && Math.abs(createdAt - txTime) <= 30 * 60 * 1_000;
  });
  if (changeOutputs.length !== 1) return 0;
  const amount = transaction.walletOutputSats - Number(changeOutputs[0].value || 0);
  return Number.isSafeInteger(amount) && amount > 0 && amount < transaction.walletInputSats ? amount : 0;
}

export async function recheckHistoryConfirmations(history, {
  networkId, confirmations, shouldCheck, fetchStatus, nextObservation, limit = 20,
}) {
  const txids = [...new Set(history.filter(shouldCheck).map((tx) => tx.txid))].slice(0, limit);
  return Promise.allSettled(txids.map(async (txid) => {
    const observedAt = nextObservation();
    const status = await fetchStatus(txid);
    if (status?.confirmed === true && Number(status.block_height) > 0) {
      updateUnsavedConfirmation(networkId, {
        txid, confirmed: true, blockHeight: status.block_height, blockTime: status.block_time,
      }, confirmations, observedAt, { create: true });
    } else if (status?.confirmed === false) {
      recordPendingConfirmation(networkId, txid, confirmations, observedAt, { create: true });
    }
    for (const tx of history) {
      if (tx.txid === txid) Object.assign(tx, applyUnsavedConfirmations([tx], networkId, confirmations)[0]);
    }
  }));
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
