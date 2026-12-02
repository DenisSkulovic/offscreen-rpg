/**
 * PX-E1-10 T01: owned disposable host for the player-experience joint browser proof.
 * Execution is owner-only (OFFSCREEN_PX_E1_DISPOSABLE=1); this module only constructs.
 * One guarded fresh database, one embedded Lab API, one built Next, no worker/provider.
 */
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import type { IncomingMessage } from 'node:http';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { betterAuth } from 'better-auth';
import { testUtils } from 'better-auth/plugins';
import {
  createDatabase,
  readDatabaseConfig,
  type Database,
} from '@offscreen/db';
import { applyMigrations } from '@offscreen/db/migrate';
import { LocalDocumentStore } from '@offscreen/documents';
import {
  assertDestructiveSandboxProvisionAllowed,
  buildSandboxDatabaseUrl,
} from '@offscreen/lab-support';
import { createLabApp } from '@offscreen/api-lab/create-lab-app';
import { authOptions } from '@offscreen/api/auth';
import { requireCookie } from './require.js';

export const PX_API_PORT = 3001;
export const PX_WEB_PORT = 3100;
export const PX_WEB_ORIGIN = `http://127.0.0.1:${PX_WEB_PORT}`;
export const PX_API_ORIGIN = `http://127.0.0.1:${PX_API_PORT}`;
const FETCH_TIMEOUT = 10_000;
const FIXTURE_SECRET = 'integration-only-not-a-runtime-secret-1234';
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ------------------------------------------------------------ guarded v1 HTTP

export type V1Result = {
  status: number;
  marked: boolean;
  tag: string | null;
  json: unknown;
  text: string;
};

export async function v1(
  method: string,
  route: string,
  options: { cookie?: string; tag?: string; body?: unknown } = {},
): Promise<V1Result> {
  const headers: Record<string, string> = {
    connection: 'close',
    'x-offscreen-web-protocol': '1',
    origin: PX_WEB_ORIGIN,
  };
  if (options.cookie) headers['cookie'] = options.cookie;
  if (options.tag !== undefined) headers['x-offscreen-owner'] = options.tag;
  let body: string | undefined;
  if (options.body !== undefined) {
    body = JSON.stringify(options.body);
    headers['content-type'] = 'application/json';
  }
  const response = await fetch(`${PX_API_ORIGIN}${route}`, {
    method,
    headers,
    ...(body !== undefined ? { body } : {}),
    redirect: 'manual',
    signal: AbortSignal.timeout(FETCH_TIMEOUT),
  });
  const text = await response.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return {
    status: response.status,
    marked: response.headers.get('x-offscreen-web-protocol') === '1',
    tag: response.headers.get('x-offscreen-owner'),
    json,
    text,
  };
}

export async function bootstrapTag(cookie: string) {
  const first = await v1('GET', '/api/web/v1/me', { cookie });
  assert.equal(first.status, 200);
  assert.ok(first.marked && first.tag, 'bootstrap carries marker and tag');
  return first.tag as string;
}

// ------------------------------------------------------------ request observer

