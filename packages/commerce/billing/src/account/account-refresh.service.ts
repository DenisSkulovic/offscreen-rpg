import type { CheckoutSettlementService } from '../checkout/checkout-settlement.service.js';
import type { CustomerService } from '../customers/customer.service.js';
import type { ProjectionSyncService } from '../projection/projection-sync.service.js';
import type { AccountViewService } from './account-view.service.js';
import type { BillingView } from '../schemas/billing-view.schema.js';
import { isRecentlySynced } from './account-view.rules.js';

/*
 * A browser returning from Checkout only triggers the read from Stripe; it proves nothing
 * (BIL-23).
 */

export class AccountRefreshService {
  constructor(
    private readonly customers: CustomerService,
    private readonly sync: ProjectionSyncService,
    private readonly settlement: CheckoutSettlementService,
    private readonly views: AccountViewService,
  ) {}

  async refreshAccount(userId: string): Promise<BillingView> {
    const customer = await this.customers.findCustomerId(userId);
    if (!customer) {
      return this.views.readBilling(userId);
    }
    const syncedAt = await this.customers.findSyncedAt(userId);
    if (!isRecentlySynced(syncedAt, Date.now())) {
      await this.syncFromStripe(userId, customer);
    }
    return this.views.readBilling(userId);
  }

  /** Best effort: on a failure the projection stays as it was, and the sweep tries again. */
  private async syncFromStripe(
    userId: string,
    customerId: string,
  ): Promise<void> {
    try {
      await this.sync.syncCustomer(customerId);
      await this.settlement.settleCheckoutInFlight(userId);
    } catch {
      return;
    }
  }
}
