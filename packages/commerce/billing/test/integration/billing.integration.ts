// Billing specification tests against a disposable PostgreSQL (DB_TEST_ADMIN_URL) and
// the in-memory fake Stripe, through the real Stripe SDK. No network beyond 127.0.0.1.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, test } from 'vitest';
import { findMembershipOffer } from '@offscreen/pricing';
import { createBillingParts } from '../../src/billing.module.js';
import { createTestDatabase } from '@offscreen/db/test-database';
import { must } from '../fixtures/must.js';
import { FakeStripe } from '../fixtures/fake-stripe.js';

const PRICE = 'price_membership';
const SECRET = 'whsec_test_secret';
const RETURN_URL = 'https://storyhand.test/account/billing';
const RECONCILE = resolve(
  import.meta.dirname,
  '../../dist/src/reconciling/reconcile.entry.js',
);

const sessionId = (url: string) => must(url.split('/').pop());

/** Billing over a database of its own and a Stripe of its own. */
async function createWorld() {
  const t = await createTestDatabase();
  const fake = new FakeStripe();
  const parts = createBillingParts({
    db: t.db,
    stripe: fake.client(),
    config: {
      secretKey: 'sk_test_fake',
      webhookSecret: SECRET,
      offer: must(findMembershipOffer({ STRIPE_MEMBERSHIP_PRICE_ID: PRICE })),
    },
  });
  const user = () => `user_${randomUUID().replaceAll('-', '')}`;
  const checkout = (userId: string) =>
    parts.checkout.startCheckout({ userId, returnUrl: RETURN_URL });

  async function redirect(userId: string): Promise<string> {
    const result = await checkout(userId);
    assert.ok(result.status === 'redirect', result.status);
    return result.url;
  }

  const receive = (event: { body: string; signature: string }) =>
    parts.stripeEvents.receiveEvent(Buffer.from(event.body), event.signature);

  /** A verified event that is stored and not yet processed. */
  async function store(type: string, object: Record<string, unknown>) {
    const event = fake.event(type, object, SECRET);
    assert.equal((await receive(event)).status, 'accepted');
    return event;
  }

  async function deliver(type: string, object: Record<string, unknown>) {
    const event = await store(type, object);
    return {
      event,
      processed: await parts.stripeEvents.processEvent(event.id),
    };
  }

  async function rows(sql: string, params: unknown[] = []) {
    return (await t.admin.query<Record<string, unknown>>(sql, params)).rows;
  }

  /** A user who completed Checkout in Stripe; no event delivered yet. */
  async function subscribed(status = 'active', invoiceStatus = 'paid') {
    const userId = user();
    const url = await redirect(userId);
    const subscription = fake.completeCheckout(sessionId(url), {
      priceId: PRICE,
      status,
      invoiceStatus,
    });
    return { userId, url, subscription };
  }

  /** Two calls that both reach the statement `holding` keeps them from, before either goes on. */
  async function race<T>(holding: string, call: () => Promise<T>) {
    await t.admin.query('begin');
    await t.admin.query(holding);
    const calls = Promise.allSettled([call(), call()]);
    try {
      await t.waitUntilBlocked(2);
    } finally {
      await t.admin.query('commit');
    }
    return (await calls).map((result) =>
      result.status === 'fulfilled' ? result.value : 'threw',
    );
  }

  return {
    t,
    fake,
    parts,
    user,
    checkout,
    redirect,
    receive,
    store,
    deliver,
    rows,
    subscribed,
    race,
  };
}

function dateOf(value: unknown): Date {
  assert.ok(value instanceof Date);
  return value;
}

// A sweep takes what is due for every account, so each case has a database of its own.
let world: Awaited<ReturnType<typeof createWorld>>;
beforeEach(async () => {
  world = await createWorld();
});
afterEach(async () => {
  await world.t.close();
});

