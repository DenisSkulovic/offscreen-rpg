// Specification tests of the development configuration: local Admin setup and its profile.
import {
  chmodSync,
  existsSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
} from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { setupHost } from '../config/host.mjs';
import {
  disableAdmin,
  localDatabase,
  safeMessage,
  setupAdmin,
} from '../admin-setup.mjs';
import {
  adminDatabaseUrl,
  createAdminProfile,
  findAdminProfile,
  readAdminProfile,
} from '../config/admin-profile.mjs';
import { emit } from '../config/emit.mjs';
import { projectName } from '../config/checkout.mjs';
import { readRole } from '../config/role.mjs';
import { checkout, emitEnv, options, write } from './config.fixture.mjs';

/* ---------- Local Admin access (`pnpm dev:admin`) ---------- */

const ADMIN_USER = 'k3Jd9QmZ2xLr7TnB4vWc8HsY1pFa6GeU';

const NOW = new Date('2026-12-08T10:00:00.000Z');

const WEEK_LATER = '2026-12-15T10:00:00.000Z';

function adminCheckout() {
  const dir = checkout();
  setupHost(dir, options('4300', '4301', '15461'));
  return dir;
}

/** Stands in for `localDatabase`: one signed-up user and a role that may or may not exist. */
function fakeDatabase({ roleExists = false, userId = ADMIN_USER, fail } = {}) {
  const database = {
    calls: [],
    roleExists,
    passwords: [],
    async checkMigrated() {
      void 0;
    },
    findUserIdByEmail: async () => userId,
    adminRoleExists: async () => database.roleExists,
    async applyAdminGrants() {
      database.calls.push('grants');
    },
    async createAdminRole(password) {
      database.calls.push('create');
      database.passwords.push(password);
      database.roleExists = true;
    },
    async checkAdminLogin(url) {
      database.calls.push(`login ${new URL(url).username}`);
      if (fail) throw new Error('rights differ');
    },
  };
  return database;
}

const adminFiles = (dir) =>
  readdirSync(dir)
    .filter((name) => name.startsWith('.env.admin'))
    .sort();

test('first admin setup creates the role, checks the login, then writes one private profile', async () => {
  const dir = adminCheckout();
  const database = fakeDatabase();
  const result = await setupAdmin(dir, 'a@example.test', database, NOW);
  assert.deepEqual(result, { renewed: false, expiresAt: WEEK_LATER });
  assert.deepEqual(database.calls, ['create', 'login game_admin_allowance']);
  assert.deepEqual(adminFiles(dir), ['.env.admin']);
  assert.equal(statSync(join(dir, '.env.admin')).mode & 0o777, 0o600);
  const profile = readAdminProfile(dir, 'active');
  assert.equal(profile.userId, ADMIN_USER);
  assert.equal(
    profile.databaseUrl,
    adminDatabaseUrl(dir, database.passwords[0]),
  );
  assert.match(
    profile.databaseUrl,
    /^postgresql:\/\/game_admin_allowance:[A-Za-z0-9_-]{43}@127\.0\.0\.1:15461\/game$/,
  );
});

test('renewal, disable and re-enable keep the user, designation and password', async () => {
  const dir = adminCheckout();
  const database = fakeDatabase();
  await setupAdmin(dir, 'a@example.test', database, NOW);
  const first = readAdminProfile(dir, 'active');

  const later = new Date('2026-12-10T10:00:00.000Z');
  const renewed = await setupAdmin(dir, 'a@example.test', database, later);
  assert.deepEqual(renewed, {
    renewed: true,
    expiresAt: '2026-12-17T10:00:00.000Z',
  });
  assert.deepEqual(readAdminProfile(dir, 'active'), {
    ...first,
    expiresAt: renewed.expiresAt,
  });

  disableAdmin(dir);
  assert.deepEqual(adminFiles(dir), ['.env.admin.disabled']);
  assert.equal(statSync(join(dir, '.env.admin.disabled')).mode & 0o777, 0o600);
  disableAdmin(dir);
  assert.deepEqual(adminFiles(dir), ['.env.admin.disabled']);
  assert.throws(() => emit(dir, 'admin'), /not active/);

  await setupAdmin(dir, 'a@example.test', database, NOW);
  assert.deepEqual(adminFiles(dir), ['.env.admin']);
  assert.deepEqual(readAdminProfile(dir, 'active'), first);
  assert.equal(database.passwords.length, 1);
});

