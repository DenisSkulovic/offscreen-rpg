import type { CheckoutSessionService } from '../checkout/checkout-session.service.js';
import type { CheckoutSettlementService } from '../checkout/checkout-settlement.service.js';
import type { CustomerService } from '../customers/customer.service.js';
import type { Operation } from '../operating/operation.types.js';

export class OperationRecoveryService {
  constructor(
    private readonly customers: CustomerService,
    private readonly settlement: CheckoutSettlementService,
    private readonly sessions: CheckoutSessionService,
  ) {}

  /** A pending operation is replayed or resolved according to what it creates (BIL-4, BIL-8). */
  recoverPending(operation: Operation): Promise<unknown> {
    return operation.kind === 'customer'
      ? this.customers.resumeCustomer(operation)
      : this.settlement.settleCheckout(operation);
  }

  /** An open checkout past its expiry is checked with Stripe (BIL-9). */
  resolveExpired(operation: Operation): Promise<unknown> {
    return this.sessions.resolveSession(operation);
  }
}
