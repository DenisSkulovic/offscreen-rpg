import type { CustomerService } from '../customers/customer.service.js';
import type { OperationService } from '../operating/operation.service.js';
import type { CheckoutCreationService } from './checkout-creation.service.js';
import type { CheckoutSettlementService } from './checkout-settlement.service.js';
import {
  ALREADY_SUBSCRIBED,
  type CheckoutInput,
  type CheckoutResult,
} from './checkout.types.js';

/*
 * Stripe-hosted Checkout in subscription mode (BIL-5 to BIL-9). One checkout operation in
 * flight per account; its request and key are committed before the first send.
 */

export class CheckoutService {
  constructor(
    private readonly customers: CustomerService,
    private readonly operations: OperationService,
    private readonly creation: CheckoutCreationService,
    private readonly settlement: CheckoutSettlementService,
  ) {}

  async startCheckout(input: CheckoutInput): Promise<CheckoutResult> {
    const customer = await this.customers.ensureCustomer(input.userId);
    if (customer.status !== 'customer') {
      return customer;
    }
    // Each round settles one stale operation; three rounds cover the worst chain.
    for (let round = 0; round < 3; round += 1) {
      if (await this.operations.hasUnendedSubscription(input.userId)) {
        return ALREADY_SUBSCRIBED;
      }
      const operation = await this.operations.findCheckoutInFlight(
        input.userId,
      );
      if (!operation) {
        return this.creation.createCheckout(input, customer.customerId);
      }
      const result = await this.settlement.settleCheckout(operation);
      if (result !== 'settled') {
        return result;
      }
    }
    return { status: 'retry_later' };
  }
}
