import { expect, test, vi } from 'vitest';
import { UnsupportedGrepPatternError } from '@mastra/core/workspace';
import { CorruptContentError } from '@offscreen/text-versioning';
import {
  makeCandidate,
  makeFailingMatcher,
  makeIndexedRow,
  makePager,
  makeStoredRow,
} from '../../../test/fixtures/grep-pages.js';
import {
  committedBody,
  INDEXED,
  makeGrepDependencies,
  makeOptions,
  makeScan,
  ON_DEMAND,
  ref,
} from '../../../test/fixtures/grep-service.js';
import type { ScanOptions } from './grep.types.js';
import type { GivenPages } from '../../../test/fixtures/grep-service.js';
import {
  editionCheck,
  indexedTexts,
  isolation,
  storedChains,
} from '../../../test/fixtures/statements.js';
import { makeServerError } from '../../../test/fixtures/server-error.js';
import type { GrepEditionOptions } from './grep-options.mapper.js';
import { BoundedMatchStopped } from './grep.errors.js';
import { GrepService } from './grep.service.js';

const DOCUMENT = '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
const TIMEOUT = makeServerError('canceled', '57014');

function setup(given: GivenPages = {}) {
  const { dependencies, db, ...asked } = makeGrepDependencies(given);
  const grepService = new GrepService(...dependencies);
  return {
    ...asked,
    grepService,
    scan: (
      fetchPage: Parameters<GrepService['scanPages']>[0],
      changes?: Partial<ScanOptions>,
    ) => grepService.scanPages(fetchPage, makeScan(changes)),
    grep: (changes: Partial<GrepEditionOptions> = {}) =>
      db.transaction((tx) =>
        grepService.grepEdition(tx, ref, makeOptions(changes)),
      ),
  };
}

test('DC-54 a grep reads page after page and gives only the documents that match', async () => {
  const { scan } = setup();
  const texts = { a: 'x\nfoo', b: 'foo', c: 'no', d: 'foo' };
  const { fetchPage, pages } = makePager(texts);

  const { results, incomplete } = await scan(fetchPage, {
    pageSize: 2,
  });

  expect(results.map(({ path }) => path)).toStrictEqual(['a', 'b', 'd']);
  expect(incomplete).toBe(undefined);
  expect(pages).toStrictEqual([['a', 'b'], ['c', 'd'], []]);
});

test.each([
  { limit: 0, found: [], pages: [] },
  { limit: 1, found: [1], pages: [['a']] },
  { limit: 2, found: [2], pages: [['a']] },
  { limit: 3, found: [2, 1], pages: [['a'], ['b']] },
])(
  'DC-54 DC-78 a grep limited to $limit matches reads no further, and is not incomplete',
  async ({ limit, found, pages }) => {
    const { scan } = setup();
    const pager = makePager({ a: 'foo\nfoo', b: 'foo', c: 'foo' });

    const { results, incomplete } = await scan(pager.fetchPage, {
      maxTotalMatches: limit,
      pageSize: 1,
    });

    expect(results.map(({ matches }) => matches.length)).toStrictEqual(found);
    expect(incomplete).toBe(undefined);
    expect(pager.pages).toStrictEqual(pages);
  },
);

test.each([
  { pageSize: 1, pageMaxBytes: 1000 },
  { pageSize: 2, pageMaxBytes: 1 },
  { pageSize: 500, pageMaxBytes: 7 },
  { pageSize: 500, pageMaxBytes: 1000 },
])(
  'DC-54 DC-78 DC-90 DC-150 pages of $pageSize rows and $pageMaxBytes bytes give the same documents up to the bytes examined',
  async ({ pageSize, pageMaxBytes }) => {
    const { scan } = setup();
    const { fetchPage } = makePager({
      a: 'foo',
      b: `foo${'x'.repeat(20)}`,
      c: 'foo',
      d: 'foo',
    });

    const { results, incomplete } = await scan(fetchPage, {
      pageSize,
      pageMaxBytes,
      maxScanBytes: 29,
    });

    expect(results.map(({ path }) => path)).toStrictEqual(['a', 'b', 'c']);
    expect(incomplete).toBe('scan_bytes');
  },
);

