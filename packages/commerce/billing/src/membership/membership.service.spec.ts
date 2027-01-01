import { expect, test, vi } from 'vitest';
import {
  CUSTOMER,
  inFlight,
  inMinutes,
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
import {
  makeDue,
  makeWork,
  NOTHING_DONE,
  sweep,
} from '../../test/fixtures/sweep-cases.js';
import {
  MEMBER_ROWS,
  MEMBER_VIEW,
  STORED_VIEWS,
  viewRows,
  RECENTLY,
  makeOpen,
  makeReads,
  syncedAt,
  refused,
  arrange,
  completedCheckout,
  unansweredSettling,
  SUBSCRIPTIONS,
  soldElsewhere,
} from '../../test/fixtures/membership-cases.js';
import { FIRST_PAYMENT_REFRESHES } from '../../test/fixtures/first-payment-cases.js';
import { MembershipService } from './membership.service.js';

const INSERT = /^insert into "billing_event".*on conflict do nothing/;
const UPDATED = 'customer.subscription.updated';

function setup(...facts: Parameters<typeof arrange>) {
  const { parts, ...seen } = arrange(...facts);
  return { membershipService: new MembershipService(...parts), ...seen };
}

test.each(STORED_VIEWS)(
  "BIL-21 BIL-98 BIL-169 BIL-231 the view is made of the account's own stored rows, without calling Stripe, an order unfinished: $ordered",
  async ({ ordered, expected }) => {
    const { membershipService, requests } = setup(viewRows(ordered));

    const view = await membershipService.readBilling(USER);

    expect(view).toStrictEqual(expected);
    expect(requests()).toStrictEqual([]);
  },
);

test.each(FIRST_PAYMENT_REFRESHES)(
  'BIL-107 BIL-111 BIL-112 BIL-169 BIL-190 BIL-191 without a Customer, $checkout',
  async ({ facts, failing, seen }) => {
    const { membershipService, requests, warnings } = setup(facts, failing);

    const view = await membershipService.refreshAccount(USER);

    const { unconfirmed } = view;
    expect(view).toMatchObject({ subscription: null, canManage: false });
    expect({ unconfirmed, asked: requests(), logged: warnings }).toStrictEqual(
      seen,
    );
  },
);

test.each([
  { checkout: 'no checkout', row: undefined },
  { checkout: 'a pending checkout', row: operationRow() },
])(
  'BIL-108 BIL-110 BIL-169 a Customer synced 3 seconds ago with $checkout is not read from Stripe',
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

test('BIL-23 BIL-169 each subscription Stripe lists is synced and the view returned, with nothing logged', async () => {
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
    row: operationRow(),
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
  'BIL-106 before the subscriptions, a checkout $checkout',
  async ({ row, state, asked }) => {
    const { membershipService, requests } = setup([
      ...makeReads(null, row),
      moves(state),
      ticket,
      synced,
      SUBSCRIPTIONS,
    ]);

    await membershipService.refreshAccount(USER);

    expect(requests()).toStrictEqual([...asked, 'GET /v1/subscriptions']);
  },
);

test('BIL-176 BIL-178 a settling without an answer is given up after 5 seconds, and the subscriptions are listed all the same', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  const { membershipService, requests } = setup(...unansweredSettling());
  const asked = 'GET /v1/checkout/sessions/cs_gone';

  const view = membershipService.refreshAccount(USER);
  view.catch(() => undefined);
  await vi.advanceTimersByTimeAsync(4999);
  const before = requests();
  await vi.advanceTimersByTimeAsync(1);

  expect(before).toStrictEqual([asked]);
  expect(requests()).toStrictEqual([asked, 'GET /v1/subscriptions']);
  await expect(view).resolves.toStrictEqual(MEMBER_VIEW);
});

test('BIL-111 BIL-112 when Stripe does not give the subscriptions, the stored view is returned as unconfirmed and the code logged', async () => {
  const { membershipService, warnings } = setup(
    [...makeReads(null), ticket, ...MEMBER_ROWS],
    ['/v1/subscriptions'],
  );

  const view = await membershipService.refreshAccount(USER);

  expect(view).toStrictEqual({ ...MEMBER_VIEW, unconfirmed: true });
  expect(warnings).toStrictEqual([refused('api_error')]);
});

test('BIL-106 BIL-111 BIL-169 a checkout that cannot be settled is logged, the subscriptions are synced and the view is not unconfirmed', async () => {
  const { membershipService, warnings } = setup(
    [...makeReads(null, makeOpen()), ticket, synced, ...MEMBER_ROWS],
    ['/v1/checkout/sessions'],
  );

  const view = await membershipService.refreshAccount(USER);

  expect(view).toStrictEqual(MEMBER_VIEW);
  expect(warnings).toStrictEqual([refused('retry_later')]);
});

test('BIL-106 BIL-111 BIL-169 a subscription that cannot be read as its checkout is settled is logged, and the subscriptions are synced all the same', async () => {
  const { membershipService, requests, warnings } = setup(
    ...completedCheckout(),
  );

  const view = await membershipService.refreshAccount(USER);

  expect(view).toMatchObject({ unconfirmed: false });
  expect(requests()).toStrictEqual([
    'GET /v1/checkout/sessions/cs_gone',
    'GET /v1/subscriptions/sub_1',
    'GET /v1/subscriptions',
  ]);
  expect(warnings).toStrictEqual([refused('api_error')]);
});

test('BIL-111 BIL-112 BIL-169 when the Price cannot be read, the view is unconfirmed and the code logged', async () => {
  const { membershipService, warnings } = setup(
    [...makeReads(null), ticket, owner(), ...MEMBER_ROWS],
    ['/v1/prices'],
    soldElsewhere(),
  );

  const view = await membershipService.refreshAccount(USER);

  expect(view).toStrictEqual({ ...MEMBER_VIEW, unconfirmed: true });
  expect(warnings).toStrictEqual([refused('api_error')]);
});

test('BIL-111 BIL-170 a Price that Stripe does not have is logged and thrown', async () => {
  const fake = soldElsewhere();
  fake.prices.set(PRICE, null);
  const { membershipService, warnings } = setup(
    [mapping(), syncedAt(null), inFlight(), ticket, owner()],
    [],
    fake,
  );

  const refreshed = membershipService.refreshAccount(USER);

  await expect(refreshed).rejects.toMatchObject({
    name: 'membership_price_missing',
  });
  expect(warnings).toStrictEqual([refused('membership_price_missing')]);
});

test('BIL-111 BIL-170 a failure of the database during a refresh is logged and thrown', async () => {
  const lost = new Error('connection lost');
  const { membershipService, warnings } = setup([
    mapping(),
    syncedAt(null),
    inFlight(),
    { ...ticket, answer: lost },
  ]);

  const refreshed = membershipService.refreshAccount(USER);

  await expect(refreshed).rejects.toMatchObject({ cause: lost });
  expect(warnings).toStrictEqual([refused('Error')]);
});

test('BIL-24 BIL-117 BIL-165 BIL-167 a sweep with nothing to do asks for what was not delivered and for the events, and reports', async () => {
  const fake = new FakeStripe();
  const { membershipService, requests } = setup([makeDue()], [], fake);

  const { last, reports } = await sweep(membershipService);

  expect(requests()).toStrictEqual(['GET /v1/events']);
  expect(fake.sent[0]).toStrictEqual({
    delivery_success: 'false',
    limit: '100',
  });
  expect(reports).toStrictEqual([
    NOTHING_DONE,
    { ...NOTHING_DONE, sweep: 'complete' },
  ]);
  expect(last).toStrictEqual(reports.at(-1));
});

test('BIL-160 BIL-114 a sweep reads every page, then processes what is stored', async () => {
  const fake = new FakeStripe();
  fake.undeliveredMany(101, UPDATED, { id: 'sub_gone' });
  const { membershipService } = setup(
    [
      { statement: INSERT, answer: [], times: 101 },
      makeDue('evt_1'),
      ...makeWork('evt_1', 'gone'),
    ],
    [],
    fake,
  );

  const { last, reports } = await sweep(membershipService);

  expect(reports).toHaveLength(4);
  expect(last).toStrictEqual({
    ...NOTHING_DONE,
    listed: 101,
    due: 1,
    taken: 1,
    sweep: 'complete',
  });
});

test('BIL-162 2 minutes after its start a sweep asks for no further page and reports the listing as cut off', async () => {
  const fake = new FakeStripe();
  fake.undeliveredMany(201, 'customer.created', { id: 'cus_1' });
  const { membershipService, requests } = setup([makeDue()], [], fake, 60_000);

  const { last, reports } = await sweep(membershipService);

  expect(requests()).toStrictEqual(['GET /v1/events', 'GET /v1/events']);
  expect(reports[2]).toMatchObject({ listing: 'cut_off', sweep: 'running' });
  expect(last).toMatchObject({
    listed: 200,
    listing: 'cut_off',
    sweep: 'complete',
  });
});

test('BIL-163 3 minutes after its start a sweep starts no further event', async () => {
  const { membershipService, requests } = setup(
    [
      makeDue('evt_1', 'evt_2', 'evt_3'),
      ...makeWork('evt_1', 'gone'),
      ...makeWork('evt_2', 'gone'),
    ],
    [],
    new FakeStripe(),
    60_000,
  );

  const { last } = await sweep(membershipService);

  expect(requests()).toHaveLength(3);
  expect(last).toMatchObject({ due: 3, taken: 2, sweep: 'cut_off' });
});

test('BIL-164 when Stripe does not give the list, the sweep reports the code and goes on with the stored events', async () => {
  const { membershipService } = setup(
    [makeDue('evt_1'), ...makeWork('evt_1', 'gone')],
    ['/v1/events'],
  );

  const { last, reports } = await sweep(membershipService);

  expect(reports[0]).toMatchObject({ listing: 'failed', sweep: 'running' });
  expect(last).toMatchObject({
    listing: 'failed',
    taken: 1,
    failures: { api_error: 1 },
    sweep: 'complete',
  });
});

test('BIL-117 BIL-118 BIL-119 BIL-121 a sweep goes on past an event that failed, and counts each code', async () => {
  const { membershipService } = setup(
    [
      makeDue('evt_1', 'evt_2', 'evt_3'),
      ...makeWork('evt_1', 'retry'),
      ...makeWork('evt_2', 'failed', 900),
      ...makeWork('evt_3', 'gone'),
      { statement: /^update "billing_event" set .*"last_error"/, times: 2 },
    ],
    ['/v1/subscriptions/', '/v1/subscriptions/'],
  );

  const { last } = await sweep(membershipService);

  expect(last).toMatchObject({
    due: 3,
    taken: 3,
    failures: { api_error: 1, event_given_up: 1 },
  });
});

test('BIL-165 a sweep reports when the listing ends, after each event and at its end', async () => {
  const claim = /^update "billing_event" set "claimed_at" = now\(\)/;
  const skipped = { statement: claim, answer: [], times: 2 };
  const { membershipService } = setup([makeDue('evt_1', 'evt_2'), skipped]);

  const { reports } = await sweep(membershipService);

  expect(reports.map(({ taken, sweep }) => [taken, sweep])).toStrictEqual([
    [0, 'running'],
    [1, 'running'],
    [2, 'running'],
    [2, 'complete'],
  ]);
});
