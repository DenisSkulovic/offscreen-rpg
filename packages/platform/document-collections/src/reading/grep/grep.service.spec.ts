import assert from 'node:assert/strict';
import { test, vi } from 'vitest';
import { UnsupportedGrepPatternError } from '@mastra/core/workspace';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { Tx } from '@offscreen/db';
import {
  scriptedDatabase,
  type ExpectedStatement,
} from '@offscreen/db/testing';
import {
  CorruptContentError,
  calculateDigest,
} from '@offscreen/text-versioning';
import { createTextStore } from '@offscreen/text-versioning/store';
import {
  editionCheck,
  indexedEdition,
  indexedTexts,
  storedChains,
} from '../../../test/fixtures/statements.js';
import { must } from '../../../test/fixtures/must.js';
import { DocumentTextService } from '../../texts/document-text.service.js';
import { SearchTextRepository } from '../../texts/search-text.repository.js';
import { DocumentVersionRepository } from '../../versions/document-version.repository.js';
import { EditionRepository } from '../../versions/edition.repository.js';
import type { BoundedMatcher } from './bounded-matcher.state.js';
import type { GrepPageRepository } from './grep-page.repository.js';
import { BoundedMatchStopped, GrepMaskError } from './grep.errors.js';
import { GrepService } from './grep.service.js';
import type {
  BodyMatcher,
  CandidateRow,
  PageFetcher,
  PageQuery,
  PageScope,
  ScanOptions,
} from './grep.types.js';
import { extractLines } from '../../lines/lines.rules.js';
import { MatchWorkerClient } from './match-worker.client.js';

const texts = new DocumentTextService(
  new SearchTextRepository(),
  new DocumentVersionRepository(),
  createTextStore(),
);

type Pages = Pick<
  GrepPageRepository,
  'setStatementTimeout' | 'findIndexed' | 'findOnDemand'
>;
const noPages: Pages = {
  setStatementTimeout: () => Promise.resolve(),
  findIndexed: () => Promise.resolve([]),
  findOnDemand: () => Promise.resolve([]),
};
const serviceOf = (pages: Partial<Pages> = {}) =>
  new GrepService(
    new EditionRepository(),
    { ...noPages, ...pages },
    texts,
    new MatchWorkerClient(),
  );
const grep = serviceOf();

/** Grep over the real edition reads, with page statements that find nothing. */
const grepWith = (
  onPage: (where: PageQuery['where'], source: PageScope['source']) => void,
) => {
  const found = (source: PageScope['source']) => (_page: Tx, q: PageQuery) => {
    onPage(q.where, source);
    return Promise.resolve([]);
  };
  return serviceOf({
    findIndexed: found('indexed'),
    findOnDemand: found('on-demand'),
  });
};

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

test('DC-54 pages in order, logical paths, only matching documents are returned', async () => {
  const { fetch, calls } = stubFetcher([
    row('b.md', 'foo'),
    row('a.md', 'x\nfoo'),
    row('c.md', 'no'),
    row('d.md', 'foo'),
  ]);
  const out = await grep.scanPages(fetch, scan());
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
  const out = await grep.scanPages(
    fetch,
    scan({ maxTotalMatches: 2, pageSize: 1 }),
  );
  assert.equal(out.incomplete, undefined);
  assert.equal(out.results.length, 1);
  assert.equal(out.results[0]?.matches.length, 2);
  assert.equal(calls.length, 1);
});

test('DC-54 maxTotalMatches mid-document keeps the prefix and is not incomplete', async () => {
  const { fetch } = stubFetcher([row('a', 'foo\nfoo\nfoo')]);
  const out = await grep.scanPages(fetch, scan({ maxTotalMatches: 2 }));
  assert.equal(out.results[0]?.matches.length, 2);
  assert.equal(out.incomplete, undefined);
});

test('DC-54 a match budget of nothing reads no page', async () => {
  const { fetch, calls } = stubFetcher([row('a', 'foo')]);
  const out = await grep.scanPages(fetch, scan({ maxTotalMatches: 0 }));
  assert.deepEqual(out, { kind: 'ok', results: [], incomplete: undefined });
  assert.equal(calls.length, 0);
});

