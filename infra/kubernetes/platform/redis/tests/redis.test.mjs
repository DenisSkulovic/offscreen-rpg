// Specification tests of the Redis platform: platform/redis/REQUIREMENTS.md (RDS).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import { NOT_BUILT, ofRelease, render, root } from '../../../tests/render.mjs';

// Every environment renders the same charts (KUB-2); the Kind environment is the one always present.
const environment = 'kind';
const docs = (values) => ofRelease(render(environment, values), 'redis');
const config = () =>
  JSON.stringify(
    docs().filter((d) => d.kind === 'ConfigMap' || d.kind === 'Secret'),
  );

test(
  'RDS-1 one instance whose major version equals development',
  NOT_BUILT('RDS-1'),
  () => {
    const dev = /image: redis:(\d+)\./.exec(
      readFileSync(join(root, '../../compose.redis.yaml'), 'utf8'),
    )[1];
    const workloads = docs().filter(
      (d) => d.kind === 'Deployment' || d.kind === 'StatefulSet',
    );
    assert.equal(workloads.length, 1);
    assert.equal(workloads[0].spec.replicas, 1);
    assert.match(
      workloads[0].spec.template.spec.containers[0].image,
      new RegExp(`:${dev}\\.`),
    );
  },
);

test(
  'RDS-2 connections authenticate; the default user is off',
  NOT_BUILT('RDS-2'),
  () => {
    assert.match(config(), /user default off/);
  },
);

test('RDS-3 nothing is persisted', NOT_BUILT('RDS-3'), () => {
  assert.match(config(), /appendonly no/);
  assert.match(config(), /save ""/);
  assert.ok(
    !docs().some(
      (d) => d.kind === 'PersistentVolumeClaim' || d.spec?.volumeClaimTemplates,
    ),
  );
});

test(
  'RDS-4 memory is bounded and evicts least recently used keys',
  NOT_BUILT('RDS-4'),
  () => {
    const text = JSON.stringify(docs({ 'redis.maxmemory': '123mb' }));
    assert.match(text, /maxmemory 123mb/);
    assert.match(text, /maxmemory-policy allkeys-lru/);
  },
);

test(
  'RDS-5 Redis admits only the API and the Worker',
  NOT_BUILT('RDS-5'),
  () => {
    const names = docs()
      .filter((d) => d.kind === 'NetworkPolicy')
      .flatMap((p) => p.spec.ingress ?? [])
      .flatMap((r) => r.from ?? [])
      .map((f) => f.podSelector?.matchLabels?.['app.kubernetes.io/name']);
    assert.deepEqual([...new Set(names)].sort(), ['api', 'worker']);
  },
);

test(
  'RDS-6 the release test authenticates and pings',
  NOT_BUILT('RDS-6'),
  () => {
    const hook = docs().find(
      (d) => d.metadata?.annotations?.['helm.sh/hook'] === 'test',
    );
    assert.match(JSON.stringify(hook), /PING/i);
  },
);

test(
  "RDS-7 the API's user runs the rate-limit count and nothing it does not use",
  NOT_BUILT('RDS-7'),
  () => {
    assert.match(config(), /-@all/);
    for (const command of ['multi', 'exec', 'incr', 'pexpire', 'pttl']) {
      assert.match(config(), new RegExp(`\\+${command}\\b`));
    }
  },
);