/** Path class for an API pathname; never keeps ids, query values or headers. */
export function classifyApiRequest(
  method: string,
  rawUrl: string,
): string | null {
  let url: URL;
  try {
    url = new URL(rawUrl, 'http://127.0.0.1');
  } catch {
    return 'unparseable';
  }
  const parts = url.pathname.split('/').filter(Boolean);
  if (parts[0] !== 'api') return null;
  let surface = 'legacy';
  let rest = parts.slice(1);
  if (rest[0] === 'web' && rest[1] === 'v1') {
    surface = 'v1';
    rest = rest.slice(2);
  }
  const head = rest[0];
  const write = method !== 'GET' && method !== 'HEAD';
  // Ordinary owner session renewal is authentication keepalive, not a story write.
  if (method === 'POST' && head === 'session' && rest[1] === 'refresh') {
    return `${surface}:session_renew`;
  }
  let cls: string;
  if (head === 'me' || head === 'auth' || head === 'session') {
    cls = 'background';
  } else if ((head === 'stories' || head === 'drafts') && rest.length === 1) {
    cls =
      method === 'GET'
        ? `list_${head}${url.searchParams.has('before') ? '_cursor' : '_initial'}`
        : 'unexpected';
  } else if (head === 'stories' && rest[1] === 'launch') {
    cls = 'launch';
  } else if (head === 'stories' && rest[1] === 'presets') {
    cls = 'launch';
  } else if (head === 'catalogue' || head === 'catalog') {
    cls = 'catalogue';
  } else if (
    (head === 'stories' || head === 'drafts') &&
    rest[1] !== undefined &&
    UUID_RE.test(rest[1])
  ) {
    cls = `detail_${head}`;
  } else {
    cls = 'unexpected';
  }
  return write ? `${surface}:write:${method}:${cls}` : `${surface}:${cls}`;
}

export type ServerObserver = {
  reset: () => void;
  snapshot: () => Record<string, number>;
  count: (predicate: (cls: string) => boolean) => number;
};

function createServerObserver() {
  let counts = new Map<string, number>();
  const observe = (req: IncomingMessage) => {
    const cls = classifyApiRequest(req.method ?? 'GET', req.url ?? '/');
    if (cls === null) return;
    counts.set(cls, (counts.get(cls) ?? 0) + 1);
  };
  const observer: ServerObserver = {
    reset: () => {
      counts = new Map();
    },
    snapshot: () => Object.fromEntries(counts),
    count: (predicate) =>
      [...counts].reduce((n, [k, v]) => (predicate(k) ? n + v : n), 0),
  };
  return { observe, observer };
}

// ------------------------------------------------------------ grant + fixtures

function entitlementProfile(revision: number) {
  return {
    schemaVersion: 1,
    id: 'wr07b-launch-entitlement.v1',
    revision,
    enabled: true,
    allowedRoutes: ['writer:launch'],
    defaultRoute: 'writer:launch',
    fundingModes: ['prepaid'],
    recovery: 'explicit-resume',
    limits: {
      maxInputTokensPerRequest: 8_000,
      maxSerializedBytesPerRequest: 65_536,
      maxGeneratedTokensPerRequest: 2_000,
      maxReasoningTokensPerRequest: 0,
      maxInputTokensPerOperation: 8_000,
      maxGeneratedTokensPerOperation: 2_000,
      maxModelRoundsPerOperation: 4,
      maxReadsPerOperation: 0,
      maxRetainedReadBytes: 0,
      maxMicrousdPerOperation: '250000',
      maxInFlightDispatches: 1,
      maxBackgroundJobsPerWindow: 0,
    },
    windows: [],
  };
}

async function seedLaunchGrant(database: Database, userId: string) {
  const client = database.db.$client;
  const accountId = randomUUID();
  const runRowId = randomUUID();
  const grantId = randomUUID();
  await client.query(
    `INSERT INTO storyteller_funding (id, limit_microusd, stopped, verified_at)
     VALUES ($1, 250000, false, now())`,
    [accountId],
  );
  await client.query(
    `INSERT INTO storyteller_run (id, account_id, limit_microusd, max_attempts, enabled)
     VALUES ($1, $2, 250000, 4, true)`,
    [runRowId, accountId],
  );
  await client.query(
    `INSERT INTO storyteller_current_owner_grant (
       id, revision, user_id, account_id, run_id, entitlement_profile, restrictions, enabled,
       revoked_at, no_expiry, expires_at, requested_route, requested_funding_mode, operator_id,
       approval_identity
     ) VALUES ($1, $2, $3, $4, $5, $6::jsonb, '[]'::jsonb, true, null, true, null, $7, 'prepaid', $8, $9)`,
    [
      grantId,
      1,
      userId,
      accountId,
      runRowId,
      JSON.stringify(entitlementProfile(1)),
      'writer:launch',
      'op-wr07b-t05',
      'approval-wr07b-t05',
    ],
  );
}

