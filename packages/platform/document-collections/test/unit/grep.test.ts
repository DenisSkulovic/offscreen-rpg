import assert from 'node:assert/strict';
import { test } from 'node:test';
import { UnsupportedGrepPatternError } from '@mastra/core/workspace';
import { drizzle } from 'drizzle-orm/node-postgres';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { Tx } from '@offscreen/db';
import { scriptedDatabase } from '@offscreen/db/testing';
import { editionCheck, indexedEdition } from '../fixtures/statements.js';
import { must } from '../fixtures/must.js';
import { normalizedMaskedIds } from '../fixtures/masked.js';
import { GrepMaskError } from '../../src/reading/grep/grep.errors.js';
import {
  type BodyMatcher,
  type PageQuery,
  type PageScope,
  type CandidateRow,
  type PageFetcher,
  type ScanOptions,
} from '../../src/reading/grep/grep.types.js';
import {
  buildCandidateWhere,
  buildOnDemandPageQuery,
  buildPageQuery,
} from '../../src/reading/grep/grep-page.mapper.js';
import { decodeBatches } from '../../src/reading/grep/grep.rules.js';
import { isPgNarrowable } from '../../src/reading/grep/dialect.rules.js';
import { extractLines } from '../../src/reading/grep/lines.rules.js';
import { EditionRepository } from '../../src/versions/edition.repository.js';
import type { GrepPageRepository } from '../../src/reading/grep/grep-page.repository.js';
import { GrepService } from '../../src/reading/grep/grep.service.js';
import { MatchWorkerClient } from '../../src/reading/grep/match-worker.client.js';
import { createDocumentCollectionServices } from '../../src/document-collections.module.js';

const snapshot = createDocumentCollectionServices();
/** Grep over the real edition reads, with the page statements replaced by ones that find nothing. */
const grepWith = (
  onPage: (where: PageQuery['where'], source: PageScope['source']) => void,
) => {
  const found = (source: PageScope['source']) => (_page: Tx, q: PageQuery) => {
    onPage(q.where, source);
    return Promise.resolve([]);
  };
  const pages: Pick<
    GrepPageRepository,
    'setStatementTimeout' | 'findIndexed' | 'findOnDemand'
  > = {
    setStatementTimeout: () => Promise.resolve(),
    findIndexed: found('indexed'),
    findOnDemand: found('on-demand'),
  };
  return new GrepService(
    new EditionRepository(),
    pages,
    snapshot.texts,
    new MatchWorkerClient(),
  );
};

const MID = 'aaaaaaaa-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
const ref = {
  collectionId: '00000000-0000-4000-8000-000000000001',
  edition: 3,
};
const row = (path: string, text: string, id = path): CandidateRow => ({
  documentId: id,
  versionId: `v-${id}`,
  path,
  text,
  utf8Bytes: Buffer.byteLength(text),
});

/** A stub fetcher over sorted rows, with the same keyset semantics as the SQL. */
function stubFetcher(rows: CandidateRow[]) {
  const sorted = [...rows].sort((a, b) => {
    if (a.path === b.path) {
      return a.documentId.localeCompare(b.documentId);
    }
    if (a.path < b.path) {
      return -1;
    }
    return 1;
  });
  const calls: { after: unknown; size: number }[] = [];
  const fetch: PageFetcher = (after, size, maxBytes) => {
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
    return Promise.resolve(
      next !== undefined && last !== undefined
        ? [...kept.slice(0, -1), { ...last, byteCut: true }]
        : kept,
    );
  };
  return { fetch, calls };
}

/** A same-thread stand-in for the worker matcher (its semantics are `extractLines`). */
const matcherOf = (regex: RegExp): BodyMatcher => ({
  matchBody: (text, bounds = {}) =>
    Promise.resolve(extractLines(text, regex, bounds)),
});
const later = () => performance.now() + 60_000;

const scan = (over: Partial<ScanOptions> = {}): ScanOptions => ({
  maxScanBytes: 1_000_000,
  pageSize: 2,
  pageMaxBytes: 32 * 1024 * 1024,
  matcher: matcherOf(/foo/g),
  deadlineAt: later(),
  ...over,
});
/** The options every `grepEdition` call carries from its caller. */
const bound = () => ({ deadlineAt: later(), matcher: matcherOf(/a/g) });

test('pages in order, logical paths, only matching documents are returned', async () => {
  const { fetch, calls } = stubFetcher([
    row('b.md', 'foo'),
    row('a.md', 'x\nfoo'),
    row('c.md', 'no'),
    row('d.md', 'foo'),
  ]);
  const out = await snapshot.grep.scanPages(fetch, scan());
  assert.deepEqual(
    out.results.map((r) => r.path),
    ['a.md', 'b.md', 'd.md'],
  );
  assert.equal(out.results[0]?.matches[0]?.line, 2);
  assert.equal(out.incomplete, undefined);
  assert.equal(calls.length, 3); // 2 + 2 + empty-short page
});

