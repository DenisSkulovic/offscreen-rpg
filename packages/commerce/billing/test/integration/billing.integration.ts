// Billing specification tests against a disposable PostgreSQL (BILLING_TEST_ADMIN_URL) and
// the in-process fake Stripe server, through the real Stripe SDK. No network beyond 127.0.0.1.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, test } from 'node:test';
import { readMembershipOffer } from '@offscreen/pricing';
import {
  openPortal,
  processEvent,
  readBilling,
  receiveEvent,
  refreshAccount,
  startCheckout,
  type BillingDeps,
} from '../../src/index.js';
import { reconcileBilling } from '../../src/reconcile.js';
import {
  createTestDatabase,
  must,
  type TestDatabase,
} from '../fixtures/database.js';
import { FakeStripe, ownerOf } from '../fixtures/fake-stripe.js';

const PRICE = 'price_membership';
const SECRET = 'whsec_test_secret';
const RETURN_URL = 'https://storyhand.test/account/billing';

let t: TestDatabase;
let fake: FakeStripe;
let deps: BillingDeps;

before(async () => {
  t = await createTestDatabase();
  fake = new FakeStripe();
  await fake.start();
});
after(async () => {
  await fake.stop();
  await t.close();
});
beforeEach(() => {
  deps = {
    db: t.db,
    stripe: fake.client(),
    config: {
      secretKey: 'sk_test_fake',
      webhookSecret: SECRET,
      offer: must(readMembershipOffer({ STRIPE_MEMBERSHIP_PRICE_ID: PRICE })),
    },
  };
});

const user = () => `user_${randomUUID().replaceAll('-', '')}`;
const checkout = (userId: string) =>
  startCheckout(deps, { userId, returnUrl: RETURN_URL });
const sessionId = (url: string) => must(url.split('/').pop());

async function redirect(userId: string): Promise<string> {
  const result = await checkout(userId);
  assert.ok(result.status === 'redirect', result.status);
  return result.url;
}

async function deliver(
  type: string,
  object: Record<string, unknown>,
  options = {},
) {
  const event = fake.event(type, object, SECRET, options);
  const received = await receiveEvent(
    deps,
    Buffer.from(event.body),
    event.signature,
  );
  assert.equal(received.status, 'accepted');
  return { event, processed: await processEvent(deps, event.id) };
}

