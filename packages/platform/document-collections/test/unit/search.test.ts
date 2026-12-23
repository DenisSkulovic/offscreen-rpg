import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { PgDialect } from 'drizzle-orm/pg-core';
import { scriptedDatabase } from '@offscreen/db/testing';
import {
  beginsOf,
  editionCheck,
  indexedEdition,
  indexedTexts,
  liveDocuments,
  ranking,
  searchDeadline,
} from '../fixtures/statements.js';
import { must } from '../fixtures/must.js';
import { normalizedMaskedIds } from '../fixtures/masked.js';

import { MAX_MASKED_DOCUMENTS } from '../../src/reading/masks/mask.rules.js';
import {
  MAX_QUERY_LENGTH,
  likeContains,
  localizeLine,
  positiveTerms,
} from '../../src/reading/search/query.rules.js';
import {
  MAX_WORKING_BODIES,
  rankingPrefix,
  workingChunkRows,
} from '../../src/reading/search/ranking-bounds.rules.js';
import {
  buildContentStatement,
  buildMetadataStatement,
  buildOnDemandSelection,
} from '../../src/reading/search/search-statement.mapper.js';
import {
  cursorBinding,
  decodeCursor,
  encodeCursor,
} from '../../src/reading/search/cursor.rules.js';
import { createDocumentCollectionServices } from '../../src/document-collections.module.js';

const snapshot = createDocumentCollectionServices();

const ref = {
  collectionId: '00000000-0000-4000-8000-000000000001',
  edition: 3,
};
const ID = '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
const M1 = 'aaaaaaaa-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
const M2 = 'bbbbbbbb-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
const dialect = new PgDialect();
const render = (query: Parameters<PgDialect['sqlToQuery']>[0]) =>
  dialect.sqlToQuery(query);

test('positive terms follow websearch syntax', () => {
  assert.deepEqual(positiveTerms('dragon castle'), ['dragon', 'castle']);
  assert.deepEqual(positiveTerms('dragon -castle'), ['dragon']);
  assert.deepEqual(positiveTerms('-castle dragon'), ['dragon']);
  assert.deepEqual(positiveTerms('dragon or castle'), ['dragon', 'castle']);
  assert.deepEqual(positiveTerms('"red dragon" hoard'), [
    'red',
    'dragon',
    'hoard',
  ]);
  assert.deepEqual(positiveTerms('-"red dragon" hoard'), ['hoard']);
  assert.deepEqual(positiveTerms('"open ended'), ['open', 'ended']);
  assert.deepEqual(positiveTerms('well-known'), ['well', 'known']);
  assert.deepEqual(positiveTerms('OR'), []);
});

test('LIKE metacharacters are escaped', () => {
  assert.equal(likeContains('100%_a\\b'), '%100\\%\\_a\\\\b%');
  assert.equal(likeContains('plain'), '%plain%');
});

test('cursors round-trip and every malformed form is rejected', () => {
  const binding = cursorBinding(ref, 'content', 'dragon');
  const key = { score: '0.0607927', path: 'a/b.md', documentId: ID };
  const cursor = encodeCursor(binding, key);
  assert.deepEqual(decodeCursor(cursor, binding, 'content'), key);
  const meta = encodeCursor(binding, { path: 'a', documentId: ID });
  assert.deepEqual(decodeCursor(meta, binding, 'metadata'), {
    path: 'a',
    documentId: ID,
  });

  assert.equal(
    decodeCursor(cursor, binding, 'metadata'),
    undefined,
    'score in metadata mode',
  );
  assert.equal(
    decodeCursor(meta, binding, 'content'),
    undefined,
    'no score in content mode',
  );
  assert.equal(
    decodeCursor(cursor, cursorBinding(ref, 'content', 'other'), 'content'),
    undefined,
  );
  assert.equal(
    decodeCursor(
      cursor,
      cursorBinding({ ...ref, edition: 4 }, 'content', 'dragon'),
      'content',
    ),
    undefined,
  );
  const forge = (value: unknown) =>
    Buffer.from(JSON.stringify(value)).toString('base64url');
  for (const bad of [
    '',
    'not base64!',
    'e30',
    forge([]),
    forge({ h: binding, p: 'a', d: 'nope', s: '1' }),
    forge({ h: binding, p: 'a', d: ID, s: 'NaN' }),
    forge({ h: binding, p: 'a', d: ID, s: '1', x: 1 }),
    forge({ h: binding, p: '', d: ID, s: '1' }),
    encodeCursor(binding, {
      score: '1',
      path: 'p'.repeat(5000),
      documentId: ID,
    }),
  ]) {
    assert.equal(
      decodeCursor(bad, binding, 'content'),
      undefined,
      bad.slice(0, 20),
    );
  }
});

