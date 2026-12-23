import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { accountView } from '../../src/membership/membership-view.rules.js';
import { checkoutStep } from '../../src/checkout/checkout.rules.js';
import {
  customerNotFound,
  customerStep,
} from '../../src/checkout/customer.rules.js';
import { afterEventError, eventObject } from '../../src/events/event.rules.js';
import { subscriptionFacts } from '../../src/projection/projection.mapper.js';
import {
  currentSubscription,
  projectionOwner,
} from '../../src/projection/projection.rules.js';
import { SAVED_SERVER_ERROR } from '../../src/stripe/stripe-error.rules.js';

const NOW = Date.parse('2026-12-22T12:00:00Z');
const minutesAgo = (minutes: number) => new Date(NOW - minutes * 60_000);
const inMinutes = (minutes: number) => minutesAgo(-minutes);

describe('an operation in flight', () => {
  const pending = (age: number) =>
    ({
      state: 'pending',
      expiresAt: null,
      createdAt: minutesAgo(age),
    }) as const;
  const open = (expiresAt: Date | null) =>
    ({ state: 'open', expiresAt, createdAt: minutesAgo(30) }) as const;

  test('BIL-7 BIL-9 an open session is reused until a minute before it expires, then Stripe is asked', () => {
    assert.equal(checkoutStep(open(inMinutes(2)), NOW), 'reuse');
    assert.equal(checkoutStep(open(inMinutes(1)), NOW), 'ask_stripe');
    assert.equal(checkoutStep(open(minutesAgo(1)), NOW), 'ask_stripe');
    assert.equal(checkoutStep(open(null), NOW), 'ask_stripe');
  });

  test('BIL-8 BIL-35 a pending checkout is replayed for 25 minutes, then abandoned', () => {
    assert.equal(checkoutStep(pending(24), NOW), 'replay');
    assert.equal(checkoutStep(pending(25), NOW), 'abandon');
  });

  test('BIL-4 BIL-35 a Customer create is replayed for 23 hours, unless its key holds a server error', () => {
    const created = (hours: number, errorCode: string | null = null) => ({
      createdAt: minutesAgo(hours * 60),
      errorCode,
    });
    assert.equal(customerStep(created(22), NOW), 'replay');
    assert.equal(customerStep(created(23), NOW), 'search');
    assert.equal(customerStep(created(0, SAVED_SERVER_ERROR), NOW), 'search');
  });

  test('BIL-4 BIL-35 a search that finds nothing is trusted 5 minutes after the last attempt', () => {
    const tried = (minutes: number) => ({ updatedAt: minutesAgo(minutes) });
    assert.equal(customerNotFound(tried(4), NOW), 'retry_later');
    assert.equal(customerNotFound(tried(5), NOW), 'abandoned');
  });
});

describe('an event', () => {
  test('BIL-15 only finished Checkout Sessions, subscriptions and invoices are read again', () => {
    for (const [type, kind] of [
      ['checkout.session.completed', 'session'],
      ['checkout.session.expired', 'session'],
      ['customer.subscription.deleted', 'subscription'],
      ['invoice.payment_failed', 'invoice'],
      ['checkout.session.async_payment_failed', undefined],
      ['customer.created', undefined],
      ['invoiceitem.created', undefined],
    ] as const) {
      const object = eventObject({ type, objectId: 'x_1' });
      assert.equal(object?.kind, kind, type);
    }
    assert.equal(eventObject({ type: 'invoice.paid', objectId: null }), null);
  });

  test('BIL-14 BIL-35 an error leaves it for a retry until the tenth attempt; a missing object ends it', () => {
    const error = new TypeError('a message with secret details');
    assert.deepEqual(afterEventError(9, error), {
      status: 'retry',
      code: 'TypeError',
    });
    assert.deepEqual(afterEventError(10, error), {
      status: 'failed',
      code: 'TypeError',
    });
    const missing = Object.assign(new Error('gone'), {
      type: 'StripeInvalidRequestError',
      code: 'resource_missing',
    });
    assert.deepEqual(afterEventError(10, missing), { status: 'gone' });
  });
});

