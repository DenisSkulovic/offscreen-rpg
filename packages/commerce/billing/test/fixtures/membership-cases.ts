// An account with one active subscription: what a refresh reads of it and what it sees.
import type { ExpectedStatement } from '@offscreen/db/testing';
import { MembershipCancellationService } from '../../src/ending/membership-cancellation.service.js';
import { EndingRepository } from '../../src/ending/ending.repository.js';
import { EventRepository } from '../../src/events/event.repository.js';
import { StripeEventService } from '../../src/events/stripe-event.service.js';
import {
  AT,
  billing,
  CUSTOMER,
  ending,
  inFlight,
  mapping,
  operationRow,
  PRICE,
  synced,
  ticket,
  USER,
} from './facts.js';
import { FakeStripe } from './fake-stripe.js';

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
  membershipEnding: false,
  unconfirmed: false,
};

/** What a member reads, and what the same rows read as once the membership is ordered to end. */
export const STORED_VIEWS = [
  { ordered: false, expected: MEMBER_VIEW },
  {
    ordered: true,
    expected: { ...MEMBER_VIEW, canManage: false, membershipEnding: true },
  },
];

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

/** What a read of the view finds for a member, with or without an unfinished order. */
export function viewRows(ordered: boolean): readonly ExpectedStatement[] {
  return [
    ...MEMBER_ROWS,
    { ...inFlight(), values: [USER, 'checkout'] },
    { ...mapping(), values: [USER] },
    ending(ordered),
  ];
}

/** When the Customer was last synced. */
export function syncedAt(at: string | null): ExpectedStatement {
  return {
    statement: /^select "synced_at" from "billing_customer" where/,
    answer: [{ synced_at: at }],
  };
}

/** The checkout operation of a session that was read. */
export const found = {
  statement: /^select "id" from "billing_operation" where/,
  answer: [{ id: '00000000-0000-4000-8000-000000000001' }],
};

/** What a refresh logs of a failure. */
export function refused(code: string): unknown {
  return [{ code }, 'membership not refreshed from stripe'];
}

/** A subscription at another Price makes the sync read the product of the offer's Price. */
export function soldElsewhere() {
  const fake = new FakeStripe();
  const priceId = 'price_earlier';
  fake.subscription({ customer: CUSTOMER, priceId, status: 'active' });
  return fake;
}

/** A checkout whose session Stripe no longer has. */
export function makeOpen(values: Parameters<typeof operationRow>[0] = {}) {
  const stripeObjectId = 'cs_gone';
  return operationRow({ state: 'open', stripeObjectId, ...values });
}

/** What a refresh and its view read: the Customer, its last sync, and the checkout before and after. */
export function makeReads(
  at: string | null,
  checkout?: Parameters<typeof inFlight>[0],
): readonly ExpectedStatement[] {
  return [
    { ...mapping(), times: 2 },
    syncedAt(at),
    { ...inFlight(checkout), times: 2 },
  ];
}

/** The service over scripted facts and a Stripe whose next request to each `failing` path fails. */
export function arrange(
  facts: readonly ExpectedStatement[] = [],
  failing: readonly string[] = [],
  fake = new FakeStripe(),
  /** How much later the clock is after each request to Stripe. */
  msPerRequest = 0,
) {
  const parts = billing(facts, fake);
  const { db, client, projection, checkout, statements } = parts;
  const repository = new EventRepository();
  const warnings: unknown[] = [];
  for (const path of failing) {
    fake.fail(path, 'server_error');
  }
  const service = new StripeEventService(
    db,
    repository,
    client,
    projection,
    checkout,
  );
  const clockNow = () =>
    new Date(AT.getTime() + fake.requests.length * msPerRequest);
  const cancellation = new MembershipCancellationService(
    db,
    new EndingRepository(),
    checkout,
    projection,
    client,
  );
  return {
    /** What `SweepService` is built of. */
    sweepParts: [service, cancellation, clockNow] as const,
    /** What `MembershipService` is built of. */
    parts: [
      projection,
      checkout,
      clockNow,
      { warn: (...entry: readonly unknown[]) => void warnings.push(entry) },
      client,
    ] as const,
    statements,
    warnings,
    requests: () =>
      fake.requests.map(({ method, path }) => `${method} ${path}`),
  };
}

/** A checkout that has just completed, and a Stripe that does not give its subscription. */
export function completedCheckout(): Parameters<typeof arrange> {
  const fake = new FakeStripe();
  fake.sessions.set('cs_gone', { status: 'complete', subscription: 'sub_1' });
  return [
    [
      { ...mapping(), times: 2 },
      syncedAt(null),
      inFlight(makeOpen()),
      inFlight(),
      { ...ticket, times: 2 },
      synced,
      found,
      SUBSCRIPTIONS,
    ],
    ['/v1/subscriptions/'],
    fake,
  ];
}

/** A checkout in flight whose session Stripe never answers for, in an account that is a member. */
export function unansweredSettling(): Parameters<typeof arrange> {
  const fake = new FakeStripe();
  fake.hold('/v1/checkout/sessions');
  const reads = makeReads(null, makeOpen());
  return [[...reads, ticket, synced, ...MEMBER_ROWS], [], fake];
}
