function historyKey(transaction) {
  const direction = transaction.direction || (Number(transaction.netSats || 0) < 0 ? 'sent' : 'received');
  return `${transaction.txid}:${direction}`;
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
    }];
  }));
}
