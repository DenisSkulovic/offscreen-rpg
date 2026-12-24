// The end-to-end harness's own decisions, without a stack, database, network or browser.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, URL } from 'node:url';
import { isLoopbackHost, parseAlias } from './egress-guard.ts';
import {
  checkNoProviderKey,
  checkPreconditions,
  isLoopbackUrl,
  TEMPORAL_CLI_SHA256,
} from './preconditions.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const root = resolve(here, '../../../..');

test('no production module imports the Better Auth test utilities', () => {
  for (const dir of ['apps/api/src', 'packages/platform/authn/src']) {
    for (const entry of readdirSync(join(root, dir), {
      recursive: true,
      withFileTypes: true,
    })) {
      if (!entry.isFile()) continue;
      const source = readFileSync(join(entry.parentPath, entry.name), 'utf8');
      assert.doesNotMatch(
        source,
        /test-?utils/i,
        join(entry.parentPath, entry.name),
      );
    }
  }
});

test('the Temporal CLI digest matches the durable fixture', () => {
  const fixture = readFileSync(
    join(
      root,
      'packages/foundation/temporal-payloads/test/integration/fixtures/harness.ts',
    ),
    'utf8',
  );
  assert.ok(fixture.includes(`'${TEMPORAL_CLI_SHA256}'`));
});

test('missing variables, provider keys and remote targets are NOT RUN', () => {
  const env = {
    DB_TEST_ADMIN_URL: 'postgres://postgres:x@127.0.0.1:5432/postgres',
    CACHE_TEST_REDIS_URL: 'redis://u:p@127.0.0.1:6379',
    TEMPORAL_CLI: '/nonexistent/temporal',
    E2E_S3_ENDPOINT: 'http://127.0.0.1:9000',
    E2E_S3_BUCKET: 'b',
    E2E_S3_ACCESS_KEY_ID: 'i',
    E2E_S3_SECRET_ACCESS_KEY: 's',
  };
  assert.throws(
    () => checkPreconditions({}),
    /NOT RUN: unset DB_TEST_ADMIN_URL, CACHE_TEST_REDIS_URL, TEMPORAL_CLI/,
  );
  assert.throws(
    () => checkPreconditions({ ...env, TEMPORAL_CLI: undefined }),
    /NOT RUN: unset TEMPORAL_CLI/,
  );
  assert.throws(
    () => checkNoProviderKey({ ...env, OPENROUTER_API_KEY: 'k' }),
    /OPENROUTER_API_KEY/,
  );
  assert.throws(
    () =>
      checkPreconditions({
        ...env,
        DB_TEST_ADMIN_URL: 'postgres://db.example/postgres',
      }),
    /not a loopback/,
  );
  assert.throws(() => checkPreconditions(env), /existing absolute path/);
  assert.throws(
    () =>
      checkPreconditions({
        ...env,
        TEMPORAL_CLI: fileURLToPath(import.meta.url),
      }),
    /digest/,
  );
});

test('loopback rules', () => {
  for (const host of ['127.0.0.1', '127.1.2.3', 'localhost', '::1', '[::1]'])
    assert.ok(isLoopbackHost(host), host);
  for (const host of ['127.example.com', '10.0.0.1', 'example.com', '0.0.0.0'])
    assert.ok(!isLoopbackHost(host), host);
  assert.ok(!isLoopbackUrl('https://127.0.0.1.example.com/'));
  assert.deepEqual(parseAlias('game-api:3001=127.0.0.1:4000'), {
    from: 'game-api:3001',
    host: '127.0.0.1',
    port: 4000,
  });
  assert.equal(parseAlias('game-api:3001=example.com:80'), undefined);
});
