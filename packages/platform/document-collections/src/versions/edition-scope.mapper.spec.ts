import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PgDialect } from 'drizzle-orm/pg-core';
import { must } from '../../test/fixtures/must.js';
import { liveAt } from './edition-scope.mapper.js';

test('DC-39 a version is live from its first edition up to, not including, the edition that ended it', () => {
  const { sql, params } = new PgDialect().sqlToQuery(
    must(liveAt({ collectionId: 'c', edition: 3 })),
  );
  assert.match(
    sql,
    /"collection_id" = \$1 and .*"from_edition" < \$2 and \(.*"to_edition" is null or .*"to_edition" > \$3\)/,
  );
  assert.deepEqual(params, ['c', 4, 3]);
});
