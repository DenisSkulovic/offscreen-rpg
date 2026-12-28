import { expect, test } from 'vitest';
import { FakeStripe } from '../../test/fixtures/fake-stripe.js';
import { toInvoiceRow, toSubscriptionRow } from './projection.mapper.js';

const SYNCED_AT = new Date('2026-12-22T12:00:00Z');
const PROJECTED = { userId: 'user_1', ticket: 7n, syncedAt: SYNCED_AT };

/** `sub_1` and its open invoice `in_2` as the SDK reads them from the fake. */
async function readObjects() {
  const fake = new FakeStripe();
  const { id } = fake.subscription({
    customer: 'cus_1',
    priceId: 'price_1',
    status: 'active',
    invoiceStatus: 'open',
  });
  Object.assign(fake.invoices.get('in_2') ?? {}, {
    amount_due: 1250,
    amount_paid: 300,
    currency: 'jpy',
  });
  const stripe = fake.client();
  return {
    subscription: await stripe.subscriptions.retrieve(id),
    invoice: await stripe.invoices.retrieve('in_2'),
  };
}

test('BIL-16 BIL-145 a subscription row carries what Stripe says, its account, its Customer and the ticket of its read', async () => {
  const { subscription } = await readObjects();

  const row = toSubscriptionRow(subscription, PROJECTED, {
    priceId: 'price_1',
  });

  expect(row).toStrictEqual({
    stripePriceId: 'price_1',
    offerId: 'membership-monthly',
    status: 'active',
    currentPeriodEnd: new Date('2030-03-17T17:46:40Z'),
    cancelAtPeriodEnd: false,
    endedAt: null,
    latestInvoiceId: 'in_2',
    stripeSubscriptionId: 'sub_1',
    userId: 'user_1',
    stripeCustomerId: 'cus_1',
    syncTicket: 7n,
    syncedAt: SYNCED_AT,
  });
});

test('BIL-19 an invoice row carries its subscription, account, status, currency and amounts in the minor unit', async () => {
  const { invoice } = await readObjects();

  const row = toInvoiceRow(invoice, PROJECTED);

  expect(row).toStrictEqual({
    stripeInvoiceId: 'in_2',
    stripeSubscriptionId: 'sub_1',
    userId: 'user_1',
    status: 'open',
    amountDue: 1250,
    amountPaid: 300,
    currency: 'jpy',
    syncTicket: 7n,
    syncedAt: SYNCED_AT,
  });
});

test('BIL-19 an invoice without a subscription is kept with none', async () => {
  const { invoice } = await readObjects();

  const row = toInvoiceRow({ ...invoice, parent: null }, PROJECTED);

  expect(row.stripeSubscriptionId).toBeNull();
});
