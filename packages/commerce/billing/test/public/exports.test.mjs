import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);

test('BIL-26 the root exposes exactly the Billing operations', () => {
  assert.deepEqual(Object.keys(require('@offscreen/billing')).sort(), [
    'createStripeClient',
    'openPortal',
    'processEvent',
    'readBilling',
    'readBillingConfig',
    'receiveEvent',
    'refreshAccount',
    'startCheckout',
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
    'storyhand-billing-reconcile': './dist/src/reconcile-command.js',
  });
});
