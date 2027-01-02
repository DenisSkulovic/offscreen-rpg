import type { Db, Tx } from '@offscreen/db';
import type { storyAttempt } from '../../src/db/tables/progression.table.js';

type Attempts = typeof storyAttempt;

/** The database, losing the acknowledgement of the transaction that seals an attempt: it commits, then throws (SP-82). */
export function losingTheSeal(db: Db): Db {
  const transaction: Db['transaction'] = async (work, config) => {
    const seen = { sealed: false };
    const result = await db.transaction(
      (tx) => work(watching(tx, seen)),
      config,
    );
    if (seen.sealed) {
      throw new Error('injected failure: the seal is not acknowledged');
    }
    return result;
  };
  return overriding(db, { transaction });
}

/** The transaction, noting whether an update in it seals an attempt. */
function watching(tx: Tx, seen: { sealed: boolean }): Tx {
  const update = (table: Attempts) => {
    const statement = tx.update(table);
    return {
      set: (values: Partial<Attempts['$inferInsert']>) => {
        seen.sealed ||= values.state === 'sealed';
        return statement.set(values);
      },
    };
  };
  return overriding(tx, { update });
}

/** The target with these members replaced; its other methods stay bound to it. */
export function overriding<T extends object>(target: T, members: object): T {
  return new Proxy(target, {
    get: (held, key): unknown => {
      if (Object.hasOwn(members, key)) {
        return Reflect.get(members, key);
      }
      const value: unknown = Reflect.get(held, key, held);
      if (typeof value !== 'function') {
        return value;
      }
      const bound: unknown = value.bind(held);
      return bound;
    },
  });
}
