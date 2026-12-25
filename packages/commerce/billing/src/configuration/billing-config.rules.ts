import type { MembershipOffer } from '@offscreen/pricing';
import { findMembershipOffer } from '@offscreen/pricing';

export interface BillingConfig {
  readonly secretKey: string;
  readonly webhookSecret: string;
  readonly offer: MembershipOffer;
}

/**
 * The billing settings, or null when none is set (BIL-1). Errors name the setting, never its
 * value. Only test-mode keys are accepted until real payments are authorized.
 */
export function readBillingConfig(
  env: Readonly<Record<string, string | undefined>>,
): BillingConfig | null {
  const secretKey = env.STRIPE_SECRET_KEY ?? '';
  const webhookSecret = env.STRIPE_WEBHOOK_SECRET ?? '';
  const offer = findMembershipOffer(env);
  const absent = [
    secretKey === '' ? ['STRIPE_SECRET_KEY'] : [],
    webhookSecret === '' ? ['STRIPE_WEBHOOK_SECRET'] : [],
    offer === undefined ? ['STRIPE_MEMBERSHIP_PRICE_ID'] : [],
  ].flat();
  if (absent.length === 3) {
    return null;
  }
  if (offer === undefined || absent.length > 0) {
    throw new Error(`Billing settings missing: ${absent.join(', ')}`);
  }
  checkKeys(secretKey, webhookSecret);
  return { secretKey, webhookSecret, offer };
}

function checkKeys(secretKey: string, webhookSecret: string): void {
  if (!/^(sk|rk)_test_\w+$/.test(secretKey)) {
    throw new Error('STRIPE_SECRET_KEY is not a Stripe test-mode key');
  }
  if (!/^whsec_\w+$/.test(webhookSecret)) {
    throw new Error(
      'STRIPE_WEBHOOK_SECRET is not a Stripe webhook signing secret',
    );
  }
}
