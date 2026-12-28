import type { ExpectedStatement } from '@offscreen/db/testing';
import { expect, test, vi } from 'vitest';
import {
  billing,
  CUSTOMER,
  makeClaim,
  makeDelivery,
  makeFinish,
  makeInsert,
  signBody,
  SIGNED_AT,
  moves,
  owner,
  PRICE,
  projected,
  projectedInvoice,
  ticket,
  USER,
} from '../../test/fixtures/facts.js';
import { FakeStripe } from '../../test/fixtures/fake-stripe.js';
import { EventRepository } from './event.repository.js';
import { StripeEventService } from './stripe-event.service.js';

const ACCEPTED = { kind: 'accepted', eventId: 'evt_1', duplicate: false };
const INVALID = { kind: 'refused', code: 'invalid_signature' };
const IGNORED = { kind: 'processed', outcome: 'ignored' };
const FAILED = { kind: 'processed', outcome: 'failed' };
const SYNCED = { kind: 'processed', outcome: 'synced' };

const SESSION_OPERATION = {
  statement: /^select "id" from "billing_operation"/,
  answer: [{ id: 'op' }],
};

/** The fake with the subscription `sub_1` of our Customer and its invoice `in_2`. */
function makeStripe(status = 'active'): FakeStripe {
  const fake = new FakeStripe();
  fake.subscription({ customer: CUSTOMER, priceId: PRICE, status });
  return fake;
}

function setup(
  facts: readonly ExpectedStatement[] = [],
  fake = new FakeStripe(),
  now = SIGNED_AT,
) {
  vi.spyOn(Date, 'now').mockReturnValue(now * 1000);
  const { db, client, projection, checkout, statements } = billing(facts, fake);
  return {
    stripeEventService: new StripeEventService(
      db,
      new EventRepository(),
      client,
      projection,
      checkout,
    ),
    statements,
    fake,
  };
}

const { body: BODY, signature: SIGNATURE } = makeDelivery();

test.each([
  { fault: 'missing', body: BODY, signature: undefined },
  {
    fault: 'made with another secret',
    body: BODY,
    signature: signBody(BODY, 'whsec_other'),
  },
  { fault: 'of other bytes', body: `${BODY} `, signature: SIGNATURE },
])(
  'BIL-11 BIL-78 a delivery whose signature is $fault is refused and nothing is written',
  async ({ body, signature }) => {
    const { stripeEventService, statements } = setup();

    const result = await stripeEventService.receiveEvent(body, signature);

    expect(result).toStrictEqual(INVALID);
    expect(statements).toStrictEqual([]);
  },
);

test.each([
  { seconds: 300, facts: [makeInsert()], answer: ACCEPTED },
  { seconds: 301, facts: [], answer: INVALID },
])(
  'BIL-77 BIL-78 a signature of $seconds seconds ago is answered $answer.kind',
  async ({ seconds, facts, answer }) => {
    const now = SIGNED_AT + seconds;
    const { stripeEventService } = setup(facts, undefined, now);

    const result = await stripeEventService.receiveEvent(BODY, SIGNATURE);

    expect(result).toStrictEqual(answer);
  },
);

test('BIL-11 a signed body that is not an event is an error, not a refused signature', async () => {
  const { stripeEventService } = setup();

  const receiving = stripeEventService.receiveEvent(
    'not json',
    signBody('not json'),
  );

  await expect(receiving).rejects.toThrow(SyntaxError);
});

test('BIL-12 a live-mode event is refused and nothing is written', async () => {
  const { body, signature } = makeDelivery({ livemode: true });
  const { stripeEventService, statements } = setup();

  const result = await stripeEventService.receiveEvent(body, signature);

  expect(result).toStrictEqual({ kind: 'refused', code: 'livemode_refused' });
  expect(statements).toStrictEqual([]);
});

test('BIL-31 BIL-79 BIL-147 an event is stored as its id, type, object id and creation time, without its payload', async () => {
  const { stripeEventService, statements } = setup([makeInsert()]);

  await stripeEventService.receiveEvent(BODY, SIGNATURE);

  expect(statements.map(({ values }) => values)).toStrictEqual([
    [
      'evt_1',
      'customer.subscription.updated',
      'sub_1',
      '2027-01-15T07:43:20.000Z',
    ],
  ]);
});

