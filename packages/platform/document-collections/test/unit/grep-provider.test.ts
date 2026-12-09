import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  FileNotFoundError,
  UnsupportedGrepPatternError,
} from '@mastra/core/workspace';
import { drizzle } from 'drizzle-orm/node-postgres';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { Db, Tx } from '@offscreen/db';
import { editionFilesystem } from '../../src/adapters/mastra-filesystem/edition-filesystem.js';
import {
  GrepIncompleteError,
  GrepMaskError,
  buildCandidateWhere,
  buildOnDemandPageQuery,
  buildPageQuery,
  decodeBatches,
  grepEdition,
  isPgNarrowable,
  relativeTo,
  scanPages,
  type CandidateRow,
  type PageFetcher,
  type ScanOptions,
} from '../../src/adapters/mastra-filesystem/grep.js';
import { normalizeMaskedIds } from '../../src/search/mask.js';

const MID = 'aaaaaaaa-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
const ref = {
  collectionId: '00000000-0000-4000-8000-000000000001',
  edition: 3,
};
const row = (path: string, text: string, id = path): CandidateRow => ({
  documentId: id,
  path,
  text,
  utf8Bytes: Buffer.byteLength(text),
});

/** A stub fetcher over sorted rows, with the same keyset semantics as the SQL. */
function stubFetcher(rows: CandidateRow[]) {
  const sorted = [...rows].sort((a, b) =>
    a.path === b.path
      ? a.documentId.localeCompare(b.documentId)
      : a.path < b.path
        ? -1
        : 1,
  );
  const calls: Array<{ after: unknown; size: number }> = [];
  const fetch: PageFetcher = async (after, size, maxBytes = Infinity) => {
    calls.push({ after, size });
    const start =
      after === undefined
        ? 0
        : sorted.findIndex(
            (r) => r.path === after.path && r.documentId === after.documentId,
          ) + 1;
    // Same page rule as the SQL: rows while the running total fits, always the first.
    const window = sorted.slice(start, start + size);
    let running = 0;
    const kept: CandidateRow[] = [];
    for (const r of window) {
      running += r.utf8Bytes;
      if (kept.length > 0 && running > maxBytes) {
        break;
      }
      kept.push(r);
    }
    const next = window[kept.length];
    const last = kept[kept.length - 1];
    return next !== undefined && last !== undefined
      ? [...kept.slice(0, -1), { ...last, byteCut: true }]
      : kept;
  };
  return { fetch, calls };
}

const scan = (over: Partial<ScanOptions> = {}): ScanOptions => ({
  regex: /foo/g,
  scope: '',
  maxScanBytes: 1_000_000,
  pageSize: 2,
  ...over,
});

test('pages in order, relative paths, only matching documents are returned', async () => {
  const { fetch, calls } = stubFetcher([
    row('b.md', 'foo'),
    row('a.md', 'x\nfoo'),
    row('c.md', 'no'),
    row('d.md', 'foo'),
  ]);
  const out = await scanPages(fetch, scan());
  assert.deepEqual(
    out.results.map((r) => r.path),
    ['a.md', 'b.md', 'd.md'],
  );
  assert.equal(out.results[0]?.matches[0]?.line, 2);
  assert.equal(out.incomplete, undefined);
  assert.equal(calls.length, 3); // 2 + 2 + empty-short page
});

test('maxTotalMatches ends the scan WITHOUT incomplete; a later document is not read', async () => {
  const { fetch, calls } = stubFetcher([
    row('a', 'foo\nfoo'),
    row('b', 'foo'),
    row('c', 'foo'),
  ]);
  const out = await scanPages(fetch, scan({ maxTotalMatches: 2, pageSize: 1 }));
  assert.equal(out.incomplete, undefined);
  assert.equal(out.results.length, 1);
  assert.equal(out.results[0]?.matches.length, 2);
  assert.equal(calls.length, 1);
});

test('maxTotalMatches mid-document keeps the prefix and is not incomplete', async () => {
  const { fetch } = stubFetcher([row('a', 'foo\nfoo\nfoo')]);
  const out = await scanPages(fetch, scan({ maxTotalMatches: 2 }));
  assert.equal(out.results[0]?.matches.length, 2);
  assert.equal(out.incomplete, undefined);
});

