// An account with one active subscription: what a refresh reads of it and what it sees.
import { CUSTOMER, PRICE, USER } from './facts.js';

export const RECENTLY = '2026-12-22T11:59:57.000Z';
/** Our account's active subscription `sub_1`, whose invoice `in_2` is not projected yet. */
const SUBSCRIPTION_ROW = {
  stripe_subscription_id: 'sub_1',
  user_id: USER,
  stripe_customer_id: CUSTOMER,
  stripe_price_id: PRICE,
  offer_id: 'membership-monthly',
  status: 'active',
  current_period_end: null,
  cancel_at_period_end: false,
  ended_at: null,
  latest_invoice_id: 'in_2',
  livemode: false,
  sync_ticket: '1',
  synced_at: RECENTLY,
};
export const MEMBER_VIEW = {
  mode: 'test',
  membership: 'member',
  subscription: {
    status: 'active',
    offer: 'membership-monthly',
    currentPeriodEnd: null,
    cancelAtPeriodEnd: false,
    endedAt: null,
  },
  latestInvoice: null,
  checkoutInProgress: false,
  canSubscribe: false,
  canManage: true,
  unconfirmed: false,
};

export const SUBSCRIPTIONS = {
  statement: /^select .* from "billing_subscription" where/,
  values: [USER],
};
export const MEMBER_ROWS = [
  { ...SUBSCRIPTIONS, answer: [SUBSCRIPTION_ROW] },
  {
    statement: /^select .* from "billing_invoice" where/,
    values: ['in_2', USER],
  },
];
