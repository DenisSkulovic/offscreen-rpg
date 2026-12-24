// Specification tests of the application workloads: charts/storyhand/REQUIREMENTS.md (WL).
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  byName,
  envNames,
  ingressSources,
  ofRelease,
  render,
} from '../../../tests/render.mjs';

// Every environment renders the same charts (KUB-2); the Kind environment is the one always present.
const environment = 'kind';
// The Worker needs Temporal and object storage; attach them as external services (KUB-4).
const WITH_WORKER = {
  'replicas.worker': 1,
  'services.temporal.mode': 'external',
  'services.temporal.external.address': 'temporal.spec.example:7233',
  'services.objectStorage.mode': 'external',
};
const apps = (values = {}) =>
  ofRelease(render(environment, { ...WITH_WORKER, ...values }), 'storyhand');
const migration = () => ofRelease(render(environment), 'storyhand-migration');
const pod = (docs, name) => byName(docs, 'Deployment', name).spec.template.spec;

test('WL-1 Web and API run as Deployments with replica counts from values', () => {
  const docs = ofRelease(
    render(environment, { 'replicas.web': 3, 'replicas.api': 2 }),
    'storyhand',
  );
  assert.equal(byName(docs, 'Deployment', 'web').spec.replicas, 3);
  assert.equal(byName(docs, 'Deployment', 'api').spec.replicas, 2);
});

test('WL-2 the Worker runs as a Deployment', () => {
  const docs = apps({ 'replicas.worker': 2 });
  assert.equal(byName(docs, 'Deployment', 'worker').spec.replicas, 2);
});

test('WL-3 rollouts never remove a ready replica first', () => {
  for (const d of apps().filter((x) => x.kind === 'Deployment')) {
    assert.equal(d.spec.strategy.type, 'RollingUpdate');
    assert.equal(
      d.spec.strategy.rollingUpdate.maxUnavailable,
      0,
      d.metadata.name,
    );
  }
});

test('WL-4 liveness and readiness are separate probes', () => {
  for (const d of apps().filter((x) => x.kind === 'Deployment')) {
    const [c] = d.spec.template.spec.containers;
    assert.ok(c.livenessProbe && c.readinessProbe, d.metadata.name);
    assert.notDeepEqual(c.livenessProbe, c.readinessProbe, d.metadata.name);
  }
});

test('WL-5 no application Pod mounts a service account token', () => {
  for (const d of [...apps(), ...migration()].filter((x) => x.spec?.template)) {
    assert.equal(
      d.spec.template.spec.automountServiceAccountToken,
      false,
      d.metadata.name,
    );
  }
});

test('WL-6 one route sends /api to the API and everything else to Web', () => {
  const docs = render(environment, {
    'gateway.name': 'spec-gateway',
    hostname: 'spec.example',
  });
  const routes = ofRelease(docs, 'storyhand').filter(
    (d) => d.kind === 'HTTPRoute',
  );
  assert.equal(routes.length, 1);
  const [route] = routes;
  assert.equal(route.spec.parentRefs[0].name, 'spec-gateway');
  assert.deepEqual(route.spec.hostnames, ['spec.example']);
  const target = (path) =>
    route.spec.rules.find((r) => r.matches?.some((m) => m.path.value === path))
      ?.backendRefs[0].name;
  assert.equal(target('/api'), 'game-api');
  assert.equal(target('/'), 'web');
  const env = byName(docs, 'Deployment', 'web').spec.template.spec.containers[0]
    .env;
  assert.equal(
    env.find((e) => e.name === 'API_INTERNAL_URL')?.value,
    'http://game-api:3001',
  );
  assert.ok(
    route.spec.rules.every(
      (r) => !r.filters?.some((f) => f.type === 'URLRewrite'),
    ),
  );
});

test('WL-7 the migration Job is its own release, from the API image', () => {
  const jobs = migration().filter((d) => d.kind === 'Job');
  assert.equal(jobs.length, 1);
  assert.ok(apps().every((d) => d.kind !== 'Job'));
  const api = pod(apps(), 'api').containers[0].image;
  assert.equal(jobs[0].spec.template.spec.containers[0].image, api);
});

test('WL-8 the migration Job is never retried automatically', () => {
  const [job] = migration().filter((d) => d.kind === 'Job');
  assert.equal(job.spec.backoffLimit, 0);
  assert.equal(job.spec.template.spec.restartPolicy, 'Never');
});

test('WL-9 WL-10 WL-11 credentials reach only the workloads that need them', () => {
  const secretsOf = (spec) =>
    spec.containers.flatMap((c) =>
      (c.env ?? []).map((e) => e.valueFrom?.secretKeyRef?.name).filter(Boolean),
    );
  const runtime = 'postgres-game-runtime';
  const migrate = 'postgres-game-migrate';
  const docs = apps();
  for (const name of ['api', 'worker']) {
    const secrets = secretsOf(pod(docs, name));
    assert.ok(secrets.includes(runtime), name);
    assert.ok(!secrets.includes(migrate), name);
  }
  assert.deepEqual(
    secretsOf(pod(docs, 'web')).filter((s) =>
      /postgres|redis|temporal|object|rabbit/.test(s),
    ),
    [],
  );
  const [job] = migration().filter((d) => d.kind === 'Job');
  assert.ok(secretsOf(job.spec.template.spec).includes(migrate));
});

