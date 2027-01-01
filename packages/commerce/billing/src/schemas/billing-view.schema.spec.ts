import { expect, test } from 'vitest';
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
  membershipEnding: false,
  unconfirmed: false,
};

test.each([
  { account: 'a member', view: VIEW },
  {
    account: 'an account without a subscription or an invoice',
    view: {
      ...VIEW,
      membership: 'not_member',
      subscription: null,
      latestInvoice: null,
    },
  },
])('BIL-105 the view of $account is read unchanged', ({ view }) => {
  const read = billingViewSchema.parse(view);

  expect(read).toStrictEqual(view);
});

test.each([
  { fault: 'another mode', path: 'mode', wrong: { mode: 'live' } },
  {
    fault: 'no word on an order to end it',
    path: 'membershipEnding',
    wrong: { membershipEnding: undefined },
  },
  {
    fault: 'an unknown membership',
    path: 'membership',
    wrong: { membership: 'trialing' },
  },
  {
    fault: 'a Stripe id',
    path: '',
    wrong: { stripeCustomerId: 'cus_1' },
  },
  {
    fault: 'a missing field',
    path: 'canManage',
    wrong: { canManage: undefined },
  },
  {
    fault: 'no word on whether it is unconfirmed',
    path: 'unconfirmed',
    wrong: { unconfirmed: undefined },
  },
  {
    fault: 'another offer',
    path: 'subscription.offer',
    wrong: { subscription: { ...SUBSCRIPTION, offer: 'membership-yearly' } },
  },
  {
    fault: 'a period end that is no time',
    path: 'subscription.currentPeriodEnd',
    wrong: { subscription: { ...SUBSCRIPTION, currentPeriodEnd: 'tomorrow' } },
  },
  {
    fault: 'an end that is no time',
    path: 'subscription.endedAt',
    wrong: { subscription: { ...SUBSCRIPTION, endedAt: 'yesterday' } },
  },
  {
    fault: "a subscription's Stripe id",
    path: 'subscription',
    wrong: { subscription: { ...SUBSCRIPTION, stripeSubscriptionId: 'sub_1' } },
  },
  {
    fault: 'a part of a minor unit due',
    path: 'latestInvoice.amountDue',
    wrong: { latestInvoice: { ...INVOICE, amountDue: 9.5 } },
  },
  {
    fault: 'a part of a minor unit paid',
    path: 'latestInvoice.amountPaid',
    wrong: { latestInvoice: { ...INVOICE, amountPaid: 9.5 } },
  },
  {
    fault: "an invoice's Stripe id",
    path: 'latestInvoice',
    wrong: { latestInvoice: { ...INVOICE, id: 'in_1' } },
  },
])('BIL-105 a view with $fault does not match', ({ wrong, path }) => {
  const { error } = billingViewSchema.safeParse({ ...VIEW, ...wrong });

  expect(error?.issues.map((issue) => issue.path.join('.'))).toStrictEqual([
    path,
  ]);
});
