// Specification tests of release observability: platform/observability/REQUIREMENTS.md (OBR).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { test } from 'vitest';
import { parse } from 'yaml';
import { z } from 'zod';

import { NETWORK_POLICY, VOLUME_CLAIM } from '../../../tests/objects.ts';
import {
  applicationOf,
  containersOf,
  ofKind,
  ofRelease,
  podsOf,
  render,
  root,
  template,
  WITH_WORKER,
} from '../../../tests/render.ts';

const GROUP = join(root, '../platform/observability/dev/collector.yaml');
const BACKEND = 'http://backend.spec.example:4317';
const IN_CLUSTER = {
  ...WITH_WORKER,
  'environment.name': 'spec',
  'services.telemetry.mode': 'in-cluster',
  'services.telemetry.backend.endpoint': BACKEND,
};

const pipeline = z.object({
  receivers: z.array(z.string()),
  processors: z.array(z.string()),
  exporters: z.array(z.string()),
});
const configuration = z.object({
  processors: z.record(z.string(), z.unknown()),
  exporters: z.record(
    z.string(),
    z.object({
      endpoint: z.string(),
      sending_queue: z.object({
        enabled: z.boolean(),
        sizer: z.string(),
        queue_size: z.number(),
        block_on_overflow: z.boolean(),
        storage: z.string().optional(),
      }),
    }),
  ),
  service: z.object({ pipelines: z.record(z.string(), pipeline) }),
});

function collector() {
  const objects = ofRelease(render(IN_CLUSTER), 'telemetry');
  const [map, ...others] = objects.filter(({ kind }) => kind === 'ConfigMap');
  assert.ok(map && others.length === 0);
  const { data } = z
    .object({ data: z.object({ relay: z.string() }) })
    .parse(map);
  const [pod, ...morePods] = podsOf(objects);
  assert.ok(pod && morePods.length === 0);
  return {
    objects,
    pod: pod.pod,
    config: configuration.parse(parse(data.relay)),
  };
}

test('OBR-1 every application sends to the one Collector, which admits them and the two chores alone', () => {
  for (const name of ['web', 'api', 'worker']) {
    const { env } = applicationOf(render(IN_CLUSTER), name);
    assert.equal(
      env.get('OTEL_EXPORTER_OTLP_ENDPOINT'),
      'http://telemetry-collector.telemetry.svc:4317',
      name,
    );
  }
  const admitted = ofKind(collector().objects, NETWORK_POLICY).flatMap(
    ({ spec }) => spec.ingress,
  );
  assert.deepEqual(admitted, [
    {
      ports: [{ port: 4317, protocol: 'TCP' }],
      from: [
        {
          namespaceSelector: {
            matchLabels: { 'kubernetes.io/metadata.name': 'storyhand' },
          },
          podSelector: {
            matchExpressions: [
              {
                key: 'app.kubernetes.io/name',
                operator: 'In',
                values: [
                  'web',
                  'api',
                  'worker',
                  'reconcile-costs',
                  'clear-pictures',
                  'erase-accounts',
                ],
              },
            ],
          },
        },
        {
          namespaceSelector: {
            matchLabels: { 'kubernetes.io/metadata.name': 'storyhand' },
          },
          podSelector: {
            matchLabels: { 'storyhand.io/role-billing': 'true' },
          },
        },
      ],
    },
  ]);
});

test('OBR-3 every signal goes to the endpoint in values, and nothing is stored in the cluster', () => {
  const { objects, config, pod } = collector();
  const { pipelines } = config.service;
  assert.deepEqual(Object.keys(pipelines).sort(), [
    'logs',
    'metrics',
    'traces',
  ]);
  for (const [signal, { exporters }] of Object.entries(pipelines)) {
    assert.deepEqual(
      exporters.map((name) => config.exporters[name]?.endpoint),
      [BACKEND],
      signal,
    );
  }
  assert.deepEqual(ofKind(objects, VOLUME_CLAIM), []);
  assert.ok(pod.volumes.every((volume) => 'configMap' in volume));
});

test('OBR-3 a Collector without a backend refuses to render', () => {
  const { status, stderr } = template('kind', {
    ...IN_CLUSTER,
    'services.telemetry.backend.endpoint': '',
  });
  assert.notEqual(status, 0);
  assert.match(stderr, /services\.telemetry\.backend\.endpoint is required/);
});

test('OBR-4 only signals that carry the name of the environment are let in', () => {
  const [container] = containersOf(collector().pod);
  const env = new Map(container?.env.map(({ name, value }) => [name, value]));
  assert.equal(env.get('DEPLOYMENT'), 'spec');
  for (const name of ['web', 'api', 'worker']) {
    const application = applicationOf(render(IN_CLUSTER), name);
    assert.equal(application.env.get('DEPLOYMENT_ENVIRONMENT'), 'spec', name);
  }
});

test('OBR-4 a Collector without the name of its environment refuses to render', () => {
  const { status, stderr } = template('kind', {
    ...IN_CLUSTER,
    'environment.name': '',
  });
  assert.notEqual(status, 0);
  assert.match(stderr, /environment\.name is required/);
});

test('OBR-5 what waits for the backend is in a queue in memory, of limited size, that nobody waits for', () => {
  const { config } = collector();
  // Each signal has a queue of its own in the same exporter, so three can be full at once.
  const signals = Object.keys(config.service.pipelines).length;
  for (const { sending_queue: queue } of Object.values(config.exporters)) {
    assert.equal(queue.enabled, true);
    assert.equal(queue.sizer, 'bytes');
    assert.ok(queue.queue_size > 0);
    assert.ok(queue.queue_size * signals <= 32 * 1024 * 1024);
    assert.equal(queue.block_on_overflow, false);
    assert.equal(queue.storage, undefined);
  }
});

test('OBR-8 only what the group declares is sent on, from the one list', () => {
  const { config } = collector();
  const group = configuration
    .pick({ processors: true })
    .parse(parse(readFileSync(GROUP, 'utf8')));
  const admission = [
    'transform/declare',
    'filter/admission',
    'transform/sanitize',
  ];
  for (const name of admission) {
    assert.ok(group.processors[name], name);
    assert.deepEqual(config.processors[name], group.processors[name], name);
  }
  for (const [signal, { processors }] of Object.entries(
    config.service.pipelines,
  )) {
    assert.deepEqual(
      processors.filter((name) => admission.includes(name)),
      admission,
      signal,
    );
  }
});

test.todo(
  'OBR-2 the Collector gathers cluster state, kubelet metrics and container logs',
);
test.todo('OBR-3 the Collector sends the credential of the backend');
test.todo('OBR-6 only the log collector uses host paths');
test.todo(
  'OBR-9 the backend of a release raises the alerts of its environment',
);
