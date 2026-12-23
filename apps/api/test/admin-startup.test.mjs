import assert from 'node:assert/strict';
import { Server } from 'node:net';
import { test } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import { openLocalAdmin } from '../dist/src/host/local-admin/local-admin.service.js';
import { run } from '../dist/src/host/api-host.service.js';
import { stubbedCheckout } from './fixtures/local-checkout.mjs';

const { ARGV, ENV, PROJECT, PROFILE, RIGHTS, files } = stubbedCheckout();

// How the two login checks of the admin package begin.
const ALLOWANCE_CHECK = 'user_schemas AS (';
const RUNTIME_CHECK = 'audit AS (';

/** Opens with a stand-in pool that answers the login check. */
async function open({
  argv = ARGV,
  env = ENV,
  cookiePrefix = PROJECT,
  rights = RIGHTS,
  runtimeProblems = [],
  readFiles = files,
} = {}) {
  const pool = { configs: [], closed: false, logs: [] };
  const openDatabase = (config) => {
    pool.configs.push(config);
    return {
      db: scriptedDatabase([
        {
          statement: ALLOWANCE_CHECK,
          answer: rights.map((line) => ({ line })),
        },
      ]).db,
      close: async () => void (pool.closed = true),
    };
  };
  const log = (message) => pool.logs.push(message);
  try {
    pool.admin = await openLocalAdmin(
      argv,
      {
        env,
        runtimeDb: scriptedDatabase([
          {
            statement: RUNTIME_CHECK,
            optional: runtimeProblems.length === 0,
            answer: runtimeProblems.map((problem) => ({ problem })),
          },
        ]).db,
        cookiePrefix,
        logger: { error: log, warn: log },
      },
      { files: readFiles, openDatabase },
    );
  } catch (error) {
    pool.error = error;
  }
  return pool;
}

test('API-67 a matching profile and login open one small dedicated pool', async () => {
  files.asked.length = 0;
  const pool = await open();
  assert.ifError(pool.error);
  assert.deepEqual(pool.configs, [
    {
      connectionString: ENV.ADMIN_DATABASE_URL,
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
  // What the profile must match is the profile reader's to check.
  assert.deepEqual(files.asked, [
    [
      PROFILE,
      {
        environment: PROJECT,
        cookiePrefix: PROJECT,
        runtimeDatabaseUrl: ENV.DATABASE_URL,
      },
    ],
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
    staging: { env: { ...ENV, OFFSCREEN_DEPLOYMENT: 'staging' } },
    'public address': { env: { ...ENV, API_HOST: '0.0.0.0' } },
    'no arguments': { argv: [] },
    'other project': { argv: ['--environment', other, ...ARGV.slice(2)] },
    'other profile': {
      argv: [...ARGV.slice(0, 2), '--profile', '/etc/hosts'],
    },
    'other admin URL': { env: { ...ENV, ADMIN_DATABASE_URL: undefined } },
  })) {
    const pool = await open(options);
    assert.ok(pool.error, name);
    assert.deepEqual(pool.configs, [], name);
    assert.ok(!pool.logs.join().includes('postgresql:'), name);
  }
  const refused = await open({
    readFiles: {
      ...files,
      readProfile: () => {
        throw new Error('.env.admin must have mode 0600');
      },
    },
  });
  assert.match(refused.error.message, /mode 0600/);
  assert.deepEqual(refused.logs, ['.env.admin must have mode 0600']);
  assert.deepEqual(refused.configs, []);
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

test('API-59 a startup that fails after the admin pool opened closes it', async (t) => {
  // The port is taken, as the listener reports it.
  t.mock.method(Server.prototype, 'listen', function listen() {
    queueMicrotask(() => this.emit('error', new Error('EADDRINUSE')));
    return this;
  });
  let closes = 0;
  let flushed = false;
  try {
    await run(
      { env: API_ENV, level: 'silent' },
      async () => void (flushed = true),
      {
        openLocalAdmin: async () => ({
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
      },
    );
    assert.equal(process.exitCode, 1);
    assert.ok(closes >= 1);
    assert.ok(flushed);
  } finally {
    process.exitCode = 0;
  }
});
