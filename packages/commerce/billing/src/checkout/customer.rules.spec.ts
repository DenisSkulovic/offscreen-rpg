import { expect, test } from 'vitest';
import { customerKey, ownCustomers } from './customer.rules.js';

function customer(id: string, userId: string, created: number) {
  const metadata = { storyhand_user_id: userId };
  return { id, created, metadata };
}

test('BIL-180 the key of a Customer create follows from the account', () => {
  expect(customerKey('user_1')).toBe('storyhand-billing-customer-user_1');
});

test("BIL-47 BIL-183 the account's own Customers are those that carry it, newest first", () => {
  const found = [
    customer('cus_old', 'user_1', 1),
    customer('cus_other', 'user_2', 3),
    customer('cus_new', 'user_1', 2),
  ];

  const own = ownCustomers(found, 'user_1');

  expect(own.map(({ id }) => id)).toStrictEqual(['cus_new', 'cus_old']);
});
