// The one journey of local Admin: an operator sets a person's limit: the real launcher,
// this checkout's own Compose services, a real AuthN session, the Admin API and a browser. No provider
// calls. What the launcher, the grants, the API and the page each decide is tested in their own units.
//
//   pnpm test:e2e:root
//
// Run it only in a checkout that was never configured (a fresh worktree): it creates the
// configuration and services, and removes both afterwards. It refuses anything that already exists.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import tls from 'node:tls';
import { fileURLToPath } from 'node:url';
import { emit } from './config/emit.mjs';
import { projectName } from './config/checkout.mjs';
import { readRole } from './config/role.mjs';
import { RUNTIME_DIR } from './host-identity.mjs';
import {
  fundScriptedAccount,
  openUsage,
  provisionScripted,
} from './usage-operator.mjs';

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
let cookie;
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

/** A real AuthN session and the cookie a browser holding it would send. */
async function signIn(id) {
  const token = randomBytes(24).toString('hex');
  await query(
    apiEnv.DATABASE_URL,
    `insert into session (id, token, user_id, expires_at, created_at, updated_at)
     values ($1, $2, $3, now() + interval '1 day', now(), now())`,
    [randomUUID(), token, id],
  );
  const signature = createHmac('sha256', apiEnv.BETTER_AUTH_SECRET)
    .update(token)
    .digest('base64');
  return {
    name: `${apiEnv.BETTER_AUTH_COOKIE_PREFIX}.session_token`,
    value: encodeURIComponent(`${token}.${signature}`),
    url: apiEnv.APP_ORIGIN,
  };
}

/** A signed-up user with a session, a Usage account and the scripted limits. */
async function createOperator() {
  const userId = await createUser(EMAIL, NAME);
  cookie = await signIn(userId);
  process.env.DATABASE_URL = readRole(root, 'migrate').DATABASE_URL;
  const { usage, db, close } = await openUsage(root);
  try {
    await provisionScripted(usage, db);
    await fundScriptedAccount(usage, db, userId);
  } finally {
    await close();
    delete process.env.DATABASE_URL;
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
  // Trust this checkout's local API certificate, as the web server does.
  tls.setDefaultCACertificates([
    ...tls.getCACertificates(),
    readFileSync(emitted('web').SSL_CERT_FILE, 'utf8'),
  ]);
  dev('db');
  dev('migrate');
  await createOperator();
  dev('admin', 'setup', EMAIL);
  api = start('api-start');
  web = start('web');
  await Promise.all([
    waitForHttp(`https://127.0.0.1:${apiPort}/api/admin/me`, api),
    // `next dev` compiles a page on its first request.
    waitForHttp(`${apiEnv.APP_ORIGIN}/control`, web),
  ]);
});

after(async () => {
  if (!created) return;
  try {
    await stop(web);
    // AD-30: the Admin API ends when asked, and none of its privileged sessions outlives it.
    const ended = await Promise.race([
      stop(api).then(() => true),
      sleep(15_000, false, { ref: false }),
    ]);
    assert.ok(ended, 'the Admin API did not end on SIGTERM');
    const [left] = await query(
      readRole(root, 'migrate').DATABASE_URL,
      `select count(*)::int as sessions from pg_stat_activity
       where usename = 'game_admin_allowance'`,
    );
    assert.equal(left.sessions, 0);
  } finally {
    removeOwnComposeResources();
    for (const name of configurationFiles())
      rmSync(at(name), { recursive: true, force: true });
  }
});

test('the operator opens a person in Control and sets their limit', async () => {
  const { chromium } = load('apps/web')('@playwright/test');
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext();
    await context.addCookies([cookie]);
    const page = await context.newPage();
    await page.goto(`${apiEnv.APP_ORIGIN}/control`);
    await page.getByRole('link', { name: new RegExp(NAME) }).click();
    const form = page.getByRole('form', { name: 'Set limit' });
    await form.getByLabel('New lifetime limit (USD)').fill('0.5');
    await form.getByLabel('Reason', { exact: true }).fill('e2e');
    await form.getByRole('button', { name: 'Set limit' }).click();
    await page.getByText('Saved to the scripted mode as version 2').waitFor();
  } finally {
    await browser.close();
  }
});
