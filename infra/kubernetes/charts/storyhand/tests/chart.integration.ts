// Specification tests of the application workloads: charts/storyhand/REQUIREMENTS.md (WL).
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, test } from 'vitest';
import { z } from 'zod';

import {
  readConfig,
  readStoryConfig,
} from '../../../../../apps/api/src/config/env.rules.ts';
import { readWorkerConfig } from '../../../../../apps/worker/src/config/env.rules.ts';
import {
  CONNECTION,
  CRON_JOB,
  DEPLOYMENT,
  HTTP_ROUTE,
  JOB,
  NETWORK_POLICY,
  POD_DISRUPTION_BUDGET,
  SERVICE,
  WORKER_DEPLOYMENT,
  type Container,
} from '../../../tests/objects.ts';
import { Network } from '../../../tests/network.ts';
import {
  applicationOf,
  byName,
  ofKind,
  ofRelease,
  podsOf,
  render,
  template,
  WITH_BILLING,
  WITH_WORKER,
} from '../../../tests/render.ts';

const APPLICATIONS = ['web', 'api', 'worker'];
const apps = (values = {}) =>
  ofRelease(render({ ...WITH_WORKER, ...values }), 'storyhand');
const migration = () => ofRelease(render(WITH_WORKER), 'storyhand-migration');
const application = (name: string) => applicationOf(apps(), name);
const worker = (objects = apps()) =>
  byName(objects, WORKER_DEPLOYMENT, 'worker').spec;

/** The migration release has one Job, and its Pod one container. */
function migrationJob() {
  const [job, ...others] = ofKind(migration(), JOB);
  assert.ok(job && others.length === 0);
  const [container] = job.spec.template.spec.containers;
  assert.ok(container);
  return { ...job.spec, container };
}
/** The one Job of the applications' release, which publishes, and its Pod's one container. */
function publication(values = {}) {
  const [job, ...others] = ofKind(apps(values), JOB);
  assert.ok(job && others.length === 0);
  const [container, ...more] = job.spec.template.spec.containers;
  assert.ok(container && more.length === 0);
  return { ...job.spec, metadata: job.metadata, container };
}
/** Billing's one CronJob, the Job it starts and that Job's one container. */
function billingRepair() {
  const repair = byName(apps(WITH_BILLING), CRON_JOB, 'billing-repair');
  const { jobTemplate, ...schedule } = repair.spec;
  const [container] = jobTemplate.spec.template.spec.containers;
  assert.ok(container);
  return { ...schedule, job: jobTemplate.spec, container };
}
/** The CronJob that clears expired sign-ins, its Job and that Job's one container. */
function expiredSignIns(values = {}) {
  const clearing = byName(apps(values), CRON_JOB, 'expired-sign-ins');
  const { jobTemplate, ...schedule } = clearing.spec;
  const [container, ...others] = jobTemplate.spec.template.spec.containers;
  assert.ok(container && others.length === 0);
  return { ...schedule, job: jobTemplate.spec, container };
}
function routeOf(objects = apps()) {
  const [route, ...others] = ofKind(objects, HTTP_ROUTE);
  assert.ok(route && others.length === 0);
  return route.spec;
}

test('WL-1 Web and the API run as Deployments, the Worker as one for each build, with replica counts from values', () => {
  const objects = apps({
    'replicas.web': '3',
    'replicas.api': '2',
    'replicas.worker': '4',
  });
  const replicas = ['web', 'api'].map(
    (name) => byName(objects, DEPLOYMENT, name).spec.replicas,
  );
  assert.deepEqual(
    [...replicas, worker(objects).deployment.replicas],
    [3, 2, 4],
  );
  // The controller makes the Worker's Deployments; the chart renders none of its own.
  assert.deepEqual(
    ofKind(objects, DEPLOYMENT)
      .map(({ metadata }) => metadata.name)
      .sort(),
    ['api', 'web'],
  );
});

/** One entry of `workers`, as values; `changed` replaces or, with undefined, leaves out. */
const workerEntry = (
  index: number,
  changed: Record<string, string | undefined> = {},
) =>
  Object.fromEntries(
    Object.entries<string | undefined>({
      name: 'worker',
      'roles[0]': 'story-play',
      'resources.requests.cpu': '100m',
      'resources.requests.memory': '384Mi',
      'resources.limits.memory': '1024Mi',
      ...changed,
    }).flatMap(([key, value]) =>
      value === undefined ? [] : [[`workers[${String(index)}].${key}`, value]],
    ),
  );

test('WL-55 by default one Worker has every role', () => {
  assert.equal(application('worker').env.get('WORKER_ROLES'), 'story-play');
});

test('WL-55 an entry of the list sets its resources and its count', () => {
  const objects = apps(
    workerEntry(0, {
      replicas: '3',
      'resources.limits.memory': '2Gi',
    }),
  );
  assert.equal(worker(objects).deployment.replicas, 3);
  assert.deepEqual(
    applicationOf(objects, 'worker').container.resources?.limits,
    { memory: '2Gi' },
  );
  const budget = objects.filter(
    ({ kind, metadata }) =>
      kind === 'PodDisruptionBudget' && metadata.name === 'worker',
  );
  assert.equal(budget.length, 1);
});

/** With billing on, a second Worker for it, beside the one with story-play. */
const SPLIT = {
  ...WITH_BILLING,
  ...workerEntry(0),
  'workers[1].name': 'billing',
  'workers[1].roles[0]': 'billing',
};
/** The Worker of SPLIT that has no story-play. */
const billingWorker = (values: Record<string, string> = {}) =>
  applicationOf(apps({ ...SPLIT, ...values }), 'worker-billing');

test('WL-55 where billing is on, the one Worker of the default list has that role too', () => {
  const { env } = applicationOf(apps(WITH_BILLING), 'worker');
  assert.equal(env.get('WORKER_ROLES'), 'story-play,billing');
});

