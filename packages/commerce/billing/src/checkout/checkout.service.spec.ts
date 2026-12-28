import type { ExpectedStatement } from '@offscreen/db/testing';
import { expect, test, vi } from 'vitest';
import * as given from '../../test/fixtures/checkout-cases.js';
import {
  AT,
  billing,
  clock,
  keepsPending,
  makeOperation,
  mapping,
  moves,
  PRICE,
  ticket,
  unended,
  USER,
} from '../../test/fixtures/facts.js';
import { FakeStripe } from '../../test/fixtures/fake-stripe.js';
import { CheckoutService } from './checkout.service.js';

const { ANSWER, CALL, HOUR_MS, INPUT, MINUTE_MS } = given;

/** Every write is scripted, so a case with none shows that nothing was written. */
function setup(script: readonly ExpectedStatement[], fake = new FakeStripe()) {
  vi.useFakeTimers({ toFake: ['Date'], now: AT });
  const { db, statements, client, records, projection } = billing(script, fake);
  const { logger, warnings } = given.makeLogger();
  const service = new CheckoutService(
    db,
    records,
    client,
    projection,
    PRICE,
    clock,
    logger,
  );
  return { checkoutService: service, fake, statements, warnings };
}

/** Starts a checkout: what the account is answered, then each request that Stripe got. */
async function start(...input: Parameters<typeof setup>) {
  const { checkoutService, fake } = setup(...input);
  const answer = await checkoutService.startCheckout(INPUT);
  return [answer, ...fake.requests];
}

test.each([
  { when: 'before', script: [mapping('cus_9')], requests: [] },
  { when: 'in the lock', script: given.makeLocked('cus_9'), requests: [] },
  {
    when: 'by a faster resume',
    script: given.makeMappedByAnother('cus_9'),
    requests: [CALL.customer],
  },
])(
  'BIL-3 an account whose Customer was mapped $when keeps that one',
  async ({ script, requests }) => {
    const { checkoutService, fake } = setup(script);

    const answer = await checkoutService.ensureCustomer(USER);

    expect(answer).toStrictEqual({ kind: 'customer', customerId: 'cus_9' });
    expect(fake.requests).toStrictEqual(requests);
  },
);

test('BIL-44 BIL-45 BIL-150 a new Customer carries only the user id, and its operation is stored with the key and that request', async () => {
  const { checkoutService, fake, statements } = setup(given.CREATING);

  const answer = await checkoutService.ensureCustomer(USER);

  expect(answer).toStrictEqual(ANSWER.ownCustomer);
  expect(fake.requests).toStrictEqual([CALL.customer]);
  expect(fake.sent).toStrictEqual([given.OWNED]);
  expect(given.toInserted(statements)).toStrictEqual(given.INSERTED.customer);
});

test.each([
  { create: 'Customer', script: given.CREATING.slice(0, 4), requests: [] },
  {
    create: 'session',
    script: given.NEW_CHECKOUT.slice(0, -1),
    requests: [CALL.listSubscriptions],
  },
])(
  'BIL-45 BIL-55 a $create whose operation was not committed is not sent',
  async ({ script, requests }) => {
    const { checkoutService, fake } = setup([...script, given.LOST_COMMIT]);

    const answer = checkoutService.startCheckout(INPUT);

    await expect(answer).rejects.toHaveProperty('cause.message', 'lost');
    expect(fake.requests).toStrictEqual(requests);
  },
);

test('BIL-4 BIL-8 BIL-60 a Customer whose answer was lost is asked for again with the same key and request, and made once', async () => {
  const fake = given.makeFailing(CALL.customer, 'drop_after_effect');
  const reads = given.makeResuming({ ageMs: 23 * HOUR_MS - 1 });
  const lost = setup([...reads, keepsPending(null)], fake);
  const again = setup([...reads, ...given.RECORDING], fake);

  const first = await lost.checkoutService.startCheckout(INPUT);
  const second = await again.checkoutService.ensureCustomer(USER);

  expect(first).toStrictEqual(ANSWER.retryLater);
  expect(second).toStrictEqual(ANSWER.ownCustomer);
  expect(fake.requests).toStrictEqual([CALL.customer, CALL.customer]);
  expect(fake.sent).toStrictEqual([given.OWNED, given.OWNED]);
  expect(fake.customers.size).toBe(1);
});

