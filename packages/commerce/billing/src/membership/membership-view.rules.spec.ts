import assert from 'node:assert/strict';
import { describe, test } from 'vitest';
import { accountView, isRecentlySynced } from './membership-view.rules.js';

const NOW = Date.parse('2026-12-22T12:00:00Z');
const minutesAgo = (minutes: number) => new Date(NOW - minutes * 60_000);
const inMinutes = (minutes: number) => minutesAgo(-minutes);

test('BIL-23 a Customer synced within the last 10 seconds is not read again', () => {
  assert.equal(isRecentlySynced(new Date(NOW - 9999), null, NOW), true);
  assert.equal(isRecentlySynced(new Date(NOW - 10_000), null, NOW), false);
  assert.equal(isRecentlySynced(null, null, NOW), false);
});

test('BIL-23 a sync from before the checkout in progress opened does not count', () => {
  const opened = new Date(NOW - 3000);
  assert.equal(isRecentlySynced(new Date(NOW - 3001), opened, NOW), false);
  assert.equal(isRecentlySynced(new Date(NOW - 2999), opened, NOW), true);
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

  test('BIL-21 an ended subscription shows when it ended, and another Price is no offer', () => {
    const shown = view({
      subscriptions: [
        subscription({
          status: 'canceled',
          offerId: null,
          endedAt: minutesAgo(60),
        }),
      ],
    });
    assert.deepEqual(shown.subscription, {
      status: 'canceled',
      offer: null,
      currentPeriodEnd: null,
      cancelAtPeriodEnd: false,
      endedAt: '2026-12-22T11:00:00.000Z',
    });
  });

  test('BIL-16 BIL-22 only a paid-up subscription to the offer is a membership', () => {
    for (const [values, membership, canSubscribe] of [
      [{}, 'member', false],
      [{ status: 'trialing' }, 'member', false],
      [{ cancelAtPeriodEnd: true }, 'member', false],
      [{ status: 'past_due' }, 'not_member', false],
      [{ status: 'incomplete' }, 'not_member', false],
      [{ status: 'unpaid' }, 'not_member', false],
      [{ status: 'paused' }, 'not_member', false],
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

  test('BIL-22 any paid-up subscription to the offer makes a member, whichever is shown', () => {
    const shown = view({
      subscriptions: [
        subscription({ status: 'past_due' }),
        subscription({ status: 'active' }),
      ],
    });
    assert.equal(shown.subscription?.status, 'past_due');
    assert.equal(shown.membership, 'member');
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
