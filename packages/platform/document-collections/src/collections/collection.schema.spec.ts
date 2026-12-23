import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createCollectionSchema,
  lifecycleSchema,
  revokeGrantSchema,
  setGrantRoleSchema,
  titleSchema,
} from './collection.schema.js';

const uuid = '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
const ids = { collectionId: uuid, operationId: uuid };

test('DC-2 a title without NUL within 1 to 200 characters is accepted', () => {
  assert.equal(titleSchema.safeParse('a'.repeat(200)).success, true);
  for (const title of ['', 'a'.repeat(201), 'a\0b', 7]) {
    assert.equal(titleSchema.safeParse(title).success, false);
  }
});

test('DC-1 DC-2 a creation names an operation id that is a UUID and a title, and nothing else', () => {
  const good = { operationId: uuid, title: 'T' };
  assert.equal(createCollectionSchema.safeParse(good).success, true);
  for (const input of [
    { ...good, operationId: 'x' },
    { ...good, mode: 'managed' },
  ]) {
    assert.equal(createCollectionSchema.safeParse(input).success, false);
  }
});

test('DC-3 the role is owner, editor or reader', () => {
  const grant = (role: string) =>
    setGrantRoleSchema.safeParse({ ...ids, userId: 'bob', role }).success;
  for (const role of ['owner', 'editor', 'reader']) {
    assert.equal(grant(role), true, role);
  }
  for (const role of ['admin', 'Owner', '', 'public']) {
    assert.equal(grant(role), false, role);
  }
});

test('DC-3 DC-4 an account id is 1 to 256 characters', () => {
  for (const [userId, accepted] of [
    ['', false],
    ['a', true],
    ['a'.repeat(256), true],
    ['a'.repeat(257), false],
  ] as const) {
    assert.equal(
      setGrantRoleSchema.safeParse({ ...ids, userId, role: 'owner' }).success,
      accepted,
    );
    assert.equal(
      revokeGrantSchema.safeParse({ ...ids, userId }).success,
      accepted,
    );
  }
});

test('DC-4 DC-8 a revocation and a lifecycle change take UUIDs and no other field', () => {
  assert.equal(lifecycleSchema.safeParse(ids).success, true);
  for (const input of [
    { ...ids, collectionId: 'nope' },
    { ...ids, operationId: 'nope' },
    { ...ids, role: 'owner' },
  ]) {
    assert.equal(lifecycleSchema.safeParse(input).success, false);
  }
  assert.equal(
    revokeGrantSchema.safeParse({ ...ids, userId: 'b', role: 'owner' }).success,
    false,
  );
});
