import { expect, test } from 'vitest';
import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import {
  buildContentStatement,
  buildOnDemandSelection,
  buildWorkingStatement,
} from './search-statement.mapper.js';
import type { HitPage } from './search-statement.mapper.js';

const COLLECTION = '00000000-0000-4000-8000-000000000001';
const ID = '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
const ref = { collectionId: COLLECTION, edition: 3 };

function makePage(changes: Partial<HitPage> = {}): HitPage {
  return { after: undefined, fetch: 6, ...changes };
}

/** The statement on one line, and its parameters. */
function render(statement: SQL): { text: string; params: unknown[] } {
  const { sql, params } = new PgDialect().sqlToQuery(statement);
  return { text: sql.replaceAll(/\s+/g, ' ').trim(), params };
}

test('DC-174 DC-175 a content search builds its queries from the words alone, with a prefix from 3 characters', () => {
  const page = makePage({ fetch: 11 });

  const { text, params } = render(
    buildContentStatement(ref, "an !Dragon:* & 'cave", page),
  );

  expect(text).not.toContain('websearch_to_tsquery');
  expect(params).toStrictEqual(
    expect.arrayContaining([
      ["'an'", "'dragon':*", "'cave':*"],
      "'an' | 'dragon':* | 'cave':*",
      11,
    ]),
  );
});

test('DC-50 a content search reads body text for the hits of its page alone, and not of an erased body', () => {
  const { text } = render(buildContentStatement(ref, 'dragon', makePage()));

  expect(text.split(') SELECT page.document_id')[0]).not.toContain(
    'collection_search_text',
  );
  expect(text).toMatch(
    /FROM page INNER JOIN collection_search_chunk .* INNER JOIN collection_search_text .* AND stored_text\.erased_at IS NULL ORDER BY page\.score DESC, page\.path COLLATE "C", page\.document_id$/,
  );
});

test('DC-50 a first content page has no position and leaves no document out', () => {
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

test('DC-52 DC-89 a selection on demand reads stored sizes in path order and nothing of the search index', () => {
  const { text, params } = render(buildOnDemandSelection(ref, 501));

  expect(text).toContain('stored_text.byte_length');
  expect(text).not.toContain('collection_search_');
  expect(text).toMatch(
    /ORDER BY collection_document_version\.path COLLATE "C", collection_document_version\.document_id LIMIT \$\d+$/,
  );
  expect(params).toStrictEqual([COLLECTION, 4, 3, 501]);
});

test('DC-59 working texts are ranked by the expression of the indexed search, their chunks bound as one value', () => {
  const rows = [{ id: 'a', ord: 0, chunk: 'x' }];

  const { text, params } = render(buildWorkingStatement(rows, 'dragon'));

  expect(text).toContain("to_tsvector('simple', working.chunk) AS tsv");
  expect(text).toContain(')::float4 AS score FROM word_hit GROUP BY id');
  expect(params).toStrictEqual([
    "'dragon':*",
    ["'dragon':*"],
    JSON.stringify(rows),
  ]);
});
