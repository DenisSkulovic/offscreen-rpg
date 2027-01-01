import { expect, test } from 'vitest';
import { billingViewSchema } from '../schemas/billing-view.schema.js';
import { accountView, isRecentlySynced } from './membership-view.rules.js';
import type { AccountFacts } from './membership-view.rules.js';

const NOW = new Date('2026-12-22T12:00:00Z');
const SYNCED_AT = new Date('2026-12-22T11:59:00Z');

function makeSubscription(
  changes: Partial<AccountFacts['subscriptions'][number]> = {},
): AccountFacts['subscriptions'][number] {
  return {
    stripeSubscriptionId: 'sub_1',
    userId: 'u_1',
    stripeCustomerId: 'cus_1',
    stripePriceId: 'price_1',
    offerId: 'membership-monthly',
    status: 'active',
    currentPeriodEnd: null,
    cancelAtPeriodEnd: false,
    endedAt: null,
    latestInvoiceId: null,
    livemode: false,
    syncTicket: 1n,
    syncedAt: SYNCED_AT,
    ...changes,
  };
}

/** What Billing holds for an account that never subscribed, with what the case changes. */
function makeFacts(changes: Partial<AccountFacts> = {}): AccountFacts {
  return {
    subscriptions: [],
    latestInvoice: undefined,
    checkout: undefined,
    hasCustomer: false,
    isMembershipEnding: false,
    ...changes,
  };
}

test.each([
  { ago: '9.999 seconds', syncedAt: '2026-12-22T11:59:50.001Z', recent: true },
  { ago: '10 seconds', syncedAt: '2026-12-22T11:59:50.000Z', recent: false },
])(
  'BIL-108 whether a Customer synced $ago ago is still fresh is $recent',
  ({ syncedAt, recent }) => {
    const moments = {
      syncedAt: new Date(syncedAt),
      checkoutOpenedAt: undefined,
    };

    const result = isRecentlySynced(moments, NOW);

    expect(result).toBe(recent);
  },
);

test('BIL-108 a Customer that was never synced is not fresh', () => {
  const result = isRecentlySynced(
    { syncedAt: undefined, checkoutOpenedAt: undefined },
    NOW,
  );

  expect(result).toBe(false);
});

test.each([
  { when: 'before', syncedAt: '2026-12-22T11:59:56.999Z', recent: false },
  { when: 'when', syncedAt: '2026-12-22T11:59:57.000Z', recent: true },
  { when: 'after', syncedAt: '2026-12-22T11:59:57.001Z', recent: true },
])(
  'BIL-109 whether a sync from $when the open checkout opened counts is $recent',
  ({ syncedAt, recent }) => {
    const moments = {
      syncedAt: new Date(syncedAt),
      checkoutOpenedAt: new Date('2026-12-22T11:59:57Z'),
    };

    const result = isRecentlySynced(moments, NOW);

    expect(result).toBe(recent);
  },
);

test('BIL-99 BIL-143 BIL-144 BIL-169 an account that never subscribed is shown without a subscription or an invoice', () => {
  const view = accountView(makeFacts(), NOW);

  expect(view).toStrictEqual({
    mode: 'test',
    membership: 'not_member',
    subscription: null,
    latestInvoice: null,
    checkoutInProgress: false,
    canSubscribe: true,
    canManage: false,
    membershipEnding: false,
    unconfirmed: false,
  });
});

test('BIL-99 BIL-105 BIL-143 BIL-144 the current subscription and its invoice are shown as projected, in the shape of the schema', () => {
  const facts = makeFacts({
    subscriptions: [
      makeSubscription({
        currentPeriodEnd: new Date('2026-12-22T13:00:00Z'),
        cancelAtPeriodEnd: true,
      }),
    ],
    latestInvoice: {
      stripeInvoiceId: 'in_1',
      stripeSubscriptionId: 'sub_1',
      userId: 'u_1',
      status: 'open',
      amountDue: 900,
      amountPaid: 0,
      currency: 'eur',
      livemode: false,
      syncTicket: 1n,
      syncedAt: SYNCED_AT,
    },
    hasCustomer: true,
  });

  const view = accountView(facts, NOW);

  expect(view).toStrictEqual({
    mode: 'test',
    membership: 'member',
    subscription: {
      status: 'active',
      offer: 'membership-monthly',
      currentPeriodEnd: '2026-12-22T13:00:00.000Z',
      cancelAtPeriodEnd: true,
      endedAt: null,
    },
    latestInvoice: {
      status: 'open',
      amountDue: 900,
      amountPaid: 0,
      currency: 'eur',
    },
    checkoutInProgress: false,
    canSubscribe: false,
    canManage: true,
    membershipEnding: false,
    unconfirmed: false,
  });
  expect(billingViewSchema.parse(view)).toStrictEqual(view);
});

