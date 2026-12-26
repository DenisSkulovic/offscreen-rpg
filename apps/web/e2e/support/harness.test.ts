// @vitest-environment node
// The end-to-end harness's own decisions, without a stack, database, network or browser.
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, test } from 'vitest';
import { isSource } from './coverage-report';
import { isLoopbackHost, parseAlias } from './egress-guard';
import {
  checkNoProviderKey,
  checkPreconditions,
  isLoopbackUrl,
  TEMPORAL_CLI_SHA256,
} from './preconditions';

const root = resolve(import.meta.dirname, '../../../..');
/** Every variable a run needs, with a Temporal CLI that is not there. */
const complete = {
  DB_TEST_ADMIN_URL: 'postgres://postgres:x@127.0.0.1:5432/postgres',
  DB_TEST_MIGRATIONS: 'migrations',
  CACHE_TEST_REDIS_URL: 'redis://u:p@127.0.0.1:6379',
  TEMPORAL_CLI: '/nonexistent/temporal',
  E2E_S3_ENDPOINT: 'http://127.0.0.1:9000',
  E2E_S3_BUCKET: 'b',
  E2E_S3_ACCESS_KEY_ID: 'i',
  E2E_S3_SECRET_ACCESS_KEY: 's',
};

test('no production module imports the Better Auth test utilities', () => {
  const importing = ['apps/api/src', 'packages/platform/authn/src']
    .flatMap((dir) =>
      readdirSync(join(root, dir), { recursive: true, withFileTypes: true }),
    )
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .filter((file) => /test-?utils/i.test(readFileSync(file, 'utf8')));
  expect(importing).toEqual([]);
});

test('the Temporal CLI digest is the one the test services provide', () => {
  const services = readFileSync(join(root, 'scripts/test-services.sh'), 'utf8');
  expect(services).toContain(`"${TEMPORAL_CLI_SHA256} `);
});

test('missing variables are NOT RUN, by name', () => {
  expect(() => checkPreconditions({})).toThrow(
    /NOT RUN: unset DB_TEST_ADMIN_URL, DB_TEST_MIGRATIONS, CACHE_TEST_REDIS_URL/,
  );
  expect(() =>
    checkPreconditions({ ...complete, TEMPORAL_CLI: undefined }),
  ).toThrow(/NOT RUN: unset TEMPORAL_CLI/);
});

test('the test services name every variable a run needs', () => {
  const services = readFileSync(join(root, 'scripts/test-services.sh'), 'utf8');
  for (const name of Object.keys(complete)) {
    expect(services).toContain(`\nexport ${name}=`);
  }
});

test('a provider key is NOT RUN', () => {
  expect(() => {
    checkNoProviderKey({ ...complete, OPENROUTER_API_KEY: 'k' });
  }).toThrow(/NOT RUN: .*OPENROUTER_API_KEY/);
});

test('a remote target is NOT RUN', () => {
  expect(() =>
    checkPreconditions({
      ...complete,
      DB_TEST_ADMIN_URL: 'postgres://db.example/postgres',
    }),
  ).toThrow(/NOT RUN: DB_TEST_ADMIN_URL is not a loopback/);
});

test('a Temporal CLI that is missing or not the pinned one is NOT RUN', () => {
  expect(() => checkPreconditions(complete)).toThrow(
    /NOT RUN: .*existing absolute path/,
  );
  expect(() =>
    checkPreconditions({ ...complete, TEMPORAL_CLI: import.meta.filename }),
  ).toThrow(/NOT RUN: .*digest/);
});

for (const host of ['127.0.0.1', '127.1.2.3', 'localhost', '::1', '[::1]']) {
  test(`loopback rules: ${host} is this machine`, () => {
    expect(isLoopbackHost(host)).toBe(true);
  });
}

for (const host of ['127.example.com', '10.0.0.1', 'example.com', '0.0.0.0']) {
  test(`loopback rules: ${host} is another machine`, () => {
    expect(isLoopbackHost(host)).toBe(false);
  });
}

test('loopback rules: a URL is judged by its whole host name', () => {
  expect(isLoopbackUrl('https://127.0.0.1.example.com/')).toBe(false);
});

test('loopback rules: an alias leads only to this machine', () => {
  expect(parseAlias('game-api:3001=127.0.0.1:4000')).toEqual({
    from: 'game-api:3001',
    host: '127.0.0.1',
    port: 4000,
  });
  expect(parseAlias('game-api:3001=example.com:80')).toBeUndefined();
});

test('a file beside the source folders counts, a configuration file does not', () => {
  expect(isSource('apps/web/proxy.ts')).toBe(true);
  expect(isSource('apps/web/next.config.ts')).toBe(false);
  expect(isSource('apps/web/e2e/fixtures/go.ts')).toBe(false);
});

test('the list of what is proven names every case, and no case that is gone', () => {
  const e2e = join(root, 'apps/web/e2e');
  const cases = readdirSync(e2e, { recursive: true, encoding: 'utf8' })
    .filter((name) => name.endsWith('.spec.ts'))
    .flatMap((name) => [
      ...readFileSync(join(e2e, name), 'utf8').matchAll(
        /\btest\(\s*(['`])(.+?)\1,/g,
      ),
    ])
    .map(([, , title]) => title);
  const listed = readFileSync(join(e2e, 'README.md'), 'utf8')
    .split('\n')
    .filter((line) => line.startsWith('| '))
    .map((line) => line.split(' | ').at(-1) ?? '')
    .flatMap((cell) => [...cell.matchAll(/`([^`]+)`/g)])
    .map(([, title]) => title);
  expect(listed.sort()).toEqual(cases.sort());
});
