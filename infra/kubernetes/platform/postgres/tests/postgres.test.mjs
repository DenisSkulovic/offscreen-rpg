// Specification tests of the PostgreSQL platform: platform/postgres/REQUIREMENTS.md (PG).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import { NOT_BUILT, ofRelease, render, root } from '../../../tests/render.mjs';

// Every environment renders the same charts (KUB-2); the Kind environment is the one always present.
const environment = 'kind';
const cnpg = (d) => d.apiVersion?.startsWith('postgresql.cnpg.io/');
const cluster = (values) =>
  ofRelease(render(environment, values), 'postgres').find(
    (d) => cnpg(d) && d.kind === 'Cluster',
  );

test(
  'PG-1 the operator and one cluster with the instance count from values',
  NOT_BUILT('PG-1'),
  () => {
    const docs = render(environment, { 'postgres.instances': 3 });
    assert.ok(
      ofRelease(docs, 'cloudnative-pg').some((d) => d.kind === 'Deployment'),
    );
    const clusters = ofRelease(docs, 'postgres').filter(
      (d) => cnpg(d) && d.kind === 'Cluster',
    );
    assert.equal(clusters.length, 1);
    assert.equal(clusters[0].spec.instances, 3);
  },
);

test(
  'PG-2 the major version equals the development database',
  NOT_BUILT('PG-2'),
  () => {
    const dev = /image: postgres:(\d+)\./.exec(
      readFileSync(join(root, '../../compose.yaml'), 'utf8'),
    )[1];
    assert.match(cluster().spec.imageName, new RegExp(`:${dev}\\.\\d+`));
  },
);

test(
  'PG-4 one unprivileged login role per consumer, passwords from Secrets',
  NOT_BUILT('PG-4'),
  () => {
    const roles = cluster().spec.managed.roles;
    assert.deepEqual(roles.map((r) => r.name).sort(), [
      'app_migration',
      'app_runtime',
      'temporal',
    ]);
    for (const r of roles) {
      assert.equal(r.login, true, r.name);
      assert.ok(!r.superuser && !r.createrole && !r.createdb, r.name);
      assert.ok(r.passwordSecret?.name, r.name);
    }
  },
);

test(
  'PG-5 databases are owned by their consumer roles',
  NOT_BUILT('PG-5'),
  () => {
    const docs = ofRelease(render(environment), 'postgres').filter(
      (d) => cnpg(d) && d.kind === 'Database',
    );
    const owner = Object.fromEntries(
      docs.map((d) => [d.spec.name, d.spec.owner]),
    );
    assert.equal(owner.storyhand, 'app_migration');
    assert.equal(owner.temporal, 'temporal');
    assert.equal(owner.temporal_visibility, 'temporal');
  },
);

test(
  'PG-7 the database admits only its consumers and the operator',
  NOT_BUILT('PG-7'),
  () => {
    const policies = ofRelease(render(environment), 'postgres').filter(
      (d) => d.kind === 'NetworkPolicy',
    );
    const from = policies
      .flatMap((p) => p.spec.ingress ?? [])
      .flatMap((r) => r.from ?? []);
    assert.ok(from.length > 0);
    assert.ok(from.every((f) => f.podSelector || f.namespaceSelector));
    assert.ok(from.every((f) => !f.ipBlock));
  },
);

test(
  'PG-8 WAL is archived and base backups are scheduled to object storage',
  NOT_BUILT('PG-8'),
  () => {
    const docs = ofRelease(render(environment), 'postgres');
    const c = docs.find((d) => cnpg(d) && d.kind === 'Cluster');
    assert.ok(
      c.spec.plugins?.some((p) => p.isWALArchiver) ||
        c.spec.backup?.barmanObjectStore,
    );
    assert.ok(docs.some((d) => cnpg(d) && d.kind === 'ScheduledBackup'));
  },
);

test('PG-9 backup retention is a value', NOT_BUILT('PG-9'), () => {
  const docs = ofRelease(
    render(environment, { 'postgres.backup.retention': '9d' }),
    'postgres',
  );
  assert.match(JSON.stringify(docs), /"retentionPolicy":"9d"/);
});

test(
  'PG-11 the release test runs a query as the runtime role',
  NOT_BUILT('PG-11'),
  () => {
    const hooks = ofRelease(render(environment), 'postgres').filter(
      (d) => d.metadata?.annotations?.['helm.sh/hook'] === 'test',
    );
    assert.equal(hooks.length, 1);
    assert.match(JSON.stringify(hooks[0]), /app-runtime/);
  },
);

test(
  'PG-12 the cluster is kept when its release is removed',
  NOT_BUILT('PG-12'),
  () => {
    assert.equal(
      cluster().metadata.annotations?.['helm.sh/resource-policy'],
      'keep',
    );
  },
);
