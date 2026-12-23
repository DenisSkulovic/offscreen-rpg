import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PgDialect } from 'drizzle-orm/pg-core';
import { must } from '../fixtures/must.js';
import {
  hasCurrentGrant,
  isAdoptableRoot,
} from '../../src/collections/adoption/eligibility.rules.js';
import {
  adoptableRootWhere,
  catalogueScopeGrantWhere,
} from '../../src/collections/adoption/eligibility-filter.mapper.js';
import type { LockedRoot } from '../../src/operations/operation.types.js';

const dialect = new PgDialect();
const render = (fragment: ReturnType<typeof adoptableRootWhere>) =>
  dialect.sqlToQuery(must(fragment, 'SQL fragment')).sql;

const root = (overrides: Partial<LockedRoot> & { id: string }): LockedRoot => ({
  mode: 'ordinary',
  retiredAt: null,
  managerScopeId: null,
  ...overrides,
});

test('adoptable root and grant predicates match adoption admission', () => {
  assert.ok(isAdoptableRoot(root({ id: 'a' })));
  assert.ok(hasCurrentGrant('reader'));
  assert.ok(!isAdoptableRoot(undefined));
  assert.ok(
    !isAdoptableRoot(root({ id: 'a', mode: 'managed', managerScopeId: 's' })),
  );
  assert.ok(
    !isAdoptableRoot(root({ id: 'a', retiredAt: '2020-01-01T00:00:00Z' })),
  );
  assert.ok(!hasCurrentGrant(undefined));
});

test('catalogue SQL fragments enforce ordinary active roots and scope grants', () => {
  const rootSql = render(adoptableRootWhere());
  assert.match(rootSql, /mode/);
  assert.match(rootSql, /retired_at/i);

  const mine = render(catalogueScopeGrantWhere('mine'));
  assert.match(mine, /collection_grant.*role/i);
  const shared = render(catalogueScopeGrantWhere('shared'));
  assert.match(shared, /collection_grant.*role/i);
  assert.match(shared, /or/i);
});
