import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { PgDialect } from 'drizzle-orm/pg-core';
import { requireRun, runRefSchema } from '../../src/composition/run.js';
import type { OperationRow } from '../../src/db/queries.js';
import { usageOperation } from '../../src/db/tables.js';

const dialect = new PgDialect();
const config = getTableConfig(usageOperation);
const shape = config.checks.find(
  (item) => item.name === 'usage_operation_run_binding_shape_check',
);

test('the run binding columns are nullable and nameless defaults are absent', () => {
  const names = [
    'run_binding_version',
    'run_namespace',
    'run_workflow_id',
    'run_id',
    'run_bound_at',
  ];
  for (const name of names) {
    const column = config.columns.find((item) => item.name === name);
    assert.ok(column, name);
    assert.equal(column.notNull, false, name);
    assert.equal(column.hasDefault, false, name);
  }
});

test('the shape CHECK allows all-null or all-set with version 1 and bounded text', () => {
  assert.ok(shape);
  const text = dialect.sqlToQuery(shape.value).sql;
  assert.match(text, /run_binding_version" is null/);
  assert.match(text, /run_binding_version" = 1/);
  for (const column of ['run_namespace', 'run_workflow_id', 'run_id']) {
    assert.match(text, new RegExp(`"${column}" is not null`), column);
    assert.match(
      text,
      new RegExp(
        `octet_length\\("usage_operation"\\."${column}"\\) between 1 and 256`,
      ),
      column,
    );
  }
  assert.match(text, /run_bound_at" is not null/);
});

test('the run reference is bounded exact text', () => {
  const good = { namespace: 'ns', workflowId: 'wf', runId: 'r1' };
  assert.equal(runRefSchema.safeParse(good).success, true);
  assert.equal(runRefSchema.safeParse({ ...good, runId: '' }).success, false);
  assert.equal(
    runRefSchema.safeParse({ ...good, namespace: 'x'.repeat(257) }).success,
    false,
  );
  assert.equal(runRefSchema.safeParse({ ...good, extra: 1 }).success, false);
});

const row = (over: Partial<OperationRow>): OperationRow =>
  ({
    runBindingVersion: null,
    runNamespace: null,
    runWorkflowId: null,
    runId: null,
    runBoundAt: null,
    ...over,
  }) as OperationRow;

test('requireRun: unbound, matching and foreign Runs', () => {
  const run = { namespace: 'ns', workflowId: 'wf', runId: 'r1' };
  assert.equal(requireRun(row({}), run), 'run_unbound');
  const bound = row({
    runBindingVersion: 1,
    runNamespace: 'ns',
    runWorkflowId: 'wf',
    runId: 'r1',
    runBoundAt: '2026-12-06T00:00:00Z',
  });
  assert.equal(requireRun(bound, run), undefined);
  for (const other of [
    { ...run, runId: 'r2' },
    { ...run, workflowId: 'wf2' },
    { ...run, namespace: 'ns2' },
  ]) {
    assert.equal(requireRun(bound, other), 'run_mismatch');
  }
});
