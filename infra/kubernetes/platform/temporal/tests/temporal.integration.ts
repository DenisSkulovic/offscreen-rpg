// Specification tests of the Temporal platform: platform/temporal/REQUIREMENTS.md (TMP). They render
// the release definition offline; TMP-8 also asks the image of the development Temporal, so it needs Docker.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { test } from 'vitest';
import { parse } from 'yaml';
import { z } from 'zod';

import {
  DEPLOYMENT,
  JOB,
  NETWORK_POLICY,
  POD,
  SERVICE,
} from '../../../tests/objects.ts';
import {
  byName,
  containersOf,
  ofKind,
  ofRelease,
  render,
  root,
  template,
} from '../../../tests/render.ts';

const IN_CLUSTER = { 'services.temporal.mode': 'in-cluster' };
const temporal = (values = {}) =>
  ofRelease(render({ ...IN_CLUSTER, ...values }), 'temporal');

const sql = z.object({
  sql: z.object({
    pluginName: z.string(),
    connectProtocol: z.literal('tcp'),
    connectAddr: z.string(),
    databaseName: z.string(),
    user: z.string(),
    maxConns: z.number(),
    connectAttributes: z.record(z.string(), z.string()).default({}),
    tls: z.object({ enabled: z.boolean() }),
  }),
});
const configuration = z.object({
  persistence: z.object({
    defaultStore: z.string(),
    visibilityStore: z.string(),
    numHistoryShards: z.number(),
    datastores: z.record(z.string(), sql),
  }),
});
/** What the server reads at its start. */
function persistence(values = {}) {
  const [map, ...others] = temporal(values).filter(
    ({ kind, metadata }) =>
      kind === 'ConfigMap' && metadata.name === 'temporal-config',
  );
  assert.ok(map && others.length === 0);
  const { data } = z
    .object({ data: z.object({ 'config_template.yaml': z.string() }) })
    .parse(map);
  // The server fills in `{{ env … }}` itself.
  const read = data['config_template.yaml'].replaceAll(/\{\{.*?\}\}/g, 'env');
  return configuration.parse(parse(read)).persistence;
}

const hookOf = (job: { metadata: { annotations: Record<string, string> } }) =>
  job.metadata.annotations['helm.sh/hook'];

test('TMP-1 histories and their search are kept in the PostgreSQL of the cluster, and nowhere else', () => {
  const { defaultStore, visibilityStore, datastores } = persistence();
  assert.deepEqual(
    [defaultStore, visibilityStore].map((name) => {
      const store = datastores[name]?.sql;
      assert.ok(store, name);
      const { pluginName, connectAddr, databaseName, user, tls } = store;
      return { pluginName, connectAddr, databaseName, user, tls: tls.enabled };
    }),
    ['temporal', 'temporal_visibility'].map((databaseName) => ({
      pluginName: 'postgres12',
      connectAddr: 'postgres-rw.postgres.svc:5432',
      databaseName,
      user: 'temporal',
      tls: true,
    })),
  );
  assert.equal(Object.keys(datastores).length, 2);
});

test('TMP-1 Temporal in the cluster without PostgreSQL there refuses to render', () => {
  const { status, stderr } = template('kind', {
    ...IN_CLUSTER,
    'services.postgres.mode': 'external',
  });
  assert.notEqual(status, 0);
  assert.match(stderr, /temporal needs postgres in the cluster/);
});

