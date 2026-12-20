// Specification: bodies are stored as texts of the collection, deduplicated and delta-encoded
// against the version they replace (DC-67, DC-69, DC-94), and every read returns only bodies
// that verify, failing as an integrity error otherwise (DC-76).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scriptedDatabase, type Statement } from '@offscreen/db/testing';
import {
  CorruptContentError,
  digestOf,
  encodeFull,
} from '@offscreen/text-versioning';
import { prepareBody } from '../../src/bodies.js';
import { readBodies } from '../../src/read-bodies.js';
import { bodyTextIdOf, storeBodies } from '../../src/documents/store-bodies.js';

const COLLECTION = '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
const ID_A = '00000000-0000-4000-8000-00000000000a';
const ID_B = '00000000-0000-4000-8000-00000000000b';

function bodyOf(text: string) {
  const checked = prepareBody(text);
  assert.equal(checked.kind, 'ok');
  return checked.body;
}

const has = (statement: Statement, part: string) =>
  statement.text.includes(part);

async function chainRow(id: string, text: string, erased = false) {
  const frame = await encodeFull(text);
  return {
    target: id,
    id,
    digest: digestOf(text),
    base_id: null,
    encoding: frame.encoding,
    payload: erased ? null : frame.payload,
    erased_at: erased ? '2026-01-01' : null,
  };
}

test('DC-67: a version without a stored body is refused; one with a body returns its id', () => {
  assert.throws(
    () => bodyTextIdOf({ bodyTextId: undefined }),
    /body was not stored/,
  );
  assert.equal(bodyTextIdOf({ bodyTextId: ID_A }), ID_A);
});

test('DC-67: a body already live in the collection is reused and nothing is inserted', async () => {
  const body = bodyOf('same body');
  const { db, statements } = scriptedDatabase((s) =>
    has(s, 'distinct on (digest)') ? [{ digest: body.sha256, id: ID_A }] : [],
  );
  const ids = await db.transaction((tx) =>
    storeBodies(tx, COLLECTION, [{ body }, { body }]),
  );
  assert.deepEqual([...ids], [[body.sha256, ID_A]]);
  assert.ok(!statements.some((s) => has(s, 'insert into "stored_text"')));
});

test('DC-67: a new body is stored as a text of the collection and its id returned by digest', async () => {
  const body = bodyOf('a new body');
  const { db, statements } = scriptedDatabase((s) =>
    has(s, 'from text_scope') ? [{ erased: false }] : [],
  );
  const ids = await db.transaction((tx) =>
    storeBodies(tx, COLLECTION, [{ body }]),
  );
  assert.match(ids.get(body.sha256) ?? '', /^[0-9a-f-]{36}$/);
  assert.ok(statements.some((s) => has(s, 'insert into "stored_text"')));
});

test('DC-76: a base the store cannot read fails the edit as an integrity error', async () => {
  const base = 'line\n'.repeat(400);
  const edited = `${base}one more line\n`;
  const body = bodyOf(edited);
  const { db, statements } = scriptedDatabase((s) => {
    if (has(s, 'from collection_search_text')) {
      return [];
    }
    if (has(s, 'recursive')) {
      return [];
    }
    if (has(s, 'from text_scope')) {
      return [{ erased: false }];
    }
    return [];
  });
  // The base is read through the store (not found here), so the body still stores in full.
  const ids = await db
    .transaction((tx) =>
      storeBodies(tx, COLLECTION, [{ body, baseTextId: ID_B }]),
    )
    .catch((error: unknown) => error);
  assert.ok(ids instanceof CorruptContentError);
  assert.ok(statements.length > 0);
});

test('DC-67: a body edited from a readable base is stored as a delta or in full', async () => {
  const base = 'line\n'.repeat(400);
  const body = bodyOf(`${base}one more line\n`);
  const baseRow = await chainRow(ID_B, base);
  const { db, statements } = scriptedDatabase((s) => {
    if (has(s, 'from collection_search_text')) {
      return [];
    }
    if (has(s, 'recursive')) {
      return [baseRow];
    }
    if (has(s, 'from text_scope')) {
      return [{ erased: false }];
    }
    if (has(s, 'from stored_text b')) {
      return [
        {
          id: ID_B,
          digest: digestOf(base),
          depth: 0,
          chain_bytes: 10,
          live_dependents: 0,
        },
      ];
    }
    return [];
  });
  const ids = await db.transaction((tx) =>
    storeBodies(tx, COLLECTION, [{ body, baseTextId: ID_B }]),
  );
  assert.equal(ids.size, 1);
  assert.ok(statements.some((s) => has(s, 'insert into "stored_text"')));
});

test('DC-70: storing a body into an erased collection fails; nothing is live', async () => {
  const body = bodyOf('into erased');
  const { db } = scriptedDatabase((s) =>
    has(s, 'from text_scope') ? [{ erased: true }] : [],
  );
  await assert.rejects(
    db.transaction((tx) => storeBodies(tx, COLLECTION, [{ body }])),
    /Collection content is erased/,
  );
});

test('DC-76: a body is read from its derived search text only when it hashes to the stored digest', async () => {
  const { db } = scriptedDatabase((s) =>
    has(s, 'from collection_search_text')
      ? [
          { text_id: ID_A, text: 'verified', digest: digestOf('verified') },
          { text_id: ID_B, text: 'tampered', digest: digestOf('other') },
        ]
      : [],
  );
  await assert.rejects(
    db.transaction((tx) => readBodies(tx, COLLECTION, [ID_A, ID_B, ID_A])),
    CorruptContentError,
  );
});

test('DC-76: a body the search text does not cover is read through the store', async () => {
  const stored = await chainRow(ID_B, 'stored');
  const second = scriptedDatabase((s) => {
    if (has(s, 'from collection_search_text')) {
      return [{ text_id: ID_A, text: 'derived', digest: digestOf('derived') }];
    }
    return has(s, 'recursive') ? [stored] : [];
  });
  const texts = await second.db.transaction((tx) =>
    readBodies(tx, COLLECTION, [ID_A, ID_B]),
  );
  assert.deepEqual(
    [...texts],
    [
      [ID_A, 'derived'],
      [ID_B, 'stored'],
    ],
  );
  assert.equal(
    (await second.db.transaction((tx) => readBodies(tx, COLLECTION, []))).size,
    0,
  );
});

test('DC-76 and DC-94: an erased, missing or over-long-chain body fails as an integrity error with no text', async () => {
  const erased = await chainRow(ID_A, 'gone', true);
  for (const rows of [[erased], []]) {
    const { db } = scriptedDatabase((s) => (has(s, 'recursive') ? rows : []));
    await assert.rejects(
      db.transaction((tx) => readBodies(tx, COLLECTION, [ID_A])),
      CorruptContentError,
    );
  }
  const truncated = { ...(await chainRow(ID_A, 'deep')), base_id: ID_B };
  const { db } = scriptedDatabase((s) =>
    has(s, 'recursive') ? [truncated] : [],
  );
  await assert.rejects(
    db.transaction((tx) => readBodies(tx, COLLECTION, [ID_A])),
    CorruptContentError,
  );
});
