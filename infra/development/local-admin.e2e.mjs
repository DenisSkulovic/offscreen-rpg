// Local Admin end to end: the real launcher actions, this checkout's own Compose services, real
// AuthN sessions, both API entries and a browser. No provider calls.
//
// Some tests stop a request part way by locking a table from here, change something (the session,
// the clock, the process), then unlock. Usage gives up on a lock after 1 s, so those steps are short.
//
//   pnpm exec turbo run build --filter=@offscreen/api... --filter=@offscreen/web^...
//   pnpm test:admin:e2e
//
// Run it only in a checkout that was never configured (a fresh worktree): it creates the
// configuration and services, and removes both afterwards. It refuses anything that already exists.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import {
  existsSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import tls from 'node:tls';
import { fileURLToPath } from 'node:url';
import { emit, projectName, readRole } from './config.mjs';
import { RUNTIME_DIR } from './host-identity.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url)).replace(
  /\/$/,
  '',
);
const at = (path) => join(root, path);
const load = (workspace) => createRequire(at(`${workspace}/package.json`));
const { Client } = load('packages/foundation/db')('pg');

const project = projectName(root);
const EMAIL = 'operator@example.invalid';
const NAME = 'Local Operator';
const PLACEHOLDER_MODELS_KEY = 'e2e-not-a-real-key';

/** Everything a configured checkout has that a fresh one does not. */
const configurationFiles = () =>
  readdirSync(root).filter(
    (name) =>
      (name.startsWith('.env') && name !== '.env.example') ||
      name === RUNTIME_DIR,
  );

let created = false;
let context;
let apiPort;
let apiEnv;
let webEnv;
let userId;
let sessionId;
let cookie;
let ownerTag;
let api;
let web;

const dev = (...args) =>
  execFileSync('bash', [at('scripts/dev.sh'), ...args], {
    cwd: root,
    stdio: 'pipe',
    encoding: 'utf8',
  });

const docker = (...args) =>
  execFileSync('docker', ['--context', context, ...args], {
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe'],
  });

const compose = (...args) =>
  docker(
    ...['compose', '--project-name', project, '--project-directory', root],
    ...['--env-file', at('.env.compose'), '-f', at('compose.yaml')],
    ...args,
  );

const asSuperuser = (sql) =>
  compose(
    ...['exec', '-T', 'postgres', 'psql', '-X', '-q', '-t', '-A'],
    ...['--set=ON_ERROR_STOP=1', '-U', 'postgres', '-d', 'game', '-c', sql],
  );

async function query(connectionString, text, values) {
  const client = new Client({ connectionString });
  await client.connect();
  try {
    return (await client.query(text, values)).rows;
  } finally {
    await client.end();
  }
}

const emitted = (role) =>
  Object.fromEntries(
    emit(root, role)
      .split('\0')
      .filter((entry) => entry.includes('='))
      .map((entry) => {
        const split = entry.indexOf('=');
        return [entry.slice(0, split), entry.slice(split + 1)];
      }),
  );

async function freePort() {
  const server = createServer();
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const { port } = server.address();
  await new Promise((done) => server.close(done));
  return String(port);
}

function start(action) {
  const child = spawn('bash', [at('scripts/dev.sh'), action], {
    cwd: root,
    stdio: ['ignore', 'pipe', 'pipe'],
    // Its own process group, so stopping it also stops what it started.
    detached: true,
  });
  const started = { child, log: '' };
  child.stdout.on('data', (chunk) => (started.log += chunk));
  child.stderr.on('data', (chunk) => (started.log += chunk));
  started.exited = new Promise((done) => child.once('exit', done));
  return started;
}

async function stop(running) {
  if (!running) return;
  const { exitCode, signalCode } = running.child;
  if (exitCode !== null || signalCode !== null) return;
  process.kill(-running.child.pid, 'SIGTERM');
  await running.exited;
}

async function waitForHttp(url, running) {
  for (let attempt = 0; attempt < 600; attempt += 1) {
    assert.equal(running.child.exitCode, null, running.log.slice(-2000));
    try {
      return await fetch(url);
    } catch {
      await sleep(200);
    }
  }
  throw new Error(`nothing answered at ${url}: ${running.log.slice(-2000)}`);
}

/** The launcher picks the ordinary or the Admin entry from whether `.env.admin` exists. */
async function startApi() {
  await stop(api);
  api = start('api-start');
  await waitForHttp(`https://127.0.0.1:${apiPort}/api/admin/me`, api);
}

async function call(path, { method = 'GET', body, headers = {} } = {}) {
  const response = await fetch(
    `https://127.0.0.1:${apiPort}/api/admin${path}`,
    {
      method,
      headers: {
        cookie,
        'x-offscreen-owner': ownerTag,
        origin: apiEnv.APP_ORIGIN,
        ...(body && { 'content-type': 'application/json' }),
        ...headers,
      },
      body: body && JSON.stringify(body),
    },
  );
  return { status: response.status, body: await response.json() };
}

/** The lane of the last figures read; a change names it, as the browser does. */
let readLane;

