import type { MembershipOffer } from '@offscreen/pricing';
import { findMembershipOffer } from '@offscreen/pricing';

export interface BillingConfig {
  readonly secretKey: string;
  readonly webhookSecret: string;
  readonly offer: MembershipOffer;
}

/** What the repair needs: it reads from Stripe and receives nothing from it (BIL-166). */
export type RepairConfig = Omit<BillingConfig, 'webhookSecret'>;

type Environment = Readonly<Record<string, string | undefined>>;

/**
 * The billing settings, or `undefined` when none is set (BIL-1). An error names the
 * setting, never its value (BIL-40, BIL-149).
 */
export function findBillingConfig(env: Environment): BillingConfig | undefined {
  const repair = readRepairSettings(env);
  const webhookSecret = env.STRIPE_WEBHOOK_SECRET ?? '';
  // Named in the order of the three settings (BIL-40).
  const absent = [
    'STRIPE_SECRET_KEY',
    'STRIPE_WEBHOOK_SECRET',
    'STRIPE_MEMBERSHIP_PRICE_ID',
  ].filter((name) =>
    name === 'STRIPE_WEBHOOK_SECRET'
      ? webhookSecret === ''
      : repair.absent.includes(name),
  );
  if (repair.absent.length === 2 && webhookSecret === '') {
    return undefined;
  }
  if (repair.config === undefined || webhookSecret === '') {
    throw new Error(`Billing settings missing: ${absent.join(', ')}`);
  }
  assertSecretKey(repair.config.secretKey);
  assertWebhookSecret(webhookSecret);
  return { ...repair.config, webhookSecret };
}

/** The repair's settings, or `undefined` when neither is set; the webhook secret is not read (BIL-166). */
export function findRepairConfig(env: Environment): RepairConfig | undefined {
  const { config, absent } = readRepairSettings(env);
  if (absent.length === 2) {
    return undefined;
  }
  if (config === undefined) {
    throw new Error(`Billing settings missing: ${absent.join(', ')}`);
  }
  assertSecretKey(config.secretKey);
  return config;
}

/** The two settings every use of Stripe needs, and the names of those that are not set. */
function readRepairSettings(env: Environment): {
  readonly config: RepairConfig | undefined;
  readonly absent: readonly string[];
} {
  const secretKey = env.STRIPE_SECRET_KEY ?? '';
  const offer = findMembershipOffer(env);
  return {
    config:
      secretKey === '' || offer === undefined
        ? undefined
        : { secretKey, offer },
    absent: [
      ...(secretKey === '' ? ['STRIPE_SECRET_KEY'] : []),
      ...(offer === undefined ? ['STRIPE_MEMBERSHIP_PRICE_ID'] : []),
    ],
  };
}

/** Only test-mode keys are accepted until real payments are authorized (BIL-37). */
function assertSecretKey(secretKey: string): void {
  if (!/^(sk|rk)_test_\w+$/.test(secretKey)) {
    throw new Error('STRIPE_SECRET_KEY is not a Stripe test-mode key');
  }
}

/** A secret of another kind would refuse every message while payments look set up (BIL-38). */
function assertWebhookSecret(webhookSecret: string): void {
  if (!/^whsec_\w+$/.test(webhookSecret)) {
    throw new Error(
      'STRIPE_WEBHOOK_SECRET is not a Stripe webhook signing secret',
    );
  }
}