describe('checkout', () => {
  test('BIL-3 BIL-5 a checkout stores the account’s one Customer and the operation as it was sent', async () => {
    const { fake, redirect, rows, user } = world;
    const userId = user();
    const session = must(fake.sessions.get(sessionId(await redirect(userId))));
    assert.deepEqual(
      await rows(`select user_id, stripe_customer_id from billing_customer`),
      [{ user_id: userId, stripe_customer_id: session.customer }],
    );
    const [op] = await rows(
      `select state, idempotency_key, created_at, expires_at from billing_operation where user_id = $1 and kind = 'checkout'`,
      [userId],
    );
    assert.equal(must(op).state, 'open');
    assert.equal(
      dateOf(must(op).expires_at).getTime() -
        dateOf(must(op).created_at).getTime(),
      3_600_000,
    );
    assert.equal(
      session.expires_at,
      dateOf(must(op).expires_at).getTime() / 1000,
    );
    assert.equal(
      must(fake.requests.findLast((r) => r.method === 'POST')).key,
      must(op).idempotency_key,
    );
  });

  test('BIL-3 a Customer mapped to one account is not mapped to another', async () => {
    const { rows, subscribed } = world;
    const { userId, subscription } = await subscribed();
    await assert.rejects(
      rows(
        `insert into billing_customer (user_id, stripe_customer_id) values ('user_other', $1)`,
        [subscription.customer],
      ),
      /billing_customer_stripe_customer_id_unique/,
    );
    assert.deepEqual(await rows(`select user_id from billing_customer`), [
      { user_id: userId },
    ]);
  });

  test('BIL-3 BIL-7 two submissions at once share one Customer and one Checkout Session', async () => {
    const { fake, checkout, race, redirect, user } = world;
    const userId = user();
    const results = await race(
      `select pg_advisory_xact_lock(hashtextextended('billing:${userId}', 0))`,
      () => checkout(userId),
    );
    const url = await redirect(userId);
    for (const result of results) {
      assert.ok(result !== 'threw');
      if (result.status === 'redirect') {
        assert.equal(result.url, url);
      } else {
        assert.equal(result.status, 'retry_later');
      }
    }
    assert.equal(fake.sessions.size, 1);
    assert.equal(fake.customers.size, 1);
  });

  test('BIL-8 a lost Checkout response is replayed with the same key and never makes a second session', async () => {
    const { fake, checkout, redirect, rows, user } = world;
    const userId = user();
    fake.fail('/v1/checkout/sessions', 'drop_after_effect');
    assert.equal((await checkout(userId)).status, 'retry_later');
    const [pending] = await rows(
      `select state, idempotency_key from billing_operation where user_id = $1 and kind = 'checkout'`,
      [userId],
    );
    assert.equal(must(pending).state, 'pending');
    const url = await redirect(userId);
    assert.deepEqual([...fake.sessions.keys()], [sessionId(url)]);
    assert.deepEqual(
      fake.requests
        .filter(
          (r) => r.method === 'POST' && r.path === '/v1/checkout/sessions',
        )
        .map((r) => r.key),
      [must(pending).idempotency_key, must(pending).idempotency_key],
    );
  });

  test('BIL-8 a deterministic Stripe refusal fails the operation; the next call starts a new one', async () => {
    const { fake, checkout, redirect, rows, user } = world;
    const userId = user();
    const operations = () =>
      rows(
        `select id, state from billing_operation where user_id = $1 and kind = 'checkout' order by state`,
        [userId],
      );
    fake.fail('/v1/checkout/sessions', 'invalid_request');
    const failed = await checkout(userId);
    assert.deepEqual(failed, {
      status: 'failed',
      code: 'parameter_invalid_empty',
    });
    const [refused, ...others] = await operations();
    assert.equal(refused?.state, 'failed');
    assert.deepEqual(others, []);
    await redirect(userId);
    const [kept, next, ...more] = await operations();
    assert.deepEqual(kept, refused);
    assert.equal(next?.state, 'open');
    assert.deepEqual(more, []);
  });
});

