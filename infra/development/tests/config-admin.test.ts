// Specification tests of `pnpm dev:admin`: setup, renewal and the profile, with the database replaced.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test, vi } from 'vitest';
import { LocalSetupDatabase } from '../admin-setup-database.ts';
import type { Logins, SetupDatabase } from '../admin-setup-database.ts';
import { disableAdmin, safeMessage, setupAdmin } from '../admin-setup.ts';

import { adminDatabaseUrl, readAdminProfile } from '../config/admin-profile.ts';
import { emit } from '../config/emit.ts';
import { readRole } from '../config/role.ts';
import type * as HostIdentity from '../host-identity.ts';
import {
  ADMIN_PASSWORD,
  ADMIN_USER,
  BAD_ADMIN_LINES,
  ROLES,
  configuredAdmin,
  dbOnly,
  emitEnv,
  read,
  withAdminLine,
  write,
} from './config.fixture.ts';

vi.mock('node:fs', async () =>
  (await import('./memory-files.ts')).memoryFiles(),
);
vi.mock('../host-identity.ts', async (original) => ({
  ...(await original<typeof HostIdentity>()),
  validateIdentity: () => undefined,
}));

const EMAIL = 'a@example.test';

const NOW = new Date('2026-12-08T10:00:00.000Z');

const adminCheckout = () => dbOnly('4300', '4301', '15461');

/** Stands in for `LocalSetupDatabase`: one signed-up user and a role that may or may not exist. */
class FakeDatabase implements SetupDatabase {
  readonly calls: string[] = [];
  readonly passwords: string[] = [];
  private readonly userId: string | undefined;
  private roleExists: boolean;
  private readonly rightsDiffer: boolean;

  constructor({
    roleExists = false,
    userId = ADMIN_USER,
    rightsDiffer = false,
  }: {
    roleExists?: boolean;
    userId?: string | null;
    rightsDiffer?: boolean;
  } = {}) {
    this.roleExists = roleExists;
    this.userId = userId ?? undefined;
    this.rightsDiffer = rightsDiffer;
  }
  checkMigrated() {
    return Promise.resolve();
  }
  findUserIdByEmail() {
    return Promise.resolve(this.userId);
  }
  adminRoleExists() {
    return Promise.resolve(this.roleExists);
  }
  applyAdminGrants() {
    this.calls.push('grants');
    return Promise.resolve();
  }
  createAdminRole(password: string) {
    this.calls.push('create');
    this.passwords.push(password);
    this.roleExists = true;
    return Promise.resolve();
  }
  checkAdminLogin(url: string) {
    this.calls.push(`login ${new URL(url).username}`);
    return this.rightsDiffer
      ? Promise.reject(new Error('rights differ'))
      : Promise.resolve();
  }
}

const adminFiles = (dir: string) =>
  readdirSync(dir)
    .map(String)
    .filter((name) => name.startsWith('.env.admin'))
    .sort();

/** A checkout whose Admin access was set up at `NOW`, and its database. */
async function activeAdmin() {
  const dir = adminCheckout();
  const database = new FakeDatabase();
  await setupAdmin(dir, EMAIL, database, NOW);
  return { dir, database, profile: readAdminProfile(dir, 'active') };
}

test('a first setup creates the role, checks its login and writes the profile', async () => {
  const { dir, database, profile } = await activeAdmin();
  assert.deepEqual(database.calls, ['create', 'login game_admin_allowance']);
  assert.equal(profile.userId, ADMIN_USER);
  assert.equal(profile.expiresAt, '2026-12-15T10:00:00.000Z');
  assert.equal(
    profile.databaseUrl,
    adminDatabaseUrl(dir, String(database.passwords[0])),
  );
});

test('renewal keeps the user, designation and password', async () => {
  const { dir, database, profile } = await activeAdmin();
  const renewed = await setupAdmin(
    dir,
    EMAIL,
    database,
    new Date('2026-12-10T10:00:00.000Z'),
  );
  assert.deepEqual(renewed, {
    renewed: true,
    expiresAt: '2026-12-17T10:00:00.000Z',
  });
  assert.deepEqual(readAdminProfile(dir, 'active'), {
    ...profile,
    expiresAt: renewed.expiresAt,
  });
  assert.equal(database.passwords.length, 1);
});

