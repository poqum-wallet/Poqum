export function createDappConnectionWriteQueue() {
  let tail = Promise.resolve();
  return {
    run(action) {
      const task = tail.catch(() => {}).then(action);
      tail = task;
      return task;
    },
    wait() {
      return tail.catch(() => {});
    },
  };
}