test('DC-78 DC-90 the scan-byte bound reports incomplete with the deterministic prefix', async () => {
  const rows = [row('a', 'foo'), row('b', 'foo'), row('c', 'foo')];
  const first = await grep.scanPages(
    stubFetcher(rows).fetch,
    scan({ maxScanBytes: 7 }),
  );
  const second = await grep.scanPages(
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

test('DC-90 a single 8 MiB document still yields its row, and a short byte-cut page does not end the scan', async () => {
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
  const out = await grep.scanPages(
    fetch,
    scan({
      pageSize: 500,
      pageMaxBytes: 1024,
      maxScanBytes: 100_000_000,
      matcher: {
        // A stand-in that does not scan 8 MiB.
        matchBody: (text, bounds) =>
          matcherOf(/foo/g).matchBody(text.slice(0, 3), bounds),
      },
    }),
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

test('DC-54 the same call yields the same prefix whatever the page size or page byte budget', async () => {
  const rows = Array.from({ length: 23 }, (_, i) =>
    row(`d/${String(i).padStart(2, '0')}`, `foo ${'y'.repeat(i * 3)}`),
  );
  const reference = await grep.scanPages(
    stubFetcher(rows).fetch,
    scan({ pageSize: 500, maxScanBytes: 150 }),
  );
  assert.equal(reference.incomplete, 'scan-bytes');
  for (const pageSize of [1, 2, 7, 500]) {
    for (const pageMaxBytes of [1, 40, 1000, 32 * 1024 * 1024]) {
      assert.deepEqual(
        await grep.scanPages(
          stubFetcher(rows).fetch,
          scan({ pageSize, pageMaxBytes, maxScanBytes: 150 }),
        ),
        reference,
        `pageSize ${String(pageSize)} budget ${String(pageMaxBytes)}`,
      );
    }
  }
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
    const out = await grep.scanPages(fetch, scan());
    assert.equal(out.incomplete, 'statement-timeout');
    assert.deepEqual(
      out.results.map((r) => r.path),
      ['a', 'b'],
    );
  }
  const boom: PageFetcher = () => Promise.reject(new Error('other'));
  await assert.rejects(grep.scanPages(boom, scan()), /other/);
});

test('DC-56 DC-78 a matcher stop keeps collected matches and says why; any other matcher error is thrown', async () => {
  const rows = [row('a.md', 'hit'), row('b.md', 'x')];
  const failingAfterOne = (error: Error): BodyMatcher => {
    let calls = 0;
    return {
      matchBody: (text, bounds) => {
        calls += 1;
        return calls === 1
          ? matcherOf(/hit/g).matchBody(text, bounds)
          : Promise.reject(error);
      },
    };
  };
  for (const [stop, expected] of [
    ['deadline', 'statement-timeout'],
    ['aborted', 'aborted'],
    ['resource', 'resource'],
  ] as const) {
    const out = await grep.scanPages(
      stubFetcher(rows).fetch,
      scan({
        pageSize: 10,
        matcher: failingAfterOne(new BoundedMatchStopped(stop)),
      }),
    );
    assert.equal(out.incomplete, expected);
    assert.deepEqual(
      out.results.map((r) => r.path),
      ['a.md'],
    );
  }
  await assert.rejects(
    grep.scanPages(
      stubFetcher(rows).fetch,
      scan({ matcher: failingAfterOne(new Error('broken')) }),
    ),
    /broken/,
  );
});

test('DC-78 an aborted signal, or a passed deadline, stops the page loop before any page', async () => {
  for (const [over, expected] of [
    [{ signal: AbortSignal.abort() }, 'aborted'],
    [{ deadlineAt: 0 }, 'statement-timeout'],
  ] as const) {
    const { fetch, calls } = stubFetcher([row('a', 'foo')]);
    const out = await grep.scanPages(fetch, scan(over));
    assert.equal(out.incomplete, expected);
    assert.equal(calls.length, 0);
  }
});

test('DC-78 a statement canceled while the operation aborts is reported as aborted', async () => {
  const controller = new AbortController();
  const out = await grep.scanPages(
    () => {
      controller.abort();
      return Promise.reject(Object.assign(new Error('x'), { code: '57014' }));
    },
    scan({ signal: controller.signal }),
  );
  assert.equal(out.incomplete, 'aborted');
});

test('DC-56 the matcher of an operation is started by the worker client with its options', async () => {
  const workers = new MatchWorkerClient();
  const started = Promise.reject<BoundedMatcher>(new Error('stub'));
  const start = vi
    .spyOn(workers, 'startMatcher')
    .mockImplementation(() => started);
  const service = new GrepService(
    new EditionRepository(),
    noPages,
    texts,
    workers,
  );
  const options = { source: 'a', flags: 'g', deadlineAt: 5 };
  await assert.rejects(service.boundedMatch(options), /stub/);
  assert.deepEqual(start.mock.calls[0], [options]);
});

/** Runs a read in a snapshot whose grep checks its isolation, its edition and its index. */
function inSnapshot<T>(
  read: (tx: Tx) => Promise<T>,
  {
    level = 'repeatable read',
    exists = true,
    indexed = true,
    more = [] as ExpectedStatement[],
  } = {},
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
    ...more,
  ]);
  return db.transaction(read);
}
const asked = (pattern: string, over: object = {}) => ({
  pattern,
  path: '',
  caseSensitive: true,
  ...bound(),
  ...over,
});

test('DC-77 grep refuses a transaction that is not one REPEATABLE READ snapshot before any data query', async () => {
  let fetched = false;
  for (const level of ['read committed', 'serializable']) {
    await assert.rejects(
      inSnapshot(
        (tx) =>
          grepWith(() => {
            fetched = true;
          }).grepEdition(tx, ref, asked('foo')),
        { level },
      ),
      /REPEATABLE READ/,
    );
  }
  assert.equal(fetched, false);
});

test('DC-57 a grep of an edition that does not exist returns not-available and is never searched', async () => {
  let fetched = false;
  const outcome = await inSnapshot(
    (tx) =>
      grepWith(() => {
        fetched = true;
      }).grepEdition(tx, ref, asked('foo')),
    { exists: false },
  );
  assert.deepEqual(outcome, { kind: 'not-available' });
  assert.equal(fetched, false);
});

test('DC-55 DC-88 a pattern over 1,000 characters, with NUL or outside the dialect is refused before any read', async () => {
  const { db, statements } = scriptedDatabase();
  for (const pattern of ['a'.repeat(1001), 'a\0b', '\\w+', '(foo)\\1']) {
    await assert.rejects(
      db.transaction((tx) => grep.grepEdition(tx, ref, asked(pattern))),
      UnsupportedGrepPatternError,
      pattern.slice(0, 20),
    );
  }
  assert.ok(statements.every(({ text }) => /^(begin|rollback)/i.test(text)));
  await inSnapshot((tx) =>
    grepWith(() => undefined).grepEdition(tx, ref, asked('a'.repeat(1000))),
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
        grep.grepEdition(tx, ref, asked('a', { maskedDocumentIds: ids })),
      ),
      (e: unknown) => e instanceof GrepMaskError && e.reason === reason,
    );
  }
});

test('DC-54 an on-demand edition is never narrowed and never reads collection_search_*', async () => {
  let seen: { sql: string; params: unknown[] } | undefined;
  let source: string | undefined;
  await inSnapshot(
    (tx) =>
      grepWith((where, pageSource) => {
        seen = new PgDialect().sqlToQuery(must(where));
        source = pageSource;
      }).grepEdition(tx, ref, asked('^foo', { caseSensitive: false })),
    { indexed: false },
  );
  assert.equal(source, 'on-demand');
  assert.doesNotMatch(seen?.sql ?? '', / ~\*? |collection_search_/);
  assert.ok(!seen?.params.includes('(?n)^foo'));
});

test('DC-54 a narrowable pattern is passed to PostgreSQL with the (?n) source, another is not', async () => {
  for (const [pattern, narrowed] of [
    ['^foo', true],
    ['f.o', false],
  ] as const) {
    let seen: { sql: string; params: unknown[] } | undefined;
    await inSnapshot((tx) =>
      grepWith((where) => {
        seen = new PgDialect().sqlToQuery(must(where));
      }).grepEdition(tx, ref, asked(pattern, { caseSensitive: false })),
    );
    assert.equal(seen?.params.includes(`(?n)${pattern}`), narrowed);
    assert.equal(must(seen).sql.includes(' ~* '), narrowed);
  }
});

const stored = (path: string, textId: string, text: string) => ({
  documentId: path,
  versionId: `v-${path}`,
  path,
  textId,
  utf8Bytes: Buffer.byteLength(text),
  byteCut: false,
});
const served = (...found: [string, string][]) =>
  indexedTexts(
    ref.collectionId,
    found.map(([id]) => id),
    found.map(([textId, text]) => ({
      text_id: textId,
      text,
      digest: calculateDigest(text),
    })),
  );

test('DC-90 each page runs under the time that remains', async () => {
  vi.spyOn(performance, 'now').mockImplementation(() => 1000);
  const timeouts: number[] = [];
  const service = serviceOf({
    setStatementTimeout: (_page: Tx, ms: number) => {
      timeouts.push(ms);
      return Promise.resolve();
    },
  });
  await inSnapshot((tx) =>
    service.grepEdition(tx, ref, asked('a', { deadlineAt: 1250.9 })),
  );
  assert.deepEqual(timeouts, [250]);
});

test('DC-90 the on-demand page decodes each body and matches it', async () => {
  const service = serviceOf({
    findOnDemand: () => Promise.resolve([stored('p', 't1', 'a body')]),
  });
  const result = await inSnapshot(
    (tx) => service.grepEdition(tx, ref, asked('a')),
    { indexed: false, more: [served(['t1', 'a body'])] },
  );
  assert.ok(result.kind === 'ok');
  assert.equal(result.results[0]?.matches[0]?.text, 'a body');
});

test('DC-78 DC-90 the deadline passing between decode batches ends the grep as statement-timeout', async () => {
  let now = 1000;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  const service = serviceOf({
    findOnDemand: () => {
      now = 5000;
      return Promise.resolve([stored('p', 't1', 'a')]);
    },
  });
  const result = await inSnapshot(
    (tx) => service.grepEdition(tx, ref, asked('a', { deadlineAt: 2000 })),
    { indexed: false },
  );
  assert.deepEqual(result, {
    kind: 'ok',
    results: [],
    incomplete: 'statement-timeout',
  });
});

test('DC-78 DC-90 an operation that ends while its page is being opened runs no query and says why', async () => {
  for (const reason of ['statement-timeout', 'aborted'] as const) {
    let now = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const controller = new AbortController();
    const unused = () => assert.fail('the page was queried');
    const service = serviceOf({
      setStatementTimeout: unused,
      findIndexed: unused,
    });
    const result = await inSnapshot(
      (tx) =>
        service.grepEdition(
          tx,
          ref,
          asked('a', { deadlineAt: 2000, signal: controller.signal }),
        ),
      {
        more: [
          {
            statement: /^savepoint/i,
            answer: () => {
              if (reason === 'aborted') {
                controller.abort();
              } else {
                now = 2000;
              }
              return [];
            },
          },
        ],
      },
    );
    assert.deepEqual(result, { kind: 'ok', results: [], incomplete: reason });
  }
});

test('DC-78 DC-90 the deadline passing before tampered indexed text is replaced ends the grep, returning none of it', async () => {
  let now = 1000;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  const service = serviceOf({
    findIndexed: () => {
      now = 5000;
      return Promise.resolve([
        {
          ...stored('p', 't1', 'a'),
          text: 'a tampered',
          digest: calculateDigest('a'),
        },
      ]);
    },
  });
  const result = await inSnapshot((tx) =>
    service.grepEdition(tx, ref, asked('a', { deadlineAt: 2000 })),
  );
  assert.deepEqual(result, {
    kind: 'ok',
    results: [],
    incomplete: 'statement-timeout',
  });
});

test('DC-67 DC-76 DC-90 indexed text that does not hash to its digest is replaced by the committed body and recounted', async () => {
  const service = serviceOf({
    findIndexed: () =>
      Promise.resolve([
        {
          ...stored('p', 't1', 'a'),
          text: 'a tampered',
          digest: calculateDigest('committed'),
        },
      ]),
  });
  const read = served(['t1', 'committed a']);
  const search = async (maxScanBytes: number) =>
    inSnapshot(
      (tx) => service.grepEdition(tx, ref, asked('a', { maxScanBytes })),
      { more: [read] },
    );
  const found = await search(11);
  assert.ok(found.kind === 'ok');
  assert.equal(found.results[0]?.matches[0]?.text, 'committed a');
  const over = await search(10);
  assert.ok(over.kind === 'ok');
  assert.equal(over.incomplete, 'scan-bytes');
});

test('DC-76 tampered indexed text with no committed body fails the grep and returns no text', async () => {
  const service = serviceOf({
    findIndexed: () =>
      Promise.resolve([
        {
          ...stored('p', 't1', 'a'),
          text: 'a tampered',
          digest: calculateDigest('a'),
        },
      ]),
  });
  await assert.rejects(
    inSnapshot((tx) => service.grepEdition(tx, ref, asked('a')), {
      more: [
        indexedTexts(ref.collectionId, ['t1'], []),
        storedChains(ref.collectionId, ['t1'], []),
      ],
    }),
    CorruptContentError,
  );
});