describe('webhooks', () => {
  test('BIL-20 a completed Checkout Session event succeeds its operation and makes the account a member', async () => {
    const { fake, parts, deliver, rows, subscribed } = world;
    const { userId, url } = await subscribed();
    const { processed } = await deliver(
      'checkout.session.completed',
      must(fake.sessions.get(sessionId(url))),
    );
    assert.deepEqual(processed, { status: 'processed', outcome: 'synced' });
    assert.deepEqual(
      await rows(`select state from billing_operation where kind = 'checkout'`),
      [{ state: 'succeeded' }],
    );
    assert.equal(
      (await parts.membership.readBilling(userId)).membership,
      'member',
    );
  });

  test('BIL-13 two deliveries of one event at once store it once and both are accepted', async () => {
    const { fake, race, receive, rows } = world;
    const event = fake.event('invoice.paid', { id: 'in_1' }, SECRET);
    // Lets both look for the event, and neither write it.
    const received = await race('lock table billing_event in share mode', () =>
      receive(event),
    );
    assert.deepEqual(
      received
        .map((r) =>
          typeof r === 'object' && r.status === 'accepted' ? r.duplicate : r,
        )
        .sort(),
      [false, true],
    );
    assert.deepEqual(await rows(`select stripe_event_id from billing_event`), [
      { stripe_event_id: event.id },
    ]);
  });

  test('BIL-14 two processors that reach an event at once claim it once', async () => {
    const { fake, parts, race, rows, store, subscribed } = world;
    const { subscription } = await subscribed();
    const event = await store('customer.subscription.created', subscription);
    const reads = fake.requests.length;
    const processed = await race(
      `select 1 from billing_event where stripe_event_id = '${event.id}' for update`,
      () => parts.stripeEvents.processEvent(event.id),
    );
    assert.deepEqual(
      processed.map((r) => (typeof r === 'object' ? r.status : r)).sort(),
      ['processed', 'skipped'],
    );
    assert.equal(fake.requests.length, reads + 1);
    assert.deepEqual(await rows(`select attempts from billing_event`), [
      { attempts: 1 },
    ]);
  });

  test('BIL-14 BIL-35 a claim holds for a minute and counts, so an event whose processes died fails after ten', async () => {
    const { t, fake, parts, store } = world;
    const event = await store('customer.subscription.updated', {
      id: 'sub_dead',
    });
    const claimedAgo = (age: string) =>
      t.admin.query(
        `update billing_event set attempts = 10, claimed_at = now() - $2::interval where stripe_event_id = $1`,
        [event.id, age],
      );
    await claimedAgo('30 seconds');
    assert.deepEqual(await parts.stripeEvents.processEvent(event.id), {
      status: 'skipped',
    });
    await claimedAgo('2 minutes');
    assert.deepEqual(await parts.stripeEvents.processEvent(event.id), {
      status: 'processed',
      outcome: 'failed',
    });
    assert.equal(fake.requests.length, 0);
  });
});

describe('projection', () => {
  test('BIL-18 BIL-19 a sync that started earlier never overwrites a later one, though it answers last', async () => {
    const { fake, parts, deliver, store, subscribed } = world;
    const { userId, subscription } = await subscribed();
    await deliver('customer.subscription.created', subscription);
    const shown = async () => {
      const view = await parts.membership.readBilling(userId);
      return [view.subscription?.status, view.latestInvoice?.status];
    };
    assert.deepEqual(await shown(), ['active', 'paid']);
    // The first sync reads `active` and `paid` and gets its answer only after the second one.
    const early = await store('customer.subscription.updated', subscription);
    const held = fake.hold(`/v1/subscriptions/${subscription.id}`);
    const late = parts.stripeEvents.processEvent(early.id);
    await held.read;
    subscription.status = 'past_due';
    must(fake.invoices.get(must(subscription.latest_invoice))).status = 'open';
    await deliver('customer.subscription.updated', subscription);
    assert.deepEqual(await shown(), ['past_due', 'open']);
    held.release();
    assert.deepEqual(await late, { status: 'processed', outcome: 'synced' });
    assert.deepEqual(await shown(), ['past_due', 'open']);
  });

  test('BIL-19 BIL-22 a paid active subscription is a membership with its invoice', async () => {
    const { fake, parts, deliver, subscribed } = world;
    const { userId, subscription } = await subscribed();
    await deliver(
      'invoice.paid',
      must(fake.invoices.get(must(subscription.latest_invoice))),
    );
    const view = await parts.membership.readBilling(userId);
    assert.equal(view.membership, 'member');
    assert.equal(view.subscription?.offer, 'membership-monthly');
    assert.equal(
      view.subscription.currentPeriodEnd,
      new Date(1_900_000_000_000).toISOString(),
    );
    assert.deepEqual(view.latestInvoice, {
      status: 'paid',
      amountDue: 900,
      amountPaid: 900,
      currency: 'eur',
    });
    assert.equal(view.canManage, true);
    assert.equal(view.canSubscribe, false);
    assert.equal(view.mode, 'test');
  });
});