test.each([
  { name: 'canceled', error: TIMEOUT },
  { name: 'canceled in its cause', error: new Error('x', { cause: TIMEOUT }) },
])(
  'DC-56 DC-78 a page that is $name ends the grep as incomplete with the documents before it',
  async ({ error }) => {
    const { scan } = setup();
    const fetchPage = vi
      .fn()
      .mockResolvedValueOnce([makeCandidate('a', 'foo')])
      .mockRejectedValueOnce(error);

    const { results, incomplete } = await scan(fetchPage, { pageSize: 1 });

    expect(results.map(({ path }) => path)).toStrictEqual(['a']);
    expect(incomplete).toBe('statement_timeout');
  },
);

test('DC-78 DC-123 a page that fails for another reason fails the grep', async () => {
  const { scan } = setup();
  const lost = new Error('connection lost');

  const scanning = scan(() => Promise.reject(lost));

  await expect(scanning).rejects.toBe(lost);
});

test.each([
  { stop: 'deadline', incomplete: 'statement_timeout' },
  { stop: 'aborted', incomplete: 'aborted' },
  { stop: 'resource', incomplete: 'resource' },
] as const)(
  'DC-56 DC-78 matching that stops by $stop keeps the documents before it and is incomplete as $incomplete',
  async ({ stop, incomplete }) => {
    const { scan } = setup();
    const { fetchPage } = makePager({ a: 'foo', b: 'foo' });
    const matcher = makeFailingMatcher(/foo/g, new BoundedMatchStopped(stop));

    const found = await scan(fetchPage, { matcher });

    expect(found.results.map(({ path }) => path)).toStrictEqual(['a']);
    expect(found.incomplete).toBe(incomplete);
  },
);

test('DC-56 DC-123 matching that fails for another reason fails the grep', async () => {
  const { scan } = setup();
  const { fetchPage } = makePager({ a: 'foo', b: 'foo' });
  const broken = new Error('broken');
  const matcher = makeFailingMatcher(/foo/g, broken);

  const scanning = scan(fetchPage, { matcher });

  await expect(scanning).rejects.toBe(broken);
});

test.each([
  {
    name: 'aborted',
    changes: { signal: AbortSignal.abort() },
    incomplete: 'aborted',
  },
  {
    name: 'at its deadline',
    changes: { deadlineAt: 1000 },
    incomplete: 'statement_timeout',
  },
])(
  'DC-78 an operation that is already $name reads no page',
  async ({ changes, incomplete }) => {
    const { scan } = setup();
    const { fetchPage, pages } = makePager({ a: 'foo' });

    const found = await scan(fetchPage, changes);

    expect(found).toStrictEqual({ kind: 'ok', results: [], incomplete });
    expect(pages).toStrictEqual([]);
  },
);

test('DC-78 a statement canceled because the operation was aborted is reported as aborted', async () => {
  const { scan } = setup();
  const controller = new AbortController();
  const fetchPage = () => {
    controller.abort();
    return Promise.reject(TIMEOUT);
  };

  const { incomplete } = await scan(fetchPage, { signal: controller.signal });

  expect(incomplete).toBe('aborted');
});

test('DC-56 a matcher is started with the options of its operation', async () => {
  const { grepService, startMatcher } = setup();
  const options = { source: 'a', flags: 'g', deadlineAt: 5 };

  const starting = grepService.boundedMatch(options);

  await expect(starting).rejects.toThrow('no thread');
  expect(startMatcher.mock.calls).toStrictEqual([[options]]);
});

test.each([{ level: 'read committed' }, { level: 'serializable' }])(
  'DC-77 a grep in a transaction that is $level is refused before anything is read',
  async ({ level }) => {
    const { grep, queries } = setup({ statements: [isolation(level)] });

    await expect(grep()).rejects.toThrow(
      `requires a REPEATABLE READ transaction, found ${level}`,
    );
    expect(queries()).toHaveLength(1);
  },
);

test('DC-39 an edition that does not exist is not available and never searched', async () => {
  const { grep, asked } = setup({
    statements: [isolation('repeatable read'), editionCheck(ref, false)],
  });

  const outcome = await grep();

  expect(outcome).toStrictEqual({ kind: 'not_available' });
  expect(asked).toStrictEqual([]);
});

test.each([
  { name: 'over 1,000 characters', pattern: 'a'.repeat(1001) },
  { name: 'with NUL', pattern: 'a\0b' },
  { name: 'with a class', pattern: '\\w+' },
  { name: 'with a back reference', pattern: '(foo)\\1' },
])(
  'DC-55 DC-88 DC-123 a pattern $name is refused before anything is read',
  async ({ pattern }) => {
    const { grep, queries } = setup();

    await expect(grep({ pattern })).rejects.toThrow(
      UnsupportedGrepPatternError,
    );
    expect(queries()).toStrictEqual([]);
  },
);