test.each([
  { ageMs: 23 * HOUR_MS, errorCode: null },
  { ageMs: 0, errorCode: 'api_error' },
])(
  'BIL-46 BIL-47 BIL-151 a create $ageMs ms old with the error $errorCode is searched for, not sent again, and what is found is mapped',
  async (operation) => {
    const script = [...given.makeResuming(operation), ...given.RECORDING];
    const stripe = given.makeStripeWithCustomer();
    const { checkoutService, fake } = setup(script, stripe);

    const answer = await checkoutService.ensureCustomer(USER);

    expect(answer).toStrictEqual(ANSWER.ownCustomer);
    expect(fake.requests).toStrictEqual([CALL.search]);
  },
);

test.each(given.makeSearches())(
  'BIL-48 BIL-135 BIL-142 while the search $result the operation stays pending, and no create is sent',
  async ({ script, fake, answer }) => {
    const started = await start(script, fake);

    expect(started).toStrictEqual([answer, CALL.search]);
  },
);

test('BIL-49 BIL-50 a resumed create that is not found after 5 minutes is abandoned, and no other is started', async () => {
  const { checkoutService, fake } = setup([moves('abandoned')]);
  const saved = { ageMs: 5 * MINUTE_MS, errorCode: 'api_error' };
  const operation = makeOperation('customer', saved);

  const answer = await checkoutService.resumeCustomer(operation);

  expect(answer).toStrictEqual({ kind: 'abandoned' });
  expect(fake.requests).toStrictEqual([CALL.search]);
});

test('BIL-50 a caller that needs a Customer starts a new create after an abandoned one', async () => {
  const reads = given.makeResuming({ ageMs: 23 * HOUR_MS });
  const script = [...reads, moves('abandoned'), ...given.CREATING];
  const { checkoutService, fake } = setup(script);

  const answer = await checkoutService.ensureCustomer(USER);

  expect(answer).toStrictEqual(ANSWER.ownCustomer);
  expect(fake.requests).toStrictEqual([CALL.search, CALL.customer]);
});

test.each([
  {
    code: 'livemode_refused',
    script: given.makeResuming({ ageMs: 23 * HOUR_MS }),
    fake: given.makeStripeWithCustomer(true),
  },
  {
    code: 'customer_of_another_account',
    script: [...given.RESUMING, given.MAPPED, mapping(null)],
  },
  { code: 'unexpected_session', script: given.SENDING, fake: given.makeLive() },
])(
  'BIL-134 BIL-137 BIL-141 an answer of Stripe that is $code is not used, and fails its operation and the checkout',
  async ({ code, script, fake }) => {
    const [answer] = await start([...script, moves('failed', code)], fake);

    expect(answer).toStrictEqual({ kind: 'failed', code });
  },
);

test.each([
  { call: CALL.customer, script: [...given.RESUMING, given.FAILED] },
  { call: CALL.createSession, script: [...given.SENDING, given.FAILED] },
  { call: CALL.listSubscriptions, script: given.LISTING },
  { call: CALL.readSession, script: given.OPENED },
])(
  "BIL-66 BIL-67 BIL-174 a refusal at $call.path fails the checkout with Stripe's code, logged once, and the operation when it was a create",
  async ({ call, script }) => {
    const fake = given.makeFailing(call, 'invalid_request');

    const { checkoutService, warnings } = setup(script, fake);

    const answer = await checkoutService.startCheckout(INPUT);

    expect([answer, ...fake.requests]).toStrictEqual([ANSWER.refused, call]);
    expect(warnings).toStrictEqual([given.REFUSAL_WARNING]);
  },
);

