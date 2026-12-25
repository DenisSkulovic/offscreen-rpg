import { expect, test } from 'vitest';
import type { QueryWithTypings, SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { must } from '../../test/fixtures/must.js';
import {
  adoptableRootWhere,
  catalogueScopeGrantWhere,
} from './catalogue-filter.mapper.js';

const dialect = new PgDialect();

function render(fragment: SQL | undefined): QueryWithTypings {
  return dialect.sqlToQuery(must(fragment, 'SQL fragment'));
}

test('DC-48 DC-104 the catalogue keeps active ordinary roots only', () => {
  const { sql, params } = render(adoptableRootWhere());

  expect(sql).toMatch(
    /"mode" = \$1 and "document_collection"\."retired_at" is null/,
  );
  expect(params).toStrictEqual(['ordinary']);
});

test('DC-48 the collections of an actor are those of the owner grant', () => {
  const { sql, params } = render(catalogueScopeGrantWhere('mine'));

  expect(sql).toMatch(/"collection_grant"\."role" = \$1/);
  expect(params).toStrictEqual(['owner']);
});

test('DC-48 the collections shared with an actor are those of an editor or reader grant', () => {
  const { sql, params } = render(catalogueScopeGrantWhere('shared'));

  expect(sql).toMatch(/"role" = \$1 or .*"role" = \$2/);
  expect(params).toStrictEqual(['editor', 'reader']);
});
