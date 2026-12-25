function historyKey(transaction) {
  const direction = transaction.direction || (Number(transaction.netSats || 0) < 0 ? 'sent' : 'received');
  return `${transaction.txid}:${direction}`;
}

export function confirmationKey(networkId, txid) {
  return `${networkId}:${txid}`;
}

// Fees can arrive independently of the rest of the transaction metadata.
export function mergeHistoryFee(existing, changes) {
  const merged = { ...existing, ...changes };
  const validFee = (value) => Number.isSafeInteger(value) && value >= 0;
  const revision = (row) => Number.isSafeInteger(row?.feeRevision) ? row.feeRevision
    : Number.isSafeInteger(row?.metadataRevision) ? row.metadataRevision : 0;
  if (validFee(existing?.feeSats) && (!validFee(changes.feeSats) || revision(existing) > revision(changes))) {
    merged.feeSats = existing.feeSats;
    merged.feeRevision = revision(existing);
  } else if (validFee(changes.feeSats)) {
    merged.feeRevision = revision(changes);
  } else {
    if (existing && 'feeSats' in existing) merged.feeSats = existing.feeSats;
    delete merged.feeRevision;
  }
  return merged;
}

// Keep observations while any operation can still return an older result.
// Once operations settle, only saved rows and unsaved markers need protection.
export function createHistoryObservationScopes(observations, confirmations, loadHistory) {
  const states = new Map();
  function stateFor(networkId) {
    if (!states.has(networkId)) states.set(networkId, { active: 0, generation: 0 });
    return states.get(networkId);
  }
  async function prune(networkId) {
    const state = stateFor(networkId);
    if (state.active) return;
    const generation = state.generation;
    let history;
    try { history = await loadHistory(networkId); } catch { return; }
    if (state.active || state.generation !== generation || !Array.isArray(history)) return;
    const retained = new Set(history.map((tx) => confirmationKey(networkId, tx.txid)));
    for (const key of observations.keys()) {
      if (key.startsWith(`${networkId}:`) && !retained.has(key) && !confirmations.has(key)) observations.delete(key);
    }
  }
  return {
    begin(networkId) {
      const state = stateFor(networkId);
      state.active++;
      state.generation++;
      let finished = false;
      return async () => {
        if (finished) return;
        finished = true;
        state.active--;
        await prune(networkId);
      };
    },
    invalidate(networkId) {
      stateFor(networkId).generation++;
      return prune(networkId);
    },
  };
}

// Keep the latest accepted observation after its pending storage write is cleared.
export function recordConfirmationObservation(networkId, transaction, confirmations, observations, observedAt, { markUnsaved = true } = {}) {
  const key = confirmationKey(networkId, transaction.txid);
  const previous = observations.get(key) || confirmations.get(key);
  if (!Number.isSafeInteger(observedAt) || (previous?.observedAt ?? -1) > observedAt) return previous;
  const blockHeight = Number(transaction.blockHeight);
  let next;
  if (transaction.confirmed === false) {
    next = { confirmed: false, blockHeight: 0, blockTime: 0, observedAt };
  } else if (transaction.confirmed === true && Number.isSafeInteger(blockHeight) && blockHeight > 0) {
    const blockTime = Number(transaction.blockTime) || (previous?.blockHeight === blockHeight ? previous.blockTime : 0);
    next = { blockHeight, blockTime, observedAt };
  } else {
    return previous;
  }
  observations.set(key, next);
  if (markUnsaved || confirmations.has(key)) confirmations.set(key, next);
  return next;
}

export function reconcileStoredConfirmations(history, networkId, confirmations, observations) {
  for (const tx of history) {
    const revision = tx.confirmationRevision;
    if (!Number.isSafeInteger(revision) || revision <= 0) continue;
    const key = confirmationKey(networkId, tx.txid);
    const accepted = recordConfirmationObservation(networkId, tx, confirmations, observations, revision, { markUnsaved: false });
    if (accepted?.observedAt === revision && (confirmations.get(key)?.observedAt ?? Infinity) <= revision) {
      confirmations.delete(key);
    }
  }
}