describe('ownership', () => {
  test('BIL-10 BIL-21 another account sees nothing and cannot open the portal of a Customer it does not own', async () => {
    const { fake, parts, deliver, subscribed, user } = world;
    const { subscription } = await subscribed();
    await deliver('customer.subscription.created', subscription);
    const other = user();
    const view = await parts.membership.readBilling(other);
    assert.equal(view.membership, 'not_member');
    assert.equal(view.subscription, null);
    assert.equal(view.latestInvoice, null);
    assert.equal(view.canManage, false);
    assert.deepEqual(
      await parts.checkout.openPortal({ userId: other, returnUrl: RETURN_URL }),
      { status: 'no_customer' },
    );
    assert.equal(fake.count('POST', '/v1/billing_portal/sessions'), 0);
  });
});

describe('reconciliation', () => {
  test('BIL-14 BIL-24 the sweep takes up an event whose processing failed', async () => {
    const { t, fake, parts, deliver, rows, subscribed } = world;
    const { subscription } = await subscribed();
    fake.fail('/v1/subscriptions/', 'server_error');
    const { processed } = await deliver(
      'customer.subscription.created',
      subscription,
    );
    assert.equal(processed.status, 'failed');
    const stored = `select processed_at is null as waiting, attempts, last_error, outcome from billing_event`;
    assert.deepEqual(await rows(stored), [
      { waiting: true, attempts: 1, last_error: 'api_error', outcome: null },
    ]);
    await t.admin.query(
      `update billing_event set received_at = now() - interval '2 minutes'`,
    );
    const { events } = await parts.membership.reconcileBilling();
    assert.deepEqual(events, { taken: 1, failures: [] });
    assert.deepEqual(await rows(stored), [
      {
        waiting: false,
        attempts: 2,
        last_error: 'api_error',
        outcome: 'synced',
      },
    ]);
  });

  test('BIL-24 an event that keeps failing never holds back one that was not tried', async () => {
    const { t, fake, parts, deliver, rows, store, subscribed } = world;
    const { subscription } = await subscribed();
    fake.fail('/v1/subscriptions/', 'server_error');
    await deliver('customer.subscription.updated', subscription);
    const untried = await store('customer.subscription.updated', subscription);
    await t.admin.query(
      `update billing_event set received_at = now() - case when stripe_event_id = $1 then interval '2 minutes' else interval '1 hour' end`,
      [untried.id],
    );
    await parts.membership.reconcileBilling(1);
    assert.deepEqual(
      await rows(
        `select stripe_event_id from billing_event where processed_at is not null`,
      ),
      [{ stripe_event_id: untried.id }],
    );
  });

  test('BIL-24 the sweep opens the session of a lost Checkout response', async () => {
    const { fake, parts, checkout, rows, user } = world;
    fake.fail('/v1/checkout/sessions', 'drop_after_effect');
    assert.equal((await checkout(user())).status, 'retry_later');
    const { operations } = await parts.membership.reconcileBilling();
    assert.deepEqual(operations, { taken: 1, failures: [] });
    assert.deepEqual(
      await rows(
        `select state, stripe_object_id from billing_operation where kind = 'checkout'`,
      ),
      [{ state: 'open', stripe_object_id: must([...fake.sessions.keys()][0]) }],
    );
  });

  test('BIL-9 BIL-24 the sweep finds that a session past its expiry was completed', async () => {
    const { t, parts, redirect, rows, subscribed, user } = world;
    const { userId } = await subscribed();
    await redirect(user());
    await t.admin.query(
      `update billing_operation set expires_at = now() - interval '1 minute' where user_id = $1`,
      [userId],
    );
    const { checkouts } = await parts.membership.reconcileBilling();
    assert.deepEqual(checkouts, { taken: 1, failures: [] });
    assert.deepEqual(
      await rows(
        `select state from billing_operation where user_id = $1 and kind = 'checkout'`,
        [userId],
      ),
      [{ state: 'succeeded' }],
    );
  });

  test('BIL-24 BIL-35 a sweep of one takes the Customer least recently synced', async () => {
    const { t, parts, subscribed } = world;
    const recent = await subscribed();
    const quiet = await subscribed();
    await t.admin.query(
      `update billing_customer set synced_at = now() - case when user_id = $1 then interval '1 hour' else interval '1 minute' end`,
      [quiet.userId],
    );
    assert.deepEqual((await parts.membership.reconcileBilling(1)).customers, {
      taken: 1,
      failures: [],
    });
    const membership = async ({ userId }: { userId: string }) =>
      (await parts.membership.readBilling(userId)).membership;
    assert.equal(await membership(quiet), 'member');
    assert.equal(await membership(recent), 'not_member');
  });

  // The built command, in processes of its own: about half a second for each start.
  test('BIL-25 the command prints one sweep and exits 0, or 1 when an item failed or no sweep could run', async () => {
    const { t, store } = world;
    const reconcile = (env: Record<string, string>) => {
      const { status, stdout, stderr } = spawnSync(
        process.execPath,
        [RECONCILE],
        { encoding: 'utf8', timeout: 8_000, env },
      );
      return { status, stdout: stdout.trim(), stderr: stderr.trim() };
    };
    const configured = {
      DATABASE_URL: t.urls.runtime,
      STRIPE_SECRET_KEY: 'sk_test_fake',
      STRIPE_WEBHOOK_SECRET: SECRET,
      STRIPE_MEMBERSHIP_PRICE_ID: PRICE,
    };
    const idle = { taken: 0, failures: [] };
    const report = (events: object) =>
      JSON.stringify({
        operations: idle,
        events,
        checkouts: idle,
        customers: idle,
      });
    assert.deepEqual(reconcile(configured), {
      status: 0,
      stdout: report(idle),
      stderr: '',
    });
    // Its ten claims died, so it is given up without asking Stripe.
    await store('customer.subscription.updated', { id: 'sub_dead' });
    await t.admin.query(
      `update billing_event set attempts = 10, received_at = now() - interval '1 hour'`,
    );
    assert.deepEqual(reconcile(configured), {
      status: 1,
      stdout: report({ taken: 1, failures: ['event_given_up'] }),
      stderr: '',
    });
    assert.deepEqual(reconcile({ DATABASE_URL: t.urls.runtime }), {
      status: 1,
      stdout: '',
      stderr: 'billing is not configured',
    });
    const unreachable = reconcile({
      ...configured,
      DATABASE_URL: 'postgres://u:secret-canary@127.0.0.1:1/db',
    });
    assert.equal(unreachable.status, 1);
    assert.equal(unreachable.stdout, '');
    assert.match(unreachable.stderr, /^reconcile failed: /);
    assert.doesNotMatch(unreachable.stderr, /secret-canary/);
  });
});

describe('test mode grants nothing live', () => {
  test('BIL-30 the schema refuses a live-mode row', async () => {
    await assert.rejects(
      world.t.admin.query(
        `insert into billing_customer (user_id, stripe_customer_id, livemode) values ('u-live', 'cus_live', true)`,
      ),
      /billing_customer_livemode_check/,
    );
  });

  test('BIL-34 a membership changes no Usage or Entitlements row', async () => {
    const { deliver, rows, subscribed } = world;
    const tables = [
      'usage_account',
      'usage_freeze_change',
      'usage_limit',
      'usage_operation',
      'entitlement_feature',
      'entitlement_change',
    ];
    const count = async () =>
      Promise.all(
        tables.map(
          async (name) =>
            (await rows(`select count(*)::int as n from ${name}`))[0]?.n,
        ),
      );
    const before = await count();
    const { subscription } = await subscribed();
    await deliver('customer.subscription.created', subscription);
    assert.deepEqual(await count(), before);
  });
});
