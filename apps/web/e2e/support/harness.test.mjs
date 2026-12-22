// The end-to-end harness's own decisions, without a stack, database, network or browser.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { test } from 'node:test';
import { fileURLToPath, URL } from 'node:url';
import { derivedEnv } from '@offscreen/infra-development/host-identity';
import { isLoopbackHost, parseAlias } from './egress-guard.ts';
import {
  checkPreconditions,
  isLoopbackUrl,
  TEMPORAL_CLI_SHA256,
} from './preconditions.ts';
import {
  checkWorkbenchOverrides,
  readStackProfile,
  toWorkbenchEnvs,
} from './workbench-profile.ts';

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
    () => checkPreconditions({}, root),
    /NOT RUN: unset DB_TEST_ADMIN_URL, CACHE_TEST_REDIS_URL, TEMPORAL_CLI/,
  );
  assert.throws(
    () => checkPreconditions({ ...env, TEMPORAL_CLI: undefined }, root),
    /NOT RUN: unset TEMPORAL_CLI/,
  );
  assert.throws(
    () => checkPreconditions({ ...env, OPENROUTER_API_KEY: 'k' }, root),
    /OPENROUTER_API_KEY/,
  );
  assert.throws(
    () =>
      checkPreconditions(
        { ...env, DB_TEST_ADMIN_URL: 'postgres://db.example/postgres' },
        root,
      ),
    /not a loopback/,
  );
  assert.throws(() => checkPreconditions(env, root), /existing absolute path/);
  assert.throws(
    () => checkPreconditions({ ...env, TEMPORAL_CLI: process.execPath }, root),
    /digest/,
  );
});

test('the stack profile is ordinary unless workbench is asked for', () => {
  assert.equal(readStackProfile(undefined), 'ordinary');
  assert.equal(readStackProfile('ordinary'), 'ordinary');
  assert.equal(readStackProfile('workbench'), 'workbench');
  for (const value of ['', 'Workbench', 'dev'])
    assert.throws(() => readStackProfile(value), /NOT RUN/);
});

test('the workbench environments keep the preload, trust one certificate and add no preview', () => {
  const preload = '--import=file:///egress-guard.ts';
  const ordinary = {
    api: { NODE_OPTIONS: preload },
    worker: { NODE_OPTIONS: preload },
    web: {
      NODE_OPTIONS: preload,
      NODE_ENV: 'production',
      OFFSCREEN_E2E_HOST_ALIAS: 'game-api:3001=127.0.0.1:4000',
    },
  };
  const envs = toWorkbenchEnvs(ordinary, {
    apiOrigin: 'https://127.0.0.1:4000',
    inspectorIds: ['a', 'b'],
    apiTls: derivedEnv('/work', 'api'),
    webTrust: derivedEnv('/work', 'web'),
  });
  assert.deepEqual(envs.api, {
    NODE_OPTIONS: preload,
    ...derivedEnv('/work', 'api'),
    DEV_INSPECTORS: 'a,b',
  });
  assert.deepEqual(envs.worker, ordinary.worker);
  assert.deepEqual(envs.web, {
    ...derivedEnv('/work', 'web'),
    NODE_OPTIONS: `--use-openssl-ca ${preload}`,
    NODE_ENV: 'development',
    API_INTERNAL_URL: 'https://127.0.0.1:4000',
    OFFSCREEN_DEV_WORKBENCH: '1',
    OFFSCREEN_E2E_ANSWER_NEXT_VERSION_CHECK: '1',
  });
  for (const name of [
    'DEV_INSPECTORS',
    'PREVIEW_REDIS_URL',
    'PREVIEW_SUBSCRIBER_REDIS_URL',
    'WRITER_ROUTES',
    'NODE_TLS_REJECT_UNAUTHORIZED',
    'OFFSCREEN_DEPLOYMENT',
  ])
    assert.throws(
      () => checkWorkbenchOverrides({ [name]: undefined }),
      new RegExp(name),
    );
  checkWorkbenchOverrides({ STORY_QUOTE_TTL: '1' });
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
