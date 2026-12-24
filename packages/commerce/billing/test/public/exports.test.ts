import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import * as billing from '@offscreen/billing';
import * as tables from '@offscreen/billing/db';
import * as schemas from '@offscreen/billing/schemas';
import { scriptedDatabase } from '@offscreen/db/testing';
import { test } from 'vitest';
import { z } from 'zod';

// The built package, as a consumer resolves it.
const consumer = createRequire(__filename);
const manifest = z
  .looseObject({
    bin: z.unknown(),
    dependencies: z.record(z.string(), z.string()),
    devDependencies: z.record(z.string(), z.string()),
  })
  .parse(
    JSON.parse(readFileSync(resolve(__dirname, '../../package.json'), 'utf8')),
  );
/** The names an entry exports; Node adds the last two to a CommonJS module it imports. */
const exportsOf = (entry: object) =>
  Object.keys(entry)
    .filter((name) => name !== 'default' && name !== 'module.exports')
    .sort();
const { db } = scriptedDatabase([]);
const read = billing.readBillingConfig({
  STRIPE_SECRET_KEY: 'sk_test_51abc',
  STRIPE_WEBHOOK_SECRET: 'whsec_configured',
  STRIPE_MEMBERSHIP_PRICE_ID: 'price_1abc',
});
assert.ok(read);
const config = read;
const stripe = billing.createStripeClient(config);
const services = billing.createBillingServices({ db, stripe, config });

test('BIL-26 the root exposes exactly the Billing services', () => {
  assert.deepEqual(exportsOf(billing), [
    'createBillingServices',
    'createStripeClient',
    'readBillingConfig',
  ]);
});

test('BIL-26 the services are the checkout, Stripe events and the membership', () => {
  assert.deepEqual(Object.keys(services).sort(), [
    'checkout',
    'membership',
    'stripeEvents',
  ]);
});

test('BIL-27 the db entry exposes exactly the tables and the sync sequence', () => {
  assert.deepEqual(exportsOf(tables), [
    'billingCustomer',
    'billingEvent',
    'billingInvoice',
    'billingOperation',
    'billingSubscription',
    'billingSyncTicket',
  ]);
});

test('BIL-28 the schemas entry exposes exactly the view schema and imports only Zod', () => {
  assert.deepEqual(exportsOf(schemas), ['billingViewSchema']);
  const source = readFileSync(
    consumer.resolve('@offscreen/billing/schemas'),
    'utf8',
  );
  const imports = [...source.matchAll(/require\("([^"]+)"\)/g)].map(
    (m) => m[1],
  );
  assert.deepEqual(imports, ['zod']);
});

test('BIL-25 the reconcile command is the package bin', () => {
  assert.deepEqual(manifest.bin, {
    'storyhand-billing-reconcile': './dist/src/reconciling/reconcile.entry.js',
  });
});

test('BIL-2 the SDK client states its API version, retries and timeout', () => {
  assert.equal(stripe.getApiField('version'), '2026-12-16.endive');
  assert.equal(stripe.getMaxNetworkRetries(), 2);
  assert.equal(stripe.getApiField('timeout'), 20_000);
});

test('BIL-11 BIL-26 the services check deliveries with the configured webhook secret', async () => {
  // A live-mode event: refused after its signature, before anything is stored.
  const body = JSON.stringify({ id: 'evt_1', livemode: true });
  const signature = stripe.webhooks.generateTestHeaderString({
    payload: body,
    secret: 'whsec_configured',
  });
  assert.deepEqual(await services.stripeEvents.receiveEvent(body, signature), {
    status: 'livemode_refused',
  });
});

test('BIL-34 Billing depends on neither Usage nor Entitlements', () => {
  const names = Object.keys({
    ...manifest.dependencies,
    ...manifest.devDependencies,
  });
  assert.ok(!names.includes('@offscreen/usage'));
  assert.ok(!names.includes('@offscreen/entitlements'));
});
