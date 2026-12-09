import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Db } from '@offscreen/db';
import {
  decodeListCursor,
  encodeListCursor,
  listCollections,
  listCursorBinding,
  MAX_NAME_QUERY_LENGTH,
  utf16UnitLength,
  validateNameQuery,
} from '../../src/collections/list-collections.js';
import {
  hasCurrentGrant,
  isAdoptableRoot,
} from '../../src/adoption/eligibility.js';
import { NOT_AVAILABLE, type Actor } from '../../src/operations.js';

const alice: Actor = { userId: 'alice' };
const ID = '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
const ID2 = '4f3a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6d';

function listFakeDb(rows: unknown[]) {
  const log: string[] = [];
  const chain: unknown = new Proxy(() => chain, {
    get: (_target, key) => {
      if (key === 'then') {
        return (resolve: (value: unknown) => void) => resolve(rows);
      }
      return () => chain;
    },
  });
  const db = {
    select: () => {
      log.push('select');
      return chain;
    },
    insert: () => {
      log.push('insert');
      return chain;
    },
    execute: async () => {
      log.push('execute');
      return { rows: [] };
    },
  } as unknown as Db;
  return { db, log };
}

test('public scope is refused before any database access', async () => {
  const fake = listFakeDb([]);
  assert.deepEqual(
    await listCollections(fake.db, alice, { scope: 'public' }),
    NOT_AVAILABLE,
  );
  assert.deepEqual(fake.log, []);
});

test('overlong and nul name queries are refused without SQL', async () => {
  const fake = listFakeDb([]);
  const long = 'a'.repeat(MAX_NAME_QUERY_LENGTH + 1);
  assert.deepEqual(
    await listCollections(fake.db, alice, { scope: 'mine', q: long }),
    { kind: 'invalid-query', reason: 'too-long' },
  );
  assert.deepEqual(
    await listCollections(fake.db, alice, { scope: 'mine', q: 'a\0b' }),
    { kind: 'invalid-query', reason: 'nul' },
  );
  assert.deepEqual(fake.log, []);
  assert.equal(utf16UnitLength('a\ud83d\ude00'), 'a\ud83d\ude00'.length);
});

test('name queries accept valid supplementary characters and reject lone surrogates', async () => {
  const valid = ['\u{10000}', '\u{1f3ff}', '\u{10ffff}', 'a\u{1f600}'];
  for (const q of valid) {
    assert.deepEqual(validateNameQuery(q), { ok: true, q });
    const fake = listFakeDb([]);
    assert.equal(
      (await listCollections(fake.db, alice, { scope: 'mine', q })).kind,
      'ok',
    );
    assert.ok(fake.log.includes('select'));
  }
  for (const q of [
    '\ud800',
    '\ud801',
    '\udbff',
    '\udc00',
    '\udffe',
    '\udfff',
    '\udc00\ud800',
    'a\ud801b',
  ]) {
    const fake = listFakeDb([]);
    assert.deepEqual(
      await listCollections(fake.db, alice, { scope: 'mine', q }),
      { kind: 'invalid-query', reason: 'nul' },
    );
    assert.deepEqual(fake.log, []);
  }
  const limit = 'a'.repeat(MAX_NAME_QUERY_LENGTH - 2) + '\u{10000}';
  assert.deepEqual(validateNameQuery(limit), { ok: true, q: limit });
  assert.deepEqual(validateNameQuery(limit + 'a'), {
    ok: false,
    result: { kind: 'invalid-query', reason: 'too-long' },
  });
});

test('cursors round-trip and malformed forms are rejected', () => {
  const binding = listCursorBinding(alice, 'mine', 'dragon');
  const key = { title: 'Folklore', collectionId: ID };
  const cursor = encodeListCursor(binding, key);
  assert.deepEqual(decodeListCursor(cursor, binding), key);
  assert.equal(
    decodeListCursor(cursor, listCursorBinding(alice, 'shared', 'dragon')),
    undefined,
  );
  assert.equal(
    decodeListCursor(cursor, listCursorBinding(alice, 'mine', 'other')),
    undefined,
  );
  for (const bad of ['', '!!!', 'e30', encodeListCursor('short', key)]) {
    assert.equal(decodeListCursor(bad, binding), undefined, String(bad));
  }
});

test('a malformed cursor is refused before listing', async () => {
  const fake = listFakeDb([]);
  assert.deepEqual(
    await listCollections(fake.db, alice, {
      scope: 'mine',
      cursor: 'not-valid!!!',
    }),
    { kind: 'invalid-cursor' },
  );
  assert.deepEqual(fake.log, []);
});

test('listing is select-only and maps rows with keyset continuation', async () => {
  const rows = [
    { collectionId: ID, edition: 2, title: 'Alpha' },
    { collectionId: ID2, edition: 0, title: 'Beta' },
    {
      collectionId: '55555555-5555-4555-8555-555555555555',
      edition: 1,
      title: 'Gamma',
    },
  ];
  const fake = listFakeDb(rows);
  const first = await listCollections(fake.db, alice, {
    scope: 'mine',
    limit: 2,
  });
  assert.equal(first.kind, 'ok');
  if (first.kind !== 'ok') {
    return;
  }
  assert.deepEqual(first.items, rows.slice(0, 2));
  assert.equal(
    first.nextCursor,
    encodeListCursor(listCursorBinding(alice, 'mine', ''), {
      title: 'Beta',
      collectionId: ID2,
    }),
  );
  assert.ok(!fake.log.includes('insert'));
  assert.ok(!fake.log.includes('execute'));
});

test('listed rows satisfy the shared adoption eligibility predicates', () => {
  const catalogueRows = [
    { collectionId: ID, edition: 1, title: 'Mine' },
    { collectionId: ID2, edition: 0, title: 'Shared' },
  ];
  for (const row of catalogueRows) {
    assert.ok(
      isAdoptableRoot({
        id: row.collectionId,
        mode: 'ordinary',
        retiredAt: null,
        managerScopeId: null,
      }),
      row.collectionId,
    );
    assert.ok(hasCurrentGrant('owner'), row.collectionId);
  }
  assert.ok(
    !isAdoptableRoot({
      id: ID,
      mode: 'managed',
      retiredAt: null,
      managerScopeId: 'scope',
    }),
  );
  assert.ok(
    !isAdoptableRoot({
      id: ID,
      mode: 'ordinary',
      retiredAt: '2024',
      managerScopeId: null,
    }),
  );
  assert.ok(!hasCurrentGrant(undefined));
});

test('validateNameQuery accepts an empty filter', () => {
  assert.deepEqual(validateNameQuery(undefined), { ok: true, q: '' });
  assert.deepEqual(validateNameQuery(''), { ok: true, q: '' });
});
