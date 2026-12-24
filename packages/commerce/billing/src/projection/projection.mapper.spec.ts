import assert from 'node:assert/strict';
import { afterAll, beforeAll, test, vi } from 'vitest';
import { FakeStripe } from '../../test/fixtures/fake-stripe.js';
import { toInvoiceRow, toSubscriptionRow } from './projection.mapper.js';

const NOW = Date.parse('2026-12-22T12:00:00Z');
beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
});
afterAll(() => {
  vi.useRealTimers();
});

/** A subscription and its invoice as the SDK reads them from the fake. */
async function read(invoiceStatus: string) {
  const fake = new FakeStripe();
  const { id, latest_invoice } = fake.subscription({
    customer: 'cus_1',
    priceId: 'price_1',
    status: 'active',
    invoiceStatus,
  });
  const invoice = fake.invoices.get(latest_invoice ?? '');
  Object.assign(invoice ?? {}, {
    amount_due: 1250,
    amount_paid: 300,
    currency: 'jpy',
  });
  const stripe = fake.client();
  return {
    subscription: await stripe.subscriptions.retrieve(id),
    invoice: await stripe.invoices.retrieve(latest_invoice ?? ''),
  };
}
const projected = { userId: 'user_1', ticket: 7n };

test('BIL-18 a subscription row carries its account, Customer and the ticket of its read', async () => {
  const { subscription } = await read('open');
  assert.deepEqual(toSubscriptionRow(subscription, projected, 'price_1'), {
    stripePriceId: 'price_1',
    offerId: 'membership-monthly',
    status: 'active',
    currentPeriodEnd: new Date(1_900_000_000_000),
    cancelAtPeriodEnd: false,
    endedAt: null,
    latestInvoiceId: subscription.latest_invoice,
    stripeSubscriptionId: subscription.id,
    userId: 'user_1',
    stripeCustomerId: 'cus_1',
    syncTicket: 7n,
    syncedAt: new Date(NOW),
  });
});

test('BIL-19 an invoice row carries its subscription, account, status, amounts and currency', async () => {
  const { subscription, invoice } = await read('open');
  assert.deepEqual(toInvoiceRow(invoice, projected), {
    stripeInvoiceId: invoice.id,
    stripeSubscriptionId: subscription.id,
    userId: 'user_1',
    status: 'open',
    amountDue: 1250,
    amountPaid: 300,
    currency: 'jpy',
    syncTicket: 7n,
    syncedAt: new Date(NOW),
  });
  assert.equal(
    toInvoiceRow({ ...invoice, parent: null }, projected).stripeSubscriptionId,
    null,
  );
});
