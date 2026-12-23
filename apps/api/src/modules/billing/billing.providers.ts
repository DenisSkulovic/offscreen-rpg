import type { BillingServices } from '@offscreen/billing';
import type { Logger } from '@offscreen/observability';

/** The billing runtime the module binds: Billing's services and where Stripe returns. */
export interface BillingRuntime {
  readonly services: BillingServices;
  /** The Web membership page, `${origin}/account/billing`. */
  readonly returnUrl: string;
  readonly logger?: Logger | undefined;
}

export const BILLING = Symbol('BILLING');
