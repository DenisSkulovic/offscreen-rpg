import { randomUUID } from 'node:crypto';
import type Stripe from 'stripe';
import type { Db, Tx } from '@offscreen/db';
import type { Logger } from '@offscreen/observability';
import type { OperationRequest } from '../db/tables/billing.table.js';
import type { ProjectionService } from '../projection/projection.service.js';
import {
  isMissing,
  stripeFailure,
  toFailure,
} from '../stripe/stripe-error.rules.js';
import type { Failure } from '../stripe/stripe-error.rules.js';
import { PERSON_LIMIT_MS } from '../stripe/stripe.client.js';
import type { BillingStripeClient } from '../stripe/stripe.client.js';
import type { CheckoutRepository } from './checkout.repository.js';
import {
  checkoutRequest,
  createdSession,
  decideCheckoutStep,
  readSession,
  resolvedSession,
  toReturnedUrl,
} from './checkout.rules.js';
import type { SessionReading } from './checkout.rules.js';
import type { SyncOutcome } from '../projection/projection.types.js';
import { ALREADY_SUBSCRIBED } from './checkout.types.js';
import type {
  AppliedSession,
  CheckoutInput,
  CheckoutResult,
  CustomerResult,
  ExpiredSession,
  Kind,
  Operation,
  PortalResult,
  UnsettledCustomer,
} from './checkout.types.js';
import {
  customerNotFound,
  decideCustomerStep,
  ownCustomer,
} from './customer.rules.js';
import { operationFailure, pendingOperation } from './operation.rules.js';

/** How a new operation is made, once nothing is in flight. */
interface OperationPlan {
  readonly userId: string;
  readonly kind: Kind;
  readonly isNeedless: (tx: Tx) => Promise<boolean>;
  readonly toRequest: (createdAt: Date) => OperationRequest;
}

/** Each round looks at the account once (BIL-136). */
const MAX_ROUNDS = 3;

/** Sends an account to Stripe's Checkout and Customer Portal; no Stripe call runs inside a transaction (BIL-33). */
export class CheckoutService {
  constructor(
    private readonly db: Db,
    private readonly records: CheckoutRepository,
    private readonly stripe: BillingStripeClient,
    private readonly projection: ProjectionService,
    private readonly clock: () => Date,
    private readonly logger: Pick<Logger, 'warn'> | undefined,
  ) {}

  async startCheckout(input: CheckoutInput): Promise<CheckoutResult> {
    const result = await this.stripe.withinTimeLimit(
      PERSON_LIMIT_MS,
      async () => await this.reachCheckout(input),
    );
    // Here, not where Stripe answers: a refresh logs its own failures (BIL-111, BIL-174).
    if (result.kind === 'failed') {
      this.logger?.warn({ code: result.code }, 'checkout failed');
    }
    return result;
  }

  /** A Stripe-hosted Customer Portal session for the account's own Customer (BIL-10). */
  async openPortal(input: CheckoutInput): Promise<PortalResult> {
    return await this.stripe.withinTimeLimit(
      PERSON_LIMIT_MS,
      async () => await this.reachPortal(input),
    );
  }

  async findCustomerId(userId: string): Promise<string | undefined> {
    return await this.records.findCustomerId(this.db, userId);
  }

  async findCheckoutInFlight(userId: string): Promise<Operation | undefined> {
    return await this.records.findInFlight(this.db, userId, 'checkout');
  }

  /** The account's one Customer, created with only our user id when it has none (BIL-3, BIL-44, BIL-150). */
  async ensureCustomer(userId: string): Promise<CustomerResult> {
    const mapped = await this.findCustomerId(userId);
    if (mapped !== undefined) {
      return { kind: 'customer', customerId: mapped };
    }
    const operation = await this.findOrCreateOperation({
      userId,
      kind: 'customer',
      isNeedless: async (tx) =>
        (await this.records.findCustomerId(tx, userId)) !== undefined,
      toRequest: () => ({
        customer: { metadata: { storyhand_user_id: userId } },
      }),
    });
    if (operation === undefined) {
      return await this.ensureCustomer(userId);
    }
    const resumed = await this.resumeCustomer(operation);
    switch (resumed.kind) {
      // Only a caller that needs a Customer starts a new operation after an abandoned one (BIL-50).
      case 'abandoned':
        return await this.ensureCustomer(userId);
      case 'awaiting_search':
        return { kind: 'retry_later' };
      case 'customer':
      case 'failed':
      case 'retry_later':
        return resumed;
    }
  }

  /** Replays a pending Customer create with its key, or searches; never starts another operation (BIL-4, BIL-46 to BIL-50, BIL-151). */
  async resumeCustomer(
    operation: Operation,
  ): Promise<CustomerResult | UnsettledCustomer> {
    const { request } = operation;
    return decideCustomerStep(operation, this.clock()) === 'replay' &&
      'customer' in request
      ? await this.sendCustomer(operation, request.customer)
      : await this.searchCustomer(operation);
  }

