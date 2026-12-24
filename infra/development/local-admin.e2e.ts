// The one journey of local Admin, an operator sets a person's limit: the real launcher,
// this checkout's own Compose services, a real AuthN session, the Admin API and a browser. No provider
// calls. What the launcher, the grants, the API and the page each decide is tested in their own units.
//
//   pnpm test:e2e:root
//
// Run it only in a checkout that was never configured (a fresh worktree): it creates the
// configuration and services, and removes both afterwards. It refuses anything that already exists.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import process from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';
import tls from 'node:tls';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { Client } from 'pg';
import { afterAll, beforeAll, onTestFinished, test } from 'vitest';
import { projectName } from './config/checkout.ts';
import { readRole } from './config/role.ts';
import { RUNTIME_DIR, identityPaths } from './host-identity.ts';
import { freePort } from './tests/free-port.ts';
import { openUsage } from './usage-database.ts';
import { fundScriptedAccount, provisionScripted } from './usage-operator.ts';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));

const PROJECT = projectName(ROOT);

const EMAIL = 'operator@example.invalid';

const NAME = 'Local Operator';

const docker = (...args: string[]): string[] =>
  execFileSync('docker', args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  })
    .split('\n')
    .filter((line) => line !== '');

const dev = (...args: string[]): void => {
  execFileSync('bash', [join(ROOT, 'scripts/dev.sh'), ...args], {
    cwd: ROOT,
    stdio: 'pipe',
  });
};

/** Everything a configured checkout has that a fresh one does not. */
const configurationFiles = (): string[] =>
  readdirSync(ROOT).filter(
    (name) =>
      (name.startsWith('.env') && name !== '.env.example') ||
      name === RUNTIME_DIR,
  );

const MINE = ['--filter', `label=com.docker.compose.project=${PROJECT}`];

/** How to list each kind of this checkout's Compose resources, and how to remove them. */
const RESOURCES = [
  [
    ['ps', '--all', '--quiet'],
    ['rm', '--force', '--volumes'],
  ],
  [
    ['volume', 'ls', '--quiet'],
    ['volume', 'rm'],
  ],
  [
    ['network', 'ls', '--quiet'],
    ['network', 'rm'],
  ],
] as const;

function removeOwnComposeResources(): void {
  for (const [list, remove] of RESOURCES) {
    const ids = docker(...list, ...MINE);
    if (ids.length > 0) {
      docker(...remove, ...ids);
    }
  }
}

async function query(
  role: 'api' | 'migrate',
  text: string,
  values: string[] = [],
): Promise<Record<string, unknown>[]> {
  const client = new Client({
    connectionString: readRole(ROOT, role).DATABASE_URL,
  });
  await client.connect();
  try {
    const { rows } = await client.query<Record<string, unknown>>(text, values);
    return rows;
  } finally {
    await client.end();
  }
}

const hasEnded = ({ exitCode, signalCode }: ChildProcess): boolean =>
  exitCode !== null || signalCode !== null;

/** Asks an application and what it started to end, and waits until it has. */
async function stop(child: ChildProcess): Promise<void> {
  if (!hasEnded(child) && child.pid !== undefined) {
    const ended = once(child, 'exit');
    process.kill(-child.pid, 'SIGTERM');
    await ended;
  }
}

/** Starts an application with the launcher until the test ends; ready once `url` answers. */
async function start(action: string, url: string): Promise<ChildProcess> {
  const child = spawn('bash', [join(ROOT, 'scripts/dev.sh'), action], {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
    // Its own process group, so stopping it also stops what it started.
    detached: true,
  });
  onTestFinished(() => stop(child));
  let log = '';
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding('utf8').on('data', (text: string) => {
      log += text;
    });
  }
  while (!hasEnded(child)) {
    try {
      await fetch(url);
      return child;
    } catch {
      await sleep(200);
    }
  }
  throw new Error(`${action} ended: ${log.slice(-2000)}`);
}

const startApi = () =>
  start(
    'api-start',
    `https://127.0.0.1:${readRole(ROOT, 'api').API_PORT}/api/admin/me`,
  );

