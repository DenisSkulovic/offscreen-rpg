import type { ExpectedStatement } from '@offscreen/db/testing';
import { expect, test } from 'vitest';
import {
  billing,
  CUSTOMER,
  eventRow,
  inFlight,
  inMinutes,
  keepsPending,
  mapping,
  moves,
  operationRow,
  owner,
  PRICE,
  projected,
  projectedInvoice,
  synced,
  ticket,
  USER,
} from '../../test/fixtures/facts.js';
import { FakeStripe } from '../../test/fixtures/fake-stripe.js';
import { EventRepository } from '../events/event.repository.js';
import { StripeEventService } from '../events/stripe-event.service.js';
import { MembershipService } from './membership.service.js';

const NOW = new Date('2026-12-22T12:00:00Z');
const RECENTLY = '2026-12-22T11:59:57.000Z';
const NOTHING_TAKEN = { taken: 0, failures: [] };
const ONE_TAKEN = { taken: 1, failures: [] };
const NOTHING_DUE = {
  operations: NOTHING_TAKEN,
  events: NOTHING_TAKEN,
  checkouts: NOTHING_TAKEN,
  customers: NOTHING_TAKEN,
};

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
const MEMBER_VIEW = {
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
};

const SUBSCRIPTIONS = {
  statement: /^select .* from "billing_subscription" where/,
  values: [USER],
};
const MEMBER_ROWS = [
  { ...SUBSCRIPTIONS, answer: [SUBSCRIPTION_ROW] },
  {
    statement: /^select .* from "billing_invoice" where/,
    values: ['in_2', USER],
  },
];

const PENDING =
  /^select .* from "billing_operation" where "billing_operation"."state" = \$1 order by/;
