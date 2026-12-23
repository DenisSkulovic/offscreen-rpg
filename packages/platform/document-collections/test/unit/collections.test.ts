import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import { lockedRoot } from '../fixtures/statements.js';
import { canonicalDigest } from '../../src/operations/operation-digest.rules.js';
import { createDocumentCollectionServices } from '../../src/index.js';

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

test('DC-2 DC-86 an empty, overlong or NUL title or a non-UUID operation id is invalid-input and opens no transaction', async () => {
  for (const input of [
    { operationId: uuid, title: '' },
    { operationId: uuid, title: 'a'.repeat(201) },
    { operationId: uuid, title: 'a\0b' },
    { operationId: 'not-a-uuid', title: 'Folklore' },
  ]) {
    const fake = scriptedDatabase();
    const result = await createDocumentCollectionServices().collections.create(
      fake.db,
      alice,
      input,
    );
    assert.equal(result.kind, 'invalid-input', JSON.stringify(input));
    assert.deepEqual(fake.statements, []);
  }
  // 200 characters, counted in code points, are accepted and reach the write.
  for (const title of ['a'.repeat(200), '😀'.repeat(200)]) {
    const { db } = scriptedDatabase([
      {
        statement: 'insert into "document_collection"',
        values: ['alice', uuid],
        answer: [{ id: 'claimed' }],
      },
      { statement: 'insert into "collection_edition"', values: [title] },
      {
        statement: 'insert into "collection_grant"',
        values: ['alice', 'owner'],
      },
    ]);
    const created = await createDocumentCollectionServices().collections.create(
      db,
      alice,
      {
        operationId: uuid,
        title,
      },
    );
    assert.equal(created.kind, 'created');
  }
});

test('DC-3 a role other than owner, editor or reader is invalid-input and opens no transaction', async () => {
  const grant = (role: string) => ({
    collectionId: uuid,
    operationId: uuid,
    userId: 'bob',
    role,
  });
  for (const role of ['admin', 'Owner', '', 'public']) {
    const fake = scriptedDatabase();
    assert.equal(
      (
        await createDocumentCollectionServices().collections.setRole(
          fake.db,
          alice,
          grant(role),
        )
      ).kind,
      'invalid-input',
      role,
    );
    assert.deepEqual(fake.statements, []);
  }
  for (const role of ['owner', 'editor', 'reader']) {
    const { db } = scriptedDatabase([lockedRoot(uuid, [])]);
    assert.equal(
      (
        await createDocumentCollectionServices().collections.setRole(
          db,
          alice,
          grant(role),
        )
      ).kind,
      'not-available',
      role,
    );
  }
});

test('membership commands reject unknown members, bad ids and empty users before any transaction', async () => {
  for (const input of [
    { collectionId: uuid, operationId: uuid, userId: 'bob', role: 'owner' },
    { collectionId: 'nope', operationId: uuid, userId: 'bob' },
    { collectionId: uuid, operationId: uuid, userId: '' },
  ]) {
    const fake = scriptedDatabase();
    assert.equal(
      (
        await createDocumentCollectionServices().collections.revoke(
          fake.db,
          alice,
          input,
        )
      ).kind,
      'invalid-input',
      JSON.stringify(input),
    );
    assert.deepEqual(fake.statements, []);
  }
});