// Address-list pending results can order fresh rows, but a known confirmation
// needs a status recheck before it can be downgraded.
export function recordHistoryListObservation(networkId, transaction, previous, confirmations, observations, observedAt) {
  const known = observations.get(confirmationKey(networkId, transaction.txid));
  if (transaction.confirmed === false && (previous?.confirmed === true || (known && known.confirmed !== false))) return false;
  recordConfirmationObservation(networkId, transaction, confirmations, observations, observedAt, { markUnsaved: false });
  return true;
}

export function updateUnsavedConfirmation(networkId, transaction, confirmations, observedAt, { create = false } = {}) {
  if ((!create && !confirmations.has(confirmationKey(networkId, transaction.txid))) || transaction.confirmed !== true) return;
  recordConfirmationObservation(networkId, transaction, confirmations, confirmations, observedAt);
}

export function recordPendingConfirmation(networkId, txid, confirmations, observedAt, { create = false } = {}) {
  if (!create && !confirmations.has(confirmationKey(networkId, txid))) return;
  recordConfirmationObservation(networkId, { txid, confirmed: false }, confirmations, confirmations, observedAt);
}

export function applyUnsavedConfirmations(history, networkId, confirmations, observations) {
  return history.map((transaction) => {
    const key = confirmationKey(networkId, transaction.txid);
    const confirmation = observations?.get(key) || confirmations.get(key);
    return confirmation ? {
      ...transaction, confirmed: confirmation.confirmed !== false,
      blockHeight: confirmation.blockHeight, blockTime: confirmation.blockTime,
      ...(transaction.confirmations && transaction.blockHeight !== confirmation.blockHeight ? { confirmations: 0 } : {}),
    } : transaction;
  });
}

export function selectHistoryObservation(previous, next) {
  if (!previous) return next;
  const conflict = previous.confirmed !== next.confirmed;
  const selected = previous.confirmed !== next.confirmed
    ? (previous.confirmed ? previous : next)
    : ((next.confirmationObservedAt ?? -1) > (previous.confirmationObservedAt ?? -1) ? next : previous);
  const other = selected === previous ? next : previous;
  const validFee = (fee) => Number.isSafeInteger(fee) && fee >= 0;
  return {
    ...selected,
    ...(!validFee(selected.feeSats) && validFee(other.feeSats) ? { feeSats: other.feeSats } : {}),
    confirmationConflict: Boolean(previous.confirmationConflict || next.confirmationConflict || conflict),
  };
}

export function inferSelfTransferAmount(transaction, previousSent, ownedAddresses, ownedLocksByAddress) {
  const savedAmount = Number(previousSent?.amountSats);
  if (Number.isSafeInteger(savedAmount) && savedAmount > 0 && savedAmount < transaction.walletInputSats
    && ownedAddresses.has(previousSent?.destination)) return savedAmount;

  const outputs = (transaction.vout || []).filter((output) => ownedAddresses.has(output.scriptpubkey_address));
  if (outputs.length === 1) {
    const amount = Number(outputs[0].value);
    if (Number.isSafeInteger(amount) && amount > 0 && amount < transaction.walletInputSats) return amount;
  }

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
  networkId, confirmations, observations, shouldCheck, fetchStatus, nextObservation, isCurrent = () => true, limit = 20,
}) {
  const txids = [...new Set(history.filter(shouldCheck).map((tx) => tx.txid))].slice(0, limit);
  return Promise.allSettled(txids.map(async (txid) => {
    const observedAt = nextObservation();
    const status = await fetchStatus(txid);
    if (!isCurrent()) return;
    recordConfirmationObservation(networkId, {
      txid, confirmed: status?.confirmed, blockHeight: status?.block_height, blockTime: status?.block_time,
    }, confirmations, observations || confirmations, observedAt);
    for (const tx of history) {
      if (tx.txid === txid) Object.assign(tx, applyUnsavedConfirmations([tx], networkId, confirmations, observations)[0]);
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