function dateOf(value: unknown): Date {
  assert.ok(value instanceof Date);
  return value;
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

describe('checkout', () => {
  test('BIL-3 BIL-5 one Customer per account and a subscription-mode hosted Checkout for the offer', async () => {
    const userId = user();
    const url = await redirect(userId);
    const session = must(fake.sessions.get(sessionId(url)));
    assert.equal(session.mode, 'subscription');
    assert.equal(session.price, PRICE);
    assert.equal(session.client_reference_id, userId);
    assert.equal(session.success_url, `${RETURN_URL}?checkout=returned`);
    assert.equal(session.cancel_url, `${RETURN_URL}?checkout=cancelled`);
    const customer = must(fake.customers.get(String(session.customer)));
    assert.deepEqual(customer.metadata, { storyhand_user_id: userId });
    const [op] = await rows(
      `select state, idempotency_key, created_at, expires_at from billing_operation where user_id = $1 and kind = 'checkout'`,
      [userId],
    );
    assert.equal(must(op).state, 'open');
    const created = dateOf(must(op).created_at).getTime();
    assert.equal(
      dateOf(must(op).expires_at).getTime() - Math.floor(created / 1000) * 1000,
      3_600_000,
    );
    assert.equal(session.expires_at, Math.floor(created / 1000) + 3600);
    const keys = fake.requests
      .filter((r) => r.method === 'POST')
      .map((r) => r.key);
    assert.ok(keys.includes(String(must(op).idempotency_key)));
    assert.deepEqual(
      await rows(
        `select stripe_customer_id from billing_customer where user_id = $1`,
        [userId],
      ),
      [{ stripe_customer_id: session.customer }],
    );
  });

  test('BIL-7 concurrent and repeated submissions share one Checkout Session', async () => {
    const userId = user();
    const before = fake.sessions.size;
    const results = await Promise.all(
      Array.from({ length: 5 }, () => checkout(userId)),
    );
    assert.deepEqual(
      results.filter(
        (r) => r.status !== 'redirect' && r.status !== 'retry_later',
      ),
      [],
    );
    const urls = new Set(
      results.flatMap((r) => (r.status === 'redirect' ? [r.url] : [])),
    );
    assert.ok(
      results.every(
        (r) => r.status === 'redirect' || r.status === 'retry_later',
      ),
    );
    assert.equal(urls.size, 1);
    assert.equal(await redirect(userId), [...urls][0]);
    assert.equal(fake.sessions.size, before + 1);
    assert.equal(
      [...fake.customers.values()].filter((c) => ownerOf(c) === userId).length,
      1,
    );
  });

  test('BIL-8 a lost Checkout response is replayed with the same key and never makes a second session', async () => {
    const userId = user();
    const before = fake.sessions.size;
    fake.fail('/v1/checkout/sessions', 'drop_after_effect', 2);
    assert.equal((await checkout(userId)).status, 'retry_later');
    const [pending] = await rows(
      `select state, idempotency_key from billing_operation where user_id = $1 and kind = 'checkout'`,
      [userId],
    );
    assert.equal(must(pending).state, 'pending');
    const url = await redirect(userId);
    assert.equal(fake.sessions.size, before + 1);
    const posts = fake.requests.filter(
      (r) =>
        r.method === 'POST' &&
        r.path === '/v1/checkout/sessions' &&
        r.key === must(pending).idempotency_key,
    );
    assert.ok(posts.length >= 2);
    assert.ok(fake.sessions.has(sessionId(url)));
  });

  test('BIL-4 BIL-8 a lost Customer response is replayed with its key', async () => {
    const userId = user();
    fake.fail('/v1/customers', 'drop_after_effect', 2);
    assert.equal((await checkout(userId)).status, 'retry_later');
    await redirect(userId);
    const mine = [...fake.customers.values()].filter(
      (c) => ownerOf(c) === userId,
    );
    assert.equal(mine.length, 1);
  });

  test('BIL-4 past the key retention window the Customer is found by search, not created again', async () => {
    const userId = user();
    fake.fail('/v1/customers', 'drop_after_effect', 2);
    assert.equal((await checkout(userId)).status, 'retry_later');
    await t.admin.query(
      `update billing_operation set created_at = now() - interval '24 hours' where user_id = $1 and kind = 'customer'`,
      [userId],
    );
    const creates = fake.count('POST', '/v1/customers');
    await redirect(userId);
    assert.equal(fake.count('POST', '/v1/customers'), creates);
    assert.equal(fake.count('GET', '/v1/customers/search') > 0, true);
    const [op] = await rows(
      `select state from billing_operation where user_id = $1 and kind = 'customer'`,
      [userId],
    );
    assert.equal(must(op).state, 'succeeded');
  });

  test('BIL-8 a pending checkout past 25 minutes is abandoned and the next call starts anew', async () => {
    const userId = user();
    fake.fail('/v1/checkout/sessions', 'drop_after_effect', 2);
    assert.equal((await checkout(userId)).status, 'retry_later');
    await t.admin.query(
      `update billing_operation set created_at = now() - interval '26 minutes' where user_id = $1 and kind = 'checkout'`,
      [userId],
    );
    await redirect(userId);
    const states = (
      await rows(
        `select state from billing_operation where user_id = $1 and kind = 'checkout' order by created_at`,
        [userId],
      )
    ).map((r) => r.state);
    assert.deepEqual(states, ['abandoned', 'open']);
  });

  test('BIL-8 a server error Stripe saved under the key abandons the checkout; the next call starts anew', async () => {
    const userId = user();
    fake.fail('/v1/checkout/sessions', 'server_error');
    assert.equal((await checkout(userId)).status, 'retry_later');
    await redirect(userId);
    const states = (
      await rows(
        `select state from billing_operation where user_id = $1 and kind = 'checkout' order by created_at`,
        [userId],
      )
    ).map((r) => r.state);
    assert.deepEqual(states, ['abandoned', 'open']);
  });

  test('BIL-4 a Customer create answered with a saved server error is resolved by search, never replayed', async () => {
    const userId = user();
    fake.fail('/v1/customers', 'server_error');
    assert.equal((await checkout(userId)).status, 'retry_later');
    const creates = fake.count('POST', '/v1/customers');
    const searches = fake.count('GET', '/v1/customers/search');
    // The search may lag: nothing found within 5 minutes of the last attempt keeps waiting.
    assert.equal((await checkout(userId)).status, 'retry_later');
    assert.equal(fake.count('POST', '/v1/customers'), creates);
    assert.equal(fake.count('GET', '/v1/customers/search'), searches + 1);
    await t.admin.query(
      `update billing_operation set updated_at = now() - interval '6 minutes' where user_id = $1 and kind = 'customer'`,
      [userId],
    );
    await redirect(userId);
    const states = (
      await rows(
        `select state from billing_operation where user_id = $1 and kind = 'customer' order by created_at`,
        [userId],
      )
    ).map((r) => r.state);
    assert.deepEqual(states, ['abandoned', 'succeeded']);
    assert.equal(
      [...fake.customers.values()].filter((c) => ownerOf(c) === userId).length,
      1,
    );
  });

  test('BIL-4 BIL-23 BIL-24 refreshing and reconciling never create a Customer', async () => {
    const userId = user();
    fake.fail('/v1/customers', 'server_error');
    assert.equal((await checkout(userId)).status, 'retry_later');
    await t.admin.query(
      `update billing_operation set updated_at = now() - interval '6 minutes', created_at = now() - interval '24 hours' where user_id = $1`,
      [userId],
    );
    const seen = fake.requests.length;
    assert.equal((await refreshAccount(deps, userId)).canManage, false);
    assert.equal(fake.requests.length, seen);
    await reconcileBilling(deps, { limit: 500 });
    const [op] = await rows(
      `select state from billing_operation where user_id = $1 and kind = 'customer'`,
      [userId],
    );
    assert.equal(must(op).state, 'abandoned');
    assert.equal(
      [...fake.customers.values()].filter((c) => ownerOf(c) === userId).length,
      0,
    );
  });

  test('BIL-8 a deterministic Stripe refusal fails the operation; the next call starts a new one', async () => {
    const userId = user();
    fake.fail('/v1/checkout/sessions', 'invalid_request');
    const failed = await checkout(userId);
    assert.deepEqual(failed, {
      status: 'failed',
      code: 'parameter_invalid_empty',
    });
    await redirect(userId);
    const states = (
      await rows(
        `select state from billing_operation where user_id = $1 and kind = 'checkout' order by created_at`,
        [userId],
      )
    ).map((r) => r.state);
    assert.deepEqual(states, ['failed', 'open']);
  });

  test('BIL-6 an account with a subscription that has not ended cannot start another', async () => {
    const { userId, subscription } = await subscribed();
    await deliver('customer.subscription.created', subscription);
    assert.deepEqual(await checkout(userId), { status: 'already_subscribed' });
  });

  test('BIL-6 a subscription Stripe has but whose events never arrived also refuses', async () => {
    const userId = user();
    const url = await redirect(userId);
    fake.completeCheckout(sessionId(url), { priceId: PRICE });
    await t.admin.query(
      `update billing_operation set state = 'expired' where user_id = $1 and kind = 'checkout'`,
      [userId],
    );
    const before = fake.sessions.size;
    assert.deepEqual(await checkout(userId), { status: 'already_subscribed' });
    assert.equal(fake.sessions.size, before);
  });

  test('BIL-9 an expired-by-clock session that completed syncs its subscription instead of a new session', async () => {
    const userId = user();
    const url = await redirect(userId);
    fake.completeCheckout(sessionId(url), { priceId: PRICE });
    await t.admin.query(
      `update billing_operation set expires_at = now() - interval '1 minute' where user_id = $1`,
      [userId],
    );
    assert.deepEqual(await checkout(userId), { status: 'already_subscribed' });
    assert.equal((await readBilling(deps, userId)).membership, 'member');
  });
});

describe('webhooks', () => {
  test('BIL-11 a missing, wrong or tampered signature is refused and nothing is stored', async () => {
    const event = fake.event(
      'customer.subscription.updated',
      { id: 'sub_x', object: 'subscription' },
      SECRET,
    );
    const wrong = fake.event(
      'customer.subscription.updated',
      { id: 'sub_x' },
      'whsec_other',
    );
    for (const [body, signature] of [
      [event.body, undefined],
      [event.body, wrong.signature],
      [event.body.replace('sub_x', 'sub_y'), event.signature],
    ] as const) {
      assert.deepEqual(await receiveEvent(deps, Buffer.from(body), signature), {
        status: 'invalid_signature',
      });
    }
    assert.deepEqual(
      await rows(`select 1 from billing_event where stripe_event_id = $1`, [
        event.id,
      ]),
      [],
    );
  });

  test('BIL-12 a live-mode event is refused and nothing is stored', async () => {
    const event = fake.event(
      'customer.subscription.updated',
      { id: 'sub_live' },
      SECRET,
      { livemode: true },
    );
    assert.deepEqual(
      await receiveEvent(deps, Buffer.from(event.body), event.signature),
      { status: 'livemode_refused' },
    );
    assert.deepEqual(
      await rows(`select 1 from billing_event where stripe_event_id = $1`, [
        event.id,
      ]),
      [],
    );
  });

  test('BIL-13 BIL-14 BIL-20 a repeated event is stored once and fulfils once', async () => {
    const { userId, url } = await subscribed();
    const session = must(fake.sessions.get(sessionId(url)));
    const first = await deliver('checkout.session.completed', session);
    assert.deepEqual(first.processed, {
      status: 'processed',
      outcome: 'synced',
    });
    const again = await receiveEvent(
      deps,
      Buffer.from(first.event.body),
      first.event.signature,
    );
    assert.deepEqual(again, {
      status: 'accepted',
      eventId: first.event.id,
      duplicate: true,
    });
    assert.deepEqual(await processEvent(deps, first.event.id), {
      status: 'skipped',
    });
    assert.equal(
      (
        await rows(`select 1 from billing_subscription where user_id = $1`, [
          userId,
        ])
      ).length,
      1,
    );
    assert.equal(
      (
        await rows(`select 1 from billing_event where stripe_event_id = $1`, [
          first.event.id,
        ])
      ).length,
      1,
    );
    const [op] = await rows(
      `select state from billing_operation where user_id = $1 and kind = 'checkout'`,
      [userId],
    );
    assert.equal(must(op).state, 'succeeded');
    const view = await readBilling(deps, userId);
    assert.equal(view.membership, 'member');
    assert.equal(view.checkoutInProgress, false);
  });

  test('BIL-13 BIL-31 an event is stored without its payload', async () => {
    const { subscription } = await subscribed();
    const { event } = await deliver(
      'customer.subscription.created',
      subscription,
    );
    const columns = (
      await rows(
        `select column_name from information_schema.columns where table_name = 'billing_event'`,
      )
    ).map((r) => r.column_name);
    assert.ok(
      !columns.some((c) => ['payload', 'data', 'body'].includes(String(c))),
    );
    assert.equal(
      (
        await rows(
          `select object_id from billing_event where stripe_event_id = $1`,
          [event.id],
        )
      )[0]?.object_id,
      subscription.id,
    );
  });

  test('BIL-16 BIL-18 out-of-order events cannot regress the projection: state comes from Stripe', async () => {
    const { userId, subscription } = await subscribed();
    const stale = structuredClone(subscription);
    subscription.status = 'canceled';
    subscription.ended_at = 1_800_000_000;
    await deliver('customer.subscription.deleted', subscription);
    await deliver('customer.subscription.created', stale);
    await deliver('customer.subscription.updated', stale);
    const view = await readBilling(deps, userId);
    assert.equal(view.membership, 'not_member');
    assert.equal(view.subscription?.status, 'canceled');
    assert.equal(view.canSubscribe, true);
  });

  test('BIL-18 a sync that started earlier never overwrites a later one, though it answers last', async () => {
    const { userId, subscription } = await subscribed();
    await deliver('customer.subscription.created', subscription);
    // The first sync reads `active` and is answered late; meanwhile Stripe says `past_due`.
    fake.fail(`/v1/subscriptions/${subscription.id}`, 'slow');
    const early = fake.event(
      'customer.subscription.updated',
      subscription,
      SECRET,
    );
    await receiveEvent(deps, Buffer.from(early.body), early.signature);
    const slow = processEvent(deps, early.id);
    await new Promise((resolve) => setTimeout(resolve, 30));
    subscription.status = 'past_due';
    await deliver('customer.subscription.updated', subscription);
    assert.equal(
      (await readBilling(deps, userId)).subscription?.status,
      'past_due',
    );
    assert.deepEqual(await slow, { status: 'processed', outcome: 'synced' });
    assert.equal(
      (await readBilling(deps, userId)).subscription?.status,
      'past_due',
    );
  });

  test('BIL-14 an object Stripe no longer has ends the event as gone', async () => {
    const { processed } = await deliver('invoice.deleted', {
      id: 'in_missing',
      object: 'invoice',
    });
    assert.deepEqual(processed, { status: 'processed', outcome: 'gone' });
  });

  test('BIL-14 BIL-35 each claim counts, so an event whose processes died fails after ten', async () => {
    const event = fake.event(
      'customer.subscription.updated',
      { id: 'sub_dead' },
      SECRET,
    );
    await receiveEvent(deps, Buffer.from(event.body), event.signature);
    await t.admin.query(
      `update billing_event set attempts = 10, claimed_at = now() - interval '2 minutes' where stripe_event_id = $1`,
      [event.id],
    );
    const reads = fake.requests.length;
    assert.deepEqual(await processEvent(deps, event.id), {
      status: 'processed',
      outcome: 'failed',
    });
    assert.equal(fake.requests.length, reads);
  });

  test('BIL-14 BIL-24 a failed processing attempt is retried by the sweep', async () => {
    const { userId, subscription } = await subscribed();
    fake.fail('/v1/subscriptions/', 'server_error');
    const { event, processed } = await deliver(
      'customer.subscription.created',
      subscription,
    );
    assert.equal(processed.status, 'failed');
    const [stored] = await rows(
      `select processed_at, attempts, last_error from billing_event where stripe_event_id = $1`,
      [event.id],
    );
    assert.equal(must(stored).processed_at, null);
    assert.equal(must(stored).attempts, 1);
    assert.equal(must(stored).last_error, 'api_error');
    await t.admin.query(
      `update billing_event set received_at = now() - interval '2 minutes' where stripe_event_id = $1`,
      [event.id],
    );
    const counts = await reconcileBilling(deps, { limit: 500 });
    assert.ok(counts.events >= 1);
    assert.equal((await readBilling(deps, userId)).membership, 'member');
  });

  test('BIL-15 an unhandled event type is ignored', async () => {
    const { processed } = await deliver('customer.created', {
      id: 'cus_x',
      object: 'customer',
    });
    assert.deepEqual(processed, { status: 'processed', outcome: 'ignored' });
  });
});

describe('projection', () => {
  test('BIL-19 BIL-22 a paid active subscription is a membership with its invoice', async () => {
    const { userId, subscription } = await subscribed();
    await deliver(
      'invoice.paid',
      must(fake.invoices.get(must(subscription.latest_invoice))),
    );
    const view = await readBilling(deps, userId);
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

  test('BIL-22 a failed first payment is not a membership', async () => {
    const { userId, subscription } = await subscribed('incomplete', 'open');
    await deliver(
      'invoice.payment_failed',
      must(fake.invoices.get(must(subscription.latest_invoice))),
    );
    const view = await readBilling(deps, userId);
    assert.equal(view.membership, 'not_member');
    assert.equal(view.subscription?.status, 'incomplete');
    assert.equal(view.latestInvoice?.amountPaid, 0);
    assert.equal(view.canSubscribe, false);
  });

  test('BIL-22 a failed renewal (past_due) is not a membership', async () => {
    const { userId, subscription } = await subscribed();
    subscription.status = 'past_due';
    await deliver('customer.subscription.updated', subscription);
    assert.equal((await readBilling(deps, userId)).membership, 'not_member');
  });

  test('BIL-16 a cancellation at period end stays a membership until it ends', async () => {
    const { userId, subscription } = await subscribed();
    subscription.cancel_at_period_end = true;
    await deliver('customer.subscription.updated', subscription);
    const view = await readBilling(deps, userId);
    assert.equal(view.membership, 'member');
    assert.equal(view.subscription?.cancelAtPeriodEnd, true);
  });

  test('BIL-16 a subscription of another Price is projected without the offer and is no membership', async () => {
    const { userId, subscription } = await subscribed();
    must(subscription.items.data[0]).price.id = 'price_other';
    await deliver('customer.subscription.updated', subscription);
    const view = await readBilling(deps, userId);
    assert.equal(view.subscription?.offer, null);
    assert.equal(view.membership, 'not_member');
  });
});

describe('ownership', () => {
  test('BIL-17 a subscription of an unmapped Customer is not projected', async () => {
    const orphan = fake.subscription({
      customer: 'cus_unmapped',
      priceId: PRICE,
      status: 'active',
    });
    const { processed } = await deliver(
      'customer.subscription.created',
      orphan,
    );
    assert.deepEqual(processed, {
      status: 'processed',
      outcome: 'unmapped_customer',
    });
    assert.deepEqual(
      await rows(
        `select 1 from billing_subscription where stripe_subscription_id = $1`,
        [orphan.id],
      ),
      [],
    );
  });

  test('BIL-17 metadata naming another account is refused, and neither account gains it', async () => {
    const a = await subscribed();
    const b = user();
    a.subscription.metadata = { storyhand_user_id: b };
    const { processed } = await deliver(
      'customer.subscription.created',
      a.subscription,
    );
    assert.deepEqual(processed, {
      status: 'processed',
      outcome: 'owner_mismatch',
    });
    assert.equal((await readBilling(deps, a.userId)).membership, 'not_member');
    assert.equal((await readBilling(deps, b)).membership, 'not_member');
  });

  test('BIL-10 BIL-21 another account sees nothing and cannot open the portal of a Customer it does not own', async () => {
    const a = await subscribed();
    await deliver('customer.subscription.created', a.subscription);
    const b = user();
    const view = await readBilling(deps, b);
    assert.equal(view.subscription, null);
    assert.equal(view.canManage, false);
    assert.deepEqual(
      await openPortal(deps, { userId: b, returnUrl: RETURN_URL }),
      { status: 'no_customer' },
    );
    const portal = await openPortal(deps, {
      userId: a.userId,
      returnUrl: RETURN_URL,
    });
    assert.equal(portal.status, 'redirect');
    const [mapped] = await rows(
      `select stripe_customer_id from billing_customer where user_id = $1`,
      [a.userId],
    );
    assert.equal(a.subscription.customer, must(mapped).stripe_customer_id);
  });

  test('BIL-10 a Portal session Stripe fails is retry_later when unknown, failed when refused', async () => {
    const { userId } = await subscribed();
    fake.fail('/v1/billing_portal/sessions', 'server_error');
    assert.deepEqual(
      await openPortal(deps, { userId, returnUrl: RETURN_URL }),
      { status: 'retry_later' },
    );
    fake.fail('/v1/billing_portal/sessions', 'invalid_request');
    assert.deepEqual(
      await openPortal(deps, { userId, returnUrl: RETURN_URL }),
      { status: 'failed', code: 'parameter_invalid_empty' },
    );
  });
});

describe('reconciliation', () => {
  test('BIL-23 a missed webhook is recovered when the browser returns, from Stripe and not from the URL', async () => {
    const userId = user();
    await redirect(userId);
    assert.equal((await refreshAccount(deps, userId)).membership, 'not_member');
    const [op] = await rows(
      `select stripe_object_id from billing_operation where user_id = $1 and kind = 'checkout'`,
      [userId],
    );
    fake.completeCheckout(String(must(op).stripe_object_id), {
      priceId: PRICE,
    });
    await t.admin.query(
      `update billing_customer set synced_at = now() - interval '1 minute' where user_id = $1`,
      [userId],
    );
    assert.equal((await refreshAccount(deps, userId)).membership, 'member');
  });

  test('BIL-23 a refresh within 10 seconds of the last sync makes no Stripe call', async () => {
    const { userId } = await subscribed();
    await refreshAccount(deps, userId);
    const calls = fake.requests.length;
    await refreshAccount(deps, userId);
    assert.equal(fake.requests.length, calls);
  });

  test('BIL-24 the sweep recovers missed events and a lost Checkout response', async () => {
    const quiet = await subscribed();
    const lost = user();
    fake.fail('/v1/checkout/sessions', 'drop_after_effect', 2);
    assert.equal((await checkout(lost)).status, 'retry_later');
    await t.admin.query(
      `update billing_customer set synced_at = null where user_id = $1`,
      [quiet.userId],
    );
    const counts = await reconcileBilling(deps, { limit: 500 });
    assert.ok(counts.operations >= 1 && counts.customers >= 1);
    assert.equal((await readBilling(deps, quiet.userId)).membership, 'member');
    const [op] = await rows(
      `select state from billing_operation where user_id = $1 and kind = 'checkout'`,
      [lost],
    );
    assert.equal(must(op).state, 'open');
  });

  test('BIL-35 the sweep limit is bounded, 25 by default', async () => {
    for (const limit of [0, 501, 1.5]) {
      await assert.rejects(() => reconcileBilling(deps, { limit }), RangeError);
    }
    const counts = await reconcileBilling(deps);
    for (const count of Object.values(counts)) {
      assert.ok(count <= 25);
    }
    // Earlier tests left more than 25 Customers, so the default bound is what stops the sweep.
    assert.equal(counts.customers, 25);
  });
});

describe('test mode grants nothing live', () => {
  test('BIL-17 BIL-30 a live-mode object is never projected, and the schema refuses one', async () => {
    const { subscription } = await subscribed();
    subscription.livemode = true;
    const { processed } = await deliver(
      'customer.subscription.updated',
      subscription,
    );
    assert.deepEqual(processed, {
      status: 'processed',
      outcome: 'livemode_refused',
    });
    await assert.rejects(
      t.admin.query(
        `insert into billing_customer (user_id, stripe_customer_id, livemode) values ('u-live', 'cus_live', true)`,
      ),
      /billing_customer_livemode_check/,
    );
  });

  test('BIL-34 a membership changes no Usage or Entitlements row', async () => {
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
