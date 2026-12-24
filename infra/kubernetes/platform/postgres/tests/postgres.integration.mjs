// Specification tests of the PostgreSQL platform: platform/postgres/REQUIREMENTS.md (PG).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import { ofRelease, render, root } from '../../../tests/render.mjs';

// Every environment renders the same charts (KUB-2); the Kind environment is the one always present.
const environment = 'kind';
// Temporal in the cluster adds its role and databases (PG-4, PG-5).
const WITH_TEMPORAL = { 'services.temporal.mode': 'in-cluster' };
// Backups need an S3 destination, which the Kind environment does not have yet.
const WITH_BACKUP = {
  'postgres.backup.enabled': true,
  'postgres.backup.destinationPath': 's3://spec-backups/postgres',
};
const cnpg = (d) => d.apiVersion?.startsWith('postgresql.cnpg.io/');
const cluster = (values) =>
  ofRelease(render(environment, values), 'postgres').find(
    (d) => cnpg(d) && d.kind === 'Cluster',
  );

test('PG-1 the operator and one cluster with the instance count from values', () => {
  const docs = render(environment, { 'postgres.instances': 3 });
  assert.ok(
    ofRelease(docs, 'cloudnative-pg').some((d) => d.kind === 'Deployment'),
  );
  const clusters = ofRelease(docs, 'postgres').filter(
    (d) => cnpg(d) && d.kind === 'Cluster',
  );
  assert.equal(clusters.length, 1);
  assert.equal(clusters[0].spec.instances, 3);
});

test('PG-2 the major version equals the development database', () => {
  const dev = /image: postgres:(\d+)\./.exec(
    readFileSync(join(root, '../../compose.yaml'), 'utf8'),
  )[1];
  assert.match(cluster().spec.imageName, new RegExp(`:${dev}\\.\\d+`));
});

test('PG-4 one unprivileged login role per consumer, passwords from Secrets', () => {
  const roles = ofRelease(render(environment, WITH_TEMPORAL), 'postgres').find(
    (d) => cnpg(d) && d.kind === 'Cluster',
  ).spec.managed.roles;
  assert.deepEqual(roles.map((r) => r.name).sort(), [
    'game_migrate',
    'game_runtime',
    'temporal',
  ]);
  for (const r of roles) {
    assert.equal(r.login, true, r.name);
    assert.ok(!r.superuser && !r.createrole && !r.createdb, r.name);
    assert.ok(r.passwordSecret?.name, r.name);
  }
});

test('PG-5 databases are owned by their consumer roles', () => {
  const docs = ofRelease(render(environment, WITH_TEMPORAL), 'postgres').filter(
    (d) => cnpg(d) && d.kind === 'Database',
  );
  const owner = Object.fromEntries(
    docs.map((d) => [d.spec.name, d.spec.owner]),
  );
  assert.equal(owner.storyhand, 'game_migrate');
  assert.equal(owner.temporal, 'temporal');
  assert.equal(owner.temporal_visibility, 'temporal');
});

test('PG-7 the database admits only its consumers and the operator', () => {
  const policies = ofRelease(render(environment), 'postgres').filter(
    (d) => d.kind === 'NetworkPolicy',
  );
  const from = policies
    .flatMap((p) => p.spec.ingress ?? [])
    .flatMap((r) => r.from ?? []);
  assert.ok(from.length > 0);
  assert.ok(from.every((f) => f.podSelector || f.namespaceSelector));
  assert.ok(from.every((f) => !f.ipBlock));
});

test('PG-7 every program of the applications that uses the database is admitted', () => {
  const docs = render(environment, {
    'billing.enabled': true,
    'replicas.worker': 1,
    'services.temporal.mode': 'external',
    'services.temporal.external.address': 'temporal.spec.example:7233',
    'services.objectStorage.mode': 'external',
  });
  const users = docs
    .map((d) => d.spec?.jobTemplate?.spec.template ?? d.spec?.template)
    .filter((t) =>
      t?.spec?.containers?.some((c) =>
        c.env?.some((e) => e.name === 'DATABASE_URL'),
      ),
    )
    .map((t) => t.metadata.labels['app.kubernetes.io/name']);
  const admitted = ofRelease(docs, 'postgres')
    .filter((d) => d.kind === 'NetworkPolicy')
    .flatMap((p) => p.spec.ingress)
    .flatMap((r) => r.from)
    .flatMap((f) => f.podSelector?.matchExpressions ?? [])
    .flatMap((e) => e.values);
  assert.deepEqual(users.sort(), admitted.sort());
});

test('PG-15 the server refuses unencrypted connections', () => {
  const rules = cluster().spec.postgresql.pg_hba ?? [];
  for (const network of ['0.0.0.0/0', '::/0']) {
    assert.ok(
      rules.includes(`hostnossl all all ${network} reject`),
      `rejects unencrypted connections from ${network}`,
    );
  }
});

test('PG-8 WAL is archived and base backups are scheduled to object storage', () => {
  const docs = ofRelease(render(environment, WITH_BACKUP), 'postgres');
  const c = docs.find((d) => cnpg(d) && d.kind === 'Cluster');
  assert.ok(
    c.spec.plugins?.some((p) => p.isWALArchiver) ||
      c.spec.backup?.barmanObjectStore,
  );
  assert.ok(docs.some((d) => cnpg(d) && d.kind === 'ScheduledBackup'));
});

test('PG-9 backup retention is a value', () => {
  const docs = ofRelease(
    render(environment, { ...WITH_BACKUP, 'postgres.backup.retention': '9d' }),
    'postgres',
  );
  assert.match(JSON.stringify(docs), /"retentionPolicy":"9d"/);
});

test('PG-11 the release test runs a query as the runtime role', () => {
  const hooks = ofRelease(render(environment), 'postgres').filter(
    (d) => d.metadata?.annotations?.['helm.sh/hook'] === 'test',
  );
  assert.equal(hooks.length, 1);
  assert.match(JSON.stringify(hooks[0]), /game-runtime/);
});
