import { randomUUID } from 'node:crypto';
import type Stripe from 'stripe';
import type { Db, Tx } from '@offscreen/db';
import type { OperationRequest } from '../db/tables/billing.table.js';
import type { ProjectionService } from '../projection/projection.service.js';
import {
  isMissing,
  toFailure,
  type Failure,
} from '../stripe/stripe-error.rules.js';
import type { BillingStripeClient } from '../stripe/stripe.client.js';
import type { CheckoutRepository } from './checkout.repository.js';
import {
  checkoutRequest,
  checkoutStep,
  createdSession,
  readSession,
  resolvedSession,
  toReturnedUrl,
} from './checkout.rules.js';
import {
  ALREADY_SUBSCRIBED,
  type AppliedSession,
  type CheckoutInput,
  type CheckoutResult,
  type CustomerResult,
  type Kind,
  type Operation,
  type PortalResult,
} from './checkout.types.js';
import {
  customerNotFound,
  customerStep,
  ownCustomer,
} from './customer.rules.js';
import { operationFailure, pendingOperation } from './operation.rules.js';

/* Stripe Checkout and Customer Portal (BIL-3 to BIL-10); no Stripe call inside a transaction. */
export class CheckoutService {
  constructor(
    private readonly db: Db,
    private readonly records: CheckoutRepository,
    private readonly stripe: BillingStripeClient,
    private readonly projection: ProjectionService,
    /** The Price a checkout sells (BIL-5). */
    private readonly offerPriceId: string,
  ) {}

  async startCheckout(input: CheckoutInput): Promise<CheckoutResult> {
    const customer = await this.ensureCustomer(input.userId);
    if (customer.status !== 'customer') {
      return customer;
    }
    // Each round settles one stale operation; three rounds cover the worst chain.
    for (let round = 0; round < 3; round += 1) {
      if (await this.projection.hasUnendedSubscription(input.userId)) {
        return ALREADY_SUBSCRIBED;
      }
      const operation = await this.records.findInFlight(
        input.userId,
        'checkout',
      );
      if (!operation) {
        return this.createCheckout(input, customer.customerId);
      }
      const result = await this.settleCheckout(operation);
      if (result !== 'settled') {
        return result;
      }
    }
    return { status: 'retry_later' };
  }

  /** A Stripe-hosted Customer Portal session for the account's own Customer (BIL-10). */
  async openPortal(input: CheckoutInput): Promise<PortalResult> {
    const customer = await this.records.findCustomerId(input.userId);
    if (!customer) {
      return { status: 'no_customer' };
    }
    try {
      const session = await this.stripe.createPortalSession(
        customer,
        toReturnedUrl(input.returnUrl),
      );
      return { status: 'redirect', url: session.url };
    } catch (error) {
      return toFailure(error);
    }
  }

  /** The account's one Customer, created with only our user id when it has none (BIL-3). */
  async ensureCustomer(userId: string): Promise<CustomerResult> {
    const mapped = await this.records.findCustomerId(userId);
    if (mapped) {
      return { status: 'customer', customerId: mapped };
    }
    const operation = await this.findOrCreateOperation(
      userId,
      'customer',
      async (tx) => (await this.records.findCustomerId(userId, tx)) !== null,
      () => ({ customer: { metadata: { storyhand_user_id: userId } } }),
    );
    if (!operation) {
      return this.ensureCustomer(userId);
    }
    const resumed = await this.resumeCustomer(operation);
    switch (resumed.status) {
      // Only a caller that needs a Customer starts a new operation after an abandoned one.
      case 'abandoned':
        return this.ensureCustomer(userId);
      case 'awaiting_search':
        return { status: 'retry_later' };
      case 'customer':
      case 'failed':
      case 'retry_later':
        return resumed;
    }
  }

  /** Replays a pending Customer create with its key, or searches; never creates anew (BIL-4). */
  async resumeCustomer(
    operation: Operation,
  ): Promise<
    CustomerResult | { readonly status: 'abandoned' | 'awaiting_search' }
  > {
    try {
      if (
        customerStep(operation, Date.now()) === 'replay' &&
        'customer' in operation.request
      ) {
        const created = await this.stripe.createCustomer(
          operation.request.customer,
          operation.idempotencyKey,
        );
        return await this.recordCustomer(operation, created);
      }
      const found = ownCustomer(
        await this.stripe.searchCustomersByUser(operation.userId),
        operation.userId,
      );
      if (found) {
        return await this.recordCustomer(operation, found);
      }
    } catch (error) {
      return this.recordFailure(operation, error);
    }
    const status = customerNotFound(operation, Date.now());
    if (status === 'abandoned') {
      await this.records.setState(operation.id, 'abandoned');
    }
    return { status };
  }