test.each([
  { call: CALL.customer, script: [...given.RESUMING, given.NOTED] },
  { call: CALL.createSession, script: [...given.SENDING, given.ABANDONED] },
  { call: CALL.listSubscriptions, script: given.LISTING },
  { call: CALL.readSession, script: given.OPENED },
])(
  'BIL-8 BIL-46 BIL-57 BIL-60 BIL-62 a server error at $call.path is retry_later: a Customer stays pending with the error noted, a new session is abandoned',
  async ({ call, script }) => {
    const fake = given.makeFailing(call, 'server_error');

    const started = await start(script, fake);

    expect(started).toStrictEqual([ANSWER.retryLater, call]);
  },
);

test('BIL-5 BIL-51 BIL-52 BIL-53 BIL-54 BIL-55 BIL-57 BIL-148 BIL-152 BIL-155 a new checkout asks for the subscriptions, stores its key and exact request, sends that and answers with its URL', async () => {
  const { checkoutService, fake, statements } = setup(given.NEW_CHECKOUT);
  vi.setSystemTime(AT.getTime() + 999);

  const answer = await checkoutService.startCheckout(INPUT);

  expect(answer).toStrictEqual(ANSWER.newSession);
  expect(fake.requests).toStrictEqual(given.ASKED_TO_START);
  expect(fake.sent[1]).toStrictEqual(given.SENT_CHECKOUT);
  expect(given.toInserted(statements)).toStrictEqual(given.INSERTED.checkout);
});

test('BIL-7 what is in flight is read and stored in one transaction, after the account lock', async () => {
  const { checkoutService, statements } = setup(given.NEW_CHECKOUT);

  await checkoutService.startCheckout(INPUT);

  const all = statements.map(({ text }) => text.trim());
  expect(all.slice(all.indexOf('begin'), all.indexOf('commit'))).toStrictEqual([
    'begin',
    expect.stringContaining('pg_advisory_xact_lock'),
    expect.stringMatching(/^select .* from "billing_operation"/),
    expect.stringMatching(/^select .* from "billing_subscription"/),
    expect.stringMatching(/^insert into "billing_operation"/),
  ]);
});

test('BIL-6 an account with a subscription that has not ended is refused at once', async () => {
  const started = await start([mapping(), unended(true)]);

  expect(started).toStrictEqual([ANSWER.subscribed]);
});

test('BIL-6 BIL-57 a subscription that only Stripe knew is synced first and refuses the checkout', async () => {
  const script = [...given.REFUSING, ...given.SYNCING];

  const started = await start(script, given.makeSubscribedStripe());

  expect(started).toStrictEqual([ANSWER.subscribed, CALL.listSubscriptions]);
});

test.each([
  { leftMs: 60_001, expected: [ANSWER.storedSession] },
  { leftMs: 60_000, expected: [ANSWER.readSession, CALL.readSession] },
  { leftMs: -1, expected: [ANSWER.readSession, CALL.readSession] },
])(
  'BIL-9 BIL-58 BIL-71 an open session $leftMs ms from its expiry is answered with $expected.0.url, read from Stripe when at most a minute is left',
  async ({ leftMs, expected }) => {
    const script = [...given.makeOpened(leftMs), given.MAY_READ_OPERATION];

    const started = await start(script, given.makeStripeWithSession());

    expect(started).toStrictEqual(expected);
  },
);

test('BIL-8 BIL-59 BIL-60 BIL-63 a session whose answer was lost is asked for again with the same key and request, and made once', async () => {
  const fake = given.makeFailing(CALL.createSession, 'drop_after_effect');
  const reads = given.makeInFlight({ ageMs: 25 * MINUTE_MS - 1 });
  const sent = { ...given.SENT_CHECKOUT, expires_at: '1797942901' };
  const lost = setup([...reads, keepsPending(null)], fake);
  const again = setup([...reads, moves('open', 'cs_test_1')], fake);

  const first = await lost.checkoutService.startCheckout(INPUT);
  const second = await again.checkoutService.startCheckout(INPUT);

  expect([first, second]).toStrictEqual([ANSWER.retryLater, ANSWER.newSession]);
  expect(fake.requests).toStrictEqual([CALL.createSession, CALL.createSession]);
  expect(fake.sent).toStrictEqual([sent, sent]);
  expect(fake.sessions.size).toBe(1);
});

