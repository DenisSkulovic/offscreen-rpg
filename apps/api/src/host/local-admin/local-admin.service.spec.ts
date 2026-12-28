// The staff startup over a checkout whose files are answered here instead of read.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'vitest';
import { expectedAllowanceRights } from '@offscreen/admin';
import { createDatabase, type Database } from '@offscreen/db';
import { scriptedDatabase } from '@offscreen/db/testing';
import type { Logger } from '@offscreen/observability';
import { recordPoolLimits } from '../../../test/fixtures/host-pool-metrics.js';
import { stub } from '../../../test/fixtures/stub.js';
import { LocalAdminService } from './local-admin.service.js';

type Files = NonNullable<ConstructorParameters<typeof LocalAdminService>[0]>;
type Environment = Record<string, string | undefined>;

const CHECKOUT = '/checkout';
const PROJECT = `offscreen-${createHash('sha256').update(CHECKOUT).digest('hex').slice(0, 16)}`;
const PROFILE = `${CHECKOUT}/.env.admin`;
const ADMIN_URL = `postgresql://game_admin_allowance:${'a'.repeat(43)}@127.0.0.1:5432/game`;
const GRANTS = `GRANT CONNECT ON DATABASE game TO game_admin_allowance;
GRANT USAGE ON SCHEMA public TO game_admin_allowance;
GRANT SELECT (id, user_id) ON usage_account TO game_admin_allowance;
GRANT UPDATE (version) ON usage_limit TO game_admin_allowance;
`;
const ARGV = ['--environment', PROJECT, '--profile', PROFILE];
const ENV: Environment = {
  NODE_ENV: 'development',
  DATABASE_URL: 'postgresql://game_runtime:x@127.0.0.1:5432/game',
  ADMIN_DATABASE_URL: ADMIN_URL,
};
/** What PostgreSQL reports for a login that holds exactly the grants. */
const RIGHTS = expectedAllowanceRights(GRANTS);

// How the two login checks of the admin package begin.
const ALLOWANCE_CHECK = 'user_schemas AS (';
const RUNTIME_CHECK = 'audit AS (';

const PROFILE_ANSWER = {
  environment: PROJECT,
  userId: 'user-1',
  designationId: '11111111-1111-4111-8111-111111111111',
  expiresAt: '2999-01-01T00:00:00.000Z',
  databaseUrl: ADMIN_URL,
  grants: [] as ReturnType<Files['readProfile']>['grants'],
};

/** `readProfile` answers the accepted profile unless a case says otherwise. */
function checkoutFiles(profile: Partial<typeof PROFILE_ANSWER> = {}) {
  const asked: unknown[][] = [];
  const read: string[] = [];
  const files: Files = {
    checkout: CHECKOUT,
    realPath: () => CHECKOUT,
    readProfile: (...args) => {
      asked.push(args);
      return { ...PROFILE_ANSWER, ...profile };
    },
    readGrants: (path) => {
      read.push(path);
      return GRANTS;
    },
  };
  return { files, asked, read };
}

function recordingLogger() {
  const logs: unknown[] = [];
  const record = (message: unknown) => void logs.push(message);
  return { logs, logger: stub<Logger>({ error: record, warn: record }) };
}

/** Opens with a stand-in pool that answers the login check. */
async function open({
  argv = ARGV,
  env = ENV,
  rights = RIGHTS,
  runtimeProblems = [] as string[],
  files = checkoutFiles().files,
  allowanceFailure = undefined as Error | undefined,
} = {}) {
  const configs: unknown[] = [];
  const state = {
    closed: false,
    onError: (_error: Error): void => undefined,
  };
  const openDatabase: typeof createDatabase = (config, onError) => {
    configs.push(config);
    state.onError = onError;
    return stub<Database>({
      db: scriptedDatabase([
        {
          statement: ALLOWANCE_CHECK,
          answer: allowanceFailure ?? rights.map((line) => ({ line })),
        },
      ]).db,
      close: () => {
        state.closed = true;
        return Promise.resolve();
      },
    });
  };
  const { logs, logger } = recordingLogger();
  const pool = { configs, logs, state };
  try {
    const admin = await new LocalAdminService(files, openDatabase).open(argv, {
      env,
      runtimeDb: scriptedDatabase([
        {
          statement: RUNTIME_CHECK,
          optional: runtimeProblems.length === 0,
          answer: runtimeProblems.map((problem) => ({ problem })),
        },
      ]).db,
      cookiePrefix: PROJECT,
      logger,
    });
    return { ...pool, admin, error: undefined };
  } catch (error) {
    assert.ok(error instanceof Error);
    return { ...pool, admin: undefined, error };
  }
}

test('API-67 a matching profile and login open one small dedicated pool', async () => {
  const { files, asked, read } = checkoutFiles();
  const pool = await open({ files });
  assert.ifError(pool.error);
  assert.deepEqual(pool.configs, [
    {
      connectionString: ENV.ADMIN_DATABASE_URL,
      max: 2,
      connectionTimeoutMillis: 2000,
      statement_timeout: 5000,
      idle_in_transaction_session_timeout: 5000,
      options: '-c transaction_timeout=60000',
      query_timeout: 6000,
      idleTimeoutMillis: 30000,
      maxLifetimeSeconds: 1800,
      application_name: 'api-admin',
    },
  ]);
  // What the profile must match is the profile reader's to check.
  assert.deepEqual(asked, [
    [
      PROFILE,
      {
        environment: PROJECT,
        cookiePrefix: PROJECT,
        runtimeDatabaseUrl: ENV.DATABASE_URL,
      },
    ],
  ]);
  assert.deepEqual(read, [
    `${CHECKOUT}/infra/development/admin-allowance-grants.sql`,
  ]);
  assert.deepEqual(pool.logs, []);
  assert.equal(pool.state.closed, false);
  pool.state.onError(new Error('SECRET-CANARY'));
  assert.deepEqual(pool.logs, [
    'admin database connection error outside a request',
  ]);
  await pool.admin.close();
  assert.equal(pool.state.closed, true);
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
    files: {
      ...checkoutFiles().files,
      readProfile: () => {
        throw new Error('.env.admin must have mode 0600');
      },
    },
  });
  assert.match(refused.error?.message ?? '', /mode 0600/);
  assert.deepEqual(refused.logs, ['.env.admin must have mode 0600']);
  assert.deepEqual(refused.configs, []);
});

