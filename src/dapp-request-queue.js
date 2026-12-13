export function createDappRequestActionQueue() {
  const actions = new Map();
  return {
    run(kind, requestId, action) {
      const key = `${kind}:${requestId}`;
      const previous = actions.get(key) || Promise.resolve();
      const task = previous.catch(() => {}).then(action);
      actions.set(key, task);
      return task.finally(() => {
        if (actions.get(key) === task) actions.delete(key);
      });
    },
  };
}