test('TMP-9 the server, and the development Temporal, keep every task queue in one part and share it between fairness keys', () => {
  const compose = readFileSync(
    join(root, '../../compose.temporal.yaml'),
    'utf8',
  );
  const [map] = temporal().filter(
    ({ kind, metadata }) =>
      kind === 'ConfigMap' && metadata.name === 'temporal-dynamic-config',
  );
  const { data } = z
    .object({ data: z.record(z.string(), z.string()) })
    .parse(map);
  const settings = z
    .record(z.string(), z.unknown())
    .parse(parse(Object.values(data).join('')));
  for (const [name, value] of [
    ['matching.enableFairness', true],
    ['matching.numTaskqueueReadPartitions', 1],
    ['matching.numTaskqueueWritePartitions', 1],
  ] as const) {
    assert.match(
      compose,
      new RegExp(`'--dynamic-config-value',\\s+'${name}=${String(value)}'`),
    );
    assert.deepEqual(settings[name], [{ value, constraints: {} }]);
  }
});

test('TMP-2 the tables are brought up to date before the server is installed or upgraded', () => {
  const schema = byName(temporal(), JOB, 'temporal-schema');
  assert.equal(hookOf(schema), 'pre-install,pre-upgrade');
  // Only tables: the databases are there, and the login may not create any (PG-4).
  assert.deepEqual(
    schema.spec.template.spec.initContainers.map(({ name }) => name),
    ['manage-schema-default-store', 'manage-schema-visibility-store'],
  );
  const { containers } = byName(temporal(), DEPLOYMENT, 'temporal-frontend')
    .spec.template.spec;
  const version = (image?: string) => /:([\d.]+)@/.exec(image ?? '')?.[1];
  const [tool] = containersOf(schema.spec.template.spec);
  assert.ok(version(tool?.image));
  assert.equal(version(tool?.image), version(containers[0]?.image));
});

test('TMP-3 every declared namespace is created with the time for which it keeps a history', () => {
  const declared = {
    'services.temporal.namespaces[0].name': 'first',
    'services.temporal.namespaces[0].retention': '48h',
    'services.temporal.namespaces[1].name': 'second',
    'services.temporal.namespaces[1].retention': '24h',
  };
  const job = byName(temporal(declared), JOB, 'temporal-namespace');
  assert.equal(hookOf(job), 'post-install,post-upgrade');
  const commands = job.spec.template.spec.initContainers.map(({ args }) =>
    args.join(' '),
  );
  assert.deepEqual(
    commands.map((command) =>
      /describe -n (\S+) \|\| .* create -n (\S+) --retention (\S+)$/
        .exec(command)
        ?.slice(1),
    ),
    [
      ['first', 'first', '48h'],
      ['second', 'second', '24h'],
    ],
  );
});

test('TMP-3 the applications poll a declared namespace, whose histories are gone well within 7 days', () => {
  const [job] = ofKind(temporal(), JOB).filter(
    ({ metadata }) => metadata.name === 'temporal-namespace',
  );
  const command = job?.spec.template.spec.initContainers[0]?.args.join(' ');
  const { temporal: applications } = z
    .object({ temporal: z.object({ namespace: z.string() }) })
    .parse(
      parse(readFileSync(join(root, 'charts/storyhand/values.yaml'), 'utf8')),
    );
  const [, name, hours] =
    /create -n (\S+) --retention (\d+)h$/.exec(command ?? '') ?? [];
  assert.equal(name, applications.namespace);
  // A day for the deletion itself, and one for an execution and its stored texts (WRK-68, WRK-69).
  assert.ok(Number(hours) <= 5 * 24);
});

