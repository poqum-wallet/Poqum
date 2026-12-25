import { mergeHistoryFee } from './history-merge.js';

function directionOf(tx) {
  if (tx.direction === 'sent' || tx.direction === 'received') return tx.direction;
  return Number(tx.netSats || 0) < 0 ? 'sent' : 'received';
}

function rowKey(tx) {
  return `${tx.txid}:${directionOf(tx)}`;
}

function sortTime(tx) {
  return tx.confirmed ? Number(tx.blockTime || 0) * 1_000 : Number(tx.firstSeen || 0);
}

function mergeRow(existing, changes) {
  const merged = mergeHistoryFee(existing, changes);
  if (existing && Number(existing.metadataRevision || 0) > Number(changes.metadataRevision || 0)) {
    for (const field of ['amountSats', 'netSats', 'destination', 'firstSeen', 'metadataRevision']) {
      if (field in existing) merged[field] = existing[field];
      else delete merged[field];
    }
  }
  if (existing && (merged.confirmed !== existing.confirmed || merged.blockHeight !== existing.blockHeight)
    && !Object.hasOwn(changes, 'confirmations')) merged.confirmations = 0;
  return merged;
}

const statusFields = ['confirmed', 'blockHeight', 'blockTime', 'confirmations', 'confirmationRevision'];

function preserveStatus(merged, existing) {
  for (const field of statusFields) {
    if (field in existing) merged[field] = existing[field];
    else delete merged[field];
  }
  return merged;
}

function revisionOf(tx) {
  return Number.isSafeInteger(tx?.confirmationRevision) ? tx.confirmationRevision : 0;
}

// Keep a bounded record of rows removed from the ten-row history. Once an
// entry is evicted, older batches must not reintroduce an unknown removed row.
const TRIMMED_ROW_LIMIT = 256;

function compactTrimmed(rows, floor = 0) {
  const entries = Object.entries(rows).sort((a, b) => b[1] - a[1]);
  for (const [, revision] of entries.slice(TRIMMED_ROW_LIMIT)) floor = Math.max(floor, revision);
  return { rows: Object.fromEntries(entries.slice(0, TRIMMED_ROW_LIMIT)), floor };
}

// A transaction can have both sent and received rows. Resolve its status
// before ranking or trimming either row.
function synchronizeStatuses(rows, preferred = []) {
  const latest = new Map();
  for (const tx of [...rows, ...preferred]) {
    const revision = revisionOf(tx);
    if (revision > 0 && revision >= revisionOf(latest.get(tx.txid))) latest.set(tx.txid, tx);
  }
  return rows.map((tx) => {
    const status = latest.get(tx.txid);
    return status ? preserveStatus({ ...tx }, status) : tx;
  });
}

function mergeRows(current, incoming, base, trimmed, batchRevision, watermark, trimmedFloor) {
  const rows = new Map(current.map((tx) => [rowKey(tx), tx]));
  const original = new Map(base.map((tx) => [rowKey(tx), tx]));
  const ambiguous = [];
  incoming = incoming.filter((tx) => {
    const key = rowKey(tx);
    const revision = batchRevision || revisionOf(tx);
    const admitted = rows.has(key) || !revision || revision > Math.max(trimmed[key] || 0, trimmedFloor);
    // An evicted key and a previously unseen key are indistinguishable after
    // compaction. Ask the caller to recheck competitive rows with a new revision.
    if (!admitted && revision > (trimmed[key] || 0) && revision <= trimmedFloor) ambiguous.push(tx);
    return admitted;
  });
  for (const tx of incoming) {
    const key = rowKey(tx);
    const existing = rows.get(key);
    const before = original.get(key);
    const changed = existing && (!before || existing.confirmed !== before.confirmed
      || existing.blockHeight !== before.blockHeight || existing.blockTime !== before.blockTime);
    let merged = mergeRow(existing, tx);
    if (existing && (revisionOf(existing) > revisionOf(tx)
      || (changed && !revisionOf(tx)))) merged = preserveStatus(merged, existing);
    rows.set(key, merged);
  }
  const merged = [...rows.values()];
  const preferred = incoming.map((tx) => rows.get(rowKey(tx)));
  const sorted = synchronizeStatuses(merged, preferred).sort((a, b) => sortTime(b) - sortTime(a)
    || (a.txid === b.txid ? Number(directionOf(a) === 'sent') - Number(directionOf(b) === 'sent') : 0));
  const nextTrimmed = { ...trimmed };
  for (const tx of sorted.slice(10)) {
    const key = rowKey(tx);
    nextTrimmed[key] = Math.max(nextTrimmed[key] || 0, batchRevision, revisionOf(tx), watermark);
  }
  for (const tx of sorted.slice(0, 10)) delete nextTrimmed[rowKey(tx)];
  const cutoff = sorted.length >= 10 ? sortTime(sorted[9]) : -Infinity;
  const revalidationCandidates = ambiguous.filter((tx) => sortTime(tx) >= cutoff)
    .sort((a, b) => sortTime(b) - sortTime(a));
  return { history: sorted.slice(0, 10), trimmed: nextTrimmed, revalidationCandidates };
}