test('DC-54 a grep leaves no document out because a caller names it', async () => {
  const { grep, asked } = setup({ statements: INDEXED });
  const named = { maskedDocumentIds: new Set([DOCUMENT]) };

  await grep({ pattern: 'foo', ...named });

  expect(asked[0]?.filter.params).not.toContain(DOCUMENT);
});

test.each([
  { pattern: '^foo', statements: INDEXED, source: 'indexed', narrows: true },
  { pattern: 'f.o', statements: INDEXED, source: 'indexed', narrows: false },
  {
    pattern: '^foo',
    statements: ON_DEMAND,
    source: 'on-demand',
    narrows: false,
  },
])(
  'DC-52 DC-54 whether PostgreSQL narrows the $source documents by /$pattern/ is $narrows',
  async ({ pattern, statements, source, narrows }) => {
    const { grep, asked } = setup({ statements });

    await grep({ pattern });

    expect(asked).toHaveLength(1);
    expect(asked[0]?.source).toBe(source);
    expect(asked[0]?.filter.params.includes(`(?n)${pattern}`)).toBe(narrows);
  },
);

test('DC-90 each page runs for at most the time that remains', async () => {
  const { grep, timeouts } = setup({ statements: INDEXED });

  await grep({ deadlineAt: 1250.9 });

  expect(timeouts).toStrictEqual([250]);
});

test('DC-52 DC-90 a page of an edition that is not indexed is matched on the stored bodies', async () => {
  const { grep } = setup({
    statements: [...ON_DEMAND, committedBody('a body')],
    stored: [makeStoredRow('a body')],
  });

  const outcome = await grep();

  expect(outcome).toMatchObject({
    results: [{ path: 'p', matches: [{ text: 'a body' }] }],
  });
});

test.each([
  {
    name: 'stored bodies are decoded',
    given: { statements: ON_DEMAND, stored: [makeStoredRow('a')] },
  },
  {
    name: 'tampered text is replaced',
    given: {
      statements: INDEXED,
      indexed: [makeIndexedRow('a tampered', 'a')],
    },
  },
])(
  'DC-78 DC-90 a deadline that passes before $name ends the grep without any of the page',
  async ({ given }) => {
    const { grep, clock } = setup({
      ...given,
      onPage: () => {
        clock.mockReturnValue(2000);
      },
    });

    expect(await grep()).toStrictEqual({
      kind: 'ok',
      results: [],
      incomplete: 'statement_timeout',
    });
  },
);

test('DC-78 DC-90 an operation that is aborted while its page is opened does not query it', async () => {
  const controller = new AbortController();
  const { grep, asked } = setup({
    statements: [
      ...INDEXED,
      {
        statement: /^savepoint/i,
        answer: () => {
          controller.abort();
          return [];
        },
      },
    ],
  });

  const outcome = await grep({ signal: controller.signal });

  expect(outcome).toStrictEqual({
    kind: 'ok',
    results: [],
    incomplete: 'aborted',
  });
  expect(asked).toStrictEqual([]);
});

test.each([
  { maxScanBytes: 11, found: ['committed a'], incomplete: undefined },
  { maxScanBytes: 10, found: [], incomplete: 'scan_bytes' },
])(
  'DC-76 DC-90 DC-146 tampered text is replaced by the committed body, whose size counts against $maxScanBytes bytes',
  async ({ maxScanBytes, found, incomplete }) => {
    const { grep } = setup({
      statements: [...INDEXED, committedBody('committed a')],
      indexed: [makeIndexedRow('a tampered', 'committed a')],
    });

    const outcome = await grep({ maxScanBytes });

    expect.assert(outcome.kind === 'ok');
    expect(
      outcome.results.flatMap(({ matches }) => matches.map(({ text }) => text)),
    ).toStrictEqual(found);
    expect(outcome.incomplete).toBe(incomplete);
  },
);

test('DC-76 DC-123 tampered text without a committed body fails the grep', async () => {
  const { grep } = setup({
    statements: [
      ...INDEXED,
      indexedTexts(ref.collectionId, ['text-1'], []),
      storedChains(ref.collectionId, ['text-1'], []),
    ],
    indexed: [makeIndexedRow('a tampered', 'a')],
  });

  await expect(grep()).rejects.toThrow(CorruptContentError);
});
