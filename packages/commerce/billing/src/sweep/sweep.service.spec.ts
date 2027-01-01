import { expect, test } from 'vitest';
import {
  attempted,
  dueOrders,
  finished,
  inFlight,
  mapping,
  orderCount,
  USER,
} from '../../test/fixtures/facts.js';
import { FakeStripe } from '../../test/fixtures/fake-stripe.js';
import { arrange } from '../../test/fixtures/membership-cases.js';
import {
  makeDue,
  makeWork,
  NOTHING_DONE,
  sweep,
} from '../../test/fixtures/sweep-cases.js';
import { SweepService } from './sweep.service.js';

const INSERT = /^insert into "billing_event".*on conflict do nothing/;
const UPDATED = 'customer.subscription.updated';

function setup(...facts: Parameters<typeof arrange>) {
  const { sweepParts, ...seen } = arrange(...facts);
  return { sweepService: new SweepService(...sweepParts), ...seen };
}

/** An order of an account with nothing but a Customer: one request to Stripe. */
const ORDER = [
  attempted,
  { ...inFlight() },
  { statement: /^select .* from "billing_subscription" where/ },
  mapping(),
  finished,
];

test('BIL-24 BIL-117 BIL-165 BIL-167 a sweep with nothing to do asks for what was not delivered and for the events, and reports', async () => {
  const fake = new FakeStripe();
  const { sweepService, requests } = setup([makeDue()], [], fake);

  const { last, reports } = await sweep(sweepService);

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
  const { sweepService } = setup(
    [
      { statement: INSERT, answer: [], times: 101 },
      makeDue('evt_1'),
      ...makeWork('evt_1', 'gone'),
    ],
    [],
    fake,
  );

  const { last, reports } = await sweep(sweepService);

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
  const { sweepService, requests } = setup([makeDue()], [], fake, 60_000);

  const { last, reports } = await sweep(sweepService);

  expect(requests()).toStrictEqual(['GET /v1/events', 'GET /v1/events']);
  expect(reports[2]).toMatchObject({ listing: 'cut_off', sweep: 'running' });
  expect(last).toMatchObject({
    listed: 200,
    listing: 'cut_off',
    sweep: 'complete',
  });
});

test('BIL-163 3 minutes after its start a sweep starts no further event', async () => {
  const { sweepService, requests } = setup(
    [
      makeDue('evt_1', 'evt_2', 'evt_3'),
      ...makeWork('evt_1', 'gone'),
      ...makeWork('evt_2', 'gone'),
    ],
    [],
    new FakeStripe(),
    60_000,
  );

  const { last } = await sweep(sweepService);

  expect(requests()).toHaveLength(3);
  expect(last).toMatchObject({ due: 3, taken: 2, sweep: 'cut_off' });
});

test('BIL-164 when Stripe does not give the list, the sweep reports the code and goes on with the stored events', async () => {
  const { sweepService } = setup(
    [makeDue('evt_1'), ...makeWork('evt_1', 'gone')],
    ['/v1/events'],
  );

  const { last, reports } = await sweep(sweepService);

  expect(reports[0]).toMatchObject({ listing: 'failed', sweep: 'running' });
  expect(last).toMatchObject({
    listing: 'failed',
    taken: 1,
    failures: { api_error: 1 },
    sweep: 'complete',
  });
});

test('BIL-117 BIL-118 BIL-119 BIL-121 a sweep goes on past an event that failed, and counts each code', async () => {
  const { sweepService } = setup(
    [
      makeDue('evt_1', 'evt_2', 'evt_3'),
      ...makeWork('evt_1', 'retry'),
      ...makeWork('evt_2', 'failed', 900),
      ...makeWork('evt_3', 'gone'),
      { statement: /^update "billing_event" set .*"last_error"/, times: 2 },
    ],
    ['/v1/subscriptions/', '/v1/subscriptions/'],
  );

  const { last } = await sweep(sweepService);

  expect(last).toMatchObject({
    due: 3,
    taken: 3,
    failures: { api_error: 1, event_given_up: 1 },
  });
});

test('BIL-165 a sweep reports when the listing ends, after each event and at its end', async () => {
  const claim = /^update "billing_event" set "claimed_at" = now\(\)/;
  const skipped = { statement: claim, answer: [], times: 2 };
  const { sweepService } = setup([makeDue('evt_1', 'evt_2'), skipped]);

  const { reports } = await sweep(sweepService);

  expect(reports.map(({ taken, sweep }) => [taken, sweep])).toStrictEqual([
    [0, 'running'],
    [1, 'running'],
    [2, 'running'],
    [2, 'complete'],
  ]);
});

test('BIL-224 BIL-228 a sweep carries out the orders before it asks for a message, and reports what it took', async () => {
  const { sweepService, requests } = setup([
    dueOrders(USER),
    ...ORDER,
    { ...orderCount(), times: 2 },
    makeDue(),
  ]);

  const { reports } = await sweep(sweepService);

  expect(requests()).toStrictEqual(['GET /v1/subscriptions', 'GET /v1/events']);
  expect(reports[0]).toMatchObject({
    listed: 0,
    orders: { taken: 1, unfinished: 0, failures: {} },
  });
});

test('BIL-225 1 minute after its start a sweep starts no further order', async () => {
  const { sweepService } = setup(
    [
      dueOrders(USER, 'user_2'),
      ...ORDER,
      { ...orderCount(1), times: 2 },
      makeDue(),
    ],
    [],
    new FakeStripe(),
    60_000,
  );

  const { last } = await sweep(sweepService);

  expect(last.orders).toStrictEqual({
    taken: 1,
    unfinished: 1,
    failures: {},
  });
});

test('BIL-229 an order unfinished for more than an hour is a failure of the sweep', async () => {
  const { sweepService } = setup([orderCount(2, 1), makeDue()]);

  const { last } = await sweep(sweepService);

  expect(last).toMatchObject({
    orders: { taken: 0, unfinished: 2 },
    failures: { membership_not_ended: 1 },
  });
});

test('BIL-230 a sweep asks for at most 1000 orders', async () => {
  const { sweepService } = setup([
    { ...dueOrders(), values: [1000] },
    makeDue(),
  ]);

  const { last } = await sweep(sweepService);

  expect(last.orders.taken).toBe(0);
});
