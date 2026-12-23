import type { OperationService } from '../operating/operation.service.js';
import type { ProjectionSyncService } from '../projection/projection-sync.service.js';
import { toFailure } from '../stripe/stripe-error.rules.js';
import type { CheckoutSettlementService } from './checkout-settlement.service.js';
import {
  ALREADY_SUBSCRIBED,
  type CheckoutInput,
  type CheckoutResult,
} from './checkout.types.js';

export class CheckoutCreationService {
  constructor(
    private readonly sync: ProjectionSyncService,
    private readonly operations: OperationService,
    private readonly settlement: CheckoutSettlementService,
    private readonly offerPriceId: string,
  ) {}

  /** Nothing in flight: ask Stripe first, so a subscription whose events lag still refuses (BIL-6). */
  async createCheckout(
    input: CheckoutInput,
    customerId: string,
  ): Promise<CheckoutResult> {
    try {
      await this.sync.syncCustomer(customerId);
    } catch (error) {
      return toFailure(error);
    }
    const created = await this.operations.openCheckoutOperation({
      userId: input.userId,
      customerId,
      priceId: this.offerPriceId,
      returnUrl: input.returnUrl,
    });
    return created ? this.settlement.sendCheckout(created) : ALREADY_SUBSCRIBED;
  }
}
