// The 10 seconds of a request that a person waits for, against a Stripe on a real socket that
// takes each request and is slow to answer, and the real database that keeps what was begun.
import { expect, test } from 'vitest';
import { newUser, openWorld, sessionId } from '../fixtures/billing-world.js';
import { PRICE, RETURN_URL } from '../fixtures/facts.js';
import { must } from '../fixtures/must.js';
import { cutOff, SlowStripe } from '../fixtures/slow-stripe.js';

const CUSTOMERS = '/v1/customers';
const SESSIONS = '/v1/checkout/sessions';
const SUBSCRIPTIONS = '/v1/subscriptions';
const MANNERS = [
  { manner: 'never answers' as const },
  { manner: 'trickles' as const },
];

async function setup() {
  const stripe = new SlowStripe();
  const world = await openWorld(stripe.connect);
  return { world, stripe };
}

test.each(MANNERS)(
  'BIL-175 BIL-60 startCheckout ends after 10 seconds when Stripe $manner',
  async ({ manner }) => {
    const { world, stripe } = await setup();
    const slow = stripe.slow(CUSTOMERS, manner);

    const cut = await cutOff(slow.taken, () => world.startCheckout(newUser()));

    expect(cut).toStrictEqual({
      before: 'waiting',
      after: 'answered',
      answer: { kind: 'retry_later' },
    });
  },
);

test.each(MANNERS)(
  'BIL-175 BIL-74 openPortal ends after 10 seconds when Stripe $manner',
  async ({ manner }) => {
    const { world, stripe } = await setup();
    const userId = newUser();
    await world.redirect(userId);
    const slow = stripe.slow('/v1/billing_portal', manner);

    const cut = await cutOff(slow.taken, () =>
      world.checkout.openPortal({ userId, returnUrl: RETURN_URL }),
    );

    expect(cut).toStrictEqual({
      before: 'waiting',
      after: 'answered',
      answer: { kind: 'retry_later' },
    });
  },
);

test.each(MANNERS)(
  'BIL-175 BIL-112 refreshAccount ends after 10 seconds, unconfirmed, when Stripe $manner',
  async ({ manner }) => {
    const { world, stripe } = await setup();
    const userId = newUser();
    await world.redirect(userId);
    const slow = stripe.slow(SUBSCRIPTIONS, manner);

    const cut = await cutOff(slow.taken, () =>
      world.membership.refreshAccount(userId),
    );

    expect(cut).toMatchObject({
      before: 'waiting',
      after: 'answered',
      answer: { unconfirmed: true },
    });
  },
);

test.each([
  { step: 'the Customer is searched for', prefix: `${CUSTOMERS}/search` },
  { step: 'the Customer is created', prefix: CUSTOMERS },
  { step: 'the session is created', prefix: SESSIONS },
  { step: 'the subscriptions are listed', prefix: SUBSCRIPTIONS },
])(
  'BIL-176 BIL-8 BIL-171 after a cut-off while $step, the next press gives one Customer, one page and one subscription',
  async ({ prefix }) => {
    const { world, stripe } = await setup();
    const { fake } = world;
    const userId = newUser();
    const slow = stripe.slow(prefix);
    const cut = await cutOff(slow.taken, () => world.startCheckout(userId));

    const url = await world.redirect(userId);

    fake.completeCheckout(sessionId(url), { priceId: PRICE });
    expect(cut.answer).toStrictEqual({ kind: 'retry_later' });
    expect(fake.customers.size).toBe(1);
    expect(fake.sessions.size).toBe(1);
    expect(fake.subscriptions.size).toBe(1);
    const creates = fake.requests.filter(({ method }) => method === 'POST');
    expect(new Set(creates.map(({ key }) => key)).size).toBe(2);
    expect(await world.listOperations(userId)).toMatchObject([
      { state: 'open', url, idempotencyKey: must(creates.at(-1)?.key) },
    ]);
    await world.membership.refreshAccount(userId);
    expect(await world.startCheckout(userId)).toStrictEqual({
      kind: 'already_subscribed',
    });
  },
);

test.each([{ status: 200 }, { status: 500 }])(
  'BIL-176 an answer of status $status that comes after the cut-off changes nothing',
  async ({ status }) => {
    const { world, stripe } = await setup();
    const userId = newUser();
    const slow = stripe.slow(SESSIONS);
    const cut = await cutOff(slow.taken, () => world.startCheckout(userId));
    const stored = await world.listOperations(userId);
    const asked = world.fake.requests.length;

    await slow.answerLate(status);

    expect(cut.after).toBe('answered');
    expect(stored).toMatchObject([{ state: 'pending', url: null }]);
    expect(await world.listOperations(userId)).toStrictEqual(stored);
    expect(world.fake.requests).toHaveLength(asked);
  },
);
