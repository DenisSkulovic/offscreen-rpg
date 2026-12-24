import assert from 'node:assert/strict';
import { describe, test, vi } from 'vitest';
import { FakeStripe } from '../../test/fixtures/fake-stripe.js';
import {
  billing,
  CUSTOMER,
  inFlight,
  inMinutes,
  keepsPending,
  mapping,
  moves,
  operationRow,
  synced,
  ticket,
  USER,
} from '../../test/fixtures/facts.js';
import { EventRepository } from '../events/event.repository.js';
import { StripeEventService } from '../events/stripe-event.service.js';
import { MembershipService } from './membership.service.js';

/** The service under test over scripted facts and the fake Stripe. */
function made(facts: Parameters<typeof billing>[0], fake = new FakeStripe()) {
  const parts = billing(facts, fake);
  const membership = new MembershipService(
    parts.records,
    parts.projection,
    parts.checkout,
    new StripeEventService(
      new EventRepository(parts.db),
      parts.client,
      parts.projection,
      parts.checkout,
    ),
  );
  return { ...parts, membership };
}

const subscriptions = () => ({
  statement: /^select .* from "billing_subscription" where/,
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

describe('refreshing', () => {
  const lastSync = (at: string | null) => ({
    statement: /^select "synced_at" from "billing_customer" where/,
    answer: [{ synced_at: at }],
  });

  test('BIL-23 an account without a Customer, or synced within 10 seconds, makes no Stripe call', async () => {
    const fake = new FakeStripe();
    const unknown = made(
      [{ ...mapping(null), times: 2 }, subscriptions(), inFlight()],
      fake,
    );
    assert.deepEqual(
      await unknown.membership.refreshAccount(USER),
      NOTHING_VIEW,
    );
    const recent = made(
      [
        { ...mapping(), times: 2 },
        lastSync(inMinutes(0)),
        { ...inFlight(), times: 2 },
        subscriptions(),
      ],
      fake,
    );
    await recent.membership.refreshAccount(USER);
    assert.deepEqual(fake.requests, []);
  });

  test('BIL-23 a payment made right after the checkout opened is seen on return', async () => {
    const { membership, fake } = made([
      { ...mapping(), times: 2 },
      lastSync(inMinutes(-0.05)),
      {
        ...inFlight(
          operationRow('checkout', {
            state: 'open',
            url: 'https://checkout.stripe.test/c/pay/cs_1',
            expiresAt: inMinutes(60),
          }),
        ),
        times: 2,
      },
      ticket,
      synced,
      subscriptions(),
    ]);
    await membership.refreshAccount(USER);
    assert.equal(fake.count('GET', '/v1/subscriptions'), 1);
  });

  test('BIL-23 a checkout that never opened does not lift the 10 seconds, however often it was tried', async () => {
    const { membership, fake } = made([
      { ...mapping(), times: 2 },
      lastSync(inMinutes(-0.05)),
      { ...inFlight(operationRow('checkout')), times: 2 },
      subscriptions(),
    ]);
    await membership.refreshAccount(USER);
    assert.deepEqual(fake.requests, []);
  });

  test('BIL-23 an account with no checkout in flight is synced from Stripe, and nothing is logged', async () => {
    const logged = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    const { membership, fake } = made([
      { ...mapping(), times: 2 },
      lastSync(null),
      { ...inFlight(), times: 2 },
      ticket,
      synced,
      subscriptions(),
    ]);
    await membership.refreshAccount(USER);
    assert.equal(fake.count('GET', '/v1/subscriptions'), 1);
    assert.deepEqual(logged.mock.calls, []);
  });

  test('BIL-23 otherwise Stripe is asked and a checkout in flight is settled', async () => {
    const { membership, fake } = made([
      { ...mapping(), times: 2 },
      lastSync(null),
      ticket,
      synced,
      inFlight(operationRow('checkout', { age: 26 })),
      moves('abandoned'),
      subscriptions(),
      inFlight(),
    ]);
    await membership.refreshAccount(USER);
    assert.equal(fake.count('GET', '/v1/subscriptions'), 1);
  });

  test('BIL-23 a failing Stripe leaves the view as it was, and its code is logged', async () => {
    const logged = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    const fake = new FakeStripe();
    fake.fail('/v1/subscriptions', 'server_error');
    const { membership } = made(
      [
        { ...mapping(), times: 2 },
        lastSync(inMinutes(-1)),
        { ...inFlight(), times: 2 },
        ticket,
        subscriptions(),
      ],
      fake,
    );
    assert.equal((await membership.refreshAccount(USER)).canManage, true);
    assert.deepEqual(
      logged.mock.calls.map((call) => String(call[0])),
      ['billing: refresh from Stripe failed: api_error'],
    );
  });

  test('BIL-23 a checkout that cannot be read from Stripe is logged too', async () => {
    const logged = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    const fake = new FakeStripe();
    fake.fail('/v1/checkout/sessions', 'server_error');
    const { membership } = made(
      [
        { ...mapping(), times: 2 },
        lastSync(null),
        ticket,
        synced,
        inFlight(
          operationRow('checkout', {
            state: 'open',
            stripeObjectId: 'cs_1',
            age: 26,
          }),
        ),
        subscriptions(),
        inFlight(),
      ],
      fake,
    );
    await membership.refreshAccount(USER);
    assert.deepEqual(
      logged.mock.calls.map((call) => String(call[0])),
      ['billing: refresh from Stripe failed: retry_later'],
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
        made([]).membership.reconcileBilling(limit),
        RangeError,
      );
    }
    const { membership } = made(
      Object.values(due).map((statement) => ({ statement, values: [25] })),
    );
    assert.deepEqual(await membership.reconcileBilling(), {
      operations: { taken: 0, failures: [] },
      events: { taken: 0, failures: [] },
      checkouts: { taken: 0, failures: [] },
      customers: { taken: 0, failures: [] },
    });
  });

  test('BIL-4 BIL-24 a Customer create that can no longer be replayed is given up, never sent again', async () => {
    const { membership, fake } = made([
      {
        statement: due.operations,
        answer: [operationRow('customer', { age: 24 * 60 })],
      },
      moves('abandoned'),
      { statement: due.events },
      { statement: due.checkouts },
      { statement: due.customers },
    ]);
    assert.deepEqual((await membership.reconcileBilling()).operations, {
      taken: 1,
      failures: [],
    });
    assert.equal(fake.count('POST', '/v1/customers'), 0);
  });

  test('BIL-24 each phase works through what is due, and a failing item is reported and stops nothing', async () => {
    const fake = new FakeStripe();
    fake.fail('/v1/customers', 'drop_after_effect');
    fake.fail('/v1/subscriptions', 'server_error');
    const { membership } = made(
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
        { statement: /^update "billing_event"/, values: ['evt_1'] },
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
    assert.deepEqual(await membership.reconcileBilling(), {
      operations: { taken: 2, failures: ['retry_later'] },
      events: { taken: 1, failures: [] },
      checkouts: { taken: 1, failures: [] },
      customers: { taken: 2, failures: ['api_error'] },
    });
  });
});

describe('reading', () => {
  const rowsOf = (statement: RegExp, answer: Record<string, unknown>[]) => ({
    statement,
    answer,
  });
  const subscriptionRow = {
    stripe_subscription_id: 'sub_1',
    user_id: USER,
    stripe_customer_id: CUSTOMER,
    stripe_price_id: 'price_membership',
    offer_id: 'membership-monthly',
    status: 'active',
    current_period_end: null,
    cancel_at_period_end: false,
    ended_at: null,
    latest_invoice_id: 'in_9',
    livemode: false,
    sync_ticket: '1',
    synced_at: inMinutes(-1),
  };
  const invoiceRow = {
    stripe_invoice_id: 'in_9',
    stripe_subscription_id: 'sub_1',
    user_id: USER,
    status: 'paid',
    amount_due: 1250,
    amount_paid: 1250,
    currency: 'jpy',
    livemode: false,
    sync_ticket: '1',
    synced_at: inMinutes(-1),
  };

  test("BIL-21 BIL-22 the view is made of the account's own rows, without calling Stripe", async () => {
    const { membership, fake } = made([
      {
        ...rowsOf(/^select .* from "billing_subscription" where/, [
          subscriptionRow,
        ]),
        values: [USER],
      },
      {
        ...rowsOf(/^select .* from "billing_invoice" where/, [invoiceRow]),
        values: ['in_9', USER],
      },
      { ...inFlight(), values: [USER, 'checkout'] },
      { ...mapping(), values: [USER] },
    ]);
    const view = await membership.readBilling(USER);
    assert.equal(view.membership, 'member');
    assert.deepEqual(view.latestInvoice, {
      status: 'paid',
      amountDue: 1250,
      amountPaid: 1250,
      currency: 'jpy',
    });
    assert.equal(view.canManage, true);
    assert.deepEqual(fake.requests, []);
  });
});