test.each([
  [
    'billing is on and no Worker has the role',
    'workers: the role billing is in no Worker: add it to the roles of a Worker, or set billing.enabled=false',
    { ...WITH_BILLING, ...workerEntry(0) },
  ],
  [
    'a Worker has billing where billing is off',
    'workers: worker names the role billing, but billing is off: set billing.enabled=true, or remove the role',
    workerEntry(0, { 'roles[1]': 'billing' }),
  ],
  [
    'two Workers of one name',
    'workers: two Workers are named billing',
    {
      ...SPLIT,
      'workers[2].name': 'billing',
      'workers[2].roles[0]': 'billing',
    },
  ],
  [
    'no Worker has story-play',
    'workers: the role story-play is in no Worker',
    { workers: 'null' },
  ],
  [
    'two Workers have story-play',
    'workers: the role story-play is in exactly one Worker',
    { ...workerEntry(0), ...workerEntry(1, { name: 'second' }) },
  ],
  [
    'an unknown role',
    'workers: worker names the unknown role mail',
    workerEntry(0, { 'roles[1]': 'mail' }),
  ],
  [
    'a role named twice',
    'workers: worker names the role story-play twice',
    workerEntry(0, { 'roles[1]': 'story-play' }),
  ],
  [
    'a Worker without a role',
    'workers: second has no role',
    {
      ...workerEntry(0),
      ...workerEntry(1, { name: 'second', 'roles[0]': undefined }),
    },
  ],
  [
    'story-play under another name',
    'workers: the Worker with story-play is named worker',
    workerEntry(0, { name: 'writer' }),
  ],
  [
    'a Worker without resources',
    'workers: worker has no resources',
    workerEntry(0, {
      'resources.requests.cpu': undefined,
      'resources.requests.memory': undefined,
      'resources.limits.memory': undefined,
    }),
  ],
])('WL-58 WL-62 rendering refuses a list: %s', (_case, message, values) => {
  const { status, stderr } = template('kind', { ...WITH_WORKER, ...values });

  assert.notEqual(status, 0);
  assert.ok(stderr.includes(message), stderr);
});

/** Each setting of a container that comes from a Secret, with that Secret and its key. */
const keysOf = ({ env }: Container) =>
  env.flatMap(({ name, valueFrom }) =>
    valueFrom?.secretKeyRef
      ? [[name, valueFrom.secretKeyRef.name, valueFrom.secretKeyRef.key]]
      : [],
  );
/** What only the role billing asks for (WL-60), from where. */
const BILLING_KEYS = [
  ['RABBITMQ_URL', 'rabbitmq-billing-worker', 'uri'],
  ['STRIPE_SECRET_KEY', 'storyhand-billing', 'STRIPE_SECRET_KEY'],
  [
    'STRIPE_MEMBERSHIP_PRICE_ID',
    'storyhand-billing',
    'STRIPE_MEMBERSHIP_PRICE_ID',
  ],
];

test('WL-60 a Worker with both roles receives the settings of billing, one key at a time', () => {
  const { container, env } = applicationOf(apps(WITH_BILLING), 'worker');
  const billing = keysOf(container).filter(([name = '']) =>
    /^(RABBITMQ|STRIPE)_/.test(name),
  );
  assert.deepEqual(billing, BILLING_KEYS);
  assert.equal(env.get('BILLING_WORKER_DRAIN_MS'), '60000');
  // It writes stories too, so the controller runs it and it stops as such a Worker does (WL-17).
  assert.equal(env.get('WORKER_SHUTDOWN_GRACE_MS'), '360000');
});

test('WL-60 a Worker without the role billing receives none of its settings', () => {
  const { container, env } = applicationOf(apps(SPLIT), 'worker');
  const billing = [...env.keys()].filter((name) =>
    /^(RABBITMQ|STRIPE|BILLING)_/.test(name),
  );
  assert.deepEqual(billing, []);
  assert.deepEqual(
    keysOf(container).filter(([, secret]) => secret?.includes('billing')),
    [],
  );
});

test('WL-64 the API receives its own address of the broker where billing is on, and none where it is off', () => {
  const brokerOf = (values: Record<string, unknown>) =>
    keysOf(applicationOf(apps(values), 'api').container).filter(
      ([name]) => name === 'RABBITMQ_URL',
    );
  assert.deepEqual(brokerOf(WITH_BILLING), [
    ['RABBITMQ_URL', 'rabbitmq-api', 'uri'],
  ]);
  assert.deepEqual(brokerOf({}), []);
});

test.each([
  { workers: 'none', values: {}, labelled: [] },
  {
    workers: 'one with both roles',
    values: WITH_BILLING,
    labelled: ['WorkerDeployment/worker'],
  },
  {
    workers: 'one for each role',
    values: SPLIT,
    labelled: ['Deployment/worker-billing'],
  },
])(
  'WL-63 the label of the role billing is on the Pods of its Workers alone: $workers',
  ({ values, labelled }) => {
    const owners = podsOf(apps(values))
      .filter(({ labels }) => labels['storyhand.io/role-billing'] !== undefined)
      .map(({ owner, labels }) => {
        assert.equal(labels['storyhand.io/role-billing'], 'true');
        return owner;
      });
    assert.deepEqual(owners, labelled);
  },
);

test('WL-61 a Worker without story-play is a Deployment of its own, under a name that no rule admits', () => {
  const objects = apps(SPLIT);
  const { metadata, spec } = byName(objects, DEPLOYMENT, 'worker-billing');
  assert.equal(spec.strategy?.rollingUpdate?.maxUnavailable, 0);
  assert.equal(spec.replicas, 1);
  assert.equal(metadata.labels['app.kubernetes.io/name'], 'worker-billing');
  assert.equal(
    spec.template.metadata.labels['app.kubernetes.io/name'],
    'worker-billing',
  );
  // The controller runs the Worker with story-play alone.
  assert.deepEqual(
    ofKind(objects, WORKER_DEPLOYMENT).map((found) => found.metadata.name),
    ['worker'],
  );
});