/** 149 inline list rows for `ownerId`; newest-first order is title index descending. */
async function seedInlineListRows(database: Database, ownerId: string) {
  const client = database.db.$client;
  const base = Date.UTC(2026, 0, 1);
  const titles: string[] = [];
  for (let i = 1; i <= 149; i++) {
    const storyId = randomUUID();
    const title = `PX fixture ${String(i).padStart(3, '0')}`;
    titles.push(title);
    await client.query(
      `INSERT INTO story (id, owner_id, source, revision, view_version, created_at)
       VALUES ($1, $2, 'scripted', 1, 1, $3)`,
      [storyId, ownerId, new Date(base + i * 60_000)],
    );
    await client.query(
      `INSERT INTO story_passage (id, story_id, sequence, content)
       VALUES ($1, $2, 1, $3::jsonb)`,
      [
        randomUUID(),
        storyId,
        JSON.stringify({
          version: 1,
          title,
          paragraphs: ['Provider-free fixture passage.'],
        }),
      ],
    );
  }
  return titles;
}

// ------------------------------------------------------------ host

export type PxHost = {
  database: Database;
  runId: string;
  storage: LocalDocumentStore;
  observer: ServerObserver;
  a: { id: string; cookie: string; tag: string };
  b: { id: string; cookie: string; tag: string };
  seedLaunchGrantForB: () => Promise<void>;
  seedInlineListRowsForA: () => Promise<string[]>;
};

async function portFree(port: number) {
  await new Promise<void>((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', () => reject(new Error(`port ${port} not free`)));
    probe.listen(port, '127.0.0.1', () => probe.close(() => resolve()));
  });
}

const ENV_ALLOWLIST = [
  'PATH',
  'HOME',
  'USER',
  'LOGNAME',
  'LANG',
  'LC_ALL',
  'TZ',
  'TMPDIR',
  'TMP',
  'TEMP',
] as const;

const READY_PROBE_TIMEOUT = 2_000;
const READY_DEADLINE = 30_000;
const CHILD_EXIT_TIMEOUT = 10_000;

type ChildState = {
  child: ChildProcess;
  /** Resolves when exit or spawn error is acknowledged. */
  settled: Promise<void>;
  done: () => boolean;
  failure: () => Error | undefined;
};

function spawnOwnedChild(
  command: string,
  args: string[],
  options: Parameters<typeof spawn>[2],
): ChildState {
  const child = spawn(command, args, options);
  let finished = false;
  let failure: Error | undefined;
  const settled = new Promise<void>((resolve) => {
    child.once('error', () => {
      // No credentials or paths in the diagnostic.
      failure = new Error('Web server process error (spawn or signal)');
      // A spawn failure never produces an exit event.
      if (child.pid === undefined) {
        finished = true;
        resolve();
      }
    });
    child.once('exit', () => {
      finished = true;
      resolve();
    });
  });
  return { child, settled, done: () => finished, failure: () => failure };
}

async function waitSettled(state: ChildState, ms: number) {
  await Promise.race([state.settled, delay(ms)]);
  return state.done();
}

/** Stop only the exact owned child; success means acknowledged exit. */
async function stopOwnedChild(state: ChildState) {
  if (state.done()) return;
  state.child.kill('SIGTERM');
  if (await waitSettled(state, CHILD_EXIT_TIMEOUT)) return;
  state.child.kill('SIGKILL');
  if (await waitSettled(state, CHILD_EXIT_TIMEOUT)) return;
  throw new Error('Owned Web server exit was not acknowledged after SIGKILL');
}

