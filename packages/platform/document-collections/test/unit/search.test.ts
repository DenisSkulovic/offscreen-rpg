import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { Db, Tx } from '@offscreen/db';
import { must } from '../fixtures/must.js';
import { normalizeMaskedIds } from '../../src/search/mask.js';
import { documentHistory } from '../../src/search/history.js';
import {
  MAX_MASKED_DOCUMENTS,
  MAX_QUERY_LENGTH,
  MAX_WORKING_BODIES,
  buildContentStatement,
  buildOnDemandSelection,
  buildMetadataStatement,
  cursorBinding,
  decodeCursor,
  encodeCursor,
  likeContains,
  localizeLine,
  positiveTerms,
  rankingPrefix,
  rankWorkingBodies,
  searchDocuments,
  workingChunkRows,
} from '../../src/search/search.js';
import { retryOnSerializationFailure } from '../../src/operations.js';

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
  const masked = (
    normalizeMaskedIds(new Set([M1.toUpperCase(), M2.toUpperCase()])) as {
      ids: ReadonlySet<string>;
    }
  ).ids;
  const { sql: text, params } = render(
    buildContentStatement(
      ref,
      'dragon',
      masked,
      { score: '0.5', path: 'a', documentId: ID },
      11,
    ),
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
    /"collection_search_chunk"\."collection_id" = "collection_document_version"\."collection_id" and "collection_search_chunk"\."digest" = "collection_document_version"\."body_sha256"/,
  );
});