test('WL-61 a Worker without story-play receives the settings of its role and no other', () => {
  const { container, env } = billingWorker();
  assert.deepEqual(
    [...env.keys()].sort(),
    [
      'BILLING_WORKER_DRAIN_MS',
      'DATABASE_URL',
      'HEALTH_HOST',
      'HEALTH_PORT',
      'NODE_ENV',
      'OTEL_EXPORTER_OTLP_ENDPOINT',
      'OTEL_SDK_DISABLED',
      'DEPLOYMENT_ENVIRONMENT',
      'RABBITMQ_URL',
      'STRIPE_MEMBERSHIP_PRICE_ID',
      'STRIPE_SECRET_KEY',
      'WORKER_ROLES',
      'WORKER_SHUTDOWN_CANCEL_MS',
      'WORKER_SHUTDOWN_CLEANUP_MS',
    ].sort(),
  );
  assert.deepEqual(container.envFrom, []);
  assert.equal(env.get('WORKER_ROLES'), 'billing');
  assert.deepEqual(
    keysOf(container).sort(),
    [['DATABASE_URL', 'postgres-game-runtime', 'uri'], ...BILLING_KEYS].sort(),
  );
});

test('WL-61 a Worker without story-play has its own small resources where its entry names none', () => {
  assert.deepEqual(billingWorker().container.resources, {
    requests: { cpu: '50m', memory: '192Mi' },
    limits: { memory: '512Mi' },
  });
});

test('WL-17 a Worker without story-play is given longer to stop than its role takes', () => {
  const { pod, env } = billingWorker();
  const drainMs = Number(env.get('BILLING_WORKER_DRAIN_MS'));
  const cancelMs = Number(env.get('WORKER_SHUTDOWN_CANCEL_MS'));
  const cleanupMs = Number(env.get('WORKER_SHUTDOWN_CLEANUP_MS'));
  assert.deepEqual([drainMs, cancelMs, cleanupMs], [60_000, 30_000, 20_000]);
  assert.equal(pod.terminationGracePeriodSeconds, 120);
});

test('WL-4 a Worker without story-play is probed on the three paths', () => {
  const { container, env } = billingWorker();
  assert.equal(container.startupProbe?.httpGet?.path, '/startupz');
  assert.equal(container.livenessProbe?.httpGet?.path, '/livez');
  assert.equal(container.readinessProbe?.httpGet?.path, '/readyz');
  assert.equal(env.get('HEALTH_HOST'), '0.0.0.0');
});

test('KUB-26 a Worker without story-play that runs twice has a budget of its own', () => {
  const budgets = ofKind(
    apps({ ...SPLIT, 'workers[1].replicas': '2' }),
    POD_DISRUPTION_BUDGET,
  ).map(({ metadata, spec }) => [
    metadata.name,
    spec.selector.matchLabels['app.kubernetes.io/name'],
  ]);
  assert.deepEqual(budgets, [['worker-billing', 'worker-billing']]);
});

test.each(APPLICATIONS)(
  'WL-3 rollouts never remove a ready replica first: %s',
  (name) => {
    const { strategy } =
      name === 'worker'
        ? worker().deployment
        : byName(apps(), DEPLOYMENT, name).spec;
    assert.equal(strategy?.type, 'RollingUpdate');
    assert.equal(strategy.rollingUpdate?.maxUnavailable, 0);
  },
);

test.each(APPLICATIONS)(
  'WL-4 liveness and readiness are separate probes: %s',
  (name) => {
    const { livenessProbe, readinessProbe } = application(name).container;
    assert.ok(livenessProbe && readinessProbe);
    assert.notDeepEqual(livenessProbe, readinessProbe);
  },
);

test('WL-5 no application Pod mounts a service account token', () => {
  const pods = podsOf([...apps(WITH_BILLING), ...migration()]);
  assert.equal(pods.length, 10);
  for (const { owner, pod } of pods) {
    assert.equal(pod.automountServiceAccountToken, false, owner);
  }
});

test('WL-6 WL-31 one route sends /api to the API and everything else to Web, which knows the API', () => {
  const objects = apps({
    'gateway.name': 'spec-gateway',
    hostname: 'spec.example',
  });
  const route = routeOf(objects);
  assert.equal(route.parentRefs[0]?.name, 'spec-gateway');
  assert.deepEqual(route.hostnames, ['spec.example']);
  const target = (path: string) =>
    route.rules.find((rule) =>
      rule.matches.some((match) => match.path.value === path),
    )?.backendRefs[0]?.name;
  assert.equal(target('/api'), 'game-api');
  assert.equal(target('/'), 'web');
  assert.equal(
    applicationOf(objects, 'web').env.get('API_INTERNAL_URL'),
    'http://game-api:3001',
  );
  const filters = route.rules.flatMap((rule) => rule.filters);
  assert.ok(filters.every((filter) => filter.type !== 'URLRewrite'));
});

test('WL-7 the migration Job is its own release, from the API image', () => {
  assert.equal(
    migrationJob().container.image,
    application('api').container.image,
  );
  const commands = ofKind(apps(), JOB).flatMap(({ spec }) =>
    spec.template.spec.containers.flatMap(({ command }) => command ?? []),
  );
  assert.ok(!commands.some((part) => part.includes('migrat')), commands.join());
});

test('WL-7 the migration Job gives the command the folder of the history', () => {
  assert.deepEqual(migrationJob().container.command, [
    'node',
    'packages/foundation/db/dist/src/migrations/migrate.entry.js',
    'tools/db-migrations/migrations',
  ]);
});

test('WL-8 the migration Job is never retried automatically', () => {
  const { activeDeadlineSeconds, backoffLimit, template } = migrationJob();
  assert.equal(activeDeadlineSeconds, 300);
  assert.equal(backoffLimit, 0);
  assert.equal(template.spec.restartPolicy, 'Never');
});

test('WL-9 WL-10 WL-11 credentials reach only the workloads that need them', () => {
  const runtime = 'postgres-game-runtime';
  const migrate = 'postgres-game-migrate';
  const secretsOf = ({ env }: Container) =>
    env.flatMap((entry) => entry.valueFrom?.secretKeyRef?.name ?? []);
  for (const name of ['api', 'worker']) {
    const secrets = secretsOf(application(name).container);
    assert.ok(secrets.includes(runtime), name);
    assert.ok(!secrets.includes(migrate), name);
  }
  assert.deepEqual(secretsOf(application('web').container), []);
  assert.ok(secretsOf(migrationJob().container).includes(migrate));
});

