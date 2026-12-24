import assert from 'node:assert/strict';
import { describe, test, vi } from 'vitest';
import { FakeStripe, ownerOf } from '../../test/fixtures/fake-stripe.js';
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
} from '../../test/fixtures/facts.js';
import { must } from '../../test/fixtures/must.js';
import { CheckoutRepository } from './checkout.repository.js';
import { CheckoutService } from './checkout.service.js';

type Facts = Parameters<typeof billing>[0];

/** The service under test over scripted facts and the fake Stripe. */
function made(facts: Parameters<typeof billing>[0], fake = new FakeStripe()) {
  const parts = billing(facts, fake);
  const checkout = new CheckoutService(
    parts.db,
    parts.records,
    parts.client,
    parts.projection,
    'price_membership',
  );
  return { ...parts, checkout };
}

const inFlightOf = ({ db }: ReturnType<typeof made>) =>
  new CheckoutRepository(db).listInFlight(USER, 'customer');
const mapped = {
  statement: /^insert into "billing_customer".*on conflict do nothing/,
};
/** What is read before the Customer operation `row` is resumed. */
const resuming = (row: ReturnType<typeof operationRow>) => [
  mapping(null),
  lock,
  inFlight(row),
];

test('BIL-3 a mapped account keeps its Customer without asking Stripe', async () => {
  const { checkout, fake } = made([mapping('cus_9')]);
  assert.deepEqual(await checkout.ensureCustomer(USER), {
    status: 'customer',
    customerId: 'cus_9',
  });
  assert.deepEqual(fake.requests, []);
});

test('BIL-3 BIL-4 a new account gets one Customer that carries only our user id, created with the committed key', async () => {
  const { checkout, fake } = made([
    { ...mapping(null), times: 2 },
    lock,
    inFlight(),
    stored(operationRow('customer')),
    { ...mapped, values: [USER, 'cus_1'] },
    moves('succeeded', 'cus_1'),
    mapping('cus_1'),
  ]);
  assert.deepEqual(await checkout.ensureCustomer(USER), {
    status: 'customer',
    customerId: 'cus_1',
  });
  assert.deepEqual(fake.requests, [
    { method: 'POST', path: '/v1/customers', key: OPERATION_KEY },
  ]);
  assert.deepEqual([...fake.customers.values()].map(ownerOf), [USER]);
});

test('BIL-7 what is in flight is read in the transaction that holds the account lock', async () => {
  const { checkout, records } = made([
    { ...mapping(null), times: 2 },
    lock,
    inFlight(),
    stored(operationRow('customer')),
    mapped,
    moves('succeeded', 'cus_1'),
    mapping('cus_1'),
  ]);
  const locked = vi.spyOn(records, 'lockAccount');
  const read = vi.spyOn(records, 'findInFlight');
  await checkout.ensureCustomer(USER);
  const tx = must(locked.mock.calls[0])[0];
  assert.equal(must(read.mock.calls[0])[2], tx);
});

test('BIL-3 a Customer mapped by someone else under the lock is used', async () => {
  const { checkout, fake } = made([
    mapping(null),
    lock,
    inFlight(),
    { ...mapping('cus_2'), times: 2 },
  ]);
  assert.deepEqual(await checkout.ensureCustomer(USER), {
    status: 'customer',
    customerId: 'cus_2',
  });
  assert.deepEqual(fake.requests, []);
});

test('BIL-4 a lost response stays pending and is replayed with its key', async () => {
  const fake = new FakeStripe();
  fake.fail('/v1/customers', 'drop_after_effect');
  const row = operationRow('customer', { age: 60 });
  const lost = made([...resuming(row), keepsPending(null)], fake);
  assert.deepEqual(await lost.checkout.ensureCustomer(USER), {
    status: 'retry_later',
  });
  const replayed = made(
    [...resuming(row), mapped, moves('succeeded', 'cus_1'), mapping('cus_1')],
    fake,
  );
  assert.equal(
    (await replayed.checkout.ensureCustomer(USER)).status,
    'customer',
  );
  assert.equal(fake.customers.size, 1);
});

