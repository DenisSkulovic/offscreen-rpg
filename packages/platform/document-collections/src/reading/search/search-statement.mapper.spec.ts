import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PgDialect } from 'drizzle-orm/pg-core';
import {
  buildContentStatement,
  buildMetadataStatement,
  buildOnDemandSelection,
  buildWorkingStatement,
} from './search-statement.mapper.js';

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

test('DC-50 DC-58 the content statement is scoped, masked before ranking, per chunk and keyset ordered', () => {
  const { sql: text, params } = render(
    buildContentStatement(ref, 'dragon', {
      masked: new Set([M1, M2]),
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
  assert.match(text, /h\.score < \$\d+::float4/);
  assert.ok(
    params.includes('dragon') && params.includes(M1) && params.includes(M2),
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
  assert.match(text, /"stored_text"\."erased_at" is null/);
});

test('DC-50 a first content page has no position and no mask condition', () => {
  const { sql: text } = render(
    buildContentStatement(ref, 'dragon', {
      masked: new Set(),
      after: undefined,
      fetch: 2,
    }),
  );
  assert.match(text, /select \* from h where true/);
  assert.doesNotMatch(text, /<> all/);
});

test('DC-51 the metadata statement escapes, covers path, title and labels, and orders by path then id', () => {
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
  assert.doesNotMatch(text, /\) > \(/);
  assert.ok(params.includes('%50\\%\\_x%'));
  assert.ok(!params.includes('50%_x'));
});

test('DC-51 DC-58 a metadata page resumes after its path and id, without the excluded documents', () => {
  const { sql: text, params } = render(
    buildMetadataStatement(ref, 'x', {
      masked: new Set([M1]),
      after: { path: 'a', documentId: ID },
      fetch: 6,
    }),
  );
  assert.match(
    text,
    /<> all\(array\[.*\) > \(\$\d+ collate "C", \$\d+::uuid\)/,
  );
  assert.ok(params.includes(M1) && params.includes(ID));
});

test('DC-52 DC-89 the on-demand selection never references collection_search_*', () => {
  const { sql: text, params } = render(
    buildOnDemandSelection(ref, new Set([M1]), 501),
  );
  assert.doesNotMatch(text, /collection_search_/);
  assert.match(text, /"stored_text"\."byte_length"/);
  assert.match(
    text,
    /order by "collection_document_version"\."path" collate "C", /,
  );
  assert.ok(params.includes(501) && params.includes(M1));
});

test('DC-59 working texts are ranked with the per-chunk expression, their rows bound as one value', () => {
  const rows = [{ id: 'a', ord: 0, chunk: 'x' }];
  const { sql: text, params } = render(buildWorkingStatement(rows, 'x'));
  assert.match(text, /ts_rank\(v\.vec, q\.tsq\)/);
  assert.match(text, /to_tsvector\('simple', t\.chunk\)/);
  assert.deepEqual(params, ['x', JSON.stringify(rows)]);
});
