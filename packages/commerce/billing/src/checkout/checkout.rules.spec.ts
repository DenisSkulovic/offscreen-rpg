import { expect, test } from 'vitest';
import {
  AT,
  CHECKOUT_REQUEST,
  CUSTOMER,
  PRICE,
  RETURN_URL,
  USER,
} from '../../test/fixtures/facts.js';
import {
  checkoutRequest,
  createdSession,
  decideCheckoutStep,
  readSession,
  resolvedSession,
  toReturnedUrl,
} from './checkout.rules.js';

const MINUTE_MS = 60_000;
const SESSION = {
  id: 'cs_1',
  livemode: false,
  customer: CUSTOMER,
  url: 'https://pay.test',
  expires_at: 1_797_944_400,
};

test.each([
  { leftMs: 2 * MINUTE_MS, step: 'reuse' },
  { leftMs: MINUTE_MS + 1, step: 'reuse' },
  { leftMs: MINUTE_MS, step: 'ask_stripe' },
  { leftMs: -MINUTE_MS, step: 'ask_stripe' },
])(
  'BIL-9 BIL-58 an open session $leftMs ms from its expiry: $step',
  ({ leftMs, step }) => {
    const expiresAt = new Date(AT.getTime() + leftMs);

    expect(
      decideCheckoutStep({ state: 'open', createdAt: AT, expiresAt }, AT),
    ).toBe(step);
  },
);

test('BIL-9 an open session without a known expiry is asked for', () => {
  const operation = { state: 'open', createdAt: AT, expiresAt: null } as const;

  expect(decideCheckoutStep(operation, AT)).toBe('ask_stripe');
});

test.each([
  { ageMs: 0, step: 'replay' },
  { ageMs: 25 * MINUTE_MS - 1, step: 'replay' },
  { ageMs: 25 * MINUTE_MS, step: 'abandon' },
])(
  'BIL-59 BIL-63 BIL-64 a pending checkout $ageMs ms old: $step',
  ({ ageMs, step }) => {
    const createdAt = new Date(AT.getTime() - ageMs);

    expect(
      decideCheckoutStep({ state: 'pending', createdAt, expiresAt: null }, AT),
    ).toBe(step);
  },
);

test('BIL-51 BIL-52 BIL-53 BIL-54 BIL-148 BIL-152 BIL-155 the request is for one of the offer, names the account, returns to the page and expires an hour after the operation', () => {
  const request = checkoutRequest({
    createdAt: new Date(AT.getTime() + 999),
    customerId: CUSTOMER,
    userId: USER,
    priceId: PRICE,
    returnUrl: RETURN_URL,
  });

  expect(request).toStrictEqual(CHECKOUT_REQUEST);
});

test('BIL-53 BIL-72 a return from Stripe is marked on the return URL', () => {
  expect(toReturnedUrl('https://storyhand.test/billing')).toBe(
    'https://storyhand.test/billing?checkout=returned',
  );
});

test('BIL-5 a test-mode session of the Customer opens its operation, and its URL is the answer', () => {
  expect(createdSession(SESSION, CUSTOMER)).toStrictEqual({
    state: 'open',
    fields: {
      stripeObjectId: 'cs_1',
      url: 'https://pay.test',
      expiresAt: new Date('2026-12-22T13:00:00Z'),
    },
    result: { kind: 'redirect', url: 'https://pay.test' },
  });
});

test.each([
  { wrong: { livemode: true } },
  { wrong: { customer: 'cus_2' } },
  { wrong: { customer: null } },
  { wrong: { url: null } },
  { wrong: { url: '' } },
])(
  'BIL-137 a session with $wrong is unexpected and fails its operation',
  ({ wrong }) => {
    expect(createdSession({ ...SESSION, ...wrong }, CUSTOMER)).toStrictEqual({
      state: 'failed',
      fields: { errorCode: 'unexpected_session' },
      result: { kind: 'failed', code: 'unexpected_session' },
    });
  },
);

test.each([
  { status: 'complete', settled: 'succeeded', subscriptionId: 'sub_1' },
  { status: 'expired', settled: 'expired', subscriptionId: null },
  { status: 'open', settled: undefined, subscriptionId: null },
] as const)(
  'BIL-68 BIL-70 BIL-71 BIL-146 a session read as $status settles its operation as $settled',
  ({ status, ...reading }) => {
    const session = { status, subscription: 'sub_1' };

    expect(readSession(session)).toStrictEqual({ state: status, ...reading });
  },
);

test.each([
  { state: 'complete', answer: { kind: 'already_subscribed' } },
  { state: 'expired', answer: { kind: 'expired' } },
  { state: 'open', answer: { kind: 'redirect', url: 'https://pay.test' } },
] as const)(
  'BIL-69 BIL-70 BIL-71 a session read as $state is answered $answer.kind',
  ({ state, answer }) => {
    expect(resolvedSession(state, 'https://pay.test')).toStrictEqual(answer);
  },
);