test('BIL-80 an event delivered again is accepted as a duplicate', async () => {
  const { stripeEventService, statements } = setup([makeInsert([])]);

  const result = await stripeEventService.receiveEvent(BODY, SIGNATURE);

  expect(result).toStrictEqual({ ...ACCEPTED, duplicate: true });
  expect(statements).toHaveLength(1);
});

test('BIL-13 an event that could not be stored is not accepted', async () => {
  const lost = new Error('connection lost');
  const { stripeEventService } = setup([makeInsert(lost)]);

  const receiving = stripeEventService.receiveEvent(BODY, SIGNATURE);

  await expect(receiving).rejects.toHaveProperty('cause', lost);
});

test('BIL-83 an event that cannot be claimed is skipped and changes nothing', async () => {
  const { stripeEventService, statements, fake } = setup([
    { ...makeClaim(), answer: [] },
  ]);

  const result = await stripeEventService.processEvent('evt_1');

  expect(result).toStrictEqual({ kind: 'skipped' });
  expect(statements).toHaveLength(1);
  expect(fake.requests).toStrictEqual([]);
});

test('BIL-89 an event claimed a 901st time has failed and is not attempted', async () => {
  const { stripeEventService, fake } = setup([
    makeClaim({ attempts: 901 }),
    makeFinish('failed'),
  ]);

  const result = await stripeEventService.processEvent('evt_1');

  expect(result).toStrictEqual(FAILED);
  expect(fake.requests).toStrictEqual([]);
});

test.each([
  { event: 'of another type', row: { type: 'customer.created' } },
  { event: 'without an object id', row: { objectId: null } },
])(
  'BIL-90 BIL-139 an event $event is marked processed as ignored',
  async ({ row }) => {
    const { stripeEventService, fake } = setup([
      makeClaim(row),
      makeFinish('ignored'),
    ]);

    const result = await stripeEventService.processEvent('evt_1');

    expect(result).toStrictEqual(IGNORED);
    expect(fake.requests).toStrictEqual([]);
  },
);

test('BIL-84 an event whose object Stripe no longer has is marked processed as gone', async () => {
  const { stripeEventService } = setup([
    makeClaim(),
    ticket,
    makeFinish('gone'),
  ]);

  const result = await stripeEventService.processEvent('evt_1');

  expect(result).toStrictEqual({ kind: 'processed', outcome: 'gone' });
});

test.each([{ attempts: 1 }, { attempts: 899 }])(
  'BIL-86 BIL-87 a failure on attempt $attempts records its code and leaves the event unprocessed',
  async ({ attempts }) => {
    const fake = new FakeStripe();
    fake.fail('/v1/subscriptions/', 'server_error');
    const { stripeEventService, statements } = setup(
      [
        makeClaim({ attempts }),
        ticket,
        { statement: /^update "billing_event" set .*"last_error" = \$2 where/ },
      ],
      fake,
    );

    const result = await stripeEventService.processEvent('evt_1');

    expect(result).toStrictEqual({ kind: 'failed', code: 'api_error' });
    expect(statements.at(-1)?.values).toStrictEqual([
      null,
      'api_error',
      'evt_1',
    ]);
  },
);

test('BIL-88 BIL-153 a failure on the 900th attempt marks the event processed as failed', async () => {
  const fake = new FakeStripe();
  fake.fail('/v1/subscriptions/', 'server_error');
  const { stripeEventService } = setup(
    [
      makeClaim({ attempts: 900 }),
      ticket,
      {
        statement:
          /^update "billing_event" set .*"processed_at" = now\(\), "outcome"/,
        values: ['api_error', 'failed'],
      },
    ],
    fake,
  );

  const result = await stripeEventService.processEvent('evt_1');

  expect(result).toStrictEqual(FAILED);
});

