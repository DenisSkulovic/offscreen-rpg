// Pure harness checks (`node --test`): no stack, database, network or browser.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL, URL } from 'node:url';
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

test('the preload refuses a non-loopback fetch and socket, records them and applies the alias', () => {
  const dir = mkdtempSync(join(tmpdir(), 'egress-'));
  try {
    const log = join(dir, 'egress.log');
    writeFileSync(log, '');
    // 192.0.2.1 is TEST-NET-1: nothing is sent even if the guard failed to install.
    const script = `
      import http from 'node:http';
      import net from 'node:net';
      const server = http.createServer((q, s) => s.end('ok'));
      await new Promise((done) => server.listen(0, '127.0.0.1', done));
      process.env.PORT = String(server.address().port);
      let refused = 0;
      await fetch('http://192.0.2.1/', { signal: AbortSignal.timeout(2000) }).catch(() => refused++);
      try { net.connect(9, '192.0.2.1').on('error', () => { void 0; }).destroy(); } catch { refused++; }
      const local = await (await fetch('http://127.0.0.1:' + process.env.PORT)).text();
      server.close();
      if (refused !== 2 || local !== 'ok') process.exit(1);
    `;
    const result = spawnSync(
      process.execPath,
      [
        '--import',
        pathToFileURL(join(here, 'egress-guard.ts')).href,
        '--input-type=module',
        '-e',
        script,
      ],
      {
        env: { PATH: process.env.PATH, OFFSCREEN_E2E_EGRESS_LOG: log },
        timeout: 20_000,
        encoding: 'utf8',
      },
    );
    assert.equal(result.status, 0, result.stderr);
    assert.equal(readFileSync(log, 'utf8').trim().split('\n').length, 2);

    const aliased = spawnSync(
      process.execPath,
      [
        '--import',
        pathToFileURL(join(here, 'egress-guard.ts')).href,
        '--input-type=module',
        '-e',
        `import http from 'node:http';
         const server = http.createServer((q, s) => s.end('api'));
         server.listen(Number(process.env.ALIAS_PORT), '127.0.0.1', async () => {
           const body = await (await fetch('http://game-api:3001/')).text();
           server.close();
           if (body !== 'api') process.exit(1);
         });`,
      ],
      {
        env: {
          PATH: process.env.PATH,
          OFFSCREEN_E2E_EGRESS_LOG: log,
          OFFSCREEN_E2E_HOST_ALIAS: 'game-api:3001=127.0.0.1:47931',
          ALIAS_PORT: '47931',
        },
        timeout: 20_000,
        encoding: 'utf8',
      },
    );
    assert.equal(aliased.status, 0, aliased.stderr);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('only the exact Next version check is answered locally; the guard still refuses the rest', () => {
  const dir = mkdtempSync(join(tmpdir(), 'egress-'));
  try {
    const check = 'https://registry.npmjs.org/-/package/next/dist-tags';
    const run = (answer) => {
      const log = join(dir, `egress-${answer}.log`);
      writeFileSync(log, '');
      const script = `
        const url = '${check}';
        const tried = async (target, init) => {
          try { return await (await fetch(target, init)).json(); }
          catch { return 'refused'; }
        };
        console.log(JSON.stringify([
          await tried(url),
          await tried(url, { method: 'POST' }),
          await tried(url + '?x=1'),
          await tried('https://registry.npmjs.org/next'),
        ]));
      `;
      const result = spawnSync(
        process.execPath,
        [
          '--import',
          pathToFileURL(join(here, 'egress-guard.ts')).href,
          '--input-type=module',
          '-e',
          script,
        ],
        {
          env: {
            PATH: process.env.PATH,
            OFFSCREEN_E2E_EGRESS_LOG: log,
            ...(answer && { OFFSCREEN_E2E_ANSWER_NEXT_VERSION_CHECK: '1' }),
          },
          timeout: 20_000,
          encoding: 'utf8',
        },
      );
      assert.equal(result.status, 0, result.stderr);
      return {
        answers: JSON.parse(result.stdout),
        refused: readFileSync(log, 'utf8').trim().split('\n').length,
      };
    };
    const refused = ['refused', 'refused', 'refused'];

    const workbench = run(true);
    const [local, ...others] = workbench.answers;
    assert.equal(local.latest, local.canary);
    assert.match(local.latest, /^\d+\.\d+\.\d+/);
    assert.deepEqual(others, refused);
    assert.equal(workbench.refused, 3);

    const ordinary = run(false);
    assert.deepEqual(ordinary.answers, ['refused', ...refused]);
    assert.equal(ordinary.refused, 4);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