async function usage() {
  const { body } = await call(`/accounts/${userId}/usage`);
  readLane = body.laneId;
  return body;
}

const setAllowance = (
  accountId,
  commandId,
  expectedRevision,
  limitMicrousd,
  headers,
) =>
  call(`/accounts/${userId}/usage/allowance/${commandId}`, {
    method: 'PUT',
    headers,
    body: {
      laneId: readLane,
      accountId,
      expectedRevision,
      limitMicrousd,
      reason: 'e2e',
    },
  });

/** The account's current allowance as a change that raises it by one step. */
async function nextChange(limitMicrousd) {
  const { accountId, allowance } = await usage();
  return [accountId, randomUUID(), allowance.revision, limitMicrousd];
}

async function createUser(email, name) {
  const id = `e2e${randomBytes(8).toString('hex')}`;
  await query(
    apiEnv.DATABASE_URL,
    `insert into "user" (id, name, email, email_verified, created_at, updated_at)
     values ($1, $2, $3, true, now(), now())`,
    [id, name, email],
  );
  return id;
}

/** A real AuthN session row and the headers a browser holding it would send. */
async function signIn(id) {
  const sessionId = randomUUID();
  const token = randomBytes(24).toString('hex');
  await query(
    apiEnv.DATABASE_URL,
    `insert into session (id, token, user_id, expires_at, created_at, updated_at)
     values ($1, $2, $3, now() + interval '1 day', now(), now())`,
    [sessionId, token, id],
  );
  const signature = createHmac('sha256', apiEnv.BETTER_AUTH_SECRET)
    .update(token)
    .digest('base64');
  const authn = load('packages/platform/authn')('./dist/src/owner-tag.js');
  const headers = {
    cookie: `${apiEnv.BETTER_AUTH_COOKIE_PREFIX}.session_token=${encodeURIComponent(`${token}.${signature}`)}`,
    'x-offscreen-owner': authn.deriveOwnerTag(
      authn.deriveOwnerTagKey(apiEnv.BETTER_AUTH_SECRET),
      id,
      sessionId,
    ),
  };
  return { sessionId, headers };
}

const endSession = ({ sessionId }) =>
  query(apiEnv.DATABASE_URL, 'delete from session where id = $1', [sessionId]);

/**
 * Locks one table so the next write to it waits (`access exclusive` makes reads wait too).
 * `waiting(n)` resolves once n database sessions are stuck behind this lock.
 */
async function holdTable(table, mode = 'exclusive') {
  // The bootstrap superuser: the migrate login allows only two connections.
  const superuser = new URL(readRole(root, 'migrate').DATABASE_URL);
  superuser.username = 'postgres';
  superuser.password = readRole(root, 'postgres').POSTGRES_PASSWORD;
  const client = new Client({ connectionString: superuser.href });
  await client.connect();
  await client.query('begin');
  await client.query(`lock table ${table} in ${mode} mode`);
  return {
    async waiting(count) {
      for (let attempt = 0; attempt < 400; attempt += 1) {
        const { rows } = await client.query(
          `select count(*)::int as n from pg_locks
           where relation = $1::regclass and not granted`,
          [table],
        );
        if (rows[0].n >= count) return;
        await sleep(5);
      }
      throw new Error(`nothing waited for ${table}`);
    },
    async release() {
      await client.query('commit');
      await client.end();
    },
  };
}

/** A signed-up user with a session, one lane, their Usage account and a platform policy. */
async function createUserAndUsageAccount() {
  userId = await createUser(EMAIL, NAME);
  const session = await signIn(userId);
  sessionId = session.sessionId;
  cookie = session.headers.cookie;
  ownerTag = session.headers['x-offscreen-owner'];

  const { executeAdminCommand } = load('packages/commerce/usage')(
    './dist/src/admin.js',
  );
  const { createDatabase, readDatabaseConfig } = load('packages/foundation/db')(
    './dist/src/index.js',
  );
  const migrator = createDatabase(
    readDatabaseConfig({
      DATABASE_URL: readRole(root, 'migrate').DATABASE_URL,
      DB_POOL_MAX: '1',
    }),
    () => {
      void 0;
    },
  );
  const laneId = randomUUID();
  const run = async (command) => {
    const result = await executeAdminCommand(
      migrator.db,
      { authorize: async () => ({ ok: true }) },
      {
        operatorId: 'e2e',
        reason: 'e2e',
        evidenceDigest: 'a'.repeat(64),
        commandId: randomUUID(),
        ...command,
      },
    );
    assert.equal(result.status, 'applied', JSON.stringify(result));
  };
  try {
    await run({
      kind: 'create_lane',
      commandId: laneId,
      issuer: 'e2e',
      billingNamespace: 'e2e',
    });
    await run({
      kind: 'create_account',
      laneId,
      accountKey: 'e2e',
      ownerUserId: userId,
    });
    await run({
      kind: 'publish_policy',
      laneId,
      scopeKind: 'platform',
      scopeKey: 'platform',
      expectedRevision: '0',
      rules: [
        {
          key: 'p-life',
          limitMicrousd: '5000000',
          window: { kind: 'lifetime' },
        },
        {
          key: 'p-day',
          limitMicrousd: '5000000',
          window: { kind: 'local_day', zone: 'Europe/Vilnius' },
        },
      ],
    });
  } finally {
    await migrator.close();
  }
}

