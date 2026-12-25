import { expect, test } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import { must } from '../../test/fixtures/must.js';
import { liveAt } from './edition-scope.mapper.js';

test('DC-39 a version is live from its first edition up to, not including, the one that ended it', () => {
  const condition = must(liveAt({ collectionId: 'c', edition: 3 }));

  const { sql, params } = new PgDialect().sqlToQuery(condition);

  expect(sql).toMatch(
    /"collection_id" = \$1 and .*"from_edition" < \$2 and \(.*"to_edition" is null or .*"to_edition" > \$3\)/,
  );
  expect(params).toStrictEqual(['c', 4, 3]);
});
