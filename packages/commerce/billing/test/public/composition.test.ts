import { findMembershipOffer } from '@offscreen/pricing';
import { expect, test } from 'vitest';
import { createBillingParts } from '../../src/billing.module.js';
import {
  billing,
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

test('BIL-51 the configured Price is the one a checkout sells', async () => {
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
  const offer = must(
    findMembershipOffer({ STRIPE_MEMBERSHIP_PRICE_ID: 'price_configured' }),
  );
  const { checkout } = createBillingParts({
    db,
    stripe,
    config: { secretKey: 'sk_test_fake', webhookSecret: SECRET, offer },
    logger: undefined,
  });

  await checkout.startCheckout({ userId: USER, returnUrl: RETURN_URL });

  const insert = statements.find(({ text }) => text.startsWith('insert into'));
  expect(insert?.values.map(String).join(' ')).toContain(
    '"line_items":[{"price":"price_configured","quantity":1}]',
  );
});
