import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { openPortal, readBilling, refreshAccount } from '../../src/index.js';
import { reconcileBilling } from '../../src/reconcile.js';
import { FakeStripe } from '../fixtures/fake-stripe.js';
import {
  billing,
  inFlight,
  inMinutes,
  keepsPending,
  mapping,
  moves,
  operationRow,
  RETURN_URL,
  subscriptionRow,
  synced,
  ticket,
  USER,
} from '../fixtures/facts.js';

type Facts = Parameters<typeof billing>[0];

const subscriptions = (...rows: ReturnType<typeof subscriptionRow>[]) => ({
  statement: /^select .* from "billing_subscription" where .* order by/,
  answer: rows,
});
const invoice = {
  statement: /^select .* from "billing_invoice" where/,
  values: ['in_1', USER],
  answer: [
    {
      stripe_invoice_id: 'in_1',
      stripe_subscription_id: 'sub_1',
      user_id: USER,
      status: 'paid',
      amount_due: '900',
      amount_paid: '900',
      currency: 'eur',
      livemode: false,
      sync_ticket: '1',
      synced_at: inMinutes(0),
    },
  ],
};
const checkouts = (
  ...rows: { state: string; expires_at: string | null }[]
) => ({
  statement: /^select "state", "expires_at" from "billing_operation" where/,
  answer: rows,
});
const read = (facts: Facts) => readBilling(billing(facts).deps, USER);

/** What the view reads for an account that never subscribed. */
const NOTHING: Facts = [subscriptions(), checkouts(), mapping(null)];
const NOTHING_VIEW = {
  mode: 'test',
  membership: 'not_member',
  subscription: null,
  latestInvoice: null,
  checkoutInProgress: false,
  canSubscribe: true,
  canManage: false,
};

describe('the account view', () => {
  test('BIL-21 an account without a subscription may subscribe and has nothing to manage', async () => {
    assert.deepEqual(await read(NOTHING), NOTHING_VIEW);
  });

  test('BIL-19 BIL-22 a paid active subscription is a membership with its invoice', async () => {
    const view = await read([
      subscriptions(
        subscriptionRow({
          currentPeriodEnd: '2030-03-17T17:46:40.000Z',
          latestInvoiceId: 'in_1',
        }),
      ),
      invoice,
      mapping(),
    ]);
    assert.deepEqual(view, {
      mode: 'test',
      membership: 'member',
      subscription: {
        status: 'active',
        offer: 'membership-monthly',
        currentPeriodEnd: '2030-03-17T17:46:40.000Z',
        cancelAtPeriodEnd: false,
        endedAt: null,
      },
      latestInvoice: {
        status: 'paid',
        amountDue: 900,
        amountPaid: 900,
        currency: 'eur',
      },
      checkoutInProgress: false,
      canSubscribe: false,
      canManage: true,
    });
  });

  test('BIL-16 BIL-22 only a paid-up subscription to the offer is a membership', async () => {
    for (const [values, membership, canSubscribe] of [
      [{ status: 'trialing' }, 'member', false],
      [{ cancelAtPeriodEnd: true }, 'member', false],
      [{ status: 'past_due' }, 'not_member', false],
      [{ status: 'incomplete' }, 'not_member', false],
      [{ offerId: null }, 'not_member', false],
      [
        { status: 'canceled', endedAt: '2027-01-15T08:00:00.000Z' },
        'not_member',
        true,
      ],
    ] as const) {
      const view = await read([
        subscriptions(subscriptionRow(values)),
        ...(canSubscribe ? [checkouts()] : []),
        mapping(),
      ]);
      assert.equal(view.membership, membership, JSON.stringify(values));
      assert.equal(view.canSubscribe, canSubscribe, JSON.stringify(values));
    }
  });

  test('BIL-21 a subscription that has not ended is shown before a newer one that has', async () => {
    const view = await read([
      subscriptions(
        subscriptionRow({ status: 'canceled' }),
        subscriptionRow({ status: 'past_due' }),
      ),
      mapping(),
    ]);
    assert.equal(view.subscription?.status, 'past_due');
  });

  test('BIL-21 a checkout is in progress while it is pending or its session is still open', async () => {
    for (const [state, expires, inProgress] of [
      ['pending', null, true],
      ['open', inMinutes(10), true],
      ['open', inMinutes(-1), false],
      ['open', null, false],
    ] as const) {
      const view = await read([
        subscriptions(),
        checkouts({ state, expires_at: expires }),
        mapping(),
      ]);
      assert.equal(view.checkoutInProgress, inProgress);
    }
  });
});