test('the scan-byte bound reports incomplete with the deterministic prefix', async () => {
  const rows = [row('a', 'foo'), row('b', 'foo'), row('c', 'foo')];
  const first = await scanPages(
    stubFetcher(rows).fetch,
    scan({ maxScanBytes: 7 }),
  );
  const second = await scanPages(
    stubFetcher([...rows].reverse()).fetch,
    scan({ maxScanBytes: 7 }),
  );
  assert.equal(first.incomplete, 'scan-bytes');
  assert.deepEqual(
    first.results.map((r) => r.path),
    ['a', 'b'],
  );
  assert.deepEqual(second, first);
});

test('page byte cap: a single 8 MiB document still yields its row, pages stay bounded', async () => {
  const big = 'foo' + 'x'.repeat(8 * 1024 * 1024);
  const rows = [row('a', 'foo'), row('b', big), row('c', 'foo')];
  const { fetch, calls } = stubFetcher(rows);
  const page = await fetch(undefined, 500, 1024);
  assert.deepEqual(
    page.map((r) => r.path),
    ['a'],
  );
  assert.equal(page[0]?.byteCut, true);
  const second = await fetch({ path: 'a', documentId: 'a' }, 500, 1024);
  assert.deepEqual(
    second.map((r) => r.path),
    ['b'],
  ); // over budget alone, but the first row
  const out = await scanPages(
    fetch,
    scan({ pageSize: 500, pageMaxBytes: 1024, maxScanBytes: 100_000_000 }),
  );
  assert.deepEqual(
    out.results.map((r) => r.path),
    ['a', 'b', 'c'],
  );
  assert.equal(out.incomplete, undefined);
  assert.equal(
    calls.length,
    5,
    'a short but byte-cut page does not end the scan',
  );
});

test('the same call yields the same prefix whatever the page size or page byte budget', async () => {
  const rows = Array.from({ length: 23 }, (_, i) =>
    row(`d/${String(i).padStart(2, '0')}`, `foo ${'y'.repeat(i * 3)}`),
  );
  const reference = await scanPages(
    stubFetcher(rows).fetch,
    scan({ pageSize: 500, maxScanBytes: 150 }),
  );
  assert.equal(reference.incomplete, 'scan-bytes');
  for (const pageSize of [1, 2, 7, 500]) {
    for (const pageMaxBytes of [1, 40, 1000, 32 * 1024 * 1024]) {
      assert.deepEqual(
        await scanPages(
          stubFetcher(rows).fetch,
          scan({ pageSize, pageMaxBytes, maxScanBytes: 150 }),
        ),
        reference,
        `pageSize ${pageSize} budget ${pageMaxBytes}`,
      );
    }
  }
});

test('page statement: keyset order, window byte cap, first row always kept', () => {
  const q = new PgDialect().sqlToQuery(
    buildPageQuery(
      drizzle.mock() as unknown as Tx,
      undefined,
      { path: 'a', documentId: '00000000-0000-4000-8000-000000000009' },
      500,
      1234,
    ).getSQL(),
  );
  assert.match(
    q.sql,
    /sum\([^)]*\) over \(order by [^)]*collate "C"[^)]*rows between unbounded preceding and current row\)/,
  );
  assert.match(q.sql, /row_number\(\) over/);
  assert.match(q.sql, /"running" <= \$\d+::bigint or "ordinal" = 1/);
  assert.match(q.sql, /collate "C" asc, "page_running"."document_id" asc/);
  assert.match(q.sql, /limit \$\d+/);
  // the body text is joined after the limit and the window, never carried through them
  assert.equal(
    q.sql.split('"collection_search_text"."text"').length - 1,
    1,
    'text appears once, in the outer select',
  );
  const lastFrom = q.sql.lastIndexOf(' from ');
  assert.match(
    q.sql.slice(0, lastFrom),
    /^select "page_running"."document_id", "page_running"."path", "collection_search_text"."text"/,
  );
  assert.match(
    q.sql.slice(lastFrom),
    /inner join "collection_search_text" on \("collection_search_text"."collection_id" = "page_running"."collection_id" and "collection_search_text"."digest" = "page_running"."body_sha256"\)/,
  );
  assert.ok(q.params.includes(500) && q.params.includes(1234));
});

