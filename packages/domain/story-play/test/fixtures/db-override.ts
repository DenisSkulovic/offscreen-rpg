import type { Db } from '@offscreen/db';

/**
 * A database that is `base` in every respect except its `transaction`: a real object
 * derived from `base`, so every other member is the real one. Used to hold, observe or
 * fail a transaction of the code under test.
 */
export function withTransaction(base: Db, transaction: Db['transaction']): Db {
  return new Proxy(base, {
    get(target, property): unknown {
      const member: unknown = Reflect.get(target, property);
      return property === 'transaction' ? transaction : member;
    },
  });
}
