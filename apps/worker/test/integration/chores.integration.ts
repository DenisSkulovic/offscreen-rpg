// The built commands as a schedule runs them: a process each, with the settings of its own work
// alone, over real PostgreSQL and object storage (WRK-97 to WRK-99, WRK-113).
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { text } from 'node:stream/consumers';
import { createTestDatabase } from '@offscreen/db/test-database';
import { onTestFinished, test } from 'vitest';
import { WRITER_ROUTES_LIVE } from '../fixtures/env.js';

const UNREACHABLE = 'postgres://u:secret-canary@127.0.0.1:1/db';

/** The object storage that the test services run. */
const objectStorage = () => {
  const { OBJECT_STORAGE_TEST_ENDPOINT: endpoint } = process.env;
  assert.ok(endpoint, 'start the services: scripts/test-services.sh start');
  return {
    OBJECT_STORAGE_BUCKET: 'e2e',
    OBJECT_STORAGE_REGION: 'us-east-1',
    OBJECT_STORAGE_ENDPOINT: endpoint,
    OBJECT_STORAGE_FORCE_PATH_STYLE: 'true',
    AWS_ACCESS_KEY_ID: 'local-test-only',
    AWS_SECRET_ACCESS_KEY: 'local-test-only',
  };
};

const settings = {
  'reconcile-costs': () => ({
    WRITER_ROUTES: WRITER_ROUTES_LIVE,
    MODELS_API_KEY: 'k',
  }),
  'clear-pictures': objectStorage,
  'erase-accounts': () => ({}),
};

async function run(name: keyof typeof settings, url: string) {
  const command = resolve(import.meta.dirname, `../../dist/${name}.entry.js`);
  const child = spawn(process.execPath, [command], {
    timeout: 20_000,
    env: { DATABASE_URL: url, ...settings[name]() },
  });
  const [stdout, stderr] = await Promise.all([
    text(child.stdout),
    text(child.stderr),
    once(child, 'close'),
  ]);
  assert.doesNotMatch(stdout + stderr, /secret-canary/);
  return { status: child.exitCode, stderr: stderr.trim(), stdout };
}

test.each(['reconcile-costs', 'clear-pictures', 'erase-accounts'] as const)(
  'WRK-97 WRK-98 WRK-99 WRK-113: %s makes its pass with its own settings and exits 0',
  async (name) => {
    const database = await createTestDatabase();
    onTestFinished(() => database.close());
    const { status, stderr } = await run(name, database.urls.runtime);
    assert.deepEqual({ status, stderr }, { status: 0, stderr: '' });
  },
);

// Both open their database in the same way.
test('WRK-99: a command exits 1 where the database cannot be reached', async () => {
  assert.equal((await run('clear-pictures', UNREACHABLE)).status, 1);
});

test('WRK-113 AN-98: erase-accounts deletes the details of an account closed 31 days ago and records numbers alone', async () => {
  const database = await createTestDatabase();
  onTestFinished(() => database.close());
  await database.admin.query(
    `insert into "user" (id, name, email, updated_at) values ('gone-canary', 'Ada', 'ada@example.test', now())`,
  );
  await database.admin.query(
    `insert into account_closure (user_id, closed_at) values ('gone-canary', now() - interval '31 days')`,
  );

  const { status, stdout } = await run('erase-accounts', database.urls.runtime);

  assert.equal(status, 0, stdout);
  assert.match(stdout, /"erased":1,"unfinished":0,"overdue":0/u);
  assert.match(stdout, /worker command ended/u);
  assert.doesNotMatch(stdout, /gone-canary|example\.test/u);
  const { rows } = await database.admin.query(`select 1 from "user"`);
  assert.equal(rows.length, 0);
});
