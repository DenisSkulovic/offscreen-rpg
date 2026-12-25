import { and, asc, eq, inArray, lt, sql } from 'drizzle-orm';
import type { Executor, Tx } from '@offscreen/db';
import {
  billingCustomer,
  billingOperation,
} from '../db/tables/billing.table.js';
import type { Kind, Operation, OperationOutcome } from './checkout.types.js';

/** What a failed call records on its operation; `pending` leaves it in flight (BIL-8). */
export interface FailureRecord {
  readonly state: 'pending' | 'failed' | 'abandoned';
  readonly errorCode: string | null;
}

export interface CustomerMapping {
  readonly userId: string;
  readonly customerId: string;
}

interface StateChange extends OperationOutcome {
  readonly state: Operation['state'];
}

const IN_FLIGHT: Operation['state'][] = ['pending', 'open'];

/**
 * The account's one Stripe Customer (BIL-3) and the operations that create it and its
 * Checkout Sessions.
 */
export class CheckoutRepository {
  async findCustomerId(
    db: Executor,
    userId: string,
  ): Promise<string | undefined> {
    const [row] = await db
      .select({ id: billingCustomer.stripeCustomerId })
      .from(billingCustomer)
      .where(eq(billingCustomer.userId, userId));
    return row?.id;
  }

  async findSyncedAt(db: Executor, userId: string): Promise<Date | undefined> {
    const [mapping] = await db
      .select({ syncedAt: billingCustomer.syncedAt })
      .from(billingCustomer)
      .where(eq(billingCustomer.userId, userId));
    return mapping?.syncedAt ?? undefined;
  }

  async lockAccount(tx: Tx, userId: string): Promise<void> {
    // Serializes the account's starting of operations until the transaction ends (BIL-7).
    await tx.execute(sql`
      SELECT
        pg_advisory_xact_lock(hashtextextended (${`billing:${userId}`}, 0))
    `);
  }

  async listInFlight(
    db: Executor,
    userId: string,
    kind: Kind,
  ): Promise<readonly Operation[]> {
    return await db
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

  async findInFlight(
    db: Executor,
    userId: string,
    kind: Kind,
  ): Promise<Operation | undefined> {
    const [operation] = await this.listInFlight(db, userId, kind);
    return operation;
  }

  /** A mapping that already exists stays (BIL-3, BIL-43). */
  async insertMapping(
    tx: Tx,
    { userId, customerId }: CustomerMapping,
  ): Promise<void> {
    await tx
      .insert(billingCustomer)
      .values({ userId, stripeCustomerId: customerId })
      .onConflictDoNothing();
  }

  async insert(
    tx: Tx,
    operation: typeof billingOperation.$inferInsert,
  ): Promise<Operation> {
    const [created] = await tx
      .insert(billingOperation)
      .values(operation)
      .returning();
    if (created === undefined) {
      throw new Error('the operation was not stored');
    }
    return created;
  }

  /** Only an operation still in flight moves; a settled one keeps its outcome. */
  async setState(db: Executor, id: string, change: StateChange): Promise<void> {
    await db
      .update(billingOperation)
      .set({ ...change, updatedAt: sql`now()` })
      .where(
        and(
          eq(billingOperation.id, id),
          inArray(billingOperation.state, IN_FLIGHT),
        ),
      );
  }

  async recordFailure(
    db: Executor,
    id: string,
    { state, errorCode }: FailureRecord,
  ): Promise<void> {
    if (state === 'pending') {
      await this.recordAttempt(db, id, errorCode);
      return;
    }
    await this.setState(
      db,
      id,
      errorCode === null ? { state } : { state, errorCode },
    );
  }

  /** The id of the checkout operation that made the session. */
  async findCheckoutBySession(
    db: Executor,
    sessionId: string,
  ): Promise<string | undefined> {
    const [operation] = await db
      .select({ id: billingOperation.id })
      .from(billingOperation)
      .where(
        and(
          eq(billingOperation.kind, 'checkout'),
          eq(billingOperation.stripeObjectId, sessionId),
        ),
      );
    return operation?.id;
  }

  async listPending(
    db: Executor,
    limit: number,
  ): Promise<readonly Operation[]> {
    return await db
      .select()
      .from(billingOperation)
      .where(eq(billingOperation.state, 'pending'))
      .orderBy(asc(billingOperation.updatedAt))
      .limit(limit);
  }

  async listExpiredCheckouts(
    db: Executor,
    limit: number,
  ): Promise<readonly Operation[]> {
    return await db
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

  /** The attempt's outcome is unknown: the state stays, its time and error are noted. */
  private async recordAttempt(
    db: Executor,
    id: string,
    errorCode: string | null,
  ): Promise<void> {
    await db
      .update(billingOperation)
      .set({ errorCode, updatedAt: sql`now()` })
      .where(eq(billingOperation.id, id));
  }
}
