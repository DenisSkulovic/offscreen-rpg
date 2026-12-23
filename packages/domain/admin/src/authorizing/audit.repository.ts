import { randomUUID } from 'node:crypto';
import type { Db } from '@offscreen/db';
import { accessAudit } from '../db/access-audit.table.js';
import { toDrizzle } from '../db/drizzle.mapper.js';
import { inStep } from '../failures/failures.mapper.js';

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

/** The audit of one environment, written through the ordinary runtime database. */
export class AuditRepository {
  constructor(
    private readonly db: Db,
    private readonly environment: string,
  ) {}

  /**
   * One INSERT for all entries, with nothing read back. Callers must await it: if it
   * throws, they may not disclose or change anything.
   */
  async write(entries: readonly AuditEntry[]): Promise<void> {
    await inStep(
      'audit',
      Promise.resolve(
        toDrizzle(this.db)
          .insert(accessAudit)
          .values(
            entries.map((entry) => ({
              ...entry,
              id: entry.id ?? randomUUID(),
              environment: this.environment,
              purpose: 'local-development-administration' as const,
            })),
          ),
      ),
    );
  }
}
