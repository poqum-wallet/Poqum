export function supportsMultiVaultSpend(lock) {
  return Number(lock?.signatureVersion ?? lock?.lock?.signatureVersion) === 2
    && Number(lock?.lock?.sighashType) === 0x81;
}

export function isReusableReceiveVault(lock) {
  return supportsMultiVaultSpend(lock)
    && !lock.spentBy
    && !lock.lock?.spent_by
    && !lock.spendCommitment
    && Number(lock.balance?.confirmed || 0) + Number(lock.balance?.unconfirmed || 0) === 0;
}
