import type { Db } from '@offscreen/db';
import type { CustomerRepository } from '../customers/customer.repository.js';
import type { OperationRepository } from '../operating/operation.repository.js';
import type { ProjectionRepository } from '../projection/projection.repository.js';
import { currentSubscription } from '../projection/projection.rules.js';
import { accountView } from './account-view.rules.js';
import type { BillingView } from '../schemas/billing-view.schema.js';

export class AccountViewService {
  constructor(
    private readonly db: Db,
    private readonly projections: ProjectionRepository,
    private readonly operations: OperationRepository,
    private readonly customers: CustomerRepository,
  ) {}

  /** The account's own view from the projection alone; never calls Stripe (BIL-21, BIL-22). */
  async readBilling(userId: string): Promise<BillingView> {
    const subscriptions = await this.projections.listSubscriptions(
      this.db,
      userId,
    );
    const invoiceId = currentSubscription(subscriptions)?.latestInvoiceId;
    return accountView(
      {
        subscriptions,
        latestInvoice: invoiceId
          ? await this.projections.findInvoice(this.db, userId, invoiceId)
          : undefined,
        checkouts: await this.operations.findInFlight(
          this.db,
          userId,
          'checkout',
        ),
        hasCustomer:
          (await this.customers.findCustomerId(this.db, userId)) !== null,
      },
      Date.now(),
    );
  }
}
