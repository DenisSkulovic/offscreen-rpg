// Specification tests of the PostgreSQL platform: platform/postgres/REQUIREMENTS.md (PG).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { test } from 'vitest';

import {
  DATABASE,
  DATABASE_CLUSTER,
  DEPLOYMENT,
  NETWORK_POLICY,
  SCHEDULED_BACKUP,
} from '../../../tests/objects.ts';
import {
  ofKind,
  ofRelease,
  podsOf,
  render,
  root,
  WITH_BACKUP,
  WITH_BILLING,
  WITH_WORKER,
} from '../../../tests/render.ts';

// Temporal in the cluster adds its role and databases (PG-4, PG-5).
const WITH_TEMPORAL = { 'services.temporal.mode': 'in-cluster' };
const postgres = (values = {}) => ofRelease(render(values), 'postgres');
function clusterOf(values = {}) {
  const [cluster, ...others] = ofKind(postgres(values), DATABASE_CLUSTER);
  assert.ok(cluster && others.length === 0);
  return cluster.spec;
}

test('PG-1 the operator and one cluster with the instance count from values', () => {
  const values = { 'postgres.instances': '3' };
  const operator = ofRelease(render(values), 'cloudnative-pg');
  assert.equal(ofKind(operator, DEPLOYMENT).length, 1);
  assert.equal(clusterOf(values).instances, 3);
});

test('PG-2 the major version equals the development database', () => {
  const compose = readFileSync(join(root, '../../compose.yaml'), 'utf8');
  const development = /image: postgres:(\d+)\./.exec(compose)?.[1];
  assert.ok(development);
  assert.match(clusterOf().imageName, new RegExp(`:${development}\\.\\d+`));
});

test('PG-4 one unprivileged login role per consumer, passwords from Secrets', () => {
  const { roles } = clusterOf(WITH_TEMPORAL).managed;
  assert.deepEqual(roles.map((role) => role.name).sort(), [
    'game_migrate',
    'game_runtime',
    'temporal',
  ]);
  for (const role of roles) {
    assert.equal(role.login, true, role.name);
    assert.ok(!role.superuser && !role.createrole && !role.createdb, role.name);
    assert.ok(role.passwordSecret.name, role.name);
  }
});

test('PG-5 databases are owned by their consumer roles', () => {
  const owners = ofKind(postgres(WITH_TEMPORAL), DATABASE).map(({ spec }) => [
    spec.name,
    spec.owner,
  ]);
  assert.deepEqual(Object.fromEntries(owners), {
    storyhand: 'game_migrate',
    temporal: 'temporal',
    temporal_visibility: 'temporal',
  });
});

/** The statements that say what everyone and the runtime role may do in the application database. */
function runtimeRights(statements: readonly string[], database: string) {
  return statements
    .map((statement) => statement.replaceAll(/\s+/g, ' ').trim())
    .filter((statement) => /(FROM PUBLIC|TO game_runtime)$/.test(statement))
    .filter((statement) => !/ON DATABASE (postgres|template1) /.test(statement))
    .map((statement) => statement.replace(`DATABASE ${database} `, 'DATABASE '))
    .sort();
}

