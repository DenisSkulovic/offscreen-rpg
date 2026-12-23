import type { Db } from '@offscreen/db';
import type { SQL } from 'drizzle-orm';
import type { storyAttempt } from '../../src/db/tables/progression.table.js';

type Attempts = typeof storyAttempt;

/** The database, losing the acknowledgement of the statement that seals an attempt: it commits, then throws (SP-82). */
export function losingTheSeal(db: Db): Db {
  const update = (table: Attempts) => ({
    set: (values: Partial<Attempts['$inferInsert']>) => {
      const statement = db.update(table).set(values);
      if (values.state !== 'sealed') {
        return statement;
      }
      return {
        where: (condition: SQL | undefined) => ({
          returning: async (fields: { id: Attempts['id'] }) => {
            await statement.where(condition).returning(fields);
            throw new Error('injected failure: the seal is not acknowledged');
          },
        }),
      };
    },
  });
  return new Proxy(db, {
    get: (target, key): unknown => {
      if (key === 'update') {
        return update;
      }
      const value: unknown = Reflect.get(target, key, target);
      if (typeof value !== 'function') {
        return value;
      }
      const bound: unknown = value.bind(target);
      return bound;
    },
  });
}