test.each([
  { state: 'abandoned', reads: given.STALE, asked: [] },
  {
    state: 'expired',
    reads: [...given.OPENED, given.SESSION_OPERATION],
    asked: [CALL.readSession],
  },
])(
  'BIL-64 BIL-65 BIL-70 an operation 25 minutes old, or whose session expired, becomes $state, and a new one starts',
  async ({ state, reads, asked }) => {
    const fake = given.makeStripeWithSession({ status: 'expired' });
    const script = [...reads, moves(state, 'op_old'), ...given.STARTING];

    const started = await start(script, fake);

    expect(started).toStrictEqual([
      ANSWER.newSession,
      ...asked,
      ...given.ASKED_TO_START,
    ]);
  },
);

test('BIL-136 after three looks without an answer the checkout is retry_later', async () => {
  const round = [...given.STALE.slice(1), moves('abandoned', 'op_old')];

  const started = await start([mapping(), ...round, ...round, ...round]);

  expect(started).toStrictEqual([ANSWER.retryLater]);
});

test('BIL-68 BIL-69 BIL-146 BIL-173 a completed session succeeds once its subscription is synced, and no other starts', async () => {
  const reads = [...given.OPENED, given.SESSION_OPERATION, ticket];
  const script = [...reads, ...given.SYNCING, moves('succeeded', 'op_old')];
  const fake = given.makeStripeWithSession();
  fake.completeCheckout('cs_old', { priceId: PRICE });

  const started = await start(script, fake);

  expect(started).toStrictEqual([
    ANSWER.subscribed,
    CALL.readSession,
    CALL.readSubscription,
  ]);
});

test.each([
  { livemode: true, script: [], outcome: 'livemode_refused', state: 'open' },
  {
    livemode: false,
    script: given.UNKNOWN,
    outcome: 'synced',
    state: 'complete',
  },
])(
  'BIL-91 BIL-96 a completed session that no operation made, with livemode $livemode, is $outcome',
  async ({ livemode, script, ...applied }) => {
    const fake = given.makeStripeWithSession({ livemode });
    fake.completeCheckout('cs_old', { priceId: PRICE });
    const session = await fake.client().checkout.sessions.retrieve('cs_old');
    const { checkoutService } = setup(script, fake);

    const answer = await checkoutService.applySession(session);

    expect(answer).toStrictEqual(applied);
  },
);

test('BIL-138 a session that Stripe no longer has expires its operation, and a paid subscription is still found', async () => {
  const reads = [...given.OPENED, moves('expired', 'op_old')];
  const script = [...reads, ...given.REFUSING.slice(1), ...given.SYNCING];

  const started = await start(script, given.makeSubscribedStripe());

  expect(started).toStrictEqual([
    ANSWER.subscribed,
    CALL.readSession,
    CALL.listSubscriptions,
  ]);
});

test('BIL-10 BIL-72 BIL-76 the portal opens for the own Customer, returns to the page and stores nothing', async () => {
  const { checkoutService, fake, statements } = setup([mapping('cus_9')]);

  const answer = await checkoutService.openPortal(INPUT);

  expect(answer).toStrictEqual(ANSWER.portal);
  expect(fake.sent).toStrictEqual([given.SENT_PORTAL]);
  expect(statements).toHaveLength(1);
});

test('BIL-73 an account without a Customer has no portal, and Stripe is not asked', async () => {
  const { checkoutService, fake } = setup([mapping(null)]);

  const answer = await checkoutService.openPortal(INPUT);

  expect(answer).toStrictEqual({ kind: 'no_customer' });
  expect(fake.requests).toStrictEqual([]);
});

test.each([
  { fault: 'server_error', expected: ANSWER.retryLater },
  { fault: 'invalid_request', expected: ANSWER.refused },
] as const)(
  'BIL-74 BIL-75 a portal that Stripe answers with $fault is $expected.kind',
  async ({ fault, expected }) => {
    const fake = given.makeFailing(CALL.createPortal, fault);
    const { checkoutService } = setup([mapping()], fake);

    const answer = await checkoutService.openPortal(INPUT);

    expect(answer).toStrictEqual(expected);
  },
);