test('DEV-57 disable keeps the profile under its other name, also when repeated', async () => {
  const { dir, profile } = await activeAdmin();
  disableAdmin(dir);
  disableAdmin(dir);
  assert.deepEqual(adminFiles(dir), ['.env.admin.disabled']);
  assert.deepEqual(readAdminProfile(dir, 'disabled'), profile);
  assert.throws(() => emit(dir, 'admin'), /not active/);
});

test('re-enable keeps the user, designation and password', async () => {
  const { dir, database, profile } = await activeAdmin();
  disableAdmin(dir);
  await setupAdmin(dir, EMAIL, database, NOW);
  assert.deepEqual(adminFiles(dir), ['.env.admin']);
  assert.deepEqual(readAdminProfile(dir, 'active'), profile);
  assert.equal(database.passwords.length, 1);
});

test('DEV-57 disable is refused where Admin was never set up', () => {
  assert.throws(() => {
    disableAdmin(adminCheckout());
  }, /never set up/);
});

test.each([
  ['nobody signed up', { userId: null }, /sign up first/],
  ['a user ID that cannot be written', { userId: 'a b' }, /cannot be written/],
  ['an unknown role', { roleExists: true }, /no Admin profile for it/],
  ['a failed check', { rightsDiffer: true }, /rights differ/],
])('a first admin setup writes no profile for %s', async (_, state, why) => {
  const dir = adminCheckout();
  await assert.rejects(setupAdmin(dir, EMAIL, new FakeDatabase(state)), why);
  assert.deepEqual(adminFiles(dir), []);
});

test.each([
  ['another user', { roleExists: true, userId: 'other-user' }, /another user/],
  ['a lost role', { roleExists: false }, /role does not/],
  ['a failed check', { roleExists: true, rightsDiffer: true }, /rights differ/],
])('admin setup changes nothing for %s', async (_, state, why) => {
  const { dir } = await activeAdmin();
  const before = read(dir, '.env.admin');
  const database = new FakeDatabase(state);
  await assert.rejects(setupAdmin(dir, EMAIL, database), why);
  assert.equal(read(dir, '.env.admin'), before);
  assert.ok(!database.calls.includes('create'));
  assert.deepEqual(adminFiles(dir), ['.env.admin']);
});

test('emit admin gives only the Admin database URL; no other role ever gets it', () => {
  const dir = configuredAdmin();
  assert.deepEqual(emitEnv(dir, 'admin'), {
    ADMIN_DATABASE_URL: adminDatabaseUrl(dir, ADMIN_PASSWORD),
  });
  for (const role of ROLES) {
    assert.ok(!emit(dir, role).includes('game_admin_allowance'), role);
  }
  assert.throws(() => emit(dir, 'admin', { admit: true }), /no admit/);
});

/** Refused, and the message does not hold the password. */
const refusesProfile = (dir: string, why: RegExp) => {
  assert.throws(
    () => emit(dir, 'admin'),
    (error) =>
      error instanceof Error &&
      why.test(error.message) &&
      !error.message.includes(ADMIN_PASSWORD),
  );
};

test.each(BAD_ADMIN_LINES)(
  'a malformed or foreign admin profile is refused without its values: %s=%s',
  (key, value) => {
    const dir = configuredAdmin();
    withAdminLine(dir, key, value);
    refusesProfile(dir, /\.env\.admin|user ID/);
  },
);

test('an admin profile with an extra line is refused', () => {
  const dir = configuredAdmin();
  write(dir, '.env.admin', `${read(dir, '.env.admin')}ADMIN_EXTRA=1\n`);
  refusesProfile(dir, /exactly the expected keys/);
});

test('two admin profiles at once are refused', () => {
  const dir = configuredAdmin();
  write(dir, '.env.admin.disabled', 'x\n');
  refusesProfile(dir, /both exist/);
  assert.throws(() => {
    disableAdmin(dir);
  }, /both exist/);
});

/** Stands in for the built database, AuthN and Admin packages; records each connection. */
function fakeLogins({
  problems = () => Promise.resolve([]),
  assertReadableGrants = () => undefined,
}: {
  problems?: () => Promise<string[]>;
  assertReadableGrants?: () => void;
} = {}) {
  const opened: { url: string; closed: boolean }[] = [];
  const unexpected = () => Promise.reject(new Error('not asked here'));
  const logins: Logins = {
    assertReadableGrants,
    connect(url) {
      const connection = { url, closed: false };
      opened.push(connection);
      return {
        listRuntimeProblems: problems,
        findUserIdByEmail: unexpected,
        allowanceRoleExists: unexpected,
        compareAllowanceRights: unexpected,
        close() {
          connection.closed = true;
          return Promise.resolve();
        },
      };
    },
  };
  return { logins, opened };
}

