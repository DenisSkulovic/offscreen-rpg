import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canonicalDigest } from './operation-digest.rules.js';

const uuid = '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
const alice = { userId: 'alice' };

test('DC-30 the digest ignores key order and undefined members', () => {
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

test('DC-30 the digest binds action, actor and every input value, also inside lists', () => {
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
  const listed = (values: unknown[]) =>
    canonicalDigest('edit-batch', alice, { changes: values });
  assert.notEqual(listed(['a', 'b']), listed(['b', 'a']));
  assert.notEqual(listed([{ a: 1 }]), listed([{ a: 2 }]));
  assert.notEqual(listed([null]), listed([]));
});

test('DC-30 the digest rejects undefined input rather than hashing it silently', () => {
  assert.throws(
    () => canonicalDigest('revoke-grant', alice, undefined),
    /Digest input is undefined/,
  );
  assert.throws(
    () => canonicalDigest('revoke-grant', alice, [undefined]),
    /holds undefined/,
  );
});
