import { expect, test } from 'vitest';
import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import {
  buildContentStatement,
  buildMetadataStatement,
  buildOnDemandSelection,
  buildWorkingStatement,
} from './search-statement.mapper.js';
import type { HitPage } from './search-statement.mapper.js';

const COLLECTION = '00000000-0000-4000-8000-000000000001';
const ID = '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
const EXCLUDED = 'aaaaaaaa-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
const ref = { collectionId: COLLECTION, edition: 3 };

function makePage(changes: Partial<HitPage> = {}): HitPage {
  return { masked: new Set(), after: undefined, fetch: 6, ...changes };
}

/** The statement on one line, and its parameters. */
function render(statement: SQL): { text: string; params: unknown[] } {
  const { sql, params } = new PgDialect().sqlToQuery(statement);
  return { text: sql.replaceAll(/\s+/g, ' ').trim(), params };
}

test('DC-50 DC-58 a content search leaves excluded documents out before it ranks the best chunk of each', () => {
  const page = makePage({ masked: new Set([EXCLUDED]), fetch: 11 });

  const { text, params } = render(buildContentStatement(ref, 'dragon', page));

  expect(text).toMatch(/websearch_to_tsquery\('simple', \$1\) AS terms/);
  expect(text).toMatch(
    /best_chunk AS \( SELECT DISTINCT ON \(collection_document_version\.document_id\) .*<> ALL \(ARRAY\[\$\d+\]::uuid\[\]\).* AND collection_search_chunk\.tsv @@ search_query\.terms ORDER BY collection_document_version\.document_id, score DESC, collection_search_chunk\.chunk_ordinal \), page AS/,
  );
  expect(params).toStrictEqual([
    'dragon',
    COLLECTION,
    4,
    3,
    EXCLUDED,
    11,
    COLLECTION,
    COLLECTION,
  ]);
});

test('DC-50 a content search reads body text for the hits of its page alone, and not of an erased body', () => {
  const { text } = render(buildContentStatement(ref, 'dragon', makePage()));

  expect(text.split(') SELECT page.document_id')[0]).not.toContain(
    'collection_search_text',
  );
  expect(text).toMatch(
    /FROM page INNER JOIN collection_search_text .* AND stored_text\.erased_at IS NULL ORDER BY page\.score DESC, page\.path COLLATE "C", page\.document_id$/,
  );
});

test('DC-50 a first content page has neither a position nor excluded documents', () => {
  const { text } = render(buildContentStatement(ref, 'dragon', makePage()));

  expect(text).toContain('FROM best_chunk WHERE true ORDER BY');
  expect(text).not.toContain('<> ALL');
});

test('DC-50 a content page resumes after the score, path and id of a hit', () => {
  const page = makePage({
    after: { score: '0.5', path: 'a', documentId: ID },
  });

  const { text, params } = render(buildContentStatement(ref, 'dragon', page));

  expect(text).toMatch(
    /WHERE \(best_chunk\.score < \$\d+::float4 OR \(best_chunk\.score = \$\d+::float4 AND \(best_chunk\.path COLLATE "C", best_chunk\.document_id\) > \(\$\d+ COLLATE "C", \$\d+::uuid\)\)\)/,
  );
  expect(params).toStrictEqual(expect.arrayContaining(['0.5', '0.5', 'a', ID]));
});

test('DC-51 a metadata search takes the query literally in path, title and labels, and orders by path and id', () => {
  const { text, params } = render(
    buildMetadataStatement(ref, '50%_x', makePage()),
  );

  expect(text).toMatch(/version\.path LIKE \$\d+ ESCAPE '\\'/);
  expect(text).toMatch(/version\.title LIKE \$\d+ ESCAPE '\\'/);
  expect(text).toMatch(
    /unnest\(collection_document_version\.labels\) AS label WHERE label LIKE \$\d+ ESCAPE '\\'/,
  );
  expect(text).toMatch(
    /ORDER BY collection_document_version\.path COLLATE "C", collection_document_version\.document_id LIMIT \$\d+$/,
  );
  expect(params).toStrictEqual([
    COLLECTION,
    4,
    3,
    '%50\\%\\_x%',
    '%50\\%\\_x%',
    '%50\\%\\_x%',
    6,
  ]);
});

test('DC-51 DC-58 a metadata page resumes after a path and id, without the excluded documents', () => {
  const page = makePage({
    masked: new Set([EXCLUDED]),
    after: { path: 'a', documentId: ID },
  });

  const { text, params } = render(buildMetadataStatement(ref, 'x', page));

  expect(text).toMatch(
    /<> ALL \(ARRAY\[.*\) > \(\$\d+ COLLATE "C", \$\d+::uuid\)/,
  );
  expect(params).toStrictEqual(expect.arrayContaining([EXCLUDED, 'a', ID]));
});

test('DC-52 DC-89 a selection on demand reads stored sizes in path order and nothing of the search index', () => {
  const { text, params } = render(
    buildOnDemandSelection(ref, new Set([EXCLUDED]), 501),
  );

  expect(text).toContain('stored_text.byte_length');
  expect(text).not.toContain('collection_search_');
  expect(text).toMatch(
    /ORDER BY collection_document_version\.path COLLATE "C", collection_document_version\.document_id LIMIT \$\d+$/,
  );
  expect(params).toStrictEqual([COLLECTION, 4, 3, EXCLUDED, 501]);
});

test('DC-59 working texts are ranked by the expression of the indexed search, their chunks bound as one value', () => {
  const rows = [{ id: 'a', ord: 0, chunk: 'x' }];

  const { text, params } = render(buildWorkingStatement(rows, 'dragon'));

  expect(text).toContain("to_tsvector('simple', working.chunk) AS words");
  expect(text).toContain(
    'ts_rank(ranked_chunk.words, search_query.terms)::text AS score',
  );
  expect(params).toStrictEqual(['dragon', JSON.stringify(rows)]);
});