test('admin setup changes nothing for another user, a lost or unknown role, or a failed check', async () => {
  const dir = adminCheckout();
  assert.throws(() => disableAdmin(dir), /never set up/);
  for (const [database, message] of [
    [fakeDatabase({ userId: null }), /sign up first/],
    [fakeDatabase({ userId: 'has space' }), /cannot be written/],
    [fakeDatabase({ roleExists: true }), /no Admin profile for it/],
    [fakeDatabase({ fail: true }), /rights differ/],
  ]) {
    await assert.rejects(setupAdmin(dir, 'a@example.test', database), message);
    assert.deepEqual(adminFiles(dir), []);
  }

  await setupAdmin(dir, 'a@example.test', fakeDatabase(), NOW);
  const before = readFileSync(join(dir, '.env.admin'), 'utf8');
  for (const [database, message] of [
    [fakeDatabase({ roleExists: true, userId: 'other-user' }), /another user/],
    [fakeDatabase({ roleExists: false }), /role does not/],
    [fakeDatabase({ roleExists: true, fail: true }), /rights differ/],
  ]) {
    await assert.rejects(setupAdmin(dir, 'a@example.test', database), message);
    assert.equal(readFileSync(join(dir, '.env.admin'), 'utf8'), before);
    assert.ok(!database.calls.includes('create'));
    assert.deepEqual(adminFiles(dir), ['.env.admin']);
  }
});

/** A valid profile with one line replaced, written over `.env.admin`. */
function withAdminLine(dir, key, value) {
  const text = readFileSync(join(dir, '.env.admin'), 'utf8');
  write(
    dir,
    '.env.admin',
    text.replace(new RegExp(`^${key}=.*$`, 'm'), `${key}=${value}`),
  );
}

function configuredAdmin() {
  const dir = adminCheckout();
  createAdminProfile(dir, {
    userId: ADMIN_USER,
    designationId: '5a0f7c1e-2b3d-4c5e-8f90-1a2b3c4d5e6f',
    expiresAt: WEEK_LATER,
    databaseUrl: adminDatabaseUrl(dir, 'p'.repeat(43)),
  });
  return dir;
}

const BAD_ADMIN_LINES = [
  ['ADMIN_PROJECT', `offscreen-${'0'.repeat(16)}`],
  ['ADMIN_USER_ID', 'a$b'],
  ['ADMIN_USER_ID', 'u'.repeat(257)],
  ['ADMIN_DESIGNATION_ID', '5A0F7C1E-2B3D-4C5E-8F90-1A2B3C4D5E6F'],
  ['ADMIN_EXPIRES_AT', '2026-02-30T10:00:00Z'],
  ['ADMIN_EXPIRES_AT', '2026-12-15T10:00:00+02:00'],
  [
    'ADMIN_DATABASE_URL',
    `postgresql://game_runtime:${'p'.repeat(43)}@127.0.0.1:15461/game`,
  ],
  [
    'ADMIN_DATABASE_URL',
    `postgresql://game_admin_allowance:${'p'.repeat(43)}@127.0.0.1:15462/game`,
  ],
  [
    'ADMIN_DATABASE_URL',
    `postgresql://game_admin_allowance:${'p'.repeat(43)}@127.0.0.1:15461/game?host=elsewhere`,
  ],
];

