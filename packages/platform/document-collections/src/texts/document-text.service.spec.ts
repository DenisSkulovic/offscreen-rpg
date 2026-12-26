import { expect, test } from 'vitest';
import type { Tx } from '@offscreen/db';
import { scriptedDatabase } from '@offscreen/db/testing';
import type { ExpectedStatement } from '@offscreen/db/testing';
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
import type { PreparedBody } from './body.rules.js';
import { DocumentTextService } from './document-text.service.js';
import { SearchTextRepository } from './search-text.repository.js';

const COLLECTION = '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
const ID_A = '00000000-0000-4000-8000-00000000000a';
const ID_B = '00000000-0000-4000-8000-00000000000b';
const BASE = 'line\n'.repeat(400);

function makeBody(text: string): PreparedBody {
  return {
    text,
    sha256: calculateDigest(text),
    utf8Bytes: Buffer.byteLength(text),
  };
}

/** The row of a text stored whole, as a read of its chain gives it. */
async function makeChainRow(id: string, text: string) {
  const { encoding, payload } = await createTextEncoding().encodeFull(text);
  return {
    target: id,
    id,
    digest: calculateDigest(text),
    base_id: null,
    encoding,
    payload,
    erased_at: null,
  };
}

function makeIndexedRow(id: string, text: string, stored = text) {
  return { text_id: id, text, digest: calculateDigest(stored) };
}

function presentIn(
  asked: readonly string[],
  present: readonly string[],
): ExpectedStatement {
  return {
    statement: 'SELECT text_id FROM collection_search_text',
    values: [COLLECTION, asked],
    answer: present.map((id) => ({ text_id: id })),
  };
}

function setup(statements: readonly ExpectedStatement[] = []) {
  const documentTextService = new DocumentTextService(
    new SearchTextRepository(),
    new DocumentVersionRepository(),
    createTextStore(),
  );
  const { db, queries } = scriptedDatabase(statements);
  return {
    documentTextService,
    queries,
    run: <T>(work: (tx: Tx) => Promise<T>) => db.transaction(work),
  };
}

test('DC-67 DC-142 a body that is live in the collection is used again, and nothing is stored', async () => {
  const body = makeBody('same body');
  const { documentTextService, run } = setup([
    liveTexts(COLLECTION, [body.sha256], [{ digest: body.sha256, id: ID_A }]),
    ...storingTexts(COLLECTION),
  ]);

  const ids = await run((tx) =>
    documentTextService.storeBodies(tx, COLLECTION, [{ body }, { body }]),
  );

  expect(ids).toStrictEqual(new Map([[body.sha256, ID_A]]));
});

test('DC-67 a new body is stored as a text of the collection, and its id is found by its digest', async () => {
  const body = makeBody('a new body');
  const { documentTextService, run } = setup([
    liveTexts(COLLECTION, [body.sha256], []),
    ...storingTexts(COLLECTION),
    storedText(COLLECTION),
  ]);

  const ids = await run((tx) =>
    documentTextService.storeBodies(tx, COLLECTION, [{ body }]),
  );

  expect(ids.get(body.sha256)).toMatch(/^[0-9a-f-]{36}$/);
});

test('DC-67 a body edited from another is stored as the difference from it', async () => {
  const body = makeBody(`${BASE}one more line\n`);
  const { documentTextService, run } = setup([
    liveTexts(COLLECTION, [body.sha256], []),
    indexedTexts(COLLECTION, [ID_B], []),
    storedChains(COLLECTION, [ID_B], [await makeChainRow(ID_B, BASE)]),
    ...storingTexts(COLLECTION),
    {
      statement: 'FROM stored_text AS base',
      values: [COLLECTION, [ID_B]],
      answer: [
        {
          id: ID_B,
          digest: calculateDigest(BASE),
          depth: 0,
          chain_bytes: 10,
          live_dependents: 0,
        },
      ],
    },
    { ...storedText(COLLECTION), values: [COLLECTION, 'zstd-delta', ID_B] },
  ]);

  const ids = await run((tx) =>
    documentTextService.storeBodies(tx, COLLECTION, [
      { body, baseTextId: ID_B },
    ]),
  );

  expect([...ids.keys()]).toStrictEqual([body.sha256]);
});

