// Specification tests of the RabbitMQ platform: platform/rabbitmq/REQUIREMENTS.md (MQ). They render
// the release definition offline, and run the broker that it describes in a throwaway container, so
// they need Docker. The operator is not run: what it makes of its cluster is shown on a cluster.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterAll, beforeAll, describe, test } from 'vitest';
import { z } from 'zod';

import { DEPLOYMENT, NETWORK_POLICY, POD } from '../../../tests/objects.ts';
import {
  byName,
  ofKind,
  releasesOf,
  renderReleases,
  root,
} from '../../../tests/render.ts';

const IN_CLUSTER = { 'services.rabbitmq.mode': 'in-cluster' };
const DIGEST_REFERENCE = /^[^/]+\/.+@sha256:[0-9a-f]{64}$/;

const quantities = z.record(z.string(), z.string());
const clusterSchema = z.object({
  replicas: z.number(),
  image: z.string(),
  resources: z.object({ requests: quantities, limits: quantities }),
  persistence: z.object({
    storage: z.string(),
    storageClassName: z.string().optional(),
  }),
  rabbitmq: z.object({ additionalConfig: z.string() }),
  service: z.unknown().optional(),
  override: z.object({
    statefulSet: z.object({
      spec: z.object({
        persistentVolumeClaimRetentionPolicy: z
          .object({ whenDeleted: z.string(), whenScaled: z.string() })
          .optional(),
        template: z.object({
          spec: z.object({
            volumes: z.array(z.looseObject({ name: z.string() })),
            containers: z.array(
              z.object({
                name: z.string(),
                volumeMounts: z.array(
                  z.object({
                    name: z.string(),
                    mountPath: z.string(),
                    subPath: z.string(),
                  }),
                ),
              }),
            ),
          }),
        }),
      }),
    }),
  }),
});
const CLUSTER = { name: 'RabbitmqCluster', spec: clusterSchema };

const broker = (values = {}) =>
  renderReleases(['rabbitmq'], { ...IN_CLUSTER, ...values });
const clusterOf = (values = {}) =>
  byName(broker(values), CLUSTER, 'rabbitmq').spec;
const operator = () => renderReleases(['rabbitmq-operator'], IN_CLUSTER);

function definitions(): Record<string, string> {
  const found = broker()
    .filter((object) => object.kind === 'ConfigMap')
    .map((object) =>
      z.object({ data: z.record(z.string(), z.string()) }).parse(object),
    );
  assert.equal(found.length, 1);
  return found[0]?.data ?? {};
}

test('MQ-1 the operator runs at a pinned version, referenced by digest', () => {
  const [deployment, ...others] = ofKind(operator(), DEPLOYMENT);
  assert.ok(deployment && others.length === 0);
  const [container] = deployment.spec.template.spec.containers;
  assert.ok(container);
  assert.match(
    container.image,
    /^ghcr\.io\/rabbitmq\/cluster-operator:2\.23\.3@sha256:[0-9a-f]{64}$/,
  );
});

test('MQ-1 one cluster, with replicas and storage from the values', () => {
  const cluster = clusterOf({
    'rabbitmq.replicas': '3',
    storageClass: 'spec-class',
  });
  assert.equal(cluster.replicas, 3);
  assert.match(cluster.image, DIGEST_REFERENCE);
  assert.deepEqual(cluster.persistence, {
    storage: '1Gi',
    storageClassName: 'spec-class',
  });
  assert.equal(clusterOf().replicas, 1);
  assert.equal(clusterOf().persistence.storageClassName, undefined);
  // The operator's own floor, 2 GB of free disk, is more than the whole volume.
  assert.match(
    cluster.rabbitmq.additionalConfig,
    /^disk_free_limit\.absolute = 200MB$/m,
  );
});

test('MQ-1 the release counts as ready when the broker is, and its removal deletes no cluster by the way', () => {
  const release = releasesOf(IN_CLUSTER).find(
    ({ name }) => name === 'rabbitmq',
  );
  assert.ok(release);
  assert.ok(
    release.needs.some((need) =>
      need.endsWith('rabbitmq-system/rabbitmq-operator'),
    ),
  );
  assert.ok(
    release.hooks.some(({ args }) =>
      args.includes('--for=condition=AllReplicasReady'),
    ),
  );
  // Deleting the CustomResourceDefinition would delete every cluster with it.
  const [crd] = operator().filter(
    ({ kind }) => kind === 'CustomResourceDefinition',
  );
  assert.equal(crd?.metadata.annotations['helm.sh/resource-policy'], 'keep');
});

