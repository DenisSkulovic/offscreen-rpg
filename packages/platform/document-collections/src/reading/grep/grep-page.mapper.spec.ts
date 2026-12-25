import { expect, test } from 'vitest';
import type { QueryWithTypings } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { PgDialect } from 'drizzle-orm/pg-core';
import { must } from '../../../test/fixtures/must.js';
import {
  buildCandidateWhere,
  buildOnDemandPageQuery,
  buildPageQuery,
} from './grep-page.mapper.js';
import type { PageQuery } from './grep.types.js';

const EXCLUDED = 'aaaaaaaa-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
const ref = {
  collectionId: '00000000-0000-4000-8000-000000000001',
  edition: 3,
};
const builder = drizzle.mock();
const dialect = new PgDialect();

function makePage(changes: Partial<PageQuery> = {}): PageQuery {
  return {
    where: undefined,
    after: undefined,
    size: 500,
    maxBytes: 1234,
    ...changes,
  };
}

function renderCandidates(
  ...[scope, excluded, narrowing]: [
    scope: string,
    excluded: readonly string[],
    narrowing?: { readonly source: string; readonly operator: '~' | '~*' },
  ]
): QueryWithTypings {
  return dialect.sqlToQuery(
    must(buildCandidateWhere(ref, scope, new Set(excluded), narrowing)),
  );
}

test('DC-54 DC-90 a page follows path and id, ends at its rows or bytes, and always keeps its first row', () => {
  const page = makePage({
    after: { path: 'a', documentId: EXCLUDED },
    size: 500,
    maxBytes: 1234,
  });

  const { sql, params } = dialect.sqlToQuery(
    buildPageQuery(builder, page).getSQL(),
  );

  expect(sql).toMatch(
    /sum\([^)]*\) OVER \(ORDER BY [^)]*COLLATE "C"[^)]*ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW\)/,
  );
  expect(sql).toMatch(/"running" <= \$\d+::bigint OR "ordinal" = 1/);
  expect(sql).toMatch(/COLLATE "C" asc, "page_running"."document_id" asc$/);
  expect(params).toStrictEqual(
    expect.arrayContaining(['a', EXCLUDED, 500, 1234]),
  );
});

test('DC-90 the text of a body is joined to the rows a page keeps, never carried through its window', () => {
  const { sql } = dialect.sqlToQuery(
    buildPageQuery(builder, makePage()).getSQL(),
  );

  expect(sql.match(/"collection_search_text"\."text"/g)).toHaveLength(1);
  expect(sql).toMatch(
    /^select [^()]*"collection_search_text"."text".* from \(select .*\) "page_running" inner join "collection_search_text" on/,
  );
  expect(sql).toMatch(/"stored_text"\."erased_at" is null/);
});

test('DC-52 DC-54 a page of an edition that is not indexed reads sizes from the stored texts and nothing of the search index', () => {
  const { sql } = dialect.sqlToQuery(
    buildOnDemandPageQuery(builder, makePage()).getSQL(),
  );

  expect(sql).toMatch(/"stored_text"\."byte_length"/);
  expect(sql).toMatch(
    /"stored_text"\."scope_id" = "collection_document_version"\."collection_id" and "stored_text"\."id" = "collection_document_version"\."body_text_id"/,
  );
  expect(sql).not.toMatch(/collection_search_|"text"/);
});

test('DC-54 a grep of the whole edition that PostgreSQL cannot narrow filters by the edition alone', () => {
  const { sql, params } = renderCandidates('', []);

  expect(sql).not.toMatch(/ ~\*? |starts_with|<> all/i);
  expect(params).toStrictEqual([ref.collectionId, 4, 3]);
});

test('DC-54 DC-58 the directory, the excluded documents and the pattern of a grep are bound as parameters', () => {
  const { sql, params } = renderCandidates('dir', [EXCLUDED], {
    source: '(?n)foo',
    operator: '~*',
  });

  expect(sql).toMatch(/"path" = \$\d+ OR starts_with/);
  expect(sql).toMatch(/<> ALL \(ARRAY\[\$\d+\]::uuid\[\]\)/);
  expect(sql).toMatch(/"text" ~\* \$\d+/);
  expect(params).toStrictEqual([
    ref.collectionId,
    4,
    3,
    'dir',
    'dir/',
    EXCLUDED,
    '(?n)foo',
  ]);
});