describe('a projection', () => {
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
});

describe('the account view', () => {
  type Facts = Parameters<typeof accountView>[0];
  const nothing: Facts = {
    subscriptions: [],
    latestInvoice: undefined,
    checkouts: [],
    hasCustomer: false,
  };
  const view = (facts: Partial<Facts>) =>
    accountView({ ...nothing, ...facts }, NOW);
  const subscription = (
    values: Partial<Facts['subscriptions'][number]> = {},
  ) => ({
    stripeSubscriptionId: 'sub_1',
    userId: 'u_1',
    stripeCustomerId: 'cus_1',
    stripePriceId: 'price_1',
    offerId: 'membership-monthly',
    status: 'active',
    currentPeriodEnd: null,
    cancelAtPeriodEnd: false,
    endedAt: null,
    latestInvoiceId: null,
    livemode: false,
    syncTicket: 1n,
    syncedAt: minutesAgo(1),
    ...values,
  });

  test('BIL-21 an account without a subscription may subscribe and has nothing to manage', () => {
    assert.deepEqual(view({}), {
      mode: 'test',
      membership: 'not_member',
      subscription: null,
      latestInvoice: null,
      checkoutInProgress: false,
      canSubscribe: true,
      canManage: false,
    });
  });

  test('BIL-21 a subscription and its invoice are shown as they were projected', () => {
    const shown = view({
      subscriptions: [
        subscription({
          currentPeriodEnd: inMinutes(60),
          cancelAtPeriodEnd: true,
        }),
      ],
      latestInvoice: {
        stripeInvoiceId: 'in_1',
        stripeSubscriptionId: 'sub_1',
        userId: 'u_1',
        status: 'open',
        amountDue: 900,
        amountPaid: 0,
        currency: 'eur',
        livemode: false,
        syncTicket: 1n,
        syncedAt: minutesAgo(1),
      },
      hasCustomer: true,
    });
    assert.deepEqual(shown.subscription, {
      status: 'active',
      offer: 'membership-monthly',
      currentPeriodEnd: '2026-12-22T13:00:00.000Z',
      cancelAtPeriodEnd: true,
      endedAt: null,
    });
    assert.deepEqual(shown.latestInvoice, {
      status: 'open',
      amountDue: 900,
      amountPaid: 0,
      currency: 'eur',
    });
    assert.equal(shown.canManage, true);
  });

  test('BIL-16 BIL-22 only a paid-up subscription to the offer is a membership', () => {
    for (const [values, membership, canSubscribe] of [
      [{}, 'member', false],
      [{ status: 'trialing' }, 'member', false],
      [{ cancelAtPeriodEnd: true }, 'member', false],
      [{ status: 'past_due' }, 'not_member', false],
      [{ status: 'incomplete' }, 'not_member', false],
      [{ offerId: null }, 'not_member', false],
      [{ status: 'canceled' }, 'not_member', true],
      [{ status: 'incomplete_expired' }, 'not_member', true],
    ] as const) {
      const shown = view({ subscriptions: [subscription(values)] });
      const name = JSON.stringify(values);
      assert.equal(shown.membership, membership, name);
      assert.equal(shown.canSubscribe, canSubscribe, name);
    }
  });

  test('BIL-21 a subscription that has not ended is shown before a newer one that has', () => {
    const ended = subscription({ status: 'canceled' });
    const late = subscription({ status: 'past_due' });
    assert.equal(currentSubscription([ended, late]), late);
    assert.equal(currentSubscription([ended]), ended);
    assert.equal(currentSubscription([]), null);
  });

  test('BIL-21 a checkout is in progress while it is pending or its session is open, until the account subscribes', () => {
    for (const [state, expiresAt, inProgress] of [
      ['pending', null, true],
      ['open', inMinutes(10), true],
      ['open', minutesAgo(1), false],
      ['open', null, false],
    ] as const) {
      const checkouts = [{ state, expiresAt }];
      assert.equal(view({ checkouts }).checkoutInProgress, inProgress);
      assert.equal(
        view({ checkouts, subscriptions: [subscription()] }).checkoutInProgress,
        false,
      );
    }
  });
});
