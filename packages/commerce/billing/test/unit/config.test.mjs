import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const require = createRequire(import.meta.url);
const { createStripeClient, readBillingConfig } = require('@offscreen/billing');

const VALID = {
  STRIPE_SECRET_KEY: 'sk_test_51abc',
  STRIPE_WEBHOOK_SECRET: 'whsec_abc',
  STRIPE_MEMBERSHIP_PRICE_ID: 'price_1abc',
};

test('BIL-1 no setting is billing not configured', () => {
  assert.equal(readBillingConfig({}), null);
});

test('BIL-1 a complete test-mode set is the configuration', () => {
  const config = readBillingConfig(VALID);
  assert.equal(config.secretKey, VALID.STRIPE_SECRET_KEY);
  assert.equal(config.webhookSecret, VALID.STRIPE_WEBHOOK_SECRET);
  assert.equal(config.offer.stripePriceId, VALID.STRIPE_MEMBERSHIP_PRICE_ID);
  assert.ok(
    readBillingConfig({ ...VALID, STRIPE_SECRET_KEY: 'rk_test_51abc' }),
  );
});

test('BIL-1 a partial set, a live key, a bad webhook secret or Price refuses, naming the setting only', () => {
  const cases = [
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
  ];
  for (const [env, name] of cases) {
    assert.throws(
      () => readBillingConfig(env),
      (error) =>
        error.message.includes(name) &&
        !Object.values(env).some(
          (value) => value && error.message.includes(value),
        ),
    );
  }
});

test('BIL-2 the SDK client states its API version, retries and timeout', () => {
  const stripe = createStripeClient(readBillingConfig(VALID));
  assert.equal(stripe.getApiField('version'), '2026-12-16.endive');
  assert.equal(stripe.getMaxNetworkRetries(), 2);
  assert.equal(stripe.getApiField('timeout'), 20_000);
});

test('BIL-34 Billing depends on neither Usage nor Entitlements', () => {
  const manifest = JSON.parse(
    readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
  );
  const names = Object.keys({
    ...manifest.dependencies,
    ...manifest.devDependencies,
  });
  assert.ok(!names.includes('@offscreen/usage'));
  assert.ok(!names.includes('@offscreen/entitlements'));
});
