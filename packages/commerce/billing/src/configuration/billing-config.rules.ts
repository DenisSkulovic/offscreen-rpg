import type { MembershipOffer } from '@offscreen/pricing';
import { findMembershipOffer } from '@offscreen/pricing';

export interface BillingConfig {
  readonly secretKey: string;
  readonly webhookSecret: string;
  readonly offer: MembershipOffer;
}

/**
 * The billing settings, or `undefined` when none is set (BIL-1). An error names the
 * setting, never its value (BIL-40, BIL-149).
 */
export function findBillingConfig(
  env: Readonly<Record<string, string | undefined>>,
): BillingConfig | undefined {
  const secretKey = env.STRIPE_SECRET_KEY ?? '';
  const webhookSecret = env.STRIPE_WEBHOOK_SECRET ?? '';
  const offer = findMembershipOffer(env);
  const absent = [
    secretKey === '' ? ['STRIPE_SECRET_KEY'] : [],
    webhookSecret === '' ? ['STRIPE_WEBHOOK_SECRET'] : [],
    offer === undefined ? ['STRIPE_MEMBERSHIP_PRICE_ID'] : [],
  ].flat();
  if (absent.length === 3) {
    return undefined;
  }
  if (offer === undefined || absent.length > 0) {
    throw new Error(`Billing settings missing: ${absent.join(', ')}`);
  }
  const config = { secretKey, webhookSecret, offer };
  assertKeys(config);
  return config;
}

/** Only test-mode keys are accepted until real payments are authorized (BIL-37, BIL-38). */
function assertKeys({ secretKey, webhookSecret }: BillingConfig): void {
  if (!/^(sk|rk)_test_\w+$/.test(secretKey)) {
    throw new Error('STRIPE_SECRET_KEY is not a Stripe test-mode key');
  }
  if (!/^whsec_\w+$/.test(webhookSecret)) {
    throw new Error(
      'STRIPE_WEBHOOK_SECRET is not a Stripe webhook signing secret',
    );
  }
}