test('DC-76 an edit whose base cannot be read fails as an integrity error', async () => {
  const body = makeBody(`${BASE}one more line\n`);
  const { documentTextService, run } = setup([
    liveTexts(COLLECTION, [body.sha256], []),
    indexedTexts(COLLECTION, [ID_B], []),
    storedChains(COLLECTION, [ID_B], []),
  ]);

  const storing = run((tx) =>
    documentTextService.storeBodies(tx, COLLECTION, [
      { body, baseTextId: ID_B },
    ]),
  );

  await expect(storing).rejects.toThrow(CorruptContentError);
});

test('DC-70 a body cannot be stored in a collection whose content is erased', async () => {
  const body = makeBody('into erased');
  const { documentTextService, run } = setup([
    liveTexts(COLLECTION, [body.sha256], []),
    ...storingTexts(COLLECTION, true),
    storedText(COLLECTION),
  ]);

  const storing = run((tx) =>
    documentTextService.storeBodies(tx, COLLECTION, [{ body }]),
  );

  await expect(storing).rejects.toThrow('Collection content is erased');
});

test('DC-76 DC-145 DC-146 a body is read from the search index when it hashes to the stored digest, and from the store when it is not there', async () => {
  const { documentTextService, run } = setup([
    indexedTexts(
      COLLECTION,
      [ID_A, ID_B],
      [makeIndexedRow(ID_A, 'from the index')],
    ),
    storedChains(
      COLLECTION,
      [ID_B],
      [await makeChainRow(ID_B, 'from the store')],
    ),
  ]);

  const texts = await run((tx) =>
    documentTextService.readBodies(tx, COLLECTION, [ID_A, ID_B, ID_A]),
  );

  expect(texts).toStrictEqual(
    new Map([
      [ID_A, 'from the index'],
      [ID_B, 'from the store'],
    ]),
  );
});

test('DC-76 DC-146 indexed text that does not hash to the stored digest is replaced by the stored body', async () => {
  const { documentTextService, run } = setup([
    indexedTexts(
      COLLECTION,
      [ID_A],
      [makeIndexedRow(ID_A, 'tampered', 'original')],
    ),
    storedChains(COLLECTION, [ID_A], [await makeChainRow(ID_A, 'original')]),
  ]);

  const text = await run((tx) =>
    documentTextService.readBody(tx, COLLECTION, ID_A),
  );

  expect(text).toBe('original');
});

test('DC-76 a read of no body asks the database nothing', async () => {
  const { documentTextService, run, queries } = setup();

  const texts = await run((tx) =>
    documentTextService.readBodies(tx, COLLECTION, []),
  );

  expect(texts).toStrictEqual(new Map());
  expect(queries()).toStrictEqual([]);
});

test.each([
  { name: 'erased', changes: { payload: null, erased_at: '2026-01-01' } },
  { name: 'cut off from its base', changes: { base_id: ID_B } },
])(
  'DC-76 DC-123 a body that is $name fails the read without any of its text',
  async ({ changes }) => {
    const row = { ...(await makeChainRow(ID_A, 'secret')), ...changes };
    const { documentTextService, run } = setup([
      indexedTexts(COLLECTION, [ID_A], []),
      storedChains(COLLECTION, [ID_A], [row]),
    ]);

    const reading = run((tx) =>
      documentTextService.readBodies(tx, COLLECTION, [ID_A]),
    );

    await expect(reading).rejects.toThrow(CorruptContentError);
    await expect(reading).rejects.not.toThrow(/secret/);
  },
);