describe.each([
  ['disabled', undefined],
  ['external', 'http://collector:4318'],
])('WL-12 telemetry export follows the environment: %s', (mode, exported) => {
  test.each(APPLICATIONS)('%s', (name) => {
    const { env } = applicationOf(
      apps({
        'services.telemetry.mode': mode,
        'services.telemetry.external.endpoint': 'http://collector:4318',
      }),
      name,
    );
    assert.equal(env.get('OTEL_EXPORTER_OTLP_ENDPOINT'), exported);
  });
});

test('WL-13 Web admits only the Gateway, the API also Web at its port; the Worker admits nothing', () => {
  const admitted = ofKind(apps(), NETWORK_POLICY).flatMap(({ spec }) =>
    spec.ingress.map(({ from, ports }) => ({
      to: spec.podSelector,
      from,
      ports,
    })),
  );
  const gateway = {
    namespaceSelector: {
      matchLabels: { 'kubernetes.io/metadata.name': 'edge' },
    },
    podSelector: { matchLabels: { 'app.kubernetes.io/name': 'traefik' } },
  };
  const named = (name: string) => ({
    matchLabels: { 'app.kubernetes.io/name': name },
  });
  // The namespace denies every other ingress (KUB-25), the Worker's included.
  assert.deepEqual(admitted, [
    { to: named('api'), from: [gateway], ports: [{ port: 3001 }] },
    {
      to: named('api'),
      from: [{ podSelector: named('web') }],
      ports: [{ port: 3001 }],
    },
    { to: named('web'), from: [gateway], ports: [{ port: 3000 }] },
  ]);
});

const standIn = () => ofRelease(render(), 'model-stand-in');

