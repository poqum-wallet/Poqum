export function createWalletDataEpoch(storage, key, createId = () => crypto.randomUUID()) {
  let epoch;
  let currentPromise;

  const get = () => {
    if (!currentPromise) {
      const pending = (async () => {
        const stored = await storage.get(key);
        const saved = stored[key];
        if (typeof saved === 'string' && saved.length > 0) {
          epoch = saved;
          return epoch;
        }
        epoch = createId();
        await storage.set({ [key]: epoch });
        return epoch;
      })();
      let tracked;
      tracked = pending.catch((error) => {
        if (currentPromise === tracked) currentPromise = undefined;
        throw error;
      });
      currentPromise = tracked;
    }
    return currentPromise;
  };

  const advance = async () => {
    await get();
    const next = createId();
    await storage.set({ [key]: next });
    epoch = next;
    currentPromise = Promise.resolve(next);
    return next;
  };

  return { get, advance };
}
