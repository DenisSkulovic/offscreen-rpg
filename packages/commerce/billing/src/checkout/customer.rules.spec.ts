import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FakeStripe } from '../../test/fixtures/fake-stripe.js';
import {
  customerNotFound,
  customerStep,
  ownCustomer,
} from './customer.rules.js';

const NOW = Date.parse('2026-12-22T12:00:00Z');
const msAgo = (ms: number) => new Date(NOW - ms);
const HOUR = 3_600_000;
const MINUTE = 60_000;

test('BIL-4 BIL-35 a Customer create is replayed for 23 hours, unless its key holds a server error', () => {
  const created = (ms: number, errorCode: string | null = null) => ({
    createdAt: msAgo(ms),
    errorCode,
  });
  assert.equal(customerStep(created(22 * HOUR), NOW), 'replay');
  assert.equal(customerStep(created(23 * HOUR - 1), NOW), 'replay');
  assert.equal(customerStep(created(23 * HOUR), NOW), 'search');
  assert.equal(customerStep(created(0, 'api_error'), NOW), 'search');
  assert.equal(customerStep(created(0, 'rate_limit'), NOW), 'replay');
});

test('BIL-4 BIL-35 a search that finds nothing is trusted 5 minutes after the last attempt', () => {
  const tried = (ms: number) => ({ updatedAt: msAgo(ms) });
  assert.equal(customerNotFound(tried(4 * MINUTE), NOW), 'awaiting_search');
  assert.equal(customerNotFound(tried(5 * MINUTE - 1), NOW), 'awaiting_search');
  assert.equal(customerNotFound(tried(5 * MINUTE), NOW), 'abandoned');
});

test("BIL-4 only a found Customer that names the account is the account's", async () => {
  const stripe = new FakeStripe().client();
  const made = (userId: string) =>
    stripe.customers.create({ metadata: { storyhand_user_id: userId } });
  const other = await made('user_2');
  const own = await made('user_1');
  assert.equal(ownCustomer({ data: [other, own] }, 'user_1'), own);
  assert.equal(ownCustomer({ data: [other] }, 'user_1'), null);
});