/** Containers, volumes and networks of this checkout's project; there were none before. */
function removeOwnComposeResources() {
  const mine = ['--filter', `label=com.docker.compose.project=${project}`];
  for (const [list, remove] of [
    [
      ['ps', '-a', '-q'],
      ['rm', '--force', '--volumes'],
    ],
    [
      ['volume', 'ls', '-q'],
      ['volume', 'rm'],
    ],
    [
      ['network', 'ls', '-q'],
      ['network', 'rm'],
    ],
  ]) {
    const ids = docker(...list, ...mine)
      .split('\n')
      .filter(Boolean);
    if (ids.length > 0) docker(...remove, ...ids);
  }
}

before(async () => {
  assert.deepEqual(
    configurationFiles(),
    [],
    'this checkout is already configured',
  );
  context = execFileSync('docker', ['context', 'show'], {
    encoding: 'utf8',
  }).trim();
  const label = `label=com.docker.compose.project=${project}`;
  assert.equal(docker('ps', '-a', '-q', '--filter', label), '');
  assert.equal(docker('volume', 'ls', '-q', '--filter', label), '');
  created = true;

  const webPort = await freePort();
  apiPort = await freePort();
  dev('setup', context, webPort, apiPort, await freePort());
  // The API needs OAuth values to start; nothing here signs in through GitHub.
  const apiFile = at('.env.api');
  writeFileSync(
    apiFile,
    readFileSync(apiFile, 'utf8').replace(
      /^(GITHUB_CLIENT_(ID|SECRET))=.*$/gm,
      '$1=e2e-placeholder',
    ),
  );
  apiEnv = emitted('api');
  webEnv = emitted('web');
  // Trust this checkout's local API certificate, as the web server does.
  tls.setDefaultCACertificates([
    ...tls.getCACertificates(),
    readFileSync(webEnv.SSL_CERT_FILE, 'utf8'),
  ]);
  dev('db');
  dev('migrate');
  await createUserAndUsageAccount();
});

after(async () => {
  if (!created) return;
  try {
    await stop(web);
    await stop(api);
  } finally {
    removeOwnComposeResources();
    for (const name of configurationFiles())
      rmSync(at(name), { recursive: true, force: true });
  }
});

test('the ordinary login can only add to the audit table', async () => {
  for (const sql of [
    'select 1 from admin.access_audit',
    'update admin.access_audit set environment = environment',
    'delete from admin.access_audit',
    'truncate admin.access_audit',
  ]) {
    await assert.rejects(query(apiEnv.DATABASE_URL, sql), { code: '42501' });
  }
});

test('setup, renew, disable and set up again through the launcher', () => {
  assert.match(dev('admin', 'setup', EMAIL), /set up until/);
  assert.match(dev('admin', 'setup', EMAIL), /renewed until/);
  dev('admin', 'disable');
  assert.ok(!existsSync(at('.env.admin')));
  assert.match(dev('admin', 'setup', EMAIL), /renewed until/);
});

test('an allowance login with an extra or missing grant is refused', () => {
  for (const [change, undo, problem] of [
    [
      'grant delete on usage_account to game_admin_allowance',
      'revoke delete on usage_account from game_admin_allowance',
      /usage_account DELETE/,
    ],
    [
      'grant select (id) on usage_account to game_admin_allowance with grant option',
      'revoke grant option for select (id) on usage_account from game_admin_allowance',
      /usage_account\.id SELECT WITH GRANT OPTION/,
    ],
    [
      'grant set on parameter work_mem to game_admin_allowance',
      'revoke set on parameter work_mem from game_admin_allowance',
      /parameter privilege/,
    ],
    [
      'revoke select (revision) on usage_account from game_admin_allowance',
      'grant select (revision) on usage_account to game_admin_allowance',
      /missing: \[column public\.usage_account\.revision SELECT\]/,
    ],
  ]) {
    asSuperuser(change);
    try {
      assert.throws(() => dev('admin', 'setup', EMAIL), problem);
    } finally {
      asSuperuser(undo);
    }
  }
});

