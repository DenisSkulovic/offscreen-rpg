import assert from 'node:assert/strict';
import { test } from 'vitest';
import type { Tx } from '@offscreen/db';
import {
  scriptedDatabase,
  type ExpectedStatement,
} from '@offscreen/db/testing';
import {
  CorruptContentError,
  calculateDigest,
  createTextEncoding,
} from '@offscreen/text-versioning';
import { createTextStore } from '@offscreen/text-versioning/store';
import {
  indexedTexts,
  liveTexts,
  storedChains,
  storedText,
  storingTexts,
} from '../../test/fixtures/statements.js';
import { DocumentVersionRepository } from '../versions/document-version.repository.js';
import { prepareBody } from './body.rules.js';
import { DocumentTextService } from './document-text.service.js';
import { SearchTextRepository } from './search-text.repository.js';

const textEncoding = createTextEncoding();
const texts = new DocumentTextService(
  new SearchTextRepository(),
  new DocumentVersionRepository(),
  createTextStore(),
);

const COLLECTION = '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
const ID_A = '00000000-0000-4000-8000-00000000000a';
const ID_B = '00000000-0000-4000-8000-00000000000b';

function bodyOf(text: string) {
  const checked = prepareBody(text);
  assert.equal(checked.kind, 'ok');
  return checked.body;
}

async function chainRow(id: string, text: string, erased = false) {
  const frame = await textEncoding.encodeFull(text);
  return {
    target: id,
    id,
    digest: calculateDigest(text),
    base_id: null,
    encoding: frame.encoding,
    payload: erased ? null : frame.payload,
    erased_at: erased ? '2026-01-01' : null,
  };
}

const inTransaction = <T>(
  expected: ExpectedStatement[],
  run: (tx: Tx) => Promise<T>,
) => scriptedDatabase(expected).db.transaction(run);

test('DC-67 a body already live in the collection is reused and nothing is inserted', async () => {
  const body = bodyOf('same body');
  const ids = await inTransaction(
    [
      liveTexts(COLLECTION, [body.sha256], [{ digest: body.sha256, id: ID_A }]),
      ...storingTexts(COLLECTION),
    ],
    (tx) => texts.storeBodies(tx, COLLECTION, [{ body }, { body }]),
  );
  assert.deepEqual([...ids], [[body.sha256, ID_A]]);
});

test('DC-67 a new body is stored as a text of the collection and its id returned by digest', async () => {
  const body = bodyOf('a new body');
  const ids = await inTransaction(
    [
      liveTexts(COLLECTION, [body.sha256], []),
      ...storingTexts(COLLECTION),
      storedText(COLLECTION),
    ],
    (tx) => texts.storeBodies(tx, COLLECTION, [{ body }]),
  );
  assert.match(ids.get(body.sha256) ?? '', /^[0-9a-f-]{36}$/);
});

test('DC-76 a base the store cannot read fails the edit as an integrity error', async () => {
  const base = 'line\n'.repeat(400);
  const body = bodyOf(`${base}one more line\n`);
  await assert.rejects(
    inTransaction(
      [
        liveTexts(COLLECTION, [body.sha256], []),
        indexedTexts(COLLECTION, [ID_B], []),
        storedChains(COLLECTION, [ID_B], []),
      ],
      (tx) => texts.storeBodies(tx, COLLECTION, [{ body, baseTextId: ID_B }]),
    ),
    CorruptContentError,
  );
});

test('DC-67 a body edited from a readable base is stored as a delta of it', async () => {
  const base = 'line\n'.repeat(400);
  const body = bodyOf(`${base}one more line\n`);
  const ids = await inTransaction(
    [
      liveTexts(COLLECTION, [body.sha256], []),
      indexedTexts(COLLECTION, [ID_B], []),
      storedChains(COLLECTION, [ID_B], [await chainRow(ID_B, base)]),
      ...storingTexts(COLLECTION),
      {
        statement: 'FROM stored_text AS base',
        values: [COLLECTION, [ID_B]],
        answer: [
          {
            id: ID_B,
            digest: calculateDigest(base),
            depth: 0,
            chain_bytes: 10,
            live_dependents: 0,
          },
        ],
      },
      { ...storedText(COLLECTION), values: [COLLECTION, 'zstd-delta', ID_B] },
    ],
    (tx) => texts.storeBodies(tx, COLLECTION, [{ body, baseTextId: ID_B }]),
  );
  assert.equal(ids.size, 1);
});

test('DC-70 storing a body into an erased collection fails; nothing is live', async () => {
  const body = bodyOf('into erased');
  await assert.rejects(
    inTransaction(
      [
        liveTexts(COLLECTION, [body.sha256], []),
        ...storingTexts(COLLECTION, true),
        storedText(COLLECTION),
      ],
      (tx) => texts.storeBodies(tx, COLLECTION, [{ body }]),
    ),
    /Collection content is erased/,
  );
});

