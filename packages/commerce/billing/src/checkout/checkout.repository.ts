import { and, asc, eq, inArray, lt, sql } from 'drizzle-orm';
import type { Db, Tx } from '@offscreen/db';
import {
  billingCustomer,
  billingOperation,
} from '../db/tables/billing.table.js';
import type { Kind, Operation, OperationOutcome } from './checkout.types.js';

const IN_FLIGHT: Operation['state'][] = ['pending', 'open'];

/**
 * The account's one Stripe Customer (BIL-3) and the operations that create it and its
 * Checkout Sessions. A method given `tx` takes part in the caller's transaction.
 */
export class CheckoutRepository {
  constructor(private readonly db: Db) {}

  async findCustomerId(userId: string, tx?: Tx): Promise<string | null> {
    const [row] = await (tx ?? this.db)
      .select({ id: billingCustomer.stripeCustomerId })
      .from(billingCustomer)
      .where(eq(billingCustomer.userId, userId));
    return row?.id ?? null;
  }

  /** A mapping that already exists stays. */
  private async insertMapping(
    tx: Tx,
    userId: string,
    customerId: string,
  ): Promise<void> {
    await tx
      .insert(billingCustomer)
      .values({ userId, stripeCustomerId: customerId })
      .onConflictDoNothing();
  }

  async findSyncedAt(userId: string): Promise<Date | null> {
    const [mapping] = await this.db
      .select({ syncedAt: billingCustomer.syncedAt })
      .from(billingCustomer)
      .where(eq(billingCustomer.userId, userId));
    return mapping?.syncedAt ?? null;
  }

  /** Serializes the account's starting of operations until the transaction ends. */
  async lockAccount(tx: Tx, userId: string): Promise<void> {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`billing:${userId}`}, 0))`,
    );
  }

  listInFlight(userId: string, kind: Kind, tx?: Tx) {
    return (tx ?? this.db)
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
    userId: string,
    kind: Kind,
    tx?: Tx,
  ): Promise<Operation | null> {
    const [operation] = await this.listInFlight(userId, kind, tx);
    return operation ?? null;
  }

  /** The Customer is mapped to the account and its operation succeeded, together. */
  async mapCustomer(
    tx: Tx,
    operation: Pick<Operation, 'id' | 'userId'>,
    customerId: string,
  ): Promise<void> {
    await this.insertMapping(tx, operation.userId, customerId);
    await this.setState(
      operation.id,
      'succeeded',
      { stripeObjectId: customerId },
      tx,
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
    id: string,
    state: Operation['state'],
    fields: OperationOutcome = {},
    tx?: Tx,
  ): Promise<void> {
    await (tx ?? this.db)
      .update(billingOperation)
      .set({ state, ...fields, updatedAt: sql`now()` })
      .where(
        and(
          eq(billingOperation.id, id),
          inArray(billingOperation.state, IN_FLIGHT),
        ),
      );
  }

  /** A null state leaves the operation pending; otherwise it moves, with its error if any. */
  async recordFailure(
    id: string,
    failure: {
      readonly state: 'failed' | 'abandoned' | null;
      readonly errorCode: string | null;
    },
  ): Promise<void> {
    const { state, errorCode } = failure;
    if (state === null) {
      await this.recordAttempt(id, errorCode);
    } else {
      await this.setState(id, state, errorCode === null ? {} : { errorCode });
    }
  }

  /** The attempt's outcome is unknown: the state stays, its time and error are noted. */
  private async recordAttempt(
    id: string,
    errorCode: string | null,
  ): Promise<void> {
    await this.db
      .update(billingOperation)
      .set({ errorCode, updatedAt: sql`now()` })
      .where(eq(billingOperation.id, id));
  }

  async findCheckoutBySession(sessionId: string): Promise<string | null> {
    const [operation] = await this.db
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

  listPending(limit: number) {
    return this.db
      .select()
      .from(billingOperation)
      .where(eq(billingOperation.state, 'pending'))
      .orderBy(asc(billingOperation.updatedAt))
      .limit(limit);
  }

  listExpiredCheckouts(limit: number) {
    return this.db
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