test('emit admin gives only the Admin database URL; no other role ever gets it', () => {
  const dir = configuredAdmin();
  assert.deepEqual(emitEnv(dir, 'admin'), {
    ADMIN_DATABASE_URL: adminDatabaseUrl(dir, 'p'.repeat(43)),
  });
  for (const role of ['compose', 'postgres', 'api', 'migrate', 'web'])
    assert.ok(!emit(dir, role).includes('game_admin_allowance'), role);
  assert.throws(() => emit(dir, 'admin', { admit: true }), /no admit/);
});

test('a malformed, loose, linked, doubled or foreign admin profile is refused without its values', () => {
  const refuses = (dir) =>
    assert.throws(
      () => emit(dir, 'admin'),
      (error) => !error.message.includes('ppppp'),
    );

  for (const [key, value] of BAD_ADMIN_LINES) {
    const dir = configuredAdmin();
    withAdminLine(dir, key, value);
    refuses(dir);
  }
  const extraKey = configuredAdmin();
  const text = readFileSync(join(extraKey, '.env.admin'), 'utf8');
  write(extraKey, '.env.admin', `${text}ADMIN_EXTRA=1\n`);
  refuses(extraKey);

  for (const mode of [0o400, 0o640]) {
    const loose = configuredAdmin();
    chmodSync(join(loose, '.env.admin'), mode);
    refuses(loose);
  }

  const linked = configuredAdmin();
  const elsewhere = configuredAdmin();
  rmSync(join(linked, '.env.admin'));
  symlinkSync(join(elsewhere, '.env.admin'), join(linked, '.env.admin'));
  refuses(linked);

  const doubled = configuredAdmin();
  write(doubled, '.env.admin.disabled', 'x\n');
  assert.throws(() => findAdminProfile(doubled), /both exist/);
  assert.throws(() => disableAdmin(doubled), /both exist/);
  refuses(doubled);
});

const ADMIN_PACKAGE = new URL(
  '../../../packages/domain/admin/dist/src/index.js',
  import.meta.url,
);

test(
  'the API profile reader accepts what setup writes and refuses what the launcher refuses',
  { skip: !existsSync(ADMIN_PACKAGE) && '@offscreen/admin is not built' },
  async () => {
    const { createAdminLoginServices } = await import(ADMIN_PACKAGE);
    const { localSetup } = createAdminLoginServices();
    const dir = configuredAdmin();
    const expected = {
      environment: projectName(dir),
      cookiePrefix: projectName(dir),
      runtimeDatabaseUrl: readRole(dir, 'api').DATABASE_URL,
    };
    const path = join(dir, '.env.admin');
    const server = localSetup.readProfile(path, expected);
    assert.equal(server.userId, ADMIN_USER);
    assert.equal(server.expiresAt, WEEK_LATER);
    assert.equal(server.databaseUrl, emitEnv(dir, 'admin').ADMIN_DATABASE_URL);

    const valid = readFileSync(path, 'utf8');
    for (const [key, value] of BAD_ADMIN_LINES) {
      write(dir, '.env.admin', valid);
      withAdminLine(dir, key, value);
      assert.throws(() => localSetup.readProfile(path, expected), `${key}`);
    }
  },
);

/** Stands in for the built database, AuthN and Admin packages; records each connection. */
function fakePackages({
  difference = { unexpected: [], missing: [] },
  problems = [],
} = {}) {
  const opened = [];
  return {
    opened,
    db: {
      readDatabaseConfig: (env) => env,
      createDatabase: (config) => {
        const connection = { url: config.DATABASE_URL, closed: false };
        opened.push(connection);
        return {
          db: {},
          close: async () => void (connection.closed = true),
        };
      },
    },
    authn: {},
    admin: {
      expectedAllowanceRights: () => [],
      localSetup: {
        checkAllowanceDatabaseRole: async () => difference,
        checkRuntimeDatabaseRole: async () => problems,
      },
    },
  };
}