test('metadata statement escapes, covers path title and labels, and orders by path then id', () => {
  const { sql: text, params } = render(
    buildMetadataStatement(ref, '50%_x', new Set(), undefined, 6),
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
  let statements = 0;
  const tx = {
    execute: () => {
      statements += 1;
      return Promise.resolve({ rows: [] });
    },
  } as unknown as Tx;
  const refused = async (bodies: { id: string; text: string }[]) =>
    rankWorkingBodies(tx, bodies, 'x');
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
  assert.equal(statements, 0);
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

/** Records statements; `select` chains (edition existence) resolve to `editionRows`. */
function fakeDb(editionRows: unknown[], executeRows: unknown[][] = []) {
  const log: string[] = [];
  const queue = [...executeRows];
  const chain: unknown = new Proxy(() => undefined, {
    get: (_t, key) =>
      key === 'then'
        ? (resolve: (value: unknown) => void) => {
            resolve(editionRows);
          }
        : () => chain,
  });
  const tx: Record<string, unknown> = {
    // the savepoint of a statement: same recorder
    transaction: async (fn: (sp: unknown) => Promise<unknown>) => fn(tx),
    select: () => {
      log.push('select');
      return chain;
    },
    execute: () => {
      log.push('execute');
      return Promise.resolve({ rows: queue.shift() ?? [] });
    },
  };
  const db = {
    transaction: async (fn: (tx: Tx) => Promise<unknown>) =>
      fn(tx as unknown as Tx),
  } as unknown as Db;
  return { db, log };
}

const authorizeOk = () => Promise.resolve(undefined);

test('DC-53 DC-88 an empty, too-long, NUL or no-positive-term query and a malformed cursor are refused before any read', async () => {
  const fake = fakeDb([{ edition: 3 }]);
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
      await searchDocuments(fake.db, ref, { ...base, query }),
      { kind: 'invalid-query', reason },
      JSON.stringify(query.slice(0, 20)),
    );
  }
  assert.equal(
    (
      await searchDocuments(fake.db, ref, {
        ...base,
        query: 'a\ud800',
        mode: 'metadata',
      })
    ).kind,
    'invalid-query',
  );
  assert.deepEqual(
    await searchDocuments(fake.db, ref, {
      ...base,
      query: 'x',
      cursor: 'garbage!',
    }),
    { kind: 'invalid-cursor' },
  );
  assert.deepEqual(fake.log, []);
  // A query of exactly the limit and a negation-only metadata query are accepted.
  for (const [query, mode] of [
    ['x'.repeat(MAX_QUERY_LENGTH), 'content'],
    ['-castle', 'metadata'],
  ] as const) {
    assert.equal(
      (
        await searchDocuments(fakeDb([{ edition: 3 }]).db, ref, {
          ...base,
          query,
          mode,
        })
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
    const fake = fakeDb([{ edition: 3 }]);
    for (const mode of ['content', 'metadata'] as const) {
      assert.deepEqual(
        await searchDocuments(fake.db, ref, {
          query: 'x',
          mode,
          limit: 5,
          maskedDocumentIds,
          authorize: authorizeOk,
        }),
        { kind: 'invalid-query', reason },
      );
    }
    assert.deepEqual(
      await documentHistory(fake.db, ref, ID, {
        authorize: authorizeOk,
        maskedDocumentIds,
      }),
      { kind: 'invalid-query', reason },
    );
    assert.deepEqual(fake.log, []);
  }
  const atLimit = fakeDb([{ edition: 3 }]);
  const limitIds = new Set([...tooMany].slice(0, MAX_MASKED_DOCUMENTS));
  assert.equal(
    (
      await searchDocuments(atLimit.db, ref, {
        query: 'x',
        mode: 'metadata',
        limit: 5,
        maskedDocumentIds: limitIds,
        authorize: authorizeOk,
      })
    ).kind,
    'ok',
  );
});

test('DC-47 DC-39 authorize runs first; a throw reads nothing and reaches the caller; a missing edition is not-available', async () => {
  const denied = fakeDb([{ edition: 3 }]);
  await assert.rejects(
    searchDocuments(denied.db, ref, {
      query: 'x',
      mode: 'content',
      limit: 5,
      authorize: () => {
        return Promise.reject(new Error('denied'));
      },
    }),
    /denied/,
  );
  assert.deepEqual(denied.log, []);

  const missing = fakeDb([]);
  assert.deepEqual(
    await searchDocuments(missing.db, ref, {
      query: 'x',
      mode: 'metadata',
      limit: 5,
      authorize: authorizeOk,
    }),
    { kind: 'not-available' },
  );
  assert.deepEqual(
    missing.log,
    ['select'],
    'no search statement for a missing edition',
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
  }));
  const fake = fakeDb([{ edition: 3 }], [[{ indexed: true }], [], rows]);
  const result = await searchDocuments(fake.db, ref, {
    query: 'dragon',
    mode: 'content',
    limit: 2,
    authorize: authorizeOk,
  });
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
  const clamped = await searchDocuments(
    fakeDb([{ edition: 3 }], [[{ indexed: true }], [], many]).db,
    ref,
    { query: 'dragon', mode: 'content', limit: 1000, authorize: authorizeOk },
  );
  assert.ok(clamped.kind === 'ok');
  assert.equal(clamped.items.length, 100);
  assert.equal(
    decodeCursor(clamped.nextCursor ?? '', binding, 'content')?.path,
    'q099',
  );
});

test('DC-78 DC-89 a statement timeout is reported as incomplete, not as no matches', async () => {
  const tx = {
    select: () => ({
      then: (r: (v: unknown) => void) => {
        r([{ edition: 3 }]);
      },
      from() {
        return this;
      },
      where() {
        return this;
      },
    }),
  };
  let calls = 0;
  const db = {
    transaction: async (fn: (tx: Tx) => Promise<unknown>) => {
      const inner: Record<string, unknown> = {
        ...tx,
        transaction: async (f: (sp: unknown) => Promise<unknown>) => f(inner),
        execute: () => {
          calls += 1;
          if (calls === 2) {
            return Promise.reject(
              Object.assign(new Error('x'), { cause: { code: '57014' } }),
            );
          }
          return Promise.resolve({ rows: [] });
        },
      };
      return fn(inner as unknown as Tx);
    },
  } as unknown as Db;
  assert.deepEqual(
    await searchDocuments(db, ref, {
      query: 'x',
      mode: 'metadata',
      limit: 5,
      authorize: authorizeOk,
    }),
    { kind: 'ok', items: [], incomplete: true },
  );
});

test('DC-59 rankWorkingBodies refuses bad queries and bodies; ranks by score then id', async () => {
  const tx = {
    execute: () =>
      Promise.resolve({
        rows: [
          { id: 'b', score: '0.2', best_chunk: 1 },
          { id: 'a', score: '0.2', best_chunk: 0 },
          { id: 'c', score: '0.9', best_chunk: 2 },
        ],
      }),
  } as unknown as Tx;
  assert.equal((await rankWorkingBodies(tx, [], '-x')).kind, 'invalid-query');
  assert.equal(
    (await rankWorkingBodies(tx, [{ id: 'a', text: 'a\0' }], 'x')).kind,
    'invalid-bodies',
  );
  const ok = await rankWorkingBodies(tx, [{ id: 'a', text: 'x' }], 'x');
  assert.ok(ok.kind === 'ok');
  assert.deepEqual(
    ok.ranked.map((r) => r.id),
    ['c', 'a', 'b'],
  );
  assert.deepEqual(await rankWorkingBodies(tx, [{ id: 'a', text: '' }], 'x'), {
    kind: 'ok',
    ranked: [],
  });
});

test('DC-42 DC-47 documentHistory authorizes first, validates the edition and the cursor', async () => {
  const denied = fakeDb([{ edition: 3 }]);
  await assert.rejects(
    documentHistory(denied.db, ref, ID, {
      authorize: () => {
        return Promise.reject(new Error('denied'));
      },
    }),
    /denied/,
  );
  assert.deepEqual(denied.log, []);
  const missing = fakeDb([]);
  assert.deepEqual(
    await documentHistory(missing.db, ref, ID, { authorize: authorizeOk }),
    { kind: 'not-available' },
  );
  assert.deepEqual(missing.log, ['select']);
  assert.deepEqual(
    await documentHistory(missing.db, ref, ID, {
      authorize: authorizeOk,
      beforeEdition: 0,
    }),
    { kind: 'invalid-cursor' },
  );
  const versions = [3, 2, 1].map((n) => ({
    versionId: ID,
    fromEdition: n,
    toEdition: null,
    path: 'p',
    title: 't',
  }));
  const paged = fakeDb(versions);
  const page = await documentHistory(paged.db, ref, ID, {
    authorize: authorizeOk,
    limit: 2,
  });
  assert.ok(page.kind === 'ok');
  assert.equal(page.versions.length, 2);
  assert.equal(page.nextBeforeEdition, 2);
  assert.deepEqual(
    await documentHistory(paged.db, ref, 'not-a-uuid', {
      authorize: authorizeOk,
    }),
    { kind: 'not-available' },
  );
});

// ---------------------------------------------------------------------------
// On-demand ranked search, snapshot and retry
// ---------------------------------------------------------------------------

const docId = (n: number) => `00000000-0000-4000-8000-00000000000${String(n)}`;

/** Transaction double for a non-indexed edition; answers each statement by its SQL text. */
function onDemandDb(opts: {
  versions: { id: number; path: string; bytes: number; text: string }[];
  scores: Record<string, number>;
  decodeDelayMs?: number;
}) {
  const statements: string[] = [];
  // The fake serves indexed text, which a read verifies against the body digest (DC-76).
  const texts = new Map(opts.versions.map((v) => [v.id, v.text]));
  const digest = (id: number) =>
    createHash('sha256')
      .update(must(texts.get(id)))
      .digest('hex');
  const chain: Record<string, unknown> = {
    then: (resolve: (v: unknown) => void) => {
      resolve([{ edition: 3 }]);
    },
  };
  for (const method of ['from', 'where']) {
    chain[method] = () => chain;
  }
  const tx: Record<string, unknown> = {
    select: () => chain,
    transaction: async (fn: (sp: unknown) => Promise<unknown>) => fn(tx),
    execute: async (query: Parameters<PgDialect['sqlToQuery']>[0]) => {
      const text = render(query).sql;
      statements.push(text);
      if (text.includes('collection_indexed_edition')) {
        return { rows: [{ indexed: false }] };
      }
      if (text.includes('as byte_length')) {
        return {
          rows: opts.versions.map((v) => ({
            document_id: docId(v.id),
            version_id: docId(v.id),
            path: v.path,
            digest: digest(v.id),
            byte_length: v.bytes,
          })),
        };
      }
      if (text.includes('from collection_search_text')) {
        await new Promise((r) => setTimeout(r, opts.decodeDelayMs ?? 0));
        return {
          rows: opts.versions.map((v) => ({
            digest: digest(v.id),
            text: v.text,
          })),
        };
      }
      if (text.includes('jsonb_to_recordset')) {
        return {
          rows: Object.entries(opts.scores).map(([id, score]) => ({
            id: docId(Number(id)),
            score: String(score),
            best_chunk: 0,
          })),
        };
      }
      return { rows: [] };
    },
  };
  let isolation: unknown;
  const db = {
    transaction: async (fn: (t: Tx) => Promise<unknown>, config?: unknown) => {
      isolation = config;
      return fn(tx as unknown as Tx);
    },
  } as unknown as Db;
  return { db, statements, isolation: () => isolation };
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
  const first = await searchDocuments(fake.db, ref, input);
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
  const second = await searchDocuments(fake.db, ref, {
    ...input,
    cursor: first.nextCursor,
  });
  assert.ok(second.kind === 'ok');
  assert.deepEqual(
    second.items.map((i) => i.path),
    ['b'],
  );
  assert.equal(second.items[0]?.line, 1);
  assert.equal(second.nextCursor, undefined);
  assert.equal(second.incomplete, true, 'incomplete repeats on every page');
  assert.deepEqual(fake.isolation(), { isolationLevel: 'repeatable read' });
  // the text of the on-demand bodies is never ranked past the bound
  assert.ok(!fake.statements.some((s) => s.includes('d4')));
});