test('DC-76 a body is read from its derived search text only when it hashes to the stored digest', async () => {
  await assert.rejects(
    inTransaction(
      [
        indexedTexts(
          COLLECTION,
          [ID_A, ID_B],
          [
            {
              text_id: ID_A,
              text: 'verified',
              digest: calculateDigest('verified'),
            },
            {
              text_id: ID_B,
              text: 'tampered',
              digest: calculateDigest('other'),
            },
          ],
        ),
        storedChains(COLLECTION, [ID_B], []),
      ],
      (tx) => texts.readBodies(tx, COLLECTION, [ID_A, ID_B, ID_A]),
    ),
    CorruptContentError,
  );
});

test('DC-76 a body the search text does not cover is read through the store', async () => {
  const stored = await chainRow(ID_B, 'stored');
  const read = await inTransaction(
    [
      indexedTexts(
        COLLECTION,
        [ID_A, ID_B],
        [
          {
            text_id: ID_A,
            text: 'derived',
            digest: calculateDigest('derived'),
          },
        ],
      ),
      storedChains(COLLECTION, [ID_B], [stored]),
    ],
    (tx) => texts.readBodies(tx, COLLECTION, [ID_A, ID_B]),
  );
  assert.deepEqual(
    [...read],
    [
      [ID_A, 'derived'],
      [ID_B, 'stored'],
    ],
  );
});

test('DC-76 asking for no body asks the database nothing', async () => {
  const read = await inTransaction([], (tx) =>
    texts.readBodies(tx, COLLECTION, []),
  );
  assert.equal(read.size, 0);
});

/** A read of `ID_A` that no search text covers, so the store answers it. */
const throughStore = (rows: Record<string, unknown>[]) => [
  indexedTexts(COLLECTION, [ID_A], []),
  storedChains(COLLECTION, [ID_A], rows),
];

test('DC-76 DC-94 an erased, missing or over-long-chain body fails as an integrity error with no text', async () => {
  const erased = await chainRow(ID_A, 'gone', true);
  const truncated = { ...(await chainRow(ID_A, 'deep')), base_id: ID_B };
  for (const rows of [[erased], [], [truncated]]) {
    await assert.rejects(
      inTransaction(throughStore(rows), (tx) =>
        texts.readBodies(tx, COLLECTION, [ID_A]),
      ),
      (error: unknown) =>
        error instanceof CorruptContentError &&
        !/gone|deep/.test(error.message),
    );
  }
});

const alreadyIndexed = (
  asked: string[],
  present: string[],
): ExpectedStatement => ({
  statement: 'select text_id from collection_search_text',
  values: [COLLECTION, asked],
  answer: present.map((id) => ({ text_id: id })),
});

test('DC-67 ensureIndexed writes the text row and chunks for a missing text id only', async () => {
  await inTransaction(
    [
      alreadyIndexed(['a', 'b'], ['a']),
      ...['collection_search_text', 'collection_search_chunk'].map((table) => ({
        statement: `insert into ${table} `,
        values: [COLLECTION, 'b', 'fresh text'],
        times: 1,
      })),
    ],
    (tx) =>
      texts.ensureIndexed(
        tx,
        COLLECTION,
        new Map<string, string | undefined>([
          ['a', 'already indexed'],
          ['b', 'fresh text'],
        ]),
      ),
  );
});

test('DC-67 ensureIndexed with every text id present, or none asked, writes nothing', async () => {
  await inTransaction([alreadyIndexed(['a'], ['a'])], (tx) =>
    texts.ensureIndexed(tx, COLLECTION, new Map([['a', 'x']])),
  );
  await inTransaction([], (tx) =>
    texts.ensureIndexed(tx, COLLECTION, new Map()),
  );
});

test('DC-50 a long text writes its chunks in statements of at most 128 rows, in order', async () => {
  // 129 chunks: each unbroken 4,096 characters is one chunk.
  const text = 'x'.repeat(128 * 4096 + 1);
  const fake = scriptedDatabase([
    alreadyIndexed(['a'], []),
    { statement: 'insert into collection_search_text' },
    { statement: 'insert into collection_search_chunk', times: 2 },
  ]);
  await fake.db.transaction((tx) =>
    texts.ensureIndexed(tx, COLLECTION, new Map([['a', text]])),
  );
  const [first, second] = fake
    .queries()
    .filter((q) => q.text.includes('collection_search_chunk'));
  // Two ids, then four columns of one value a row.
  assert.equal(first?.values.length, 2 + 4 * 128);
  assert.equal(second?.values.length, 2 + 4);
  assert.equal(second.values[2], 128, 'ordinal of the last chunk');
});

test('DC-67 pruning keeps the texts of open versions and eager editions, and asks nothing for no ids', async () => {
  await inTransaction([], (tx) => texts.pruneIndexed(tx, COLLECTION, []));
  await inTransaction(
    [
      {
        statement:
          /^delete from collection_search_text .*v\.to_edition is null\).*e\.mode = 'eager'/,
        values: [COLLECTION, ['a']],
      },
    ],
    (tx) => texts.pruneIndexed(tx, COLLECTION, ['a']),
  );
});

// (not built)
test.todo(
  'DC-66 an erased version reads as erased at every edition holding it, substitutes nothing and leaves no searchable text',
);
