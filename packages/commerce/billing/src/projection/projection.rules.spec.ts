import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  currentSubscription,
  hasEnded,
  projectionOwner,
  subscriptionFacts,
} from './projection.rules.js';

test('BIL-17 it belongs to the mapped account, never to a live-mode, unmapped or other account', () => {
  const of = (userId: string) => ({
    livemode: false,
    metadata: { storyhand_user_id: userId },
  });
  const unnamed = { livemode: false, metadata: null };
  assert.deepEqual(projectionOwner(of('u_1'), 'u_1'), { userId: 'u_1' });
  assert.deepEqual(projectionOwner(unnamed, 'u_1'), { userId: 'u_1' });
  assert.deepEqual(projectionOwner({ ...of('u_1'), livemode: true }, 'u_1'), {
    outcome: 'livemode_refused',
  });
  assert.deepEqual(projectionOwner(of('u_1'), undefined), {
    outcome: 'unmapped_customer',
  });
  assert.deepEqual(projectionOwner(of('u_2'), 'u_1'), {
    outcome: 'owner_mismatch',
  });
});

test('BIL-16 it keeps the subscription as Stripe says it is, with the offer only for the offer’s Price', () => {
  const subscription = {
    status: 'canceled',
    cancel_at_period_end: true,
    ended_at: 1_800_000_000,
    latest_invoice: 'in_1',
    items: {
      data: [{ price: { id: 'price_1' }, current_period_end: 1_900_000_000 }],
    },
  } as const;
  const facts = subscriptionFacts(subscription, 'price_1');
  assert.deepEqual(facts, {
    stripePriceId: 'price_1',
    offerId: 'membership-monthly',
    status: 'canceled',
    currentPeriodEnd: new Date(1_900_000_000_000),
    cancelAtPeriodEnd: true,
    endedAt: new Date(1_800_000_000_000),
    latestInvoiceId: 'in_1',
  });
  assert.deepEqual(subscriptionFacts(subscription, 'price_2'), {
    ...facts,
    offerId: null,
  });
});

test('BIL-16 what a subscription does not have is kept as none', () => {
  assert.deepEqual(
    subscriptionFacts(
      {
        status: 'incomplete',
        cancel_at_period_end: false,
        ended_at: null,
        latest_invoice: null,
        items: { data: [] },
      },
      'price_1',
    ),
    {
      stripePriceId: null,
      offerId: null,
      status: 'incomplete',
      currentPeriodEnd: null,
      cancelAtPeriodEnd: false,
      endedAt: null,
      latestInvoiceId: null,
    },
  );
});

test('BIL-6 only a canceled or incomplete_expired subscription has ended', () => {
  for (const [status, ended] of [
    ['canceled', true],
    ['incomplete_expired', true],
    ['active', false],
    ['trialing', false],
    ['incomplete', false],
    ['past_due', false],
    ['unpaid', false],
    ['paused', false],
  ] as const) {
    assert.equal(hasEnded({ status }), ended, status);
  }
});

test('BIL-21 a subscription that has not ended is shown before a newer one that has', () => {
  const ended = { status: 'canceled' };
  const older = { status: 'incomplete_expired' };
  const late = { status: 'past_due' };
  assert.equal(currentSubscription([ended, late]), late);
  assert.equal(currentSubscription([ended, older]), ended);
  assert.equal(currentSubscription([ended]), ended);
  assert.equal(currentSubscription([]), null);
});
