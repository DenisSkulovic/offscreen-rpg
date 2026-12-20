import type { BillingDeps } from '@offscreen/billing';
import type { Logger } from '@offscreen/observability';

/** The billing runtime the module binds: Billing's dependencies and where Stripe returns. */
export interface BillingRuntime {
  readonly deps: BillingDeps;
  /** The Web membership page, `${origin}/account/billing`. */
  readonly returnUrl: string;
  readonly logger?: Logger | undefined;
}

export const BILLING = Symbol('BILLING');
