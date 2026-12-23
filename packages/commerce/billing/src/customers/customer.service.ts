import type Stripe from 'stripe';
import type { Db } from '@offscreen/db';
import type { OperationService } from '../operating/operation.service.js';
import type { Operation } from '../operating/operation.types.js';
import type { BillingStripeClient } from '../stripe/stripe.client.js';
import type { CustomerRepository } from './customer.repository.js';
import { customerNotFound, customerStep } from './customer.rules.js';
import type { CustomerResult } from './customer.types.js';

/*
 * The account's one Stripe Customer (BIL-3, BIL-4). Created with only our user id in its
 * metadata: Checkout collects the email, and Stripe keeps it.
 */

export class CustomerService {
  constructor(
    private readonly db: Db,
    private readonly customers: CustomerRepository,
    private readonly operations: OperationService,
    private readonly stripe: BillingStripeClient,
  ) {}

  async ensureCustomer(userId: string): Promise<CustomerResult> {
    const mapped = await this.findCustomerId(userId);
    if (mapped) {
      return { status: 'customer', customerId: mapped };
    }
    const operation = await this.operations.openCustomerOperation(userId);
    if (!operation) {
      return this.ensureCustomer(userId);
    }
    const resumed = await this.resumeCustomer(operation);
    // Only a caller that needs a Customer starts a new operation after an abandoned one.
    return resumed.status === 'abandoned'
      ? this.ensureCustomer(userId)
      : resumed;
  }

  /**
   * Replay a pending Customer create with its key, while the key is kept and Stripe has not
   * saved a server error under it; otherwise search. Never creates a new Customer itself
   * (BIL-4).
   */
  async resumeCustomer(
    operation: Operation,
  ): Promise<CustomerResult | { readonly status: 'abandoned' }> {
    try {
      if (
        customerStep(operation, Date.now()) === 'replay' &&
        'customer' in operation.request
      ) {
        return await this.replayCreate(operation, operation.request.customer);
      }
      const found = await this.searchCustomer(operation.userId);
      if (found) {
        return await this.recordCustomer(operation, found);
      }
    } catch (error) {
      return this.operations.recordFailure(operation, error);
    }
    return this.giveUpOrWait(operation);
  }

  findCustomerId(userId: string): Promise<string | null> {
    return this.customers.findCustomerId(this.db, userId);
  }

  findSyncedAt(userId: string): Promise<Date | null> {
    return this.customers.findSyncedAt(this.db, userId);
  }

  private async replayCreate(
    operation: Operation,
    request: Stripe.CustomerCreateParams,
  ): Promise<CustomerResult> {
    const customer = await this.stripe.createCustomer(
      request,
      operation.idempotencyKey,
    );
    return this.recordCustomer(operation, customer);
  }

  private async searchCustomer(
    userId: string,
  ): Promise<Stripe.Customer | null> {
    const found = await this.stripe.searchCustomersByUser(userId);
    return (
      found.data.find((c) => c.metadata.storyhand_user_id === userId) ?? null
    );
  }

  private async recordCustomer(
    operation: Operation,
    customer: Stripe.Customer,
  ): Promise<CustomerResult> {
    if (customer.livemode) {
      await this.operations.setState(operation.id, 'failed', {
        errorCode: 'livemode_refused',
      });
      return { status: 'failed', code: 'livemode_refused' };
    }
    await this.db.transaction(async (tx) => {
      await this.customers.insertMapping(tx, operation.userId, customer.id);
      await this.operations.setStateWithin(tx, operation.id, 'succeeded', {
        stripeObjectId: customer.id,
      });
    });
    // The mapping that holds, whichever resume wrote it first, is the account's Customer.
    return {
      status: 'customer',
      customerId: (await this.findCustomerId(operation.userId)) ?? customer.id,
    };
  }

  private async giveUpOrWait(operation: Operation) {
    const status = customerNotFound(operation, Date.now());
    if (status === 'abandoned') {
      await this.operations.setState(operation.id, 'abandoned');
    }
    return { status };
  }
}