// All history updates go through the worker so popup and side panel writes share a queue.
export function createHistoryStore(storage, historyKey, snapshotKey = 'pq-wallet-network-snapshots-v1') {
  let queue = Promise.resolve();
  let accepting = true;
  let lifecycleGeneration = 0;
  const watermarkKey = `${historyKey}-network-watermarks`;
  const refreshWatermarkKey = `${historyKey}-refresh-watermarks`;
  const trimmedKey = `${historyKey}-trimmed-rows`;
  const trimmedFloorKey = `${historyKey}-trimmed-floor`;
  const enqueue = (action) => {
    if (!accepting) return Promise.reject(new Error('History storage is paused.'));
    const generation = lifecycleGeneration;
    const task = queue.catch(() => {}).then(() => {
      if (!accepting || generation !== lifecycleGeneration) throw new Error('History storage is paused.');
      return action();
    });
    queue = task;
    return task;
  };
  const updateHistoryResult = ({ networkId, entries = [], base = [], patch = null, refreshRevision = 0, refreshComplete = true }) => enqueue(async () => {
      if (!['mainnet', 'testnet4'].includes(networkId)) throw new Error('Unsupported history network.');
      const stored = await storage.get([historyKey, snapshotKey, watermarkKey, refreshWatermarkKey, trimmedKey, trimmedFloorKey]);
      const histories = stored[historyKey] && typeof stored[historyKey] === 'object' ? stored[historyKey] : {};
      const watermarks = stored[watermarkKey] && typeof stored[watermarkKey] === 'object' ? stored[watermarkKey] : {};
      const refreshWatermarks = stored[refreshWatermarkKey] && typeof stored[refreshWatermarkKey] === 'object' ? stored[refreshWatermarkKey] : {};
      const trimmedRows = stored[trimmedKey] || {};
      const trimmedFloors = stored[trimmedFloorKey] || {};
      const trimmedFloor = Number.isSafeInteger(trimmedFloors[networkId]) ? trimmedFloors[networkId] : 0;
      const snapshot = stored[snapshotKey]?.[networkId]?.history;
      const current = synchronizeStatuses(Array.isArray(histories[networkId]) ? histories[networkId] : Array.isArray(snapshot) ? snapshot : []);
      if (patch && !current.length && !Array.isArray(histories[networkId]) && !Array.isArray(snapshot)) return { history: [], revalidationCandidates: [] };
      const watermark = Math.max(Number.isSafeInteger(watermarks[networkId]) ? watermarks[networkId] : 0,
        ...current.map(revisionOf));
      const batchRevision = Number.isSafeInteger(refreshRevision) ? refreshRevision : 0;
      const refreshWatermark = Number.isSafeInteger(refreshWatermarks[networkId]) ? refreshWatermarks[networkId] : 0;
      const result = patch
        ? { history: synchronizeStatuses(current.map((tx) => {
          if (tx.txid !== patch.txid) return tx;
          const merged = mergeRow(tx, patch.changes);
          return revisionOf(tx) > revisionOf(patch.changes) ? preserveStatus(merged, tx) : merged;
        })), trimmed: trimmedRows[networkId] || {} }
        : mergeRows(current, Array.isArray(entries) ? entries : [], Array.isArray(base) ? base : [],
          trimmedRows[networkId] || {}, batchRevision, Math.max(watermark, refreshWatermark), trimmedFloor);
      const history = result.history;
      const compacted = compactTrimmed(result.trimmed, trimmedFloor);
      const nextWatermark = (Array.isArray(entries) ? entries : []).reduce(
        (latest, tx) => Math.max(latest, revisionOf(tx)),
        Math.max(watermark, batchRevision, revisionOf(patch?.changes)),
      );
      await storage.set({
        [historyKey]: { ...histories, [networkId]: history },
        [watermarkKey]: { ...watermarks, [networkId]: nextWatermark },
        [refreshWatermarkKey]: { ...refreshWatermarks, [networkId]: refreshComplete && !patch
          ? Math.max(refreshWatermark, batchRevision) : refreshWatermark },
        [trimmedKey]: { ...trimmedRows, [networkId]: compacted.rows },
        [trimmedFloorKey]: { ...trimmedFloors, [networkId]: compacted.floor },
      });
      return { history, revalidationCandidates: result.revalidationCandidates || [] };
  });
  const updateHistory = (update) => updateHistoryResult(update).then((result) => result.history);
  updateHistory.withRevalidation = updateHistoryResult;
  updateHistory.pauseAndDrain = async () => {
    accepting = false;
    lifecycleGeneration += 1;
    await queue.catch(() => {});
  };
  updateHistory.resume = () => {
    accepting = true;
    lifecycleGeneration += 1;
  };
  updateHistory.beginObservation = () => enqueue(async () => {
    const key = `${historyKey}-observation-sequence`;
    const stored = await storage.get([key, historyKey, snapshotKey, watermarkKey, trimmedFloorKey]);
    const revisions = [stored[key], ...Object.values(stored[watermarkKey] || {}),
      ...Object.values(stored[trimmedFloorKey] || {}), ...['mainnet', 'testnet4'].flatMap((networkId) => [
      ...(Array.isArray(stored[historyKey]?.[networkId]) ? stored[historyKey][networkId] : []),
      ...(Array.isArray(stored[snapshotKey]?.[networkId]?.history) ? stored[snapshotKey][networkId].history : []),
    ].map((tx) => tx.confirmationRevision))];
    const previous = Math.max(0, ...revisions.filter(Number.isSafeInteger));
    const next = previous + 1;
    if (!Number.isSafeInteger(next)) throw new Error('History observation limit reached.');
    await storage.set({ [key]: next });
    return next;
  });
  return updateHistory;
}
