import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import type { Db } from '@offscreen/db';
import { scriptedDatabase } from '@offscreen/db/testing';
import { createAdminLoginServices } from '../src/admin.module.js';
import { expectedAllowanceRights } from '../src/local-setup/grant-file.rules.js';

// Tests run from the package folder.
const grantFile = readFileSync(
  resolve('../../../infra/development/admin-allowance-grants.sql'),
  'utf8',
);

const { localSetup } = createAdminLoginServices();

/** A connection whose one catalog query answers with these rows. */
const answering = (rows: Record<string, unknown>[]): Db =>
  scriptedDatabase([
    { statement: 'WITH me AS (SELECT * FROM pg_roles', times: 1, answer: rows },
  ]).db;

test('AD-32 the allowance login may set limits and read figures, and change nothing else', () => {
  const expected = expectedAllowanceRights(grantFile);
  assert.ok(expected.includes('column public.usage_limit.window INSERT'));
  assert.ok(
    expected.includes('column public.usage_limit.amount_microusd UPDATE'),
  );
  assert.ok(
    expected.includes('column public.usage_limit_change.reason INSERT'),
  );
  // It reads the meters and windows its figures come from, and never writes them.
  for (const read of [
    'usage_meter.settled_microusd',
    'usage_meter.scope_key',
    'usage_meter_day.settled_microusd',
    'usage_limit_window.ends_at',
  ]) {
    assert.ok(expected.includes(`column public.${read} SELECT`), read);
  }
  // Of operations and their attempts it reads only what tells which spending may still change.
  assert.deepEqual(
    expected.filter((line) => /usage_(attempt|operation|total)\b/.test(line)),
    [
      'column public.usage_operation.id SELECT',
      'column public.usage_operation.mode SELECT',
      'column public.usage_operation.account_id SELECT',
      'column public.usage_attempt.operation_id SELECT',
      'column public.usage_attempt.cost_microusd SELECT',
      'column public.usage_attempt.reconcile_after SELECT',
    ],
  );
  assert.ok(expected.includes('database game CONNECT'));
  assert.ok(expected.includes('schema public USAGE'));
  // No write to operations, attempts, settlements, flags or totals; accounts and freezes are only added.
  const writes = expected.filter((line) => / (INSERT|UPDATE)$/.test(line));
  assert.ok(
    writes.every(
      (line) =>
        /^column public\.(usage_limit|usage_limit_change|usage_freeze_change)\./.test(
          line,
        ) || /^column public\.usage_account\.\w+ INSERT$/.test(line),
    ),
    writes.join('; '),
  );
  assert.ok(!expected.includes('column public.usage_limit.id UPDATE'));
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
    'another privilege': `${base}GRANT REFERENCES (id) ON usage_account TO ${role};\n`,
    'mixed-case quoted identifier': `${base}GRANT SELECT ("Id") ON usage_account TO ${role};\n`,
    'unbalanced quote': `${base}GRANT SELECT ("id) ON usage_account TO ${role};\n`,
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

test('LF and CRLF grant files give the same rights', () => {
  assert.ok(grantFile.includes('\n') && !grantFile.includes('\r'));
  assert.deepEqual(
    expectedAllowanceRights(grantFile.replaceAll('\n', '\r\n')),
    expectedAllowanceRights(grantFile),
  );
});

test('a control character that could hide a statement is refused', () => {
  const role = 'game_admin_allowance';
  const base = `GRANT CONNECT ON DATABASE game TO ${role};\nGRANT USAGE ON SCHEMA public TO ${role};\n`;
  for (const [name, text] of Object.entries({
    // PostgreSQL ends the comment at the lone CR and runs the statement after it.
    'statement after a lone CR in a comment': `${base}-- note\rALTER ROLE ${role} SUPERUSER;\n`,
    NUL: `${base}--\u0000\n`,
    'form feed': `${base}\f\n`,
    'vertical tab': `${base}\u000b\n`,
    escape: `${base}-- \u001b[2J\n`,
    DEL: `${base}--\u007f\n`,
    'C1 control': `${base}--\u0085\n`,
  })) {
    assert.throws(
      () => expectedAllowanceRights(text),
      /admin-allowance-grants\.sql contains a control character/,
      name,
    );
  }
  assert.ok(expectedAllowanceRights(`${base}\t-- indented note\n`));
});

test('anything extra or missing is reported, once', async () => {
  const expected = expectedAllowanceRights(grantFile);
  const compare = (lines: string[]) =>
    localSetup.checkAllowanceDatabaseRole(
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
  assert.deepEqual(
    await localSetup.checkRuntimeDatabaseRole(answering([])),
    [],
  );
  assert.deepEqual(
    await localSetup.checkRuntimeDatabaseRole(
      answering([{ problem: 'public.usage_limit can be written' }]),
    ),
    ['public.usage_limit can be written'],
  );
});
