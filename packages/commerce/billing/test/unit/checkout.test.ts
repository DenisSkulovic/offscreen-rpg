import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { FakeStripe } from '../fixtures/fake-stripe.js';
import {
  billing,
  CUSTOMER,
  inFlight,
  inMinutes,
  keepsPending,
  lock,
  mapping,
  moves,
  OPERATION_KEY,
  operationRow,
  owner,
  PRICE,
  projected,
  projectedInvoice,
  RETURN_URL,
  stored,
  synced,
  ticket,
  unended,
  USER,
} from '../fixtures/facts.js';
import { must } from '../fixtures/must.js';

const INPUT = { userId: USER, returnUrl: RETURN_URL };
const SESSIONS = '/v1/checkout/sessions';

/** What is read before an operation in flight is settled. */
const before = (row: ReturnType<typeof operationRow>) => [
  mapping(),
  unended(),
  inFlight(row),
];
/** An open operation whose session is close enough to its expiry to be checked with Stripe. */
const expiring = (sessionId: string) =>
  operationRow('checkout', {
    state: 'open',
    stripeObjectId: sessionId,
    url: 'https://old.test',
    expiresAt: inMinutes(0.5),
  });

/** A session of the fake for our Customer, made as Checkout would. */
async function session(fake: FakeStripe) {
  const made = await fake.client().checkout.sessions.create({
    mode: 'subscription',
    customer: CUSTOMER,
    client_reference_id: USER,
    line_items: [{ price: PRICE, quantity: 1 }],
    expires_at: Math.floor(Date.now() / 1000) + 3600,
  });
  return { id: made.id, record: must(fake.sessions.get(made.id)) };
}

describe('starting', () => {
  test('BIL-5 BIL-6 BIL-7 with nothing in flight Stripe is asked first, then the committed request is sent with its key', async () => {
    const { parts, fake, statements } = billing([
      mapping(),
      { ...unended(), times: 2 },
      { ...inFlight(), times: 2 },
      ticket,
      synced,
      lock,
      stored(operationRow('checkout')),
      moves('open', 'cs_test_1'),
    ]);
    const result = await parts.checkout.startCheckout(INPUT);
    assert.deepEqual(result, {
      status: 'redirect',
      url: 'https://checkout.stripe.test/c/pay/cs_test_1',
    });
    assert.deepEqual(
      fake.requests.map(({ method, path, key }) => [method, path, key]),
      [
        ['GET', '/v1/subscriptions', undefined],
        ['POST', SESSIONS, OPERATION_KEY],
      ],
    );
    const insert = must(
      statements.find(({ text }) => text.startsWith('insert into')),
    );
    const request = String(
      insert.values.find((v) => String(v).startsWith('{"checkout"')),
    );
    const committed: unknown = JSON.parse(request);
    assert.partialDeepStrictEqual(committed, {
      checkout: {
        mode: 'subscription',
        customer: CUSTOMER,
        client_reference_id: USER,
        line_items: [{ price: PRICE, quantity: 1 }],
        success_url: `${RETURN_URL}?checkout=returned`,
        cancel_url: `${RETURN_URL}?checkout=cancelled`,
        metadata: { storyhand_user_id: USER },
        subscription_data: { metadata: { storyhand_user_id: USER } },
      },
    });
  });

  test('BIL-6 an account with a subscription that has not ended cannot start another', async () => {
    const { parts, fake } = billing([mapping(), unended(true)]);
    assert.deepEqual(await parts.checkout.startCheckout(INPUT), {
      status: 'already_subscribed',
    });
    assert.deepEqual(fake.requests, []);
  });

  test('BIL-6 a subscription found while the account is locked also refuses', async () => {
    const { parts } = billing([
      mapping(),
      unended(),
      { ...inFlight(), times: 2 },
      ticket,
      synced,
      lock,
      unended(true),
    ]);
    assert.deepEqual(await parts.checkout.startCheckout(INPUT), {
      status: 'already_subscribed',
    });
  });

  for (const [fault, expected] of [
    ['server_error', { status: 'retry_later' }],
    ['invalid_request', { status: 'failed', code: 'parameter_invalid_empty' }],
  ] as const) {
    test(`BIL-6 without Stripe's subscriptions (${fault}) no checkout starts`, async () => {
      const fake = new FakeStripe();
      fake.fail('/v1/subscriptions', fault);
      const { parts } = billing(
        [mapping(), unended(), inFlight(), ticket],
        fake,
      );
      assert.deepEqual(await parts.checkout.startCheckout(INPUT), expected);
    });
  }
});

