import assert from 'node:assert/strict';
import { test } from 'vitest';
import { readMembershipOffer } from '@offscreen/pricing';
import { createBillingParts } from '../../src/billing.module.js';
import {
  billing,
  CUSTOMER,
  inFlight,
  lock,
  mapping,
  moves,
  operationRow,
  RETURN_URL,
  SECRET,
  stored,
  synced,
  ticket,
  unended,
  USER,
} from '../fixtures/facts.js';
import { must } from '../fixtures/must.js';

test('BIL-5 BIL-16 the configured Price is the one a checkout sells', async () => {
  const { db, stripe, statements } = billing([
    mapping(),
    { ...unended(), times: 2 },
    { ...inFlight(), times: 2 },
    ticket,
    synced,
    lock,
    stored(operationRow('checkout')),
    moves('open', 'cs_test_1'),
  ]);
  const { checkout } = createBillingParts({
    db,
    stripe,
    config: {
      secretKey: 'sk_test_fake',
      webhookSecret: SECRET,
      offer: must(
        readMembershipOffer({ STRIPE_MEMBERSHIP_PRICE_ID: 'price_configured' }),
      ),
    },
  });
  await checkout.startCheckout({ userId: USER, returnUrl: RETURN_URL });
  const insert = must(
    statements.find(({ text }) => text.startsWith('insert into')),
  );
  const request = must(
    insert.values.find((v) => String(v).startsWith('{"checkout"')),
  );
  assert.partialDeepStrictEqual(JSON.parse(String(request)), {
    checkout: {
      customer: CUSTOMER,
      line_items: [{ price: 'price_configured', quantity: 1 }],
    },
  });
});
