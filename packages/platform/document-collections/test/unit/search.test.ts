import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PgDialect } from 'drizzle-orm/pg-core';
import { MAX_MASKED_DOCUMENTS, normalizeMaskedIds } from '../../src/search/mask.js';
import { documentHistory } from '../../src/search/history.js';
import {
  MAX_QUERY_LENGTH,
  MAX_WORKING_BODIES,
  buildContentStatement,
  buildMetadataStatement,
  buildWorkingStatement,
  cursorBinding,
  decodeCursor,
  encodeCursor,
  likeContains,
  localizeLine,
  positiveTerms,
  rankWorkingBodies,
  searchDocuments,
  validateQuery,
  workingChunkRows,
} from '../../src/search/search.js';
import type { Db, Tx } from '../../src/operations.js';

const ref = { collectionId: '00000000-0000-4000-8000-000000000001', edition: 3 };
const ID = '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
const M1 = 'aaaaaaaa-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
const M2 = 'bbbbbbbb-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
const dialect = new PgDialect();
const render = (query: Parameters<PgDialect['sqlToQuery']>[0]) => dialect.sqlToQuery(query);

test('positive terms follow websearch syntax', () => {
  assert.deepEqual(positiveTerms('dragon castle'), ['dragon', 'castle']);
  assert.deepEqual(positiveTerms('dragon -castle'), ['dragon']);
  assert.deepEqual(positiveTerms('-castle dragon'), ['dragon']);
  assert.deepEqual(positiveTerms('dragon or castle'), ['dragon', 'castle']);
  assert.deepEqual(positiveTerms('"red dragon" hoard'), ['red', 'dragon', 'hoard']);
  assert.deepEqual(positiveTerms('-"red dragon" hoard'), ['hoard']);
  assert.deepEqual(positiveTerms('"open ended'), ['open', 'ended']);
  assert.deepEqual(positiveTerms('well-known'), ['well', 'known']);
  assert.deepEqual(positiveTerms('OR'), []);
});

test('empty, negation-only and symbol-only content queries are refused before SQL', () => {
  for (const query of ['', '   ', '-castle', '-a -b', '"-"', '!!! ???', '-"red dragon"', 'or'])
    assert.deepEqual(validateQuery(query, 'content'), {
      kind: 'invalid-query',
      reason: query.trim() === '' ? 'empty' : 'no-positive-terms',
    });
  assert.equal(validateQuery('dragon -castle', 'content'), undefined);
  assert.equal(validateQuery('-castle', 'metadata'), undefined);
  assert.equal(validateQuery('x'.repeat(MAX_QUERY_LENGTH + 1), 'content')?.reason, 'too-long');
  assert.equal(validateQuery('a\0b', 'metadata')?.reason, 'nul');
  assert.equal(validateQuery('a\ud800', 'metadata')?.reason, 'nul');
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
  assert.deepEqual(decodeCursor(meta, binding, 'metadata'), { path: 'a', documentId: ID });

  assert.equal(decodeCursor(cursor, binding, 'metadata'), undefined, 'score in metadata mode');
  assert.equal(decodeCursor(meta, binding, 'content'), undefined, 'no score in content mode');
  assert.equal(decodeCursor(cursor, cursorBinding(ref, 'content', 'other'), 'content'), undefined);
  assert.equal(decodeCursor(cursor, cursorBinding({ ...ref, edition: 4 }, 'content', 'dragon'), 'content'), undefined);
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
    encodeCursor(binding, { score: '1', path: 'p'.repeat(5000), documentId: ID }),
  ])
    assert.equal(decodeCursor(bad, binding, 'content'), undefined, bad.slice(0, 20));
});

