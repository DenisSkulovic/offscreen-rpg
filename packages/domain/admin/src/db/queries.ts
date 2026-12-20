import { randomUUID } from 'node:crypto';
import type { Executor } from '@offscreen/db';
import { is, sql } from 'drizzle-orm';
import { NodePgDatabase, NodePgTransaction } from 'drizzle-orm/node-postgres';
import { inStep } from '../failures.js';
import { accessAudit } from './tables.js';

/*
 * `@offscreen/db` is compiled as CommonJS and this package as an ES module, so TypeScript
 * loads Drizzle's declarations twice and cannot match that client with this package's
 * tables or `sql` queries. The runtime check narrows it to this package's Drizzle type;
 * AuthN's `db/queries.ts` does the same. It goes when `@offscreen/db` is an ES module.
 */
export const drizzleOf = (db: Executor) => {
  // A transaction is not a NodePgDatabase.
  if (!is(db, NodePgDatabase) && !is(db, NodePgTransaction)) {
    throw new TypeError('Admin needs a PostgreSQL Drizzle database.');
  }
  return db;
};

type Row = typeof accessAudit.$inferInsert;

export type AuditEntry = Pick<
  Row,
  | 'actorUserId'
  | 'action'
  | 'outcome'
  | 'coverage'
  | 'designationId'
  | 'subjectUserId'
  | 'correlationId'
> & { id?: string };

/**
 * One INSERT for all entries, with nothing read back. Callers must await it: if it
 * throws, they may not disclose or change anything.
 */
export async function writeAccessAudit(
  db: Executor,
  environment: string,
  entries: readonly AuditEntry[],
): Promise<void> {
  await inStep(
    'audit',
    Promise.resolve(
      drizzleOf(db)
        .insert(accessAudit)
        .values(
          entries.map((entry) => ({
            ...entry,
            id: entry.id ?? randomUUID(),
            environment,
            purpose: 'local-development-administration' as const,
          })),
        ),
    ),
  );
}

/**
 * Whether every expiry is still ahead of the database clock at this statement
 * (`clock_timestamp()`, not the transaction start). An expiry equal to it has passed.
 */
export async function unexpiredAtDatabase(
  db: Executor,
  expiries: readonly string[],
): Promise<boolean> {
  const ahead = expiries.map(
    (expiry) => sql`clock_timestamp() < ${expiry}::timestamptz`,
  );
  const { rows } = await drizzleOf(db).execute<{ current: boolean }>(
    sql`select ${sql.join(ahead, sql` and `)} as current`,
  );
  return rows[0]?.current === true;
}

/** Bounds the rest of this transaction (Admin's 5 s Usage transaction). */
export async function boundTransaction(tx: Executor): Promise<void> {
  await drizzleOf(tx).execute(sql`set local transaction_timeout = '5s'`);
}
