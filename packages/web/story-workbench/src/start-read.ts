/**
 * A callback that starts a read. TanStack Query records the outcome in the query state and does
 * not reject these promises, so there is nothing left to handle here.
 */
export const startRead = (read: () => Promise<unknown>) => (): void => {
  read().catch(() => undefined);
};
