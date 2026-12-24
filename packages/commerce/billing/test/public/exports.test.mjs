import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'vitest';

const require = createRequire(import.meta.url);

test('BIL-26 the root exposes exactly the Billing services', () => {
  assert.deepEqual(Object.keys(require('@offscreen/billing')).sort(), [
    'createBillingServices',
    'createStripeClient',
    'readBillingConfig',
  ]);
});

test('BIL-26 the services are the checkout, Stripe events and the membership', () => {
  const { createBillingServices } = require('@offscreen/billing');
  const services = createBillingServices({
    db: {},
    stripe: {},
    config: { webhookSecret: 'whsec_x', offer: { stripePriceId: 'price_x' } },
  });
  assert.deepEqual(Object.keys(services).sort(), [
    'checkout',
    'membership',
    'stripeEvents',
  ]);
});

test('BIL-27 the db entry exposes exactly the tables and the sync sequence', () => {
  assert.deepEqual(Object.keys(require('@offscreen/billing/db')).sort(), [
    'billingCustomer',
    'billingEvent',
    'billingInvoice',
    'billingOperation',
    'billingSubscription',
    'billingSyncTicket',
  ]);
});

test('BIL-28 the schemas entry exposes exactly the view schema and imports only Zod', () => {
  assert.deepEqual(Object.keys(require('@offscreen/billing/schemas')), [
    'billingViewSchema',
  ]);
  const source = readFileSync(
    require.resolve('@offscreen/billing/schemas'),
    'utf8',
  );
  const imports = [...source.matchAll(/require\("([^"]+)"\)/g)].map(
    (m) => m[1],
  );
  assert.deepEqual(imports, ['zod']);
});

test('BIL-25 the reconcile command is the package bin', () => {
  const manifest = JSON.parse(
    readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
  );
  assert.deepEqual(manifest.bin, {
    'storyhand-billing-reconcile': './dist/src/reconciling/reconcile.entry.js',
  });
});

test('BIL-2 the SDK client states its API version, retries and timeout', () => {
  const {
    createStripeClient,
    readBillingConfig,
  } = require('@offscreen/billing');
  const stripe = createStripeClient(
    readBillingConfig({
      STRIPE_SECRET_KEY: 'sk_test_51abc',
      STRIPE_WEBHOOK_SECRET: 'whsec_abc',
      STRIPE_MEMBERSHIP_PRICE_ID: 'price_1abc',
    }),
  );
  assert.equal(stripe.getApiField('version'), '2026-12-16.endive');
  assert.equal(stripe.getMaxNetworkRetries(), 2);
  assert.equal(stripe.getApiField('timeout'), 20_000);
});

test('BIL-11 BIL-26 the services check deliveries with the configured webhook secret', async () => {
  const {
    createBillingServices,
    createStripeClient,
  } = require('@offscreen/billing');
  const config = {
    secretKey: 'sk_test_51abc',
    webhookSecret: 'whsec_configured',
    offer: { stripePriceId: 'price_x' },
  };
  const stripe = createStripeClient(config);
  const { stripeEvents } = createBillingServices({ db: {}, stripe, config });
  // A live-mode event: refused after its signature, before anything is stored.
  const body = JSON.stringify({ id: 'evt_1', livemode: true });
  const signature = stripe.webhooks.generateTestHeaderString({
    payload: body,
    secret: 'whsec_configured',
  });
  assert.deepEqual(await stripeEvents.receiveEvent(body, signature), {
    status: 'livemode_refused',
  });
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
