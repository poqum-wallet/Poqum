export async function signedDappPaymentCommitmentState(requestId, { readSignedRequests, readLocks }) {
  try {
    const signedRequests = await readSignedRequests();
    if (signedRequests && typeof signedRequests === 'object' && signedRequests[requestId]) return true;
    const locks = await readLocks();
    return Object.values(locks || {}).some((lock) => lock.spendCommitment?.requestId === requestId
      && lock.spendCommitment.signedTransactionHex);
  } catch {
    // Unknown is distinct from unsigned: callers must preserve a possibly signed request.
    return null;
  }
}
