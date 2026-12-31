// Specification tests of secrets.sh: infra/kind/REQUIREMENTS.md (KND). The script runs as it is,
// with a stand-in for kubectl and files of its own for what the store would have made.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';

import { afterEach, test } from 'vitest';
import { z } from 'zod';

import { readWorkerConfig } from '../../../apps/worker/src/config/env.rules.ts';
import { env as workerEnvironment } from '../../../apps/worker/test/fixtures/env.ts';

const script = join(import.meta.dirname, '../secrets.sh');
const made: string[] = [];
afterEach(() => {
  for (const folder of made.splice(0)) {
    rmSync(folder, { recursive: true, force: true });
  }
});

const entries = (file: string): Record<string, string> =>
  Object.fromEntries(
    readFileSync(file, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        const at = line.indexOf('=');
        return [line.slice(0, at), line.slice(at + 1)];
      }),
  );

/**
 * Runs `secrets.sh` against a cluster that holds no Secret but those of `stored`, which all hold the
 * login `old`. `secretOf` answers what a new Secret was made from on standard input.
 */
function run(stored: readonly string[] = []) {
  const folder = mkdtempSync(join(tmpdir(), 'secrets-kubectl-'));
  made.push(folder);
  for (const program of ['worker', 'api']) {
    writeFileSync(
      join(folder, `settings.${program}`),
      `bucket=b\naccessKeyId=${program}-login\n`,
    );
  }
  const exists = stored.map((name) => `*" get secret ${name}"*) `).join('');
  writeFileSync(
    join(folder, 'kubectl'),
    `#!/bin/sh
for word; do
  [ "$word" = generic ] && named=next && continue
  [ "$named" = next ] && named="$word"
done
case "$*" in
${stored.length > 0 ? `  ${exists.replaceAll(') ', ')\n    printf b2xk ;;\n  ')}` : ''}  *" --ignore-not-found "*) ;;
  *" get secret "*) exit 1 ;;
  *--from-env-file=*) cat >"${folder}/$named.input" ;;
esac
`,
  );
  chmodSync(join(folder, 'kubectl'), 0o755);
  const { status, stderr } = spawnSync('bash', [script], {
    env: {
      ...process.env,
      PATH: `${folder}${delimiter}${process.env.PATH ?? ''}`,
      OBJECTS_SETTINGS: join(folder, 'settings'),
      GITHUB_CLIENT_ID: 'spec-client',
      GITHUB_CLIENT_SECRET: 'spec-secret',
    },
    encoding: 'utf8',
  });
  const secretOf = (name: string) => {
    const file = join(folder, `${name}.input`);
    assert.ok(existsSync(file), `no Secret ${name} was made`);
    return entries(file);
  };
  return { status, stderr, secretOf };
}

test('KND-11 the Secret of the Worker’s settings is one that the Worker accepts, and no supplier answers its writer', () => {
  const { status, stderr, secretOf } = run();
  assert.equal(status, 0, stderr);
  const secret = secretOf('storyhand-worker');
  assert.deepEqual(Object.keys(secret).sort(), [
    'MODELS_API_KEY',
    'PAYLOAD_CODEC_KEYS',
    'WRITER_ROUTES',
  ]);
  const [role] = readWorkerConfig({
    ...workerEnvironment,
    OFFSCREEN_DEPLOYMENT: 'staging',
    WORKFLOW_BUNDLE_PATH: '/bundle.js',
    TEMPORAL_HISTORY_RETENTION: '72h',
    TEMPORAL_PAYLOAD_EXPIRY: '5d',
    ...secret,
  }).roles;
  assert.ok(role?.name === 'story-play');
  assert.equal(role.settings.writerRoutes.scripted, undefined);
});

test('KND-18 the writer route leads to the model stand-in of the cluster', () => {
  const { status, stderr, secretOf } = run();
  assert.equal(status, 0, stderr);
  const routes = z
    .object({ live: z.object({ endpoint: z.string() }) })
    .parse(JSON.parse(secretOf('storyhand-worker').WRITER_ROUTES ?? ''));
  assert.equal(
    routes.live.endpoint,
    'http://model-stand-in.storyhand.svc:8080/api/v1/chat/completions',
  );
});

test.each(['worker', 'api'])(
  'KND-11 OS-3 each program’s Secret of the store holds the login that was made for it: %s',
  (program) => {
    const { status, stderr, secretOf } = run();
    assert.equal(status, 0, stderr);
    assert.equal(
      secretOf(`object-storage-${program}`).accessKeyId,
      `${program}-login`,
    );
  },
);

test.each(['object-storage-worker', 'object-storage-api'])(
  'KND-17 a Secret with a login that the store no longer has is reported: %s',
  (name) => {
    const { status, stderr } = run([name]);
    assert.notEqual(status, 0);
    assert.match(stderr, new RegExp(`${name}.*delete it`));
  },
);

const brokerUsers = z.object({
  users: z.array(
    z.object({
      name: z.string(),
      password: z.string(),
      tags: z.array(z.string()),
    }),
  ),
});

test('KND-11 each program’s address of the broker holds the password that the broker is given', () => {
  const { status, stderr, secretOf } = run();
  assert.equal(status, 0, stderr);
  const definitions = secretOf('rabbitmq-definitions-users');
  const { users } = brokerUsers.parse(
    JSON.parse(definitions['users.json'] ?? ''),
  );
  assert.deepEqual(
    users.map(({ name, tags }) => [name, tags]),
    [
      ['api', []],
      ['billing-worker', []],
      // The release test reaches the broker over HTTP, which a user without a tag may not.
      ['smoke', ['management']],
    ],
  );
  const [api, worker, smoke] = users;
  assert.ok(api && worker && smoke);
  assert.equal(new Set(users.map(({ password }) => password)).size, 3);
  assert.equal(definitions.smoke, smoke.password);
  for (const user of [api, worker]) {
    assert.equal(
      secretOf(`rabbitmq-${user.name}`).uri,
      `amqp://${user.name}:${user.password}@rabbitmq.rabbitmq.svc:5672/billing`,
    );
  }
});

test('KND-11 the passwords of a broker that has its users are read, not made anew', () => {
  const { status, stderr, secretOf } = run(['rabbitmq-definitions-users']);
  assert.equal(status, 0, stderr);
  assert.match(secretOf('rabbitmq-api').uri ?? '', /^amqp:\/\/api:old@/);
});
