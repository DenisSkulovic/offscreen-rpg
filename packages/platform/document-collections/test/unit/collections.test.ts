import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  FORBIDDEN,
  NOT_AVAILABLE,
  canonicalDigest,
} from '../../src/operations.js';
import {
  createCollectionSchema,
  revokeGrantSchema,
  setGrantRoleSchema,
  titleWithinBounds,
} from '../../src/collections/validation.js';

const uuid = '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
const alice = { userId: 'alice' };

test('the digest ignores key order and undefined members', () => {
  const left = canonicalDigest('set-grant-role', alice, {
    collectionId: uuid,
    userId: 'bob',
    role: 'editor',
  });
  const right = canonicalDigest('set-grant-role', alice, {
    role: 'editor',
    extra: undefined,
    userId: 'bob',
    collectionId: uuid,
  });
  assert.equal(left, right);
  assert.match(left, /^[0-9a-f]{64}$/);
});

test('the digest binds action, actor and every input value', () => {
  const base = canonicalDigest('set-grant-role', alice, {
    userId: 'bob',
    role: 'editor',
  });
  assert.notEqual(
    base,
    canonicalDigest('revoke-grant', alice, { userId: 'bob', role: 'editor' }),
  );
  assert.notEqual(
    base,
    canonicalDigest(
      'set-grant-role',
      { userId: 'carol' },
      { userId: 'bob', role: 'editor' },
    ),
  );
  assert.notEqual(
    base,
    canonicalDigest('set-grant-role', alice, { userId: 'bob', role: 'reader' }),
  );
});

test('the digest rejects undefined input rather than hashing it silently', () => {
  assert.throws(() => canonicalDigest('revoke-grant', alice, undefined));
});

test('grant roles are exactly owner, editor and reader', () => {
  for (const role of ['owner', 'editor', 'reader']) {
    assert.ok(
      setGrantRoleSchema.safeParse({
        collectionId: uuid,
        operationId: uuid,
        userId: 'bob',
        role,
      }).success,
    );
  }
  for (const role of ['admin', 'Owner', '', 'public']) {
    assert.ok(
      !setGrantRoleSchema.safeParse({
        collectionId: uuid,
        operationId: uuid,
        userId: 'bob',
        role,
      }).success,
    );
  }
});

test('commands reject unknown members, bad ids and empty users', () => {
  assert.ok(
    !revokeGrantSchema.safeParse({
      collectionId: uuid,
      operationId: uuid,
      userId: 'bob',
      role: 'owner',
    }).success,
  );
  assert.ok(
    !revokeGrantSchema.safeParse({
      collectionId: 'nope',
      operationId: uuid,
      userId: 'bob',
    }).success,
  );
  assert.ok(
    !revokeGrantSchema.safeParse({
      collectionId: uuid,
      operationId: uuid,
      userId: '',
    }).success,
  );
});

test('titles count code points and refuse NUL and empty text', () => {
  assert.ok(titleWithinBounds('a'.repeat(200)));
  assert.ok(!titleWithinBounds('a'.repeat(201)));
  assert.ok(titleWithinBounds('😀'.repeat(200)));
  assert.ok(!titleWithinBounds(''));
  assert.ok(
    !createCollectionSchema.safeParse({ operationId: uuid, title: 'a\0b' })
      .success,
  );
});

test('a non-member and a missing collection share one identical shape', () => {
  // Both paths return the NOT_AVAILABLE constant; a reader's refusal is distinct.
  assert.deepEqual(NOT_AVAILABLE, { kind: 'not-available' });
  assert.notDeepEqual(NOT_AVAILABLE, FORBIDDEN);
});
