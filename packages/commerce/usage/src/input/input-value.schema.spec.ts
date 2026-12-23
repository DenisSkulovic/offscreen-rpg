import assert from 'node:assert/strict';
import { test } from 'node:test';
import { z } from 'zod';
import { mode, operatorRecord, text, uuid } from './input-value.schema.js';

test('USG-46 a text is 1 to its bound of UTF-8 bytes, counted in bytes, without NUL', () => {
  const accepts = (value: string) => text(4).safeParse(value).success;
  assert.equal(accepts('éé'), true);
  assert.equal(accepts('ééé'), false);
  assert.equal(accepts(''), false);
  assert.equal(accepts('a\0'), false);
});

test('USG-46 an operator is named in at most 256 bytes and gives a reason of at most 1,024', () => {
  const record = z.strictObject(operatorRecord);
  const accepts = (operatorId: string, reason: string) =>
    record.safeParse({ operatorId, reason }).success;
  assert.equal(accepts('o'.repeat(256), 'r'.repeat(1_024)), true);
  assert.equal(accepts('o'.repeat(257), 'why'), false);
  assert.equal(accepts('operator', 'r'.repeat(1_025)), false);
  assert.equal(accepts('operator', ''), false);
});

test('USG-46 an identity is a UUID and a mode is scripted or live', () => {
  assert.equal(
    uuid.safeParse('00000000-0000-4000-8000-000000000001').success,
    true,
  );
  assert.equal(uuid.safeParse('account-1').success, false);
  assert.equal(mode.safeParse('scripted').success, true);
  assert.equal(mode.safeParse('live').success, true);
  assert.equal(mode.safeParse('test').success, false);
});
