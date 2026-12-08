import { randomUUID } from 'node:crypto';
import type { AuthDatabase } from '@offscreen/authn';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { accessAudit } from './db/tables.js';
import { inStep } from './failures.js';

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
  db: AuthDatabase,
  environment: string,
  entries: readonly AuditEntry[],
): Promise<void> {
  // The same Drizzle type mismatch as in AuthN's `admin-accounts.ts`.
  const drizzle = db as unknown as PgDatabase<PgQueryResultHKT>;
  await inStep(
    'audit',
    Promise.resolve(
      drizzle.insert(accessAudit).values(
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