test('role creation sends the password only on stdin and enables login last', async () => {
  const runs: { args: readonly string[]; input: string }[] = [];
  await new LocalSetupDatabase(adminCheckout(), {
    psql: (args, input) => runs.push({ args, input }),
    logins: fakeLogins().logins,
  }).createAdminRole(ADMIN_PASSWORD);

  const grants = readFileSync(
    new URL('../admin-allowance-grants.sql', import.meta.url),
    'utf8',
  );
  assert.deepEqual(runs, [
    {
      args: [],
      input: `BEGIN;\nCREATE ROLE game_admin_allowance NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 2;\n${grants}\nCOMMIT;\n`,
    },
    {
      args: ['-c', '\\password game_admin_allowance'],
      input: `${ADMIN_PASSWORD}\n${ADMIN_PASSWORD}\n`,
    },
    { args: [], input: 'ALTER ROLE game_admin_allowance LOGIN;\n' },
  ]);
});

const failingPsql = () =>
  new LocalSetupDatabase(adminCheckout(), {
    psql: () => {
      throw new Error('psql failed');
    },
    logins: fakeLogins().logins,
  });

test('DEV-20 a failed role creation says it may be half done', async () => {
  await assert.rejects(
    failingPsql().createAdminRole(ADMIN_PASSWORD),
    /creating the game_admin_allowance role failed and may be half done/,
  );
});

test('DEV-20 a failed repair of the role’s rights says they are as they were', async () => {
  await assert.rejects(
    failingPsql().applyAdminGrants(),
    /applying the grant file to the existing game_admin_allowance role failed; its rights are as they were/,
  );
});

test('a grant file the login check cannot read creates nothing', async () => {
  const runs: unknown[] = [];
  const { logins } = fakeLogins({
    assertReadableGrants: () => {
      throw new Error('a statement that cannot be checked');
    },
  });
  await assert.rejects(
    new LocalSetupDatabase(adminCheckout(), {
      psql: (args) => runs.push(args),
      logins,
    }).createAdminRole(ADMIN_PASSWORD),
    /cannot be checked/,
  );
  assert.deepEqual(runs, []);
});

test('setup accepts the ordinary API login without problems, and closes it', async () => {
  const dir = adminCheckout();
  const { logins, opened } = fakeLogins();
  await new LocalSetupDatabase(dir, { logins }).checkMigrated();
  assert.deepEqual(opened, [
    { url: readRole(dir, 'api').DATABASE_URL, closed: true },
  ]);
});

test.each([
  [
    'too many rights',
    () => Promise.resolve(['public.usage_admin_action can be written']),
    /not as expected: public\.usage_admin_action can be written/,
  ],
  [
    'a failed query',
    () => Promise.reject(new Error('query failed')),
    /query failed/,
  ],
])(
  'setup stops on any problem with the ordinary API login, and closes it: %s',
  async (_, problems, why) => {
    const { logins, opened } = fakeLogins({ problems });
    await assert.rejects(
      new LocalSetupDatabase(adminCheckout(), { logins }).checkMigrated(),
      why,
    );
    assert.equal(opened[0]?.closed, true);
  },
);

test('setup never prints database errors, only their code', () => {
  const query = new Error('Failed query: select ... params: a@example.test', {
    cause: Object.assign(new Error('permission denied'), { code: '42501' }),
  });
  assert.equal(
    safeMessage(query),
    'a database, file or process step failed (42501)',
  );
  assert.equal(safeMessage(new Error('sign up first')), 'sign up first');
});

test('setup names the reason why no database connection could be had', () => {
  // As db throws it: the failed query, over NO_CONNECTION, over the reason.
  const none = (reason: Error) =>
    new Error('Failed query: select ...', {
      cause: Object.assign(
        new Error('no database connection', { cause: reason }),
        { code: 'NO_CONNECTION' },
      ),
    });
  const refused = Object.assign(new Error('database error 28P01'), {
    code: '28P01',
  });

  assert.equal(
    safeMessage(none(refused)),
    'a database, file or process step failed (28P01)',
  );
  assert.equal(
    safeMessage(none(new Error('timeout'))),
    'a database, file or process step failed (NO_CONNECTION)',
  );
});
