import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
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
const RETIRED_RELEASE_WORKER_DEPLOYMENTS = new Set(['game-control', 'game-executor', 'game-relay']);
const RELEASE_EDGE_DEPLOYMENTS = ['game-web', 'game-api', 'game-authority'];
const dev1Baseline = JSON.parse(readFileSync(join(fixtures, 'dev-1-baseline.json'), 'utf8'));
const dev2Baseline = JSON.parse(readFileSync(join(fixtures, 'dev-2-baseline.json'), 'utf8'));
const DEV_EDGE_ROLES = ['game-web', 'game-api', 'game-authority'];
const HISTORICAL_SLOT_WORKER_ROLES = ['game-control', 'game-executor', 'game-relay'];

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
  const baselineWorkload = releaseBaseline.filter(
    (doc) =>
      doc.kind !== 'HTTPRoute' &&
      doc.kind !== 'Job' &&
      !(doc.kind === 'Deployment' && RETIRED_RELEASE_WORKER_DEPLOYMENTS.has(doc.metadata?.name)),
  );
  for (const expected of baselineWorkload) {
    const key = `${expected.kind}/${expected.metadata.namespace}/${expected.metadata.name}`;
    assert.ok(renderedByKey.has(key), `missing ${key}`);
    assert.deepEqual(renderedByKey.get(key), normalizeReleaseDocument(expected));
  }
  assert.equal(
    rendered.some(
      (doc) => doc.kind === 'Deployment' && RETIRED_RELEASE_WORKER_DEPLOYMENTS.has(doc.metadata?.name),
    ),
    false,
  );
  assert.equal(rendered.length, 9);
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
    assert.equal(rendered.length, 7);
    const renderedByKey = indexDocuments(rendered.map(normalizeDevDocument));
    const activeBaseline = baseline.filter(
      (expected) =>
        !(expected.kind === 'Deployment' && HISTORICAL_SLOT_WORKER_ROLES.includes(expected.metadata?.name)),
    );
    for (const expected of activeBaseline) {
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

test('replicasByRole: release refuses retired worker role overrides', () => {
  const dir = mkdtempSync(join(tmpdir(), 'offscreen-values-'));
  const file = join(dir, 'values.yaml');
  writeFileSync(file, 'replicasByRole:\n  executor: 3\n  api: 2\n');
  try {
    assert.throws(
      () =>
        renderWorkloadDocuments({
          profile: 'release',
          section: 'all',
          valuesPath: file,
        }),
      /retired worker role override: executor/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('replicasByRole: release api 2 changes only game-api', () => {
  const rendered = render('release', {
    section: 'all',
    replicasByRole: { api: 2 },
  });
  const deployments = rendered.filter((doc) => doc.kind === 'Deployment');
  for (const doc of deployments) {
    const name = doc.metadata.name;
    const expected = name === 'game-api' ? 2 : 1;
    assert.equal(doc.spec.replicas, expected, name);
  }
});

test('experiments/release-replicas.yaml: api/authority 2, other edge roles default 1', () => {
  const examplePath = join(workloadsRoot, 'profiles/experiments/release-replicas.yaml');
  const docs = renderWorkloadDocuments({
    profile: 'release',
    section: 'all',
    valuesPath: examplePath,
  });
  const expectedByDeployment = {
    'game-api': 2,
    'game-authority': 2,
    'game-web': 1,
  };
  const deployments = docs.filter((doc) => doc.kind === 'Deployment');
  assert.equal(deployments.length, 3);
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

test('release workers section emits namespace only', () => {
  const docs = render('release', { section: 'workers' });
  assert.equal(docs.some((doc) => doc.kind === 'Deployment'), false);
  assert.equal(docs.some((doc) => doc.kind === 'Namespace' && doc.metadata.name === 'lab-workers'), true);
});

test('trimmed profiles: release edge roles and dev three-app roles unchanged', () => {
  const releaseAll = render('release', { section: 'all' });
  const releaseDeployments = releaseAll.filter((doc) => doc.kind === 'Deployment');
  assert.deepEqual(releaseDeployments.map((doc) => doc.metadata.name).sort(), [...RELEASE_EDGE_DEPLOYMENTS].sort());

  const migrateOnly = render('release', { section: 'migration' });
  assert.equal(migrateOnly.length, 1);
  assert.equal(migrateOnly[0].kind, 'Job');
  assert.equal(migrateOnly[0].metadata.name, 'game-migrate');
  assert.equal(migrateOnly[0].metadata.namespace, 'lab-edge');

  const releaseNamespaces = new Set(
    releaseAll.flatMap((doc) => {
      if (doc.kind === 'Namespace') return [doc.metadata.name];
      return doc.metadata?.namespace ? [doc.metadata.namespace] : [];
    }),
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
  assert.deepEqual(devDeployments.map((doc) => doc.metadata.name).sort(), [...DEV_EDGE_ROLES].sort());
  assert.equal(
    devDeployments.some((doc) => HISTORICAL_SLOT_WORKER_ROLES.includes(doc.metadata.name)),
    false,
  );
  assert.ok(devAll.every((doc) => !doc.metadata?.namespace || doc.metadata.namespace === 'offscreen-dev-1'));
  assert.ok(
    devDeployments.every(
      (doc) => doc.metadata.labels['offscreen.dev/slot'] === 'dev-1' && doc.spec.template.metadata.labels['offscreen.dev/slot'] === 'dev-1',
    ),
  );

  const devApi = devAll.find((doc) => doc.kind === 'Deployment' && doc.metadata.name === 'game-api');
  assert.equal(deploymentContainer(devApi).image, 'offscreen-dev-workspace:dev-1-api');
  assert.deepEqual(secretEnvNames(devApi), ['dev-1-app/better-auth-secret', 'dev-1-app/github-client-id', 'dev-1-app/github-client-secret', 'dev-1-run-auth/uri']);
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
  const authority = rendered.find((doc) => doc.kind === 'Deployment' && doc.metadata.name === 'game-authority');
  assert.equal(envLiteral(authority, 'OFFSCREEN_DOCUMENT_S3_ENDPOINT')?.value, 'https://s3.example.com');
  assert.equal(envLiteral(authority, 'OFFSCREEN_DOCUMENT_S3_FORCE_PATH_STYLE')?.value, 'false');
  const api = rendered.find((doc) => doc.kind === 'Deployment' && doc.metadata.name === 'game-api');
  const apiNames = deploymentEnv(api).map((item) => item.name);
  assert.ok(!apiNames.some((name) => name.startsWith('OFFSCREEN_DOCUMENT_')));
  assert.ok(!apiNames.includes('GAME_AUTHORITY_MODE'));
  assert.ok(!apiNames.includes('GAME_AUTHORITY_ORIGIN'));
  const names = deploymentEnv(authority).map((item) => item.name);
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
    assert.equal(docs.length, 7);
    assert.equal(docs.some((d) => d.metadata.name === 'agent-worker'), false);
    const byKey = indexDocuments(docs.map(normalizeDevDocument));
    const activeBaseline = baseline.filter(
      (expected) =>
        !(expected.kind === 'Deployment' && HISTORICAL_SLOT_WORKER_ROLES.includes(expected.metadata?.name)),
    );
    for (const expected of activeBaseline) {
      assert.deepEqual(byKey.get(`${expected.kind}/${expected.metadata.namespace}/${expected.metadata.name}`), normalizeDevDocument(expected));
    }
  }
});

test('agent binding: registry binding does not render a Deployment after HOR-WORKER-01 retirement', () => {
  const plain = render('development', { section: 'all', ...deriveDevWorkloadBindings('dev-1', 3100) });
  const withAgent = render('development', devWithAgent(AGENT));
  assert.deepEqual(withAgent, plain);
  assert.equal(withAgent.some((d) => d.metadata?.name === 'agent-worker'), false);
});

test('agent binding: optional fields in registry do not change rendered chart output', () => {
  for (const replicas of [0, 2]) {
    assert.equal(
      render('development', devWithAgent({ ...AGENT, replicas })).some((d) => d.metadata?.name === 'agent-worker'),
      false,
    );
  }
  assert.equal(
    render('development', devWithAgent({ ...AGENT, memoryProfile: 'fallback' })).some((d) => d.metadata?.name === 'agent-worker'),
    false,
  );
  assert.equal(
    render('development', devWithAgent(AGENT, 'dev-2', 3200)).some((d) => d.metadata?.name === 'agent-worker'),
    false,
  );
  for (const section of ['all', 'deployments', 'namespaces', 'services']) {
    assert.equal(
      render('development', devWithAgent(AGENT, 'dev-1', 3100, section)).some((d) => d.metadata?.name === 'agent-worker'),
      false,
    );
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
    const api = docs.find((x) => x.kind === 'Deployment' && x.metadata.name === 'game-api');
    assert.deepEqual(api.spec.template.spec.containers[0].readinessProbe.httpGet, {
      path: '/api/health/ready',
      port: 'http',
    });
    assert.equal(api.spec.template.spec.containers[0].readinessProbe.tcpSocket, undefined);
    const authority = docs.find((x) => x.kind === 'Deployment' && x.metadata.name === 'game-authority');
    assert.deepEqual(authority.spec.template.spec.containers[0].readinessProbe.tcpSocket, { port: 'http' });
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
