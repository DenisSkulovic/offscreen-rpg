import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { renderWorkloadDocuments } from '../render.mjs';
import { deriveDevWorkloadBindings } from './helpers/dev-bindings.mjs';
import { normalizeReleaseDocument } from './helpers/normalize.mjs';
import { helmTemplate, parseHelmJsonDocuments } from './helpers/helm-render.mjs';

const testsRoot = dirname(fileURLToPath(import.meta.url));
const releaseBaseline = JSON.parse(readFileSync(join(testsRoot, 'fixtures/release-baseline.json'), 'utf8'));

const NSID = '11111111-2222-4333-8444-555555555555';
const AGENT = {
  ref: `offscreen-dev-workspace:agent-${'a'.repeat(64)}`,
  bundleSha256: 'b'.repeat(64),
  namespaceId: NSID,
  replicas: 0,
  memoryProfile: 'lean',
};
const API = { ref: `offscreen-dev-workspace:api-foundation-${'d'.repeat(64)}`, namespaceId: NSID, replicas: 1 };

function dev(extra = {}) {
  const { bindings } = deriveDevWorkloadBindings('dev-1', 3100);
  return renderWorkloadDocuments({ profile: 'development', section: 'all', bindings: { ...bindings, ...extra } });
}
const apiDoc = (docs) => docs.find((d) => d.kind === 'Deployment' && d.metadata.name === 'api-foundation');
const count = (docs, kind) => docs.filter((d) => d.kind === kind).length;

test('default dev render keeps 6 Deployments and 3 Services with no api-foundation', () => {
  const docs = dev();
  assert.equal(count(docs, 'Deployment'), 6);
  assert.equal(count(docs, 'Service'), 3);
  assert.equal(docs.length, 10);
  assert.equal(JSON.stringify(docs).includes('api-foundation'), false);
});

test('Worker-only render equals default plus exactly the Worker Deployment', () => {
  const base = dev();
  const worker = dev({ agentWorker: AGENT });
  assert.deepEqual(worker.slice(0, base.length), base);
  assert.equal(worker.length, base.length + 1);
  assert.equal(JSON.stringify(worker).includes('api-foundation'), false);
});

test('API render adds exactly one trailing Deployment for replicas 0, 1 and 3 and leaves every other document equal', () => {
  const worker = dev({ agentWorker: AGENT });
  for (const replicas of [0, 1, 3]) {
    const docs = dev({ agentWorker: AGENT, apiFoundation: { ...API, replicas } });
    assert.deepEqual(docs.slice(0, worker.length), worker);
    assert.equal(docs.length, worker.length + 1);
    assert.equal(docs.at(-1).metadata.name, 'api-foundation');
    assert.equal(apiDoc(docs).spec.replicas, replicas);
    assert.equal(count(docs, 'Service'), 3);
  }
});

