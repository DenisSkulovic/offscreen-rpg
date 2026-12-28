import { expect, test } from 'vitest';
import {
  currentSubscription,
  hasEnded,
  projectionOwner,
  subscriptionFacts,
} from './projection.rules.js';

const PERIOD_END = 1_900_000_000;

/** A subscription as Stripe answers, of the Price `price_1`. */
function makeSubscription(
  changes: Partial<Parameters<typeof subscriptionFacts>[0]> = {},
): Parameters<typeof subscriptionFacts>[0] {
  return {
    status: 'active',
    cancel_at_period_end: false,
    cancel_at: null,
    ended_at: null,
    latest_invoice: null,
    items: {
      data: [
        {
          price: { id: 'price_1', product: 'prod_1' },
          current_period_end: PERIOD_END,
        },
      ],
    },
    ...changes,
  };
}

/** A stored subscription, by the days that decide which one is current. */
function makeStored({
  status = 'active',
  periodEnd,
  endedAt,
}: {
  readonly status?: string;
  readonly periodEnd?: string;
  readonly endedAt?: string;
}) {
  return {
    status,
    currentPeriodEnd: periodEnd === undefined ? null : new Date(periodEnd),
    endedAt: endedAt === undefined ? null : new Date(endedAt),
  };
}

test.each([
  { named: 'its account', metadata: { storyhand_user_id: 'u_1' } },
  { named: 'no account', metadata: {} },
  { named: 'nothing at all', metadata: null },
])(
  "BIL-17 an object naming $named is projected for its Customer's account",
  ({ metadata }) => {
    const projected = projectionOwner({ livemode: false, metadata }, 'u_1');

    expect(projected).toStrictEqual({ userId: 'u_1' });
  },
);

test('BIL-17 an object of an unmapped Customer is not projected, whomever it names', () => {
  const projected = projectionOwner(
    { livemode: false, metadata: { storyhand_user_id: 'u_1' } },
    undefined,
  );

  expect(projected).toStrictEqual({ outcome: 'unmapped_customer' });
});

test("BIL-95 an object naming another account than its Customer's is not projected", () => {
  const projected = projectionOwner(
    { livemode: false, metadata: { storyhand_user_id: 'u_2' } },
    'u_1',
  );

  expect(projected).toStrictEqual({ outcome: 'owner_mismatch' });
});

test('BIL-96 a live-mode object is not projected', () => {
  const projected = projectionOwner(
    { livemode: true, metadata: { storyhand_user_id: 'u_1' } },
    'u_1',
  );

  expect(projected).toStrictEqual({ outcome: 'livemode_refused' });
});

test('BIL-16 BIL-145 a subscription is kept as Stripe says it is', () => {
  const subscription = makeSubscription({
    status: 'canceled',
    cancel_at_period_end: true,
    ended_at: 1_800_000_000,
    latest_invoice: 'in_1',
  });

  const facts = subscriptionFacts(subscription, { priceId: 'price_1' });

  expect(facts).toStrictEqual({
    stripePriceId: 'price_1',
    offerId: 'membership-monthly',
    status: 'canceled',
    currentPeriodEnd: new Date('2030-03-17T17:46:40Z'),
    cancelAtPeriodEnd: true,
    endedAt: new Date('2027-01-15T08:00:00Z'),
    latestInvoiceId: 'in_1',
  });
});

test('BIL-16 what a subscription does not have is kept as none', () => {
  const subscription = makeSubscription({
    status: 'incomplete',
    items: { data: [] },
  });

  const facts = subscriptionFacts(subscription, { priceId: 'price_1' });

  expect(facts).toStrictEqual({
    stripePriceId: null,
    offerId: null,
    status: 'incomplete',
    currentPeriodEnd: null,
    cancelAtPeriodEnd: false,
    endedAt: null,
    latestInvoiceId: null,
  });
});

test.each([
  {
    sells: 'its Price',
    offer: { priceId: 'price_1' },
    offerId: 'membership-monthly',
  },
  {
    sells: 'a newer Price of its product',
    offer: { priceId: 'price_2', productId: 'prod_1' },
    offerId: 'membership-monthly',
  },
  {
    sells: 'a Price of another product',
    offer: { priceId: 'price_2', productId: 'prod_2' },
    offerId: null,
  },
])(
  'BIL-93 a subscription of price_1 has the offer $offerId when the offer sells $sells',
  ({ offer, offerId }) => {
    const facts = subscriptionFacts(makeSubscription(), offer);

    expect(facts.offerId).toBe(offerId);
  },
);

test.each([
  { says: 'cancel_at_period_end', atEnd: true, cancelAt: null, ends: true },
  { says: "the period's end", atEnd: false, cancelAt: PERIOD_END, ends: true },
  {
    says: 'a second before',
    atEnd: false,
    cancelAt: 1_899_999_999,
    ends: true,
  },
  {
    says: 'a second after',
    atEnd: false,
    cancelAt: 1_900_000_001,
    ends: false,
  },
  { says: 'no cancellation', atEnd: false, cancelAt: null, ends: false },
])(
  'BIL-94 whether a subscription ends with its period is $ends when Stripe gives $says',
  ({ atEnd, cancelAt, ends }) => {
    const subscription = makeSubscription({
      cancel_at_period_end: atEnd,
      cancel_at: cancelAt,
    });

    const facts = subscriptionFacts(subscription, { priceId: 'price_1' });

    expect(facts.cancelAtPeriodEnd).toBe(ends);
  },
);

test.each([
  { status: 'canceled', ended: true },
  { status: 'incomplete_expired', ended: true },
  { status: 'active', ended: false },
  { status: 'trialing', ended: false },
  { status: 'incomplete', ended: false },
  { status: 'past_due', ended: false },
  { status: 'unpaid', ended: false },
  { status: 'paused', ended: false },
])(
  'BIL-56 whether a subscription that is $status has ended is $ended',
  ({ status, ended }) => {
    const result = hasEnded({ status });

    expect(result).toBe(ended);
  },
);

test('BIL-100 a subscription that has not ended is current before one that has, though that renews later', () => {
  const ended = makeStored({
    status: 'canceled',
    endedAt: '2026-12-01',
    periodEnd: '2027-03-01',
  });
  const unended = makeStored({ status: 'past_due', periodEnd: '2027-01-01' });

  const chosen = [
    currentSubscription([ended, unended]),
    currentSubscription([unended, ended]),
  ];

  expect(chosen).toStrictEqual([unended, unended]);
});

test('BIL-100 of several that have not ended the one with the latest period end is current', () => {
  const sooner = makeStored({ periodEnd: '2027-01-01' });
  const later = makeStored({ periodEnd: '2027-02-01' });

  const chosen = [
    currentSubscription([sooner, later]),
    currentSubscription([later, sooner]),
  ];

  expect(chosen).toStrictEqual([later, later]);
});

test('BIL-101 when all have ended the one that ended last is current, in whatever order they come', () => {
  const first = makeStored({
    status: 'incomplete_expired',
    endedAt: '2026-06-01',
    periodEnd: '2027-06-01',
  });
  const last = makeStored({ status: 'canceled', endedAt: '2026-12-01' });
  const unknown = makeStored({ status: 'canceled' });

  const chosen = [
    currentSubscription([unknown, first, last]),
    currentSubscription([last, first, unknown]),
  ];

  expect(chosen).toStrictEqual([last, last]);
});

test('BIL-99 an account without subscriptions has no current one', () => {
  const none: readonly ReturnType<typeof makeStored>[] = [];

  const chosen = currentSubscription(none);

  expect(chosen).toBeUndefined();
});
