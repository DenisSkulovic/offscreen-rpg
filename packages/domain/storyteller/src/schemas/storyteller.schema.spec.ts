import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  PROFILE_LIMITS,
  profileBodySchema,
  profilePinSchema,
} from './storyteller.schema.js';

const accepts = (value: string) => profileBodySchema.safeParse(value).success;

test('STL-84 a prompt is at most 8192 bytes of UTF-8, counted in bytes', () => {
  assert.equal(PROFILE_LIMITS.bodyBytes, 8192);
  // An astral character is 4 bytes: 2048 of them are exactly the bound.
  assert.ok(accepts('😀'.repeat(2048)));
  assert.ok(!accepts(`${'😀'.repeat(2048)}a`));
});

test('STL-73 STL-84 a blank or ill-formed prompt is refused, without echoing its text', () => {
  assert.ok(!accepts(''));
  assert.ok(!accepts(' \n\t'));
  assert.ok(!accepts('x\ud800'));
  const refused = profileBodySchema.safeParse('secret-prompt\0');
  assert.ok(!refused.success);
  assert.doesNotMatch(JSON.stringify(refused.error), /secret-prompt/);
});

test('STL-89 a pin is exactly a profile id and a revision id', () => {
  const pin = {
    profileId: '00000000-0000-4000-8000-000000000001',
    revisionId: '00000000-0000-4000-8000-000000000002',
  };
  assert.deepEqual(profilePinSchema.parse(pin), pin);
  assert.ok(!profilePinSchema.safeParse({ ...pin, head: true }).success);
  assert.ok(!profilePinSchema.safeParse({ ...pin, profileId: 'p' }).success);
  assert.ok(!profilePinSchema.safeParse({ ...pin, revisionId: 'r' }).success);
});
