import { expect, test } from 'vitest';
import { AT } from '../../test/fixtures/facts.js';
import { FakeStripe } from '../../test/fixtures/fake-stripe.js';
import {
  customerNotFound,
  decideCustomerStep,
  ownCustomer,
} from './customer.rules.js';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

function msAgo(ms: number): Date {
  return new Date(AT.getTime() - ms);
}

test.each([
  { ageMs: 0, errorCode: null, step: 'replay' },
  { ageMs: 0, errorCode: 'rate_limit', step: 'replay' },
  { ageMs: 23 * HOUR_MS - 1, errorCode: null, step: 'replay' },
  { ageMs: 23 * HOUR_MS, errorCode: null, step: 'search' },
  { ageMs: 0, errorCode: 'api_error', step: 'search' },
])(
  'BIL-4 BIL-46 BIL-151 a create $ageMs ms old with the error $errorCode is a $step',
  ({ ageMs, errorCode, step }) => {
    const operation = { createdAt: msAgo(ageMs), errorCode };

    expect(decideCustomerStep(operation, AT)).toBe(step);
  },
);

test.each([
  { ageMs: 0, meaning: 'awaiting_search' },
  { ageMs: 5 * MINUTE_MS - 1, meaning: 'awaiting_search' },
  { ageMs: 5 * MINUTE_MS, meaning: 'abandoned' },
])(
  'BIL-48 BIL-49 a Customer not found $ageMs ms after the last attempt means $meaning',
  ({ ageMs, meaning }) => {
    expect(customerNotFound({ updatedAt: msAgo(ageMs) }, AT)).toBe(meaning);
  },
);

test('BIL-46 BIL-47 only a found Customer that names the account is its own', async () => {
  const { customers } = new FakeStripe().client();
  const other = await customers.create({
    metadata: { storyhand_user_id: 'user_2' },
  });
  const own = await customers.create({
    metadata: { storyhand_user_id: 'user_1' },
  });

  const found = [
    ownCustomer({ data: [other, own] }, 'user_1'),
    ownCustomer({ data: [other] }, 'user_1'),
  ];

  expect(found).toStrictEqual([own, undefined]);
});