test('BIL-4 a server error saved under the key is remembered, so the create is never replayed', async () => {
  const fake = new FakeStripe();
  fake.fail('/v1/customers', 'server_error');
  const { checkout } = made(
    [...resuming(operationRow('customer')), keepsPending('api_error')],
    fake,
  );
  assert.deepEqual(await checkout.ensureCustomer(USER), {
    status: 'retry_later',
  });
});

for (const [name, values] of [
  ['past the key retention', { age: 24 * 60 }],
  ['after a saved server error', { errorCode: 'api_error' }],
] as const) {
  test(`BIL-4 ${name} the Customer is found by search, not created again`, async () => {
    const fake = new FakeStripe();
    await fake
      .client()
      .customers.create({ metadata: { storyhand_user_id: USER } });
    const { checkout } = made(
      [
        ...resuming(operationRow('customer', values)),
        mapped,
        moves('succeeded', 'cus_1'),
        mapping('cus_1'),
      ],
      fake,
    );
    assert.deepEqual(await checkout.ensureCustomer(USER), {
      status: 'customer',
      customerId: 'cus_1',
    });
    assert.equal(fake.count('POST', '/v1/customers'), 1);
  });
}

test('BIL-4 nothing found is trusted only 5 minutes after the last attempt, then the operation is abandoned', async () => {
  const saved = { errorCode: 'api_error' };
  const waiting = made([inFlight(operationRow('customer', saved))]);
  const [recent] = await inFlightOf(waiting);
  assert.ok(recent);
  assert.deepEqual(await waiting.checkout.resumeCustomer(recent), {
    status: 'awaiting_search',
  });
  const late = made([
    inFlight(operationRow('customer', { ...saved, age: 6 })),
    moves('abandoned'),
  ]);
  const [old] = await inFlightOf(late);
  assert.ok(old);
  assert.deepEqual(await late.checkout.resumeCustomer(old), {
    status: 'abandoned',
  });
});

test('BIL-4 BIL-24 a caller that needs a Customer retries later while the search may lag', async () => {
  const { checkout } = made(
    resuming(operationRow('customer', { errorCode: 'api_error' })),
  );
  assert.deepEqual(await checkout.ensureCustomer(USER), {
    status: 'retry_later',
  });
});

test('BIL-4 an abandoned operation makes way for a new one only for a caller that needs a Customer', async () => {
  const { checkout, fake } = made([
    ...resuming(operationRow('customer', { age: 6, errorCode: 'api_error' })),
    moves('abandoned'),
    { ...mapping(null), times: 2 },
    lock,
    inFlight(),
    stored(operationRow('customer')),
    mapped,
    moves('succeeded', 'cus_1'),
    mapping('cus_1'),
  ]);
  assert.equal((await checkout.ensureCustomer(USER)).status, 'customer');
  assert.equal(fake.count('POST', '/v1/customers'), 1);
});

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
    const { checkout, fake, statements } = made([
      mapping(),
      { ...unended(), times: 2 },
      { ...inFlight(), times: 2 },
      ticket,
      synced,
      lock,
      stored(operationRow('checkout')),
      moves('open', 'cs_test_1'),
    ]);
    const result = await checkout.startCheckout(INPUT);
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

  test('BIL-5 BIL-8 without its Customer an account gets no Checkout Session: the outcome of the Customer create is answered', async () => {
    const fake = new FakeStripe();
    fake.fail('/v1/customers', 'drop_after_effect');
    const { checkout } = made(
      [...resuming(operationRow('customer')), keepsPending(null)],
      fake,
    );
    assert.deepEqual(await checkout.startCheckout(INPUT), {
      status: 'retry_later',
    });
    assert.equal(fake.count('POST', SESSIONS), 0);
  });

  test('BIL-6 an account with a subscription that has not ended cannot start another', async () => {
    const { checkout, fake } = made([mapping(), unended(true)]);
    assert.deepEqual(await checkout.startCheckout(INPUT), {
      status: 'already_subscribed',
    });
    assert.deepEqual(fake.requests, []);
  });

  test('BIL-6 a subscription found while the account is locked also refuses', async () => {
    const { checkout } = made([
      mapping(),
      unended(),
      { ...inFlight(), times: 2 },
      ticket,
      synced,
      lock,
      unended(true),
    ]);
    assert.deepEqual(await checkout.startCheckout(INPUT), {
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
      const { checkout } = made(
        [mapping(), unended(), inFlight(), ticket],
        fake,
      );
      assert.deepEqual(await checkout.startCheckout(INPUT), expected);
    });
  }
});

