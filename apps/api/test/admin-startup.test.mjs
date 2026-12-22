import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { expectedAllowanceRights } from '@offscreen/admin';
import { scriptedDatabase } from '@offscreen/db/testing';
import { openLocalAdmin } from '../dist/src/bootstrap/local-admin.js';
import { run } from '../dist/src/server.js';

const { fetch, process, setTimeout, URL } = globalThis;
const GRANT_FILE = 'infra/development/admin-allowance-grants.sql';
const checkout = realpathSync(mkdtempSync(join(tmpdir(), 'admin-checkout-')));
after(() => rmSync(checkout, { recursive: true, force: true }));
mkdirSync(join(checkout, 'infra/development'), { recursive: true });
copyFileSync(
  fileURLToPath(new URL(`../../../${GRANT_FILE}`, import.meta.url)),
  join(checkout, GRANT_FILE),
);

const project = `offscreen-${createHash('sha256').update(checkout).digest('hex').slice(0, 16)}`;
const profilePath = join(checkout, '.env.admin');
const adminUrl = `postgresql://game_admin_allowance:${'a'.repeat(43)}@127.0.0.1:5432/game`;
const writeProfile = (mode = 0o600) => {
  writeFileSync(
    profilePath,
    [
      `ADMIN_PROJECT=${project}`,
      'ADMIN_USER_ID=user-1',
      'ADMIN_DESIGNATION_ID=11111111-1111-4111-8111-111111111111',
      'ADMIN_EXPIRES_AT=2999-01-01T00:00:00.000Z',
      `ADMIN_DATABASE_URL=${adminUrl}`,
      '',
    ].join('\n'),
  );
  chmodSync(profilePath, mode);
};
writeProfile();

const ARGV = ['--environment', project, '--profile', profilePath];
const ENV = {
  NODE_ENV: 'development',
  DATABASE_URL: 'postgresql://game_runtime:x@127.0.0.1:5432/game',
  ADMIN_DATABASE_URL: adminUrl,
};

/** What PostgreSQL reports for a login that holds exactly the grant file. */
const RIGHTS = expectedAllowanceRights(
  readFileSync(join(checkout, GRANT_FILE), 'utf8'),
);

/** Opens with a stand-in pool that answers the login check. */
async function open({
  argv = ARGV,
  env = ENV,
  cookiePrefix = project,
  rights = RIGHTS,
  runtimeProblems = [],
} = {}) {
  const pool = { configs: [], closed: false, logs: [] };
  const openDatabase = (config) => {
    pool.configs.push(config);
    return {
      db: scriptedDatabase(() => rights.map((line) => ({ line }))).db,
      close: async () => void (pool.closed = true),
    };
  };
  const log = (message) => pool.logs.push(message);
  try {
    pool.admin = await openLocalAdmin(
      argv,
      {
        env,
        runtimeDb: scriptedDatabase(() =>
          runtimeProblems.map((problem) => ({ problem })),
        ).db,
        cookiePrefix,
        logger: { error: log, warn: log },
      },
      { checkout, openDatabase },
    );
  } catch (error) {
    pool.error = error;
  }
  return pool;
}

test('API-67 a matching profile and login open one small dedicated pool', async () => {
  assert.ok(RIGHTS.length > 40);
  const pool = await open();
  assert.ifError(pool.error);
  assert.deepEqual(pool.configs, [
    {
      connectionString: adminUrl,
      max: 2,
      connectionTimeoutMillis: 2000,
      statement_timeout: 5000,
      idle_in_transaction_session_timeout: 5000,
      query_timeout: 6000,
      idleTimeoutMillis: 30000,
      maxLifetimeSeconds: 1800,
      application_name: 'api-admin',
    },
  ]);
  assert.equal(pool.closed, false);
  await pool.admin.close();
  assert.equal(pool.closed, true);
});