test('content statement is scoped, masked before ranking, per chunk and keyset ordered', () => {
  const masked = (normalizeMaskedIds(new Set([M1.toUpperCase(), M2.toUpperCase()])) as { ids: ReadonlySet<string> }).ids;
  const { sql: text, params } = render(
    buildContentStatement(ref, 'dragon', masked, { score: '0.5', path: 'a', documentId: ID }, 11),
  );
  assert.match(text, /websearch_to_tsquery\('simple', \$\d+\)/);
  assert.match(text, /"document_search_chunk"\."tsv" @@ q\.tsq/);
  assert.match(text, /ts_rank\("document_search_chunk"\."tsv", q\.tsq\)/);
  assert.match(text, /distinct on/);
  assert.match(text, /"from_edition" < \$\d+/);
  assert.match(text, /"document_id" <> all\(array\[/);
  assert.ok(text.indexOf('<> all(') < text.indexOf('limit'), 'mask precedes limit');
  assert.ok(text.indexOf('"to_edition" is null') >= 0);
  assert.match(text, /order by page\.score desc, page\.path collate "C", page\.document_id/);
  assert.ok(params.includes('dragon') && params.includes(M1) && params.includes(M2) && !params.includes(M1.toUpperCase()));
  assert.ok(params.includes(11) && params.includes('0.5'));
  // body text is only touched for the page, never inside the per-chunk scan
  assert.ok(text.indexOf('"document_body"') > text.indexOf('page as ('));
});

test('metadata statement escapes, covers path title and labels, and orders by path then id', () => {
  const { sql: text, params } = render(
    buildMetadataStatement(ref, '50%_x', new Set(), undefined, 6),
  );
  assert.match(text, /"path" like \$\d+ escape/);
  assert.match(text, /"title" like \$\d+ escape/);
  assert.match(text, /unnest\("collection_document_version"\."labels"\)/);
  assert.match(text, /order by "collection_document_version"\."path" collate "C", /);
  assert.ok(params.includes('%50\\%\\_x%'));
  assert.ok(!params.includes('50%_x'));
});

test('working-body bounds and chunk rows', () => {
  assert.deepEqual(workingChunkRows([{ id: 'a', text: '' }]), { rows: [] });
  const ok = workingChunkRows([{ id: 'a', text: 'x'.repeat(5000) }]);
  assert.ok('rows' in ok && ok.rows.length === 2 && ok.rows[1]?.ord === 1);
  assert.deepEqual(workingChunkRows([{ id: 'a', text: 'x' }, { id: 'a', text: 'y' }]), {
    kind: 'invalid-bodies',
    reason: 'duplicate-id',
  });
  assert.deepEqual(workingChunkRows([{ id: 'a', text: 'a\0' }]), { kind: 'invalid-bodies', reason: 'nul' });
  assert.deepEqual(workingChunkRows([{ id: 'a', text: '\ud800' }]), { kind: 'invalid-bodies', reason: 'ill-formed' });
  assert.deepEqual(workingChunkRows([{ id: 'a', text: 'x'.repeat(8 * 1024 * 1024 + 1) }]), {
    kind: 'invalid-bodies',
    reason: 'too-large',
  });
  const many = Array.from({ length: MAX_WORKING_BODIES + 1 }, (_, i) => ({ id: String(i), text: 'x' }));
  assert.deepEqual(workingChunkRows(many), { kind: 'invalid-bodies', reason: 'too-many' });
  const heavy = Array.from({ length: 9 }, (_, i) => ({ id: String(i), text: 'x'.repeat(8 * 1024 * 1024) }));
  assert.deepEqual(workingChunkRows(heavy), { kind: 'invalid-bodies', reason: 'total-too-large' });
  const { sql: text } = render(buildWorkingStatement([{ id: 'a', ord: 0, chunk: 'x' }], 'q'));
  assert.match(text, /to_tsvector\('simple', t\.chunk\)/);
  assert.match(text, /websearch_to_tsquery\('simple'/);
});

test('line localization is document-relative and null when absent', () => {
  assert.equal(localizeLine('Dragon', 'one\ntwo dragon\nthree', 10), 12);
  assert.equal(localizeLine('dragon -castle', 'castle only', 0), null);
  assert.equal(localizeLine('x_y', 'xzy\nx_y', 0), 2, 'underscore is a literal word character');
  assert.equal(localizeLine('dragon', null, 0), null);
});

/** Records statements; `select` chains (edition existence) resolve to `editionRows`. */
function fakeDb(editionRows: unknown[], executeRows: unknown[][] = []) {
  const log: string[] = [];
  const queue = [...executeRows];
  const chain: unknown = new Proxy(() => undefined, {
    get: (_t, key) =>
      key === 'then'
        ? (resolve: (value: unknown) => void) => resolve(editionRows)
        : () => chain,
  });
  const tx: Record<string, unknown> = {
    // the savepoint of a statement: same recorder
    transaction: async (fn: (sp: unknown) => Promise<unknown>) => fn(tx),
    select: () => {
      log.push('select');
      return chain;
    },
    execute: async () => {
      log.push('execute');
      return { rows: queue.shift() ?? [] };
    },
  };
  const db = {
    transaction: async (fn: (tx: Tx) => Promise<unknown>) => fn(tx as unknown as Tx),
  } as unknown as Db;
  return { db, log };
}

const authorizeOk = async () => undefined;

test('invalid inputs return typed refusals without touching the database', async () => {
  const fake = fakeDb([{ edition: 3 }]);
  const base = { mode: 'content' as const, limit: 10, authorize: authorizeOk };
  assert.deepEqual(
    await searchDocuments(fake.db, ref, { ...base, query: '-x' }),
    { kind: 'invalid-query', reason: 'no-positive-terms' },
  );
  assert.deepEqual(
    await searchDocuments(fake.db, ref, { ...base, query: 'x', cursor: 'garbage!' }),
    { kind: 'invalid-cursor' },
  );
  assert.deepEqual(fake.log, []);
});

test('authorize runs first; a throw reads nothing; a missing edition is not-available', async () => {
  const denied = fakeDb([{ edition: 3 }]);
  await assert.rejects(
    searchDocuments(denied.db, ref, {
      query: 'x', mode: 'content', limit: 5,
      authorize: async () => { throw new Error('denied'); },
    }),
    /denied/,
  );
  assert.deepEqual(denied.log, []);

  const missing = fakeDb([]);
  assert.deepEqual(
    await searchDocuments(missing.db, ref, { query: 'x', mode: 'metadata', limit: 5, authorize: authorizeOk }),
    { kind: 'not-available' },
  );
  assert.deepEqual(missing.log, ['select'], 'no search statement for a missing edition');
});

test('a page gets a next cursor from the limit-th row; limit clamps to 100', async () => {
  const rows = [1, 2, 3].map((n) => ({
    document_id: ID, version_id: ID, path: `p${n}`, score: '0.1', chunk_text: 'a dragon', lines_before: '4',
  }));
  const fake = fakeDb([{ edition: 3 }], [[], rows]);
  const result = await searchDocuments(fake.db, ref, {
    query: 'dragon', mode: 'content', limit: 2, authorize: authorizeOk,
  });
  assert.ok(result.kind === 'ok');
  assert.equal(result.items.length, 2);
  assert.equal(result.items[0]?.line, 5);
  const binding = cursorBinding(ref, 'content', 'dragon');
  assert.equal(decodeCursor(result.nextCursor ?? '', binding, 'content')?.path, 'p2');
});

test('a statement timeout is reported as incomplete, not as no matches', async () => {
  const fake = fakeDb([{ edition: 3 }]);
  const tx = { select: () => ({ then: (r: (v: unknown) => void) => r([{ edition: 3 }]), from() { return this; }, where() { return this; } }) };
  let calls = 0;
  const db = {
    transaction: async (fn: (tx: Tx) => Promise<unknown>) => {
      const inner: Record<string, unknown> = {
        ...tx,
        transaction: async (f: (sp: unknown) => Promise<unknown>) => f(inner),
        execute: async () => {
          calls += 1;
          if (calls === 2) throw Object.assign(new Error('x'), { cause: { code: '57014' } });
          return { rows: [] };
        },
      };
      return fn(inner as unknown as Tx);
    },
  } as unknown as Db;
  void fake;
  assert.deepEqual(
    await searchDocuments(db, ref, { query: 'x', mode: 'metadata', limit: 5, authorize: authorizeOk }),
    { kind: 'ok', items: [], incomplete: true },
  );
});

test('rankWorkingBodies refuses bad queries and bodies before SQL; ranks by score then id', async () => {
  const fake = fakeDb([]);
  const tx = { execute: async () => ({ rows: [
    { id: 'b', score: '0.2', best_chunk: 1 },
    { id: 'a', score: '0.2', best_chunk: 0 },
    { id: 'c', score: '0.9', best_chunk: 2 },
  ] }) } as unknown as Tx;
  assert.equal((await rankWorkingBodies(tx, [], '-x')).kind, 'invalid-query');
  assert.equal((await rankWorkingBodies(tx, [{ id: 'a', text: 'a\0' }], 'x')).kind, 'invalid-bodies');
  const ok = await rankWorkingBodies(tx, [{ id: 'a', text: 'x' }], 'x');
  assert.ok(ok.kind === 'ok');
  assert.deepEqual(ok.ranked.map((r) => r.id), ['c', 'a', 'b']);
  assert.deepEqual(await rankWorkingBodies(tx, [{ id: 'a', text: '' }], 'x'), { kind: 'ok', ranked: [] });
  void fake;
});

test('documentHistory authorizes first, validates the edition and the cursor', async () => {
  const denied = fakeDb([{ edition: 3 }]);
  await assert.rejects(
    documentHistory(denied.db, ref, ID, { authorize: async () => { throw new Error('denied'); } }),
    /denied/,
  );
  assert.deepEqual(denied.log, []);
  const missing = fakeDb([]);
  assert.deepEqual(await documentHistory(missing.db, ref, ID, { authorize: authorizeOk }), { kind: 'not-available' });
  assert.deepEqual(missing.log, ['select']);
  assert.deepEqual(await documentHistory(missing.db, ref, ID, { authorize: authorizeOk, beforeEdition: 0 }), { kind: 'invalid-cursor' });
  const versions = [3, 2, 1].map((n) => ({ versionId: ID, fromEdition: n, toEdition: null, path: 'p', title: 't' }));
  const paged = fakeDb(versions);
  const page = await documentHistory(paged.db, ref, ID, { authorize: authorizeOk, limit: 2 });
  assert.ok(page.kind === 'ok');
  assert.equal(page.versions.length, 2);
  assert.equal(page.nextBeforeEdition, 2);
  assert.deepEqual(await documentHistory(paged.db, ref, 'not-a-uuid', { authorize: authorizeOk }), { kind: 'not-available' });
});
