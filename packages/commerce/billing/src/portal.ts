import type { BillingDeps } from './deps.js';
import { customerOf } from './customers.js';
import { errorCode, isAmbiguous, type Failure } from './operations.js';

export type PortalResult =
  | { readonly status: 'redirect'; readonly url: string }
  | { readonly status: 'no_customer' }
  | Failure;

/** A Stripe-hosted Customer Portal session for the account's own Customer (BIL-10). */
export async function openPortal(
  deps: BillingDeps,
  input: { readonly userId: string; readonly returnUrl: string },
): Promise<PortalResult> {
  const customer = await customerOf(deps.db, input.userId);
  if (!customer) {
    return { status: 'no_customer' };
  }
  try {
    const session = await deps.stripe.billingPortal.sessions.create({
      customer,
      return_url: input.returnUrl,
    });
    return { status: 'redirect', url: session.url };
  } catch (error) {
    return isAmbiguous(error)
      ? { status: 'retry_later' }
      : { status: 'failed', code: errorCode(error) };
  }
}
