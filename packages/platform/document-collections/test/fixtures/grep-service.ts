import { vi } from 'vitest';
import type { QueryWithTypings } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { scriptedDatabase } from '@offscreen/db/testing';
import type { ExpectedStatement } from '@offscreen/db/testing';
import { calculateDigest } from '@offscreen/text-versioning';
import type {
  BoundedMatcher,
  BoundedMatchOptions,
} from '../../src/reading/grep/bounded-matcher.state.js';
import type { GrepEditionOptions } from '../../src/reading/grep/grep-options.mapper.js';
import type {
  IndexedPageRow,
  PageQuery,
  ScanOptions,
  StoredPageRow,
} from '../../src/reading/grep/grep.types.js';
import { EditionRepository } from '../../src/versions/edition.repository.js';
import { makeMatcher } from './grep-pages.js';
import { must } from './must.js';
import {
  editionCheck,
  indexedEdition,
  indexedTexts,
  isolation,
} from './statements.js';
import { makeTextService } from './text-service.js';

export const ref = {
  collectionId: '00000000-0000-4000-8000-000000000001',
  edition: 3,
};

/** The reads of a grep before its first page. */
export const INDEXED = [
  isolation('repeatable read'),
  editionCheck(ref),
  indexedEdition(ref, true),
];
export const ON_DEMAND = [
  isolation('repeatable read'),
  editionCheck(ref),
  indexedEdition(ref, false),
];

export function committedBody(text: string): ExpectedStatement {
  return indexedTexts(
    ref.collectionId,
    ['text-1'],
    [{ text_id: 'text-1', text, digest: calculateDigest(text) }],
  );
}

export function makeScan(changes: Partial<ScanOptions> = {}): ScanOptions {
  return {
    maxScanBytes: 1_000_000,
    pageSize: 2,
    pageMaxBytes: 1_000_000,
    matcher: makeMatcher(/foo/g),
    deadlineAt: 2000,
    ...changes,
  };
}

export function makeOptions(
  changes: Partial<GrepEditionOptions> = {},
): GrepEditionOptions {
  return {
    pattern: 'a',
    path: '',
    caseSensitive: true,
    deadlineAt: 2000,
    matcher: makeMatcher(/a/g),
    ...changes,
  };
}

/** The rows that the page statements answer, and what happens when one is asked. */
export interface GivenPages {
  readonly statements?: readonly ExpectedStatement[];
  readonly indexed?: readonly IndexedPageRow[];
  readonly stored?: readonly StoredPageRow[];
  readonly onPage?: () => void;
}

/** What a grep is made of, at the instant 1,000 ms, and what it asks of each part. */
export function makeGrepDependencies(given: GivenPages) {
  const clock = vi.spyOn(performance, 'now').mockReturnValue(1000);
  const asked: { source: string; filter: QueryWithTypings }[] = [];
  const timeouts: number[] = [];
  const answer =
    <T>(source: string, rows: readonly T[] = []) =>
    (_: unknown, query: PageQuery): Promise<T[]> => {
      given.onPage?.();
      const filter = new PgDialect().sqlToQuery(must(query.where));
      asked.push({ source, filter });
      return Promise.resolve([...rows]);
    };
  const pages = {
    setStatementTimeout: (_: unknown, ms: number) => {
      timeouts.push(ms);
      return Promise.resolve();
    },
    listIndexed: answer('indexed', given.indexed),
    listOnDemand: answer('on-demand', given.stored),
  };
  const startMatcher = vi.fn((_: BoundedMatchOptions) =>
    Promise.reject<BoundedMatcher>(new Error('no thread')),
  );
  const texts = makeTextService();
  const { db, queries } = scriptedDatabase(given.statements);
  return {
    dependencies: [
      new EditionRepository(),
      pages,
      texts,
      { startMatcher },
    ] as const,
    db,
    queries,
    clock,
    asked,
    timeouts,
    startMatcher,
  };
}