test('DC-78 maxTotalMatches ends the scan WITHOUT incomplete; a later document is not read', async () => {
  const { fetch, calls } = stubFetcher([
    row('a', 'foo\nfoo'),
    row('b', 'foo'),
    row('c', 'foo'),
  ]);
  const out = await snapshot.grep.scanPages(
    fetch,
    scan({ maxTotalMatches: 2, pageSize: 1 }),
  );
  assert.equal(out.incomplete, undefined);
  assert.equal(out.results.length, 1);
  assert.equal(out.results[0]?.matches.length, 2);
  assert.equal(calls.length, 1);
});

test('maxTotalMatches mid-document keeps the prefix and is not incomplete', async () => {
  const { fetch } = stubFetcher([row('a', 'foo\nfoo\nfoo')]);
  const out = await snapshot.grep.scanPages(
    fetch,
    scan({ maxTotalMatches: 2 }),
  );
  assert.equal(out.results[0]?.matches.length, 2);
  assert.equal(out.incomplete, undefined);
});

test('DC-78 DC-90 the scan-byte bound reports incomplete with the deterministic prefix', async () => {
  const rows = [row('a', 'foo'), row('b', 'foo'), row('c', 'foo')];
  const first = await snapshot.grep.scanPages(
    stubFetcher(rows).fetch,
    scan({ maxScanBytes: 7 }),
  );
  const second = await snapshot.grep.scanPages(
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
  const out = await snapshot.grep.scanPages(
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
  const reference = await snapshot.grep.scanPages(
    stubFetcher(rows).fetch,
    scan({ pageSize: 500, maxScanBytes: 150 }),
  );
  assert.equal(reference.incomplete, 'scan-bytes');
  for (const pageSize of [1, 2, 7, 500]) {
    for (const pageMaxBytes of [1, 40, 1000, 32 * 1024 * 1024]) {
      assert.deepEqual(
        await snapshot.grep.scanPages(
          stubFetcher(rows).fetch,
          scan({ pageSize, pageMaxBytes, maxScanBytes: 150 }),
        ),
        reference,
        `pageSize ${String(pageSize)} budget ${String(pageMaxBytes)}`,
      );
    }
  }
});

test('page statement: keyset order, window byte cap, first row always kept', () => {
  const q = new PgDialect().sqlToQuery(
    buildPageQuery(drizzle.mock(), {
      where: undefined,
      after: { path: 'a', documentId: '00000000-0000-4000-8000-000000000009' },
      size: 500,
      maxBytes: 1234,
    }).getSQL(),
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
    /^select "page_running"."document_id", "page_running"."version_id", "page_running"."path", "page_running"."body_text_id", "stored_text"."digest", "collection_search_text"."text"/,
  );
  assert.match(
    q.sql.slice(lastFrom),
    /inner join "collection_search_text" on \("collection_search_text"."collection_id" = "page_running"."collection_id" and "collection_search_text"."text_id" = "page_running"."body_text_id"\)/,
  );
  assert.ok(q.params.includes(500) && q.params.includes(1234));
});

test('DC-56 DC-78 a statement timeout (57014, also wrapped as a cause) is incomplete, keeping earlier results', async () => {
  for (const wrap of [false, true]) {
    let n = 0;
    const fetch: PageFetcher = () => {
      if (n++ === 0) {
        return Promise.resolve([row('a', 'foo'), row('b', 'foo')]);
      }
      const err = Object.assign(new Error('canceling statement'), {
        code: '57014',
      });
      return Promise.reject(
        wrap ? Object.assign(new Error('Failed query'), { cause: err }) : err,
      );
    };
    const out = await snapshot.grep.scanPages(fetch, scan());
    assert.equal(out.incomplete, 'statement-timeout');
    assert.deepEqual(
      out.results.map((r) => r.path),
      ['a', 'b'],
    );
  }
  const boom: PageFetcher = () => {
    return Promise.reject(new Error('other'));
  };
  await assert.rejects(snapshot.grep.scanPages(boom, scan()), /other/);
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
    dialect.sqlToQuery(must(where));
  const plain = render(buildCandidateWhere(ref, '', new Set(), undefined));
  assert.doesNotMatch(plain.sql, / ~\*? /);
  assert.doesNotMatch(plain.sql, /starts_with|<> all/i);
  const full = render(
    buildCandidateWhere(
      ref,
      'dir',
      normalizedMaskedIds(new Set([MID.toUpperCase()])),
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

/** Runs a read in a snapshot whose grep checks its isolation, its edition and its index. */
function inSnapshot<T>(
  read: (tx: Tx) => Promise<T>,
  { level = 'repeatable read', exists = true, indexed = true } = {},
): Promise<T> {
  const { db } = scriptedDatabase([
    {
      statement: "current_setting('transaction_isolation')",
      answer: [{ level }],
    },
    ...(level === 'repeatable read' ? [editionCheck(ref, exists)] : []),
    ...(level === 'repeatable read' && exists
      ? [indexedEdition(ref, indexed)]
      : []),
  ]);
  return db.transaction(read);
}

test('on-demand page query: sizes from stored_text, no text and no collection_search_*', () => {
  const q = new PgDialect().sqlToQuery(
    buildOnDemandPageQuery(drizzle.mock(), {
      where: undefined,
      after: undefined,
      size: 500,
      maxBytes: 1234,
    }).getSQL(),
  );
  assert.match(q.sql, /"stored_text"\."byte_length"/);
  assert.match(
    q.sql,
    /"stored_text"\."scope_id" = "collection_document_version"\."collection_id"/,
  );
  assert.match(
    q.sql,
    /"stored_text"\."id" = "collection_document_version"\."body_text_id"/,
  );
  assert.doesNotMatch(q.sql, /collection_search_/);
  assert.doesNotMatch(q.sql, /"text"/);
  assert.match(
    q.sql,
    /select "document_id", "version_id", "path", "body_text_id", "byte_length", /,
  );
});

test('DC-77 grepEdition refuses a transaction that is not one REPEATABLE READ snapshot before any data query', async () => {
  let fetcherBuilt = false;
  for (const level of ['read committed', 'serializable']) {
    await assert.rejects(
      inSnapshot(
        (tx) =>
          grepWith(() => {
            fetcherBuilt = true;
          }).grepEdition(tx, ref, {
            pattern: 'foo',
            path: '',
            caseSensitive: true,
            ...bound(),
          }),
        { level },
      ),
      /REPEATABLE READ/,
    );
  }
  assert.equal(fetcherBuilt, false);
});

test('grepEdition: an on-demand edition is never narrowed and never reads collection_search_*', async () => {
  let seen: { sql: string; params: unknown[] } | undefined;
  let source: string | undefined;
  await inSnapshot(
    (tx) =>
      grepWith((where, pageSource) => {
        seen = new PgDialect().sqlToQuery(must(where));
        source = pageSource;
      }).grepEdition(tx, ref, {
        pattern: '^foo',
        path: '',
        caseSensitive: false,
        ...bound(),
      }),
    { indexed: false },
  );
  assert.equal(source, 'on-demand');
  assert.doesNotMatch(seen?.sql ?? '', / ~\*? |collection_search_/);
  assert.ok(!seen?.params.includes('(?n)^foo'));
});

test('DC-55 DC-88 a pattern over 1,000 characters, with NUL or outside the dialect is refused before any read', async () => {
  const { db } = scriptedDatabase();
  for (const pattern of ['a'.repeat(1001), 'a\0b', '\\w+', '(foo)\\1']) {
    await assert.rejects(
      db.transaction((tx) =>
        snapshot.grep.grepEdition(tx, ref, {
          pattern,
          path: '',
          caseSensitive: true,
          ...bound(),
        }),
      ),
      UnsupportedGrepPatternError,
      pattern.slice(0, 20),
    );
  }
  await inSnapshot((tx) =>
    grepWith(() => undefined).grepEdition(tx, ref, {
      pattern: 'a'.repeat(1000),
      path: '',
      caseSensitive: true,
      ...bound(),
    }),
  );
});

test('DC-58 DC-88 grep refuses a mask over 5,000 ids or with a non-UUID id before any read', async () => {
  const { db } = scriptedDatabase();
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
      db.transaction((tx) =>
        snapshot.grep.grepEdition(tx, ref, {
          pattern: 'a',
          path: '',
          caseSensitive: true,
          maskedDocumentIds: ids,
          ...bound(),
        }),
      ),
      (e: unknown) => e instanceof GrepMaskError && e.reason === reason,
    );
  }
});

test('grepEdition: a narrowable pattern is passed to PostgreSQL with the (?n) source', async () => {
  let seen: { sql: string; params: unknown[] } | undefined;
  await inSnapshot((tx) =>
    grepWith((where) => {
      seen = new PgDialect().sqlToQuery(must(where));
    }).grepEdition(tx, ref, {
      pattern: '^foo',
      path: '',
      caseSensitive: false,
      ...bound(),
    }),
  );
  assert.ok(seen?.params.includes('(?n)^foo'));
  assert.match(seen?.sql ?? '', / ~\* /);
});

test('DC-57 a grep of an edition that does not exist returns not-available and is never searched', async () => {
  let fetcherBuilt = false;
  const outcome: unknown = await inSnapshot(
    (tx) =>
      grepWith(() => {
        fetcherBuilt = true;
      }).grepEdition(tx, ref, {
        pattern: 'foo',
        path: '',
        caseSensitive: true,
        ...bound(),
      }),
    { exists: false },
  );
  assert.deepEqual(outcome, { kind: 'not-available' });
  assert.equal(fetcherBuilt, false);
});

test('on-demand decode batches hold at most 8 MiB each, keep path order and never split a body', () => {
  const MiB = 1024 * 1024;
  const rows = [
    { textId: 'a', utf8Bytes: 5 * MiB },
    { textId: 'b', utf8Bytes: 3 * MiB },
    { textId: 'c', utf8Bytes: 1 },
    { textId: 'd', utf8Bytes: 8 * MiB },
    { textId: 'e', utf8Bytes: 9 * MiB },
  ];
  assert.deepEqual(decodeBatches(rows), [['a', 'b'], ['c'], ['d'], ['e']]);
  assert.deepEqual(decodeBatches([]), []);
});
