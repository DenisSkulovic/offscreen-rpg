import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import type { Db } from '@offscreen/db';
import {
  checkAllowanceDatabaseRole,
  checkRuntimeDatabaseRole,
  expectedAllowanceRights,
} from '../src/db/permissions.js';

// Tests run from the package folder.
const grantFile = readFileSync(
  resolve('../../../infra/development/admin-allowance-grants.sql'),
  'utf8',
);

/** A connection whose catalog query answers with these rows. */
const answering = (rows: Record<string, unknown>[]) =>
  ({ execute: async () => ({ rows }) }) as unknown as Db;

test('the expected rights never include the incident reference columns on insert', () => {
  const expected = expectedAllowanceRights(grantFile);
  assert.ok(expected.includes('column public.usage_lane.transport SELECT'));
  assert.ok(expected.includes('database game CONNECT'));
  assert.ok(expected.includes('schema public USAGE'));
  assert.ok(
    !expected.includes('column public.usage_admin_action.attempt_id INSERT'),
  );
  assert.ok(
    !expected.includes('column public.usage_admin_action.incident_id INSERT'),
  );
  assert.ok(!expected.some((line) => line.startsWith('table ')));
});

test('a grant file with anything the check cannot read is refused', () => {
  const role = 'game_admin_allowance';
  const base = `GRANT CONNECT ON DATABASE game TO ${role};\nGRANT USAGE ON SCHEMA public TO ${role};\n`;
  const column = `GRANT SELECT (id) ON usage_account TO ${role};`;
  assert.equal(
    expectedAllowanceRights(`-- note\n\n${base}${column}\n`).at(-1),
    'column public.usage_account.id SELECT',
  );
  for (const [name, text] of Object.entries({
    'table-wide grant': `${base}GRANT SELECT ON usage_account TO ${role};\n`,
    'another role': `${base}GRANT SELECT (id) ON usage_account TO game_runtime;\n`,
    'grant option': `${base}${column.slice(0, -1)} WITH GRANT OPTION;\n`,
    'another privilege': `${base}GRANT UPDATE (id) ON usage_account TO ${role};\n`,
    'quoted identifier': `${base}GRANT SELECT ("id") ON usage_account TO ${role};\n`,
    'qualified table': `${base}GRANT SELECT (id) ON other.usage_account TO ${role};\n`,
    'trailing comment': `${base}${column} -- why\n`,
    'block comment': `${base}/* ${column} */\n`,
    'other statement': `${base}ALTER ROLE ${role} SUPERUSER;\n`,
    'two statements on a line': `${base}${column} ${column}\n`,
    'repeated column': `${base}GRANT SELECT (id, id) ON usage_account TO ${role};\n`,
    'repeated statement': `${base}${column}\n${column}\n`,
    'repeated CONNECT': `${base}${base}`,
    'no CONNECT': `GRANT USAGE ON SCHEMA public TO ${role};\n${column}\n`,
    'no USAGE': `GRANT CONNECT ON DATABASE game TO ${role};\n${column}\n`,
  })) {
    assert.throws(
      () => expectedAllowanceRights(text),
      /admin-allowance-grants\.sql/,
      name,
    );
  }
});

test('anything extra or missing is reported, once', async () => {
  const expected = expectedAllowanceRights(grantFile);
  const compare = (lines: string[]) =>
    checkAllowanceDatabaseRole(
      answering(lines.map((line) => ({ line }))),
      grantFile,
    );
  assert.deepEqual(await compare(expected), { unexpected: [], missing: [] });
  assert.deepEqual(
    await compare([
      ...expected.filter((line) => line !== 'schema public USAGE'),
      'table public.usage_account SELECT',
      'role membership',
      'role membership',
    ]),
    {
      unexpected: ['table public.usage_account SELECT', 'role membership'],
      missing: ['schema public USAGE'],
    },
  );
});

test('the runtime check returns each problem the database reports', async () => {
  assert.deepEqual(await checkRuntimeDatabaseRole(answering([])), []);
  assert.deepEqual(
    await checkRuntimeDatabaseRole(
      answering([{ problem: 'public.usage_admin_action can be written' }]),
    ),
    ['public.usage_admin_action can be written'],
  );
});