const UNPROCESSED = /^select "stripe_event_id" from "billing_event" where/;
const EXPIRED =
  /^select .* from "billing_operation" where \(.*"expires_at" < now\(\)/;
const LEAST_SYNCED =
  /^select "stripe_customer_id" from "billing_customer" order by/;

type Rows = NonNullable<ReturnType<typeof inFlight>['answer']>;

/** A checkout whose session Stripe no longer has. */
function makeOpen(values: Parameters<typeof operationRow>[1] = {}) {
  const stripeObjectId = 'cs_gone';
  return operationRow('checkout', { state: 'open', stripeObjectId, ...values });
}

/** What a refresh and its view read: the Customer, its last sync, and the checkout before and after. */
function makeReads(
  syncedAt: string | null,
  checkout?: Parameters<typeof inFlight>[0],
): readonly ExpectedStatement[] {
  return [
    { ...mapping(), times: 2 },
    {
      statement: /^select "synced_at" from "billing_customer" where/,
      answer: [{ synced_at: syncedAt }],
    },
    { ...inFlight(checkout), times: 2 },
  ];
}

/** The four lists a sweep asks for, each up to `limit`, with what is due. */
function makeDue(
  due: Partial<Record<keyof typeof NOTHING_DUE, Rows>> = {},
  limit = 25,
): readonly ExpectedStatement[] {
  return [
    makeList(PENDING, ['pending', limit], due.operations),
    makeList(UNPROCESSED, [limit], due.events),
    makeList(EXPIRED, ['checkout', 'open', limit], due.checkouts),
    makeList(LEAST_SYNCED, [limit], due.customers),
  ];
}

function makeList(
  statement: RegExp,
  values: readonly unknown[],
  answer: Rows = [],
): ExpectedStatement {
  return { statement, values, answer };
}

/** The service over scripted facts and a Stripe whose next request to each `failing` path fails. */
function setup(
  facts: readonly ExpectedStatement[] = [],
  failing: readonly string[] = [],
  fake = new FakeStripe(),
) {
  const parts = billing(facts, fake);
  const { db, records, client, projection, checkout, statements } = parts;
  const repository = new EventRepository();
  const warnings: unknown[] = [];
  for (const path of failing) {
    fake.fail(path, 'server_error');
  }
  return {
    membershipService: new MembershipService(
      db,
      records,
      projection,
      checkout,
      new StripeEventService(db, repository, client, projection, checkout),
      () => NOW,
      { warn: (...entry: readonly unknown[]) => void warnings.push(entry) },
    ),
    statements,
    warnings,
    requests: () =>
      fake.requests.map(({ method, path }) => `${method} ${path}`),
  };
}

test("BIL-21 BIL-98 the view is made of the account's own stored rows, without calling Stripe", async () => {
  const { membershipService, requests } = setup([
    ...MEMBER_ROWS,
    { ...inFlight(), values: [USER, 'checkout'] },
    { ...mapping(), values: [USER] },
  ]);

  const view = await membershipService.readBilling(USER);

  expect(view).toStrictEqual(MEMBER_VIEW);
  expect(requests()).toStrictEqual([]);
});

test('BIL-107 an account without a Customer is shown without calling Stripe', async () => {
  const { membershipService, requests } = setup([
    { ...mapping(null), times: 2 },
    SUBSCRIPTIONS,
    inFlight(),
  ]);

  const view = await membershipService.refreshAccount(USER);

  expect(view).toMatchObject({ subscription: null, canManage: false });
  expect(requests()).toStrictEqual([]);
});

test.each([
  { checkout: 'no checkout', row: undefined },
  { checkout: 'a pending checkout', row: operationRow('checkout') },
])(
  'BIL-108 BIL-110 a Customer synced 3 seconds ago with $checkout is not read from Stripe',
  async ({ row }) => {
    const { membershipService, requests } = setup([
      ...makeReads(RECENTLY, row),
      ...MEMBER_ROWS,
    ]);

    const view = await membershipService.refreshAccount(USER);

    expect(view).toStrictEqual(MEMBER_VIEW);
    expect(requests()).toStrictEqual([]);
  },
);

test('BIL-109 a Customer synced 3 seconds ago is read again when its checkout opened after that', async () => {
  const updatedAt = '2026-12-22T11:59:58.000Z';
  const expiresAt = inMinutes(60);
  const { membershipService, requests } = setup([
    ...makeReads(RECENTLY, makeOpen({ updatedAt, expiresAt })),
    ticket,
    synced,
    SUBSCRIPTIONS,
  ]);

  await membershipService.refreshAccount(USER);

  expect(requests()).toStrictEqual(['GET /v1/subscriptions']);
});

test('BIL-23 each subscription Stripe lists is synced and the view returned, with nothing logged', async () => {
  const fake = new FakeStripe();
  const input = { customer: CUSTOMER, priceId: PRICE };
  fake.subscription({ ...input, status: 'active' });
  fake.subscription({ ...input, status: 'canceled' });
  const { membershipService, requests, warnings } = setup(
    [
      ...makeReads(null),
      ticket,
      { ...owner(), times: 4 },
      projected('sub_1', 'active'),
      projected('sub_3', 'canceled'),
      { ...projectedInvoice(), times: 2 },
      synced,
      ...MEMBER_ROWS,
    ],
    [],
    fake,
  );

  const view = await membershipService.refreshAccount(USER);

  expect(view).toStrictEqual(MEMBER_VIEW);
  expect(requests()).toStrictEqual(['GET /v1/subscriptions']);
  expect(warnings).toStrictEqual([]);
});

test.each([
  {
    checkout: 'pending is sent again',
    row: operationRow('checkout'),
    state: 'open',
    asked: ['POST /v1/checkout/sessions'],
  },
  {
    checkout: 'past its expiry is read from Stripe',
    row: makeOpen({ expiresAt: inMinutes(-1) }),
    state: 'expired',
    asked: ['GET /v1/checkout/sessions/cs_gone'],
  },
])(
  'BIL-106 after the subscriptions, a checkout $checkout',
  async ({ row, state, asked }) => {
    const { membershipService, requests } = setup([
      ...makeReads(null, row),
      ticket,
      synced,
      moves(state),
      SUBSCRIPTIONS,
    ]);

    await membershipService.refreshAccount(USER);

    expect(requests()).toStrictEqual(['GET /v1/subscriptions', ...asked]);
  },
);

test.each([
  { path: '/v1/subscriptions', row: undefined, facts: [], code: 'api_error' },
  {
    path: '/v1/checkout/sessions',
    row: makeOpen(),
    facts: [synced],
    code: 'retry_later',
  },
])(
  'BIL-111 BIL-112 when Stripe fails at $path, $code is logged and the stored view returned',
  async ({ path, row, facts, code }) => {
    const { membershipService, warnings } = setup(
      [...makeReads(null, row), ticket, ...facts, ...MEMBER_ROWS],
      [path],
    );

    const view = await membershipService.refreshAccount(USER);

    expect(view).toStrictEqual(MEMBER_VIEW);
    expect(warnings).toStrictEqual([
      [{ code }, 'membership not refreshed from stripe'],
    ]);
  },
);

test.each([{ limit: 0 }, { limit: 501 }, { limit: 1.5 }])(
  'BIL-132 a sweep of $limit is a RangeError before any work',
  async ({ limit }) => {
    const { membershipService, statements } = setup();

    const sweeping = membershipService.reconcileBilling(limit);

    await expect(sweeping).rejects.toThrow(RangeError);
    expect(statements).toStrictEqual([]);
  },
);

test.each([
  { asked: undefined, limit: 25 },
  { asked: 1, limit: 1 },
  { asked: 500, limit: 500 },
])(
  'BIL-24 BIL-35 BIL-131 a sweep of $asked asks for up to $limit of each kind',
  async ({ asked, limit }) => {
    const { membershipService } = setup(makeDue({}, limit));

    const report = await membershipService.reconcileBilling(asked);

    expect(report).toStrictEqual(NOTHING_DUE);
  },
);

test.each([
  {
    due: { operations: [operationRow('checkout')] },
    state: 'open',
    asked: 'POST /v1/checkout/sessions',
    taken: { operations: ONE_TAKEN },
  },
  {
    due: { checkouts: [makeOpen()] },
    state: 'expired',
    asked: 'GET /v1/checkout/sessions/cs_gone',
    taken: { checkouts: ONE_TAKEN },
  },
])(
  'BIL-113 BIL-115 a sweep settles a due checkout by $asked, and it is $state',
  async ({ due, state, asked, taken }) => {
    const facts = [...makeDue(due), moves(state)];
    const { membershipService, requests } = setup(facts);

    const report = await membershipService.reconcileBilling();

    expect(report).toStrictEqual({ ...NOTHING_DUE, ...taken });
    expect(requests()).toStrictEqual([asked]);
  },
);

test('BIL-114 BIL-116 BIL-117 BIL-118 BIL-119 BIL-121 a sweep works through every operation, event and Customer, and reports the code of each that failed', async () => {
  const abandoned = operationRow('checkout', { age: 26 });
  const { membershipService } = setup(
    [
      ...makeDue({
        operations: [operationRow('customer'), abandoned],
        events: [{ stripe_event_id: 'evt_1' }],
        customers: [{ id: 'cus_1' }, { id: 'cus_2' }],
      }),
      keepsPending('api_error'),
      moves('abandoned'),
      {
        statement: /^update "billing_event" set "claimed_at" = now\(\)/,
        values: ['evt_1'],
        answer: [eventRow({ attempts: 10 })],
      },
      {
        statement: /^update "billing_event" set .*"last_error".*"outcome"/,
        values: ['api_error', 'failed'],
      },
      { ...ticket, times: 3 },
      { ...synced, values: ['cus_2'] },
    ],
    ['/v1/customers', '/v1/subscriptions/', '/v1/subscriptions'],
  );

  const report = await membershipService.reconcileBilling();

  expect(report).toStrictEqual({
    ...NOTHING_DUE,
    operations: { taken: 2, failures: ['retry_later'] },
    events: { taken: 1, failures: ['event_given_up'] },
    customers: { taken: 2, failures: ['api_error'] },
  });
});
