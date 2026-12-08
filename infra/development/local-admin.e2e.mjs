// Local Admin end to end: the real launcher actions, this checkout's own Compose PostgreSQL, real
// AuthN sessions, both API entries and a browser. No provider calls.
//
//   pnpm exec turbo run build --filter=@offscreen/api... --filter=@offscreen/web^...
//   pnpm test:admin:e2e
//
// Run it only in a checkout that was never configured (a fresh worktree): it creates the
// configuration and database, and removes both afterwards. It refuses anything that already exists.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
const CONFIG_FILES = [
  '.env.compose',
  '.env.postgres',
  '.env.migrate',
  '.env.api',
  '.env.web',
  '.env.admin',
  '.env.admin.disabled',
  RUNTIME_DIR,
];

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

const usage = async () => (await call(`/accounts/${userId}/usage`)).body;

const setAllowance = (accountId, commandId, expectedRevision, limitMicrousd) =>
  call(`/accounts/${userId}/usage/allowance/${commandId}`, {
    method: 'PUT',
    body: { accountId, expectedRevision, limitMicrousd, reason: 'e2e' },
  });

/** A signed-up user with a session, one lane, their Usage account and a platform policy. */
async function createUserAndUsageAccount() {
  const runtime = apiEnv.DATABASE_URL;
  userId = `e2e${randomBytes(8).toString('hex')}`;
  sessionId = randomUUID();
  const token = randomBytes(24).toString('hex');
  await query(
    runtime,
    `insert into "user" (id, name, email, email_verified, created_at, updated_at)
     values ($1, $2, $3, true, now(), now())`,
    [userId, NAME, EMAIL],
  );
  await query(
    runtime,
    `insert into session (id, token, user_id, expires_at, created_at, updated_at)
     values ($1, $2, $3, now() + interval '1 day', now(), now())`,
    [sessionId, token, userId],
  );
  const signature = createHmac('sha256', apiEnv.BETTER_AUTH_SECRET)
    .update(token)
    .digest('base64');
  cookie = `${apiEnv.BETTER_AUTH_COOKIE_PREFIX}.session_token=${encodeURIComponent(`${token}.${signature}`)}`;
  const authn = load('packages/platform/authn')('./dist/src/owner-tag.js');
  ownerTag = authn.deriveOwnerTag(
    authn.deriveOwnerTagKey(apiEnv.BETTER_AUTH_SECRET),
    userId,
    sessionId,
  );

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
    () => {},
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

before(async () => {
  const existing = CONFIG_FILES.filter((name) => existsSync(at(name)));
  assert.deepEqual(existing, [], 'this checkout is already configured');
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
    if (existsSync(at('.env.compose'))) compose('down', '--volumes');
    for (const name of CONFIG_FILES)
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

test('an allowance login with an extra grant is refused', () => {
  asSuperuser('grant delete on usage_account to game_admin_allowance');
  try {
    assert.throws(() => dev('admin', 'setup', EMAIL), /usage_account DELETE/);
  } finally {
    asSuperuser('revoke delete on usage_account from game_admin_allowance');
  }
});

test('an ordinary login with more than it should have stops the Admin API', async () => {
  for (const [grant, revoke, problem] of [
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
  ]) {
    asSuperuser(grant);
    try {
      const refused = start('api-start');
      assert.notEqual(await refused.exited, 0);
      assert.match(refused.log, problem);
    } finally {
      asSuperuser(revoke);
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
    await page.getByText('Saved as policy revision 3').waitFor();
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
    await page.getByText('Already saved as policy revision 4').waitFor();
    assert.equal(writes.length, 3);
    assert.equal(writes[2], writes[1], 'the retry reuses the command ID');

    // Someone else changes the policy while this page is open.
    const { accountId } = await usage();
    await setAllowance(accountId, randomUUID(), '4', '100000');
    await submit('0');
    await form.getByRole('alert').waitFor();
    assert.equal((await usage()).allowance.limitMicrousd, '100000');
    assert.equal(writes.length, 4, 'one request per submit');

    const guest = await (await browser.newContext()).newPage();
    await guest.goto(`${apiEnv.APP_ORIGIN}/control`);
    assert.ok(!(await guest.content()).includes(NAME));
  } finally {
    await browser.close();
  }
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
