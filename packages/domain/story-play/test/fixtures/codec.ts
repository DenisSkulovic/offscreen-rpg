// Deterministic codec saturation for the native cases: admission cannot be held full from
// outside the codec, so the typed refusal is raised at a chosen statement of a real transaction.
import type { Db, Tx } from '@offscreen/document-collections';
import { CodecBusyError } from '@offscreen/text-versioning';

/** A database whose transactions raise `CodecBusyError` at the first matching call. */
export function codecBusyAt(
  db: Db,
  matches: (method: string, argument: unknown) => boolean,
): { db: Db; raised: () => number } {
  let raised = 0;
  const guard = (tx: Tx): Tx =>
    new Proxy(tx, {
      get(target, property) {
        const member = Reflect.get(target, property) as unknown;
        if (typeof member !== 'function') {
          return member;
        }
        return (...args: unknown[]) => {
          if (matches(String(property), args[0])) {
            raised += 1;
            throw new CodecBusyError();
          }
          return (member as (...a: unknown[]) => unknown).apply(target, args);
        };
      },
    });
  return {
    db: {
      transaction: (run: (tx: Tx) => Promise<unknown>) =>
        db.transaction((tx) => run(guard(tx))),
    } as unknown as Db,
    raised: () => raised,
  };
}
