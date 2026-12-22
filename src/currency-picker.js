import { currencyRadioIndex } from './fiat-currency.js';

// Only siblings of the sheet belong to the background of this view.
export function currencyBackgroundElements(sheet) {
  return [...(sheet.parentElement?.children || [])].filter((element) => element !== sheet && !element.inert);
}

export function inertCurrencyBackground(sheet) {
  const elements = currencyBackgroundElements(sheet);
  for (const element of elements) element.inert = true;
  return () => {
    for (const element of elements) element.inert = false;
  };
}

export function moveCurrencyRadioFocus(options, active, key) {
  const index = options.indexOf(active);
  if (index < 0) return null;
  const next = currencyRadioIndex(index, options.length, key);
  if (next < 0) return null;
  for (const [i, option] of options.entries()) {
    option.setAttribute('aria-checked', String(i === next));
    option.tabIndex = i === next ? 0 : -1;
  }
  options[next].focus();
  return options[next].dataset.currency;
}
