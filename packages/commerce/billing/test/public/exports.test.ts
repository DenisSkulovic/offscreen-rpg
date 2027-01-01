import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import * as root from '@offscreen/billing';
import type { BillingServices } from '@offscreen/billing';
import * as tables from '@offscreen/billing/db';
import * as schemas from '@offscreen/billing/schemas';
import { scriptedDatabase } from '@offscreen/db/testing';
import { expect, test } from 'vitest';
import { z } from 'zod';
import { must } from '../fixtures/must.js';

/** Every method an application may call: the compiler refuses one too many and one too few. */
const METHODS: {
  readonly [S in keyof BillingServices]: Readonly<
    Record<keyof BillingServices[S], 'function'>
  >;
} = {
  checkout: { startCheckout: 'function', openPortal: 'function' },
  stripeEvents: { receiveEvent: 'function' },
  membership: { readBilling: 'function', refreshAccount: 'function' },
};

// The built package, as a consumer resolves it.
const CONSUMER = createRequire(import.meta.url);

function readManifest() {
  const text = readFileSync(
    resolve(import.meta.dirname, '../../package.json'),
    'utf8',
  );
  return z
    .looseObject({
      bin: z.record(z.string(), z.string()),
      exports: z.record(z.string(), z.unknown()),
      dependencies: z.record(z.string(), z.string()),
      devDependencies: z.record(z.string(), z.string()),
    })
    .parse(JSON.parse(text));
}

function setup() {
  const config = must(
    root.findBillingConfig({
      STRIPE_SECRET_KEY: 'sk_test_51abc',
      STRIPE_WEBHOOK_SECRET: 'whsec_configured',
      STRIPE_MEMBERSHIP_PRICE_ID: 'price_1abc',
    }),
  );
  const stripe = root.createStripeClient(config);
  const { db } = scriptedDatabase([]);
  return { db, stripe, config, logger: undefined };
}

test('BIL-26 the root exports at runtime exactly its seven functions', () => {
  const names = Object.keys(root).sort();

  expect(names).toStrictEqual([
    'createBillingEventDispatcher',
    'createBillingEventHandler',
    'createBillingServices',
    'createMembershipEnding',
    'createStripeClient',
    'findBillingConfig',
    'findRepairConfig',
  ]);
});

test('BIL-208 the ending of a membership is made without a Stripe client or a billing setting', () => {
  const ending = root.createMembershipEnding();

  expect(typeof ending.endMembership).toBe('function');
});

test('BIL-202 the event handler finds the id of a message and settles it', () => {
  const handler = root.createBillingEventHandler(setup());

  expect(handler.findEventId(Buffer.from('{"eventId":"evt_1"}'))).toBe('evt_1');
  expect(typeof handler.settleEvent).toBe('function');
});

test('BIL-27 the db entry exports at runtime exactly the tables and the sync sequence', () => {
  const names = Object.keys(tables).sort();

  expect(names).toStrictEqual([
    'billingCustomer',
    'billingEvent',
    'billingInvoice',
    'billingMembershipEnding',
    'billingOperation',
    'billingSubscription',
    'billingSyncTicket',
  ]);
});

test('BIL-28 the schemas entry exports at runtime exactly the view schema', () => {
  const names = Object.keys(schemas);

  expect(names).toStrictEqual(['billingViewSchema']);
});

test('BIL-127 the schemas entry imports only Zod', () => {
  const source = readFileSync(
    CONSUMER.resolve('@offscreen/billing/schemas'),
    'utf8',
  );

  const imports = [
    ...source.matchAll(/\b(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g),
  ].map(([, name]) => name);

  expect(imports).toStrictEqual(['zod']);
});

test('BIL-125 the services are the checkout, Stripe events and the membership, with their methods', () => {
  const services = root.createBillingServices(setup());

  expect(Object.keys(services).sort()).toStrictEqual([
    'checkout',
    'membership',
    'stripeEvents',
  ]);
  expect({
    checkout: {
      startCheckout: typeof services.checkout.startCheckout,
      openPortal: typeof services.checkout.openPortal,
    },
    stripeEvents: {
      receiveEvent: typeof services.stripeEvents.receiveEvent,
    },
    membership: {
      readBilling: typeof services.membership.readBilling,
      refreshAccount: typeof services.membership.refreshAccount,
    },
  }).toStrictEqual(METHODS);
});

test('BIL-126 the reconcile command is the one bin, and no entry offers the sweep', () => {
  const manifest = readManifest();

  expect(manifest.bin).toStrictEqual({
    'storyhand-billing-reconcile': './dist/src/reconcile.entry.js',
  });
  expect(Object.keys(manifest.exports)).toStrictEqual([
    '.',
    './db',
    './schemas',
  ]);
});

test('BIL-2 the SDK client states its API version', () => {
  const { stripe } = setup();

  expect(stripe.getApiField('version')).toBe('2026-12-16.endive');
});

test('BIL-41 the SDK client retries a request at most twice', () => {
  const { stripe } = setup();

  expect(stripe.getMaxNetworkRetries()).toBe(2);
});

test('BIL-42 the SDK client waits at most 20 seconds for an answer', () => {
  const { stripe } = setup();

  expect(stripe.getApiField('timeout')).toBe(20_000);
});

test('BIL-11 the services verify a delivery with the configured webhook secret', async () => {
  // A live-mode event: refused after its signature, before anything is stored.
  const body = JSON.stringify({ id: 'evt_1', livemode: true });
  const supplies = setup();
  const signature = supplies.stripe.webhooks.generateTestHeaderString({
    payload: body,
    secret: 'whsec_configured',
  });
  const { stripeEvents } = root.createBillingServices(supplies);

  const result = await stripeEvents.receiveEvent(body, signature);

  expect(result).toStrictEqual({ kind: 'refused', code: 'livemode_refused' });
});

test('BIL-130 Billing depends on neither Usage nor Entitlements', () => {
  const { dependencies, devDependencies } = readManifest();

  const names = Object.keys({ ...dependencies, ...devDependencies });

  expect(names).toContain('@offscreen/pricing');
  expect(names).not.toContain('@offscreen/usage');
  expect(names).not.toContain('@offscreen/entitlements');
});