  /** Reuses, replays or settles a checkout in flight, so a new one may start (BIL-7 to BIL-9). */
  async settleCheckout(
    operation: Operation,
  ): Promise<CheckoutResult | 'settled'> {
    switch (checkoutStep(operation, Date.now())) {
      case 'reuse':
        return { status: 'redirect', url: operation.url ?? '' };
      case 'ask_stripe': {
        const resolved = await this.resolveSession(operation);
        return resolved.status === 'expired' ? 'settled' : resolved;
      }
      case 'replay':
        return this.sendCheckout(operation);
      case 'abandon':
        await this.records.setState(operation.id, 'abandoned');
        return 'settled';
    }
  }

  /** Check an open session with Stripe (BIL-9): complete, expired or still open. */
  async resolveSession(
    operation: Operation,
  ): Promise<CheckoutResult | { readonly status: 'expired' }> {
    let session: Stripe.Checkout.Session;
    try {
      session = await this.stripe.retrieveCheckoutSession(
        operation.stripeObjectId ?? '',
      );
    } catch (error) {
      if (isMissing(error)) {
        await this.records.setState(operation.id, 'expired');
        return { status: 'expired' };
      }
      return toFailure(error);
    }
    const { state } = await this.applySession(session);
    return resolvedSession(state, session.url);
  }

  /** What a Checkout Session read from Stripe means for its operation (BIL-9, BIL-20). */
  async applySession(
    session: Stripe.Checkout.Session,
  ): Promise<AppliedSession> {
    if (session.livemode) {
      return { state: 'open', outcome: 'livemode_refused' };
    }
    const operationId = await this.records.findCheckoutBySession(session.id);
    const { state, settled, subscriptionId } = readSession(session);
    if (settled !== null && operationId !== null) {
      await this.records.setState(operationId, settled);
    }
    const outcome = subscriptionId
      ? await this.projection.syncSubscription(subscriptionId)
      : 'synced';
    return { state, outcome };
  }

  /** Under the account lock: the one in flight, else a new one unless none is needed. */
  private findOrCreateOperation(
    userId: string,
    kind: Kind,
    isNeedless: (tx: Tx) => Promise<boolean>,
    request: (createdAt: Date) => OperationRequest,
  ): Promise<Operation | null> {
    return this.db.transaction(async (tx) => {
      await this.records.lockAccount(tx, userId);
      const existing = await this.records.findInFlight(userId, kind, tx);
      if (existing) {
        return existing;
      }
      if (await isNeedless(tx)) {
        return null;
      }
      const createdAt = new Date(Math.floor(Date.now() / 1000) * 1000);
      return this.records.insert(
        tx,
        pendingOperation({
          id: randomUUID(),
          userId,
          kind,
          createdAt,
          request: request(createdAt),
        }),
      );
    });
  }

  private async recordCustomer(
    operation: Operation,
    customer: Stripe.Customer,
  ): Promise<CustomerResult> {
    if (customer.livemode) {
      await this.records.setState(operation.id, 'failed', {
        errorCode: 'livemode_refused',
      });
      return { status: 'failed', code: 'livemode_refused' };
    }
    await this.db.transaction((tx) =>
      this.records.mapCustomer(tx, operation, customer.id),
    );
    // The mapping that holds, whichever resume wrote it first, is the account's Customer.
    const mapped = await this.records.findCustomerId(operation.userId);
    return { status: 'customer', customerId: mapped ?? customer.id };
  }

  /** Nothing in flight: ask Stripe first, so a subscription whose events lag still refuses (BIL-6). */
  private async createCheckout(
    input: CheckoutInput,
    customerId: string,
  ): Promise<CheckoutResult> {
    try {
      await this.projection.syncCustomer(customerId);
    } catch (error) {
      return toFailure(error);
    }
    const { userId, returnUrl } = input;
    const created = await this.findOrCreateOperation(
      userId,
      'checkout',
      (tx) => this.projection.hasUnendedSubscription(userId, tx),
      (createdAt) => ({
        checkout: checkoutRequest({
          userId,
          returnUrl,
          customerId,
          priceId: this.offerPriceId,
          createdAt,
        }),
      }),
    );
    return created ? this.sendCheckout(created) : ALREADY_SUBSCRIBED;
  }

  /** Send (or replay) the operation's exact request with its key. */
  private async sendCheckout(operation: Operation): Promise<CheckoutResult> {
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
      return this.recordFailure(operation, error);
    }
    const made = createdSession(session, request.customer);
    await this.records.setState(operation.id, made.state, made.fields);
    return made.result;
  }

  private async recordFailure(
    operation: Operation,
    error: unknown,
  ): Promise<Failure> {
    const failure = operationFailure(operation.kind, error);
    await this.records.recordFailure(operation.id, failure);
    return failure.result;
  }
}