test('BIL-99 BIL-105 an ended subscription of another Price shows when it ended and no offer', () => {
  const facts = makeFacts({
    subscriptions: [
      makeSubscription({
        status: 'canceled',
        offerId: null,
        endedAt: new Date('2026-12-22T11:00:00Z'),
      }),
    ],
  });

  const view = accountView(facts, NOW);

  expect(view.subscription).toStrictEqual({
    status: 'canceled',
    offer: null,
    currentPeriodEnd: null,
    cancelAtPeriodEnd: false,
    endedAt: '2026-12-22T11:00:00.000Z',
  });
  expect(billingViewSchema.parse(view)).toStrictEqual(view);
});

test.each([
  { status: 'active', membership: 'member' },
  { status: 'trialing', membership: 'member' },
  { status: 'past_due', membership: 'not_member' },
  { status: 'incomplete', membership: 'not_member' },
  { status: 'unpaid', membership: 'not_member' },
  { status: 'paused', membership: 'not_member' },
  { status: 'canceled', membership: 'not_member' },
  { status: 'incomplete_expired', membership: 'not_member' },
])(
  'BIL-22 an account whose subscription is $status is $membership',
  ({ status, membership }) => {
    const facts = makeFacts({ subscriptions: [makeSubscription({ status })] });

    const view = accountView(facts, NOW);

    expect(view.membership).toBe(membership);
  },
);

test('BIL-22 an active subscription of another product is no membership', () => {
  const facts = makeFacts({
    subscriptions: [makeSubscription({ offerId: null })],
  });

  const view = accountView(facts, NOW);

  expect(view.membership).toBe('not_member');
});

test('BIL-22 an active subscription of the offer makes a member, though another is current', () => {
  const facts = makeFacts({
    subscriptions: [
      makeSubscription({
        status: 'past_due',
        currentPeriodEnd: new Date('2027-01-01T00:00:00Z'),
      }),
      makeSubscription(),
    ],
  });

  const view = accountView(facts, NOW);

  expect(view.subscription?.status).toBe('past_due');
  expect(view.membership).toBe('member');
});

test.each([
  { status: 'canceled', canSubscribe: true },
  { status: 'incomplete_expired', canSubscribe: true },
  { status: 'active', canSubscribe: false },
  { status: 'trialing', canSubscribe: false },
  { status: 'past_due', canSubscribe: false },
  { status: 'incomplete', canSubscribe: false },
  { status: 'unpaid', canSubscribe: false },
  { status: 'paused', canSubscribe: false },
])(
  'BIL-103 whether an account whose subscription is $status may subscribe is $canSubscribe',
  ({ status, canSubscribe }) => {
    const facts = makeFacts({ subscriptions: [makeSubscription({ status })] });

    const view = accountView(facts, NOW);

    expect(view.canSubscribe).toBe(canSubscribe);
  },
);

test.each([{ hasCustomer: true }, { hasCustomer: false }])(
  'BIL-104 whether an account may manage its membership is $hasCustomer, as whether it has a Customer',
  ({ hasCustomer }) => {
    const view = accountView(makeFacts({ hasCustomer }), NOW);

    expect(view.canManage).toBe(hasCustomer);
  },
);

test.each([
  { state: 'pending', age: 1_499_999, expiresAt: null, inProgress: true },
  { state: 'pending', age: 1_500_000, expiresAt: null, inProgress: false },
  {
    state: 'open',
    age: 0,
    expiresAt: new Date('2026-12-22T12:00:00.001Z'),
    inProgress: true,
  },
  { state: 'open', age: 0, expiresAt: NOW, inProgress: false },
  { state: 'open', age: 0, expiresAt: null, inProgress: false },
] as const)(
  'BIL-102 whether a checkout $state for $age ms until $expiresAt is in progress is $inProgress',
  ({ state, age, expiresAt, inProgress }) => {
    const createdAt = new Date(NOW.getTime() - age);
    const facts = makeFacts({ checkout: { state, expiresAt, createdAt } });

    const view = accountView(facts, NOW);

    expect(view.checkoutInProgress).toBe(inProgress);
  },
);

test('BIL-102 no checkout is in progress for an account that may not subscribe', () => {
  const facts = makeFacts({
    checkout: { state: 'pending', expiresAt: null, createdAt: NOW },
    subscriptions: [makeSubscription()],
  });

  const view = accountView(facts, NOW);

  expect(view.checkoutInProgress).toBe(false);
});

test.each([
  {
    state: 'an active membership',
    changes: { subscriptions: [makeSubscription()], hasCustomer: true },
  },
  {
    state: 'an ended membership',
    changes: {
      subscriptions: [makeSubscription({ status: 'canceled' })],
      hasCustomer: true,
    },
  },
  {
    state: 'a checkout in progress',
    changes: {
      checkout: {
        state: 'open' as const,
        createdAt: NOW,
        expiresAt: new Date('2026-12-22T13:00:00Z'),
      },
    },
  },
  { state: 'nothing', changes: {} },
])(
  'BIL-103 BIL-104 BIL-231 an account with $state and an unfinished order may neither subscribe nor manage and has no checkout in progress',
  ({ changes }) => {
    const facts = makeFacts({ ...changes, isMembershipEnding: true });

    const view = accountView(facts, NOW);

    expect(view).toMatchObject({
      membershipEnding: true,
      canSubscribe: false,
      canManage: false,
      checkoutInProgress: false,
    });
  },
);
