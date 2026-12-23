import assert from 'node:assert/strict';
import { test } from 'node:test';
import { micro } from './money.schema.js';

test('USG-46 an input amount is a whole bigint of micro-USD from zero to the largest storable', () => {
  const accepts = (value: unknown) => micro.safeParse(value).success;
  assert.equal(accepts(0n), true);
  assert.equal(accepts(2n ** 63n - 1n), true);
  assert.equal(accepts(-1n), false);
  assert.equal(accepts(2n ** 63n), false);
  assert.equal(accepts(1), false);
  assert.equal(accepts('1'), false);
});
