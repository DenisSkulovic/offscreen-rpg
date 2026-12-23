import assert from 'node:assert/strict';
import { test } from 'node:test';
import { billingViewSchema } from './billing-view.schema.js';

const SUBSCRIPTION = {
  status: 'active',
  offer: 'membership-monthly',
  currentPeriodEnd: '2026-12-22T13:00:00.000Z',
  cancelAtPeriodEnd: false,
  endedAt: null,
};
const INVOICE = {
  status: 'paid',
  amountDue: 900,
  amountPaid: 900,
  currency: 'eur',
};
const VIEW = {
  mode: 'test',
  membership: 'member',
  subscription: SUBSCRIPTION,
  latestInvoice: INVOICE,
  checkoutInProgress: false,
  canSubscribe: false,
  canManage: true,
};
const accepts = (view: unknown) => billingViewSchema.safeParse(view).success;

test('BIL-21 the view is its stated fields, with no subscription or invoice when there is none', () => {
  assert.equal(accepts(VIEW), true);
  assert.equal(
    accepts({
      ...VIEW,
      membership: 'not_member',
      subscription: null,
      latestInvoice: null,
    }),
    true,
  );
});

test('BIL-21 a view of another mode, membership or offer, a partial amount or an extra field is refused', () => {
  for (const wrong of [
    { mode: 'live' },
    { membership: 'trialing' },
    { stripeCustomerId: 'cus_1' },
    { canManage: undefined },
    { subscription: { ...SUBSCRIPTION, offer: 'membership-yearly' } },
    { subscription: { ...SUBSCRIPTION, currentPeriodEnd: 'tomorrow' } },
    { subscription: { ...SUBSCRIPTION, stripeSubscriptionId: 'sub_1' } },
    { latestInvoice: { ...INVOICE, amountDue: 9.5 } },
    { latestInvoice: { ...INVOICE, amountPaid: 9.5 } },
    { latestInvoice: { ...INVOICE, id: 'in_1' } },
  ]) {
    assert.equal(accepts({ ...VIEW, ...wrong }), false, JSON.stringify(wrong));
  }
});
