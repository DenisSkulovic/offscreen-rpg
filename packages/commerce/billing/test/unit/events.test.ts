import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { processEvent, receiveEvent } from '../../src/index.js';
import { FakeStripe } from '../fixtures/fake-stripe.js';
import {
  billing,
  CUSTOMER,
  eventRow,
  owner,
  PRICE,
  projected,
  projectedInvoice,
  SECRET,
  ticket,
  USER,
} from '../fixtures/facts.js';

const claim = (values: Parameters<typeof eventRow>[0] | null = {}) => ({
  statement: /^update "billing_event" set "claimed_at" = now\(\).*returning/,
  answer: values === null ? [] : [eventRow(values)],
});
const finished = (outcome: string) => ({
  statement:
    /^update "billing_event" set "claimed_at" = \$1, "processed_at" = now\(\), "outcome"/,
  values: [outcome],
});
const storedEvent = (isNew: boolean) => ({
  statement: /^insert into "billing_event".*on conflict do nothing/,
  answer: isNew ? [{ stripe_event_id: 'evt_1' }] : [],
});

/** Processes the claimed event over `facts`. */
const process = (
  facts: Parameters<typeof billing>[0],
  fake = new FakeStripe(),
) => processEvent(billing(facts, fake).deps, 'evt_1');

/** A subscription in the fake, of our Customer unless told otherwise. */
const subscriptionIn = (
  fake: FakeStripe,
  values: Partial<Parameters<FakeStripe['subscription']>[0]> = {},
) =>
  fake.subscription({
    customer: CUSTOMER,
    priceId: PRICE,
    status: 'active',
    ...values,
  });

describe('receiving', () => {
  const signed = (options = {}, secret = SECRET) =>
    new FakeStripe().event(
      'customer.subscription.updated',
      { id: 'sub_1', object: 'subscription' },
      secret,
      { id: 'evt_1', ...options },
    );

  test('BIL-11 a missing, wrong or tampered signature is refused and nothing is stored', async () => {
    const event = signed();
    for (const [body, signature] of [
      [event.body, undefined],
      [event.body, signed({}, 'whsec_other').signature],
      [event.body.replace('sub_1', 'sub_2'), event.signature],
    ] as const) {
      const { deps } = billing([]);
      assert.deepEqual(await receiveEvent(deps, body, signature), {
        status: 'invalid_signature',
      });
    }
  });

  test('BIL-12 a live-mode event is refused and nothing is stored', async () => {
    const event = signed({ livemode: true });
    const { deps } = billing([]);
    assert.deepEqual(await receiveEvent(deps, event.body, event.signature), {
      status: 'livemode_refused',
    });
  });

  test('BIL-13 BIL-31 an event is stored by its identity alone, and a repeated one says so', async () => {
    const event = signed();
    for (const isNew of [true, false]) {
      const { deps, statements } = billing([storedEvent(isNew)]);
      assert.deepEqual(await receiveEvent(deps, event.body, event.signature), {
        status: 'accepted',
        eventId: 'evt_1',
        duplicate: !isNew,
      });
      const [insert] = statements;
      assert.deepEqual(insert?.values.slice(0, 3), [
        'evt_1',
        'customer.subscription.updated',
        'sub_1',
      ]);
      assert.ok(!JSON.stringify(insert.values).includes('object'));
    }
  });

  test('BIL-11 a body that is not an event is an error, not a refused signature', async () => {
    const { deps } = billing([]);
    const signature = deps.stripe.webhooks.generateTestHeaderString({
      payload: 'not json',
      secret: SECRET,
    });
    await assert.rejects(receiveEvent(deps, 'not json', signature));
  });
});

