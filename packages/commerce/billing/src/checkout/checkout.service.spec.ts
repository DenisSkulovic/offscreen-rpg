import type { ExpectedStatement } from '@offscreen/db/testing';
import { expect, test, vi } from 'vitest';
import * as given from '../../test/fixtures/checkout-cases.js';
import {
  AT,
  billing,
  clock,
  ending,
  keepsPending,
  lock,
  mapping,
  moves,
  PRICE,
  ticket,
  unended,
} from '../../test/fixtures/facts.js';
import { FakeStripe } from '../../test/fixtures/fake-stripe.js';
import { CheckoutService } from './checkout.service.js';

const { ANSWER, CALL, INPUT, MINUTE_MS } = given;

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

/** What a case about an order must not depend on being asked. */
const UNASKED = given.NEW_CHECKOUT.map((each) => ({
  ...each,
  optional: true,
}));

test('BIL-55 a session whose operation was not committed is not sent', async () => {
  // The first commit ends the look for an order to end the membership.
  const script = [
    ...given.NEW_CHECKOUT.slice(0, -1),
    { statement: /^commit/ },
    given.LOST_COMMIT,
  ];
  const { checkoutService, fake } = setup(script);

  const answer = checkoutService.startCheckout(INPUT);

  await expect(answer).rejects.toHaveProperty('cause.message', 'lost');
  expect(fake.requests).toStrictEqual([CALL.listSubscriptions]);
});

test('BIL-137 a live-mode session is not handed out, and fails its operation and the checkout', async () => {
  const code = 'unexpected_session';

  const [answer] = await start(
    [...given.SENDING, moves('failed', code)],
    given.makeLive(),
  );

  expect(answer).toStrictEqual({ kind: 'failed', code });
});

test('BIL-152 an account without a Customer gets a session that names none, without listing', async () => {
  const { checkoutService, fake } = setup(given.FIRST_CHECKOUT);

  const answer = await checkoutService.startCheckout(INPUT);

  expect(answer).toStrictEqual(ANSWER.newSession);
  expect(fake.requests).toStrictEqual([CALL.createSession]);
  expect(fake.sent[0]).not.toHaveProperty('customer');
});

test.each([
  { call: CALL.createSession, script: [...given.SENDING, given.FAILED] },
  { call: CALL.listSubscriptions, script: given.LISTING },
  { call: CALL.readSession, script: given.OPENED },
])(
  "BIL-66 BIL-67 BIL-174 a refusal at $call.path fails the checkout with Stripe's code, logged once, and the operation when it was the create",
  async ({ call, script }) => {
    const fake = given.makeFailing(call, 'invalid_request');

    const { checkoutService, warnings } = setup(script, fake);

    const answer = await checkoutService.startCheckout(INPUT);

    expect([answer, ...fake.requests]).toStrictEqual([ANSWER.refused, call]);
    expect(warnings).toStrictEqual([given.REFUSAL_WARNING]);
  },
);

test.each([
  { call: CALL.createSession, script: [...given.SENDING, given.ABANDONED] },
  { call: CALL.listSubscriptions, script: given.LISTING },
  { call: CALL.readSession, script: given.OPENED },
])(
  'BIL-8 BIL-57 BIL-60 BIL-62 a server error at $call.path is retry_later, and a new session is abandoned',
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
  const end = all.findIndex((text) => text.startsWith('insert into'));
  const begin = all.lastIndexOf('begin', end);
  expect(all.slice(begin, end + 1)).toStrictEqual([
    'begin',
    expect.stringContaining('pg_advisory_xact_lock'),
    expect.stringMatching(/^select .* from "billing_membership_ending"/),
    expect.stringMatching(/^select .* from "billing_operation"/),
    expect.stringMatching(/^select .* from "billing_subscription"/),
    expect.stringMatching(/^insert into "billing_operation"/),
  ]);
});

test('BIL-6 an account with a subscription that has not ended is refused at once', async () => {
  const started = await start([unended(true)]);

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
  const round = [...given.STALE, moves('abandoned', 'op_old')];

  const started = await start([...round, ...round, ...round]);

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
  const script = [...reads, ...given.REFUSING, ...given.SYNCING];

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
  const written = statements.filter(({ text }) =>
    /^(insert|update)/.test(text),
  );
  expect(written).toStrictEqual([]);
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

test('BIL-209 with an unfinished order a checkout is answered ending, and Stripe is sent nothing', async () => {
  const started = await start([ending(true), ...UNASKED]);

  expect(started).toStrictEqual([ANSWER.ending]);
});

test('BIL-207 BIL-209 an order found under the lock that would store the operation stores none', async () => {
  const script = [ending(), ending(true), ...given.UP_TO_THE_LOCK];

  const started = await start(script);

  expect(started).toStrictEqual([ANSWER.ending, CALL.listSubscriptions]);
});

test.each([
  {
    page: 'an existing one',
    script: [ending(), ending(true), ...given.makeOpened(given.HOUR_MS)],
  },
  {
    page: 'a new one',
    script: [ending(), ending(), ending(true), ...given.STARTING],
  },
])(
  'BIL-211 an order stored while a checkout is under way withholds its page, $page',
  async ({ script }) => {
    const { checkoutService } = setup(script);

    const answer = await checkoutService.startCheckout(INPUT);

    expect(answer).toStrictEqual(ANSWER.ending);
  },
);

test('BIL-210 with an unfinished order the portal is answered ending, and Stripe is sent nothing', async () => {
  const script = [ending(true), { ...mapping(), optional: true }];
  const { checkoutService, fake } = setup(script);

  const answer = await checkoutService.openPortal(INPUT);

  expect(answer).toStrictEqual(ANSWER.ending);
  expect(fake.requests).toStrictEqual([]);
});

test('BIL-211 an order stored while the portal opens withholds its page', async () => {
  const script = [ending(), ending(true), mapping()];
  const { checkoutService } = setup(script);

  const answer = await checkoutService.openPortal(INPUT);

  expect(answer).toStrictEqual(ANSWER.ending);
});

test('BIL-211 the look for an order takes the account lock first, in its transaction', async () => {
  const { checkoutService, statements } = setup([lock, ending(true)]);

  await checkoutService.startCheckout(INPUT);

  expect(statements.map(({ text }) => text.trim())).toStrictEqual([
    'begin',
    expect.stringContaining('pg_advisory_xact_lock'),
    expect.stringMatching(/^select .* from "billing_membership_ending"/),
    'commit',
  ]);
});

test.each([
  { ask: 'startCheckout', tookMs: 15_000, answer: ANSWER.newSession },
  { ask: 'startCheckout', tookMs: 15_001, answer: ANSWER.retryLater },
  { ask: 'openPortal', tookMs: 15_001, answer: ANSWER.retryLater },
] as const)(
  'BIL-214 $ask with its page after $tookMs ms answers $answer.kind',
  async ({ ask, tookMs, answer }) => {
    const script = ask === 'openPortal' ? [mapping()] : given.NEW_CHECKOUT;
    const { checkoutService, fake } = setup(script);
    given.takeAtCreate(fake, tookMs);

    const answered = await checkoutService[ask](INPUT);

    expect(answered).toStrictEqual(answer);
  },
);
