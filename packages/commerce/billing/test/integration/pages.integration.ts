// Calls that meet on one checkout while Stripe is slow: the account never gets a second payment page.
import { sql } from 'drizzle-orm';
import { expect, onTestFinished, test, vi } from 'vitest';
import { ago, newUser, openWorld } from '../fixtures/billing-world.js';

const SESSIONS = '/v1/checkout/sessions';
const MINUTE_MS = 60_000;

test('BIL-171 BIL-172 a page that arrives after its operation was given up is not handed out, and the call gets the newer page', async () => {
  const world = await openWorld();
  const userId = newUser();
  const held = world.fake.hold(SESSIONS);
  const late = world.startCheckout(userId);
  await held.read;
  await world.ageOperations(userId, { createdAt: ago('25 minutes') });
  const url = await world.redirect(userId);
  held.release();

  const answer = await late;

  expect(answer).toStrictEqual({ kind: 'redirect', url });
  expect(await world.listOperations(userId)).toMatchObject([
    { state: 'abandoned', url: null },
    { state: 'open', url },
  ]);
});

test('BIL-171 a call that read the operation before its page was handed out does not give it up', async () => {
  const world = await openWorld();
  const userId = newUser();
  world.fake.fail(SESSIONS, 'drop_after_effect');
  await world.startCheckout(userId);
  onTestFinished(() => void vi.useRealTimers());

  // Holds the operation's row, so that both calls have read it before either writes it.
  const { calls } = await world.database.owner.transaction(async (tx) => {
    await tx.execute(sql`
      SELECT
        id
      FROM
        billing_operation
      WHERE
        user_id = ${userId}
        AND kind = 'checkout'
      FOR UPDATE
    `);
    const sending = world.startCheckout(userId);
    await world.database.waitUntilBlocked(1);
    // The second call finds the operation too old to be sent again.
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 25 * MINUTE_MS });
    const givingUp = world.startCheckout(userId);
    await world.database.waitUntilBlocked(2);
    return { calls: Promise.all([sending, givingUp]) };
  });
  const [first, second] = await calls;

  expect(second).toStrictEqual(first);
  expect(await world.listOperations(userId)).toMatchObject([{ state: 'open' }]);
});

test('BIL-171 a failure that arrives after the page was handed out does not give the operation up', async () => {
  const world = await openWorld();
  const userId = newUser();
  world.fake.fail(SESSIONS, 'server_error');
  const held = world.fake.hold(SESSIONS);
  const failing = world.startCheckout(userId);
  await held.read;
  const url = await world.redirect(userId);
  held.release();
  const failed = await failing;

  const next = await world.redirect(userId);

  expect(failed).toStrictEqual({ kind: 'retry_later' });
  expect(next).toBe(url);
  expect(await world.listOperations(userId)).toMatchObject([
    { state: 'open', url },
  ]);
});