  /**
   * Reuses, replays or settles a checkout in flight, so a new one may start (BIL-58, BIL-59, BIL-64, BIL-9).
   * `settled` means that the account is to be looked at again.
   */
  async settleCheckout(
    operation: Operation,
  ): Promise<CheckoutResult | 'settled'> {
    switch (decideCheckoutStep(operation, this.clock())) {
      case 'reuse':
        return { kind: 'redirect', url: operation.url ?? '' };
      case 'ask_stripe': {
        const resolved = await this.resolveSession(operation);
        return resolved.kind === 'expired' ? 'settled' : resolved;
      }
      case 'replay':
        return await this.sendCheckout(operation);
      case 'abandon':
        await this.records.setState(this.db, operation.id, {
          from: 'pending',
          state: 'abandoned',
        });
        return 'settled';
    }
  }

  /** What a Checkout Session read from Stripe does to its operation in flight (BIL-20, BIL-68, BIL-91, BIL-92, BIL-146). */
  async applySession(
    session: Stripe.Checkout.Session,
  ): Promise<AppliedSession> {
    if (session.livemode) {
      return { state: 'open', outcome: 'livemode_refused' };
    }
    const operationId = await this.records.findCheckoutBySession(
      this.db,
      session.id,
    );
    const { state, settled, subscriptionId } = readSession(session);
    const outcome =
      subscriptionId === null
        ? 'synced'
        : await this.syncPaid(subscriptionId, operationId);
    // Only now: once the operation leaves flight, the subscription must already refuse a new one (BIL-173).
    await this.settleSession(operationId, settled);
    return { state, outcome };
  }

  /** Asks Stripe whether an open session is complete, expired or still open (BIL-68 to BIL-71, BIL-138, BIL-146). */
  private async resolveSession(
    operation: Operation,
  ): Promise<CheckoutResult | ExpiredSession> {
    let session: Stripe.Checkout.Session;
    try {
      session = await this.stripe.readCheckoutSession(
        operation.stripeObjectId ?? '',
      );
    } catch (error) {
      if (isMissing(error)) {
        await this.records.setState(this.db, operation.id, {
          from: 'open',
          state: 'expired',
        });
        return { kind: 'expired' };
      }
      return toFailure(error);
    }
    const { state } = await this.applySession(session);
    return resolvedSession(state, session.url);
  }

  private async reachPortal(input: CheckoutInput): Promise<PortalResult> {
    const customer = await this.findCustomerId(input.userId);
    if (customer === undefined) {
      return { kind: 'no_customer' };
    }
    try {
      const session = await this.stripe.createPortalSession({
        customer,
        returnUrl: toReturnedUrl(input.returnUrl),
      });
      return { kind: 'redirect', url: session.url };
    } catch (error) {
      return toFailure(error);
    }
  }

  private async reachCheckout(input: CheckoutInput): Promise<CheckoutResult> {
    const customer = await this.ensureCustomer(input.userId);
    if (customer.kind !== 'customer') {
      return customer;
    }
    for (let round = 0; round < MAX_ROUNDS; round += 1) {
      if (await this.projection.hasUnendedSubscription(this.db, input.userId)) {
        return ALREADY_SUBSCRIBED;
      }
      const operation = await this.findCheckoutInFlight(input.userId);
      const result =
        operation === undefined
          ? await this.createCheckout(input, customer.customerId)
          : await this.settleForStart(operation);
      if (result !== 'settled') {
        return result;
      }
    }
    return { kind: 'retry_later' };
  }

  /** One that Stripe no longer has can never be stored, so its checkout succeeds all the same (BIL-173). */
  private async syncPaid(
    subscriptionId: string,
    operationId: string | undefined,
  ): Promise<SyncOutcome> {
    try {
      return await this.projection.syncSubscription(subscriptionId);
    } catch (error) {
      if (isMissing(error)) {
        await this.settleSession(operationId, 'succeeded');
      }
      throw error;
    }
  }

  private async settleSession(
    operationId: string | undefined,
    state: SessionReading['settled'],
  ): Promise<void> {
    if (state !== undefined && operationId !== undefined) {
      await this.records.setState(this.db, operationId, {
        from: 'open',
        state,
      });
    }
  }

  /** As `settleCheckout`, with a failure of Stripe as the answer to the account (BIL-60, BIL-67). */
  private async settleForStart(
    operation: Operation,
  ): Promise<CheckoutResult | 'settled'> {
    try {
      return await this.settleCheckout(operation);
    } catch (error) {
      if (stripeFailure(error) === undefined) {
        throw error;
      }
      return toFailure(error);
    }
  }

