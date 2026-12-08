import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import {
  compareAllowanceRights,
  expectedAllowanceRights,
} from '../src/allowance-login-check.js';

// Tests run from the package folder.
const grantFile = readFileSync(
  resolve('../../../infra/development/admin-allowance-grants.sql'),
  'utf8',
);

test('the expected rights never include the incident reference columns on insert', () => {
  const expected = expectedAllowanceRights(grantFile);
  assert.ok(expected.includes('column public.usage_lane.transport SELECT'));
  assert.ok(
    !expected.includes('column public.usage_admin_action.attempt_id INSERT'),
  );
  assert.ok(
    !expected.includes('column public.usage_admin_action.incident_id INSERT'),
  );
  assert.ok(!expected.some((line) => line.startsWith('table ')));
});

test('a grant the check cannot read is refused', () => {
  assert.throws(
    () =>
      expectedAllowanceRights('GRANT SELECT ON usage_account TO someone;\n'),
    /cannot be checked/,
  );
});

test('anything extra or missing is reported', async () => {
  const expected = expectedAllowanceRights(grantFile);
  const compare = (lines: string[]) =>
    compareAllowanceRights(
      async () => lines.map((line) => ({ line })),
      grantFile,
    );
  assert.deepEqual(await compare(expected), { unexpected: [], missing: [] });
  assert.deepEqual(
    await compare([
      ...expected.filter((line) => line !== 'schema public USAGE'),
      'table public.usage_account SELECT',
    ]),
    {
      unexpected: ['table public.usage_account SELECT'],
      missing: ['schema public USAGE'],
    },
  );
});
