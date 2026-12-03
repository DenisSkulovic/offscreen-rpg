import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { helmTemplate, parseHelmJsonDocuments } from './helpers/helm-render.mjs';
import { deriveDevWorkloadBindings } from './helpers/dev-bindings.mjs';
import { normalizeReleaseDocument } from './helpers/normalize.mjs';

const testsRoot = dirname(fileURLToPath(import.meta.url));
const releaseBaseline = JSON.parse(readFileSync(join(testsRoot, 'fixtures/release-baseline.json'), 'utf8'));
const RETIRED_RELEASE_WORKER_DEPLOYMENTS = new Set(['game-control', 'game-executor', 'game-relay']);

const WORKER_DEPLOYMENT = {
  namespace: 'lab-worker-probe',
  image: 'offscreen-worker-probe:verify',
  role: 'temporal-probe',
  temporalAddress: 'temporal-frontend.lab-temporal.svc.cluster.local:7233',
  temporalNamespace: 'lab-temporal',
  temporalTaskQueue: 'offscreen-worker-probe',
};

function renderWorker(overlay = {}) {
  const result = helmTemplate({
    profile: 'release',
    overlay: { section: 'worker', workerDeployment: WORKER_DEPLOYMENT, ...overlay },
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return parseHelmJsonDocuments(result.stdout);
}

function renderReleaseAll() {
  const result = helmTemplate({ profile: 'release', overlay: { section: 'all' } });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return parseHelmJsonDocuments(result.stdout);
}

function refuse(overlay, pattern) {
  const result = helmTemplate({ profile: 'release', overlay });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr || result.stdout, pattern);
}

const workerDoc = (docs) => docs.find((d) => d.kind === 'Deployment' && d.metadata?.name === 'game-worker');

test('worker section renders exactly one canonical Deployment', () => {
  const docs = renderWorker();
  assert.equal(docs.length, 1);
  const deployment = workerDoc(docs);
  assert.equal(deployment.metadata.namespace, WORKER_DEPLOYMENT.namespace);
  assert.equal(deployment.metadata.name, 'game-worker');
  assert.equal(deployment.spec.replicas, 1);
  assert.deepEqual(deployment.spec.selector.matchLabels, { app: 'game-worker' });
  assert.equal(deployment.spec.revisionHistoryLimit, 2);
});

test('worker container uses image CMD, env, probes, resources and security', () => {
  const deployment = workerDoc(renderWorker());
  const pod = deployment.spec.template.spec;
  const c = pod.containers[0];
  assert.equal(pod.containers.length, 1);
  assert.equal(c.name, 'worker');
  assert.equal(c.image, WORKER_DEPLOYMENT.image);
  assert.equal(c.imagePullPolicy, 'Never');
  assert.equal(c.command, undefined);
  assert.deepEqual(c.ports, [{ name: 'health', containerPort: 3003 }]);
  assert.deepEqual(c.env.map((e) => e.name).sort(), [
    'TEMPORAL_ADDRESS',
    'TEMPORAL_NAMESPACE',
    'TEMPORAL_TASK_QUEUE',
    'WORKER_HEALTH_HOST',
    'WORKER_HEALTH_PORT',
    'WORKER_ROLE',
    'WORKER_SHUTDOWN_TIMEOUT_MS',
    'WORKER_STARTUP_TIMEOUT_MS',
  ]);
  const envOf = (name) => c.env.find((e) => e.name === name)?.value;
  assert.equal(envOf('WORKER_ROLE'), 'temporal-probe');
  assert.equal(envOf('WORKER_HEALTH_HOST'), '0.0.0.0');
  assert.equal(envOf('WORKER_HEALTH_PORT'), '3003');
  assert.equal(envOf('WORKER_STARTUP_TIMEOUT_MS'), '90000');
  assert.equal(envOf('WORKER_SHUTDOWN_TIMEOUT_MS'), '35000');
  assert.equal(envOf('TEMPORAL_ADDRESS'), WORKER_DEPLOYMENT.temporalAddress);
  assert.equal(envOf('TEMPORAL_NAMESPACE'), WORKER_DEPLOYMENT.temporalNamespace);
  assert.equal(envOf('TEMPORAL_TASK_QUEUE'), WORKER_DEPLOYMENT.temporalTaskQueue);
  assert.equal(c.envFrom, undefined);
  assert.deepEqual(c.resources, {
    requests: { cpu: '100m', memory: '256Mi' },
    limits: { memory: '768Mi' },
  });
  assert.equal(pod.terminationGracePeriodSeconds, 45);
  assert.equal(pod.automountServiceAccountToken, false);
  assert.equal(pod.enableServiceLinks, false);
  assert.equal(pod.restartPolicy, 'Always');
  assert.equal(pod.hostNetwork, undefined);
  assert.equal(pod.hostPID, undefined);
  assert.equal(pod.volumes, undefined);
  assert.equal(pod.initContainers, undefined);
  assert.deepEqual(pod.securityContext, {
    runAsNonRoot: true,
    runAsUser: 1000,
    runAsGroup: 1000,
    seccompProfile: { type: 'RuntimeDefault' },
  });
  assert.deepEqual(c.securityContext, {
    allowPrivilegeEscalation: false,
    capabilities: { drop: ['ALL'] },
  });
  assert.deepEqual(c.startupProbe, {
    httpGet: { path: '/startup', port: 'health' },
    periodSeconds: 5,
    timeoutSeconds: 2,
    failureThreshold: 24,
  });
  assert.deepEqual(c.readinessProbe, {
    httpGet: { path: '/ready', port: 'health' },
    periodSeconds: 2,
    timeoutSeconds: 1,
    failureThreshold: 2,
  });
  assert.deepEqual(c.livenessProbe, {
    httpGet: { path: '/live', port: 'health' },
    periodSeconds: 10,
    timeoutSeconds: 2,
    failureThreshold: 3,
  });
  const shutdownMs = Number(envOf('WORKER_SHUTDOWN_TIMEOUT_MS'));
  assert.ok(shutdownMs < pod.terminationGracePeriodSeconds * 1000);
  const text = JSON.stringify(deployment);
  for (const forbidden of ['secretKeyRef', 'secretRef', 'configMapKeyRef', 'volumes', 'hostNetwork', 'privileged']) {
    assert.equal(text.includes(forbidden), false, forbidden);
  }
});

test('worker section refuses missing configuration and invalid values', () => {
  refuse({ section: 'worker' }, /workerDeployment/);
  refuse(
    { section: 'worker', workerDeployment: { ...WORKER_DEPLOYMENT, role: 'inactive' } },
    /role|temporal-probe/,
  );
  refuse(
    { section: 'worker', workerDeployment: { ...WORKER_DEPLOYMENT, namespace: 'default' } },
    /namespace|reserved/,
  );
  refuse(
    { section: 'worker', workerDeployment: { ...WORKER_DEPLOYMENT, temporalNamespace: 'default' } },
    /temporalNamespace|default/,
  );
  refuse(
    { section: 'worker', workerDeployment: { ...WORKER_DEPLOYMENT, temporalTaskQueue: 'control' } },
    /temporalTaskQueue|invalid/,
  );
  refuse(
    { section: 'worker', workerDeployment: { ...WORKER_DEPLOYMENT, extra: true } },
    /unknown field|workerDeployment/,
  );
});

test('workerDeployment cannot activate through ordinary release sections', () => {
  refuse(
    { section: 'all', workerDeployment: WORKER_DEPLOYMENT },
    /workerDeployment|section is worker/,
  );
  refuse(
    { section: 'workers', workerDeployment: WORKER_DEPLOYMENT },
    /workerDeployment|section is worker/,
  );
});

test('development mode refuses transitional worker section', () => {
  const { bindings } = deriveDevWorkloadBindings('dev-1', 3100);
  const result = helmTemplate({
    profile: 'development',
    overlay: { section: 'worker', workerDeployment: WORKER_DEPLOYMENT, bindings },
  });
  assert.notEqual(result.status, 0);
  assert.match(
    result.stderr || result.stdout,
    /release section is not valid for development|value must be 'release'|workerDeployment/,
  );
});

test('ordinary release renders remain unchanged except retired worker Deployments', () => {
  const docs = renderReleaseAll();
  assert.equal(docs.length, 9);
  assert.equal(JSON.stringify(docs).includes('game-worker'), false);
  assert.equal(
    docs.some(
      (d) => d.kind === 'Deployment' && RETIRED_RELEASE_WORKER_DEPLOYMENTS.has(d.metadata?.name),
    ),
    false,
  );
  const rendered = new Map(docs.map((d) => [`${d.kind}/${d.metadata.namespace}/${d.metadata.name}`, normalizeReleaseDocument(d)]));
  for (const expected of releaseBaseline.filter(
    (d) =>
      d.kind !== 'HTTPRoute' &&
      d.kind !== 'Job' &&
      !(d.kind === 'Deployment' && RETIRED_RELEASE_WORKER_DEPLOYMENTS.has(d.metadata?.name)),
  )) {
    const key = `${expected.kind}/${expected.metadata.namespace}/${expected.metadata.name}`;
    assert.deepEqual(rendered.get(key), normalizeReleaseDocument(expected), key);
  }
});

test('worker section emits no Service or Ingress', () => {
  const kinds = renderWorker().map((d) => d.kind);
  assert.deepEqual(kinds, ['Deployment']);
});

test('owned-app-resources downAllowlist retains retired worker Deployment identities', () => {
  const allowlistPath = join(testsRoot, '../../environments/release/owned-app-resources.json');
  const { downAllowlist } = JSON.parse(readFileSync(allowlistPath, 'utf8'));
  const names = downAllowlist
    .filter((entry) => entry.namespace === 'lab-workers' && entry.kind === 'Deployment')
    .map((entry) => entry.name)
    .sort();
  assert.deepEqual(names, ['game-control', 'game-executor', 'game-relay']);
});