// The two startup login checks against the real catalogs: every excess or missing right is named.
// That an untouched login of a checkout's own server reports nothing at all is proven on such a
// server, in infra/development/admin-setup-database.integration.ts. Needs DB_TEST_ADMIN_URL.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { afterEach, beforeEach, test } from 'vitest';
import type { Database, Db } from '@offscreen/db';
import {
  createTestDatabase,
  type TestDatabase,
} from '@offscreen/db/test-database';
import { createAdminLoginServices } from '../../src/admin.module.js';
import {
  GRANTS,
  openAllowanceLogin,
  openAs,
} from '../fixtures/allowance-login.js';

const { localSetup } = createAdminLoginServices();

// Every case changes rights, which belong to a database: each has one of its own, and nothing to undo.
let testDb: TestDatabase;
let logins: Database[];
beforeEach(async () => {
  logins = [];
  testDb = await createTestDatabase();
});
afterEach(async () => {
  await Promise.all(logins.map((login) => login.close()));
  await testDb.close();
});

/** What differs on a shared test server: the database's name, its neighbors, the connection limit. */
const OF_THE_SERVER = /^(?:connected as |superuser=f |database )/;
const withoutServer = (lines: readonly string[]) =>
  lines.filter((line) => !OF_THE_SERVER.test(line));
async function checkAllowance(db: Db) {
  const { unexpected, missing } = await localSetup.checkAllowanceDatabaseRole(
    db,
    GRANTS,
  );
  return {
    unexpected: withoutServer(unexpected),
    missing: withoutServer(missing),
  };
}
async function allowanceLogin(): Promise<Db> {
  const login = await openAllowanceLogin(testDb);
  logins.push(login);
  return login.db;
}

/** Runs `use` as a login of this case's own: the shared logins keep their memberships and settings. */
async function asOwnLogin(
  grants: (role: string) => string,
  use: (db: Db) => Promise<void>,
): Promise<void> {
  const role = `admin_case_${randomBytes(4).toString('hex')}`;
  const database = new URL(testDb.urls.admin).pathname.slice(1);
  await testDb.admin.query(`
    create role ${role} login password 'disposable';
    grant connect on database ${database} to ${role};
    grant usage on schema admin to ${role};
    ${grants(role)}`);
  const login = openAs(testDb, role);
  try {
    await use(login.db);
  } finally {
    await login.close();
    await testDb.admin.query(`drop owned by ${role}; drop role ${role}`);
  }
}

/** The one line every login of a test database gets. */
const ELSEWHERE = 'not connected as game_runtime to game';
const checkRuntime = async (db = testDb.db) =>
  (await localSetup.checkRuntimeDatabaseRole(db)).sort();

test('AD-56 an allowance login with exactly the rights of its grant file is accepted', async () => {
  assert.deepEqual(await checkAllowance(await allowanceLogin()), {
    unexpected: [],
    missing: [],
  });
});

test.each([
  {
    change: 'grant delete on usage_account to game_admin_allowance',
    unexpected: ['table public.usage_account DELETE'],
    missing: [],
  },
  {
    change:
      'grant select (id) on usage_account to game_admin_allowance with grant option',
    unexpected: ['column public.usage_account.id SELECT WITH GRANT OPTION'],
    missing: [],
  },
  {
    change:
      'revoke select (created_at) on usage_account from game_admin_allowance',
    unexpected: [],
    missing: ['column public.usage_account.created_at SELECT'],
  },
])(
  'AD-56 the allowance login differs from its grant file after: $change',
  async ({ change, unexpected, missing }) => {
    const db = await allowanceLogin();
    await testDb.admin.query(change);
    assert.deepEqual(await checkAllowance(db), { unexpected, missing });
  },
);

test('AD-56 a server setting the allowance login may change is reported', async () => {
  await asOwnLogin(
    (role) => `grant set on parameter work_mem to ${role};`,
    async (db) => {
      const { unexpected } = await checkAllowance(db);
      assert.ok(unexpected.includes('parameter privilege'));
    },
  );
});

const AUDIT_OPEN =
  'the audit table can be read, changed, emptied, referenced or maintained';
const LIMIT_CHANGE_WRITTEN = 'public.usage_limit_change can be written';

test('AD-58 AD-59 the ordinary login of a migrated database exceeds no boundary', async () => {
  assert.deepEqual(await checkRuntime(), [ELSEWHERE]);
});

test.each([
  {
    change: 'grant select (purpose) on admin.access_audit to game_runtime',
    problems: [AUDIT_OPEN],
  },
  {
    change: 'grant maintain on admin.access_audit to game_runtime',
    problems: [AUDIT_OPEN],
  },
  {
    change:
      'grant insert on admin.access_audit to game_runtime with grant option',
    problems: ['the audit insert right can be passed on'],
  },
  {
    change: 'grant insert (reason) on usage_limit_change to game_runtime',
    problems: [LIMIT_CHANGE_WRITTEN],
  },
  {
    change: 'grant update (reason) on usage_limit_change to public',
    problems: [LIMIT_CHANGE_WRITTEN],
  },
  {
    change: 'grant trigger on usage_limit to game_runtime',
    problems: ['public.usage_limit can be written'],
  },
  {
    change: 'grant delete on usage_meter to game_runtime',
    problems: [
      'public.usage_meter can be deleted from, emptied or given triggers',
    ],
  },
  {
    change:
      'grant update (starts_at) on usage_operation_window to game_runtime',
    problems: ['public.usage_operation_window can be updated'],
  },
  {
    change: 'alter table usage_limit_change owner to game_runtime',
    problems: [
      LIMIT_CHANGE_WRITTEN,
      'usage_limit_change is owned by the login',
    ],
  },
  {
    change:
      'create function public.admin_definer() returns int language sql security definer as $$select 1$$',
    problems: ['security definer function admin_definer() can be run'],
  },
])(
  'AD-58 AD-59 the ordinary login exceeds a boundary after: $change',
  async ({ change, problems }) => {
    await testDb.admin.query(change);
    assert.deepEqual(await checkRuntime(), [ELSEWHERE, ...problems].sort());
  },
);

test('AD-58 AD-59 a login that is a member of another role is reported', async () => {
  await asOwnLogin(
    (role) => `grant game_migrate to ${role} with inherit false;`,
    async (db) => {
      assert.ok(
        (await checkRuntime(db)).includes(
          'the login is a member of another role',
        ),
      );
    },
  );
});
