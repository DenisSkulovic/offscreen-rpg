import assert from 'node:assert/strict';
import { test } from 'vitest';
import { scriptedDatabase } from '@offscreen/db/testing';
import { LoginRightsRepository } from './login-rights.repository.js';

const answering = (statement: string, rows: Record<string, unknown>[]) =>
  scriptedDatabase([{ statement, times: 1, answer: rows }]);

const rights = new LoginRightsRepository();

test('AD-58 AD-59 the runtime check returns each problem the database reports', async () => {
  const query = 'WITH me AS (SELECT * FROM pg_roles';
  assert.deepEqual(
    await rights.listRuntimeProblems(answering(query, []).db),
    [],
  );
  assert.deepEqual(
    await rights.listRuntimeProblems(
      answering(query, [{ problem: 'public.usage_limit can be written' }]).db,
    ),
    ['public.usage_limit can be written'],
  );
});

test('AD-56 the allowance login’s rights are one line each', async () => {
  const { db } = answering('WITH me AS (SELECT * FROM pg_roles', [
    { line: 'schema public USAGE' },
    { line: 'role membership' },
  ]);
  assert.deepEqual(await rights.listAllowanceRights(db), [
    'schema public USAGE',
    'role membership',
  ]);
});

test('AD-60 the allowance role exists exactly when the catalog has its name', async () => {
  const query = 'SELECT 1 AS found FROM pg_catalog.pg_roles';
  const present = answering(query, [{ found: 1 }]);
  assert.equal(await rights.allowanceRoleExists(present.db), true);
  assert.deepEqual(present.statements[0]?.values, ['game_admin_allowance']);
  assert.equal(
    await rights.allowanceRoleExists(answering(query, []).db),
    false,
  );
});