test('a statement timeout (57014, also wrapped as a cause) is incomplete, keeping earlier results', async () => {
  for (const wrap of [false, true]) {
    let n = 0;
    const fetch: PageFetcher = async () => {
      if (n++ === 0) {
        return [row('a', 'foo'), row('b', 'foo')];
      }
      const err = Object.assign(new Error('canceling statement'), {
        code: '57014',
      });
      throw wrap
        ? Object.assign(new Error('Failed query'), { cause: err })
        : err;
    };
    const out = await scanPages(fetch, scan());
    assert.equal(out.incomplete, 'statement-timeout');
    assert.deepEqual(
      out.results.map((r) => r.path),
      ['a', 'b'],
    );
  }
  const boom: PageFetcher = async () => {
    throw new Error('other');
  };
  await assert.rejects(scanPages(boom, scan()), /other/);
});

test('relative paths: directory root strips the prefix, file root yields the basename', () => {
  assert.equal(relativeTo('', 'a/b.md'), 'a/b.md');
  assert.equal(relativeTo('a', 'a/b/c.md'), 'b/c.md');
  assert.equal(relativeTo('a/b.md', 'a/b.md'), 'b.md');
});

test('narrowing decision: astral-sensitive `.`/`[^` and non-ASCII /i fall back to no narrowing', () => {
  for (const p of ['foo', 'a\\.b', '[.]x', '[a-z]+', '^a|b$', 'é']) {
    assert.equal(isPgNarrowable(p, true), true, p);
  }
  for (const p of ['a.b', '[^x]', 'a\\\\.b', '[unterminated']) {
    assert.equal(isPgNarrowable(p, true), false, p);
  }
  assert.equal(isPgNarrowable('é', false), false);
  assert.equal(isPgNarrowable('[🚀a]{2}', true), false);
  assert.equal(isPgNarrowable('abc', false), true);
});

test('candidate where: regex predicate only when narrowing, masking and scope bound as parameters', () => {
  const dialect = new PgDialect();
  const render = (where: ReturnType<typeof buildCandidateWhere>) =>
    dialect.sqlToQuery(where as never);
  const plain = render(buildCandidateWhere(ref, '', new Set(), undefined));
  assert.doesNotMatch(plain.sql, / ~\*? /);
  assert.doesNotMatch(plain.sql, /starts_with|<> all/i);
  const full = render(
    buildCandidateWhere(
      ref,
      'dir',
      (
        normalizeMaskedIds(new Set([MID.toUpperCase()])) as {
          ids: ReadonlySet<string>;
        }
      ).ids,
      { source: '(?n)foo', operator: '~*' },
    ),
  );
  assert.match(full.sql, /"text" ~\* \$/);
  assert.match(full.sql, /starts_with/);
  assert.match(full.sql, /<> all\(array\[\$\d+\]::uuid\[\]\)/);
  assert.ok(full.params.includes('(?n)foo'));
  assert.ok(
    full.params.includes(MID) && !full.params.includes(MID.toUpperCase()),
  );
  assert.ok(full.params.includes('dir/'));
});

/** Transaction double answering the isolation and indexed-edition checks of `grepEdition`. */
function snapshotTx(level = 'repeatable read', indexed = true): Tx {
  return {
    execute: async (query: Parameters<PgDialect['sqlToQuery']>[0]) => {
      const text = new PgDialect().sqlToQuery(query).sql;
      if (text.includes('transaction_isolation')) {
        return { rows: [{ level }] };
      }
      if (text.includes('collection_indexed_edition')) {
        return { rows: [{ indexed }] };
      }
      return { rows: [] };
    },
  } as unknown as Tx;
}

test('on-demand page query: sizes from collection_content, no text and no collection_search_*', () => {
  const q = new PgDialect().sqlToQuery(
    buildOnDemandPageQuery(
      drizzle.mock() as unknown as Tx,
      undefined,
      undefined,
      500,
      1234,
    ).getSQL(),
  );
  assert.match(q.sql, /"collection_content"\."byte_length"/);
  assert.match(
    q.sql,
    /"collection_content"\."collection_id" = "collection_document_version"\."collection_id"/,
  );
  assert.match(
    q.sql,
    /"collection_content"\."digest" = "collection_document_version"\."body_sha256"/,
  );
  assert.doesNotMatch(q.sql, /collection_search_/);
  assert.doesNotMatch(q.sql, /"text"/);
  assert.match(
    q.sql,
    /select "document_id", "path", "body_sha256", "byte_length", /,
  );
});

