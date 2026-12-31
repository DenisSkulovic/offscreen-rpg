// Specification tests of the object store beside the Kind cluster: infra/kind/REQUIREMENTS.md (KND),
// and of what platform/object-storage/REQUIREMENTS.md (OS) asks of an attached store. They start a
// store of their own, on a network and in files of their own, and remove it; they need Docker.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';

import { afterAll, beforeAll, test } from 'vitest';

const root = join(import.meta.dirname, '../../..');
const project = `objects-spec-${randomBytes(4).toString('hex')}`;
const network = `${project}-cluster`;
const settings = join(root, `.env.objects.${project}`);
const env = {
  ...process.env,
  OBJECTS_PROJECT: project,
  OBJECTS_SETTINGS: settings,
  OBJECTS_NETWORK: network,
  OBJECTS_PORT: '0',
};
const LONG = 180_000;

function run(command: string, args: readonly string[], extra = {}) {
  return spawnSync(command, args, {
    cwd: root,
    env: { ...env, ...extra },
    encoding: 'utf8',
    timeout: LONG,
  });
}

function succeed(command: string, args: readonly string[]): string {
  const { status, stdout, stderr } = run(command, args);
  assert.equal(status, 0, `${command} ${args.join(' ')}: ${stderr}`);
  return stdout;
}

const objects = (action: string) =>
  run('bash', ['infra/kind/objects.sh', action]);
const start = () => succeed('bash', ['infra/kind/objects.sh', 'start']);
const container = () => `${project}-objects-1`;
const inStore = (script: string) =>
  succeed('docker', ['exec', container(), 'sh', '-c', script]);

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

/** A request to the store's S3 service with a login, from inside its container. */
const request = (login: string, method: string, path: string): string =>
  inStore(
    `curl -sS --aws-sigv4 aws:amz:us-east-1:s3 --user '${login}' -X ${method} 'http://127.0.0.1:8333${path}'`,
  );

function asOperator(method: string, path: string): string {
  const keys = entries(settings);
  return request(
    `${keys.OBJECTS_OPERATOR_KEY ?? ''}:${keys.OBJECTS_OPERATOR_SECRET ?? ''}`,
    method,
    path,
  );
}

beforeAll(() => {
  succeed('docker', ['network', 'create', network]);
  start();
}, LONG);

afterAll(() => {
  run('docker', ['compose', '--project-name', project, 'down', '--volumes']);
  run('docker', ['volume', 'rm', '--force', `${project}_objects-data`]);
  run('docker', ['network', 'rm', network]);
  for (const file of [settings, `${settings}.worker`, `${settings}.api`]) {
    rmSync(file, { force: true });
  }
  rmSync(join(root, '.offscreen-dev-runtime', project), {
    recursive: true,
    force: true,
  });
}, LONG);

test(
  'KND-13 KND-16 OS-2 OS-3 OS-6 OS-8 OS-9 OS-10 OS-11 OS-12 the check finds the running store as it must be',
  () => {
    const { status, stdout, stderr } = objects('check');
    assert.equal(status, 0, stderr);
    assert.deepEqual(stdout.trim().split('\n'), [
      'ok: stores, reads, lists and deletes an object',
      'ok: refuses a taken name',
      'ok: keeps no earlier version of a deleted object',
      "ok: refuses another's bucket and a request without a login",
      "ok: lets the API's login store and read, and delete nothing",
      'ok: ends what is under temporal/ after 5 days, and nothing under image-jobs/',
    ]);
  },
  LONG,
);

test(
  'OS-10 KND-15 KND-16 the check fails when the expiry rule is gone, and another start puts it back',
  () => {
    asOperator('DELETE', '/storyhand-worker?lifecycle');
    const without = objects('check');
    assert.notEqual(without.status, 0);
    assert.match(without.stderr, /check failed: .*expir/);
    start();
    assert.equal(objects('check').status, 0);
  },
  LONG,
);

test(
  'KND-15 stopping and starting again keeps the keys and what was stored',
  () => {
    const before = [settings, `${settings}.worker`, `${settings}.api`].map(
      (file) => readFileSync(file, 'utf8'),
    );
    asOperator('PUT', '/storyhand-worker/image-jobs/kept');
    assert.equal(objects('stop').status, 0);
    start();
    assert.deepEqual(
      [settings, `${settings}.worker`, `${settings}.api`].map((file) =>
        readFileSync(file, 'utf8'),
      ),
      before,
    );
    assert.match(
      asOperator('GET', '/storyhand-worker?list-type=2'),
      /<Key>image-jobs\/kept<\/Key>/,
    );
  },
  LONG,
);

