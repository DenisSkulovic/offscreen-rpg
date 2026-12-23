import { and, asc, eq, inArray, lt, sql } from 'drizzle-orm';
import type { Executor, Tx } from '@offscreen/db';
import { billingOperation } from '../db/tables/billing.table.js';
import type { Kind, Operation, OperationOutcome } from './operation.types.js';

const IN_FLIGHT: Operation['state'][] = ['pending', 'open'];

export class OperationRepository {
  /** Serializes the account's starting of operations until the transaction ends. */
  async lockAccount(tx: Tx, userId: string): Promise<void> {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`billing:${userId}`}, 0))`,
    );
  }

  findInFlight(db: Executor, userId: string, kind: Kind) {
    return db
      .select()
      .from(billingOperation)
      .where(
        and(
          eq(billingOperation.userId, userId),
          eq(billingOperation.kind, kind),
          inArray(billingOperation.state, IN_FLIGHT),
        ),
      );
  }

  async insert(
    tx: Tx,
    operation: typeof billingOperation.$inferInsert,
  ): Promise<Operation | null> {
    const [created] = await tx
      .insert(billingOperation)
      .values(operation)
      .returning();
    return created ?? null;
  }

  /** Only an operation still in flight moves; a settled one keeps its outcome. */
  async setState(
    db: Executor,
    id: string,
    state: Operation['state'],
    fields: OperationOutcome = {},
  ): Promise<void> {
    await db
      .update(billingOperation)
      .set({ state, ...fields, updatedAt: sql`now()` })
      .where(
        and(
          eq(billingOperation.id, id),
          inArray(billingOperation.state, IN_FLIGHT),
        ),
      );
  }

  /** The attempt's outcome is unknown: the state stays, its time and error are noted. */
  async recordAttempt(
    db: Executor,
    id: string,
    errorCode: string | null,
  ): Promise<void> {
    await db
      .update(billingOperation)
      .set({ errorCode, updatedAt: sql`now()` })
      .where(eq(billingOperation.id, id));
  }

  async findCheckoutBySession(
    db: Executor,
    sessionId: string,
  ): Promise<string | null> {
    const [operation] = await db
      .select({ id: billingOperation.id })
      .from(billingOperation)
      .where(
        and(
          eq(billingOperation.kind, 'checkout'),
          eq(billingOperation.stripeObjectId, sessionId),
        ),
      );
    return operation?.id ?? null;
  }

  listPending(db: Executor, limit: number) {
    return db
      .select()
      .from(billingOperation)
      .where(eq(billingOperation.state, 'pending'))
      .orderBy(asc(billingOperation.updatedAt))
      .limit(limit);
  }

  listExpiredCheckouts(db: Executor, limit: number) {
    return db
      .select()
      .from(billingOperation)
      .where(
        and(
          eq(billingOperation.kind, 'checkout'),
          eq(billingOperation.state, 'open'),
          lt(billingOperation.expiresAt, sql`now()`),
        ),
      )
      .limit(limit);
  }
}
