import assert from 'node:assert/strict';
import { test } from 'node:test';
import { idOf } from './stripe-object.rules.js';

test('BIL-17 an expandable Stripe field gives its id either way', () => {
  assert.equal(idOf('cus_1'), 'cus_1');
  assert.equal(idOf({ id: 'cus_1' }), 'cus_1');
  assert.equal(idOf(null), null);
  assert.equal(idOf(undefined), null);
});
