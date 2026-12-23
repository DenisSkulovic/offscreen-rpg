import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readBillingConfig } from './billing-config.rules.js';

const VALID = {
  STRIPE_SECRET_KEY: 'sk_test_51abc',
  STRIPE_WEBHOOK_SECRET: 'whsec_abc',
  STRIPE_MEMBERSHIP_PRICE_ID: 'price_1abc',
};

/** The refusal names the setting and repeats none of the values it was given. */
function refuses(
  env: Readonly<Record<string, string | undefined>>,
  name: string,
) {
  assert.throws(
    () => readBillingConfig(env),
    (error) =>
      error instanceof Error &&
      error.message.includes(name) &&
      !Object.values(env).some(
        (value) => value && error.message.includes(value),
      ),
    JSON.stringify(env),
  );
}

test('BIL-1 no setting is billing not configured', () => {
  assert.equal(readBillingConfig({}), null);
  assert.equal(
    readBillingConfig({
      STRIPE_SECRET_KEY: '',
      STRIPE_WEBHOOK_SECRET: '',
      STRIPE_MEMBERSHIP_PRICE_ID: '',
    }),
    null,
  );
});

test('BIL-1 a complete test-mode set is the configuration', () => {
  const config = readBillingConfig(VALID);
  assert.equal(config?.secretKey, VALID.STRIPE_SECRET_KEY);
  assert.equal(config.webhookSecret, VALID.STRIPE_WEBHOOK_SECRET);
  assert.equal(config.offer.stripePriceId, VALID.STRIPE_MEMBERSHIP_PRICE_ID);
  assert.ok(
    readBillingConfig({ ...VALID, STRIPE_SECRET_KEY: 'rk_test_51abc' }),
  );
});

test('BIL-1 a partial set, a live key, a bad webhook secret or Price refuses, naming the setting only', () => {
  for (const [env, name] of [
    [{ STRIPE_SECRET_KEY: VALID.STRIPE_SECRET_KEY }, 'STRIPE_WEBHOOK_SECRET'],
    [{ ...VALID, STRIPE_SECRET_KEY: '' }, 'STRIPE_SECRET_KEY'],
    [{ ...VALID, STRIPE_WEBHOOK_SECRET: undefined }, 'STRIPE_WEBHOOK_SECRET'],
    [
      { ...VALID, STRIPE_MEMBERSHIP_PRICE_ID: '' },
      'STRIPE_MEMBERSHIP_PRICE_ID',
    ],
    [{ ...VALID, STRIPE_SECRET_KEY: 'sk_live_51abc' }, 'STRIPE_SECRET_KEY'],
    [{ ...VALID, STRIPE_SECRET_KEY: 'rk_live_51abc' }, 'STRIPE_SECRET_KEY'],
    [{ ...VALID, STRIPE_WEBHOOK_SECRET: 'abc' }, 'STRIPE_WEBHOOK_SECRET'],
    [
      { ...VALID, STRIPE_MEMBERSHIP_PRICE_ID: 'prod_1' },
      'STRIPE_MEMBERSHIP_PRICE_ID',
    ],
  ] as const) {
    refuses(env, name);
  }
});

test('BIL-1 only a whole test-mode key and a whole webhook secret are accepted', () => {
  for (const key of [
    'pk_test_51abc',
    'sk_test_',
    'xsk_test_51abc',
    'sk_test_51abc sk_live_51abc',
  ]) {
    refuses({ ...VALID, STRIPE_SECRET_KEY: key }, 'STRIPE_SECRET_KEY');
  }
  for (const secret of ['whsec_', 'xwhsec_abc', 'whsec_abc def']) {
    refuses(
      { ...VALID, STRIPE_WEBHOOK_SECRET: secret },
      'STRIPE_WEBHOOK_SECRET',
    );
  }
});
