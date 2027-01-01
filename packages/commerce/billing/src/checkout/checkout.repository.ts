import { and, eq, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import type { Executor, Tx } from '@offscreen/db';
import {
  billingCustomer,
  billingMembershipEnding,
  billingOperation,
} from '../db/tables/index.js';
import type { Operation, OperationOutcome } from './checkout.types.js';

/** What a failed call records on its operation; `pending` leaves it in flight (BIL-8). */
export interface FailureRecord {
  readonly state: 'pending' | 'failed' | 'abandoned';
  readonly errorCode: string | null;
}

interface StateChange extends OperationOutcome {
  /** The state the caller read the operation in. */
  readonly from: 'pending' | 'open';
  readonly state: Operation['state'];
}

const IN_FLIGHT: Operation['state'][] = ['pending', 'open'];

/**
 * The account's linked Stripe Customer (BIL-3), the operations that create its Checkout
 * Sessions, and the order that ends its membership, which starts no further one.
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

  async lockAccount(tx: Tx, userId: string): Promise<void> {
    // Serializes the account's starting of operations and the ordering of its membership's
    // end until the transaction ends (BIL-7, BIL-207).
    await tx.execute(sql`
      SELECT
        pg_advisory_xact_lock(hashtextextended (${`billing:${userId}`}, 0))
    `);
  }

  /** Stores an unfinished order, unless one stands (BIL-206). */
  async insertEnding(tx: Tx, userId: string): Promise<void> {
    await tx
      .insert(billingMembershipEnding)
      // The time it is stored, not the start of the caller's transaction (BIL-213).
      .values({ userId, orderedAt: sql`clock_timestamp()` })
      .onConflictDoNothing();
  }

  async hasUnfinishedEnding(db: Executor, userId: string): Promise<boolean> {
    const unfinished = await db
      .select({ id: billingMembershipEnding.id })
      .from(billingMembershipEnding)
      .where(
        and(
          eq(billingMembershipEnding.userId, userId),
          isNull(billingMembershipEnding.finishedAt),
        ),
      );
    return unfinished.length > 0;
  }

  /** The account's checkout in flight; at most one is (BIL-7). */
  async findInFlight(
    db: Executor,
    userId: string,
  ): Promise<Operation | undefined> {
    const [operation] = await db
      .select()
      .from(billingOperation)
      .where(
        and(
          eq(billingOperation.userId, userId),
          eq(billingOperation.kind, 'checkout'),
          inArray(billingOperation.state, IN_FLIGHT),
        ),
      );
    return operation;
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

  /** Moves the operation only while it is still in the state it was read in, and says whether it did (BIL-171). */
  async setState(
    db: Executor,
    id: string,
    { from, ...change }: StateChange,
  ): Promise<boolean> {
    const moved = await db
      .update(billingOperation)
      .set({ ...change, updatedAt: sql`now()` })
      .where(and(eq(billingOperation.id, id), eq(billingOperation.state, from)))
      .returning({ id: billingOperation.id });
    return moved.length > 0;
  }

  /** After a failed call: one whose outcome is unknown stays pending, its time noted (BIL-8). */
  async recordFailure(
    db: Executor,
    id: string,
    { state, errorCode }: FailureRecord,
  ): Promise<void> {
    if (state !== 'pending') {
      await this.setState(db, id, {
        from: 'pending',
        state,
        ...(errorCode !== null && { errorCode }),
      });
      return;
    }
    await db
      .update(billingOperation)
      .set({ errorCode, updatedAt: sql`now()` })
      .where(
        and(eq(billingOperation.id, id), eq(billingOperation.state, 'pending')),
      );
  }

  /** Notes that the open session is read now, unless a call read it in the last 10 seconds. */
  async claimSessionRead(db: Executor, id: string): Promise<boolean> {
    const claimed = await db
      .update(billingOperation)
      .set({ sessionReadAt: sql`now()` })
      .where(
        and(
          eq(billingOperation.id, id),
          eq(billingOperation.state, 'open'),
          or(
            isNull(billingOperation.sessionReadAt),
            lt(
              billingOperation.sessionReadAt,
              sql`now() - interval '10 seconds'`,
            ),
          ),
        ),
      )
      .returning({ id: billingOperation.id });
    return claimed.length > 0;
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
}