test('content statement is scoped, masked before ranking, per chunk and keyset ordered', () => {
  const masked = normalizedMaskedIds(
    new Set([M1.toUpperCase(), M2.toUpperCase()]),
  );
  const { sql: text, params } = render(
    buildContentStatement(ref, 'dragon', {
      masked: masked,
      after: { score: '0.5', path: 'a', documentId: ID },
      fetch: 11,
    }),
  );
  assert.match(text, /websearch_to_tsquery\('simple', \$\d+\)/);
  assert.match(text, /"collection_search_chunk"\."tsv" @@ q\.tsq/);
  assert.match(text, /ts_rank\("collection_search_chunk"\."tsv", q\.tsq\)/);
  assert.match(text, /distinct on/);
  assert.match(text, /"from_edition" < \$\d+/);
  assert.match(text, /"document_id" <> all\(array\[/);
  assert.ok(
    text.indexOf('<> all(') < text.indexOf('limit'),
    'mask precedes limit',
  );
  assert.ok(text.includes('"to_edition" is null'));
  assert.match(
    text,
    /order by page\.score desc, page\.path collate "C", page\.document_id/,
  );
  assert.ok(
    params.includes('dragon') &&
      params.includes(M1) &&
      params.includes(M2) &&
      !params.includes(M1.toUpperCase()),
  );
  assert.ok(params.includes(11) && params.includes('0.5'));
  // body text is only touched for the page, never inside the per-chunk scan
  assert.ok(
    text.indexOf('"collection_search_text"') > text.indexOf('page as ('),
  );
  assert.match(
    text,
    /"collection_search_chunk"\."collection_id" = "collection_document_version"\."collection_id" and "collection_search_chunk"\."text_id" = "collection_document_version"\."body_text_id"/,
  );
});

test('metadata statement escapes, covers path title and labels, and orders by path then id', () => {
  const { sql: text, params } = render(
    buildMetadataStatement(ref, '50%_x', {
      masked: new Set(),
      after: undefined,
      fetch: 6,
    }),
  );
  assert.match(text, /"path" like \$\d+ escape/);
  assert.match(text, /"title" like \$\d+ escape/);
  assert.match(text, /unnest\("collection_document_version"\."labels"\)/);
  assert.match(
    text,
    /order by "collection_document_version"\."path" collate "C", /,
  );
  assert.ok(params.includes('%50\\%\\_x%'));
  assert.ok(!params.includes('50%_x'));
});

test('DC-59 DC-89 rankWorkingBodies refuses ill-formed, duplicate, over 500 or over 64 MiB working texts before SQL', async () => {
  const { db } = scriptedDatabase();
  const refused = async (bodies: { id: string; text: string }[]) =>
    db.transaction((tx) => snapshot.search.rankWorkingBodies(tx, bodies, 'x'));
  const reason = (r: Awaited<ReturnType<typeof refused>>) =>
    r.kind === 'invalid-bodies' ? r.reason : r.kind;
  assert.equal(
    reason(
      await refused([
        { id: 'a', text: 'x' },
        { id: 'a', text: 'y' },
      ]),
    ),
    'duplicate-id',
  );
  assert.equal(reason(await refused([{ id: 'a', text: 'a\0' }])), 'nul');
  assert.equal(
    reason(await refused([{ id: 'a', text: '\ud800' }])),
    'ill-formed',
  );
  assert.equal(
    reason(await refused([{ id: 'a', text: 'x'.repeat(8 * 1024 * 1024 + 1) }])),
    'too-large',
  );
  assert.equal(
    reason(
      await refused(
        Array.from({ length: MAX_WORKING_BODIES + 1 }, (_, i) => ({
          id: String(i),
          text: 'x',
        })),
      ),
    ),
    'too-many',
  );
  assert.equal(
    reason(
      await refused(
        Array.from({ length: 9 }, (_, i) => ({
          id: String(i),
          text: 'x'.repeat(8 * 1024 * 1024),
        })),
      ),
    ),
    'total-too-large',
  );
});

test('line localization is document-relative and null when absent', () => {
  assert.equal(localizeLine('Dragon', 'one\ntwo dragon\nthree', 10), 12);
  assert.equal(localizeLine('dragon -castle', 'castle only', 0), null);
  assert.equal(
    localizeLine('x_y', 'xzy\nx_y', 0),
    2,
    'underscore is a literal word character',
  );
  assert.equal(localizeLine('dragon', null, 0), null);
});

const authorizeOk = () => Promise.resolve(undefined);

test('DC-53 DC-88 an empty, too-long, NUL or no-positive-term query and a malformed cursor are refused before any read', async () => {
  const { db } = scriptedDatabase();
  const base = { mode: 'content' as const, limit: 10, authorize: authorizeOk };
  for (const [query, reason] of [
    ['', 'empty'],
    ['   ', 'empty'],
    ['-castle', 'no-positive-terms'],
    ['-a -b', 'no-positive-terms'],
    ['!!! ???', 'no-positive-terms'],
    ['-"red dragon"', 'no-positive-terms'],
    ['or', 'no-positive-terms'],
    ['x'.repeat(MAX_QUERY_LENGTH + 1), 'too-long'],
    ['a\0b', 'nul'],
  ] as const) {
    assert.deepEqual(
      await createDocumentCollectionServices().search.searchDocuments(db, ref, {
        ...base,
        query,
      }),
      { kind: 'invalid-query', reason },
      JSON.stringify(query.slice(0, 20)),
    );
  }
  assert.equal(
    (
      await createDocumentCollectionServices().search.searchDocuments(db, ref, {
        ...base,
        query: 'a\ud800',
        mode: 'metadata',
      })
    ).kind,
    'invalid-query',
  );
  assert.deepEqual(
    await createDocumentCollectionServices().search.searchDocuments(db, ref, {
      ...base,
      query: 'x',
      cursor: 'garbage!',
    }),
    { kind: 'invalid-cursor' },
  );
  // A query of exactly the limit and a negation-only metadata query are accepted.
  for (const [query, mode, reads] of [
    [
      'x'.repeat(MAX_QUERY_LENGTH),
      'content',
      [indexedEdition(ref, false), liveDocuments(ref, [])],
    ],
    ['-castle', 'metadata', [liveDocuments(ref, [], '%-castle%')]],
  ] as const) {
    const accepted = scriptedDatabase([
      editionCheck(ref),
      searchDeadline,
      ...reads,
    ]);
    assert.equal(
      (
        await createDocumentCollectionServices().search.searchDocuments(
          accepted.db,
          ref,
          {
            ...base,
            query,
            mode,
          },
        )
      ).kind,
      'ok',
    );
  }
});

test('DC-58 DC-88 search and history refuse a mask over 5,000 ids or with a non-UUID id before any read', async () => {
  const tooMany = new Set(
    Array.from(
      { length: MAX_MASKED_DOCUMENTS + 1 },
      (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
    ),
  );
  for (const [maskedDocumentIds, reason] of [
    [tooMany, 'too-many-masked'],
    [new Set(['not-a-uuid']), 'invalid-masked-id'],
  ] as const) {
    const { db } = scriptedDatabase();
    for (const mode of ['content', 'metadata'] as const) {
      assert.deepEqual(
        await createDocumentCollectionServices().search.searchDocuments(
          db,
          ref,
          {
            query: 'x',
            mode,
            limit: 5,
            maskedDocumentIds,
            authorize: authorizeOk,
          },
        ),
        { kind: 'invalid-query', reason },
      );
    }
    assert.deepEqual(
      await snapshot.reading.readDocumentHistory(db, ref, ID, {
        authorize: authorizeOk,
        maskedDocumentIds,
      }),
      { kind: 'invalid-query', reason },
    );
  }
  const atLimit = scriptedDatabase([
    editionCheck(ref),
    searchDeadline,
    liveDocuments(ref, [], '%x%'),
  ]);
  const limitIds = new Set([...tooMany].slice(0, MAX_MASKED_DOCUMENTS));
  assert.equal(
    (
      await createDocumentCollectionServices().search.searchDocuments(
        atLimit.db,
        ref,
        {
          query: 'x',
          mode: 'metadata',
          limit: 5,
          maskedDocumentIds: limitIds,
          authorize: authorizeOk,
        },
      )
    ).kind,
    'ok',
  );
});

test('DC-47 DC-39 authorize runs first; a throw reads nothing and reaches the caller; a missing edition is not-available', async () => {
  const denied = scriptedDatabase();
  await assert.rejects(
    createDocumentCollectionServices().search.searchDocuments(denied.db, ref, {
      query: 'x',
      mode: 'content',
      limit: 5,
      authorize: () => {
        return Promise.reject(new Error('denied'));
      },
    }),
    /denied/,
  );

  // No search statement for a missing edition: it would be refused.
  const missing = scriptedDatabase([editionCheck(ref, false)]);
  assert.deepEqual(
    await createDocumentCollectionServices().search.searchDocuments(
      missing.db,
      ref,
      {
        query: 'x',
        mode: 'metadata',
        limit: 5,
        authorize: authorizeOk,
      },
    ),
    { kind: 'not-available' },
  );
});

test('DC-50 a page gets a next cursor from the limit-th row; a limit over 100 returns 100 items', async () => {
  const rows = [1, 2, 3].map((n) => ({
    document_id: ID,
    version_id: ID,
    path: `p${String(n)}`,
    score: '0.1',
    chunk_text: 'a dragon',
    lines_before: '4',
    verified: true,
  }));
  const ranked = (found: Record<string, unknown>[], limit: number) =>
    scriptedDatabase([
      editionCheck(ref),
      indexedEdition(ref, true),
      searchDeadline,
      {
        statement: "websearch_to_tsquery('simple'",
        values: ['dragon', ref.collectionId, 4, 3, limit + 1],
        answer: found,
      },
    ]).db;
  const result =
    await createDocumentCollectionServices().search.searchDocuments(
      ranked(rows, 2),
      ref,
      {
        query: 'dragon',
        mode: 'content',
        limit: 2,
        authorize: authorizeOk,
      },
    );
  assert.ok(result.kind === 'ok');
  assert.equal(result.items.length, 2);
  assert.equal(result.items[0]?.line, 5);
  const binding = cursorBinding(ref, 'content', 'dragon');
  assert.equal(
    decodeCursor(result.nextCursor ?? '', binding, 'content')?.path,
    'p2',
  );
  const many = Array.from({ length: 150 }, (_, n) => ({
    ...rows[0],
    path: `q${String(n).padStart(3, '0')}`,
  }));
  const clamped =
    await createDocumentCollectionServices().search.searchDocuments(
      ranked(many, 100),
      ref,
      {
        query: 'dragon',
        mode: 'content',
        limit: 1000,
        authorize: authorizeOk,
      },
    );
  assert.ok(clamped.kind === 'ok');
  assert.equal(clamped.items.length, 100);
  assert.equal(
    decodeCursor(clamped.nextCursor ?? '', binding, 'content')?.path,
    'q099',
  );
});

test('DC-78 DC-89 a statement timeout is reported as incomplete, not as no matches', async () => {
  const { db } = scriptedDatabase([
    editionCheck(ref),
    searchDeadline,
    {
      ...liveDocuments(ref, [], '%x%'),
      answer: Object.assign(new Error('x'), { code: '57014' }),
    },
  ]);
  assert.deepEqual(
    await createDocumentCollectionServices().search.searchDocuments(db, ref, {
      query: 'x',
      mode: 'metadata',
      limit: 5,
      authorize: authorizeOk,
    }),
    { kind: 'ok', items: [], incomplete: true },
  );
});

test('DC-59 rankWorkingBodies refuses bad queries and bodies; ranks by score then id', async () => {
  const { db } = scriptedDatabase([
    ranking('x', [
      { id: 'b', score: '0.2', best_chunk: 1 },
      { id: 'a', score: '0.2', best_chunk: 0 },
      { id: 'c', score: '0.9', best_chunk: 2 },
    ]),
  ]);
  const rank = (bodies: { id: string; text: string }[], query: string) =>
    db.transaction((tx) =>
      snapshot.search.rankWorkingBodies(tx, bodies, query),
    );
  assert.equal((await rank([], '-x')).kind, 'invalid-query');
  assert.equal(
    (await rank([{ id: 'a', text: 'a\0' }], 'x')).kind,
    'invalid-bodies',
  );
  const ok = await rank([{ id: 'a', text: 'x' }], 'x');
  assert.ok(ok.kind === 'ok');
  assert.deepEqual(
    ok.ranked.map((r) => r.id),
    ['c', 'a', 'b'],
  );
  assert.deepEqual(await rank([{ id: 'a', text: '' }], 'x'), {
    kind: 'ok',
    ranked: [],
  });
});

test('DC-42 DC-47 documentHistory authorizes first, validates the edition and the cursor', async () => {
  const denied = scriptedDatabase();
  await assert.rejects(
    snapshot.reading.readDocumentHistory(denied.db, ref, ID, {
      authorize: () => {
        return Promise.reject(new Error('denied'));
      },
    }),
    /denied/,
  );
  const missing = scriptedDatabase([editionCheck(ref, false)]);
  assert.deepEqual(
    await snapshot.reading.readDocumentHistory(missing.db, ref, ID, {
      authorize: authorizeOk,
    }),
    { kind: 'not-available' },
  );
  assert.deepEqual(
    await snapshot.reading.readDocumentHistory(missing.db, ref, ID, {
      authorize: authorizeOk,
      beforeEdition: 0,
    }),
    { kind: 'invalid-cursor' },
  );
  const versions = [3, 2, 1].map((n) => ({
    documentId: ID,
    versionId: ID,
    fromEdition: n,
    toEdition: null,
    path: 'p',
    title: 't',
  }));
  const paged = scriptedDatabase([
    editionCheck(ref),
    {
      statement: 'from "collection_document_version"',
      values: [ref.collectionId, ID, 4, 3],
      answer: versions,
    },
  ]);
  const page = await snapshot.reading.readDocumentHistory(paged.db, ref, ID, {
    authorize: authorizeOk,
    limit: 2,
  });
  assert.ok(page.kind === 'ok');
  assert.equal(page.versions.length, 2);
  assert.equal(page.nextBeforeEdition, 2);
  assert.deepEqual(
    await snapshot.reading.readDocumentHistory(paged.db, ref, 'not-a-uuid', {
      authorize: authorizeOk,
    }),
    { kind: 'not-available' },
  );
});

// ---------------------------------------------------------------------------
// On-demand ranked search, snapshot and retry
// ---------------------------------------------------------------------------

const docId = (n: number) => `00000000-0000-4000-8000-00000000000${String(n)}`;

/** The statements of one ranked search of an edition that is not indexed. */
function onDemandDb(opts: {
  versions: { id: number; path: string; bytes: number; text: string }[];
  /** Absent when the search must end before it ranks. */
  scores?: Record<string, number>;
  decodeDelayMs?: number;
}) {
  // The scripted server holds the text of the bodies within the bound only.
  const readable = opts.versions.filter((v) => v.bytes < 64 * 1024 * 1024);
  return scriptedDatabase([
    editionCheck(ref),
    indexedEdition(ref, false),
    searchDeadline,
    liveDocuments(
      ref,
      opts.versions.map((v) => ({
        document_id: docId(v.id),
        version_id: docId(v.id),
        path: v.path,
        text_id: `text-${String(v.id)}`,
        byte_length: v.bytes,
      })),
    ),
    {
      ...indexedTexts(
        ref.collectionId,
        readable.map((v) => `text-${String(v.id)}`),
        [],
      ),
      answer: async () => {
        await setTimeout(opts.decodeDelayMs ?? 0);
        // A read verifies indexed text against the body digest (DC-76).
        return readable.map((v) => ({
          text_id: `text-${String(v.id)}`,
          digest: createHash('sha256').update(v.text).digest('hex'),
          text: v.text,
        }));
      },
    },
    ...(opts.scores === undefined
      ? []
      : [
          ranking(
            'dragon',
            Object.entries(opts.scores).map(([id, score]) => ({
              id: docId(Number(id)),
              score: String(score),
              best_chunk: 0,
            })),
          ),
        ]),
  ]);
}

const onDemandVersions = [
  { id: 1, path: 'a', bytes: 20, text: 'intro\nthe dragon sleeps' },
  { id: 2, path: 'b', bytes: 20, text: 'dragon first' },
  { id: 3, path: 'c', bytes: 20, text: 'one\ntwo\ndragon' },
  {
    id: 4,
    path: 'd',
    bytes: 65 * 1024 * 1024,
    text: 'dragon beyond the byte bound',
  },
];

test('DC-50 DC-52 DC-78 DC-89 on-demand ranked search: localized line, score/path/id order, cursor and incomplete on every page', async () => {
  const fake = onDemandDb({
    versions: onDemandVersions,
    scores: { 1: 0.5, 2: 0.5, 3: 0.9 },
  });
  const input = {
    query: 'dragon',
    mode: 'content' as const,
    limit: 2,
    authorize: authorizeOk,
  };
  const first = await createDocumentCollectionServices().search.searchDocuments(
    fake.db,
    ref,
    input,
  );
  assert.ok(first.kind === 'ok');
  assert.deepEqual(
    first.items.map((i) => i.path),
    ['c', 'a'],
    'score desc, then path C',
  );
  assert.deepEqual(
    first.items.map((i) => i.line),
    [3, 2],
    'line of the term, document-relative',
  );
  assert.equal(
    first.incomplete,
    true,
    'the 65 MiB body is beyond the prefix bound',
  );
  assert.ok(first.nextCursor !== undefined);
  const second =
    await createDocumentCollectionServices().search.searchDocuments(
      fake.db,
      ref,
      {
        ...input,
        cursor: first.nextCursor,
      },
    );
  assert.ok(second.kind === 'ok');
  assert.deepEqual(
    second.items.map((i) => i.path),
    ['b'],
  );
  assert.equal(second.items[0]?.line, 1);
  assert.equal(second.nextCursor, undefined);
  assert.equal(second.incomplete, true, 'incomplete repeats on every page');
  assert.match(
    beginsOf(fake)[0]?.text ?? '',
    /isolation level repeatable read/i,
  );
});

test('DC-78 on-demand ranked search: a whole edition within the bounds is not incomplete', async () => {
  const fake = onDemandDb({
    versions: onDemandVersions.slice(0, 3),
    scores: { 1: 0.5, 2: 0.5, 3: 0.9 },
  });
  const result =
    await createDocumentCollectionServices().search.searchDocuments(
      fake.db,
      ref,
      {
        query: 'dragon',
        mode: 'content',
        limit: 10,
        authorize: authorizeOk,
      },
    );
  assert.ok(result.kind === 'ok');
  assert.equal(result.items.length, 3);
  assert.equal('incomplete' in result, false);
});

test('DC-78 DC-89 on-demand ranked search: the statement budget returns incomplete instead of ranking', async () => {
  const fake = onDemandDb({
    versions: onDemandVersions.slice(0, 3),
    decodeDelayMs: 25,
  });
  const result =
    await createDocumentCollectionServices().search.searchDocuments(
      fake.db,
      ref,
      {
        query: 'dragon',
        mode: 'content',
        limit: 10,
        authorize: authorizeOk,
        statementTimeoutMs: 5,
      },
    );
  assert.deepEqual(result, { kind: 'ok', items: [], incomplete: true });
});

test('negative: the on-demand selection never references collection_search_*', () => {
  const { sql: text } = render(buildOnDemandSelection(ref, new Set([M1]), 501));
  assert.doesNotMatch(text, /collection_search_/);
  assert.match(text, /"stored_text"\."byte_length"/);
  assert.match(
    text,
    /order by "collection_document_version"\."path" collate "C", /,
  );
});

test('a serialization failure (40001, also wrapped as a cause) retries the whole transaction once, then throws', async () => {
  const wrapped = () =>
    Object.assign(new Error('Failed query'), { cause: { code: '40001' } });
  const { reading } = createDocumentCollectionServices();
  const { db } = scriptedDatabase([]);
  let calls = 0;
  assert.equal(
    await reading.readSnapshot(db, () => {
      if (++calls === 1) {
        return Promise.reject(wrapped());
      }
      return Promise.resolve('ok');
    }),
    'ok',
  );
  assert.equal(calls, 2);
  calls = 0;
  await assert.rejects(
    reading.readSnapshot(db, () => {
      calls += 1;
      return Promise.reject(wrapped());
    }),
    /Failed query/,
  );
  assert.equal(calls, 2, 'a second failure is thrown');
  calls = 0;
  await assert.rejects(
    reading.readSnapshot(db, () => {
      calls += 1;
      return Promise.reject(
        Object.assign(new Error('other'), { code: '23505' }),
      );
    }),
    /other/,
  );
  assert.equal(calls, 1, 'other errors are not retried');
  calls = 0;
  await reading.readSnapshot(db, () => {
    if (++calls === 1) {
      return Promise.reject(
        Object.assign(new Error('direct'), { code: '40001' }),
      );
    }
    return Promise.resolve();
  });
  assert.equal(calls, 2);
});

test('searchDocuments retries its whole transaction once on a serialization failure, then throws', async () => {
  const { db } = scriptedDatabase([
    {
      statement: /^begin\b/i,
      times: 2,
      answer: Object.assign(new Error('Failed query'), { code: '40001' }),
    },
  ]);
  await assert.rejects(
    createDocumentCollectionServices().search.searchDocuments(db, ref, {
      query: 'x',
      mode: 'metadata',
      limit: 5,
      authorize: authorizeOk,
    }),
    /Failed query/,
  );
});

test('DC-89 rankingPrefix: path-ordered prefix within 500 bodies and 64 MiB, judged before decoding', () => {
  const MiB = 1024 * 1024;
  const of = (sizes: number[]) =>
    sizes.map((byteLength, i) => ({ id: `d${String(i)}`, byteLength }));
  assert.deepEqual(rankingPrefix([]), { prefix: [], incomplete: false });
  const fits = rankingPrefix(of([32 * MiB, 32 * MiB]));
  assert.equal(fits.prefix.length, 2);
  assert.equal(fits.incomplete, false);
  // The body that would cross 64 MiB, and everything after it, is excluded.
  const cut = rankingPrefix(of([40 * MiB, 30 * MiB, 1]));
  assert.deepEqual(
    cut.prefix.map((c) => c.id),
    ['d0'],
  );
  assert.equal(cut.incomplete, true);
  // A duplicate digest is still one more body each time it occurs.
  const counted = rankingPrefix(
    Array.from({ length: MAX_WORKING_BODIES + 1 }, () => ({
      digest: 'same',
      byteLength: 1,
    })),
  );
  assert.equal(counted.prefix.length, MAX_WORKING_BODIES);
  assert.equal(counted.incomplete, true);
  const exact = rankingPrefix(
    of(Array.from({ length: MAX_WORKING_BODIES }, () => 1)),
  );
  assert.equal(exact.incomplete, false);
});

test('DC-59 rankWorkingBodies localizes the line in a non-first best chunk (CRLF, astral, Unicode)', async () => {
  const text = `${'🚀 é line\r\n'.repeat(1000)}a dragon here\r\nend`;
  const chunks = workingChunkRows([{ id: 'w', text }]);
  assert.ok('chunks' in chunks);
  const best = must(chunks.chunks.get('w')).findIndex((c) =>
    c.includes('dragon'),
  );
  assert.ok(best >= 1, 'the term is past the first chunk');
  const { db } = scriptedDatabase(
    ['Dragon', 'castle'].map((term) =>
      ranking(term, [{ id: 'w', score: '0.5', best_chunk: best }]),
    ),
  );
  const rank = (query: string) =>
    db.transaction((tx) =>
      snapshot.search.rankWorkingBodies(tx, [{ id: 'w', text }], query),
    );
  const ranked = await rank('Dragon');
  assert.ok(ranked.kind === 'ok');
  assert.deepEqual(ranked.ranked, [{ id: 'w', score: 0.5, line: 1001 }]);
  const none = await rank('castle');
  assert.ok(none.kind === 'ok');
  assert.equal(none.ranked[0]?.line, null);
});