test("BIL-20 BIL-82 BIL-91 BIL-173 a completed session's subscription is synced, and then its operation succeeds", async () => {
  const fake = makeStripe();
  const session = { id: 'cs_1', livemode: false, subscription: 'sub_1' };
  fake.sessions.set('cs_1', { ...session, status: 'complete' });
  const { stripeEventService } = setup(
    [
      makeClaim({ type: 'checkout.session.completed', objectId: 'cs_1' }),
      SESSION_OPERATION,
      ticket,
      { ...owner(), times: 2 },
      projected('sub_1', USER),
      projectedInvoice(USER),
      moves('succeeded', 'op'),
      makeFinish('synced'),
    ],
    fake,
  );

  const result = await stripeEventService.processEvent('evt_1');

  expect(result).toStrictEqual(SYNCED);
});

test("BIL-92 an expired session's operation expires", async () => {
  const fake = new FakeStripe();
  const session = { id: 'cs_1', livemode: false, subscription: null };
  fake.sessions.set('cs_1', { ...session, status: 'expired' });
  const { stripeEventService } = setup(
    [
      makeClaim({ type: 'checkout.session.expired', objectId: 'cs_1' }),
      SESSION_OPERATION,
      moves('expired', 'op'),
      makeFinish('synced'),
    ],
    fake,
  );

  const result = await stripeEventService.processEvent('evt_1');

  expect(result).toStrictEqual(SYNCED);
});

test.each([
  {
    row: { type: 'customer.subscription.updated', objectId: 'sub_1' },
    writes: [projected('sub_1', 'past_due'), projectedInvoice('in_2')],
    path: '/v1/subscriptions/sub_1',
  },
  {
    row: { type: 'invoice.paid', objectId: 'in_2' },
    writes: [
      { ...ticket },
      { ...owner() },
      projectedInvoice('in_2', 'paid'),
      projected('sub_1', 'past_due'),
      projectedInvoice('in_2'),
    ],
    path: '/v1/invoices/in_2',
  },
])(
  'BIL-81 BIL-82 $row.type applies what Stripe holds now and marks the event with its outcome',
  async ({ row, writes, path }) => {
    const { stripeEventService, fake } = setup(
      [
        makeClaim(row),
        ticket,
        { ...owner(), times: 2 },
        ...writes,
        makeFinish('synced'),
      ],
      makeStripe('past_due'),
    );

    const result = await stripeEventService.processEvent('evt_1');

    expect(result).toStrictEqual(SYNCED);
    expect(fake.requests[0]?.path).toBe(path);
  },
);

test('BIL-167 the unprocessed events are asked for up to the limit', async () => {
  const { stripeEventService } = setup([
    {
      statement: /^select "stripe_event_id" from "billing_event" where/,
      values: [3],
      answer: [{ stripe_event_id: 'evt_1' }],
    },
  ]);

  const events = await stripeEventService.listUnprocessed(3);

  expect(events).toStrictEqual([{ id: 'evt_1' }]);
});

test('BIL-160 BIL-161 of a page of undelivered events, those of an applied type are stored, and the stored ones counted as old', async () => {
  const fake = new FakeStripe();
  fake.undelivered('invoice.paid', { id: 'in_1' }, 'evt_old');
  fake.undelivered('customer.created', { id: 'cus_1' }, 'evt_other');
  fake.undelivered('checkout.session.completed', { id: 'cs_1' }, 'evt_new');
  const { stripeEventService, statements } = setup(
    [makeInsert(), makeInsert([])],
    fake,
  );

  const page = await stripeEventService.storeUndelivered(undefined);

  expect(page).toStrictEqual({ listed: 3, stored: 1, next: undefined });
  expect(statements.map(({ values }) => values[0])).toStrictEqual([
    'evt_new',
    'evt_old',
  ]);
});

test('BIL-160 a page that has more names the event the next one starts after', async () => {
  const fake = new FakeStripe();
  fake.undeliveredMany(101, 'customer.created', { id: 'cus_1' });
  const { stripeEventService } = setup([], fake);

  const first = await stripeEventService.storeUndelivered(undefined);
  const second = await stripeEventService.storeUndelivered(first.next);

  expect(first).toStrictEqual({ listed: 100, stored: 0, next: 'evt_1' });
  expect(second).toStrictEqual({ listed: 1, stored: 0, next: undefined });
});
