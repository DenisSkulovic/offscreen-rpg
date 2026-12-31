// The built commands as a schedule runs them: a process each, with the settings of its own work
// alone, over real PostgreSQL and object storage (WRK-97 to WRK-99).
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
  return { status: child.exitCode, stderr: stderr.trim() };
}

test.each(['reconcile-costs', 'clear-pictures'] as const)(
  'WRK-97 WRK-98 WRK-99: %s makes its pass with its own settings, twice at once, and exits 0',
  async (name) => {
    const database = await createTestDatabase();
    onTestFinished(() => database.close());
    const { runtime } = database.urls;
    const runs = await Promise.all([run(name, runtime), run(name, runtime)]);
    assert.deepEqual(runs, [
      { status: 0, stderr: '' },
      { status: 0, stderr: '' },
    ]);
  },
);

test.each(['reconcile-costs', 'clear-pictures'] as const)(
  'WRK-99: %s exits 1 where the database cannot be reached',
  async (name) => {
    assert.equal((await run(name, UNREACHABLE)).status, 1);
  },
);
