// A checkout on the real database: its one Customer, its operations and the subscriptions that refuse it.
import { sql } from 'drizzle-orm';
import { expect, test, vi } from 'vitest';
import {
  ago,
  newUser,
  openWorld,
  sessionId,
} from '../fixtures/billing-world.js';
import { PRICE } from '../fixtures/facts.js';
import { must } from '../fixtures/must.js';

const SESSIONS = '/v1/checkout/sessions';

test('BIL-3 BIL-54 BIL-55 a checkout stores the one Customer of the account and the operation as it was sent', async () => {
  const world = await openWorld();
  const userId = newUser();

  const url = await world.redirect(userId);

  const session = must(world.fake.sessions.get(sessionId(url)));
  expect(await world.listMappings()).toStrictEqual([
    { userId, customerId: session.customer },
  ]);
  const [operation, ...others] = await world.listOperations(userId);
  expect(others).toStrictEqual([]);
  expect(operation).toMatchObject({ state: 'open', url });
  const { createdAt, expiresAt, idempotencyKey } = must(operation);
  expect(must(expiresAt).getTime() - createdAt.getTime()).toBe(3_600_000);
  expect(session.expires_at).toBe(must(expiresAt).getTime() / 1000);
  expect(world.fake.requests.at(-1)?.key).toBe(idempotencyKey);
});

test('BIL-43 BIL-141 a Customer of another account that Stripe answers with stays with that account, and no session is made', async () => {
  const world = await openWorld();
  const { fake } = world;
  const holder = await world.subscribe();
  const userId = newUser();
  fake.fail('/v1/customers', 'drop_after_effect');
  await world.startCheckout(userId);
  // The create is too old to be sent again, and the search answers with the holder's Customer.
  await world.ageOperations(userId, { createdAt: ago('24 hours') });
  const customerId = holder.subscription.customer;
  const answered = must(fake.customers.get(customerId));
  fake.customers.clear();
  fake.customers.set(customerId, {
    ...answered,
    metadata: { storyhand_user_id: userId },
  });

  const answer = await world.startCheckout(userId);

  const code = 'customer_of_another_account';
  expect(answer).toStrictEqual({ kind: 'failed', code });
  expect(fake.sessions.size).toBe(1);
  expect(await world.listOperations(userId, 'customer')).toMatchObject([
    { state: 'failed', errorCode: code },
  ]);
  expect(await world.listMappings()).toStrictEqual([
    { userId: holder.userId, customerId },
  ]);
});

test('BIL-3 BIL-7 two submissions at once share one Customer and one Checkout Session', async () => {
  const world = await openWorld();
  const userId = newUser();
  // Holds both calls where each would start the account's operation.
  const accountLock = sql`
    SELECT
      pg_advisory_xact_lock(hashtextextended (${`billing:${userId}`}, 0))
  `;

  const answers = await world.race(accountLock, () =>
    world.startCheckout(userId),
  );

  const url = await world.redirect(userId);
  expect([{ kind: 'redirect', url }, { kind: 'retry_later' }]).toEqual(
    expect.arrayContaining([...answers]),
  );
  expect(world.fake.customers.size).toBe(1);
  expect(world.fake.sessions.size).toBe(1);
  expect(await world.listOperations(userId)).toHaveLength(1);
});

test('BIL-8 BIL-59 a session whose answer was lost is sent again with the stored key, and made once', async () => {
  const world = await openWorld();
  const { fake } = world;
  const userId = newUser();
  fake.fail(SESSIONS, 'drop_after_effect');
  const lost = await world.startCheckout(userId);
  const [pending] = await world.listOperations(userId);

  const url = await world.redirect(userId);

  expect(lost).toStrictEqual({ kind: 'retry_later' });
  expect(pending?.state).toBe('pending');
  expect([...fake.sessions.keys()]).toStrictEqual([sessionId(url)]);
  const key = pending?.idempotencyKey;
  expect(fake.requests.filter(({ path }) => path === SESSIONS)).toStrictEqual([
    { method: 'POST', path: SESSIONS, key },
    { method: 'POST', path: SESSIONS, key },
  ]);
});

test('BIL-65 BIL-66 a refused session leaves a failed operation, and the next call starts a new one', async () => {
  const world = await openWorld();
  const userId = newUser();
  world.fake.fail(SESSIONS, 'invalid_request');
  await world.startCheckout(userId);
  const [refused, ...others] = await world.listOperations(userId);

  await world.redirect(userId);

  expect(refused).toMatchObject({
    state: 'failed',
    errorCode: 'parameter_invalid_empty',
  });
  expect(others).toStrictEqual([]);
  expect(await world.listOperations(userId)).toStrictEqual([
    refused,
    expect.objectContaining({ state: 'open' }),
  ]);
});

test('BIL-50 after a failed create of a Customer a sweep and a refresh start none, and the next checkout does', async () => {
  const world = await openWorld();
  const userId = newUser();
  world.fake.fail('/v1/customers', 'invalid_request');
  await world.startCheckout(userId);

  const report = await world.membership.reconcileBilling(() => undefined);
  await world.membership.refreshAccount(userId);
  const sentBefore = world.fake.count('POST', '/v1/customers');
  await world.redirect(userId);

  expect(report).toMatchObject({ due: 0, failures: {} });
  expect(sentBefore).toBe(1);
  expect(await world.listOperations(userId, 'customer')).toMatchObject([
    { state: 'failed' },
    { state: 'succeeded' },
  ]);
});

test.each([
  { status: 'past_due', kind: 'already_subscribed', asked: 0 },
  { status: 'canceled', kind: 'redirect', asked: 2 },
  { status: 'incomplete_expired', kind: 'redirect', asked: 2 },
])(
  'BIL-6 BIL-56 with a stored subscription that is $status a checkout is answered $kind',
  async ({ status, kind, asked }) => {
    const world = await openWorld();
    const { userId, session } = await world.subscribe(status);
    await world.deliver('checkout.session.completed', session);
    const before = world.fake.requests.length;

    const answer = await world.startCheckout(userId);

    expect(answer.kind).toBe(kind);
    expect(world.fake.requests).toHaveLength(before + asked);
  },
);

test('BIL-106 BIL-108 a second refresh at once shows a payment whose subscription the first could not read', async () => {
  const world = await openWorld();
  const { fake } = world;
  const userId = newUser();
  const id = sessionId(await world.redirect(userId));
  await world.ageOperations(userId, { expiresAt: ago('1 second') });
  // The subscriptions were last listed as this checkout was made, an hour ago.
  await world.ageCustomer(userId, ago('1 hour'));
  // The person pays just before Stripe is asked for the session, and then only the reading of
  // the subscription fails.
  const answer = fake.answer.bind(fake);
  vi.spyOn(fake, 'answer').mockImplementation(async (request) => {
    const isSession = request.url.endsWith(`${SESSIONS}/${id}`);
    if (isSession && must(fake.sessions.get(id)).status === 'open') {
      fake.completeCheckout(id, { priceId: PRICE });
      fake.fail('/v1/subscriptions/', 'server_error');
    }
    return await answer(request);
  });

  const first = await world.membership.refreshAccount(userId);
  const second = await world.membership.refreshAccount(userId);

  expect(first.unconfirmed).toBe(true);
  expect(second).toMatchObject({
    membership: 'member',
    canSubscribe: false,
    unconfirmed: false,
  });
});
