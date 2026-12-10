import { randomUUID } from 'node:crypto';
import type { Executor } from '@offscreen/db';
import type { PgDatabase } from 'drizzle-orm/pg-core';
import type { NodePgQueryResultHKT } from 'drizzle-orm/node-postgres';
import { inStep } from '../failures.js';
import { accessAudit } from './tables.js';

/*
 * `@offscreen/db` is compiled as CommonJS and this package as an ES module, so TypeScript
 * loads Drizzle's declarations twice and cannot match that client with this package's
 * tables or `sql` queries. This is the one place that crosses the gap; AuthN's
 * `admin-accounts.ts` does the same. It goes when `@offscreen/db` is an ES module.
 */
export const drizzleOf = (db: Executor) =>
  db as unknown as PgDatabase<NodePgQueryResultHKT>;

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
