import { expect, test } from 'vitest';
import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { buildMetadataStatement } from './metadata-statement.mapper.js';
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

test('DC-51 a metadata page resumes after a path and id', () => {
  const page = makePage({
    after: { path: 'a', documentId: ID },
  });

  const { text, params } = render(buildMetadataStatement(ref, 'x', page));

  expect(text).toMatch(/\) > \(\$\d+ COLLATE "C", \$\d+::uuid\)/);
  expect(params).toStrictEqual(expect.arrayContaining(['a', ID]));
});