test('WL-12 telemetry export follows the environment endpoint', () => {
  const off = apps({ 'telemetry.endpoint': '' });
  const on = apps({ 'telemetry.endpoint': 'http://collector:4318' });
  for (const name of ['web', 'api', 'worker']) {
    assert.ok(
      !envNames(pod(off, name).containers[0]).includes(
        'OTEL_EXPORTER_OTLP_ENDPOINT',
      ),
      name,
    );
    assert.ok(
      envNames(pod(on, name).containers[0]).includes(
        'OTEL_EXPORTER_OTLP_ENDPOINT',
      ),
      name,
    );
  }
});

test('WL-13 Web and the API admit only the Gateway; the Worker admits nothing', () => {
  const docs = render(environment);
  const policies = ofRelease(docs, 'storyhand').filter(
    (d) => d.kind === 'NetworkPolicy',
  );
  const forApp = (name) =>
    policies.filter(
      (p) =>
        p.spec.podSelector.matchLabels?.['app.kubernetes.io/name'] === name,
    );
  for (const name of ['web', 'api']) {
    const from = forApp(name)
      .flatMap((p) => p.spec.ingress ?? [])
      .flatMap((r) => r.from ?? []);
    assert.ok(from.length > 0, name);
    assert.ok(
      from.every((f) => f.namespaceSelector && f.podSelector),
      name,
    );
  }
  assert.deepEqual(
    forApp('worker').flatMap((p) => p.spec.ingress ?? []),
    [],
  );
  assert.ok(ingressSources(docs, 'storyhand'));
});

test('WL-14 the route sends no /healthz path to an application', () => {
  const [route] = apps().filter((d) => d.kind === 'HTTPRoute');
  const prefixes = route.spec.rules.flatMap((rule) =>
    (rule.matches ?? []).map((m) => ({ value: m.path.value, rule })),
  );
  const covers = (prefix, path) =>
    prefix === '/' ||
    path === prefix ||
    path.startsWith(prefix.endsWith('/') ? prefix : `${prefix}/`);
  const winner = prefixes
    .filter((p) => covers(p.value, '/healthz'))
    .sort((a, b) => b.value.length - a.value.length)[0];
  assert.ok(!winner || !(winner.rule.backendRefs ?? []).length);
});

test('WL-15 the route removes inbound trace context headers', () => {
  const [route] = apps().filter((d) => d.kind === 'HTTPRoute');
  for (const rule of route.spec.rules.filter((r) => r.backendRefs?.length)) {
    const removed = (rule.filters ?? [])
      .filter((f) => f.type === 'RequestHeaderModifier')
      .flatMap((f) => f.requestHeaderModifier.remove ?? [])
      .map((h) => h.toLowerCase());
    for (const header of ['traceparent', 'tracestate', 'baggage'])
      assert.ok(removed.includes(header), header);
  }
});

test('WL-16 each application leaves routing before SIGTERM, inside its grace period', () => {
  for (const name of ['web', 'api']) {
    const spec = pod(apps(), name);
    assert.equal(spec.terminationGracePeriodSeconds, 30, name);
    const preStop = spec.containers[0].lifecycle?.preStop;
    assert.equal(preStop?.sleep?.seconds, 5, name);
  }
});

const workerEnv = () =>
  Object.fromEntries(
    pod(apps(), 'worker').containers[0].env.map(({ name, value }) => [
      name,
      value,
    ]),
  );

test('WL-17 the Worker is given longer to stop than its drain, cancellation and cleanup', () => {
  const env = workerEnv();
  const drainMs = Number(env.WORKER_SHUTDOWN_GRACE_MS);
  const cancelMs = Number(env.WORKER_SHUTDOWN_CANCEL_MS);
  assert.equal(drainMs, 360_000);
  assert.equal(cancelMs, 30_000);
  const graceMs = pod(apps(), 'worker').terminationGracePeriodSeconds * 1000;
  assert.ok(graceMs - drainMs - cancelMs >= 30_000);
});

test('WL-18 the Worker is probed on its startup, liveness and readiness paths', () => {
  const [container] = pod(apps(), 'worker').containers;
  assert.equal(container.startupProbe.httpGet.path, '/startupz');
  assert.equal(container.livenessProbe.httpGet.path, '/livez');
  assert.equal(container.readinessProbe.httpGet.path, '/readyz');
  assert.equal(workerEnv().HEALTH_HOST, '0.0.0.0');
});