test('DC-78 on-demand ranked search: a whole edition within the bounds is not incomplete', async () => {
  const fake = onDemandDb({
    versions: onDemandVersions.slice(0, 3),
    scores: { 1: 0.5, 2: 0.5, 3: 0.9 },
  });
  const result = await searchDocuments(fake.db, ref, {
    query: 'dragon',
    mode: 'content',
    limit: 10,
    authorize: authorizeOk,
  });
  assert.ok(result.kind === 'ok');
  assert.equal(result.items.length, 3);
  assert.equal('incomplete' in result, false);
});

test('DC-78 DC-89 on-demand ranked search: the statement budget returns incomplete instead of ranking', async () => {
  const fake = onDemandDb({
    versions: onDemandVersions.slice(0, 3),
    scores: { 1: 0.5 },
    decodeDelayMs: 25,
  });
  const result = await searchDocuments(fake.db, ref, {
    query: 'dragon',
    mode: 'content',
    limit: 10,
    authorize: authorizeOk,
    statementTimeoutMs: 5,
  });
  assert.deepEqual(result, { kind: 'ok', items: [], incomplete: true });
  assert.ok(
    !fake.statements.some((s) => s.includes('jsonb_to_recordset')),
    'nothing ranked after the deadline',
  );
});

test('negative: the on-demand selection never references collection_search_*', () => {
  const { sql: text } = render(buildOnDemandSelection(ref, new Set([M1]), 501));
  assert.doesNotMatch(text, /collection_search_/);
  assert.match(text, /"collection_content"\."byte_length"/);
  assert.match(
    text,
    /order by "collection_document_version"\."path" collate "C", /,
  );
});