describe('an operation in flight', () => {
  test('BIL-7 an open session is handed out again without asking Stripe', async () => {
    const { parts, fake } = billing(
      before(
        operationRow('checkout', {
          state: 'open',
          url: 'https://open.test',
          expiresAt: inMinutes(30),
        }),
      ),
    );
    assert.deepEqual(await parts.checkout.startCheckout(INPUT), {
      status: 'redirect',
      url: 'https://open.test',
    });
    assert.deepEqual(fake.requests, []);
  });

  test('BIL-8 a lost response keeps the operation pending, and its replay finds the same session', async () => {
    const fake = new FakeStripe();
    fake.fail(SESSIONS, 'drop_after_effect');
    const row = operationRow('checkout', { age: 1 });
    const lost = billing([...before(row), keepsPending(null)], fake);
    assert.deepEqual(await lost.parts.checkout.startCheckout(INPUT), {
      status: 'retry_later',
    });
    const replayed = billing(
      [...before(row), moves('open', 'cs_test_1')],
      fake,
    );
    assert.equal(
      (await replayed.parts.checkout.startCheckout(INPUT)).status,
      'redirect',
    );
    assert.equal(fake.sessions.size, 1);
    assert.deepEqual(
      fake.requests.map(({ key }) => key),
      [OPERATION_KEY, OPERATION_KEY],
    );
  });

  test('BIL-8 an error Stripe saved under the key abandons the operation', async () => {
    const fake = new FakeStripe();
    fake.fail(SESSIONS, 'server_error');
    const { parts } = billing(
      [...before(operationRow('checkout')), moves('abandoned')],
      fake,
    );
    assert.deepEqual(await parts.checkout.startCheckout(INPUT), {
      status: 'retry_later',
    });
  });

  test('BIL-8 a refusal fails the operation with its code', async () => {
    const fake = new FakeStripe();
    fake.fail(SESSIONS, 'invalid_request');
    const { parts } = billing(
      [
        ...before(operationRow('checkout')),
        moves('failed', 'parameter_invalid_empty'),
      ],
      fake,
    );
    assert.deepEqual(await parts.checkout.startCheckout(INPUT), {
      status: 'failed',
      code: 'parameter_invalid_empty',
    });
  });

  test('BIL-17 a live-mode session is never handed out', async () => {
    const fake = new FakeStripe();
    fake.liveSessions = true;
    const { parts } = billing(
      [
        ...before(operationRow('checkout')),
        moves('failed', 'unexpected_session'),
      ],
      fake,
    );
    assert.deepEqual(await parts.checkout.startCheckout(INPUT), {
      status: 'failed',
      code: 'unexpected_session',
    });
  });

  test('BIL-8 past 25 minutes each stale operation is abandoned, and three rounds end in retry_later', async () => {
    const { parts, fake } = billing([
      mapping(),
      { ...unended(), times: 3 },
      { ...inFlight(operationRow('checkout', { age: 26 })), times: 3 },
      { ...moves('abandoned'), times: 3 },
    ]);
    assert.deepEqual(await parts.checkout.startCheckout(INPUT), {
      status: 'retry_later',
    });
    assert.deepEqual(fake.requests, []);
  });
});

describe('a session close to its expiry is checked with Stripe', () => {
  const sessionOperation = {
    statement: /^select "id" from "billing_operation" where/,
    answer: [{ id: 'op' }],
  };

  test('BIL-9 a completed one succeeds, syncs its subscription and refuses another', async () => {
    const fake = new FakeStripe();
    const { id } = await session(fake);
    const subscription = fake.completeCheckout(id, { priceId: PRICE });
    const { parts } = billing(
      [
        ...before(expiring(id)),
        sessionOperation,
        moves('succeeded'),
        ticket,
        { ...owner(), times: 2 },
        projected(subscription.id, 'active', USER, 'membership-monthly'),
        projectedInvoice('paid', USER),
      ],
      fake,
    );
    assert.deepEqual(await parts.checkout.startCheckout(INPUT), {
      status: 'already_subscribed',
    });
  });

  test('BIL-9 one still open is handed out', async () => {
    const fake = new FakeStripe();
    const { id, record } = await session(fake);
    const { parts } = billing(
      [...before(expiring(id)), sessionOperation],
      fake,
    );
    assert.deepEqual(await parts.checkout.startCheckout(INPUT), {
      status: 'redirect',
      url: record.url,
    });
  });

  test('BIL-9 an expired one and one Stripe no longer has are settled as expired', async () => {
    const fake = new FakeStripe();
    const { id, record } = await session(fake);
    record.status = 'expired';
    const { parts } = billing(
      [
        mapping(),
        { ...unended(), times: 3 },
        inFlight(expiring(id)),
        inFlight(expiring('cs_gone')),
        inFlight(
          operationRow('checkout', {
            state: 'open',
            url: 'https://open.test',
            expiresAt: inMinutes(30),
          }),
        ),
        sessionOperation,
        { ...moves('expired'), times: 2 },
      ],
      fake,
    );
    assert.deepEqual(await parts.checkout.startCheckout(INPUT), {
      status: 'redirect',
      url: 'https://open.test',
    });
  });

  for (const [fault, expected] of [
    ['server_error', { status: 'retry_later' }],
    ['invalid_request', { status: 'failed', code: 'parameter_invalid_empty' }],
  ] as const) {
    test(`BIL-9 when Stripe cannot say (${fault}) the operation stays as it is`, async () => {
      const fake = new FakeStripe();
      fake.fail(SESSIONS, fault);
      const { parts } = billing(before(expiring('cs_test_1')), fake);
      assert.deepEqual(await parts.checkout.startCheckout(INPUT), expected);
    });
  }

  test('BIL-17 BIL-20 a live-mode session changes nothing, and one with no operation still syncs', async () => {
    const live = new FakeStripe();
    live.liveSessions = true;
    const refused = billing([], live);
    const made = await session(live);
    assert.deepEqual(
      await refused.parts.checkoutSessions.applySession(
        await refused.stripe.checkout.sessions.retrieve(made.id),
      ),
      { state: 'open', outcome: 'livemode_refused' },
    );
    const fake = new FakeStripe();
    const other = await session(fake);
    Object.assign(other.record, { status: 'complete' });
    const { parts, stripe } = billing(
      [{ ...sessionOperation, answer: [] }],
      fake,
    );
    assert.deepEqual(
      await parts.checkoutSessions.applySession(
        await stripe.checkout.sessions.retrieve(other.id),
      ),
      { state: 'complete', outcome: 'synced' },
    );
  });
});