test(
  'KND-19 a store that does not answer fails the check, which names the request',
  () => {
    succeed('docker', ['kill', '--signal', 'STOP', container()]);
    try {
      const { status, stderr } = run(
        'timeout',
        ['20', 'bash', 'infra/kind/objects.sh', 'check'],
        { OBJECTS_WAIT: '3' },
      );
      assert.equal(status, 1, stderr);
      assert.match(
        stderr,
        /check failed: no answer to PUT \/storyhand-worker\/temporal\/objects-check\//,
      );
    } finally {
      succeed('docker', ['kill', '--signal', 'CONT', container()]);
    }
  },
  LONG,
);

test.each([
  ['the login of the Worker', () => `${settings}.worker`],
  ['the login of the API', () => `${settings}.api`],
  [
    'what the store itself reads',
    () => join(root, '.offscreen-dev-runtime', project, 's3.json'),
  ],
])(
  'KND-15 a start after a lost key file makes keys that the running store takes: %s',
  (_name, file) => {
    const before = [`${settings}.worker`, `${settings}.api`].map(
      (login) => entries(login).accessKeyId,
    );
    rmSync(file());
    start();
    // Asks only to read: the first write after a start waits 15 seconds for the store.
    const list = '/storyhand-worker?list-type=2';
    assert.match(asOperator('GET', list), /<ListBucketResult/);
    for (const login of [`${settings}.worker`, `${settings}.api`]) {
      const { accessKeyId = '', secretAccessKey = '' } = entries(login);
      assert.ok(accessKeyId && !before.includes(accessKeyId));
      assert.match(
        request(`${accessKeyId}:${secretAccessKey}`, 'GET', list),
        /<ListBucketResult/,
      );
    }
  },
  LONG,
);

test(
  'KND-17 a Secret with a login that the store no longer has is reported, not passed over',
  () => {
    const stub = mkdtempSync(join(tmpdir(), 'objects-kubectl-'));
    // Answers as a cluster whose Secrets all hold the same old value.
    writeFileSync(join(stub, 'kubectl'), '#!/bin/sh\nprintf b2xk\n');
    chmodSync(join(stub, 'kubectl'), 0o755);
    const { status, stderr } = run('bash', ['infra/kind/secrets.sh'], {
      PATH: `${stub}${delimiter}${process.env.PATH ?? ''}`,
      GITHUB_CLIENT_ID: 'spec-client',
      GITHUB_CLIENT_SECRET: 'spec-secret',
    });
    assert.notEqual(status, 0);
    assert.match(stderr, /object-storage-worker.*delete it/);
    rmSync(stub, { recursive: true, force: true });
  },
  LONG,
);

test(
  'KND-14 another container reaches the S3 service and no part that asks for no login',
  () => {
    const image = succeed('docker', [
      'inspect',
      '--format',
      '{{.Config.Image}}',
      container(),
    ]).trim();
    const open = succeed('docker', [
      'run',
      '--rm',
      '--network',
      network,
      '--entrypoint',
      'sh',
      image,
      '-c',
      'for port in 8080 8181 8333 8888 9101 9333 18080 18333 18888 19333; do if nc -z -w 2 storyhand-objects $port; then echo $port; fi; done',
    ]);
    assert.equal(open.trim().replaceAll('\n', ' '), '8333 18333');
  },
  LONG,
);

test(
  'KND-11 OS-4 the Secret of the Worker holds what the store made, and no value is an argument',
  () => {
    const stub = mkdtempSync(join(tmpdir(), 'objects-kubectl-'));
    const calls = join(stub, 'calls');
    const stdin = join(stub, 'stdin');
    // Answers as a cluster without any Secret, and keeps what the new one is made from.
    writeFileSync(
      join(stub, 'kubectl'),
      `#!/bin/sh
echo "$*" >>'${calls}'
case "$*" in
  *" --ignore-not-found "*) ;;
  *" get secret "*) exit 1 ;;
  *"secret generic object-storage-worker "*) cat >'${stdin}' ;;
esac
`,
    );
    chmodSync(join(stub, 'kubectl'), 0o755);
    const { status, stderr } = run('bash', ['infra/kind/secrets.sh'], {
      PATH: `${stub}${delimiter}${process.env.PATH ?? ''}`,
      GITHUB_CLIENT_ID: 'spec-client',
      GITHUB_CLIENT_SECRET: 'spec-secret',
    });
    assert.equal(status, 0, stderr);
    const made = entries(stdin);
    assert.deepEqual(Object.keys(made).sort(), [
      'accessKeyId',
      'bucket',
      'endpoint',
      'forcePathStyle',
      'region',
      'secretAccessKey',
    ]);
    assert.equal(made.bucket, 'storyhand-worker');
    assert.equal(made.endpoint, 'http://storyhand-objects:8333');
    assert.equal(made.forcePathStyle, 'true');
    const argued = readFileSync(calls, 'utf8');
    assert.match(
      argued,
      /--namespace storyhand create secret generic object-storage-worker --from-env-file=\/dev\/stdin/,
    );
    for (const value of [made.accessKeyId, made.secretAccessKey]) {
      assert.ok(value && !argued.includes(value));
    }
    rmSync(stub, { recursive: true, force: true });
  },
  LONG,
);
