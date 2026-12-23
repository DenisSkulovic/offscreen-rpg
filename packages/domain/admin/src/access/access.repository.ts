import { randomUUID } from 'node:crypto';
import type { UserDirectoryService } from '@offscreen/authn';
import type { Db, Executor } from '@offscreen/db';
import { sql } from 'drizzle-orm';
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

/**
 * The audit of one environment and AuthN's minimized user summaries, both through the
 * ordinary runtime database, and what the database clock says about a grant.
 */
export class AccessRepository {
  constructor(
    private readonly db: Db,
    /** The `game_admin_allowance` login, whose clock decides when a read may start. */
    private readonly usageDb: Db,
    private readonly environment: string,
    private readonly users: Pick<
      UserDirectoryService,
      'readSummary' | 'readSummaries'
    >,
  ) {}

  /**
   * One INSERT for all entries, with nothing read back. Callers must await it: if it
   * throws, they may not disclose or change anything.
   */
  async writeAudit(entries: readonly AuditEntry[]): Promise<void> {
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

  findSummary(userId: string) {
    return inStep('account-lookup', this.users.readSummary(userId));
  }

  findSummaries(userIds: string[]) {
    return inStep('account-lookup', this.users.readSummaries(userIds));
  }

  /**
   * Whether every expiry is still ahead of the database clock at this statement
   * (`clock_timestamp()`, not the transaction start). An expiry equal to it has passed.
   * Asked inside the given transaction, or else of the allowance login.
   */
  async areUnexpired(
    expiries: readonly string[],
    executor: Executor = this.usageDb,
  ): Promise<boolean> {
    const ahead = expiries.map(
      (expiry) => sql`clock_timestamp() < ${expiry}::timestamptz`,
    );
    const { rows } = await toDrizzle(executor).execute<{ current: boolean }>(
      sql`select ${sql.join(ahead, sql` and `)} as current`,
    );
    return rows[0]?.current === true;
  }
}
