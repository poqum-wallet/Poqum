export function createNetworkSnapshotStore(storage, snapshotKey) {
  let queue = Promise.resolve();
  let accepting = true;
  let lifecycleGeneration = 0;

  const save = (networkId, snapshot) => {
    if (!accepting) return Promise.reject(new Error('Network snapshot storage is paused.'));
    const generation = lifecycleGeneration;
    const task = queue.catch(() => {}).then(async () => {
      if (!accepting || generation !== lifecycleGeneration) {
        throw new Error('Network snapshot storage is paused.');
      }
      if (!['mainnet', 'testnet4'].includes(networkId)) throw new Error('Unsupported snapshot network.');
      if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) {
        throw new Error('Invalid network snapshot.');
      }
      const stored = await storage.get(snapshotKey);
      const snapshots = stored[snapshotKey] && typeof stored[snapshotKey] === 'object'
        && !Array.isArray(stored[snapshotKey]) ? stored[snapshotKey] : {};
      const next = { ...snapshots, [networkId]: structuredClone(snapshot) };
      await storage.set({ [snapshotKey]: next });
      return next;
    });
    queue = task;
    return task;
  };

  save.pauseAndDrain = async () => {
    accepting = false;
    lifecycleGeneration += 1;
    await queue.catch(() => {});
  };
  save.resume = () => {
    accepting = true;
    lifecycleGeneration += 1;
  };

  return save;
}