test('an ordinary login with more than it should have stops the Admin API', async () => {
  const owner = asSuperuser(
    `select relowner::regrole from pg_class where oid = 'usage_admin_action'::regclass`,
  ).trim();
  for (const [change, undo, problem] of [
    [
      'grant select on admin.access_audit to game_runtime',
      'revoke select on admin.access_audit from game_runtime',
      /audit table can be read/,
    ],
    [
      'grant insert (reason) on usage_admin_action to game_runtime',
      'revoke insert (reason) on usage_admin_action from game_runtime',
      /usage_admin_action can be written/,
    ],
    [
      'grant game_migrate to game_runtime with inherit false',
      'revoke game_migrate from game_runtime',
      /member of another role/,
    ],
    [
      'grant trigger on usage_policy_revision to game_runtime',
      'revoke trigger on usage_policy_revision from game_runtime',
      /usage_policy_revision can be written/,
    ],
    [
      'grant insert on admin.access_audit to game_runtime with grant option',
      'revoke grant option for insert on admin.access_audit from game_runtime',
      /audit insert right can be passed on/,
    ],
    [
      'alter table usage_admin_action owner to game_runtime',
      `alter table usage_admin_action owner to ${owner}`,
      /usage_admin_action is owned by the login/,
    ],
    [
      'create function public.e2e_definer() returns int language sql security definer as $$select 1$$',
      'drop function public.e2e_definer()',
      /security definer function e2e_definer\(\) can be run/,
    ],
    [
      'grant references (id) on admin.access_audit to game_runtime',
      'revoke references (id) on admin.access_audit from game_runtime',
      /audit table can be read, changed, emptied, referenced or maintained/,
    ],
    [
      'grant maintain on admin.access_audit to game_runtime',
      'revoke maintain on admin.access_audit from game_runtime',
      /audit table can be read, changed, emptied, referenced or maintained/,
    ],
    [
      'grant update (reason) on usage_admin_action to public',
      'revoke update (reason) on usage_admin_action from public',
      /usage_admin_action can be written/,
    ],
  ]) {
    asSuperuser(change);
    try {
      const refused = start('api-start');
      assert.notEqual(await refused.exited, 0);
      assert.match(refused.log, problem);
    } finally {
      asSuperuser(undo);
    }
  }
});

test('without a profile the launcher starts an API with no Admin routes', async () => {
  dev('admin', 'disable');
  await startApi();
  assert.equal((await call('/me')).status, 404);
  await stop(api);
  dev('admin', 'setup', EMAIL);
});

test('the operator reads their own account and sets its allowance', async () => {
  await startApi();
  assert.equal((await call('/me')).body.actions.length, 4);
  assert.equal((await call('/me', { headers: { cookie: '' } })).status, 401);
  const list = await call('/accounts');
  assert.deepEqual(
    list.body.accounts.map((account) => account.userId),
    [userId],
  );
  assert.equal((await call('/accounts/someoneelse')).status, 404);

  const first = await usage();
  assert.equal(first.allowance.status, 'missing');
  const zero = await setAllowance(first.accountId, randomUUID(), '0', '0');
  assert.equal(zero.body.status, 'applied');
  const commandId = randomUUID();
  const positive = () =>
    setAllowance(first.accountId, commandId, '1', '250000');
  assert.equal((await positive()).body.resultRevision, '2');
  assert.equal((await positive()).body.status, 'sameCommand');
  const stale = await setAllowance(first.accountId, randomUUID(), '1', '9');
  assert.equal(stale.body.code, 'allowance_revision_mismatch');
  const reused = await setAllowance(first.accountId, commandId, '1', '9');
  assert.equal(reused.body.code, 'allowance_command_conflict');
  assert.equal((await usage()).allowance.limitMicrousd, '250000');
  assert.match(
    asSuperuser('select count(*) from admin.access_audit'),
    /^[1-9]/,
  );
});

test('a failed audit withholds the figures and logs the step and code only', async () => {
  asSuperuser('revoke insert on admin.access_audit from game_runtime');
  try {
    assert.equal((await call(`/accounts/${userId}/usage`)).status, 503);
  } finally {
    asSuperuser('grant insert on admin.access_audit to game_runtime');
  }
  assert.match(api.log, /local admin: audit failed \(42501\)/);
  assert.ok(!api.log.includes('insert into'), 'no SQL in the log');
});