test('TMP-4 only the applications and the controller of Worker versions reach the server from outside its namespace, at one port', () => {
  const policies = ofKind(temporal(), NETWORK_POLICY).map(({ spec }) => spec);
  const own = { matchLabels: { 'app.kubernetes.io/instance': 'temporal' } };
  const apps = {
    namespaceSelector: {
      matchLabels: { 'kubernetes.io/metadata.name': 'storyhand' },
    },
    podSelector: {
      matchExpressions: [
        {
          key: 'app.kubernetes.io/name',
          operator: 'In',
          values: ['api', 'worker'],
        },
      ],
    },
  };
  const controller = {
    namespaceSelector: {
      matchLabels: { 'kubernetes.io/metadata.name': 'worker-controller' },
    },
    podSelector: {
      matchLabels: { 'app.kubernetes.io/name': 'temporal-worker-controller' },
    },
  };
  assert.deepEqual(
    policies.map(({ podSelector, ingress }) => ({ podSelector, ingress })),
    [
      { podSelector: own, ingress: [{ from: [{ podSelector: own }] }] },
      {
        podSelector: {
          matchLabels: {
            'app.kubernetes.io/instance': 'temporal',
            'app.kubernetes.io/component': 'frontend',
          },
        },
        ingress: [{ from: [apps, controller], ports: [{ port: 7233 }] }],
      },
    ],
  );
  const exposed = temporal({ 'services.temporal.webInterface': 'true' });
  assert.ok(
    ofKind(exposed, SERVICE).every(({ spec }) => spec.type === 'ClusterIP'),
  );
  assert.ok(exposed.every(({ kind }) => !/^(Ingress|.*Route)$/.test(kind)));
});

test.each([
  ['false', false],
  ['true', true],
])(
  'TMP-4 the web interface runs where the values say so: %s',
  (value, runs) => {
    const names = ofKind(
      temporal({ 'services.temporal.webInterface': value }),
      DEPLOYMENT,
    ).map(({ metadata }) => metadata.name);
    assert.equal(names.includes('temporal-web'), runs);
  },
);

test('TMP-6 the release test asks the server for its health', () => {
  const pod = byName(temporal(), POD, 'temporal-test-cluster-health');
  assert.equal(pod.metadata.annotations['helm.sh/hook'], 'test');
  const [container] = pod.spec.containers;
  assert.deepEqual(container?.command, [
    'temporal',
    'operator',
    'cluster',
    'health',
  ]);
  assert.match(container.env[0]?.value ?? '', /^temporal-frontend:7233$/);
});

test('TMP-7 the number of history shards is the one of the values', () => {
  const { numHistoryShards } = persistence({
    'services.temporal.historyShards': '64',
  });
  assert.equal(numHistoryShards, 64);
});

test('TMP-8 the server is of the version inside the development Temporal', () => {
  const compose = readFileSync(
    join(root, '../../compose.temporal.yaml'),
    'utf8',
  );
  const image = /image: (\S+)/.exec(compose)?.[1];
  assert.ok(image);
  const { stdout, stderr } = spawnSync(
    'docker',
    ['run', '--rm', image, '--version'],
    { encoding: 'utf8' },
  );
  const development = /Server (\d+\.\d+)\./.exec(stdout)?.[1];
  assert.ok(development, stderr);
  const deployments = ofKind(temporal(), DEPLOYMENT);
  assert.ok(deployments.length > 0);
  for (const { metadata, spec } of deployments) {
    const [container] = spec.template.spec.containers;
    assert.ok(container?.image.includes(`:${development}.`), metadata.name);
  }
});

// Otherwise an attempt that began while the database was away holds the server for two minutes.
test('TMP-1 an attempt to reach the database is given up after seconds', () => {
  for (const { sql: store } of Object.values(persistence().datastores)) {
    assert.equal(store.connectAttributes.connect_timeout, '5');
  }
});

// While a new version comes in, each server runs twice.
test('the servers of Temporal together leave the applications most of the connections', () => {
  const servers = ofKind(temporal(), DEPLOYMENT).filter(({ spec }) =>
    spec.template.spec.containers.some(({ env }) =>
      env.some(({ name }) => name === 'TEMPORAL_DEFAULT_STORE_PASSWORD'),
    ),
  );
  assert.equal(servers.length, 4);
  const each = Object.values(persistence().datastores)
    .map(({ sql: { maxConns } }) => maxConns)
    .reduce((sum, value) => sum + value, 0);
  const duringUpgrade = 2 * each * servers.length;
  assert.ok(duringUpgrade <= 50, String(duringUpgrade));
});

test.todo('TMP-4 the Collector may read the counts of the server');