  /** Under the account lock: the one in flight, else a new one unless none is needed (BIL-7, BIL-45, BIL-55). */
  private async findOrCreateOperation({
    userId,
    kind,
    isNeedless,
    toRequest,
  }: OperationPlan): Promise<Operation | undefined> {
    return await this.db.transaction(async (tx) => {
      await this.records.lockAccount(tx, userId);
      const existing = await this.records.findInFlight(tx, userId, kind);
      if (existing !== undefined) {
        return existing;
      }
      if (await isNeedless(tx)) {
        return undefined;
      }
      // Whole seconds, because Stripe's expiry has no smaller part (BIL-54).
      const createdAt = new Date(
        Math.floor(this.clock().getTime() / 1000) * 1000,
      );
      return await this.records.insert(
        tx,
        pendingOperation({
          id: randomUUID(),
          userId,
          kind,
          createdAt,
          request: toRequest(createdAt),
        }),
      );
    });
  }

  private async sendCustomer(
    operation: Operation,
    request: Stripe.CustomerCreateParams,
  ): Promise<CustomerResult> {
    let created: Stripe.Customer;
    try {
      created = await this.stripe.createCustomer(
        request,
        operation.idempotencyKey,
      );
    } catch (error) {
      return await this.recordFailure(operation, error);
    }
    return await this.recordCustomer(operation, created);
  }

  private async searchCustomer(
    operation: Operation,
  ): Promise<CustomerResult | UnsettledCustomer> {
    const { id, userId, errorCode } = operation;
    let found: Stripe.Customer | undefined;
    try {
      const result = await this.stripe.searchCustomersByUser(userId);
      found = ownCustomer(result, userId);
    } catch (error) {
      // The create's saved error is kept, so that the create is not sent again (BIL-142).
      await this.records.recordAttempt(this.db, id, errorCode);
      return toFailure(error);
    }
    if (found !== undefined) {
      return await this.recordCustomer(operation, found);
    }
    const kind = customerNotFound(operation, this.clock());
    if (kind === 'abandoned') {
      await this.records.setState(this.db, id, {
        from: 'pending',
        state: 'abandoned',
      });
    }
    return { kind };
  }

  /** Only a test-mode Customer is mapped (BIL-134). */
  private async recordCustomer(
    operation: Operation,
    customer: Stripe.Customer,
  ): Promise<CustomerResult> {
    if (customer.livemode) {
      await this.records.setState(this.db, operation.id, {
        from: 'pending',
        state: 'failed',
        errorCode: 'livemode_refused',
      });
      return { kind: 'failed', code: 'livemode_refused' };
    }
    return await this.mapCustomer(operation, customer.id);
  }

  /** The mapping that holds is the account's Customer, whichever resume wrote it first (BIL-3, BIL-47). */
  private async mapCustomer(
    { id, userId }: Operation,
    customerId: string,
  ): Promise<CustomerResult> {
    return await this.db.transaction(async (tx) => {
      await this.records.insertMapping(tx, { userId, customerId });
      const mapped = await this.records.findCustomerId(tx, userId);
      if (mapped === undefined) {
        const code = 'customer_of_another_account';
        await this.records.setState(tx, id, {
          from: 'pending',
          state: 'failed',
          errorCode: code,
        });
        return { kind: 'failed', code };
      }
      await this.records.setState(tx, id, {
        from: 'pending',
        state: 'succeeded',
        stripeObjectId: customerId,
      });
      return { kind: 'customer', customerId: mapped };
    });
  }

  /** Nothing in flight: ask Stripe first, so a subscription whose events lag still refuses (BIL-57). */
  private async createCheckout(
    input: CheckoutInput,
    customerId: string,
  ): Promise<CheckoutResult | 'settled'> {
    try {
      await this.projection.syncCustomer(customerId);
    } catch (error) {
      return toFailure(error);
    }
    const { userId, returnUrl } = input;
    const created = await this.findOrCreateOperation({
      userId,
      kind: 'checkout',
      isNeedless: (tx) => this.projection.hasUnendedSubscription(tx, userId),
      toRequest: (createdAt) => ({
        checkout: checkoutRequest({
          userId,
          returnUrl,
          customerId,
          priceId: this.projection.offerPriceId,
          createdAt,
        }),
      }),
    });
    return created === undefined
      ? ALREADY_SUBSCRIBED
      : await this.sendCheckout(created);
  }

  /**
   * Sends the committed request with its key, the first time or again (BIL-55, BIL-59).
   * The answer to an operation that another call has moved on is not used (BIL-172).
   */
  private async sendCheckout(
    operation: Operation,
  ): Promise<CheckoutResult | 'settled'> {
    if (!('checkout' in operation.request)) {
      throw new Error('not a checkout operation');
    }
    const request = operation.request.checkout;
    let session: Stripe.Checkout.Session;
    try {
      session = await this.stripe.createCheckoutSession(
        request,
        operation.idempotencyKey,
      );
    } catch (error) {
      return await this.recordFailure(operation, error);
    }
    const made = createdSession(session, request.customer);
    const moved = await this.records.setState(this.db, operation.id, {
      ...made.fields,
      from: 'pending',
      state: made.state,
    });
    return moved ? made.result : 'settled';
  }

  private async recordFailure(
    operation: Operation,
    error: unknown,
  ): Promise<Failure> {
    const failure = operationFailure(operation.kind, error);
    await this.records.recordFailure(this.db, operation.id, failure);
    return failure.result;
  }
}