describe('an operation in flight', () => {
  test('BIL-7 an open session is handed out again without asking Stripe', async () => {
    const { checkout, fake } = made(
      before(
        operationRow('checkout', {
          state: 'open',
          url: 'https://open.test',
          expiresAt: inMinutes(30),
        }),
      ),
    );
    assert.deepEqual(await checkout.startCheckout(INPUT), {
      status: 'redirect',
      url: 'https://open.test',
    });
    assert.deepEqual(fake.requests, []);
  });

  test('BIL-8 a lost response keeps the operation pending, and its replay finds the same session', async () => {
    const fake = new FakeStripe();
    fake.fail(SESSIONS, 'drop_after_effect');
    const row = operationRow('checkout', { age: 1 });
    const lost = made([...before(row), keepsPending(null)], fake);
    assert.deepEqual(await lost.checkout.startCheckout(INPUT), {
      status: 'retry_later',
    });
    const replayed = made([...before(row), moves('open', 'cs_test_1')], fake);
    assert.equal(
      (await replayed.checkout.startCheckout(INPUT)).status,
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
    const { checkout } = made(
      [...before(operationRow('checkout')), moves('abandoned')],
      fake,
    );
    assert.deepEqual(await checkout.startCheckout(INPUT), {
      status: 'retry_later',
    });
  });

  test('BIL-8 a refusal fails the operation with its code', async () => {
    const fake = new FakeStripe();
    fake.fail(SESSIONS, 'invalid_request');
    const { checkout } = made(
      [
        ...before(operationRow('checkout')),
        moves('failed', 'parameter_invalid_empty'),
      ],
      fake,
    );
    assert.deepEqual(await checkout.startCheckout(INPUT), {
      status: 'failed',
      code: 'parameter_invalid_empty',
    });
  });

  test('BIL-17 a live-mode session is never handed out', async () => {
    const fake = new FakeStripe();
    fake.liveSessions = true;
    const { checkout } = made(
      [
        ...before(operationRow('checkout')),
        moves('failed', 'unexpected_session'),
      ],
      fake,
    );
    assert.deepEqual(await checkout.startCheckout(INPUT), {
      status: 'failed',
      code: 'unexpected_session',
    });
  });

  test('BIL-8 past 25 minutes each stale operation is abandoned, and three rounds end in retry_later', async () => {
    const { checkout, fake } = made([
      mapping(),
      { ...unended(), times: 3 },
      { ...inFlight(operationRow('checkout', { age: 26 })), times: 3 },
      { ...moves('abandoned'), times: 3 },
    ]);
    assert.deepEqual(await checkout.startCheckout(INPUT), {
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
    const { checkout } = made(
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
    assert.deepEqual(await checkout.startCheckout(INPUT), {
      status: 'already_subscribed',
    });
  });

  test('BIL-9 one still open is handed out', async () => {
    const fake = new FakeStripe();
    const { id, record } = await session(fake);
    const { checkout } = made(
      [...before(expiring(id)), sessionOperation],
      fake,
    );
    assert.deepEqual(await checkout.startCheckout(INPUT), {
      status: 'redirect',
      url: record.url,
    });
  });

  test('BIL-9 an expired one and one Stripe no longer has are settled as expired', async () => {
    const fake = new FakeStripe();
    const { id, record } = await session(fake);
    record.status = 'expired';
    const { checkout } = made(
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
    assert.deepEqual(await checkout.startCheckout(INPUT), {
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
      const { checkout } = made(before(expiring('cs_test_1')), fake);
      assert.deepEqual(await checkout.startCheckout(INPUT), expected);
    });
  }

  test('BIL-17 BIL-20 a live-mode session changes nothing, and one with no operation still syncs', async () => {
    const live = new FakeStripe();
    live.liveSessions = true;
    const refused = made([], live);
    const liveMade = await session(live);
    assert.deepEqual(
      await refused.checkout.applySession(
        await refused.stripe.checkout.sessions.retrieve(liveMade.id),
      ),
      { state: 'open', outcome: 'livemode_refused' },
    );
    const fake = new FakeStripe();
    const other = await session(fake);
    Object.assign(other.record, { status: 'complete' });
    const { checkout, stripe } = made(
      [{ ...sessionOperation, answer: [] }],
      fake,
    );
    assert.deepEqual(
      await checkout.applySession(
        await stripe.checkout.sessions.retrieve(other.id),
      ),
      { state: 'complete', outcome: 'synced' },
    );
  });
});

describe('the portal', () => {
  const open = (facts: Facts, fake?: FakeStripe) =>
    made(facts, fake).checkout.openPortal({
      userId: USER,
      returnUrl: RETURN_URL,
    });

  test('BIL-10 it opens only for the account’s own Customer', async () => {
    assert.deepEqual(await open([mapping(null)]), { status: 'no_customer' });
    assert.deepEqual(await open([mapping()]), {
      status: 'redirect',
      url: 'https://billing.stripe.test/p/session/bps_1',
    });
  });

  test('BIL-10 a session Stripe fails is retry_later when unknown, failed when refused', async () => {
    const fake = new FakeStripe();
    fake.fail('/v1/billing_portal/sessions', 'server_error');
    assert.deepEqual(await open([mapping()], fake), { status: 'retry_later' });
    fake.fail('/v1/billing_portal/sessions', 'invalid_request');
    assert.deepEqual(await open([mapping()], fake), {
      status: 'failed',
      code: 'parameter_invalid_empty',
    });
  });
});

describe('the committed operation', () => {
  const lostCommit = {
    statement: /^commit/,
    answer: new Error('connection lost'),
  };

  test('BIL-4 BIL-32 a Customer is not created when its operation was not committed', async () => {
    const { checkout, fake } = made([
      mapping(null),
      mapping(null),
      lock,
      inFlight(),
      stored(operationRow('customer')),
      lostCommit,
    ]);
    await assert.rejects(checkout.ensureCustomer(USER));
    assert.deepEqual(fake.requests, []);
  });

  test('BIL-5 BIL-32 no Checkout Session is created when its operation was not committed', async () => {
    const { checkout, fake } = made([
      mapping(),
      { ...unended(), times: 2 },
      { ...inFlight(), times: 2 },
      ticket,
      synced,
      lock,
      stored(operationRow('checkout')),
      lostCommit,
    ]);
    await assert.rejects(checkout.startCheckout(INPUT));
    assert.equal(fake.count('POST', SESSIONS), 0);
  });
});

test('BIL-12 BIL-30 a live-mode Customer is never mapped to the account', async () => {
  const fake = new FakeStripe();
  fake.customers.set('cus_live', {
    id: 'cus_live',
    object: 'customer',
    livemode: true,
    metadata: { storyhand_user_id: USER },
  });
  const { checkout } = made(
    [
      mapping(null),
      lock,
      inFlight(operationRow('customer', { age: 24 * 60 })),
      moves('failed', 'livemode_refused'),
    ],
    fake,
  );
  assert.deepEqual(await checkout.ensureCustomer(USER), {
    status: 'failed',
    code: 'livemode_refused',
  });
});

test('BIL-3 a resume that lost the race answers with the Customer that was mapped first', async () => {
  const { checkout } = made([
    mapping(null),
    lock,
    inFlight(operationRow('customer')),
    { statement: /^insert into "billing_customer".*on conflict do nothing/ },
    moves('succeeded', 'cus_1'),
    mapping('cus_first'),
  ]);
  assert.deepEqual(await checkout.ensureCustomer(USER), {
    status: 'customer',
    customerId: 'cus_first',
  });
});

test('BIL-10 the portal is for the mapped Customer and returns to the page that asks for its state', async () => {
  const { checkout, fake } = made([mapping('cus_9')]);
  await checkout.openPortal({ userId: USER, returnUrl: RETURN_URL });
  assert.deepEqual(fake.sent, [
    { customer: 'cus_9', return_url: `${RETURN_URL}?checkout=returned` },
  ]);
});
