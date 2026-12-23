import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import {
  type Actor,
  createDocumentCollectionServices,
} from '../../src/index.js';

const alice: Actor = { userId: 'alice' };
const bob: Actor = { userId: 'bob' };
const ID = '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
const ID2 = '4f3a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6d';
const ID3 = '55555555-5555-4555-8555-555555555555';
/** The catalogue's name filter bound, in UTF-16 units. */
const MAX_FILTER_UNITS = 200;

/** The one listing query, which must carry these parameters and answers `rows`. */
const listing = (rows: Record<string, unknown>[], ...values: unknown[]) =>
  scriptedDatabase([
    { statement: 'from "collection_grant"', values, times: 1, answer: rows },
  ]).db;

const rows: Record<string, unknown>[] = [
  { collectionId: ID, edition: 2, title: 'Alpha' },
  { collectionId: ID2, edition: 0, title: 'Beta' },
  { collectionId: ID3, edition: 1, title: 'Gamma' },
];

test('DC-48 a page holds the limit and a continuation, and listing only reads', async () => {
  const first = await createDocumentCollectionServices().collections.list(
    listing(rows, 'alice', 'owner', 3),
    alice,
    {
      scope: 'mine',
      limit: 2,
    },
  );
  assert.ok(first.kind === 'ok');
  assert.deepEqual(first.items, rows.slice(0, 2));
  assert.equal(typeof first.nextCursor, 'string');

  const last = await createDocumentCollectionServices().collections.list(
    listing(rows, 'alice', 'owner', 4),
    alice,
    {
      scope: 'mine',
      limit: 3,
    },
  );
  assert.ok(last.kind === 'ok');
  assert.equal(last.nextCursor, undefined);
});

test('DC-87 a catalogue page holds at most 100 items', async () => {
  const many = Array.from({ length: 150 }, (_, i) => ({
    collectionId: ID,
    edition: 0,
    title: `t${String(i).padStart(3, '0')}`,
  }));
  const page = await createDocumentCollectionServices().collections.list(
    listing(many, 'alice', 'editor', 'reader', 101),
    alice,
    {
      scope: 'shared',
      limit: 1000,
    },
  );
  assert.ok(page.kind === 'ok');
  assert.equal(page.items.length, 100);
});

test('DC-48 a continuation is bound to the actor, scope and filter', async () => {
  const first = await createDocumentCollectionServices().collections.list(
    listing(rows, 'alice', 'owner', '%a%'),
    alice,
    {
      scope: 'mine',
      q: 'a',
      limit: 1,
    },
  );
  assert.ok(first.kind === 'ok' && first.nextCursor !== undefined);
  const cursor = first.nextCursor;
  const resumed = await createDocumentCollectionServices().collections.list(
    listing(rows, 'alice', 'owner', '%a%'),
    alice,
    {
      scope: 'mine',
      q: 'a',
      cursor,
    },
  );
  assert.equal(resumed.kind, 'ok');
  for (const [label, actor, options] of [
    ['other actor', bob, { scope: 'mine', q: 'a', cursor }],
    ['other scope', alice, { scope: 'shared', q: 'a', cursor }],
    ['other filter', alice, { scope: 'mine', q: 'b', cursor }],
  ] as const) {
    const fake = scriptedDatabase();
    assert.deepEqual(
      await createDocumentCollectionServices().collections.list(
        fake.db,
        actor,
        options,
      ),
      { kind: 'invalid-cursor' },
      label,
    );
    assert.deepEqual(fake.statements, [], label);
  }
});

test('DC-48 a malformed continuation is invalid-cursor before any database access', async () => {
  const encode = (value: unknown) =>
    Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
  const first = await createDocumentCollectionServices().collections.list(
    listing(rows, 'alice', 'owner', '%a%'),
    alice,
    {
      scope: 'mine',
      q: 'a',
      limit: 1,
    },
  );
  assert.ok(first.kind === 'ok' && first.nextCursor !== undefined);
  const bound: unknown = JSON.parse(
    Buffer.from(first.nextCursor, 'base64url').toString('utf8'),
  );
  for (const cursor of [
    encode({ ...Object(bound), t: '' }),
    encode({ ...Object(bound), t: 'a'.repeat(201) }),
    encode({ ...Object(bound), c: 'not-a-uuid' }),
  ]) {
    assert.deepEqual(
      await createDocumentCollectionServices().collections.list(
        scriptedDatabase().db,
        alice,
        {
          scope: 'mine',
          q: 'a',
          cursor,
        },
      ),
      { kind: 'invalid-cursor' },
    );
  }
  for (const cursor of [
    'not-valid!!!',
    '',
    'e30',
    Buffer.from('{', 'utf8').toString('base64url'),
    encode(null),
    encode([]),
    encode({ h: 'x', t: 'a', c: 'a', extra: 1 }),
    encode({ h: 'x', t: 'a', c: 'a' }),
    'a'.repeat(5000),
  ]) {
    const fake = scriptedDatabase();
    assert.deepEqual(
      await createDocumentCollectionServices().collections.list(
        fake.db,
        alice,
        {
          scope: 'mine',
          cursor,
        },
      ),
      { kind: 'invalid-cursor' },
      cursor,
    );
    assert.deepEqual(fake.statements, []);
  }
});

test('DC-48 an overlong filter, NUL or a lone surrogate is invalid-query before any database access', async () => {
  for (const q of [
    'a'.repeat(MAX_FILTER_UNITS + 1),
    'a'.repeat(MAX_FILTER_UNITS - 1) + '\u{10000}',
    'a\0b',
    '\ud800',
    '\udfff',
    '\udc00\ud800',
    'a\ud801b',
  ]) {
    const fake = scriptedDatabase();
    const result = await createDocumentCollectionServices().collections.list(
      fake.db,
      alice,
      { scope: 'mine', q },
    );
    assert.equal(result.kind, 'invalid-query', JSON.stringify(q));
    assert.deepEqual(fake.statements, []);
  }
});

test('DC-48 an empty filter, supplementary characters and a filter at the bound are accepted', async () => {
  for (const q of [
    undefined,
    '',
    '\u{10000}',
    '\u{10ffff}',
    'a\u{1f600}',
    'a'.repeat(MAX_FILTER_UNITS - 2) + '\u{10000}',
  ]) {
    const result = await createDocumentCollectionServices().collections.list(
      listing([], 'alice', 'owner'),
      alice,
      {
        scope: 'mine',
        q,
      },
    );
    assert.equal(result.kind, 'ok', JSON.stringify(q));
  }
});

test(
  'DC-49 the catalogue lists active public collections for discovery',
  { todo: 'DC-49 not built: the public scope is refused' },
  async () => {
    const result = await createDocumentCollectionServices().collections.list(
      listing(rows),
      alice,
      {
        scope: 'public',
      },
    );
    assert.ok(result.kind === 'ok');
    assert.deepEqual(result.items, rows);
  },
);
