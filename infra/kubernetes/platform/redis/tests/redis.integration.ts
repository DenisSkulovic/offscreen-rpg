// Specification tests of the Redis platform: platform/redis/REQUIREMENTS.md (RDS). They render the
// release definition offline, and run what it renders in a throwaway container, so they need Docker.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, test } from 'vitest';

import { DEPLOYMENT, NETWORK_POLICY, POD } from '../../../tests/objects.ts';
import {
  byName,
  ofKind,
  ofRelease,
  render,
  root,
} from '../../../tests/render.ts';

const redis = (values = {}) =>
  ofRelease(
    render({ 'services.redis.mode': 'in-cluster', ...values }),
    'redis',
  );
function serverOf(values = {}) {
  const { spec } = byName(redis(values), DEPLOYMENT, 'redis');
  const [container] = spec.template.spec.containers;
  assert.ok(container);
  return { spec, container };
}

function docker(args: readonly string[], input = '') {
  const { status, stdout, stderr } = spawnSync('docker', args, {
    encoding: 'utf8',
    input,
    timeout: 20_000,
  });
  return { status, stdout: stdout.trim(), stderr };
}

test('RDS-1 one Redis runs, at a pinned version of the major version of development', () => {
  const { spec, container } = serverOf();
  const version = /^redis:(\d+)\..*@sha256:[0-9a-f]{64}$/;
  const compose = readFileSync(join(root, '../../compose.redis.yaml'), 'utf8');
  const development = /image: (\S+)/.exec(compose)?.[1] ?? '';
  const major = version.exec(
    container.image.replace(/^.*\/(?=redis:)/, ''),
  )?.[1];
  assert.ok(major);
  assert.equal(major, version.exec(development)?.[1]);
  assert.equal(spec.replicas, 1);
  // Two at once would each hold a part of the counts.
  assert.equal(spec.strategy?.type, 'Recreate');
});

test('RDS-3 no volume of Redis outlives its Pod or lies on a disk', () => {
  assert.deepEqual(serverOf().spec.template.spec.volumes, [
    { name: 'users', emptyDir: { medium: 'Memory', sizeLimit: '1Mi' } },
  ]);
});

test('RDS-5 only the API, the Worker and the release test reach Redis, at its port', () => {
  const [policy, ...others] = ofKind(redis(), NETWORK_POLICY);
  assert.ok(policy && others.length === 0);
  const named = (...values: string[]) => ({
    matchExpressions: [
      { key: 'app.kubernetes.io/name', operator: 'In', values },
    ],
  });
  assert.deepEqual(policy.spec.podSelector, {
    matchLabels: { 'app.kubernetes.io/name': 'redis' },
  });
  assert.deepEqual(policy.spec.ingress, [
    {
      from: [
        {
          namespaceSelector: {
            matchLabels: { 'kubernetes.io/metadata.name': 'storyhand' },
          },
          podSelector: named('api', 'worker'),
        },
        { podSelector: named('redis-test') },
      ],
      ports: [{ port: 6379 }],
    },
  ]);
});
test('RDS-3 Redis is told to save nothing', () => {
  const script = serverOf().container.args.join('\n');
  assert.match(script, /--save '' --appendonly no/);
});

test.todo('RDS-5 the Collector may read the counts of the server');

test('RDS-6 the release test logs in and pings', () => {
  const pod = byName(redis(), POD, 'redis-test');
  assert.equal(pod.metadata.annotations['helm.sh/hook'], 'test');
  const [container] = pod.spec.containers;
  assert.match(container?.command?.join(' ') ?? '', /-h redis .*ping.*PONG/);
  assert.deepEqual(container?.env[0]?.valueFrom?.secretKeyRef, {
    name: 'redis-users',
    key: 'probe',
  });
});