describe('the portal', () => {
  const open = (facts: Facts, fake?: FakeStripe) =>
    openPortal(billing(facts, fake).deps, {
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

describe('refreshing', () => {
  const lastSync = (at: string | null) => ({
    statement: /^select "synced_at" from "billing_customer" where/,
    answer: [{ synced_at: at }],
  });

  test('BIL-23 an account without a Customer, or synced within 10 seconds, makes no Stripe call', async () => {
    const fake = new FakeStripe();
    const unknown = billing(
      [{ ...mapping(null), times: 2 }, subscriptions(), checkouts()],
      fake,
    );
    assert.deepEqual(await refreshAccount(unknown.deps, USER), NOTHING_VIEW);
    const recent = billing(
      [
        { ...mapping(), times: 2 },
        lastSync(inMinutes(0)),
        subscriptions(),
        checkouts(),
      ],
      fake,
    );
    await refreshAccount(recent.deps, USER);
    assert.deepEqual(fake.requests, []);
  });

  test('BIL-23 otherwise Stripe is asked and a checkout in flight is settled', async () => {
    const { deps, fake } = billing([
      { ...mapping(), times: 2 },
      lastSync(null),
      ticket,
      synced,
      inFlight(operationRow('checkout', { age: 26 })),
      moves('abandoned'),
      subscriptions(),
      checkouts(),
    ]);
    await refreshAccount(deps, USER);
    assert.equal(fake.count('GET', '/v1/subscriptions'), 1);
  });

  test('BIL-23 a failing Stripe leaves the view as it was', async () => {
    const fake = new FakeStripe();
    fake.fail('/v1/subscriptions', 'server_error');
    const { deps } = billing(
      [
        { ...mapping(), times: 2 },
        lastSync(inMinutes(-1)),
        ticket,
        subscriptions(),
        checkouts(),
      ],
      fake,
    );
    assert.equal((await refreshAccount(deps, USER)).canManage, true);
  });
});

describe('the sweep', () => {
  const due = {
    operations:
      /^select .* from "billing_operation" where "billing_operation"."state" = \$1 order by/,
    events: /^select "stripe_event_id" from "billing_event" where/,
    checkouts:
      /^select .* from "billing_operation" where \(.*"expires_at" < now\(\)/,
    customers: /^select "stripe_customer_id" from "billing_customer" order by/,
  };

  test('BIL-35 its limit is a whole number from 1 to 500, 25 by default', async () => {
    for (const limit of [0, 501, 1.5]) {
      await assert.rejects(
        reconcileBilling(billing([]).deps, { limit }),
        RangeError,
      );
    }
    const { deps } = billing(
      Object.values(due).map((statement) => ({ statement, values: [25] })),
    );
    assert.deepEqual(await reconcileBilling(deps), {
      operations: 0,
      events: 0,
      checkouts: 0,
      customers: 0,
    });
  });

  test('BIL-24 each phase works through what is due, and one failing item stops nothing', async () => {
    const fake = new FakeStripe();
    fake.fail('/v1/customers', 'drop_after_effect');
    fake.fail('/v1/subscriptions', 'server_error');
    const { deps } = billing(
      [
        {
          statement: due.operations,
          answer: [
            operationRow('customer'),
            operationRow('checkout', { age: 26 }),
          ],
        },
        keepsPending(null),
        moves('abandoned'),
        {
          statement: due.events,
          answer: [{ stripe_event_id: 'evt_1' }],
        },
        { statement: /^update "billing_event"/ },
        {
          statement: due.checkouts,
          answer: [
            operationRow('checkout', {
              state: 'open',
              stripeObjectId: 'cs_gone',
            }),
          ],
        },
        moves('expired'),
        {
          statement: due.customers,
          answer: [
            { stripe_customer_id: 'cus_1' },
            { stripe_customer_id: 'cus_2' },
          ],
        },
        { ...ticket, times: 2 },
        { ...synced, values: ['cus_2'] },
      ],
      fake,
    );
    assert.deepEqual(await reconcileBilling(deps), {
      operations: 2,
      events: 1,
      checkouts: 1,
      customers: 2,
    });
  });
});