const starterDir = (docs, name) =>
  pod(docs, name).containers[0].env.find(
    (e) => e.name === 'STARTER_CONTENT_DIR',
  )?.value;

test('WL-20 the API alone receives the starter content directory an environment names', () => {
  const docs = apps({ starterContentDir: '/srv/starter' });
  assert.equal(starterDir(docs, 'api'), '/srv/starter');
  assert.equal(starterDir(docs, 'worker'), undefined);
});

test('WL-20 the API accepts the settings that the default environment gives it', async () => {
  const { readConfig, readStoryConfig } =
    await import('../../../../../apps/api/dist/src/config/env.rules.js');
  // A Secret's values are not in the chart; these have the shape the API asks for.
  const secret = { uri: 'postgres://u:p@db:5432/storyhand' };
  const env = Object.fromEntries(
    pod(apps(), 'api').containers[0].env.map(({ name, value, valueFrom }) => [
      name,
      value ?? secret[valueFrom.secretKeyRef.key] ?? 'x'.repeat(48),
    ]),
  );
  assert.ok(readConfig(env));
  assert.equal(readStoryConfig(env), undefined);
});

test('WL-19 the API trusts the Gateway as its one proxy hop', () => {
  const env = pod(apps(), 'api').containers[0].env;
  assert.equal(
    env.find((e) => e.name === 'API_TRUSTED_PROXY_HOPS')?.value,
    '1',
  );
});

const WITH_BILLING = { 'billing.enabled': true };
const repairs = (docs) => docs.filter((d) => d.kind === 'CronJob');
const repairPod = (docs) =>
  repairs(docs)[0].spec.jobTemplate.spec.template.spec;
const STRIPE = [
  'STRIPE_MEMBERSHIP_PRICE_ID',
  'STRIPE_SECRET_KEY',
  'STRIPE_WEBHOOK_SECRET',
];
const stripeEnv = (spec) =>
  spec.containers
    .flatMap((c) => c.env ?? [])
    .filter((e) => e.name.startsWith('STRIPE_'));

test('WL-21 billing gives Stripe’s settings to the API and the repair, and to nobody else', () => {
  const docs = apps(WITH_BILLING);
  for (const spec of [pod(docs, 'api'), repairPod(docs)]) {
    const settings = stripeEnv(spec);
    assert.deepEqual(settings.map((e) => e.name).sort(), STRIPE);
    for (const { name, valueFrom } of settings)
      assert.deepEqual(valueFrom.secretKeyRef, {
        name: 'storyhand-billing',
        key: name,
      });
  }
  for (const name of ['web', 'worker'])
    assert.deepEqual(stripeEnv(pod(docs, name)), [], name);
});

test('WL-21 without billing nobody has Stripe’s settings and there is no repair', () => {
  const docs = apps();
  assert.deepEqual(repairs(docs), []);
  for (const name of ['web', 'api', 'worker'])
    assert.deepEqual(stripeEnv(pod(docs, name)), [], name);
});

test('WL-10 WL-22 the billing repair runs the command of the API image and is never retried', () => {
  const docs = apps(WITH_BILLING);
  assert.equal(repairs(docs).length, 1);
  const { spec } = repairs(docs)[0].spec.jobTemplate;
  assert.equal(spec.backoffLimit, 0);
  assert.equal(repairs(docs)[0].spec.failedJobsHistoryLimit, 3);
  assert.equal(spec.template.spec.restartPolicy, 'Never');
  const [container] = spec.template.spec.containers;
  assert.equal(container.image, pod(docs, 'api').containers[0].image);
  assert.deepEqual(container.command, [
    'node',
    'packages/commerce/billing/dist/src/reconciling/reconcile.entry.js',
  ]);
  assert.equal(
    container.env.find((e) => e.name === 'DATABASE_URL').valueFrom.secretKeyRef
      .name,
    'postgres-game-runtime',
  );
});

test('WL-23 a repair starts on time or is skipped, and is over before the next is due', () => {
  const { spec } = repairs(apps(WITH_BILLING))[0];
  assert.equal(spec.schedule, '*/5 * * * *');
  assert.equal(spec.concurrencyPolicy, 'Forbid');
  assert.equal(spec.startingDeadlineSeconds, 30);
  assert.equal(spec.jobTemplate.spec.activeDeadlineSeconds, 240);
  assert.equal(
    spec.jobTemplate.spec.template.spec.terminationGracePeriodSeconds,
    10,
  );
});

test('WL-5 KUB-22 KUB-23 the billing repair meets the baseline of every workload', () => {
  const spec = repairPod(apps(WITH_BILLING));
  assert.equal(spec.automountServiceAccountToken, false);
  assert.equal(spec.securityContext.runAsNonRoot, true);
  const [{ resources, securityContext }] = spec.containers;
  assert.ok(resources.requests.cpu && resources.requests.memory);
  assert.ok(resources.limits.memory);
  assert.equal(securityContext.allowPrivilegeEscalation, false);
});
