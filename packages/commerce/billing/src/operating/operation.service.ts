import { randomUUID } from 'node:crypto';
import type { Db, Executor, Tx } from '@offscreen/db';
import { checkoutRequest } from '../checkout/checkout.rules.js';
import type { CustomerRepository } from '../customers/customer.repository.js';
import type { OperationRequest } from '../db/tables/billing.table.js';
import type { ProjectionRepository } from '../projection/projection.repository.js';
import {
  errorCode,
  isAmbiguous,
  isSavedServerError,
  SAVED_SERVER_ERROR,
  type Failure,
} from '../stripe/stripe-error.rules.js';
import type { OperationRepository } from './operation.repository.js';
import type { Kind, Operation, OperationOutcome } from './operation.types.js';

/*
 * Persisted operations around ambiguous Stripe mutations (BIL-4, BIL-7, BIL-8, BIL-32). The
 * key is derived from the operation id, so it is fixed the moment the row commits.
 */

export class OperationService {
  constructor(
    private readonly db: Db,
    private readonly operations: OperationRepository,
    private readonly customers: CustomerRepository,
    private readonly projections: ProjectionRepository,
  ) {}

  /** The account's Customer create in flight, or null when it has a Customer meanwhile. */
  openCustomerOperation(userId: string): Promise<Operation | null> {
    return this.db.transaction(async (tx) => {
      await this.operations.lockAccount(tx, userId);
      const existing = await this.findOpen(tx, userId, 'customer');
      if (existing) {
        return existing;
      }
      if ((await this.customers.findCustomerId(tx, userId)) !== null) {
        return null;
      }
      return this.insertPending(tx, userId, 'customer', () => ({
        customer: { metadata: { storyhand_user_id: userId } },
      }));
    });
  }

  /** The account's checkout in flight, or null when it has a subscription meanwhile. */
  openCheckoutOperation(input: {
    readonly userId: string;
    readonly customerId: string;
    readonly priceId: string;
    readonly returnUrl: string;
  }): Promise<Operation | null> {
    const { userId } = input;
    return this.db.transaction(async (tx) => {
      await this.operations.lockAccount(tx, userId);
      const existing = await this.findOpen(tx, userId, 'checkout');
      if (existing) {
        return existing;
      }
      if (await this.projections.hasUnendedSubscription(tx, userId)) {
        return null;
      }
      return this.insertPending(tx, userId, 'checkout', (createdAt) => ({
        checkout: checkoutRequest({ ...input, createdAt }),
      }));
    });
  }

  findCheckoutInFlight(userId: string): Promise<Operation | null> {
    return this.findOpen(this.db, userId, 'checkout');
  }

  hasUnendedSubscription(userId: string): Promise<boolean> {
    return this.projections.hasUnendedSubscription(this.db, userId);
  }

  findCheckoutBySession(sessionId: string): Promise<string | null> {
    return this.operations.findCheckoutBySession(this.db, sessionId);
  }

  listPending(limit: number) {
    return this.operations.listPending(this.db, limit);
  }

  listExpiredCheckouts(limit: number) {
    return this.operations.listExpiredCheckouts(this.db, limit);
  }

  /** Moves an operation still in flight. */
  setState(
    id: string,
    state: Operation['state'],
    fields?: OperationOutcome,
  ): Promise<void> {
    return this.operations.setState(this.db, id, state, fields);
  }

  /** The same move, as part of the caller's transaction. */
  setStateWithin(
    tx: Tx,
    id: string,
    state: Operation['state'],
    fields?: OperationOutcome,
  ): Promise<void> {
    return this.operations.setState(tx, id, state, fields);
  }

  /**
   * Unknown outcome (no answer, 5xx, 429, 409 in-progress): keep pending for a replay with the
   * same key. Anything else is Stripe's deterministic refusal: the operation failed (BIL-8).
   */
  async recordFailure(operation: Operation, error: unknown): Promise<Failure> {
    if (isAmbiguous(error)) {
      await this.operations.recordAttempt(
        this.db,
        operation.id,
        isSavedServerError(error) ? SAVED_SERVER_ERROR : null,
      );
      return { status: 'retry_later' };
    }
    const code = errorCode(error);
    await this.setState(operation.id, 'failed', { errorCode: code });
    return { status: 'failed', code };
  }

  private async findOpen(
    db: Executor,
    userId: string,
    kind: Kind,
  ): Promise<Operation | null> {
    const [operation] = await this.operations.findInFlight(db, userId, kind);
    return operation ?? null;
  }

  private insertPending(
    tx: Tx,
    userId: string,
    kind: Kind,
    request: (createdAt: Date) => OperationRequest,
  ): Promise<Operation | null> {
    const id = randomUUID();
    const createdAt = new Date(Math.floor(Date.now() / 1000) * 1000);
    return this.operations.insert(tx, {
      id,
      userId,
      kind,
      state: 'pending',
      idempotencyKey: `storyhand-billing-${id}`,
      request: request(createdAt),
      createdAt,
      updatedAt: createdAt,
    });
  }
}
