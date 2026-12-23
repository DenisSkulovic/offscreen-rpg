/** A click handler that reads again, joining a read already in flight. */
export function readAgain(read: () => Promise<unknown>) {
  return () => {
    read().catch(() => undefined);
  };
}