test('DC-76 DC-123 a body that is missing fails the read', async () => {
  const { documentTextService, run } = setup([
    indexedTexts(COLLECTION, [ID_A], []),
    storedChains(COLLECTION, [ID_A], []),
  ]);

  const reading = run((tx) =>
    documentTextService.readBodies(tx, COLLECTION, [ID_A]),
  );

  await expect(reading).rejects.toThrow(CorruptContentError);
});

test('DC-67 DC-145 only a text that is not indexed is written to the search index, with its chunks', async () => {
  const { documentTextService, run } = setup([
    presentIn(['a', 'b'], ['a']),
    {
      statement: 'INSERT INTO collection_search_text',
      values: [COLLECTION, 'b', 'fresh text'],
      times: 1,
    },
    {
      statement: 'INSERT INTO collection_search_chunk',
      values: [COLLECTION, 'b', 'fresh text'],
      times: 1,
    },
  ]);

  await run((tx) =>
    documentTextService.ensureIndexed(
      tx,
      COLLECTION,
      new Map([
        ['a', 'already indexed'],
        ['b', 'fresh text'],
      ]),
    ),
  );
});

test('DC-67 when every text is indexed nothing is written', async () => {
  const { documentTextService, run, queries } = setup([
    presentIn(['a'], ['a']),
  ]);

  await run((tx) =>
    documentTextService.ensureIndexed(tx, COLLECTION, new Map([['a', 'x']])),
  );

  expect(queries()).toHaveLength(1);
});

test('DC-67 when no text is named nothing is asked or written', async () => {
  const { documentTextService, run, queries } = setup();

  await run(async (tx) => {
    await documentTextService.ensureIndexed(tx, COLLECTION, new Map());
    await documentTextService.pruneIndexed(tx, COLLECTION, []);
  });

  expect(queries()).toStrictEqual([]);
});

test('DC-50 the chunks of a long text are written in their order, at most 128 in a statement', async () => {
  // 129 chunks: each unbroken 4,096 characters are one.
  const text = 'x'.repeat(128 * 4096 + 1);
  const { documentTextService, run, queries } = setup([
    presentIn(['a'], []),
    { statement: 'INSERT INTO collection_search_text' },
    { statement: 'INSERT INTO collection_search_chunk', times: 2 },
  ]);

  await run((tx) =>
    documentTextService.ensureIndexed(tx, COLLECTION, new Map([['a', text]])),
  );

  const [first, second] = queries().slice(-2);
  // The collection and the text, then four values for each chunk.
  expect(first?.values).toHaveLength(2 + 4 * 128);
  expect(second?.values).toStrictEqual([
    COLLECTION,
    'a',
    128,
    524_288,
    524_289,
    'x',
  ]);
});

test('DC-67 the search index keeps the texts of open versions and of the editions indexed for a consumer', async () => {
  const { documentTextService, run, queries } = setup([
    {
      statement: 'DELETE FROM collection_search_text',
      values: [COLLECTION, ['a']],
    },
  ]);

  await run((tx) => documentTextService.pruneIndexed(tx, COLLECTION, ['a']));

  expect(queries()[0]?.text.replaceAll(/\s+/g, ' ')).toMatch(
    /NOT EXISTS \(.*open_version\.to_edition IS NULL \) AND NOT EXISTS \(.*indexed_edition\.mode = 'eager'/,
  );
});

// (not built)
test.todo(
  'DC-66 an erased version reads as erased at every edition holding it, substitutes nothing, and its search text is gone',
);

// (not built)
test.todo(
  'DC-138 DC-139 an erasure reaches the identical body of every document of the collection and of no other, and every other version stays readable',
);

// (not built)
test.todo('DC-140 an erasure that cannot complete changes nothing');

// (not built)
test.todo(
  'DC-162 an erased collection keeps no text, title, path, label or member, except an edition that something not itself erased has adopted',
);

// (not built)
test.todo(
  'DC-166 an erased text does not come back with a repeated operation, a restored document or a later edition',
);

// (not built)
test.todo(
  'DC-169 a text that has to go by law or for safety is erased from every collection, copy and edition that holds it',
);
