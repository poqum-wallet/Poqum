export const LANGUAGE_PREFERENCE_KEY = 'pq-wallet-language-v1';

export function createLocalePreferenceCoordinator(storage) {
  let queue = Promise.resolve();
  const enqueue = (operation) => {
    const task = queue.catch(() => {}).then(operation);
    queue = task;
    return task;
  };

  return {
    commit(locale) {
      return enqueue(async () => {
        await storage.set({ [LANGUAGE_PREFERENCE_KEY]: locale });
        return { committed: true };
      });
    },
    restoreIfCurrent(expectedLocale, restoreLocale) {
      return enqueue(async () => {
        const current = await storage.get(LANGUAGE_PREFERENCE_KEY);
        if (current?.[LANGUAGE_PREFERENCE_KEY] !== expectedLocale) return { restored: false };
        await storage.set({ [LANGUAGE_PREFERENCE_KEY]: restoreLocale });
        return { restored: true };
      });
    },
  };
}
