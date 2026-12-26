import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  capSchema,
  environmentSchema,
  instantSchema,
  lowercaseUuidSchema,
  positiveRevisionSchema,
  reasonSchema,
  signedTotalSchema,
  totalSchema,
  userIdSchema,
} from './values.schema.js';

const accepts = (
  schema: { safeParse(value: unknown): { success: boolean } },
  value: unknown,
) => schema.safeParse(value).success;

test('AD-66 user IDs are limited by UTF-8 bytes, not characters, and hold no control character', () => {
  assert.ok(accepts(userIdSchema, 'é'.repeat(128)));
  assert.ok(!accepts(userIdSchema, 'é'.repeat(129)));
  assert.ok(!accepts(userIdSchema, ''));
  assert.ok(!accepts(userIdSchema, 'line\nbreak'));
});

test('AD-66 IDs are lowercase UUIDs, the environment is the project name and instants are UTC', () => {
  const id = '3f0c6a52-8d1e-4b7a-9c53-1a2b3c4d5e6f';
  assert.ok(accepts(lowercaseUuidSchema, id));
  assert.ok(!accepts(lowercaseUuidSchema, id.toUpperCase()));
  assert.ok(accepts(environmentSchema, 'offscreen-0123456789abcdef'));
  for (const wrong of [
    'offscreen-0123456789abcde',
    'offscreen-0123456789abcdef0',
    'offscreen-0123456789ABCDEF',
    'x-offscreen-0123456789abcdef',
  ]) {
    assert.ok(!accepts(environmentSchema, wrong), wrong);
  }
  assert.ok(accepts(instantSchema, '2026-12-08T10:00:00Z'));
  assert.ok(!accepts(instantSchema, '2026-12-08T10:00:00+02:00'));
  assert.ok(!accepts(instantSchema, '2026-02-30T00:00:00Z'));
});

test('AD-66 a cap may be zero and a version may not', () => {
  assert.ok(accepts(capSchema, '0'));
  assert.ok(!accepts(positiveRevisionSchema, '0'));
  assert.ok(accepts(positiveRevisionSchema, '1'));
});

test('AD-67 a total is at most 100 characters, and only the signed one is negative', () => {
  assert.ok(accepts(totalSchema, '1'.repeat(100)));
  assert.ok(!accepts(totalSchema, '1'.repeat(101)));
  assert.ok(!accepts(totalSchema, '-1'));
  assert.ok(!accepts(totalSchema, '01'));
  assert.ok(accepts(signedTotalSchema, `-${'1'.repeat(99)}`));
  assert.ok(!accepts(signedTotalSchema, `-${'1'.repeat(100)}`));
  assert.ok(accepts(signedTotalSchema, '0'));
  assert.ok(!accepts(signedTotalSchema, '-0'));
});

test('AD-46 AD-66 a reason is 1 to 1024 bytes, not blank and without control characters', () => {
  assert.ok(accepts(reasonSchema, 'é'.repeat(512)));
  for (const wrong of ['', '   ', 'a\u0007', `${'é'.repeat(512)}a`]) {
    assert.ok(!accepts(reasonSchema, wrong));
  }
});