test('the browser saves, recovers a lost response and refuses a stale change', async () => {
  web = start('web');
  await waitForHttp(`${apiEnv.APP_ORIGIN}/`, web);
  const { chromium } = load('apps/web')('@playwright/test');
  const browser = await chromium.launch();
  try {
    const signedIn = await browser.newContext();
    const split = cookie.indexOf('=');
    await signedIn.addCookies([
      {
        name: cookie.slice(0, split),
        value: cookie.slice(split + 1),
        url: apiEnv.APP_ORIGIN,
      },
    ]);
    const page = await signedIn.newPage();
    // `next dev` compiles each page on first use.
    page.setDefaultTimeout(90_000);
    const writes = [];
    page.on('request', (request) => {
      if (request.method() === 'PUT') writes.push(request.url());
    });
    await page.goto(`${apiEnv.APP_ORIGIN}/control`);
    await page.getByRole('link', { name: new RegExp(NAME) }).click();
    const form = page.getByRole('form', { name: 'Set allowance' });
    const submit = async (amount) => {
      await form.getByLabel('New total allowance (USD)').fill(amount);
      await form.getByRole('button', { name: 'Set allowance' }).click();
    };

    await submit('0.5');
    await page
      .getByText('Saved to the scripted lane as policy revision 3')
      .waitFor();
    assert.equal((await usage()).allowance.limitMicrousd, '500000');

    // The server saves the change, but the browser never hears back.
    await page.route(
      '**/usage/allowance/*',
      async (route) => {
        await route.fetch();
        await route.abort();
      },
      { times: 1 },
    );
    await submit('0.6');
    await page.getByRole('button', { name: 'Retry the same change' }).click();
    await page
      .getByText('Already saved to the scripted lane as policy revision 4')
      .waitFor();
    assert.equal(writes.length, 3);
    assert.equal(writes[2], writes[1], 'the retry reuses the command ID');

    // Someone else changes the policy while this page is open.
    const { accountId } = await usage();
    await setAllowance(accountId, randomUUID(), '4', '100000');
    await submit('0');
    // The outcome sits beside the draft, so it outlives a lane change.
    await page
      .getByRole('region', { name: 'Usage' })
      .getByRole('alert')
      .waitFor();
    assert.equal((await usage()).allowance.limitMicrousd, '100000');
    assert.equal(writes.length, 4, 'one request per submit');

    const guest = await (await browser.newContext()).newPage();
    await guest.goto(`${apiEnv.APP_ORIGIN}/control`);
    assert.ok(!(await guest.content()).includes(NAME));
  } finally {
    await browser.close();
  }
});

// ---------- Who gets nothing ----------

test('other users get nothing, and a real one looks like a missing one', async () => {
  const other = await createUser('player@example.invalid', 'Some Player');
  const player = await signIn(other);
  for (const path of ['/me', '/accounts', `/accounts/${userId}/usage`]) {
    const refused = await call(path, { headers: player.headers });
    assert.equal(refused.status, 403, path);
    assert.ok(!JSON.stringify(refused.body).includes(NAME));
  }
  for (const suffix of ['', '/usage']) {
    const real = await call(`/accounts/${other}${suffix}`);
    const missing = await call(`/accounts/nobody${suffix}`);
    assert.equal(real.status, 404);
    assert.equal(real.body.code, missing.body.code);
  }
  assert.equal(
    asSuperuser(
      `select count(*) from admin.access_audit where subject_user_id = '${other}'`,
    ).trim(),
    '0',
  );
});

// ---------- Requests in flight ----------

test('a fifth request is refused while four are still running', async () => {
  // Two reads wait inside the database and two for the Admin pool's two connections.
  const attempts = await holdTable('usage_attempt', 'access exclusive');
  const four = [1, 2, 3, 4].map(() => call(`/accounts/${userId}/usage`));
  try {
    await attempts.waiting(2);
    await sleep(200);
    assert.equal((await call(`/accounts/${userId}/usage`)).status, 503);
  } finally {
    await attempts.release();
  }
  const statuses = (await Promise.all(four)).map((answer) => answer.status);
  assert.deepEqual(statuses, [200, 200, 200, 200]);
});

test('a session that ends during a read releases nothing', async () => {
  const session = await signIn(userId);
  const audit = await holdTable('admin.access_audit');
  const read = call(`/accounts/${userId}`, { headers: session.headers });
  try {
    await audit.waiting(1);
    await endSession(session);
  } finally {
    await audit.release();
  }
  const answer = await read;
  assert.equal(answer.status, 401);
  assert.ok(!JSON.stringify(answer.body).includes(NAME));
});

test('a session lost while a change is saved withholds the receipt, and the retry finds it', async () => {
  const session = await signIn(userId);
  const change = await nextChange('300000');
  const policy = await holdTable('usage_policy_revision');
  const write = setAllowance(...change, session.headers);
  try {
    await policy.waiting(1);
    await endSession(session);
  } finally {
    await policy.release();
  }
  const answer = await write;
  assert.equal(answer.status, 401);
  assert.equal(answer.body.resultRevision, undefined);
  assert.equal((await usage()).allowance.limitMicrousd, '300000');

  // The same person signs in again and sends the same command.
  const again = await signIn(userId);
  const retry = await setAllowance(...change, again.headers);
  assert.equal(retry.body.status, 'sameCommand');
  // A new cookie with the old page's owner tag is a different sign-in.
  const mixed = await call(`/accounts/${userId}/usage`, {
    headers: { ...again.headers, 'x-offscreen-owner': ownerTag },
  });
  assert.equal(mixed.body.code, 'web_owner_changed');
  await endSession(again);
});

test('shutdown waits for the change in flight, then closes the Admin pool', async () => {
  const change = await nextChange('310000');
  const policy = await holdTable('usage_policy_revision');
  const write = setAllowance(...change);
  try {
    await policy.waiting(1);
    process.kill(-api.child.pid, 'SIGTERM');
    await sleep(300);
    assert.equal(api.child.exitCode, null, 'left with a change in flight');
  } finally {
    await policy.release();
  }
  // The change is saved. The session cannot be checked again during shutdown, so
  // the answer says the outcome is unconfirmed rather than showing a receipt.
  assert.equal((await write).body.code, 'outcome_unknown');
  const exit = await Promise.race([api.exited, sleep(15_000, 'running')]);
  assert.notEqual(exit, 'running');
  assert.equal(
    asSuperuser(
      `select count(*) from pg_stat_activity where usename = 'game_admin_allowance'`,
    ).trim(),
    '0',
  );
  await startApi();
  assert.equal((await setAllowance(...change)).body.status, 'sameCommand');
});