/** A signed-up person with a Usage account and the scripted limits. */
async function createOperator(): Promise<string> {
  const id = `e2e${randomBytes(8).toString('hex')}`;
  await query(
    'api',
    `insert into "user" (id, name, email, email_verified, created_at, updated_at)
     values ($1, $2, $3, true, now(), now())`,
    [id, NAME, EMAIL],
  );
  process.env.DATABASE_URL = readRole(ROOT, 'migrate').DATABASE_URL;
  const { usage, db, close } = await openUsage();
  try {
    await provisionScripted(usage, db);
    await fundScriptedAccount(usage, db, id);
  } finally {
    await close();
    delete process.env.DATABASE_URL;
  }
  return id;
}

/** A real AuthN session and the cookie a browser holding it would send. */
async function signIn(userId: string) {
  const api = readRole(ROOT, 'api');
  const token = randomBytes(24).toString('hex');
  await query(
    'api',
    `insert into session (id, token, user_id, expires_at, created_at, updated_at)
     values ($1, $2, $3, now() + interval '1 day', now(), now())`,
    [randomUUID(), token, userId],
  );
  const signature = createHmac('sha256', api.BETTER_AUTH_SECRET)
    .update(token)
    .digest('base64');
  return {
    name: `${api.BETTER_AUTH_COOKIE_PREFIX}.session_token`,
    value: encodeURIComponent(`${token}.${signature}`),
    url: api.APP_ORIGIN,
  };
}

let operatorId: string;
let createdByThisTest = false;

beforeAll(async () => {
  assert.deepEqual(
    configurationFiles(),
    [],
    'this checkout is already configured',
  );
  for (const [list] of RESOURCES) {
    assert.deepEqual(docker(...list, ...MINE), [], 'it already has services');
  }
  // From here on everything of this checkout is the test's own.
  createdByThisTest = true;
  const [context = ''] = docker('context', 'show');
  const [web, api, postgres] = await Promise.all([
    freePort(),
    freePort(),
    freePort(),
  ]);
  dev('setup', context, web, api, postgres);
  // The API needs OAuth values to start; nothing here signs in through GitHub.
  const apiFile = join(ROOT, '.env.api');
  writeFileSync(
    apiFile,
    readFileSync(apiFile, 'utf8').replace(
      /^(GITHUB_CLIENT_(?:ID|SECRET))=.*$/gm,
      '$1=e2e-placeholder',
    ),
  );
  // Trust this checkout's local API certificate, as the web server does.
  tls.setDefaultCACertificates([
    ...tls.getCACertificates(),
    readFileSync(identityPaths(ROOT).cert, 'utf8'),
  ]);
  dev('db');
  dev('migrate');
  operatorId = await createOperator();
  dev('admin', 'setup', EMAIL);
});

afterAll(() => {
  if (createdByThisTest) {
    removeOwnComposeResources();
    for (const name of configurationFiles()) {
      rmSync(join(ROOT, name), { recursive: true, force: true });
    }
  }
});

test('the operator opens a person in Control and sets their limit', async () => {
  const { APP_ORIGIN } = readRole(ROOT, 'api');
  await startApi();
  await start('web', `${APP_ORIGIN}/control`);
  const browser = await chromium.launch();
  onTestFinished(() => browser.close());
  const context = await browser.newContext();
  await context.addCookies([await signIn(operatorId)]);
  const page = await context.newPage();
  await page.goto(`${APP_ORIGIN}/control`);
  await page.getByRole('link', { name: new RegExp(NAME) }).click();
  const form = page.getByRole('form', { name: 'Set limit' });
  await form.getByLabel('New lifetime limit (USD)').fill('0.5');
  await form.getByLabel('Reason', { exact: true }).fill('e2e');
  await form.getByRole('button', { name: 'Set limit' }).click();
  await page.getByText('Saved to the scripted mode as version 2').waitFor();
});

test('AD-30 the Admin API ends when asked, and none of its privileged sessions outlives it', async () => {
  const api = await startApi();
  await Promise.race([stop(api), sleep(15_000, undefined, { ref: false })]);
  assert.ok(hasEnded(api), 'the Admin API did not end on SIGTERM');
  const sessions = await query(
    'migrate',
    `select pid from pg_stat_activity where usename = 'game_admin_allowance'`,
  );
  assert.deepEqual(sessions, []);
});