test('API-67 anything that is not this local checkout is refused before a pool exists', async () => {
  const other = 'offscreen-0000000000000000';
  for (const [name, options] of Object.entries({
    production: { env: { ...ENV, NODE_ENV: 'production' } },
    'no NODE_ENV': { env: { ...ENV, NODE_ENV: undefined } },
    'migrator on the right port': {
      env: {
        ...ENV,
        DATABASE_URL: 'postgresql://game_migrate:x@127.0.0.1:5432/game',
      },
    },
    staging: { env: { ...ENV, OFFSCREEN_DEPLOYMENT: 'staging' } },
    'public address': { env: { ...ENV, API_HOST: '0.0.0.0' } },
    'no arguments': { argv: [] },
    'other project': { argv: ['--environment', other, ...ARGV.slice(2)] },
    'other profile': {
      argv: [...ARGV.slice(0, 2), '--profile', '/etc/hosts'],
    },
    'other cookie prefix': { cookiePrefix: other },
    'other database port': {
      env: {
        ...ENV,
        DATABASE_URL: 'postgresql://game_runtime:x@127.0.0.1:6543/game',
      },
    },
    'other admin URL': { env: { ...ENV, ADMIN_DATABASE_URL: undefined } },
  })) {
    const pool = await open(options);
    assert.ok(pool.error, name);
    assert.deepEqual(pool.configs, [], name);
    assert.ok(!pool.logs.join().includes('postgresql:'), name);
  }
  writeProfile(0o644);
  assert.match((await open()).error.message, /mode 0600/);
  writeProfile();
});

test('API-67 an ordinary login that is not as expected stops startup before the admin pool', async () => {
  const pool = await open({
    runtimeProblems: ['public.usage_admin_action can be written'],
  });
  assert.match(pool.error.message, /API database login is not as expected/);
  assert.deepEqual(pool.configs, []);
});

test('DEV-20 a login with other rights is refused naming the command that applies them', async () => {
  const pool = await open({ rights: RIGHTS.slice(1) });
  assert.match(pool.error.message, /pnpm dev:admin setup <email>/);
});

test('API-67 a login that can do less or more than the grant file is refused and closed', async () => {
  const extra = 'column public.usage_admin_action.incident_id INSERT';
  for (const [name, rights] of Object.entries({
    missing: RIGHTS.slice(1),
    extra: [...RIGHTS, extra],
    membership: [...RIGHTS, 'role membership'],
  })) {
    const pool = await open({ rights });
    assert.match(pool.error.message, /not as expected/, name);
    assert.equal(pool.closed, true, name);
  }
});

const API_ENV = {
  API_HOST: '127.0.0.1',
  DATABASE_URL: ENV.DATABASE_URL,
  APP_ORIGIN: 'http://localhost:3000',
  BETTER_AUTH_SECRET: 'admin-startup-only-placeholder-secret-12',
  GITHUB_CLIENT_ID: 'test',
  GITHUB_CLIENT_SECRET: 'test',
};

async function listenOnFreePort() {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return server;
}

test('API-59 a startup that fails after the admin pool opened closes it', async () => {
  const taken = await listenOnFreePort();
  const saved = { ...process.env };
  Object.assign(process.env, API_ENV, {
    API_PORT: String(taken.address().port),
  });
  let closes = 0;
  let flushed = false;
  try {
    await run(
      'silent',
      async () => void (flushed = true),
      async () => ({
        operations: {
          stopAdmission: () => {
            void 0;
          },
          settled: async () => {
            void 0;
          },
        },
        close: async () => void (closes += 1),
      }),
    );
    assert.equal(process.exitCode, 1);
    assert.ok(closes >= 1);
    assert.ok(flushed);
  } finally {
    process.env = saved;
    process.exitCode = 0;
    taken.close();
  }
});

test('API-3 the ordinary entry has no admin routes whatever the environment says', async () => {
  const free = await listenOnFreePort();
  const { port } = free.address();
  await new Promise((resolve) => free.close(resolve));
  const child = spawn(
    process.execPath,
    [fileURLToPath(new URL('../dist/src/main.js', import.meta.url)), ...ARGV],
    {
      env: {
        ...API_ENV,
        API_PORT: String(port),
        NODE_ENV: 'production',
        ADMIN_DATABASE_URL: adminUrl,
        OTEL_SDK_DISABLED: 'true',
      },
      stdio: 'ignore',
    },
  );
  try {
    let response;
    for (let attempt = 0; attempt < 100 && !response; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      response = await fetch(`http://127.0.0.1:${port}/api/admin/me`).catch(
        () => undefined,
      );
    }
    assert.equal(response?.status, 404);
  } finally {
    child.kill();
  }
});