test('MQ-1 KUB-20 the volume is kept when the broker is removed or made smaller', () => {
  // The operator would have the claims deleted with its StatefulSet.
  assert.deepEqual(
    clusterOf().override.statefulSet.spec.persistentVolumeClaimRetentionPolicy,
    { whenDeleted: 'Retain', whenScaled: 'Retain' },
  );
});

test('MQ-1 a release that is switched off waits until its broker is gone', () => {
  // The operator, which is removed after it, has to finish with the broker first.
  const release = releasesOf(IN_CLUSTER).find(
    ({ name }) => name === 'rabbitmq',
  );
  assert.equal(release?.deleteWait, true);
});

test('KUB-12 the first broker is asked for only once the operator can be reached', () => {
  const release = releasesOf(IN_CLUSTER).find(
    ({ name }) => name === 'rabbitmq-operator',
  );
  const [hook, ...more] = release?.hooks ?? [];
  assert.deepEqual([hook?.events, more], [['postsync'], []]);
  assert.match(
    hook?.args.join(' ') ?? '',
    /--context=\S+ --namespace=rabbitmq create --dry-run=server/,
  );
});

test('KUB-15 an apply waits for the rollout of a changed broker, and for none that is off', () => {
  const release = releasesOf(IN_CLUSTER).find(
    ({ name }) => name === 'rabbitmq',
  );
  assert.deepEqual(
    release?.hooks.map(({ args }) => args.slice(2, 5)),
    [
      [
        'wait',
        'rabbitmqclusters.rabbitmq.com/rabbitmq',
        '--for=condition=AllReplicasReady',
      ],
      ['rollout', 'status', 'statefulset/rabbitmq-server'],
    ],
  );
  const off = releasesOf(
    { 'services.rabbitmq.mode': 'disabled' },
    { withOff: true },
  ).find(({ name }) => name === 'rabbitmq');
  assert.deepEqual(off?.hooks, []);
});

test('MQ-3 the users come from a Secret, the topology from the file that development loads', () => {
  const { override, rabbitmq } = clusterOf();
  const { volumes, containers } = override.statefulSet.spec.template.spec;
  assert.deepEqual(volumes, [
    { name: 'definitions', configMap: { name: 'rabbitmq-definitions' } },
    {
      name: 'users',
      secret: {
        secretName: 'rabbitmq-definitions-users',
        items: [{ key: 'users.json', path: 'users.json' }],
      },
    },
  ]);
  const at = '/etc/rabbitmq/definitions';
  assert.deepEqual(containers, [
    {
      name: 'rabbitmq',
      // Loaded in name order: the users before the rights that name them.
      volumeMounts: [
        {
          name: 'users',
          mountPath: `${at}/10-users.json`,
          subPath: 'users.json',
        },
        {
          name: 'definitions',
          mountPath: `${at}/20-topology.json`,
          subPath: '20-topology.json',
        },
        {
          name: 'definitions',
          mountPath: `${at}/30-smoke.json`,
          subPath: '30-smoke.json',
        },
      ],
    },
  ]);
  assert.match(
    rabbitmq.additionalConfig,
    /^definitions\.import_backend = local_filesystem$/m,
  );
  assert.equal(
    definitions()['20-topology.json']?.trim(),
    readFileSync(
      join(root, 'platform/rabbitmq/chart/definitions/topology.json'),
      'utf8',
    ).trim(),
  );
});

test('MQ-4 only the API, the role billing, the release test and the Collector are admitted', () => {
  const [policy, ...others] = ofKind(broker(), NETWORK_POLICY);
  assert.ok(policy && others.length === 0);
  const applications = (podSelector: object) => ({
    namespaceSelector: {
      matchLabels: { 'kubernetes.io/metadata.name': 'storyhand' },
    },
    podSelector,
  });
  const server = { matchLabels: { 'app.kubernetes.io/name': 'rabbitmq' } };
  assert.deepEqual(policy.spec.ingress, [
    {
      from: [
        applications({ matchLabels: { 'app.kubernetes.io/name': 'api' } }),
        applications({ matchLabels: { 'storyhand.io/role-billing': 'true' } }),
      ],
      ports: [{ port: 5672 }],
    },
    {
      from: [
        {
          podSelector: {
            matchLabels: { 'app.kubernetes.io/name': 'rabbitmq-test' },
          },
        },
      ],
      ports: [{ port: 15672 }],
    },
    {
      from: [
        {
          namespaceSelector: {
            matchLabels: { 'kubernetes.io/metadata.name': 'telemetry' },
          },
          podSelector: {
            matchLabels: { 'app.kubernetes.io/instance': 'telemetry' },
          },
        },
      ],
      ports: [{ port: 15692 }],
    },
    // Its own instances, which form one cluster.
    {
      from: [{ podSelector: server }],
      ports: [{ port: 4369 }, { port: 25672 }],
    },
  ]);
  // The operator's Services stay inside the cluster, and no route leads to them.
  assert.equal(clusterOf().service, undefined);
});