/** The stand-in's program as the release runs it: the two files of its ConfigMap, on this machine. */
async function answering(
  run: (address: string) => Promise<void>,
): Promise<void> {
  const [files] = standIn().filter(({ kind }) => kind === 'ConfigMap');
  const data = z
    .object({ data: z.record(z.string(), z.string()) })
    .parse(files).data;
  const folder = mkdtempSync(join(tmpdir(), 'model-stand-in-'));
  for (const [name, text] of Object.entries(data)) {
    writeFileSync(join(folder, name), text);
  }
  // The script's one dependency, as the image has it.
  symlinkSync(
    join(import.meta.dirname, '../../../../development/node_modules'),
    join(folder, 'node_modules'),
  );
  const server = spawn('node', [join(folder, 'model-stand-in.ts')], {
    env: { ...process.env, PORT: '0' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  try {
    // The one chunk that it writes: its port.
    const written: unknown = await once(server.stdout, 'data');
    await run(`http://127.0.0.1:${String(written).trim()}`);
  } finally {
    server.kill();
    rmSync(folder, { recursive: true, force: true });
  }
}

test('WL-46 the model stand-in runs from the Worker image, holds no Secret and is a Service of its own', () => {
  const { pod, container } = applicationOf(standIn(), 'model-stand-in');
  assert.equal(container.image, application('worker').container.image);
  assert.deepEqual(container.envFrom, []);
  assert.deepEqual(
    container.env.filter(({ valueFrom }) => valueFrom !== undefined),
    [],
  );
  assert.ok(pod.volumes.every((volume) => !('secret' in volume)));
  const service = byName(standIn(), SERVICE, 'model-stand-in');
  assert.deepEqual(
    service.spec.ports.map(({ port }) => port),
    [8080],
  );
});

test(
  'WL-46 the stand-in answers a completion and the lookup of that generation',
  { timeout: 30_000 },
  async () => {
    await answering(async (address) => {
      const reply = await fetch(`${address}/api/v1/chat/completions`, {
        method: 'POST',
        body: JSON.stringify({
          messages: [{ role: 'user', content: '<opening-task>' }],
          tools: [{ function: { name: 'submit' } }],
        }),
      });
      assert.equal(reply.status, 200);
      const id = reply.headers.get('x-generation-id') ?? '';
      assert.match(await reply.text(), /data: \[DONE\]/);
      const found = await fetch(`${address}/api/v1/generation?id=${id}`);
      assert.equal(found.status, 200);
      assert.equal((await fetch(`${address}/other`)).status, 404);
    });
  },
);

test('WL-47 the model stand-in admits the Worker and the cost correction alone, at its port', () => {
  const policies = ofKind(standIn(), NETWORK_POLICY).map(({ spec }) => ({
    to: spec.podSelector,
    ingress: spec.ingress,
  }));
  const named = (name: string) => ({
    matchLabels: { 'app.kubernetes.io/name': name },
  });
  assert.deepEqual(policies, [
    {
      to: named('model-stand-in'),
      ingress: [
        {
          from: [
            {
              podSelector: {
                matchExpressions: [
                  {
                    key: 'app.kubernetes.io/name',
                    operator: 'In',
                    values: ['worker', 'reconcile-costs'],
                  },
                ],
              },
            },
          ],
          ports: [{ port: 8080 }],
        },
      ],
    },
  ]);
});

test('WL-37 a program reaches every address of the cluster that the chart gives it', () => {
  const values = { ...WITH_WORKER, ...WITH_BILLING };
  const objects = render(values);
  const network = new Network(
    [
      ...ofRelease(objects, 'storyhand'),
      ...ofRelease(objects, 'storyhand-migration'),
      ...ofRelease(objects, 'telemetry'),
      // The namespaces and their default deny (KUB-25).
      ...ofRelease(objects, 'base'),
    ],
    'storyhand',
  );
  const given = network.addresses();
  assert.ok(given.length > 0, 'no address of the cluster was found');
  assert.deepEqual(
    given.flatMap((address) => network.refusals(address)),
    [],
  );
});

test('WL-14 the route sends no /healthz path to an application', () => {
  const covers = (prefix: string) =>
    ['/', '/healthz'].includes(prefix.replace(/(?<=.)\/$/, ''));
  const [winner] = routeOf()
    .rules.flatMap(({ matches, backendRefs }) =>
      matches.map((match) => ({ prefix: match.path.value, backendRefs })),
    )
    .filter(({ prefix }) => covers(prefix))
    .sort((left, right) => right.prefix.length - left.prefix.length);
  assert.deepEqual(winner?.backendRefs ?? [], []);
});

test('WL-15 the route removes inbound trace context headers', () => {
  const forwarding = routeOf().rules.filter(
    (rule) => rule.backendRefs.length > 0,
  );
  assert.ok(forwarding.length > 0);
  for (const { filters } of forwarding) {
    const removed = filters
      .flatMap((filter) => filter.requestHeaderModifier?.remove ?? [])
      .map((header) => header.toLowerCase());
    for (const header of ['traceparent', 'tracestate', 'baggage']) {
      assert.ok(removed.includes(header), header);
    }
  }
});

test.each(['web', 'api'])(
  'WL-16 each application leaves routing before SIGTERM, inside its grace period: %s',
  (name) => {
    const { pod, container } = application(name);
    assert.equal(pod.terminationGracePeriodSeconds, 30);
    assert.equal(container.lifecycle?.preStop.sleep.seconds, 5);
  },
);

test('WL-17 the Worker is given longer to stop than its drain, cancellation, cleanup and telemetry', () => {
  const { pod, env } = application('worker');
  const drainMs = Number(env.get('WORKER_SHUTDOWN_GRACE_MS'));
  const cancelMs = Number(env.get('WORKER_SHUTDOWN_CANCEL_MS'));
  assert.equal(drainMs, 360_000);
  assert.equal(cancelMs, 30_000);
  const cleanupMs = Number(env.get('WORKER_SHUTDOWN_CLEANUP_MS'));
  assert.equal(cleanupMs, 20_000);
  // Sending telemetry is bounded at 5 s (OBS-14).
  const graceMs = (pod.terminationGracePeriodSeconds ?? 0) * 1000;
  assert.ok(drainMs + cancelMs + cleanupMs + 5_000 < graceMs);
});

test('WL-4 the Worker is probed on its startup, liveness and readiness paths', () => {
  const { container, env } = application('worker');
  assert.equal(container.startupProbe?.httpGet?.path, '/startupz');
  assert.equal(container.livenessProbe?.httpGet?.path, '/livez');
  assert.equal(container.readinessProbe?.httpGet?.path, '/readyz');
  assert.equal(env.get('HEALTH_HOST'), '0.0.0.0');
});

test('WL-19 the API trusts the Gateway as its one proxy hop', () => {
  assert.equal(application('api').env.get('API_TRUSTED_PROXY_HOPS'), '1');
});

test('WL-20 the API alone receives the starter content directory an environment names', () => {
  const objects = apps({ starterContentDir: '/srv/starter' });
  const directories = APPLICATIONS.map((name) =>
    applicationOf(objects, name).env.get('STARTER_CONTENT_DIR'),
  );
  assert.deepEqual(directories, [undefined, '/srv/starter', undefined]);
});

/** The values of the Secrets are not in the chart; these have the shapes the programs ask for. */
const SECRET_VALUES = new Map([
  ['DATABASE_URL', 'postgres://u:p@db:5432/storyhand'],
  ['REDIS_URL', 'redis://api:p@redis:6379'],
  ['RABBITMQ_URL', 'amqp://billing-worker:p@rabbitmq:5672/billing'],
  ['STRIPE_SECRET_KEY', 'sk_test_spec'],
  ['STRIPE_MEMBERSHIP_PRICE_ID', 'price_spec'],
  ['OBJECT_STORAGE_BUCKET', 'storyhand-worker'],
  ['OBJECT_STORAGE_REGION', 'us-east-1'],
  ['OBJECT_STORAGE_ENDPOINT', 'http://objects:8333'],
  ['OBJECT_STORAGE_FORCE_PATH_STYLE', 'true'],
]);
/** What `storyhand-worker` holds, as the release definition says (KUB-28). */
const WORKER_SECRET = {
  PAYLOAD_CODEC_KEYS: JSON.stringify({
    current: { id: 'k1', key: Buffer.alloc(32).toString('base64url') },
    previous: [],
  }),
  WRITER_ROUTES: JSON.stringify({
    live: {
      supplier: 'openrouter',
      providerId: 'openai',
      modelId: 'openai/gpt-4o-mini',
      endpoint: 'https://models.invalid/api/v1/chat/completions',
      unitPrices: {
        inputMicrousdPerMillionTokens: '1',
        outputMicrousdPerMillionTokens: '1',
      },
      maxOutputTokensPerStep: 8192,
      capMicrousd: { setup: '1', opening: '1', continuation: '1' },
    },
  }),
  MODELS_API_KEY: 'spec-key',
};

/** The environment that a container starts with, its Secrets filled in. */
const environmentOf = ({ env }: Container): Record<string, string> =>
  Object.fromEntries(
    env.map(({ name, value }) => [
      name,
      value ??
        SECRET_VALUES.get(name) ??
        new Map(Object.entries(WORKER_SECRET)).get(name) ??
        'x'.repeat(48),
    ]),
  );

test('WL-20 without a starter content directory the API receives no story setting and accepts that', () => {
  const env = environmentOf(
    applicationOf(apps({ starterContentDir: '' }), 'api').container,
  );
  assert.ok(readConfig(env));
  assert.equal(readStoryConfig(env), undefined);
});

test('WL-28 the API receives every setting of the story routes, and accepts them', () => {
  const env = environmentOf(application('api').container);
  assert.ok(readConfig(env));
  const story = readStoryConfig(env);
  assert.ok(story);
  assert.equal(story.temporal.address, 'temporal.spec.example:7233');
  assert.equal(story.temporal.taskQueue, 'story-play');
  assert.equal(env.TEMPORAL_NAMESPACE, 'storyhand');
});

test('WL-28 of the Worker’s Secret the API receives the payload keys and the writer routes alone', () => {
  const { container } = application('api');
  const keys = container.env.flatMap(({ valueFrom }) =>
    valueFrom?.secretKeyRef?.name === 'storyhand-worker'
      ? [valueFrom.secretKeyRef.key]
      : [],
  );
  assert.deepEqual(keys.sort(), ['PAYLOAD_CODEC_KEYS', 'WRITER_ROUTES']);
  // Nor does it take the whole of any Secret.
  assert.deepEqual(container.envFrom, []);
});

test('WL-28 the API has a login of its own to the bucket of the Worker', () => {
  const loginOf = (name: string) =>
    application(name)
      .container.env.filter(
        ({ name: setting }) =>
          setting.startsWith('OBJECT_STORAGE_') || setting.startsWith('AWS_'),
      )
      .map(({ name: setting, valueFrom }) => [
        setting,
        valueFrom?.secretKeyRef,
      ]);
  const from = (secret: string) =>
    [
      ['AWS_ACCESS_KEY_ID', 'accessKeyId'],
      ['AWS_SECRET_ACCESS_KEY', 'secretAccessKey'],
      ['OBJECT_STORAGE_BUCKET', 'bucket'],
      ['OBJECT_STORAGE_ENDPOINT', 'endpoint'],
      ['OBJECT_STORAGE_FORCE_PATH_STYLE', 'forcePathStyle'],
      ['OBJECT_STORAGE_REGION', 'region'],
    ].map(([setting, key]) => [setting, { name: secret, key }]);
  assert.deepEqual(loginOf('worker'), from('object-storage-worker'));
  assert.deepEqual(loginOf('api'), from('object-storage-api'));
});

test.each(['temporal', 'objectStorage', 'redis'])(
  'WL-40 the story routes do not render without %s',
  (service) => {
    const { status, stderr } = template('kind', {
      starterContentDir: '/srv/starter',
      [`services.${service}.mode`]: 'disabled',
      'replicas.worker': '0',
    });

    assert.notEqual(status, 0);
    assert.ok(stderr.includes(`starterContentDir needs ${service}`), stderr);
  },
);

/** What the image sets for the program that runs in it. */
const imageEnvironment = (application: string) =>
  Object.fromEntries(
    readFileSync(
      new URL(`../../../../images/Dockerfile.${application}`, import.meta.url),
      'utf8',
    )
      .split('\n')
      .flatMap((line) => /^ENV (\w+)=(.*)$/.exec(line)?.slice(1) ?? [])
      .reduce<[string, string][]>(
        (pairs, part, index, parts) =>
          index % 2 === 0 ? [...pairs, [part, parts[index + 1] ?? '']] : pairs,
        [],
      ),
  );

/** What the controller adds to a Worker's container from its own resource. */
const fromController = (objects: ReturnType<typeof apps>) => {
  const { workerOptions } = worker(objects);
  const connection = byName(
    objects,
    CONNECTION,
    workerOptions.connectionRef.name,
  );
  return {
    TEMPORAL_ADDRESS: connection.spec.hostPort,
    TEMPORAL_NAMESPACE: workerOptions.temporalNamespace,
  };
};

test.each([
  { services: 'attached', values: WITH_WORKER },
  { services: 'of Kind', values: {} },
])(
  'WL-26 the Worker accepts what its image, the chart and its Secret give it: $services',
  ({ values }) => {
    const objects = ofRelease(render(values), 'storyhand');
    const { container } = applicationOf(objects, 'worker');
    const config = readWorkerConfig({
      ...imageEnvironment('worker'),
      ...WORKER_SECRET,
      ...environmentOf(container),
      ...fromController(objects),
    });
    const [role] = config.roles;
    assert.ok(role?.name === 'story-play');
    assert.ok(role.settings.WORKFLOW_BUNDLE_PATH);
    assert.equal(role.settings.TEMPORAL_TASK_QUEUE, 'story-play');
  },
);

test('WL-26 a Worker with both roles accepts what the chart and its Secrets give it', () => {
  const objects = apps(WITH_BILLING);
  const { container } = applicationOf(objects, 'worker');
  const { roles } = readWorkerConfig({
    ...imageEnvironment('worker'),
    ...WORKER_SECRET,
    ...environmentOf(container),
    ...fromController(objects),
  });
  assert.deepEqual(
    roles.map(({ name }) => name),
    ['story-play', 'billing'],
  );
});

test('WL-26 a Worker without story-play accepts what its image, the chart and its Secrets give it', () => {
  const { roles } = readWorkerConfig({
    ...imageEnvironment('worker'),
    ...environmentOf(billingWorker().container),
  });
  assert.deepEqual(
    roles.map(({ name }) => name),
    ['billing'],
  );
});

/** The names of Stripe's settings in a container, each with the Secret and key it comes from. */
const stripeOf = ({ env }: Container) =>
  env
    .filter(({ name }) => name.startsWith('STRIPE_'))
    .map(({ name, valueFrom }) => [name, valueFrom?.secretKeyRef]);

/** What `stripeOf` answers for these settings, all from the one Secret. */
const fromBillingSecret = (...keys: string[]) =>
  keys.map((key) => [key, { name: 'storyhand-billing', key }]);

test('WL-21 billing gives Stripe’s webhook secret to the API alone, and nothing of Stripe to Web', () => {
  const objects = apps(WITH_BILLING);
  const { container: api } = applicationOf(objects, 'api');
  assert.deepEqual(
    stripeOf(api),
    fromBillingSecret(
      'STRIPE_SECRET_KEY',
      'STRIPE_WEBHOOK_SECRET',
      'STRIPE_MEMBERSHIP_PRICE_ID',
    ),
  );
  assert.deepEqual(stripeOf(applicationOf(objects, 'web').container), []);
  assert.deepEqual(
    stripeOf(applicationOf(objects, 'worker').container),
    fromBillingSecret('STRIPE_SECRET_KEY', 'STRIPE_MEMBERSHIP_PRICE_ID'),
  );
});

test('WL-21 the billing repair does not receive the webhook secret', () => {
  assert.deepEqual(
    stripeOf(billingRepair().container),
    fromBillingSecret('STRIPE_SECRET_KEY', 'STRIPE_MEMBERSHIP_PRICE_ID'),
  );
});

test('WL-21 without billing nobody has Stripe’s settings and there is no repair', () => {
  const scheduled = ofKind(apps(), CRON_JOB).map(
    ({ metadata }) => metadata.name,
  );
  assert.ok(!scheduled.includes('billing-repair'), scheduled.join());
  for (const name of APPLICATIONS) {
    assert.deepEqual(stripeOf(application(name).container), [], name);
  }
});

test('WL-10 WL-22 the billing repair runs the command of the API image and is never retried', () => {
  const { failedJobsHistoryLimit, job, container } = billingRepair();
  assert.equal(job.backoffLimit, 0);
  assert.equal(failedJobsHistoryLimit, 3);
  assert.equal(job.template.spec.restartPolicy, 'Never');
  assert.equal(container.image, application('api').container.image);
  assert.deepEqual(container.command, [
    'node',
    'packages/commerce/billing/dist/src/reconcile.entry.js',
  ]);
  const database = container.env.find(({ name }) => name === 'DATABASE_URL');
  assert.equal(
    database?.valueFrom?.secretKeyRef?.name,
    'postgres-game-runtime',
  );
});

test('WL-23 a repair starts on time or is skipped, and is over before the next is due', () => {
  const { job, ...repair } = billingRepair();
  assert.equal(repair.schedule, '*/5 * * * *');
  assert.equal(repair.concurrencyPolicy, 'Forbid');
  assert.equal(repair.startingDeadlineSeconds, 30);
  assert.equal(job.activeDeadlineSeconds, 240);
  assert.equal(job.template.spec.terminationGracePeriodSeconds, 10);
});

test.each([{ billing: {} }, { billing: WITH_BILLING }])(
  'WL-10 WL-38 the clearing of expired sign-ins runs the command of the API image, is never retried and gets the database alone: $billing',
  ({ billing }) => {
    const { failedJobsHistoryLimit, job, container } = expiredSignIns(billing);
    assert.equal(job.backoffLimit, 0);
    assert.equal(failedJobsHistoryLimit, 3);
    assert.equal(job.template.spec.restartPolicy, 'Never');
    assert.equal(container.image, application('api').container.image);
    assert.deepEqual(container.command, [
      'node',
      'packages/platform/authn/dist/src/clear-expired.entry.js',
    ]);
    assert.deepEqual(
      container.env.map(({ name, valueFrom }) => [
        name,
        valueFrom?.secretKeyRef?.name,
      ]),
      [
        ['NODE_ENV', undefined],
        ['DATABASE_URL', 'postgres-game-runtime'],
      ],
    );
  },
);

test('WL-39 a clearing starts on time or is skipped, and is over before the next is due', () => {
  const { job, ...clearing } = expiredSignIns();
  assert.equal(clearing.schedule, '1 * * * *');
  assert.equal(clearing.concurrencyPolicy, 'Forbid');
  assert.equal(clearing.startingDeadlineSeconds, 300);
  assert.equal(job.activeDeadlineSeconds, 600);
  assert.equal(job.template.spec.terminationGracePeriodSeconds, 10);
});

/** One of the three chores' CronJobs, its Job and that Job's one container. */
function chore(name: string) {
  const found = byName(apps(), CRON_JOB, name);
  const { jobTemplate, ...schedule } = found.spec;
  const [container, ...others] = jobTemplate.spec.template.spec.containers;
  assert.ok(container && others.length === 0);
  return { ...schedule, job: jobTemplate.spec, container };
}

const secretsOf = ({ env }: Container) =>
  env.flatMap(({ name, valueFrom }) =>
    valueFrom?.secretKeyRef ? [[name, valueFrom.secretKeyRef.name]] : [],
  );

test.each([
  {
    name: 'reconcile-costs',
    secrets: [
      ['DATABASE_URL', 'postgres-game-runtime'],
      ['WRITER_ROUTES', 'storyhand-worker'],
      ['MODELS_API_KEY', 'storyhand-worker'],
    ],
  },
  {
    name: 'clear-pictures',
    secrets: [
      ['DATABASE_URL', 'postgres-game-runtime'],
      ...[
        'AWS_ACCESS_KEY_ID',
        'AWS_SECRET_ACCESS_KEY',
        'OBJECT_STORAGE_BUCKET',
        'OBJECT_STORAGE_ENDPOINT',
        'OBJECT_STORAGE_FORCE_PATH_STYLE',
        'OBJECT_STORAGE_REGION',
      ].map((setting) => [setting, 'object-storage-worker']),
    ],
  },
  {
    name: 'erase-accounts',
    secrets: [['DATABASE_URL', 'postgres-game-runtime']],
  },
])(
  'WL-50 WL-51 WL-53 WL-54 WL-65 $name runs the command of the Worker image, is never retried and gets the settings of its work alone',
  ({ name, secrets }) => {
    const { job, container } = chore(name);
    assert.equal(job.backoffLimit, 0);
    assert.equal(job.template.spec.restartPolicy, 'Never');
    assert.equal(container.image, application('worker').container.image);
    assert.deepEqual(container.command, [
      'node',
      `apps/worker/dist/${name}.entry.js`,
    ]);
    assert.deepEqual(secretsOf(container), secrets);
  },
);

test.each([
  {
    name: 'reconcile-costs',
    schedule: '2-59/5 * * * *',
    start: 30,
    limit: 240,
  },
  {
    name: 'clear-pictures',
    schedule: '4-59/15 * * * *',
    start: 60,
    limit: 720,
  },
  // Longer than the 10 minutes of beginnings, shorter than the 30 for which an account is held.
  {
    name: 'erase-accounts',
    schedule: '13 * * * *',
    start: 300,
    limit: 1200,
  },
])(
  'WL-52 WL-65 WL-66 $name starts on time or is skipped, and is over before the next is due',
  ({ name, ...expected }) => {
    const { job, ...found } = chore(name);
    assert.equal(found.concurrencyPolicy, 'Forbid');
    assert.deepEqual(
      {
        schedule: found.schedule,
        start: found.startingDeadlineSeconds,
        limit: job.activeDeadlineSeconds,
      },
      expected,
    );
  },
);

/** The minutes of an hour in which a schedule of the forms `n`, `*\/n` and `n-59/n` is due. */
function minutesOf(schedule: string): number[] {
  const [, first, step] =
    /^(\*|\d+)(?:(?:-59)?\/(\d+))? \* \* \* \*$/u.exec(schedule) ?? [];
  assert.ok(first, schedule);
  const start = first === '*' ? 0 : Number(first);
  const minutes = [];
  for (let at = start; at < 60; at += Number(step ?? 60)) {
    minutes.push(at);
  }
  return minutes;
}

test('WL-59 no two scheduled jobs are due in the same minute', () => {
  const schedules = ofKind(apps(WITH_BILLING), CRON_JOB).map(
    ({ spec }) => spec.schedule,
  );
  assert.equal(schedules.length, 5);
  const due = schedules.flatMap(minutesOf);
  assert.equal(new Set(due).size, due.length);
});

test('WL-50 WL-51 WL-65 without a Worker there are no chores', () => {
  const scheduled = ofKind(apps({ 'replicas.worker': '0' }), CRON_JOB).map(
    ({ metadata }) => metadata.name,
  );
  assert.deepEqual(scheduled, ['expired-sign-ins']);
});

/** What the Worker is told of the two expiries, in the order of its settings. */
const expiriesOf = (values: Record<string, string>) => {
  const { env } = applicationOf(apps(values), 'worker');
  return [
    env.get('TEMPORAL_HISTORY_RETENTION'),
    env.get('TEMPORAL_PAYLOAD_EXPIRY'),
  ];
};
const DECLARED = {
  'services.temporal.external.historyRetention': '72h',
  'services.objectStorage.external.payloadExpiry': '5d',
};

test('WL-24 the Worker is told the periods that the environment declares for its external services', () => {
  assert.deepEqual(expiriesOf(DECLARED), ['72h', '5d']);
});

test.each(Object.keys(DECLARED))(
  'WL-24 a Worker beside an external service does not render without %s',
  (name) => {
    const { status, stderr } = template('kind', {
      ...WITH_WORKER,
      ...DECLARED,
      [name]: '',
    });

    assert.notEqual(status, 0);
    assert.ok(stderr.includes(`${name} is required`), stderr);
  },
);

test('WL-24 of a Temporal in the cluster the Worker is told the retention that it applies to the namespace', () => {
  const inCluster = {
    ...DECLARED,
    'services.temporal.mode': 'in-cluster',
    'services.temporal.external.historyRetention': '48h',
  };

  assert.deepEqual(expiriesOf(inCluster), ['72h', '5d']);
});
test('WL-27 the controller gives new work to the build of a new Worker, once that Worker is ready', () => {
  const objects = apps();
  // All new work moves at once, and the controller moves it only to Workers that are ready and poll.
  assert.equal(worker(objects).rollout.strategy, 'AllAtOnce');
  assert.deepEqual(fromController(objects), {
    TEMPORAL_ADDRESS: 'temporal.spec.example:7233',
    TEMPORAL_NAMESPACE: 'storyhand',
  });
  const { env } = applicationOf(objects, 'worker');
  // The controller adds these two itself.
  assert.ok(!env.has('TEMPORAL_ADDRESS') && !env.has('TEMPORAL_NAMESPACE'));
  // The name that the controller gives a Worker deployment in Temporal.
  assert.equal(env.get('WORKER_DEPLOYMENT_NAME'), 'storyhand/worker');
});

test('WL-29 the built-in Storytellers of the API image are published before the applications change', () => {
  const { metadata, container } = publication();
  assert.equal(metadata.annotations['helm.sh/hook'], 'pre-install,pre-upgrade');
  assert.equal(container.image, application('api').container.image);
  assert.deepEqual(container.command, [
    'node',
    'tools/storyteller-publish/dist/src/cli.js',
    'publish',
    'content/storyteller',
    '--operator',
    'release',
  ]);
});

test('WL-45 a failed publication stays to be read until the next attempt, and none runs on', () => {
  const { metadata, backoffLimit, activeDeadlineSeconds, template } =
    publication();
  assert.equal(
    metadata.annotations['helm.sh/hook-delete-policy'],
    'before-hook-creation',
  );
  assert.equal(backoffLimit, 0);
  assert.equal(activeDeadlineSeconds, 300);
  assert.equal(template.spec.restartPolicy, 'Never');
});

test('WL-10 WL-29 the publication of the Storytellers receives the runtime credential alone', () => {
  const { container } = publication(WITH_BILLING);
  assert.deepEqual(
    container.env.map(({ name, valueFrom }) => [
      name,
      valueFrom?.secretKeyRef?.name,
    ]),
    [['DATABASE_URL', 'postgres-game-runtime']],
  );
});
test.todo('WL-8 a failed migration Job stays until it is removed');
test.each(['in-cluster', 'external'])(
  'WL-35 the API and the Worker each receive the address of Redis with their own user: %s',
  (mode) => {
    const objects = render({ ...WITH_WORKER, 'services.redis.mode': mode });
    for (const name of ['api', 'worker']) {
      const setting = applicationOf(objects, name).container.env.find(
        (entry) => entry.name === 'REDIS_URL',
      );
      assert.deepEqual(setting?.valueFrom?.secretKeyRef, {
        name: `redis-${name}`,
        key: 'uri',
      });
    }
  },
);

test('WL-35 without Redis no program is told of one', () => {
  // The story routes need Redis (WL-40), so this environment has none of them.
  const objects = render({
    ...WITH_WORKER,
    starterContentDir: '',
    'services.redis.mode': 'disabled',
  });
  for (const name of ['api', 'worker']) {
    assert.ok(!applicationOf(objects, name).env.has('REDIS_URL'), name);
  }
});
test('WL-36 each build of the Worker has a name of its own, which the controller takes from its Pod', () => {
  const objects = apps();
  const { container } = applicationOf(objects, 'worker');
  const build = container.env.find(({ name }) => name === 'WORKER_BUILD_ID');
  assert.deepEqual(build?.valueFrom?.fieldRef, {
    fieldPath: "metadata.labels['temporal.io/build-id']",
  });
  // The controller names a build after the whole Pod template, settings included; a fixed name would
  // change a running Worker in place.
  assert.equal(worker(objects).workerOptions.unsafeCustomBuildID, undefined);
});

test('WL-48 a drained build is scaled down at once, and its Deployment removed an hour later', () => {
  assert.deepEqual(worker().sunset, {
    scaledownDelay: '0s',
    deleteDelay: '1h',
  });
});
