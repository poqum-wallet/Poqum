export const LANGUAGE_PREFERENCE_KEY = 'pq-wallet-language-v1';
export const LANGUAGE_PREFERENCE_COMMIT_KEY = 'pq-wallet-language-commit-id-v1';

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
        const commitId = crypto.randomUUID();
        await storage.set({
          [LANGUAGE_PREFERENCE_KEY]: locale,
          [LANGUAGE_PREFERENCE_COMMIT_KEY]: commitId,
        });
        return { committed: true, commitId };
      });
    },
    restoreIfCurrent(expectedLocale, restoreLocale, expectedCommitId) {
      return enqueue(async () => {
        if (!expectedCommitId) return { restored: false };
        const current = await storage.get([LANGUAGE_PREFERENCE_KEY, LANGUAGE_PREFERENCE_COMMIT_KEY]);
        if (current?.[LANGUAGE_PREFERENCE_KEY] !== expectedLocale
          || current?.[LANGUAGE_PREFERENCE_COMMIT_KEY] !== expectedCommitId) return { restored: false };
        await storage.set({
          [LANGUAGE_PREFERENCE_KEY]: restoreLocale,
          [LANGUAGE_PREFERENCE_COMMIT_KEY]: crypto.randomUUID(),
        });
        return { restored: true };
      });
    },
  };
}