test('a grant that expires mid-request stops the answer, not a change already authorized', async () => {
  const expiresAt = Date.now() + 25_000;
  const profile = at('.env.admin');
  writeFileSync(
    profile,
    readFileSync(profile, 'utf8').replace(
      /^ADMIN_EXPIRES_AT=.*$/m,
      `ADMIN_EXPIRES_AT=${new Date(expiresAt).toISOString()}`,
    ),
  );
  await startApi();
  const change = await nextChange('320000');
  assert.ok(Date.now() < expiresAt - 5_000, 'the API started too slowly');
  // A wide margin: under WSL2 the wall clock, which expiry uses, can step by seconds.
  await sleep(expiresAt - 4_000 - Date.now());

  const policy = await holdTable('usage_policy_revision');
  const write = setAllowance(...change);
  await policy.waiting(1);
  // The write is past its own audit row; hold a read at its audit row.
  const audit = await holdTable('admin.access_audit');
  const read = call(`/accounts/${userId}`);
  await audit.waiting(1);
  // Let the write commit, and stop it at the session check that follows.
  const sessions = await holdTable('session', 'access exclusive');
  await policy.release();
  await sessions.waiting(1);
  while (Date.now() <= expiresAt + 100) await sleep(50);
  await audit.release();
  await sessions.release();

  const saved = await write;
  assert.equal(saved.body.code, 'outcome_unknown', JSON.stringify(saved));
  const withheld = await read;
  assert.equal(withheld.status, 403);
  assert.ok(!JSON.stringify(withheld.body).includes(NAME));
  assert.equal((await call('/me')).status, 403);
  assert.equal(
    asSuperuser(
      `select count(*) from usage_admin_action where id = '${change[1]}'`,
    ).trim(),
    '1',
  );

  assert.match(dev('admin', 'setup', EMAIL), /renewed until/);
  await startApi();
  assert.equal((await setAllowance(...change)).body.status, 'sameCommand');
});

// ---------- What the screen shows ----------

/** Spend and an unresolved send, written directly: no model is ever called. */
function addSettledAndUnresolvedSpend(accountId) {
  const lane = asSuperuser('select id from usage_lane').trim();
  const digest = 'b'.repeat(64);
  const operation = (id, task) => `
    insert into usage_operation (id, task_namespace, task_id, account_id, lane_id, actor_id,
      beneficiary_user_id, purpose, capability, route_id, route_version, provider_id, model_id,
      price_digest, admission_digest, scope_revisions, execution_binding, cap_microusd,
      max_physical_dispatches, expires_at, created_at)
    values ('${id}', 'e2e', '${task}', '${accountId}', '${lane}', '${userId}', '${userId}',
      'e2e', 'e2e', 'r', '1', 'p', 'm', '${digest}', '${digest}', '[]', '{}', 200000, 1,
      now() + interval '1 day', now());`;
  const attempt = (id, operationId, state) => `
    insert into usage_attempt (id, operation_id, lane_id, logical_attempt_id,
      physical_dispatch_key, execution_binding, wire_digest, quote_digest, quote_evidence,
      reserved_microusd, ordinal, created_at, quote_expires_at, permit_expires_at,
      dispatch_committed_at, state)
    values ('${id}', '${operationId}', '${lane}', 'l', 'k', '{}', '${digest}', '${digest}',
      '{}', 200000, 1, now(), now() + interval '1 hour', now() + interval '1 hour', now(),
      '${state}');`;
  const observation = (id, attemptId, kind, hold) => `
    insert into usage_observation (id, attempt_id, kind, evidence, digest, actor_id, source,
      observed_at, requires_hold, hold_lane_revision)
    values ('${id}', '${attemptId}', '${kind}', '{}', '${digest}', 'e2e', 'runtime', now(),
      ${hold !== null}, ${hold});`;
  const [op1, op2, sent, unsure, charge, doubt] = Array.from(
    { length: 6 },
    () => randomUUID(),
  );
  asSuperuser(
    [
      operation(op1, 'settled'),
      attempt(sent, op1, 'dispatch_committed'),
      observation(charge, sent, 'final_charge', null),
      `update usage_attempt set state = 'settled', actual_usd = 0.15,
         finalized_at = now(), final_observation_id = '${charge}' where id = '${sent}';`,
      operation(op2, 'unresolved'),
      attempt(unsure, op2, 'uncertain'),
      observation(doubt, unsure, 'uncertain', 1),
    ].join('\n'),
  );
}

