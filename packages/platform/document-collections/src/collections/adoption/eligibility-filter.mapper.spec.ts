import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { must } from '../../../test/fixtures/must.js';
import {
  adoptableRootWhere,
  catalogueScopeGrantWhere,
} from './eligibility-filter.mapper.js';

const dialect = new PgDialect();
const render = (fragment: SQL | undefined) =>
  dialect.sqlToQuery(must(fragment, 'SQL fragment'));

test('DC-48 the catalogue keeps active ordinary roots only', () => {
  const { sql, params } = render(adoptableRootWhere());
  assert.match(
    sql,
    /"mode" = \$1 and "document_collection"\."retired_at" is null/,
  );
  assert.deepEqual(params, ['ordinary']);
});

test('DC-48 mine is the owner grant and shared the editor or reader grants', () => {
  const mine = render(catalogueScopeGrantWhere('mine'));
  assert.match(mine.sql, /"collection_grant"\."role" = \$1/);
  assert.deepEqual(mine.params, ['owner']);
  const shared = render(catalogueScopeGrantWhere('shared'));
  assert.match(shared.sql, /"role" = \$1 or .*"role" = \$2/);
  assert.deepEqual(shared.params, ['editor', 'reader']);
});
