import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  checkoutRequest,
  checkoutStep,
  createdSession,
  readSession,
  resolvedSession,
} from './checkout.rules.js';

const NOW = Date.parse('2026-12-22T12:00:00Z');
const msAgo = (ms: number) => new Date(NOW - ms);
const MINUTE = 60_000;

describe('an operation in flight', () => {
  const pending = (ms: number) =>
    ({ state: 'pending', expiresAt: null, createdAt: msAgo(ms) }) as const;
  const open = (expiresAt: Date | null) =>
    ({ state: 'open', expiresAt, createdAt: msAgo(30 * MINUTE) }) as const;

  test('BIL-7 BIL-9 an open session is reused until a minute before it expires, then Stripe is asked', () => {
    assert.equal(checkoutStep(open(msAgo(-2 * MINUTE)), NOW), 'reuse');
    assert.equal(checkoutStep(open(msAgo(-MINUTE - 1)), NOW), 'reuse');
    assert.equal(checkoutStep(open(msAgo(-MINUTE)), NOW), 'ask_stripe');
    assert.equal(checkoutStep(open(msAgo(MINUTE)), NOW), 'ask_stripe');
    assert.equal(checkoutStep(open(null), NOW), 'ask_stripe');
  });

  test('BIL-8 BIL-35 a pending checkout is replayed for 25 minutes, then abandoned', () => {
    assert.equal(checkoutStep(pending(24 * MINUTE), NOW), 'replay');
    assert.equal(checkoutStep(pending(25 * MINUTE - 1), NOW), 'replay');
    assert.equal(checkoutStep(pending(25 * MINUTE), NOW), 'abandon');
  });
});

test('BIL-5 BIL-35 the request is for one of the offer, owned by the account, expiring an hour after the operation', () => {
  const owner = { storyhand_user_id: 'user_1' };
  assert.deepEqual(
    checkoutRequest({
      createdAt: new Date(1_800_000_000_999),
      customerId: 'cus_1',
      userId: 'user_1',
      priceId: 'price_1',
      returnUrl: 'https://storyhand.test/billing',
    }),
    {
      mode: 'subscription',
      customer: 'cus_1',
      line_items: [{ price: 'price_1', quantity: 1 }],
      client_reference_id: 'user_1',
      success_url: 'https://storyhand.test/billing?checkout=returned',
      cancel_url: 'https://storyhand.test/billing?checkout=cancelled',
      metadata: owner,
      subscription_data: { metadata: owner },
      expires_at: 1_800_003_600,
    },
  );
});

test('BIL-5 BIL-30 only a test-mode session of the requested Customer, with a URL, is handed out', () => {
  const session = {
    id: 'cs_1',
    livemode: false,
    customer: 'cus_1',
    url: 'https://pay.test',
    expires_at: 1_800_003_600,
  };
  assert.deepEqual(createdSession(session, 'cus_1'), {
    state: 'open',
    fields: {
      stripeObjectId: 'cs_1',
      url: 'https://pay.test',
      expiresAt: new Date(1_800_003_600_000),
    },
    result: { status: 'redirect', url: 'https://pay.test' },
  });
  for (const wrong of [
    { livemode: true },
    { customer: 'cus_2' },
    { customer: null },
    { url: null },
  ]) {
    assert.deepEqual(
      createdSession({ ...session, ...wrong }, 'cus_1'),
      {
        state: 'failed',
        fields: { errorCode: 'unexpected_session' },
        result: { status: 'failed', code: 'unexpected_session' },
      },
      JSON.stringify(wrong),
    );
  }
});

test('BIL-9 BIL-20 a complete session succeeds with its subscription, an expired one expires, an open one settles nothing', () => {
  assert.deepEqual(readSession({ status: 'complete', subscription: 'sub_1' }), {
    state: 'complete',
    settled: 'succeeded',
    subscriptionId: 'sub_1',
  });
  assert.deepEqual(readSession({ status: 'expired', subscription: null }), {
    state: 'expired',
    settled: 'expired',
    subscriptionId: null,
  });
  assert.deepEqual(readSession({ status: 'open', subscription: null }), {
    state: 'open',
    settled: null,
    subscriptionId: null,
  });
});

test('BIL-9 a complete session refuses another, an expired one makes way and an open one is returned', () => {
  assert.deepEqual(resolvedSession('complete', null), {
    status: 'already_subscribed',
  });
  assert.deepEqual(resolvedSession('expired', null), { status: 'expired' });
  assert.deepEqual(resolvedSession('open', 'https://pay.test'), {
    status: 'redirect',
    url: 'https://pay.test',
  });
});
