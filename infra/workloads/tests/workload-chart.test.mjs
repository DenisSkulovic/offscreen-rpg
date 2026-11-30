import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { renderWorkloadDocuments } from '../render.mjs';
import { validateObjectStorageBinding } from '../../platform/object-storage/binding.mjs';
import { deriveDevWorkloadBindings } from './helpers/dev-bindings.mjs';
import { documentKey, helmTemplate, parseHelmJsonDocuments } from './helpers/helm-render.mjs';
import {
  indexDocuments,
  normalizeDevDocument,
  normalizeReleaseDocument,
} from './helpers/normalize.mjs';

const testsRoot = dirname(fileURLToPath(import.meta.url));
const workloadsRoot = join(testsRoot, '..');
const chartPath = join(workloadsRoot, 'chart');
const fixtures = join(testsRoot, 'fixtures');
const releaseBaseline = JSON.parse(readFileSync(join(fixtures, 'release-baseline.json'), 'utf8'));
const dev1Baseline = JSON.parse(readFileSync(join(fixtures, 'dev-1-baseline.json'), 'utf8'));
const dev2Baseline = JSON.parse(readFileSync(join(fixtures, 'dev-2-baseline.json'), 'utf8'));

function loadYamlHttpRoute() {
  const text = readFileSync(join(workloadsRoot, '../environments/release/game-edge-route.yaml'), 'utf8');
  const script = `import json,sys,yaml; print(json.dumps(list(yaml.safe_load_all(sys.stdin.read()))[0]))`;
  const result = spawnSync('python3', ['-c', script], { input: text, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

function render(profile, overlay = {}) {
  const result = helmTemplate({ profile, overlay });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return parseHelmJsonDocuments(result.stdout);
}

function expectHelmFails(profile, overlay, pattern) {
  const result = helmTemplate({ profile, overlay });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, pattern);
}

test('helm lint: release profile', () => {
  const result = spawnSync('helm', ['lint', chartPath, '-f', join(workloadsRoot, 'profiles/release.yaml')], {
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stdout + result.stderr);
});

test('helm lint: development profile with dev-1 bindings', () => {
  const overlay = deriveDevWorkloadBindings('dev-1', 3100);
  const result = spawnSync(
    'helm',
    ['lint', chartPath, '-f', join(workloadsRoot, 'profiles/development.yaml'), '-f', '-'],
    { input: `${JSON.stringify(overlay)}\n`, encoding: 'utf8' },
  );
  assert.equal(result.status, 0, result.stdout + result.stderr);
});

test('release all: structural equivalence to captured baseline (chart resources)', () => {
  const rendered = render('release', { section: 'all' });
  const renderedByKey = indexDocuments(rendered.map(normalizeReleaseDocument));
  const baselineWorkload = releaseBaseline.filter((doc) => doc.kind !== 'HTTPRoute' && doc.kind !== 'Job');
  for (const expected of baselineWorkload) {
    const key = `${expected.kind}/${expected.metadata.namespace}/${expected.metadata.name}`;
    assert.ok(renderedByKey.has(key), `missing ${key}`);
    assert.deepEqual(renderedByKey.get(key), normalizeReleaseDocument(expected));
  }
  assert.equal(rendered.length, 12);
});

test('release migration job matches migrate.yaml baseline', () => {
  const rendered = render('release', { section: 'migration' });
  assert.equal(rendered.length, 1);
  const expected = releaseBaseline.find((doc) => doc.kind === 'Job');
  assert.deepEqual(normalizeReleaseDocument(rendered[0]), normalizeReleaseDocument(expected));
});

test('moved HTTPRoute matches release baseline object', () => {
  const route = loadYamlHttpRoute();
  const expected = releaseBaseline.find((doc) => doc.kind === 'HTTPRoute');
  assert.deepEqual(route, expected);
});

test('dev-1 and dev-2 graphs match baselines except selected deltas', () => {
  for (const [slot, baseline, port] of [
    ['dev-1', dev1Baseline, 3100],
    ['dev-2', dev2Baseline, 3200],
  ]) {
    const rendered = render('development', { section: 'all', ...deriveDevWorkloadBindings(slot, port) });
    assert.equal(rendered.length, 10);
    const renderedByKey = indexDocuments(rendered.map(normalizeDevDocument));
    for (const expected of baseline) {
      const key = `${expected.kind}/${expected.metadata.namespace}/${expected.metadata.name}`;
      assert.ok(renderedByKey.has(key), `${slot} missing ${key}`);
      assert.deepEqual(renderedByKey.get(key), normalizeDevDocument(expected), key);
    }
  }
});

test('dev refuses release sections', () => {
  expectHelmFails('development', { section: 'migration', ...deriveDevWorkloadBindings('dev-1', 3100) }, /release section/);
});

test('negative: defaults without profile mode refuse', () => {
  const result = spawnSync('helm', ['template', 'offscreen-app', chartPath], { encoding: 'utf8' });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /missing property 'mode'|profile must set mode/);
});

test('negative: development without bindings refuses', () => {
  expectHelmFails('development', { section: 'all' }, /missing property 'bindings'|development bindings are required/);
});

test('negative: foreign slot namespace refuses', () => {
  const overlay = deriveDevWorkloadBindings('dev-1', 3100);
  overlay.bindings.namespace = 'offscreen-dev-2';
  expectHelmFails('development', overlay, /bindings\.namespace must derive/);
});

test('negative: missing secret name refuses', () => {
  const overlay = deriveDevWorkloadBindings('dev-1', 3100);
  overlay.bindings.dbSecret = '';
  expectHelmFails('development', overlay, /missing bindings\.dbSecret|minLength/);
});

test('negative: unsupported section refuses', () => {
  expectHelmFails('release', { section: 'not-a-section' }, /unsupported section|value must be one of/);
});

test('negative: release profile with bindings refuses', () => {
  expectHelmFails('release', { section: 'all', bindings: { slotId: 'dev-1' } }, /does not accept bindings|maxProperties/);
});

test('parsed documents use unique kind/namespace/name keys', () => {
  const docs = render('release', { section: 'all' });
  const keys = docs.map(documentKey);
  assert.equal(new Set(keys).size, keys.length);
});

test('nondefault replicas and imagePullPolicy change rendered deployment fields', () => {
  const rendered = render('release', { section: 'edge', replicas: 2, imagePullPolicy: 'IfNotPresent' });
  const web = rendered.find((doc) => doc.kind === 'Deployment' && doc.metadata.name === 'game-web');
  assert.ok(web);
  assert.equal(web.spec.replicas, 2);
  assert.equal(web.spec.template.spec.containers[0].imagePullPolicy, 'IfNotPresent');
});

test('negative: schema rejects invalid replicas', () => {
  const result = helmTemplate({ profile: 'release', overlay: { section: 'edge', replicas: 0 } });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /replicas|minimum|schema/i);
});

test('replicasByRole: release executor 3 and api 2 change only those deployments', () => {
  const rendered = render('release', {
    section: 'all',
    replicasByRole: { executor: 3, api: 2 },
  });
  const deployments = rendered.filter((doc) => doc.kind === 'Deployment');
  for (const doc of deployments) {
    const name = doc.metadata.name;
    const expected = name === 'game-executor' ? 3 : name === 'game-api' ? 2 : 1;
    assert.equal(doc.spec.replicas, expected, name);
  }
});

test('experiments/release-replicas.yaml: api/authority 2, executor 3, other roles default 1', () => {
  const examplePath = join(workloadsRoot, 'profiles/experiments/release-replicas.yaml');
  const docs = renderWorkloadDocuments({
    profile: 'release',
    section: 'all',
    valuesPath: examplePath,
  });
  const expectedByDeployment = {
    'game-api': 2,
    'game-authority': 2,
    'game-executor': 3,
    'game-web': 1,
    'game-control': 1,
    'game-relay': 1,
  };
  const deployments = docs.filter((doc) => doc.kind === 'Deployment');
  assert.equal(deployments.length, 6);
  for (const doc of deployments) {
    const name = doc.metadata.name;
    assert.ok(name in expectedByDeployment, `unexpected deployment ${name}`);
    assert.equal(doc.spec.replicas, expectedByDeployment[name], name);
  }
});

test('negative: replicasByRole rejects unknown role key', () => {
  const result = helmTemplate({
    profile: 'release',
    overlay: { section: 'edge', replicasByRole: { worker: 2 } },
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /replicasByRole|additionalProperties|schema/i);
});

test('negative: replicasByRole rejects zero count', () => {
  const result = helmTemplate({
    profile: 'release',
    overlay: { section: 'edge', replicasByRole: { api: 0 } },
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /replicasByRole|minimum|schema/i);
});

test('negative: development refuses multi-replica global or per-role', () => {
  expectHelmFails(
    'development',
    { section: 'all', replicas: 2, ...deriveDevWorkloadBindings('dev-1', 3100) },
    /development requires replicas=1/,
  );
  expectHelmFails(
    'development',
    {
      section: 'all',
      replicasByRole: { api: 2 },
      ...deriveDevWorkloadBindings('dev-1', 3100),
    },
    /development requires one replica per role/,
  );
});

const SIX_ROLES = ['game-web', 'game-api', 'game-authority', 'game-control', 'game-executor', 'game-relay'];

function deploymentContainer(doc) {
  assert.equal(doc.kind, 'Deployment');
  return doc.spec.template.spec.containers[0];
}

function secretEnvNames(doc) {
  const container = deploymentContainer(doc);
  return (container.env ?? [])
    .filter((item) => item.valueFrom?.secretKeyRef)
    .map((item) => `${item.valueFrom.secretKeyRef.name}/${item.valueFrom.secretKeyRef.key}`)
    .sort();
}

test('trimmed profiles: six roles, migration, identities unchanged', () => {
  const releaseAll = render('release', { section: 'all' });
  const releaseDeployments = releaseAll.filter((doc) => doc.kind === 'Deployment');
  assert.deepEqual(releaseDeployments.map((doc) => doc.metadata.name).sort(), [...SIX_ROLES].sort());

  const migrateOnly = render('release', { section: 'migration' });
  assert.equal(migrateOnly.length, 1);
  assert.equal(migrateOnly[0].kind, 'Job');
  assert.equal(migrateOnly[0].metadata.name, 'game-migrate');
  assert.equal(migrateOnly[0].metadata.namespace, 'lab-edge');

  const releaseNamespaces = new Set(
    releaseAll.filter((doc) => doc.metadata?.namespace).map((doc) => doc.metadata.namespace),
  );
  assert.deepEqual([...releaseNamespaces].sort(), ['lab-authority', 'lab-edge', 'lab-workers']);

  const web = releaseAll.find((doc) => doc.kind === 'Deployment' && doc.metadata.name === 'game-web');
  const api = releaseAll.find((doc) => doc.kind === 'Deployment' && doc.metadata.name === 'game-api');
  assert.equal(deploymentContainer(web).image, 'offscreen-lab-game-web:turn02');
  assert.equal(deploymentContainer(api).image, 'offscreen-lab-app-release-api:turn02');
  assert.equal(deploymentContainer(web).ports[0].containerPort, 3000);
  assert.equal(deploymentContainer(api).ports[0].containerPort, 3001);
  assert.equal(web.spec.template.spec.securityContext.runAsUser, 1001);
  assert.equal(api.spec.template.spec.securityContext.runAsUser, 1000);
  assert.deepEqual(secretEnvNames(api), ['game-db/uri', 'game-runtime/better-auth-secret', 'game-runtime/game-authority-service-token', 'game-runtime/github-client-id', 'game-runtime/github-client-secret', 'game-s3/access-key-id', 'game-s3/secret-access-key']);

  const devOverlay = deriveDevWorkloadBindings('dev-1', 3100);
  const devAll = render('development', { section: 'all', ...devOverlay });
  const devDeployments = devAll.filter((doc) => doc.kind === 'Deployment');
  assert.deepEqual(devDeployments.map((doc) => doc.metadata.name).sort(), [...SIX_ROLES].sort());
  assert.ok(devAll.every((doc) => !doc.metadata?.namespace || doc.metadata.namespace === 'offscreen-dev-1'));
  assert.ok(
    devDeployments.every(
      (doc) => doc.metadata.labels['offscreen.dev/slot'] === 'dev-1' && doc.spec.template.metadata.labels['offscreen.dev/slot'] === 'dev-1',
    ),
  );

  const devApi = devAll.find((doc) => doc.kind === 'Deployment' && doc.metadata.name === 'game-api');
  assert.equal(deploymentContainer(devApi).image, 'offscreen-dev-workspace:dev-1-api');
  assert.deepEqual(secretEnvNames(devApi), ['dev-1-app/better-auth-secret', 'dev-1-app/game-authority-service-token', 'dev-1-app/github-client-id', 'dev-1-app/github-client-secret', 'dev-1-run-auth/uri', 'dev-1-s3/access-key-id', 'dev-1-s3/secret-access-key']);
});

function deploymentEnv(doc) {
  return deploymentContainer(doc).env ?? [];
}

function envLiteral(doc, name) {
  return deploymentEnv(doc).find((item) => item.name === name);
}

test('objectStorage helper: web has no S3 credentials', () => {
  const releaseAll = render('release', { section: 'all' });
  const web = releaseAll.find((doc) => doc.kind === 'Deployment' && doc.metadata.name === 'game-web');
  const envText = JSON.stringify(deploymentEnv(web));
  assert.doesNotMatch(envText, /OFFSCREEN_DOCUMENT_S3_/);
  assert.doesNotMatch(envText, /secretKeyRef/);

  const devAll = render('development', { section: 'all', ...deriveDevWorkloadBindings('dev-1', 3100) });
  const devWeb = devAll.find((doc) => doc.kind === 'Deployment' && doc.metadata.name === 'game-web');
  const devEnvText = JSON.stringify(deploymentEnv(devWeb));
  assert.doesNotMatch(devEnvText, /OFFSCREEN_DOCUMENT_S3_/);
  assert.doesNotMatch(devEnvText, /secretKeyRef/);
});

test('objectStorage helper: api exposes region and path-style secret binding', () => {
  const api = render('release', { section: 'edge' }).find(
    (doc) => doc.kind === 'Deployment' && doc.metadata.name === 'game-api',
  );
  assert.equal(envLiteral(api, 'OFFSCREEN_DOCUMENT_S3_REGION')?.value, 'us-east-1');
  assert.equal(envLiteral(api, 'OFFSCREEN_DOCUMENT_S3_FORCE_PATH_STYLE')?.value, 'true');
  assert.equal(
    envLiteral(api, 'OFFSCREEN_DOCUMENT_S3_ACCESS_KEY_ID')?.valueFrom?.secretKeyRef?.name,
    'game-s3',
  );
});

test('external objectStorage overlay renders https endpoint without access-key env', () => {
  const overlay = deriveDevWorkloadBindings('dev-1', 3100);
  overlay.bindings.objectStorage = validateObjectStorageBinding({
    bucket: 'external-bucket',
    region: 'eu-west-1',
    endpoint: 'https://s3.example.com',
    forcePathStyle: false,
    credentials: { mode: 'default-chain' },
  });
  const rendered = render('development', { section: 'all', ...overlay });
  const api = rendered.find((doc) => doc.kind === 'Deployment' && doc.metadata.name === 'game-api');
  assert.equal(envLiteral(api, 'OFFSCREEN_DOCUMENT_S3_ENDPOINT')?.value, 'https://s3.example.com');
  assert.equal(envLiteral(api, 'OFFSCREEN_DOCUMENT_S3_FORCE_PATH_STYLE')?.value, 'false');
  const names = deploymentEnv(api).map((item) => item.name);
  assert.ok(!names.includes('OFFSCREEN_DOCUMENT_S3_ACCESS_KEY_ID'));
  assert.ok(!names.includes('OFFSCREEN_DOCUMENT_S3_SECRET_ACCESS_KEY'));
});
// ---- optional dev-only agent-worker binding (WR-E1-04 T03) ----
const AGENT = {
  ref: `offscreen-dev-workspace:agent-${'a'.repeat(64)}`,
  bundleSha256: 'b'.repeat(64),
  namespaceId: '11111111-2222-4333-8444-555555555555',
  replicas: 1,
  memoryProfile: 'lean',
};

function devWithAgent(agent, slot = 'dev-1', port = 3100, section = 'all') {
  const base = deriveDevWorkloadBindings(slot, port);
  return { section, bindings: { ...base.bindings, agentWorker: agent } };
}

test('agent binding: default dev output is byte-identical with and without an absent binding', () => {
  for (const [slot, port, baseline] of [
    ['dev-1', 3100, dev1Baseline],
    ['dev-2', 3200, dev2Baseline],
  ]) {
    const plain = helmTemplate({ profile: 'development', overlay: { section: 'all', ...deriveDevWorkloadBindings(slot, port) } });
    assert.equal(plain.status, 0, plain.stderr);
    const docs = parseHelmJsonDocuments(plain.stdout);
    assert.equal(docs.length, 10);
    assert.equal(docs.some((d) => d.metadata.name === 'agent-worker'), false);
    const byKey = indexDocuments(docs.map(normalizeDevDocument));
    for (const expected of baseline) {
      assert.deepEqual(byKey.get(`${expected.kind}/${expected.metadata.namespace}/${expected.metadata.name}`), normalizeDevDocument(expected));
    }
  }
});

test('agent binding: adds exactly one Deployment after the six, everything else equals the default', () => {
  const plain = render('development', { section: 'all', ...deriveDevWorkloadBindings('dev-1', 3100) });
  const withAgent = render('development', devWithAgent(AGENT));
  assert.equal(withAgent.length, plain.length + 1);
  assert.deepEqual(withAgent.slice(0, plain.length), plain);
  const agent = withAgent.at(-1);
  assert.equal(agent.kind, 'Deployment');
  assert.equal(withAgent.filter((d) => d.kind === 'Service').length, 3);
  assert.equal(withAgent.filter((d) => d.kind === 'Job').length, 0);
  assert.deepEqual(withAgent.filter((d) => d.kind === 'Deployment').map((d) => d.metadata.name),
    ['game-web', 'game-api', 'game-authority', 'game-control', 'game-executor', 'game-relay', 'agent-worker']);
  assert.equal(agent.metadata.namespace, 'offscreen-dev-1');
  const labels = { 'offscreen.dev/owner': 'offscreen-dev', 'offscreen.dev/slot': 'dev-1', 'offscreen.rpg/profile': 'dev-slot' };
  assert.deepEqual(agent.metadata.labels, { app: 'agent-worker', ...labels });
  assert.deepEqual(agent.spec.selector.matchLabels, { app: 'agent-worker', 'offscreen.dev/slot': 'dev-1' });
  assert.deepEqual(agent.spec.template.metadata.labels, { app: 'agent-worker', ...labels });
  assert.equal(agent.spec.replicas, 1);
  assert.deepEqual(agent.spec.strategy, { type: 'Recreate' });
  const pod = agent.spec.template.spec;
  assert.equal(pod.terminationGracePeriodSeconds, 45);
  assert.equal(pod.automountServiceAccountToken, false);
  assert.equal(pod.enableServiceLinks, false);
  assert.equal(pod.volumes, undefined);
  assert.equal(pod.containers.length, 1);
  const c = pod.containers[0];
  assert.equal(c.image, AGENT.ref);
  assert.equal(c.imagePullPolicy, 'Never');
  assert.deepEqual(c.command, ['node', '/app/apps/agent-worker/dist/main.js']);
  assert.equal(c.envFrom, undefined);
  assert.equal(c.ports, undefined);
  assert.equal(c.volumeMounts, undefined);
  assert.deepEqual(c.env.map((e) => e.name), [
    'OFFSCREEN_AGENT_PROFILE', 'OFFSCREEN_AGENT_NAMESPACE', 'OFFSCREEN_AGENT_NAMESPACE_ID', 'OFFSCREEN_AGENT_ADDRESS',
    'OFFSCREEN_AGENT_QUEUE', 'OFFSCREEN_AGENT_POD_UID', 'OFFSCREEN_AGENT_POD_NAME', 'OFFSCREEN_AGENT_BUNDLE_SHA256',
  ]);
  const env = Object.fromEntries(c.env.map((e) => [e.name, e.value ?? e.valueFrom]));
  assert.equal(env.OFFSCREEN_AGENT_PROFILE, 'synthetic-e1');
  assert.equal(env.OFFSCREEN_AGENT_NAMESPACE, 'offscreen-dev-1');
  assert.equal(env.OFFSCREEN_AGENT_NAMESPACE_ID, AGENT.namespaceId);
  assert.equal(env.OFFSCREEN_AGENT_ADDRESS, 'temporal-frontend.offscreen-dev-temporal.svc.cluster.local:7233');
  assert.equal(env.OFFSCREEN_AGENT_QUEUE, 'agent-worker-e1-v1');
  assert.deepEqual(env.OFFSCREEN_AGENT_POD_UID, { fieldRef: { fieldPath: 'metadata.uid' } });
  assert.deepEqual(env.OFFSCREEN_AGENT_POD_NAME, { fieldRef: { fieldPath: 'metadata.name' } });
  assert.equal(env.OFFSCREEN_AGENT_BUNDLE_SHA256, AGENT.bundleSha256);
  assert.equal(c.env.some((e) => e.valueFrom?.secretKeyRef), false);
  assert.deepEqual(c.startupProbe, { httpGet: { path: '/startup', port: 3003 }, periodSeconds: 2, timeoutSeconds: 1, failureThreshold: 50 });
  assert.deepEqual(c.readinessProbe, { httpGet: { path: '/ready', port: 3003 }, periodSeconds: 2, timeoutSeconds: 1, failureThreshold: 1 });
  assert.deepEqual(c.livenessProbe, { httpGet: { path: '/live', port: 3003 }, periodSeconds: 10, timeoutSeconds: 1, failureThreshold: 3 });
  assert.deepEqual(c.resources, { requests: { cpu: '100m', memory: '256Mi' }, limits: { cpu: '500m', memory: '512Mi' } });
  const control = withAgent.find((d) => d.metadata.name === 'game-control').spec.template.spec;
  assert.deepEqual(pod.securityContext, control.securityContext);
  assert.deepEqual(c.securityContext, control.containers[0].securityContext);
});

test('agent binding: replicas 0/2 and fallback memory profile render exactly', () => {
  for (const replicas of [0, 2]) {
    assert.equal(render('development', devWithAgent({ ...AGENT, replicas })).at(-1).spec.replicas, replicas);
  }
  const fb = render('development', devWithAgent({ ...AGENT, memoryProfile: 'fallback' })).at(-1);
  assert.deepEqual(fb.spec.template.spec.containers[0].resources, { requests: { cpu: '100m', memory: '384Mi' }, limits: { cpu: '500m', memory: '768Mi' } });
  const dev2 = render('development', devWithAgent(AGENT, 'dev-2', 3200)).at(-1);
  assert.equal(dev2.metadata.namespace, 'offscreen-dev-2');
});

test('agent binding: only all/deployments sections include it', () => {
  assert.equal(render('development', devWithAgent(AGENT, 'dev-1', 3100, 'deployments')).at(-1).metadata.name, 'agent-worker');
  for (const section of ['namespaces', 'services']) {
    assert.equal(render('development', devWithAgent(AGENT, 'dev-1', 3100, section)).some((d) => d.metadata.name === 'agent-worker'), false);
  }
});

test('agent binding negatives: malformed fields, extra field, release injection refuse in the chart', () => {
  const bad = [
    { ...AGENT, ref: `offscreen-dev-workspace:agent-${'a'.repeat(16)}` },
    { ...AGENT, ref: `offscreen-dev-workspace:union-${'a'.repeat(16)}` },
    { ...AGENT, ref: 'evil/image:latest' },
    { ...AGENT, bundleSha256: 'B'.repeat(64) },
    { ...AGENT, namespaceId: 'not-a-uuid' },
    { ...AGENT, replicas: 3 },
    { ...AGENT, replicas: 1.5 },
    { ...AGENT, replicas: '1' },
    { ...AGENT, memoryProfile: 'huge' },
    { ...AGENT, extra: 'x' },
    { ...AGENT, env: [{ name: 'X', value: 'y' }] },
    { ref: AGENT.ref },
  ];
  for (const agent of bad) {
    const result = helmTemplate({ profile: 'development', overlay: devWithAgent(agent) });
    assert.notEqual(result.status, 0, JSON.stringify(agent));
  }
  const release = helmTemplate({ profile: 'release', overlay: { section: 'all', bindings: { agentWorker: AGENT } } });
  assert.notEqual(release.status, 0);
});

function webDeployment(docs) {
  return docs.find((d) => d.kind === 'Deployment' && d.metadata.name === 'game-web');
}

function webEnvMap(docs) {
  return Object.fromEntries(webDeployment(docs).spec.template.spec.containers[0].env.map((e) => [e.name, e.value]));
}

test('web binding: release-edge profile and supplied non-dev namespace, no origin env', () => {
  const docs = render('release', { section: 'edge' });
  const env = webEnvMap(docs);
  assert.deepEqual(env, { HOSTNAME: '0.0.0.0', OFFSCREEN_WEB_PROFILE: 'release-edge', OFFSCREEN_WEB_API_NAMESPACE: 'lab-edge' });
  const custom = webEnvMap(render('release', { section: 'edge', release: { webApiNamespace: 'edge-two' } }));
  assert.equal(custom.OFFSCREEN_WEB_API_NAMESPACE, 'edge-two');
  const text = JSON.stringify(docs.filter((d) => d.metadata.name === 'game-web'));
  assert.equal(text.includes('API_PROXY_ORIGIN'), false);
  assert.equal(text.includes('API_INTERNAL_ORIGIN'), false);
  assert.equal(text.includes('game-api.lab-edge'), false);
  assert.equal(text.includes('lab-edge.svc'), false);
  const probe = webDeployment(docs).spec.template.spec.containers[0].readinessProbe;
  assert.deepEqual(probe, { httpGet: { path: '/healthz/ready', port: 'http' }, periodSeconds: 5, timeoutSeconds: 2, failureThreshold: 12 });
});

test('web binding: dev-slot profile and derived slot namespace, no origin env', () => {
  for (const [slot, port] of [['dev-1', 3100], ['dev-12', 3300]]) {
    const docs = render('development', { section: 'all', ...deriveDevWorkloadBindings(slot, port) });
    const env = webEnvMap(docs);
    assert.deepEqual(Object.keys(env).sort(), [
      'OFFSCREEN_DEV_RUNTIME_RECEIPT_DIR', 'OFFSCREEN_DEV_SLOT', 'OFFSCREEN_WEB_API_NAMESPACE', 'OFFSCREEN_WEB_PROFILE',
    ]);
    assert.equal(env.OFFSCREEN_WEB_PROFILE, 'dev-slot');
    assert.equal(env.OFFSCREEN_DEV_SLOT, slot);
    assert.equal(env.OFFSCREEN_WEB_API_NAMESPACE, `offscreen-dev-${slot.slice(4)}`);
    const probe = webDeployment(docs).spec.template.spec.containers[0].readinessProbe;
    assert.deepEqual(probe.httpGet, { path: '/healthz/ready', port: 'http' });
    assert.equal(probe.tcpSocket, undefined);
    assert.equal(probe.failureThreshold, 24);
    assert.equal(probe.periodSeconds, 5);
    assert.equal(probe.timeoutSeconds, 2);
    // Other roles keep their TCP probes.
    for (const d of docs.filter((x) => x.kind === 'Deployment' && ['game-api', 'game-authority'].includes(x.metadata.name))) {
      assert.deepEqual(d.spec.template.spec.containers[0].readinessProbe.tcpSocket, { port: 'http' });
    }
  }
});

test('web binding negative: foreign or mismatched namespace cannot render a web Deployment', () => {
  for (const namespace of ['offscreen-dev-2', 'lab-edge', 'offscreen-dev-01', 'Offscreen-Dev-1', '']) {
    const overlay = deriveDevWorkloadBindings('dev-1', 3100);
    overlay.bindings.namespace = namespace;
    expectHelmFails('development', overlay, /bindings\.namespace|namespace/);
  }
  const bad = deriveDevWorkloadBindings('dev-1', 3100);
  bad.bindings.slotId = 'dev-0';
  expectHelmFails('development', bad, /slotId|pattern/);
  for (const webApiNamespace of ['offscreen-dev-1', 'offscreen-dev-', 'Bad_NS', 'a.b', '', '-x', 'x'.repeat(64)]) {
    expectHelmFails('release', { section: 'edge', release: { webApiNamespace } }, /webApiNamespace|pattern|not/);
  }
});

test('web binding: optional agent-worker leaves web and the six roles byte-identical', () => {
  const plain = render('development', { section: 'all', ...deriveDevWorkloadBindings('dev-1', 3100) });
  const withAgent = render('development', devWithAgent(AGENT));
  assert.deepEqual(withAgent.filter((d) => d.metadata.name !== 'agent-worker'), plain);
  assert.deepEqual(webEnvMap(withAgent), webEnvMap(plain));
});
