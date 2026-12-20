export const LANGUAGE_PREFERENCE_KEY = 'pq-wallet-language-v1';

export function createLocalePreferenceCoordinator(storage) {
  let queue = Promise.resolve();
  let latestCommitId = null;
  const enqueue = (operation) => {
    const task = queue.catch(() => {}).then(operation);
    queue = task;
    return task;
  };

  return {
    commit(locale) {
      return enqueue(async () => {
        await storage.set({ [LANGUAGE_PREFERENCE_KEY]: locale });
        latestCommitId = crypto.randomUUID();
        return { committed: true, commitId: latestCommitId };
      });
    },
    restoreIfCurrent(expectedLocale, restoreLocale, expectedCommitId) {
      return enqueue(async () => {
        if (!expectedCommitId || latestCommitId !== expectedCommitId) return { restored: false };
        const current = await storage.get(LANGUAGE_PREFERENCE_KEY);
        if (current?.[LANGUAGE_PREFERENCE_KEY] !== expectedLocale) return { restored: false };
        await storage.set({ [LANGUAGE_PREFERENCE_KEY]: restoreLocale });
        latestCommitId = crypto.randomUUID();
        return { restored: true };
      });
    },
  };
}