test('MQ-9 the counts are given for each queue by itself', () => {
  assert.match(
    clusterOf().rabbitmq.additionalConfig,
    /^prometheus\.return_per_object_metrics = true$/m,
  );
});

describe('the broker that the cluster describes', () => {
  const name = `spec-rabbitmq-${String(process.pid)}`;
  let folder = '';
  const users = [
    { name: 'api', password: 'spec-api', tags: [] },
    { name: 'billing-worker', password: 'spec-worker', tags: [] },
    { name: 'smoke', password: 'spec-smoke', tags: ['management'] },
  ];

  function docker(args: readonly string[], input?: Buffer) {
    const { status, stdout, stderr } = spawnSync('docker', args, {
      encoding: 'utf8',
      input,
      timeout: 120_000,
    });
    return { status, output: `${stdout}${stderr}` };
  }
  const status = (user: string, password: string) =>
    /HTTP\/1\.1 (\d+)/.exec(
      docker([
        'exec',
        name,
        ...['wget', '-S', '-qO', '/dev/null', '--header'],
        `Authorization: Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`,
        'http://127.0.0.1:15672/api/whoami',
      ]).output,
    )?.[1];

  beforeAll(async () => {
    const { image, rabbitmq } = clusterOf();
    folder = mkdtempSync(join(tmpdir(), 'spec-rabbitmq-'));
    const files = {
      // The lines that the operator writes for the user it makes.
      'conf.d/11-default_user.conf':
        'default_user = spec-admin\ndefault_pass = spec-admin\n',
      'conf.d/90-userDefinedConfiguration.conf': rabbitmq.additionalConfig,
      'definitions/10-users.json': JSON.stringify({ users }),
      'definitions/20-topology.json': definitions()['20-topology.json'],
      'definitions/30-smoke.json': definitions()['30-smoke.json'],
    };
    for (const [path, content] of Object.entries(files)) {
      const file = join(folder, 'etc/rabbitmq', path);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, content ?? '', { mode: 0o644 });
    }
    assert.equal(docker(['network', 'create', name]).status, 0);
    const created = docker([
      ...['create', '--name', name, '--network', name, '--user', 'rabbitmq'],
      ...['--network-alias', 'rabbitmq', '--hostname', 'rabbitmq', image],
    ]);
    assert.equal(created.status, 0, created.output);
    const archive = spawnSync('tar', [
      '-C',
      folder,
      '-c',
      ...Object.keys(files).map((path) => `etc/rabbitmq/${path}`),
    ]);
    assert.equal(archive.status, 0);
    const copied = docker(['cp', '-', `${name}:/`], archive.stdout);
    assert.equal(copied.status, 0, copied.output);
    assert.equal(docker(['start', name]).status, 0);
    // The port for messages opens last, after all that is declared: what a release waits for too.
    const ready = () =>
      docker([
        'exec',
        name,
        'rabbitmq-diagnostics',
        '-q',
        'check_port_connectivity',
      ]).status === 0;
    for (let tried = 0; !ready(); tried += 1) {
      assert.ok(tried < 60, docker(['logs', name]).output.slice(-4000));
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
  }, 240_000);

  afterAll(() => {
    docker(['rm', '-f', '-v', name]);
    docker(['network', 'rm', name]);
    rmSync(folder, { recursive: true, force: true });
  });

  function releaseTest(password: string) {
    const { spec } = byName(broker(), POD, 'rabbitmq-test');
    const [container] = spec.containers;
    assert.ok(container?.command);
    const [shell = '', ...args] = container.command;
    return docker([
      ...['run', '--rm', '--network', name, '--read-only', '--user', '999:999'],
      ...['--env', `RABBITMQADMIN_PASSWORD=${password}`],
      ...['--entrypoint', shell, container.image, ...args],
    ]);
  }

  test('MQ-5 the release test sends and takes a message, and fails when it cannot', () => {
    const passed = releaseTest('spec-smoke');
    assert.equal(passed.status, 0, passed.output);
    assert.notEqual(releaseTest('wrong').status, 0);
  });

  test('MQ-3 the user that the operator makes, and guest, open nothing', () => {
    assert.equal(status('spec-admin', 'spec-admin'), '401');
    assert.equal(status('guest', 'guest'), '401');
  });
});