async function awaitWebReady(state: ChildState) {
  const deadline = Date.now() + READY_DEADLINE;
  while (Date.now() < deadline) {
    if (state.done()) {
      throw (
        state.failure() ??
        new Error('Web server exited during readiness (no output captured)')
      );
    }
    try {
      const response = await fetch(`${PX_WEB_ORIGIN}/sign-in`, {
        redirect: 'manual',
        signal: AbortSignal.timeout(READY_PROBE_TIMEOUT),
      });
      await response.body?.cancel().catch(() => {});
      if (response.ok) return;
    } catch {
      /* starting or probe timed out */
    }
    await delay(200);
  }
  throw new Error('Web server not ready within bounded readiness window');
}

const PX_ADMIN_URL =
  'postgresql://offscreen:local-development-only@127.0.0.1:5432/postgres';
const OWNED_DATABASE_NAME = /^offscreen_chamber_run_[0-9a-f]{32}$/;

export type PxAdminClient = {
  query(
    sql: string,
    params?: unknown[],
  ): Promise<{ rows: Array<Record<string, unknown>> }>;
  close(): Promise<void>;
};

export type PxClosures = {
  admin: boolean;
  app: boolean;
  database: boolean;
  child: boolean;
};

export async function openPxAdmin(): Promise<PxAdminClient> {
  const admin = createDatabase(
    readDatabaseConfig({ DATABASE_URL: PX_ADMIN_URL }),
    () => {},
  );
  return {
    query: (sql, params) => admin.db.$client.query(sql, params),
    close: () => admin.close(),
  };
}

/**
 * Fail-closed disposal of an owned PX database. Drops only with an ordinary
 * DROP DATABASE (never FORCE, never backend termination), and only when
 * every owned closure is confirmed and no connection to the database
 * remains. Otherwise the database is RETAINED and an error names the runId.
 */
export async function cleanupOwnedDatabase(input: {
  runId: string;
  databaseName: string;
  created: boolean;
  closures: PxClosures;
  openAdmin?: () => Promise<PxAdminClient>;
  /** Bounded wait for closed sockets to leave pg_stat_activity (default 10s). */
  settleMs?: number;
}): Promise<void> {
  const { runId, databaseName, created, closures } = input;
  if (!created) return;
  const retained = (reason: string) =>
    new Error(
      `PX database RETAINED; unresolved custody (runId ${runId}): ${reason}; ` +
        'owner must verify no users remain and drop that exact database',
    );
  if (!OWNED_DATABASE_NAME.test(databaseName)) {
    throw retained('database identity failed guard validation');
  }
  const closureText =
    `admin=${closures.admin}, app=${closures.app}, ` +
    `database=${closures.database}, child=${closures.child}`;
  if (!(
    closures.admin &&
    closures.app &&
    closures.database &&
    closures.child
  )) {
    throw retained(`owned closure unconfirmed (${closureText})`);
  }
  let admin: PxAdminClient;
  try {
    admin = await (input.openAdmin ?? openPxAdmin)();
  } catch (error) {
    throw new AggregateError(
      [error],
      `PX database RETAINED; unresolved custody (runId ${runId}): ` +
        'admin connection failed',
    );
  }
  let failure: Error | undefined;
  try {
    // Closed sockets can take a moment to leave pg_stat_activity. Wait (bounded);
    // never terminate a backend.
    const settleDeadline = Date.now() + (input.settleMs ?? 10_000);
    let remaining: number;
    for (;;) {
      const result = await admin.query(
        'SELECT count(*) AS count FROM pg_stat_activity ' +
          'WHERE datname = $1 AND pid <> pg_backend_pid()',
        [databaseName],
      );
      remaining = Number(result.rows[0]?.['count']);
      if (remaining === 0 || !Number.isInteger(remaining)) break;
      if (Date.now() >= settleDeadline) break;
      await delay(250);
    }
    if (!Number.isInteger(remaining) || remaining !== 0) {
      failure = retained(`connections remain or unverifiable (${remaining})`);
    } else {
      try {
        await admin.query(`DROP DATABASE ${databaseName}`);
      } catch (error) {
        failure = new AggregateError(
          [error],
          `PX database RETAINED; unresolved custody (runId ${runId}): ` +
            'ordinary DROP failed',
        );
      }
    }
  } catch (error) {
    failure = new AggregateError(
      [error],
      `PX database RETAINED; unresolved custody (runId ${runId}): ` +
        'connection check failed',
    );
  } finally {
    try {
      await admin.close();
    } catch (error) {
      failure = new AggregateError(
        failure ? [failure, error] : [error],
        `PX cleanup admin close failed (runId ${runId})`,
      );
    }
  }
  if (failure) throw failure;
}