test('role creation sends the password only on stdin and enables login last', async () => {
  const dir = adminCheckout();
  const runs = [];
  const password = 'p'.repeat(43);
  await localDatabase(dir, {
    psql: (args, input) => runs.push({ args, input }),
    packages: fakePackages(),
  }).createAdminRole(password);

  assert.equal(runs.length, 3);
  const [create, setPassword, enable] = runs;
  assert.match(
    create.input,
    /^BEGIN;\nCREATE ROLE game_admin_allowance NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 2;\n/,
  );
  assert.ok(
    create.input.includes(
      readFileSync(
        new URL('../admin-allowance-grants.sql', import.meta.url),
        'utf8',
      ),
    ),
  );
  assert.match(create.input, /\nCOMMIT;\n$/);
  assert.deepEqual(setPassword.args, ['-c', '\\password game_admin_allowance']);
  assert.equal(setPassword.input, `${password}\n${password}\n`);
  assert.equal(enable.input, 'ALTER ROLE game_admin_allowance LOGIN;\n');
  assert.ok(!JSON.stringify(runs.map((run) => run.args)).includes(password));
});

test('DEV-20 a failed role creation and a failed repair of its rights each say what happened', async () => {
  const database = localDatabase(adminCheckout(), {
    psql: () => {
      throw new Error('psql failed');
    },
    packages: fakePackages(),
  });
  await assert.rejects(
    database.createAdminRole('p'.repeat(43)),
    /creating the game_admin_allowance role failed and may be half done/,
  );
  await assert.rejects(
    database.applyAdminGrants(),
    /applying the grant file to the existing game_admin_allowance role failed; its rights are as they were/,
  );
});

test('a grant file the login check cannot read creates nothing', async () => {
  const dir = adminCheckout();
  const runs = [];
  const refusing = fakePackages();
  refusing.admin.expectedAllowanceRights = () => {
    throw new Error(
      'admin-allowance-grants.sql has a statement that cannot be checked',
    );
  };
  await assert.rejects(
    localDatabase(dir, {
      psql: (args) => runs.push(args),
      packages: refusing,
    }).createAdminRole('p'.repeat(43)),
    /cannot be checked/,
  );
  assert.deepEqual(runs, []);
});

test('setup refuses an admin login with anything missing or extra, and closes it', async () => {
  const dir = adminCheckout();
  const check = async (difference) => {
    const packages = fakePackages({ difference });
    try {
      return await localDatabase(dir, { packages }).checkAdminLogin(
        adminDatabaseUrl(dir, 'p'.repeat(43)),
      );
    } finally {
      assert.deepEqual(packages.opened, [
        { url: adminDatabaseUrl(dir, 'p'.repeat(43)), closed: true },
      ]);
    }
  };
  await check({ unexpected: [], missing: [] });
  await assert.rejects(
    check({ unexpected: ['role membership'], missing: [] }),
    /unexpected: \[role membership\]/,
  );
  await assert.rejects(
    check({ unexpected: [], missing: ['schema public USAGE'] }),
    /missing: \[schema public USAGE\]/,
  );
});

test('setup stops on any problem with the ordinary API login, and closes it', async () => {
  const dir = adminCheckout();
  const check = async (problems) => {
    const packages = fakePackages({ problems });
    try {
      return await localDatabase(dir, { packages }).checkMigrated();
    } finally {
      assert.deepEqual(packages.opened, [
        { url: readRole(dir, 'api').DATABASE_URL, closed: true },
      ]);
    }
  };
  await check([]);
  await assert.rejects(
    check(['public.usage_admin_action can be written']),
    /not as expected: public\.usage_admin_action can be written/,
  );
  const failing = fakePackages();
  failing.admin.localSetup.checkRuntimeDatabaseRole = async () => {
    throw Object.assign(new Error('secret SQL'), { code: '57014' });
  };
  await assert.rejects(
    localDatabase(dir, { packages: failing }).checkMigrated(),
  );
  assert.equal(failing.opened[0].closed, true);
});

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