test('grepEdition: a non-REPEATABLE READ transaction throws before any data query', async () => {
  let fetcherBuilt = false;
  for (const level of ['read committed', 'serializable']) {
    await assert.rejects(
      grepEdition(
        snapshotTx(level),
        ref,
        { pattern: 'foo', path: '', caseSensitive: true },
        () => {
          fetcherBuilt = true;
          return stubFetcher([]).fetch;
        },
      ),
      /REPEATABLE READ/,
    );
  }
  assert.equal(fetcherBuilt, false);
});

test('grepEdition: an on-demand edition is never narrowed and never reads collection_search_*', async () => {
  let seen: { sql: string; params: unknown[] } | undefined;
  let source: string | undefined;
  await grepEdition(
    snapshotTx('repeatable read', false),
    ref,
    { pattern: '^foo', path: '', caseSensitive: false },
    (_tx, where, pageSource) => {
      seen = new PgDialect().sqlToQuery(where as never);
      source = pageSource;
      return stubFetcher([]).fetch;
    },
  );
  assert.equal(source, 'on-demand');
  assert.doesNotMatch(seen?.sql ?? '', / ~\*? |collection_search_/);
  assert.ok(!seen?.params.includes('(?n)^foo'));
});

test('grepEdition: over-long pattern is unsupported; masked ids and scope reach the query', async () => {
  const tx = snapshotTx();
  await assert.rejects(
    grepEdition(tx, ref, {
      pattern: 'a'.repeat(1001),
      path: '',
      caseSensitive: true,
    }),
    UnsupportedGrepPatternError,
  );
  let seen = '';
  const out = await grepEdition(
    tx,
    ref,
    {
      pattern: 'a.b',
      path: 'dir',
      caseSensitive: true,
      maskedDocumentIds: new Set([MID]),
    },
    (_tx, where) => {
      seen = new PgDialect().sqlToQuery(where as never).sql;
      return stubFetcher([row('dir/x', 'a-b')]).fetch;
    },
  );
  assert.match(seen, /<> all/i);
  assert.doesNotMatch(seen, / ~\*? /, '`.` is not narrowed (astral gap)');
  assert.deepEqual(
    out.results.map((r) => r.path),
    ['x'],
  );
});

