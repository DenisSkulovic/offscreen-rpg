import { expect, test } from 'vitest';
import { findBillingConfig, findRepairConfig } from './billing-config.rules.js';

const VALID = {
  STRIPE_SECRET_KEY: 'sk_test_51abc',
  STRIPE_WEBHOOK_SECRET: 'whsec_abc',
  STRIPE_MEMBERSHIP_PRICE_ID: 'price_1abc',
};
const EMPTY = {
  STRIPE_SECRET_KEY: '',
  STRIPE_WEBHOOK_SECRET: '',
  STRIPE_MEMBERSHIP_PRICE_ID: '',
};

const REPAIR = {
  STRIPE_SECRET_KEY: 'sk_test_51abc',
  STRIPE_MEMBERSHIP_PRICE_ID: 'price_1abc',
};

test.each([
  { given: 'absent', env: {} },
  { given: 'empty', env: EMPTY },
])(
  'BIL-1 billing is not configured while every setting is $given',
  ({ env }) => {
    expect(findBillingConfig(env)).toBeUndefined();
  },
);

test.each([{ secretKey: 'sk_test_51abc' }, { secretKey: 'rk_test_51abc' }])(
  'BIL-1 BIL-37 a complete set with the test-mode key $secretKey is the configuration',
  ({ secretKey }) => {
    const config = findBillingConfig({
      ...VALID,
      STRIPE_SECRET_KEY: secretKey,
    });

    expect(config).toMatchObject({
      secretKey,
      webhookSecret: 'whsec_abc',
      offer: { stripePriceId: 'price_1abc' },
    });
  },
);

test.each([
  { env: { ...VALID, STRIPE_SECRET_KEY: '' }, missing: 'STRIPE_SECRET_KEY' },
  {
    env: { ...VALID, STRIPE_WEBHOOK_SECRET: undefined },
    missing: 'STRIPE_WEBHOOK_SECRET',
  },
  {
    env: { ...VALID, STRIPE_MEMBERSHIP_PRICE_ID: '' },
    missing: 'STRIPE_MEMBERSHIP_PRICE_ID',
  },
  {
    env: { ...EMPTY, STRIPE_SECRET_KEY: 'sk_test_51abc' },
    missing: 'STRIPE_WEBHOOK_SECRET, STRIPE_MEMBERSHIP_PRICE_ID',
  },
])(
  'BIL-36 BIL-40 a set without $missing is refused by those names alone',
  ({ env, missing }) => {
    expect(() => findBillingConfig(env)).toThrow(
      new Error(`Billing settings missing: ${missing}`),
    );
  },
);

test.each([
  { secretKey: 'sk_live_51abc' },
  { secretKey: 'rk_live_51abc' },
  { secretKey: 'pk_test_51abc' },
  { secretKey: 'sk_test_' },
  { secretKey: 'xsk_test_51abc' },
  { secretKey: 'sk_test_51abc sk_live_51abc' },
])(
  'BIL-37 BIL-40 BIL-149 the secret key $secretKey is refused, and not repeated',
  ({ secretKey }) => {
    const env = { ...VALID, STRIPE_SECRET_KEY: secretKey };

    expect(() => findBillingConfig(env)).toThrow(
      new Error('STRIPE_SECRET_KEY is not a Stripe test-mode key'),
    );
  },
);

test.each([
  { webhookSecret: 'abc' },
  { webhookSecret: 'whsec_' },
  { webhookSecret: 'xwhsec_abc' },
  { webhookSecret: 'whsec_abc def' },
])(
  'BIL-38 BIL-40 BIL-149 the webhook secret $webhookSecret is refused, and not repeated',
  ({ webhookSecret }) => {
    const env = { ...VALID, STRIPE_WEBHOOK_SECRET: webhookSecret };

    expect(() => findBillingConfig(env)).toThrow(
      new Error('STRIPE_WEBHOOK_SECRET is not a Stripe webhook signing secret'),
    );
  },
);

test('BIL-39 BIL-40 BIL-149 a Price that is not a Price ID is refused by its setting, and not repeated', () => {
  const env = { ...VALID, STRIPE_MEMBERSHIP_PRICE_ID: 'prod_1' };

  expect(() => findBillingConfig(env)).toThrow(
    /^(?!.*prod_1).*STRIPE_MEMBERSHIP_PRICE_ID/,
  );
});

test.each([
  { given: 'no webhook secret', env: REPAIR },
  {
    given: 'a webhook secret that is none',
    env: { ...REPAIR, STRIPE_WEBHOOK_SECRET: 'nonsense' },
  },
])(
  'BIL-166 the repair is configured with $given, and takes none',
  ({ env }) => {
    const config = findRepairConfig(env);

    expect(Object.keys(config ?? {})).toStrictEqual(['secretKey', 'offer']);
  },
);

test('BIL-166 the repair is not configured while neither of its two settings is set', () => {
  const config = findRepairConfig({ STRIPE_WEBHOOK_SECRET: 'whsec_abc' });

  expect(config).toBeUndefined();
});

test.each([
  {
    env: { STRIPE_SECRET_KEY: 'sk_test_51abc' },
    message: 'Billing settings missing: STRIPE_MEMBERSHIP_PRICE_ID',
  },
  {
    env: { STRIPE_MEMBERSHIP_PRICE_ID: 'price_1abc' },
    message: 'Billing settings missing: STRIPE_SECRET_KEY',
  },
  {
    env: { ...REPAIR, STRIPE_SECRET_KEY: 'sk_live_51abc' },
    message: 'STRIPE_SECRET_KEY is not a Stripe test-mode key',
  },
])('BIL-166 the repair is refused: $message', ({ env, message }) => {
  const read = () => findRepairConfig(env);

  expect(read).toThrow(new Error(message));
});
