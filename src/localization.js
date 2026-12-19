export const LANGUAGE_KEY = 'pq-wallet-language-v1';
export const SUPPORTED_LOCALES = ['en', 'fr', 'es', 'ru', 'ja', 'zh-TW'];

const localeNames = {
  en: 'English',
  fr: 'Français',
  es: 'Español',
  ru: 'Русский',
  ja: '日本語',
  'zh-TW': '中文(繁體)',
};

const originalText = new WeakMap();
const originalAttributes = new WeakMap();
let activeMessages = {};
let activeLocale = 'en';
let mutationObserver;

function interpolate(template, values) {
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (_, key) => String(values[key] ?? `{${key}}`));
}

export function translateMessage(message, messages = activeMessages, values = {}) {
  if (typeof message !== 'string') return message;
  const whitespace = message.match(/^(\s*)([\s\S]*?)(\s*)$/);
  const source = whitespace?.[2] ?? message;
  const translated = translateCore(source, messages, values);
  return `${whitespace?.[1] ?? ''}${translated}${whitespace?.[3] ?? ''}`;
}

function translateCore(message, messages, values) {
  if (Object.hasOwn(messages, message)) return messages[message] ? interpolate(messages[message], values) : interpolate(message, values);
  for (const [pattern, translation] of Object.entries(messages)) {
    if (!pattern.includes('{')) continue;
    const parts = pattern.split(/\{([a-zA-Z0-9_]+)\}/g);
    const names = [];
    const expression = new RegExp(`^${parts.map((part, index) => {
      if (index % 2) { names.push(part); return '(.+?)'; }
      return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }).join('')}$`);
    const match = message.match(expression);
    if (!match) continue;
    const captured = Object.fromEntries(names.map((name, index) => [name, values[name] ?? match[index + 1]]));
    return translation ? interpolate(translation, captured) : interpolate(pattern, captured);
  }
  return message;
}

const localizedAttributes = ['aria-label', 'aria-description', 'title', 'placeholder', 'alt'];

function localizeTextNode(node) {
  const source = originalText.get(node) ?? node.nodeValue;
  if (originalText.has(node) && node.nodeValue === translateMessage(source)) return;
  if (!originalText.has(node)) originalText.set(node, source);
  const next = translateMessage(source);
  if (node.nodeValue !== next) node.nodeValue = next;
}

function localizeElement(element) {
  for (const attribute of localizedAttributes) {
    if (!element.hasAttribute(attribute)) continue;
    let originals = originalAttributes.get(element);
    if (!originals) { originals = new Map(); originalAttributes.set(element, originals); }
    const source = originals.get(attribute) ?? element.getAttribute(attribute);
    if (originals.has(attribute) && element.getAttribute(attribute) === translateMessage(source)) continue;
    originals.set(attribute, source);
    const next = translateMessage(source);
    if (element.getAttribute(attribute) !== next) element.setAttribute(attribute, next);
  }
}

function localizeSubtree(root) {
  if (root.nodeType === Node.TEXT_NODE) { localizeTextNode(root); return; }
  if (root.nodeType !== Node.ELEMENT_NODE && root.nodeType !== Node.DOCUMENT_NODE) return;
  if (root.nodeType === Node.ELEMENT_NODE) localizeElement(root);
  const document = root.nodeType === Node.DOCUMENT_NODE ? root : root.ownerDocument;
  const walker = document?.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  if (walker) {
    while (walker.nextNode()) {
      if (walker.currentNode.nodeType === Node.ELEMENT_NODE) localizeElement(walker.currentNode);
      else localizeTextNode(walker.currentNode);
    }
  }
}

function observeDocument(document) {
  mutationObserver?.disconnect();
  mutationObserver = new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === 'characterData') localizeTextNode(record.target);
      else if (record.type === 'attributes') localizeElement(record.target);
      else for (const node of record.addedNodes) localizeSubtree(node);
    }
  });
  mutationObserver.observe(document.documentElement, {
    subtree: true, childList: true, characterData: true, attributes: true,
    attributeFilter: localizedAttributes,
  });
}

async function loadMessages(locale, runtime) {
  const response = await fetch(runtime.getURL(`language/${locale}.json`));
  if (!response.ok) throw new Error(`Could not load ${locale} translations.`);
  return response.json();
}

export async function initializeLocalization({ document = globalThis.document, storage = globalThis.chrome?.storage?.local, runtime = globalThis.chrome?.runtime } = {}) {
  let storedLocale = 'en';
  try { storedLocale = (await storage?.get(LANGUAGE_KEY))?.[LANGUAGE_KEY] || 'en'; } catch {}
  activeLocale = SUPPORTED_LOCALES.includes(storedLocale) ? storedLocale : 'en';
  try { activeMessages = await loadMessages(activeLocale, runtime); }
  catch { activeLocale = 'en'; activeMessages = {}; }
  document.documentElement.lang = activeLocale;
  localizeSubtree(document);
  observeDocument(document);
  return {
    locale: () => activeLocale,
    displayName: (locale = activeLocale) => localeNames[locale] || localeNames.en,
    t: (message, values) => translateMessage(message, activeMessages, values),
    async setLocale(locale) {
      if (!SUPPORTED_LOCALES.includes(locale)) throw new Error('Unsupported language.');
      const messages = await loadMessages(locale, runtime);
      await storage?.set({ [LANGUAGE_KEY]: locale });
      activeLocale = locale;
      activeMessages = messages;
      document.documentElement.lang = locale;
      localizeSubtree(document);
    },
  };
}

export { localeNames };