test('grepEdition: NUL pattern, non-UUID mask and over-cap mask are explicit refusals, not driver errors', async () => {
  const tx = snapshotTx();
  await assert.rejects(
    grepEdition(tx, ref, { pattern: 'a\0b', path: '', caseSensitive: true }),
    UnsupportedGrepPatternError,
  );
  for (const [ids, reason] of [
    [new Set(['not-a-uuid']), 'invalid-masked-id'],
    [
      new Set(
        Array.from(
          { length: 5001 },
          (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
        ),
      ),
      'too-many-masked',
    ],
  ] as const) {
    await assert.rejects(
      grepEdition(tx, ref, {
        pattern: 'a',
        path: '',
        caseSensitive: true,
        maskedDocumentIds: ids,
      }),
      (e: unknown) => e instanceof GrepMaskError && e.reason === reason,
    );
  }
});

test('grepEdition: a narrowable pattern is passed to PostgreSQL with the (?n) source', async () => {
  let seen: { sql: string; params: unknown[] } | undefined;
  await grepEdition(
    snapshotTx(),
    ref,
    { pattern: '^foo', path: '', caseSensitive: false },
    (_tx, where) => {
      seen = new PgDialect().sqlToQuery(where as never);
      return stubFetcher([]).fetch;
    },
  );
  assert.ok(seen?.params.includes('(?n)^foo'));
  assert.match(seen?.sql ?? '', / ~\* /);
});

/** Transaction double: records the order of authorize and queries; queued rows per query. */
function fakeDb(queue: unknown[]) {
  const log: string[] = [];
  const tx = new Proxy({} as object, {
    get(_t, method: string) {
      return () => {
        log.push(`query:${method}`);
        const chain: unknown = new Proxy(() => undefined, {
          get: (_k, key) =>
            key === 'then'
              ? (resolve: (v: unknown) => void) => resolve(queue.shift() ?? [])
              : () => chain,
        });
        return chain;
      };
    },
  });
  const db = {
    transaction: async (fn: (t: Tx) => Promise<unknown>) => {
      log.push('begin');
      return fn(tx as Tx);
    },
  } as unknown as Db;
  return { db, log };
}

const EXISTS = [{ edition: 3 }];
const SNAPSHOT = [
  { rows: [{ level: 'repeatable read' }] },
  { rows: [{ indexed: true }] },
];

test('provider grep: authorize runs before any query; results are root-relative', async () => {
  const { db, log } = fakeDb([
    EXISTS,
    ...SNAPSHOT,
    [],
    [{ documentId: 'd', path: 'dir/a.md', text: 'foo', utf8Bytes: 3 }],
  ]);
  const fs = editionFilesystem({
    db,
    edition: ref,
    authorize: async () => void log.push('authorize'),
  });
  const out = await fs.grep?.({
    pattern: 'foo',
    path: '/dir',
    caseSensitive: true,
    includeHidden: true,
  });
  assert.deepEqual(log.slice(0, 3), ['begin', 'authorize', 'query:select']);
  assert.deepEqual(
    out?.map((r) => r.path),
    ['a.md'],
  );
});

test('provider grep: a throwing authorize reads nothing; a missing edition is FileNotFound', async () => {
  const denied = fakeDb([]);
  const fs = editionFilesystem({
    db: denied.db,
    edition: ref,
    authorize: async () => {
      throw new Error('no');
    },
  });
  await assert.rejects(
    fs.grep!({
      pattern: 'x',
      path: '/',
      caseSensitive: true,
      includeHidden: false,
    }),
    /no/,
  );
  assert.deepEqual(denied.log, ['begin']);
  const missing = fakeDb([[]]);
  const fs2 = editionFilesystem({
    db: missing.db,
    edition: ref,
    authorize: async () => undefined,
  });
  await assert.rejects(
    fs2.grep!({
      pattern: 'x',
      path: '/',
      caseSensitive: true,
      includeHidden: false,
    }),
    FileNotFoundError,
  );
});

test('provider grep: traversal path searches nothing (no document query after the existence check)', async () => {
  const { db, log } = fakeDb([EXISTS]);
  const fs = editionFilesystem({
    db,
    edition: ref,
    authorize: async () => undefined,
  });
  const out = await fs.grep!({
    pattern: 'foo',
    path: '/../other',
    caseSensitive: true,
    includeHidden: false,
  });
  assert.deepEqual(out, []);
  assert.equal(log.filter((l) => l === 'query:select').length, 1);
});

test('provider grep: a scan bound raises GrepIncompleteError, never a silent prefix', async () => {
  const { db } = fakeDb([
    EXISTS,
    ...SNAPSHOT,
    [],
    [
      { documentId: 'a', path: 'a', text: 'foo', utf8Bytes: 3 },
      { documentId: 'b', path: 'b', text: 'foo', utf8Bytes: 3 },
    ],
  ]);
  const fs = editionFilesystem({
    db,
    edition: ref,
    authorize: async () => undefined,
    grepLimits: { maxScanBytes: 4, statementTimeoutMs: 1000 },
  });
  await assert.rejects(
    fs.grep!({
      pattern: 'foo',
      path: '/',
      caseSensitive: true,
      includeHidden: false,
    }),
    (e: unknown) =>
      e instanceof GrepIncompleteError &&
      e.reason === 'scan-bytes' &&
      e.code === 'GREP_INCOMPLETE' &&
      !(e instanceof UnsupportedGrepPatternError),
  );
});

test('on-demand decode batches hold at most 8 MiB each, keep path order and never split a body', () => {
  const MiB = 1024 * 1024;
  const rows = [
    { digest: 'a', utf8Bytes: 5 * MiB },
    { digest: 'b', utf8Bytes: 3 * MiB },
    { digest: 'c', utf8Bytes: 1 },
    { digest: 'd', utf8Bytes: 8 * MiB },
    { digest: 'e', utf8Bytes: 9 * MiB },
  ];
  assert.deepEqual(decodeBatches(rows), [['a', 'b'], ['c'], ['d'], ['e']]);
  assert.deepEqual(decodeBatches([]), []);
});
