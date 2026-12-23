import type { CustomerService } from '../customers/customer.service.js';
import { toFailure, type Failure } from '../stripe/stripe-error.rules.js';
import type { BillingStripeClient } from '../stripe/stripe.client.js';

export type PortalResult =
  | { readonly status: 'redirect'; readonly url: string }
  | { readonly status: 'no_customer' }
  | Failure;

export class PortalService {
  constructor(
    private readonly customers: CustomerService,
    private readonly stripe: BillingStripeClient,
  ) {}

  /** A Stripe-hosted Customer Portal session for the account's own Customer (BIL-10). */
  async openPortal(input: {
    readonly userId: string;
    readonly returnUrl: string;
  }): Promise<PortalResult> {
    const customer = await this.customers.findCustomerId(input.userId);
    if (!customer) {
      return { status: 'no_customer' };
    }
    try {
      const session = await this.stripe.createPortalSession(
        customer,
        input.returnUrl,
      );
      return { status: 'redirect', url: session.url };
    } catch (error) {
      return toFailure(error);
    }
  }
}
