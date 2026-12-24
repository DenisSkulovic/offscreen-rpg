// The two startup login checks against the real catalogs: every excess or missing right
// is named, and an untouched login reports nothing. Needs DB_TEST_ADMIN_URL.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createAdminLoginServices } from '../../src/admin.module.js';
import { createTestDatabase, type TestDatabase } from '../fixtures/database.js';

const GRANTS = readFileSync(
  resolve(
    dirname(fileURLToPath(import.meta.url)),
    '../../../../../../infra/development/admin-allowance-grants.sql',
  ),
  'utf8',
);
const { localSetup } = createAdminLoginServices();
let testDb: TestDatabase;

before(async () => {
  testDb = await createTestDatabase({ local: true });
});

after(async () => {
  await testDb.close();
});

const checkAllowance = () =>
  localSetup.checkAllowanceDatabaseRole(testDb.usageDb, GRANTS);
const checkRuntime = () => localSetup.checkRuntimeDatabaseRole(testDb.db);

const ALLOWANCE_CASES: {
  grant: string;
  undo: string;
  unexpected?: string[];
  missing?: string[];
}[] = [
  {
    grant: 'grant delete on usage_account to game_admin_allowance',
    undo: 'revoke delete on usage_account from game_admin_allowance',
    unexpected: ['table public.usage_account DELETE'],
  },
  {
    grant:
      'grant select (id) on usage_account to game_admin_allowance with grant option',
    undo: 'revoke grant option for select (id) on usage_account from game_admin_allowance',
    unexpected: ['column public.usage_account.id SELECT WITH GRANT OPTION'],
  },
  {
    grant: 'grant set on parameter work_mem to game_admin_allowance',
    undo: 'revoke set on parameter work_mem from game_admin_allowance',
    unexpected: ['parameter privilege'],
  },
  {
    grant:
      'revoke select (created_at) on usage_account from game_admin_allowance',
    undo: 'grant select (created_at) on usage_account to game_admin_allowance',
    missing: ['column public.usage_account.created_at SELECT'],
  },
];

test('AD-32 the allowance login is compared with its grant file, extra and missing rights alike', async () => {
  const clean = { unexpected: [], missing: [] };
  assert.deepEqual(await checkAllowance(), clean);
  for (const {
    grant,
    undo,
    unexpected = [],
    missing = [],
  } of ALLOWANCE_CASES) {
    await testDb.admin.query(grant);
    try {
      assert.deepEqual(await checkAllowance(), { unexpected, missing }, grant);
    } finally {
      await testDb.admin.query(undo);
    }
    assert.deepEqual(await checkAllowance(), clean, undo);
  }
});

const AUDIT_OPEN =
  'the audit table can be read, changed, emptied, referenced or maintained';
const LIMIT_CHANGE_WRITTEN = 'public.usage_limit_change can be written';

const RUNTIME_CASES: { grant: string; undo: string; problems: string[] }[] = [
  {
    grant: 'grant select on admin.access_audit to game_runtime',
    undo: 'revoke select on admin.access_audit from game_runtime',
    problems: [AUDIT_OPEN],
  },
  {
    grant: 'grant insert (reason) on usage_limit_change to game_runtime',
    undo: 'revoke insert (reason) on usage_limit_change from game_runtime',
    problems: [LIMIT_CHANGE_WRITTEN],
  },
  {
    grant: 'grant game_migrate to game_runtime with inherit false',
    undo: 'revoke game_migrate from game_runtime',
    problems: ['the login is a member of another role'],
  },
  {
    grant: 'grant trigger on usage_limit to game_runtime',
    undo: 'revoke trigger on usage_limit from game_runtime',
    problems: ['public.usage_limit can be written'],
  },
  {
    grant:
      'grant insert on admin.access_audit to game_runtime with grant option',
    undo: 'revoke grant option for insert on admin.access_audit from game_runtime',
    problems: ['the audit insert right can be passed on'],
  },
  {
    grant: 'alter table usage_limit_change owner to game_runtime',
    undo: 'alter table usage_limit_change owner to game_migrate',
    problems: [
      LIMIT_CHANGE_WRITTEN,
      'usage_limit_change is owned by the login',
    ],
  },
  {
    grant:
      'create function public.admin_definer() returns int language sql security definer as $$select 1$$',
    undo: 'drop function public.admin_definer()',
    problems: ['security definer function admin_definer() can be run'],
  },
  {
    grant: 'grant references (id) on admin.access_audit to game_runtime',
    undo: 'revoke references (id) on admin.access_audit from game_runtime',
    problems: [AUDIT_OPEN],
  },
  {
    grant: 'grant maintain on admin.access_audit to game_runtime',
    undo: 'revoke maintain on admin.access_audit from game_runtime',
    problems: [AUDIT_OPEN],
  },
  {
    grant: 'grant update (reason) on usage_limit_change to public',
    undo: 'revoke update (reason) on usage_limit_change from public',
    problems: [LIMIT_CHANGE_WRITTEN],
  },
];

test('AD-32 every way the ordinary login can exceed its two boundaries is reported', async () => {
  assert.deepEqual(await checkRuntime(), []);
  for (const { grant, undo, problems } of RUNTIME_CASES) {
    await testDb.admin.query(grant);
    try {
      assert.deepEqual((await checkRuntime()).sort(), problems.sort(), grant);
    } finally {
      await testDb.admin.query(undo);
    }
    assert.deepEqual(await checkRuntime(), [], undo);
  }
});