describe('the server, as it is rendered', () => {
  const passwords = {
    api: 'api pw $1',
    worker: 'worker-pw',
    probe: 'probe-pw',
  };
  type User = keyof typeof passwords;
  let id = '';

  /** Starts what the Pod would start, with the users' passwords given. */
  function start(
    given: Readonly<Record<string, string>>,
    options: readonly string[] = ['--detach'],
  ) {
    const { container } = serverOf({ 'redis.maxMemory': '2mb' });
    const env = container.env.flatMap(({ name, valueFrom }) => {
      const key = valueFrom?.secretKeyRef?.key ?? '';
      return ['--env', `${name}=${given[key] ?? ''}`];
    });
    return docker([
      ...['run', ...options, '--rm', '--read-only', '--user', '999:999'],
      ...['--tmpfs', '/run/redis:uid=999,gid=999,mode=0700', ...env],
      ...['--entrypoint', container.command?.[0] ?? '', container.image],
      ...(container.command?.slice(1) ?? []),
      ...container.args,
    ]);
  }
  const ask = (lines: string, login: readonly string[]) =>
    docker(
      ['exec', '-i', id, 'redis-cli', '--no-auth-warning', ...login],
      lines,
    ).stdout;
  const as = (user: User, ...lines: string[]) =>
    ask(`${lines.join('\n')}\n`, ['--user', user, '--pass', passwords[user]]);

  beforeAll(() => {
    const started = start(passwords);
    assert.equal(started.status, 0, started.stderr);
    id = started.stdout;
    for (let left = 50; as('probe', 'PING') !== 'PONG'; left -= 1) {
      assert.ok(left > 0, docker(['logs', id]).stdout);
    }
  }, 30_000);
  afterAll(() => {
    docker(['rm', '--force', id]);
  });

  test('RDS-2 nobody gets in without a name and its password', () => {
    assert.match(ask('PING\n', []), /NOAUTH/);
    assert.match(
      ask('PING\n', ['--user', 'api', '--pass', passwords.worker]),
      /NOAUTH|WRONGPASS/,
    );
  });

  test.each(['api', 'worker', 'probe'])(
    'RDS-2 an empty password stops the start instead of opening the door: %s',
    (user) => {
      const { status, stderr } = start({ ...passwords, [user]: '' }, []);
      assert.notEqual(status, 0);
      assert.match(stderr, new RegExp(`${user.toUpperCase()}_PASSWORD`));
    },
  );

  test('RDS-7 the API counts, tells and hears of changes', () => {
    const counted = as(
      ...(['api', 'MULTI', 'INCR rate:a', 'PEXPIRE rate:a 60000 NX'] as const),
      'PTTL rate:a',
      'EXEC',
      'PUBLISH story:s1:hint 1',
      'PING',
      'CLIENT SETINFO LIB-NAME spec',
      'PUNSUBSCRIBE story:*:hint',
      'PSUBSCRIBE story:*:hint',
    );
    assert.doesNotMatch(counted, /NOPERM|ERR/);
    assert.match(counted, /psubscribe/);
  });

  test('RDS-7 the Worker tells of a change', () => {
    const told = as(
      ...(['worker', 'PING', 'CLIENT SETINFO LIB-NAME spec'] as const),
      'PUBLISH story:s1:hint 1',
    );
    assert.deepEqual(told.split('\n'), ['PONG', 'OK', '0']);
  });

  test.each([
    ['api', 'GET rate:a'],
    ['api', 'INCR other'],
    ['api', 'PUBLISH other 1'],
    ['api', 'PSUBSCRIBE *'],
    ['api', 'CONFIG GET maxmemory'],
    ['worker', 'INCR rate:a'],
    ['worker', 'PSUBSCRIBE story:*:hint'],
    ['worker', 'FLUSHALL'],
    ['probe', 'PUBLISH story:s1:hint 1'],
  ] as const)('RDS-7 %s may not %s', (user, command) => {
    assert.match(as(user, command), /NOPERM/);
  });

  test('RDS-4 beyond its memory it drops old keys and refuses no write', () => {
    const many = Array.from(
      { length: 40_000 },
      (_, n) => `INCR rate:${String(n)}`,
    );
    const written = as('api', ...many).split('\n');
    assert.equal(written.length, many.length);
    assert.deepEqual(new Set(written), new Set(['1']));
    // A key that was dropped begins again at 1.
    assert.ok(
      as('api', ...many.slice(0, 100))
        .split('\n')
        .includes('1'),
    );
  });
});
