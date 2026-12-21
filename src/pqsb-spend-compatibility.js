export function supportsMultiVaultSpend(lock) {
  return Number(lock?.signatureVersion ?? lock?.lock?.signatureVersion) === 2
    && Number(lock?.lock?.sighashType) === 0x81;
}