describe('processing', () => {
  test('BIL-14 an event someone else holds or finished is skipped', async () => {
    assert.deepEqual(await process([claim(null)]), { status: 'skipped' });
  });

  test('BIL-14 BIL-35 an event whose ten claims all died fails without asking Stripe', async () => {
    const fake = new FakeStripe();
    assert.deepEqual(
      await process([claim({ attempts: 11 }), finished('failed')], fake),
      { status: 'processed', outcome: 'failed' },
    );
    assert.deepEqual(fake.requests, []);
  });

  test('BIL-15 an unhandled type and an event without an object are ignored', async () => {
    for (const values of [{ type: 'customer.created' }, { objectId: null }]) {
      assert.deepEqual(await process([claim(values), finished('ignored')]), {
        status: 'processed',
        outcome: 'ignored',
      });
    }
  });

  test('BIL-14 an object Stripe no longer has ends the event as gone', async () => {
    assert.deepEqual(await process([claim(), ticket, finished('gone')]), {
      status: 'processed',
      outcome: 'gone',
    });
  });

  for (const [attempts, last] of [
    [1, false],
    [10, true],
  ] as const) {
    test(`BIL-14 BIL-35 a failure on attempt ${String(attempts)} ${last ? 'is the last' : 'is left for the sweep'}`, async () => {
      const fake = new FakeStripe();
      fake.fail('/v1/subscriptions/', 'server_error');
      const failed = {
        statement: last
          ? /^update "billing_event" set "claimed_at" = \$1, "last_error" = \$2, "processed_at" = now\(\), "outcome" = \$3/
          : /^update "billing_event" set "claimed_at" = \$1, "last_error" = \$2 where/,
        values: ['api_error', ...(last ? ['failed'] : [])],
      };
      assert.deepEqual(
        await process([claim({ attempts }), ticket, failed], fake),
        { status: 'failed', code: 'api_error' },
      );
    });
  }

  test('BIL-16 BIL-20 a Checkout Session event syncs from the session Stripe has now', async () => {
    const fake = new FakeStripe();
    const session = await fake.client().checkout.sessions.create({
      mode: 'subscription',
      customer: CUSTOMER,
      client_reference_id: USER,
      expires_at: Math.floor(Date.now() / 1000) + 3600,
    });
    assert.deepEqual(
      await process(
        [
          claim({
            type: 'checkout.session.completed',
            objectId: session.id,
          }),
          { statement: /^select "id" from "billing_operation"/ },
          finished('synced'),
        ],
        fake,
      ),
      { status: 'processed', outcome: 'synced' },
    );
  });
});

describe('projecting', () => {
  test('BIL-16 BIL-18 BIL-19 a subscription is written with its invoice under the ticket taken before the read', async () => {
    const fake = new FakeStripe();
    const { id } = subscriptionIn(fake, {
      metadata: { storyhand_user_id: USER },
    });
    assert.deepEqual(
      await process(
        [
          claim({ objectId: id }),
          ticket,
          { ...owner(), times: 2 },
          projected(id, USER, PRICE, 'membership-monthly', 'active', 7n),
          projectedInvoice(USER, 'paid', 900, 'eur', 7n),
          finished('synced'),
        ],
        fake,
      ),
      { status: 'processed', outcome: 'synced' },
    );
  });

  test('BIL-16 a subscription of another Price is written without the offer', async () => {
    const fake = new FakeStripe();
    const subscription = subscriptionIn(fake, { priceId: 'price_other' });
    subscription.latest_invoice = null;
    const { deps, statements } = billing(
      [
        claim({ objectId: subscription.id }),
        ticket,
        owner(),
        projected(subscription.id, 'price_other', null),
        finished('synced'),
      ],
      fake,
    );
    await processEvent(deps, 'evt_1');
    assert.ok(
      statements.every(({ values }) => !values.includes('membership-monthly')),
    );
  });

  test('BIL-17 BIL-30 an unmapped Customer, another account and a live-mode object are never projected', async () => {
    for (const [outcome, values, facts] of [
      ['unmapped_customer', {}, [owner(null)]],
      [
        'owner_mismatch',
        { metadata: { storyhand_user_id: 'user_2' } },
        [owner()],
      ],
      ['livemode_refused', { livemode: true }, []],
    ] as const) {
      const fake = new FakeStripe();
      const { id } = subscriptionIn(fake, values);
      assert.deepEqual(
        await process(
          [claim({ objectId: id }), ticket, ...facts, finished(outcome)],
          fake,
        ),
        { status: 'processed', outcome },
      );
    }
  });

  test('BIL-19 an invoice is written, then its subscription is synced under a later ticket', async () => {
    const fake = new FakeStripe();
    const { id, latest_invoice: invoice } = subscriptionIn(fake, {
      invoiceStatus: 'open',
    });
    assert.deepEqual(
      await process(
        [
          claim({ type: 'invoice.payment_failed', objectId: invoice }),
          ticket,
          { ...ticket, answer: [{ ticket: '8' }] },
          { ...owner(), times: 3 },
          projectedInvoice(invoice, id, 'open', 0, 7n),
          projected(id, 8n),
          projectedInvoice(invoice, 8n),
          finished('synced'),
        ],
        fake,
      ),
      { status: 'processed', outcome: 'synced' },
    );
  });

  test('BIL-17 an invoice of an unmapped Customer ends there', async () => {
    const fake = new FakeStripe();
    const { latest_invoice: invoice } = subscriptionIn(fake);
    assert.deepEqual(
      await process(
        [
          claim({ type: 'invoice.paid', objectId: invoice }),
          ticket,
          owner(null),
          finished('unmapped_customer'),
        ],
        fake,
      ),
      { status: 'processed', outcome: 'unmapped_customer' },
    );
  });
});