async function openControl(browser) {
  const context = await browser.newContext();
  const session = await signIn(userId);
  const { headers } = session;
  const split = headers.cookie.indexOf('=');
  await context.addCookies([
    {
      name: headers.cookie.slice(0, split),
      value: headers.cookie.slice(split + 1),
      url: apiEnv.APP_ORIGIN,
    },
  ]);
  const page = await context.newPage();
  page.setDefaultTimeout(90_000);
  return { page, session };
}

test('the browser tells disabled, held, over-spent and missing apart', async () => {
  const { accountId } = await usage();
  const accountPage = `${apiEnv.APP_ORIGIN}/control/${userId}`;
  addSettledAndUnresolvedSpend(accountId);
  asSuperuser(
    `update usage_account set enabled = false where id = '${accountId}'`,
  );
  const { chromium } = load('apps/web')('@playwright/test');
  const browser = await chromium.launch();
  try {
    const { page } = await openControl(browser);
    await page.goto(accountPage);
    const shows = (text) => page.getByText(text).first().waitFor();
    await shows('The account is disabled.');
    await shows('An effect is unresolved.');
    await shows('A hold is not acknowledged.');
    await shows('Settled: $0.15');
    await shows('Held: $0.25');

    // Below what is already spent: it needs a second yes, and changes only the cap.
    const form = page.getByRole('form', { name: 'Set allowance' });
    const save = form.getByRole('button', { name: 'Set allowance' });
    await form.getByLabel('New total allowance (USD)').fill('0.1');
    await shows(/Remaining after this change: -\$0\.3/);
    assert.ok(await save.isDisabled());
    await form.getByRole('checkbox').click();
    await save.click();
    await shows(/Saved to the \w+ lane as policy revision/);
    await shows(/Sponsored lifetime allowance: \$0\.1/);
    const after = await usage();
    assert.equal(after.enabled, false);
    assert.equal(after.administrativeContext.unacknowledgedHold, true);
    assert.equal(after.lifetimeUsage.heldMicrousd, '250000');

    await form.getByLabel('New total allowance (USD)').fill('0');
    await form.getByRole('checkbox').click();
    await save.click();
    await shows(/Sponsored lifetime allowance: \$0(\.00)? \(/);

    asSuperuser(
      `delete from usage_admin_action where scope_key = '${accountId}';
       delete from usage_policy_revision where scope_key = '${accountId}';`,
    );
    await page.reload();
    await shows('No sponsored lifetime allowance is set.');
    await shows('Settled: $0.15');

    asSuperuser(
      `update usage_account set owner_user_id = 'someoneelse' where id = '${accountId}'`,
    );
    await page.reload();
    await shows('This user has no Usage account.');
    assert.equal(await form.count(), 0);
    asSuperuser(
      `update usage_account set owner_user_id = '${userId}', enabled = true where id = '${accountId}'`,
    );

    // The ordinary API behind the same web server: the pages hold nothing private.
    dev('admin', 'disable');
    await startApi();
    for (const url of [`${apiEnv.APP_ORIGIN}/control`, accountPage]) {
      await page.goto(url);
      const html = await page.content();
      assert.ok(!html.includes(NAME) && !html.includes(accountId), url);
    }
    dev('admin', 'setup', EMAIL);
    await startApi();
  } finally {
    await browser.close();
  }
});

test('an open page drops the figures once its session is gone', async () => {
  const { accountId } = await usage();
  const { chromium } = load('apps/web')('@playwright/test');
  const browser = await chromium.launch();
  try {
    const { page, session } = await openControl(browser);
    await page.goto(`${apiEnv.APP_ORIGIN}/control/${userId}`);
    await page.getByText(accountId).waitFor();
    await endSession(session);
    await page.getByRole('button', { name: 'Refresh figures' }).click();
    await page.getByText(accountId).waitFor({ state: 'detached' });
    assert.ok(!(await page.content()).includes(NAME));
  } finally {
    await browser.close();
  }
});

// ---------- Recovery, as the infra README describes it ----------

const removeAllowanceRole = () => {
  asSuperuser('drop owned by game_admin_allowance');
  asSuperuser('drop role game_admin_allowance');
};

test('a profile or role lost on its own is refused, then recovered by hand', async () => {
  await stop(api);
  const profile = at('.env.admin');
  const aside = at('.env.admin.old');
  const readsAgain = async () => {
    await startApi();
    assert.equal((await call(`/accounts/${userId}/usage`)).status, 200);
    await stop(api);
  };

  assert.throws(() => dev('admin', 'setup', 'player@example.invalid'));

  // The role is there, the profile is not.
  renameSync(profile, aside);
  assert.throws(() => dev('admin', 'setup', EMAIL));
  assert.ok(!existsSync(profile), 'a refused setup writes no profile');
  removeAllowanceRole();
  assert.match(dev('admin', 'setup', EMAIL), /set up until/);
  await readsAgain();

  // The profile is there, the role is not.
  removeAllowanceRole();
  assert.throws(() => dev('admin', 'setup', EMAIL));
  renameSync(profile, aside);
  assert.match(dev('admin', 'setup', EMAIL), /set up until/);
  await readsAgain();
});

// ---------- With live story play configured ----------

/** Runs a launcher action on a terminal and answers its digest prompt with the digest it printed. */
async function approveShownDigest(...args) {
  const command = ['bash', at('scripts/dev.sh'), ...args].join(' ');
  const child = spawn('script', ['-qefc', command, '/dev/null'], {
    cwd: root,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let log = '';
  let answered = false;
  const read = (chunk) => {
    log += chunk;
    const shown = /configuration digest:\r?\n([0-9a-f]{64})/.exec(log)?.[1];
    if (shown && !answered && log.includes('Type the configuration digest')) {
      answered = true;
      child.stdin.write(`${shown}\n`);
    }
  };
  child.stdout.on('data', read);
  child.stderr.on('data', read);
  const code = await new Promise((done) => child.once('exit', done));
  assert.ok(answered, log);
  assert.equal(code, 0, log);
}

test('with an independent live lane Admin administers it, keeps the scripted policy and the API holds no model key', async () => {
  for (const [service, ...ports] of [
    ['redis', await freePort()],
    ['temporal', await freePort(), await freePort()],
    ['objects', await freePort()],
  ]) {
    dev('service', service, 'setup', ...ports);
    dev('service', service, 'up');
  }
  const route = {
    transport: 'live',
    routeId: 'e2e-live',
    routeVersion: '1',
    providerId: 'openai',
    modelId: 'openai/gpt-4o-mini',
    issuer: 'e2e-live',
    billingNamespace: 'e2e-live',
    endpoint: 'https://openrouter.ai/api/v1/chat/completions',
    priceVersion: 'e2e-1',
    unitPrices: {
      inputMicrousdPerMillionTokens: '150000',
      outputMicrousdPerMillionTokens: '600000',
    },
    maxInputTokensPerStep: 128000,
    maxPhysicalDispatches: 1,
    maxOutputTokensPerStep: 8192,
    capMicrousd: {
      initialization: '300000',
      opening: '250000',
      continuation: '200000',
    },
  };
  const secretFile = { mode: 0o600 };
  writeFileSync(at('.env.play.route.json'), JSON.stringify(route), secretFile);
  // Only the Worker would read this, and no Worker is started.
  writeFileSync(
    at('.env.play.provider'),
    `MODELS_API_KEY=${PLACEHOLDER_MODELS_KEY}\n`,
    secretFile,
  );
  // Also grants the ordinary login the Usage rights story play needs.
  dev('play', 'prepare', await freePort());

  const lanes = () =>
    asSuperuser(
      `select transport || ':' || mode from usage_lane order by 1`,
    ).trim();
  const scriptedPolicies = () =>
    asSuperuser(
      `select scope_kind || ':' || scope_key || ':' || revision || ':' || digest
       from usage_policy_revision
       where lane_id = (select id from usage_lane where transport = 'scripted')
       order by 1`,
    );
  const scriptedBefore = scriptedPolicies();
  const lanesBefore = lanes();
  assert.match(lanesBefore, /^scripted:\w+$/);

  // The protected path asks for the digest it shows, on a terminal; the operator types exactly it.
  await approveShownDigest('play', 'provision-live', EMAIL);
  // A new lane beside the unchanged scripted one, created disabled: nothing can spend.
  assert.equal(lanes(), `live:disabled\n${lanesBefore}`);
  // Provisioning may add the payer's missing simulated policy; it replaces none.
  const scriptedProvisioned = scriptedPolicies();
  for (const revision of scriptedBefore.split('\n'))
    assert.ok(scriptedProvisioned.includes(revision));

  await startApi();
  const figures = await usage();
  assert.equal(figures.transport, 'live');
  assert.equal(figures.accountPolicy.revision, '1');
  const raised = await setAllowance(
    figures.accountId,
    randomUUID(),
    figures.accountPolicy.revision,
    '550000',
  );
  assert.equal(raised.body.status, 'applied', JSON.stringify(raised));
  const after = await usage();
  assert.equal(after.laneId, figures.laneId);
  assert.equal(after.allowance.limitMicrousd, '550000');
  assert.equal(scriptedPolicies(), scriptedProvisioned);

  assert.deepEqual(
    Object.keys(JSON.parse(emitted('api').WRITER_ROUTES)).sort(),
    ['live', 'scripted'],
  );
  const environment = readFileSync(`/proc/${api.child.pid}/environ`, 'utf8');
  assert.match(environment, /ADMIN_DATABASE_URL=/);
  assert.ok(!environment.includes('MODELS_API_KEY'));
  assert.ok(!environment.includes(PLACEHOLDER_MODELS_KEY));
});

test('a revoked session is refused, and the API shuts down cleanly', async () => {
  await query(apiEnv.DATABASE_URL, 'delete from session where id = $1', [
    sessionId,
  ]);
  assert.equal((await call(`/accounts/${userId}/usage`)).status, 401);
  process.kill(-api.child.pid, 'SIGTERM');
  const exit = await Promise.race([api.exited, sleep(15_000, 'still running')]);
  assert.notEqual(exit, 'still running');
});
