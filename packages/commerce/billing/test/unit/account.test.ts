import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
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
  synced,
  ticket,
  USER,
} from '../fixtures/facts.js';

type Facts = Parameters<typeof billing>[0];

const subscriptions = () => ({
  statement: /^select .* from "billing_subscription" where .* order by/,
});

/** The view of an account that never subscribed. */
const NOTHING_VIEW = {
  mode: 'test',
  membership: 'not_member',
  subscription: null,
  latestInvoice: null,
  checkoutInProgress: false,
  canSubscribe: true,
  canManage: false,
};

describe('the portal', () => {
  const open = (facts: Facts, fake?: FakeStripe) =>
    billing(facts, fake).parts.portal.openPortal({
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
      [{ ...mapping(null), times: 2 }, subscriptions(), inFlight()],
      fake,
    );
    assert.deepEqual(
      await unknown.parts.accountRefresh.refreshAccount(USER),
      NOTHING_VIEW,
    );
    const recent = billing(
      [
        { ...mapping(), times: 2 },
        lastSync(inMinutes(0)),
        subscriptions(),
        inFlight(),
      ],
      fake,
    );
    await recent.parts.accountRefresh.refreshAccount(USER);
    assert.deepEqual(fake.requests, []);
  });

  test('BIL-23 otherwise Stripe is asked and a checkout in flight is settled', async () => {
    const { parts, fake } = billing([
      { ...mapping(), times: 2 },
      lastSync(null),
      ticket,
      synced,
      inFlight(operationRow('checkout', { age: 26 })),
      moves('abandoned'),
      subscriptions(),
      inFlight(),
    ]);
    await parts.accountRefresh.refreshAccount(USER);
    assert.equal(fake.count('GET', '/v1/subscriptions'), 1);
  });

  test('BIL-23 a failing Stripe leaves the view as it was', async () => {
    const fake = new FakeStripe();
    fake.fail('/v1/subscriptions', 'server_error');
    const { parts } = billing(
      [
        { ...mapping(), times: 2 },
        lastSync(inMinutes(-1)),
        ticket,
        subscriptions(),
        inFlight(),
      ],
      fake,
    );
    assert.equal(
      (await parts.accountRefresh.refreshAccount(USER)).canManage,
      true,
    );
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
        billing([]).parts.reconciliation.reconcileBilling(limit),
        RangeError,
      );
    }
    const { parts } = billing(
      Object.values(due).map((statement) => ({ statement, values: [25] })),
    );
    assert.deepEqual(await parts.reconciliation.reconcileBilling(), {
      operations: 0,
      events: 0,
      checkouts: 0,
      customers: 0,
    });
  });

  test('BIL-4 BIL-24 a Customer create that can no longer be replayed is given up, never sent again', async () => {
    const { parts, fake } = billing([
      {
        statement: due.operations,
        answer: [operationRow('customer', { age: 24 * 60 })],
      },
      moves('abandoned'),
      { statement: due.events },
      { statement: due.checkouts },
      { statement: due.customers },
    ]);
    assert.equal((await parts.reconciliation.reconcileBilling()).operations, 1);
    assert.equal(fake.count('POST', '/v1/customers'), 0);
  });

  test('BIL-24 each phase works through what is due, and one failing item stops nothing', async () => {
    const fake = new FakeStripe();
    fake.fail('/v1/customers', 'drop_after_effect');
    fake.fail('/v1/subscriptions', 'server_error');
    const { parts } = billing(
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
    assert.deepEqual(await parts.reconciliation.reconcileBilling(), {
      operations: 2,
      events: 1,
      checkouts: 1,
      customers: 2,
    });
  });
});