test('PG-17 the runtime role gets the rights it has in a development database', () => {
  const development = readFileSync(
    join(root, '../development/postgres-init.sh'),
    'utf8',
  ).replaceAll(/^\s*(--|#).*$/gm, '');
  const expected = runtimeRights(development.split(';'), 'game');
  // Everyone's rights on the database and the schema; then those of the runtime role on the
  // database, the schema, tables and sequences.
  assert.equal(expected.length, 6);
  const { postInitApplicationSQL } = clusterOf().bootstrap.initdb;
  assert.deepEqual(
    runtimeRights(postInitApplicationSQL, 'storyhand'),
    expected,
  );
});

test('PG-16 no application role reaches a Temporal database, nor Temporal the application database', () => {
  const { bootstrap, postgresql } = clusterOf(WITH_TEMPORAL);
  const refused = ['0.0.0.0/0', '::/0'].map(
    (network) =>
      `host temporal,temporal_visibility game_migrate,game_runtime ${network} reject`,
  );
  for (const rule of refused) {
    assert.ok(postgresql.pg_hba.includes(rule), rule);
  }
  // Only the owner and the roles granted it may connect once everyone may not (PG-17).
  assert.ok(
    bootstrap.initdb.postInitApplicationSQL.includes(
      'REVOKE CONNECT, TEMPORARY ON DATABASE storyhand FROM PUBLIC',
    ),
  );
});

/** The programs of the applications that the policy admits. */
const APPLICATION_USERS = ['api', 'worker', 'migration', 'billing-repair'];
/** Every Pod of a namespace, or those of it that `podSelector` names. */
const namespace = (name: string, podSelector?: object) => ({
  namespaceSelector: { matchLabels: { 'kubernetes.io/metadata.name': name } },
  ...(podSelector && { podSelector }),
});

test.each([
  { mode: 'disabled', temporal: [] },
  { mode: 'in-cluster', temporal: [namespace('temporal')] },
])(
  'PG-7 the database admits only its consumers and the operator: Temporal $mode',
  ({ mode, temporal }) => {
    const [policy, ...others] = ofKind(
      postgres({ 'services.temporal.mode': mode }),
      NETWORK_POLICY,
    );
    assert.ok(policy && others.length === 0);
    const applications = namespace('storyhand', {
      matchExpressions: [
        {
          key: 'app.kubernetes.io/name',
          operator: 'In',
          values: APPLICATION_USERS,
        },
      ],
    });
    // The other instances of the cluster, and the release test (PG-11).
    const own = [
      { podSelector: { matchLabels: { 'cnpg.io/cluster': 'postgres' } } },
      {
        podSelector: {
          matchLabels: { 'app.kubernetes.io/name': 'postgres-test' },
        },
      },
    ];
    assert.deepEqual(
      policy.spec.ingress.flatMap((rule) => rule.from ?? [{ everyone: true }]),
      [applications, ...temporal, namespace('cnpg-system'), ...own],
    );
  },
);

test('PG-7 every program of the applications that uses the database is admitted', () => {
  const users = podsOf(render({ ...WITH_WORKER, ...WITH_BILLING }))
    .filter(({ pod }) =>
      pod.containers.some(({ env }) =>
        env.some(({ name }) => name === 'DATABASE_URL'),
      ),
    )
    .map(({ labels }) => labels['app.kubernetes.io/name']);
  assert.deepEqual(users.sort(), [...APPLICATION_USERS].sort());
});

test('PG-8 WAL is archived and base backups are scheduled to object storage', () => {
  assert.ok(
    clusterOf(WITH_BACKUP).plugins.some((plugin) => plugin.isWALArchiver),
  );
  assert.equal(ofKind(postgres(WITH_BACKUP), SCHEDULED_BACKUP).length, 1);
});

test('PG-9 backup retention is a value', () => {
  const objects = postgres({
    ...WITH_BACKUP,
    'postgres.backup.retention': '9d',
  });
  assert.match(JSON.stringify(objects), /"retentionPolicy":"9d"/);
});

test('PG-11 the release test runs a query as the runtime role', () => {
  const hooks = postgres().filter(
    ({ metadata }) => metadata.annotations['helm.sh/hook'] === 'test',
  );
  assert.equal(hooks.length, 1);
  assert.match(JSON.stringify(hooks[0]), /game-runtime/);
});

test.each(['0.0.0.0/0', '::/0'])(
  'PG-15 the server refuses unencrypted connections: %s',
  (network) => {
    assert.ok(
      clusterOf().postgresql.pg_hba.includes(
        `hostnossl all all ${network} reject`,
      ),
    );
  },
);