test('API-3 API-67 the development-poc deployment is local development too', async () => {
  const pool = await open({
    env: { ...ENV, OFFSCREEN_DEPLOYMENT: 'development-poc' },
  });
  assert.ifError(pool.error);
});

test('DEV-20 expired grants only warn, naming the command that renews them', async () => {
  const { files } = checkoutFiles({ expiresAt: '2000-01-01T00:00:00.000Z' });
  const pool = await open({ files });
  assert.ifError(pool.error);
  assert.deepEqual(pool.logs, [
    'local admin: the grants have expired; renew with `pnpm dev:admin setup <email>` and restart',
  ]);
});

test('API-67 an ordinary login that is not as expected stops startup before the admin pool', async () => {
  const pool = await open({
    runtimeProblems: ['public.usage_admin_action can be written'],
  });
  assert.match(
    pool.error?.message ?? '',
    /API database login is not as expected/,
  );
  assert.deepEqual(pool.configs, []);
});

test('API-67 AD-72 a login that cannot be checked is refused and closed, without the driver message', async () => {
  // As db throws it: the failed query, over NO_CONNECTION, over the server's refusal.
  const refusal = Object.assign(new Error('SECRET-CANARY'), { code: '28P01' });
  const failure = new Error('Failed query', {
    cause: Object.assign(
      new Error('no database connection', { cause: refusal }),
      { code: 'NO_CONNECTION' },
    ),
  });
  const pool = await open({ allowanceFailure: failure });
  assert.match(
    pool.error?.message ?? '',
    /^local admin: could not check a database login \(28P01\)$/,
  );
  assert.ok(!pool.logs.join().includes('SECRET'));
  assert.equal(pool.state.closed, true);
});

test('DEV-20 a login with other rights is refused naming the command that applies them', async () => {
  const pool = await open({ rights: RIGHTS.slice(1) });
  assert.match(pool.error?.message ?? '', /pnpm dev:admin setup <email>/);
});

test('API-67 a login that can do less or more than the grant file is refused and closed', async () => {
  const extra = 'column public.usage_admin_action.incident_id INSERT';
  for (const [name, rights] of Object.entries({
    missing: RIGHTS.slice(1),
    extra: [...RIGHTS, extra],
    membership: [...RIGHTS, 'role membership'],
  })) {
    const pool = await open({ rights });
    assert.match(pool.error?.message ?? '', /not as expected/, name);
    assert.equal(pool.state.closed, true, name);
  }
});

/** The real startup check, over a real pool whose login check is answered here. */
const openAdmin = (rights: readonly string[]) =>
  new LocalAdminService(checkoutFiles().files, (config, onError) => {
    const database = createDatabase(config, onError);
    Object.assign(database.db, {
      execute: () =>
        Promise.resolve({ rows: rights.map((line) => ({ line })) }),
    });
    return database;
  }).open(ARGV, {
    env: ENV,
    runtimeDb: scriptedDatabase([{ statement: RUNTIME_CHECK }]).db,
    cookiePrefix: PROJECT,
    logger: recordingLogger().logger,
  });

test('API-53 the Admin pool is reported once its login is accepted, until it closes', async () => {
  const collect = recordPoolLimits();
  assert.deepEqual(await collect(), [], 'no Admin, no series');
  await assert.rejects(openAdmin([]));
  assert.deepEqual(await collect(), [], 'a refused login is not a pool');
  const admin = await openAdmin(RIGHTS);
  assert.deepEqual(await collect(), [['admin', 2]]);
  await admin.close();
  assert.deepEqual(await collect(), []);
});

test('AD-31 a failed audit logs its step and code, never the statement', async () => {
  const failure = Object.assign(new Error('permission denied'), {
    code: '42501',
  });
  const { files } = checkoutFiles({
    grants: [
      {
        designationId: PROFILE_ANSWER.designationId,
        actorUserId: 'user-1',
        action: 'control.enter',
        resourceUserId: null,
        environment: PROJECT,
        purpose: 'local-development-administration',
        expiresAt: PROFILE_ANSWER.expiresAt,
      },
    ],
  });
  const { logs, logger } = recordingLogger();
  const admin = await new LocalAdminService(files, () =>
    stub<Database>({
      db: scriptedDatabase([
        {
          statement: ALLOWANCE_CHECK,
          answer: RIGHTS.map((line) => ({ line })),
        },
      ]).db,
      close: () => Promise.resolve(),
    }),
  ).open(ARGV, {
    env: ENV,
    runtimeDb: scriptedDatabase([
      { statement: RUNTIME_CHECK, optional: true, answer: [] },
      { statement: 'insert into "admin"."access_audit"', answer: failure },
    ]).db,
    cookiePrefix: PROJECT,
    logger,
  });
  const answer = await admin.operations.listAccounts({
    actorId: 'user-1',
    recheckSession: () => Promise.resolve('current'),
  });
  assert.deepEqual(answer, { ok: false, code: 'unavailable' });
  assert.deepEqual(logs, ['local admin: audit failed (42501)']);
});