test('a serialization failure (40001, also wrapped as a cause) retries the whole transaction once, then throws', async () => {
  const wrapped = () =>
    Object.assign(new Error('Failed query'), { cause: { code: '40001' } });
  let calls = 0;
  assert.equal(
    await retryOnSerializationFailure(() => {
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
    retryOnSerializationFailure(() => {
      calls += 1;
      return Promise.reject(wrapped());
    }),
    /Failed query/,
  );
  assert.equal(calls, 2, 'a second failure is thrown');
  calls = 0;
  await assert.rejects(
    retryOnSerializationFailure(() => {
      calls += 1;
      return Promise.reject(
        Object.assign(new Error('other'), { code: '23505' }),
      );
    }),
    /other/,
  );
  assert.equal(calls, 1, 'other errors are not retried');
  calls = 0;
  await retryOnSerializationFailure(() => {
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
  let transactions = 0;
  const db = {
    transaction: () => {
      transactions += 1;
      return Promise.reject(
        Object.assign(new Error('Failed query'), {
          cause: { code: '40001' },
        }),
      );
    },
  } as unknown as Db;
  await assert.rejects(
    searchDocuments(db, ref, {
      query: 'x',
      mode: 'metadata',
      limit: 5,
      authorize: authorizeOk,
    }),
    /Failed query/,
  );
  assert.equal(transactions, 2);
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
  const tx = {
    execute: () =>
      Promise.resolve({
        rows: [{ id: 'w', score: '0.5', best_chunk: best }],
      }),
  } as unknown as Tx;
  const ranked = await rankWorkingBodies(tx, [{ id: 'w', text }], 'Dragon');
  assert.ok(ranked.kind === 'ok');
  assert.deepEqual(ranked.ranked, [{ id: 'w', score: 0.5, line: 1001 }]);
  const none = await rankWorkingBodies(tx, [{ id: 'w', text }], 'castle');
  assert.ok(none.kind === 'ok');
  assert.equal(none.ranked[0]?.line, null);
});
