/**
 * Starts a TanStack read from a click. The promise never rejects: a failure lands in the query's
 * state, which the region shows.
 */
export function readOnClick(read: () => Promise<unknown>) {
  return () => {
    read().catch(() => undefined);
  };
}
