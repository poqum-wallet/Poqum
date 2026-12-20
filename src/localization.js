import { LANGUAGE_PREFERENCE_KEY } from './locale-preference.js';

export const LANGUAGE_KEY = LANGUAGE_PREFERENCE_KEY;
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
const renderedText = new WeakMap();
const originalAttributes = new WeakMap();
const renderedAttributes = new WeakMap();
let activeMessages = {};
let activeLocale = 'en';
let mutationObserver;
let localeRequestSequence = 0;
let localeCommitQueue = Promise.resolve();
let supersededLocaleWrite = null;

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
      if (index % 2) { names.push(part); return '(.*?)'; }
      return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }).join('')}$`);
    const match = message.match(expression);
    if (!match) continue;
    const captured = Object.fromEntries(names.map((name, index) => [name, values[name] ?? match[index + 1]]));
    return translation ? interpolate(translation, captured) : interpolate(pattern, captured);
  }
  return interpolate(message, values);
}

const localizedAttributes = ['aria-label', 'aria-description', 'title', 'placeholder', 'alt'];

function localizeTextNode(node, force = false) {
  if (node.parentElement?.closest?.('[data-no-localize]')) return;
  const current = node.nodeValue;
  if (!force && renderedText.has(node) && current === renderedText.get(node)) return;
  const source = force ? originalText.get(node) ?? current : current;
  originalText.set(node, source);
  const next = translateMessage(source);
  renderedText.set(node, next);
  if (current !== next) node.nodeValue = next;
}

function localizeElement(element, force = false) {
  if (element.closest?.('[data-no-localize]')) return;
  for (const attribute of localizedAttributes) {
    if (!element.hasAttribute(attribute)) continue;
    let originals = originalAttributes.get(element);
    if (!originals) { originals = new Map(); originalAttributes.set(element, originals); }
    let rendered = renderedAttributes.get(element);
    if (!rendered) { rendered = new Map(); renderedAttributes.set(element, rendered); }
    const current = element.getAttribute(attribute);
    if (!force && rendered.has(attribute) && current === rendered.get(attribute)) continue;
    const source = force ? originals.get(attribute) ?? current : current;
    originals.set(attribute, source);
    const next = translateMessage(source);
    rendered.set(attribute, next);
    if (current !== next) element.setAttribute(attribute, next);
  }
}

function localizeSubtree(root, force = false) {
  if (root.nodeType === Node.TEXT_NODE) { localizeTextNode(root, force); return; }
  if (root.nodeType !== Node.ELEMENT_NODE && root.nodeType !== Node.DOCUMENT_NODE) return;
  if (root.nodeType === Node.ELEMENT_NODE) localizeElement(root, force);
  const document = root.nodeType === Node.DOCUMENT_NODE ? root : root.ownerDocument;
  const walker = document?.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  if (walker) {
    while (walker.nextNode()) {
      if (walker.currentNode.nodeType === Node.ELEMENT_NODE) localizeElement(walker.currentNode, force);
      else localizeTextNode(walker.currentNode, force);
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

async function saveLocalePreference(locale, storage, runtime) {
  if (typeof runtime?.sendMessage === 'function') {
    const response = await runtime.sendMessage({ type: 'pqsb:set-language', locale });
    if (!response?.ok) throw new Error(response?.error || 'Could not save the selected language.');
    return { commitId: response.commitId };
  }
  await storage?.set({ [LANGUAGE_KEY]: locale });
  return { commitId: null };
}

async function restoreLocalePreferenceIfCurrent(expectedLocale, restoreLocale, expectedCommitId, storage, runtime) {
  if (typeof runtime?.sendMessage === 'function') {
    const response = await runtime.sendMessage({
      type: 'pqsb:restore-language-if-current', expectedLocale, restoreLocale, expectedCommitId,
    });
    if (!response?.ok) throw new Error(response?.error || 'Could not restore the selected language.');
    return response.restored === true;
  }
  if (!storage?.get || !storage?.set) return false;
  const current = await storage.get(LANGUAGE_KEY);
  if (current?.[LANGUAGE_KEY] !== expectedLocale) return false;
  await storage.set({ [LANGUAGE_KEY]: restoreLocale });
  return true;
}

async function rollbackSupersededLocaleWrite(request, storage, runtime) {
  if (request !== localeRequestSequence) return;
  const staleWrite = supersededLocaleWrite;
  if (!staleWrite || staleWrite.request >= request) return;
  try {
    await restoreLocalePreferenceIfCurrent(staleWrite.locale, staleWrite.restoreLocale, staleWrite.commitId, storage, runtime);
    if (supersededLocaleWrite === staleWrite) supersededLocaleWrite = null;
  } catch {
    // Keep the original load or save error; a later selection may retry this rollback.
  }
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
      const request = ++localeRequestSequence;
      let messages;
      try {
        messages = await loadMessages(locale, runtime);
      } catch (error) {
        if (request === localeRequestSequence) {
          const rollback = localeCommitQueue.catch(() => {}).then(async () => {
            await rollbackSupersededLocaleWrite(request, storage, runtime);
          });
          localeCommitQueue = rollback.catch(() => {});
          await rollback;
        }
        throw error;
      }
      const commit = localeCommitQueue.then(async () => {
        if (request !== localeRequestSequence) return false;
        let savedPreference;
        try {
          savedPreference = await saveLocalePreference(locale, storage, runtime);
        } catch (error) {
          await rollbackSupersededLocaleWrite(request, storage, runtime);
          throw error;
        }
        if (request !== localeRequestSequence) {
          supersededLocaleWrite = { locale, restoreLocale: activeLocale, request, commitId: savedPreference.commitId };
          return false;
        }
        activeLocale = locale;
        activeMessages = messages;
        supersededLocaleWrite = null;
        document.documentElement.lang = locale;
        localizeSubtree(document, true);
        return true;
      });
      localeCommitQueue = commit.catch(() => {});
      return commit;
    },
  };
}

export { localeNames };
