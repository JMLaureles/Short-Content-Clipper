export function serializeByKey<T>(
  queues: Map<string, Promise<unknown>>,
  key: string,
  operation: () => Promise<T>
): Promise<T> {
  const previous = queues.get(key) ?? Promise.resolve();
  const current = previous.catch(() => undefined).then(operation);
  queues.set(key, current);
  void current.then(
    () => {
      if (queues.get(key) === current) queues.delete(key);
    },
    () => {
      if (queues.get(key) === current) queues.delete(key);
    }
  );
  return current;
}
