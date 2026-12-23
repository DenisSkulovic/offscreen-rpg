import assert from 'node:assert/strict';
import { test } from 'node:test';
import { drizzle } from 'drizzle-orm/node-postgres';
import { PgDialect } from 'drizzle-orm/pg-core';
import { must } from '../../../test/fixtures/must.js';
import {
  buildCandidateWhere,
  buildOnDemandPageQuery,
  buildPageQuery,
} from './grep-page.mapper.js';

const ref = {
  collectionId: '00000000-0000-4000-8000-000000000001',
  edition: 3,
};
const MID = 'aaaaaaaa-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
const dialect = new PgDialect();

test('DC-54 DC-90 the page statement: keyset order, window byte cap, first row always kept', () => {
  const q = dialect.sqlToQuery(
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
  assert.match(q.sql, /"stored_text"\."erased_at" is null/);
  assert.ok(q.params.includes(500) && q.params.includes(1234));
});

test('DC-54 the on-demand page statement: sizes from stored_text, no text and no collection_search_*', () => {
  const q = dialect.sqlToQuery(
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

test('DC-54 DC-58 the candidate condition: regex only when narrowing, masking and scope bound as parameters', () => {
  const render = (where: ReturnType<typeof buildCandidateWhere>) =>
    dialect.sqlToQuery(must(where));
  const plain = render(buildCandidateWhere(ref, '', new Set(), undefined));
  assert.doesNotMatch(plain.sql, / ~\*? /);
  assert.doesNotMatch(plain.sql, /starts_with|<> all/i);
  const full = render(
    buildCandidateWhere(ref, 'dir', new Set([MID]), {
      source: '(?n)foo',
      operator: '~*',
    }),
  );
  assert.match(full.sql, /"text" ~\* \$/);
  assert.match(full.sql, /"path" = \$\d+ or starts_with/);
  assert.match(full.sql, /<> all\(array\[\$\d+\]::uuid\[\]\)/);
  assert.ok(full.params.includes('(?n)foo'));
  assert.ok(full.params.includes(MID));
  assert.ok(full.params.includes('dir') && full.params.includes('dir/'));
});