export async function withPxHost(
  run: (host: PxHost) => Promise<void>,
): Promise<void> {
  assert.equal(
    process.env['OFFSCREEN_PX_E1_DISPOSABLE'],
    '1',
    'OFFSCREEN_PX_E1_DISPOSABLE=1 is required',
  );
  const runId = randomUUID();
  const connectionString = buildSandboxDatabaseUrl({ runId });
  const target = assertDestructiveSandboxProvisionAllowed({
    connectionString,
    runId,
    confirmDisposableProvision: true,
  });
  await portFree(PX_API_PORT);
  await portFree(PX_WEB_PORT);

  // Custody state. `created` is set only after acknowledged CREATE.
  let created = false;
  // Closure of every owned DB user must be confirmed before destroy.
  let adminClosed = true;
  let appClosed = true;
  let databaseClosed = true;
  let childStopped = true;
  let database: Database | undefined;
  let tempRoot: string | undefined;
  let app: Awaited<ReturnType<typeof createLabApp>> | undefined;
  let web: ChildState | undefined;
  let detach: (() => void) | undefined;
  let primary: unknown;
  let failed = false;
  try {
    // Admin connection recipe from sandbox-postgres.ts; identifier validated by the guard.
    const admin = createDatabase(
      readDatabaseConfig({ DATABASE_URL: PX_ADMIN_URL }),
      () => {},
    );
    adminClosed = false;
    try {
      const existing = await admin.db.$client.query(
        'SELECT 1 FROM pg_database WHERE datname = $1',
        [target.databaseName],
      );
      if (existing.rows.length > 0) {
        throw new Error(`PX database already exists (runId ${runId})`);
      }
      try {
        await admin.db.$client.query(`CREATE DATABASE ${target.databaseName}`);
      } catch {
        throw new Error(
          `PX database creation unacknowledged; custody unresolved (runId ${runId})`,
        );
      }
      created = true;
    } finally {
      await admin.close();
      adminClosed = true;
    }

    const config = readDatabaseConfig({ DATABASE_URL: connectionString });
    await applyMigrations(
      config,
      fileURLToPath(
        new URL('../../../../../packages/foundation/db/migrations', import.meta.url),
      ),
    );
    databaseClosed = false;
    database = createDatabase(config, () => {});
    tempRoot = await mkdtemp(join(tmpdir(), 'px-e1-'));
    const storage = new LocalDocumentStore(tempRoot);

    const utilities = testUtils();
    const strictUtilities = {
      ...utilities,
      init(context: Parameters<typeof utilities.init>[0]) {
        const result = utilities.init(context);
        return { ...result, options: result.options ?? {} };
      },
    };
    const auth = betterAuth({
      ...authOptions(database, {
        origin: PX_WEB_ORIGIN,
        secret: FIXTURE_SECRET,
        githubClientId: 'test-client',
        githubClientSecret: 'test-secret',
      }),
      plugins: [strictUtilities],
    });
    // The app may open its own pools from databaseConfig; until it is
    // returned and closed, its closure is unconfirmed.
    appClosed = false;
    app = await createLabApp(database, auth, PX_WEB_ORIGIN, {
      databaseConfig: config,
      documentStore: storage,
      storyAuthority: { mode: 'embedded' },
      webOwnerHmacSecret: FIXTURE_SECRET,
      terminalPairingHmacSecret: FIXTURE_SECRET,
    });
    const helpers = (await auth.$context).test;
    const userA = await helpers.saveUser(
      helpers.createUser({ name: 'PX Reader A' }),
    );
    const userB = await helpers.saveUser(
      helpers.createUser({ name: 'PX Reader B' }),
    );

    const { observe, observer } = createServerObserver();
    const server = app.getHttpServer();
    server.prependListener('request', observe);
    detach = () => server.removeListener('request', observe);

    await app.listen(PX_API_PORT, '127.0.0.1');
    const env: Record<string, string> = {
      OFFSCREEN_WEB_PROFILE: 'local-compat',
      NODE_ENV: 'production',
      NEXT_TELEMETRY_DISABLED: '1',
    };
    for (const key of ENV_ALLOWLIST) {
      const value = process.env[key];
      if (value !== undefined) env[key] = value;
    }
    childStopped = false;
    web = spawnOwnedChild(
      process.execPath,
      [
        'node_modules/next/dist/bin/next',
        'start',
        '--hostname',
        '127.0.0.1',
        '--port',
        String(PX_WEB_PORT),
      ],
      {
        cwd: fileURLToPath(new URL('../../../../../apps/web', import.meta.url)),
        env,
        stdio: 'ignore',
        windowsHide: true,
      },
    );
    await awaitWebReady(web);

    const cookieA = requireCookie(
      (await helpers.login({ userId: userA.id })).headers,
    );
    const cookieB = requireCookie(
      (await helpers.login({ userId: userB.id })).headers,
    );
    const db = database;
    await run({
      database: db,
      runId,
      storage,
      observer,
      a: { id: userA.id, cookie: cookieA, tag: await bootstrapTag(cookieA) },
      b: { id: userB.id, cookie: cookieB, tag: await bootstrapTag(cookieB) },
      seedLaunchGrantForB: () => seedLaunchGrant(db, userB.id),
      seedInlineListRowsForA: () => seedInlineListRows(db, userA.id),
    });
  } catch (error) {
    failed = true;
    primary = error;
  }

  // Cleanup: every closure is attempted independently; failures aggregate.
  const cleanupFailures: unknown[] = [];
  const attempt = async (step: () => void | Promise<void>) => {
    try {
      await step();
    } catch (error) {
      cleanupFailures.push(error);
    }
  };
  const owned = { database, app, web, tempRoot };
  await attempt(() => detach?.());
  await attempt(async () => {
    if (owned.web) {
      await stopOwnedChild(owned.web);
      childStopped = true;
    }
  });
  await attempt(async () => {
    // Confirmed only when a handle existed and close() resolved; a failed
    // construction may have opened pools, so it stays unconfirmed.
    if (owned.app) {
      await owned.app.close();
      appClosed = true;
    }
  });
  await attempt(async () => {
    if (owned.database) {
      await owned.database.close();
      databaseClosed = true;
    }
  });
  await attempt(async () => {
    if (owned.tempRoot) {
      await rm(owned.tempRoot, { recursive: true, force: true });
    }
  });
  if (created) {
    await attempt(() =>
      cleanupOwnedDatabase({
        runId,
        databaseName: target.databaseName,
        created,
        closures: {
          admin: adminClosed,
          app: appClosed,
          database: databaseClosed,
          child: childStopped,
        },
      }),
    );
  }

  if (failed && cleanupFailures.length > 0) {
    throw new AggregateError(
      [primary, ...cleanupFailures],
      `PX host failed and cleanup also failed (runId ${runId})`,
    );
  }
  if (failed) throw primary;
  if (cleanupFailures.length > 0) {
    throw new AggregateError(
      cleanupFailures,
      `PX host cleanup failed (runId ${runId})`,
    );
  }
}
