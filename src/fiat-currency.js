export const FIAT_CURRENCY_KEY = 'pq-wallet-fiat-currency-v1';
export const FIAT_CURRENCIES = [
  ['USD', '$', 'US dollar'], ['EUR', '€', 'Euro'], ['GBP', '£', 'British pound'],
  ['CHF', '₣', 'Swiss franc'], ['CAD', 'C$', 'Canadian dollar'], ['AUD', 'A$', 'Australian dollar'],
  ['JPY', '¥', 'Japanese yen'], ['CNY', '¥', 'Chinese yuan'], ['INR', '₹', 'Indian rupee'],
  ['TRY', '₺', 'Turkish lira'], ['BRL', 'R$', 'Brazilian real'], ['KRW', '₩', 'South Korean won'],
].map(([code, symbol, name]) => ({ code, symbol, name }));

export function isFiatCurrency(code) {
  return code === 'none' || FIAT_CURRENCIES.some((currency) => currency.code === code);
}

export function fiatCurrencySymbol(code) {
  return FIAT_CURRENCIES.find((currency) => currency.code === code)?.symbol || '';
}

export function currencyGroups(query = '') {
  const search = query.trim().toLowerCase();
  const matches = FIAT_CURRENCIES.filter(({ code, name }) =>
    code.toLowerCase().includes(search) || name.toLowerCase().includes(search));
  if (search) return [{ label: 'RESULTS', currencies: matches }];
  const popular = ['USD', 'EUR', 'GBP'];
  return [
    { label: '', currencies: [{ code: 'none', symbol: '—', name: 'Don’t show fiat values' }] },
    { label: 'POPULAR', currencies: matches.filter(({ code }) => popular.includes(code)) },
    { label: 'ALL CURRENCIES', currencies: matches.filter(({ code }) => !popular.includes(code)).sort((a, b) => a.code.localeCompare(b.code)) },
  ];
}

export function formatFiatSats(sats, code, price) {
  if (code === 'none' || !isFiatCurrency(code) || !Number.isFinite(price) || price < 0) return '';
  return `≈ ${new Intl.NumberFormat('en-US', { style: 'currency', currency: code }).format(Number(sats) / 100_000_000 * price)} ${code}`;
}
