export function maximumRecipientSats(inputTotalSats, feeSats) {
  if (!Number.isSafeInteger(inputTotalSats) || !Number.isSafeInteger(feeSats)
    || inputTotalSats <= 0 || feeSats < 0 || feeSats >= inputTotalSats) return 0;
  const amount = inputTotalSats - feeSats;
  return amount >= 546 ? amount : 0;
}
