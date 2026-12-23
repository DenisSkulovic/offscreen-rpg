// Specification: bodies are stored as texts of the collection, deduplicated and delta-encoded
// against the version they replace (DC-67, DC-69, DC-94), and every read returns only bodies
// that verify, failing as an integrity error otherwise (DC-76).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import {
  indexedTexts,
  liveTexts,
  storedChains,
  storedText,
  storingTexts,
} from '../fixtures/statements.js';
import {
  CorruptContentError,
  digestOf,
  encodeFull,
} from '@offscreen/text-versioning';

import { BodyStoreService } from '../../src/documents/body-store.service.js';
import { requireBodyTextId } from '../../src/documents/edit-plan.rules.js';
import { prepareBody } from '../../src/bodies/body.rules.js';
import { createIndexingServices } from '../../src/document-collections.module.js';

const indexing = createIndexingServices();
const bodyStore = new BodyStoreService(indexing.bodies);

const COLLECTION = '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
const ID_A = '00000000-0000-4000-8000-00000000000a';
const ID_B = '00000000-0000-4000-8000-00000000000b';

function bodyOf(text: string) {
  const checked = prepareBody(text);
  assert.equal(checked.kind, 'ok');
  return checked.body;
}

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
    () => requireBodyTextId({ bodyTextId: undefined }),
    /body was not stored/,
  );
  assert.equal(requireBodyTextId({ bodyTextId: ID_A }), ID_A);
});

test('DC-67: a body already live in the collection is reused and nothing is inserted', async () => {
  const body = bodyOf('same body');
  const { db } = scriptedDatabase([
    liveTexts(COLLECTION, [body.sha256], [{ digest: body.sha256, id: ID_A }]),
    ...storingTexts(COLLECTION),
  ]);
  const ids = await db.transaction((tx) =>
    bodyStore.storeBodies(tx, COLLECTION, [{ body }, { body }]),
  );
  assert.deepEqual([...ids], [[body.sha256, ID_A]]);
});

test('DC-67: a new body is stored as a text of the collection and its id returned by digest', async () => {
  const body = bodyOf('a new body');
  const { db } = scriptedDatabase([
    liveTexts(COLLECTION, [body.sha256], []),
    ...storingTexts(COLLECTION),
    storedText(COLLECTION),
  ]);
  const ids = await db.transaction((tx) =>
    bodyStore.storeBodies(tx, COLLECTION, [{ body }]),
  );
  assert.match(ids.get(body.sha256) ?? '', /^[0-9a-f-]{36}$/);
});

test('DC-76: a base the store cannot read fails the edit as an integrity error', async () => {
  const base = 'line\n'.repeat(400);
  const edited = `${base}one more line\n`;
  const body = bodyOf(edited);
  const { db } = scriptedDatabase([
    liveTexts(COLLECTION, [body.sha256], []),
    indexedTexts(COLLECTION, [ID_B], []),
    storedChains(COLLECTION, [ID_B], []),
  ]);
  const ids = await db
    .transaction((tx) =>
      bodyStore.storeBodies(tx, COLLECTION, [{ body, baseTextId: ID_B }]),
    )
    .catch((error: unknown) => error);
  assert.ok(ids instanceof CorruptContentError);
});

test('DC-67: a body edited from a readable base is stored as a delta of it', async () => {
  const base = 'line\n'.repeat(400);
  const body = bodyOf(`${base}one more line\n`);
  const baseRow = await chainRow(ID_B, base);
  const { db } = scriptedDatabase([
    liveTexts(COLLECTION, [body.sha256], []),
    indexedTexts(COLLECTION, [ID_B], []),
    storedChains(COLLECTION, [ID_B], [baseRow]),
    ...storingTexts(COLLECTION),
    {
      statement: 'from stored_text b',
      values: [COLLECTION, [ID_B]],
      answer: [
        {
          id: ID_B,
          digest: digestOf(base),
          depth: 0,
          chain_bytes: 10,
          live_dependents: 0,
        },
      ],
    },
    { ...storedText(COLLECTION), values: [COLLECTION, 'zstd-delta', ID_B] },
  ]);
  const ids = await db.transaction((tx) =>
    bodyStore.storeBodies(tx, COLLECTION, [{ body, baseTextId: ID_B }]),
  );
  assert.equal(ids.size, 1);
});

test('DC-70: storing a body into an erased collection fails; nothing is live', async () => {
  const body = bodyOf('into erased');
  const { db } = scriptedDatabase([
    liveTexts(COLLECTION, [body.sha256], []),
    ...storingTexts(COLLECTION, true),
    storedText(COLLECTION),
  ]);
  await assert.rejects(
    db.transaction((tx) => bodyStore.storeBodies(tx, COLLECTION, [{ body }])),
    /Collection content is erased/,
  );
});

test('DC-76: a body is read from its derived search text only when it hashes to the stored digest', async () => {
  const { db } = scriptedDatabase([
    indexedTexts(
      COLLECTION,
      [ID_A, ID_B],
      [
        { text_id: ID_A, text: 'verified', digest: digestOf('verified') },
        { text_id: ID_B, text: 'tampered', digest: digestOf('other') },
      ],
    ),
    storedChains(COLLECTION, [ID_B], []),
  ]);
  await assert.rejects(
    db.transaction((tx) =>
      indexing.bodies.readBodies(tx, COLLECTION, [ID_A, ID_B, ID_A]),
    ),
    CorruptContentError,
  );
});

test('DC-76: a body the search text does not cover is read through the store', async () => {
  const stored = await chainRow(ID_B, 'stored');
  const { db } = scriptedDatabase([
    indexedTexts(
      COLLECTION,
      [ID_A, ID_B],
      [{ text_id: ID_A, text: 'derived', digest: digestOf('derived') }],
    ),
    storedChains(COLLECTION, [ID_B], [stored]),
  ]);
  const texts = await db.transaction((tx) =>
    indexing.bodies.readBodies(tx, COLLECTION, [ID_A, ID_B]),
  );
  assert.deepEqual(
    [...texts],
    [
      [ID_A, 'derived'],
      [ID_B, 'stored'],
    ],
  );
  assert.equal(
    (
      await db.transaction((tx) =>
        indexing.bodies.readBodies(tx, COLLECTION, []),
      )
    ).size,
    0,
  );
});

/** A read of `ID_A` that no search text covers, so the store answers it. */
const throughStore = (rows: Record<string, unknown>[]) =>
  scriptedDatabase([
    indexedTexts(COLLECTION, [ID_A], []),
    storedChains(COLLECTION, [ID_A], rows),
  ]);

test('DC-76 and DC-94: an erased, missing or over-long-chain body fails as an integrity error with no text', async () => {
  const erased = await chainRow(ID_A, 'gone', true);
  for (const rows of [[erased], []]) {
    const { db } = throughStore(rows);
    await assert.rejects(
      db.transaction((tx) =>
        indexing.bodies.readBodies(tx, COLLECTION, [ID_A]),
      ),
      CorruptContentError,
    );
  }
  const truncated = { ...(await chainRow(ID_A, 'deep')), base_id: ID_B };
  const { db } = throughStore([truncated]);
  await assert.rejects(
    db.transaction((tx) => indexing.bodies.readBodies(tx, COLLECTION, [ID_A])),
    CorruptContentError,
  );
});
