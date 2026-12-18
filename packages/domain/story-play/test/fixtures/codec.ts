// Deterministic codec saturation for the native cases: admission cannot be held full from
// outside the codec, so the typed refusal is raised at a chosen statement of a real transaction.
import { CodecBusyError } from '@offscreen/text-versioning';
import type { Db, Tx } from '@offscreen/db';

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
          const result: unknown = Reflect.apply(member, target, args);
          return result;
        };
      },
    });
  const guarded = new Proxy(db, {
    get(target, property): unknown {
      if (property !== 'transaction') {
        const member: unknown = Reflect.get(target, property);
        return member;
      }
      return (
        run: (tx: Tx) => Promise<unknown>,
        config?: Parameters<Db['transaction']>[1],
      ) => target.transaction((tx) => run(guard(tx)), config);
    },
  });
  return { db: guarded, raised: () => raised };
}