test('API role is private: no Service, ports, envFrom, secrets, credentials, RBAC or host exposure', () => {
  const docs = dev({ agentWorker: AGENT, apiFoundation: API });
  assert.equal(docs.some((d) => d.metadata?.name === 'api-foundation' && d.kind !== 'Deployment'), false);
  assert.deepEqual([...new Set(docs.map((d) => d.kind))].sort(), ['Deployment', 'Namespace', 'Service']);
  const deployment = apiDoc(docs);
  const pod = deployment.spec.template.spec;
  const c = pod.containers[0];
  assert.equal(pod.containers.length, 1);
  assert.equal(deployment.spec.strategy.type, 'Recreate');
  assert.equal(deployment.metadata.namespace, 'offscreen-dev-1');
  assert.equal(deployment.metadata.labels['offscreen.dev/slot'], 'dev-1');
  assert.equal(deployment.metadata.labels['offscreen.dev/owner'], 'offscreen-dev');
  assert.equal(pod.automountServiceAccountToken, false);
  assert.equal(pod.enableServiceLinks, false);
  assert.equal(pod.serviceAccountName, undefined);
  assert.equal(pod.hostNetwork, undefined);
  assert.equal(c.image, API.ref);
  assert.equal(c.imagePullPolicy, 'Never');
  assert.equal(c.ports, undefined);
  assert.equal(c.envFrom, undefined);
  assert.equal(c.volumeMounts, undefined);
  const text = JSON.stringify(deployment);
  for (const forbidden of ['secretKeyRef', 'secretRef', 'configMapKeyRef', 'hostPort', 'hostNetwork', 'hostPath', 'volumes']) {
    assert.equal(text.includes(forbidden), false, forbidden);
  }
  assert.deepEqual(c.command, ['node', '--max-http-header-size=16384', '/app/apps/api/dist/src/foundation/main.js']);
  assert.deepEqual(c.env.map((e) => e.name).sort(), [
    'OFFSCREEN_API_FOUNDATION_ADDRESS',
    'OFFSCREEN_API_FOUNDATION_NAMESPACE',
    'OFFSCREEN_API_FOUNDATION_NAMESPACE_ID',
    'OFFSCREEN_API_FOUNDATION_POD_NAME',
    'OFFSCREEN_API_FOUNDATION_POD_UID',
    'OFFSCREEN_API_FOUNDATION_PROFILE',
    'OFFSCREEN_API_FOUNDATION_QUEUE',
  ]);
  const envOf = (name) => c.env.find((e) => e.name === name);
  assert.equal(envOf('OFFSCREEN_API_FOUNDATION_NAMESPACE_ID').value, NSID);
  assert.equal(envOf('OFFSCREEN_API_FOUNDATION_POD_UID').valueFrom.fieldRef.fieldPath, 'metadata.uid');
  assert.equal(envOf('OFFSCREEN_API_FOUNDATION_POD_NAME').valueFrom.fieldRef.fieldPath, 'metadata.name');
  for (const [key, period, threshold] of [['startupProbe', 2, 10], ['readinessProbe', 2, 1], ['livenessProbe', 10, 3]]) {
    const probe = c[key];
    assert.deepEqual(Object.keys(probe).sort(), ['exec', 'failureThreshold', 'periodSeconds', 'timeoutSeconds']);
    assert.equal(probe.timeoutSeconds, 2);
    assert.equal(probe.periodSeconds, period);
    assert.equal(probe.failureThreshold, threshold);
    assert.equal(probe.exec.command[0], 'node');
  }
  assert.deepEqual(c.resources, { requests: { cpu: '100m', memory: '128Mi' }, limits: { cpu: '500m', memory: '256Mi' } });
  assert.equal(pod.terminationGracePeriodSeconds, 30);
});

test('chart refuses API binding without Worker, namespaceId mismatch, invalid ref, replicas 2 and unknown fields', () => {
  const bad = (extra, pattern) => assert.throws(() => dev(extra), pattern);
  bad({ apiFoundation: API }, /apiFoundation|agentWorker/);
  bad({ agentWorker: AGENT, apiFoundation: { ...API, namespaceId: '99999999-2222-4333-8444-555555555555' } }, /namespaceId|apiFoundation/);
  bad({ agentWorker: AGENT, apiFoundation: { ...API, ref: 'offscreen-dev-workspace:api-foundation-short' } }, /ref|apiFoundation/);
  bad({ agentWorker: AGENT, apiFoundation: { ...API, ref: AGENT.ref } }, /ref|apiFoundation/);
  bad({ agentWorker: AGENT, apiFoundation: { ...API, ref: `offscreen-dev-workspace:api-foundation-${'D'.repeat(64)}` } }, /ref|apiFoundation/);
  bad({ agentWorker: AGENT, apiFoundation: { ...API, replicas: 2 } }, /replicas|apiFoundation/);
  bad({ agentWorker: AGENT, apiFoundation: { ...API, replicas: '1' } }, /replicas|apiFoundation/);
  bad({ agentWorker: AGENT, apiFoundation: { ...API, replicas: 4 } }, /replicas|apiFoundation/);
  bad({ agentWorker: AGENT, apiFoundation: { ...API, extra: true } }, /unknown field|apiFoundation/);
});

test('release profile never renders the API role, equals the captured baseline and refuses bindings', () => {
  const result = helmTemplate({ profile: 'release', overlay: { section: 'all' } });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  const docs = parseHelmJsonDocuments(result.stdout);
  assert.equal(docs.length, 12);
  assert.equal(JSON.stringify(docs).includes('api-foundation'), false);
  const rendered = new Map(docs.map((d) => [`${d.kind}/${d.metadata.namespace}/${d.metadata.name}`, normalizeReleaseDocument(d)]));
  for (const expected of releaseBaseline.filter((d) => d.kind !== 'HTTPRoute' && d.kind !== 'Job')) {
    const key = `${expected.kind}/${expected.metadata.namespace}/${expected.metadata.name}`;
    assert.deepEqual(rendered.get(key), normalizeReleaseDocument(expected), key);
  }
  assert.throws(
    () => renderWorkloadDocuments({ profile: 'release', section: 'all', bindings: { apiFoundation: API } }),
    /release profile does not accept bindings/,
  );
  const direct = helmTemplate({ profile: 'release', overlay: { section: 'all', bindings: { agentWorker: AGENT, apiFoundation: API } } });
  assert.notEqual(direct.status, 0);
});
