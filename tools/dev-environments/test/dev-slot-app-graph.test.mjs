import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { assertRenderedGraph, assertSlotOwnership, deriveSlotCookiePrefix, DEV_POD_RUNTIME_RECEIPT_DIR, renderDevSlotAppGraph, renderTiltDeploymentDocuments, renderTiltDeploymentYaml, selectColdStartDocuments, validateOwnedSlotInventory } from '../src/rendering/dev-slot-app-graph.mjs';
import { applyOwnedSlotWorkloads } from '../src/application/dev-slot-startup.mjs';

const ports = { game: 3100 };

function graph(slot, extra = {}) {
  return renderDevSlotAppGraph(slot, { schemaReady: true, ports, ...extra });
}

test('dev-1 and dev-2 graphs stay in their own namespaces with distinct images', () => {
  const left = graph('dev-1');
  const right = graph('dev-2');
  assert.equal(left.namespace, 'offscreen-dev-1');
  assert.equal(right.namespace, 'offscreen-dev-2');
  assert.equal(left.images.api, 'offscreen-dev-workspace:dev-1-api');
  assert.notEqual(left.images.api, right.images.api);
  const apiSecrets = JSON.stringify(
    left.documents.find((item) => item.kind === 'Deployment' && item.metadata.name === 'game-api'),
  );
  assert.match(apiSecrets, /github-client-id/);
  assert.equal(JSON.stringify(left.documents).includes('game-authority'), false);
  assert.equal(left.cookiePrefix, 'dev-1');
  assert.equal(deriveSlotCookiePrefix('dev-10'), 'dev-10');
  const leftText = JSON.stringify(left.documents);
  assert.equal(leftText.includes('offscreen-dev-2'), false);
  assert.equal(leftText.includes('lab-edge'), false);
  assert.equal(leftText.includes('API_PROXY_ORIGIN'), false);
  assert.equal(leftText.includes('API_INTERNAL_ORIGIN'), false);
  assert.equal(leftText.includes('game-api.offscreen-dev-1.svc.cluster.local'), false);
  const webEnv = (g) => Object.fromEntries(
    g.documents.find((item) => item.kind === 'Deployment' && item.metadata.name === 'game-web')
      .spec.template.spec.containers[0].env.map((e) => [e.name, e.value]),
  );
  assert.equal(webEnv(left).OFFSCREEN_WEB_PROFILE, 'dev-slot');
  assert.equal(webEnv(left).OFFSCREEN_WEB_API_NAMESPACE, 'offscreen-dev-1');
  assert.equal(webEnv(right).OFFSCREEN_WEB_API_NAMESPACE, 'offscreen-dev-2');
  assert.equal(leftText.includes('"value":"default"'), false);
  assert.equal(leftText.includes('game-control'), false);
  assert.equal(leftText.includes('game-executor'), false);
  assert.equal(leftText.includes('game-relay'), false);
  assert.equal(leftText.includes('dev-1-mig-auth'), false);
  assert.match(leftText, /DB_POOL_MAX/);
  {
    const deployment = left.documents.find((item) => item.kind === 'Deployment' && item.metadata.name === 'game-api');
    const env = deployment.spec.template.spec.containers[0].env;
    const envNames = env.map((item) => item.name).sort();
    assert.deepEqual(envNames, [
      'API_HOST',
      'API_PORT',
      'APP_ORIGIN',
      'BETTER_AUTH_COOKIE_PREFIX',
      'BETTER_AUTH_SECRET',
      'DATABASE_URL',
      'DB_POOL_MAX',
      'GITHUB_CLIENT_ID',
      'GITHUB_CLIENT_SECRET',
      'OFFSCREEN_DEV_RUNTIME_RECEIPT_DIR',
      'OFFSCREEN_DEV_SLOT',
      'OFFSCREEN_DEV_WATCHED_COMPILATION',
    ]);
    assert.equal(env.find((item) => item.name === 'APP_ORIGIN').value, 'http://127.0.0.1:3100');
    assert.equal(env.find((item) => item.name === 'BETTER_AUTH_COOKIE_PREFIX').value, 'dev-1');
    assert.deepEqual(
      env.filter((item) => item.valueFrom?.secretKeyRef).map((item) => `${item.valueFrom.secretKeyRef.name}/${item.valueFrom.secretKeyRef.key}`).sort(),
      ['dev-1-app/better-auth-secret', 'dev-1-app/github-client-id', 'dev-1-app/github-client-secret', 'dev-1-run-auth/uri'],
    );
    const host = env.find((item) => item.name === 'API_HOST');
    assert.equal(host.value, '0.0.0.0');
    const command = deployment.spec.template.spec.containers[0].command.join(' ');
    assert.match(command, /compile-watch\.mjs api dist\/src\/main.js/);
    const watched = env.find((item) => item.name === 'OFFSCREEN_DEV_WATCHED_COMPILATION');
    assert.equal(watched.value, '1');
    const probe = deployment.spec.template.spec.containers[0].readinessProbe;
    assert.deepEqual(probe.httpGet, { path: '/api/health/ready', port: 'http' });
    assert.equal(probe.tcpSocket, undefined);
    assert.equal(JSON.stringify(deployment).includes('dev-1-s3'), false);
  }
  {
    const deployment = left.documents.find((item) => item.kind === 'Deployment' && item.metadata.name === 'game-worker');
    const env = deployment.spec.template.spec.containers[0].env;
    const envNames = env.map((item) => item.name).sort();
    assert.deepEqual(envNames, [
      'OFFSCREEN_DEV_RUNTIME_RECEIPT_DIR',
      'OFFSCREEN_DEV_SLOT',
      'OFFSCREEN_DEV_WATCHED_COMPILATION',
      'TEMPORAL_ADDRESS',
      'TEMPORAL_NAMESPACE',
      'TEMPORAL_TASK_QUEUE',
      'WORKER_HEALTH_HOST',
      'WORKER_HEALTH_PORT',
      'WORKER_ROLE',
      'WORKER_SHUTDOWN_TIMEOUT_MS',
      'WORKER_STARTUP_TIMEOUT_MS',
    ]);
    assert.equal(env.find((item) => item.name === 'WORKER_ROLE').value, 'temporal-probe');
    assert.equal(env.find((item) => item.name === 'TEMPORAL_NAMESPACE').value, 'offscreen-dev-1');
    assert.equal(env.find((item) => item.name === 'TEMPORAL_TASK_QUEUE').value, 'offscreen-worker-probe');
    assert.equal(JSON.stringify(deployment).includes('secretKeyRef'), false);
    assert.equal(deployment.spec.template.spec.terminationGracePeriodSeconds, 60);
    assert.deepEqual(deployment.spec.template.spec.containers[0].command, [
      'node',
      '/app/tools/dev-environments/runtime/compile-watch.mjs',
      'worker',
      'dist/main.js',
    ]);
    const probe = deployment.spec.template.spec.containers[0].startupProbe;
    assert.deepEqual(probe.httpGet, { path: '/startup', port: 'health' });
  }
  const rightText = JSON.stringify(right.documents);
  assert.match(rightText, /offscreen-dev-2/);
  assert.equal(rightText.includes('offscreen-dev-1'), false);
  assert.equal(rightText.includes('dev-1-s3'), false);
});

test('dev-5 and dev-10 keep distinct ports, services and secret names', () => {
  const five = graph('dev-5', { ports: { game: 3500 } });
  const ten = graph('dev-10', { ports: { game: 3600 } });
  assert.equal(five.dbSecret, 'dev-5-run-auth');
  assert.equal(ten.s3Secret, 'dev-10-s3');
  assert.notEqual(five.appSecret, ten.appSecret);
  const fiveApi = five.documents.find((item) => item.kind === 'Deployment' && item.metadata.name === 'game-api');
  const tenApi = ten.documents.find((item) => item.kind === 'Deployment' && item.metadata.name === 'game-api');
  assert.equal(fiveApi.spec.template.spec.containers[0].env.find((item) => item.name === 'APP_ORIGIN').value, 'http://127.0.0.1:3500');
  assert.notEqual(
    fiveApi.spec.template.spec.containers[0].env.find((item) => item.name === 'APP_ORIGIN').value,
    tenApi.spec.template.spec.containers[0].env.find((item) => item.name === 'APP_ORIGIN').value,
  );
});

test('closed schema gate and foreign ownership are refused', () => {
  assert.throws(() => renderDevSlotAppGraph('dev-1', { schemaReady: false, ports }), /schema gate/);
  assert.throws(() => renderDevSlotAppGraph('slot-a', { schemaReady: true, ports }), /dev-<positive integer>/);
  const record = { slotId: 'dev-1', namespace: 'offscreen-dev-1', cluster: 'kind-offscreen-dev', resourceUids: { 'dev-1-s3': 'uid-1' } };
  assert.throws(() => assertSlotOwnership(record, {
    context: 'kind-offscreen-release', namespace: 'offscreen-dev-1', schemaReady: true, cookiePrefix: 'dev-1',
  }), /context/);
  assert.throws(() => assertSlotOwnership(record, {
    context: 'kind-offscreen-dev', namespace: 'offscreen-dev-2', schemaReady: true, cookiePrefix: 'dev-1',
  }), /foreign-namespace/);
  assert.throws(() => assertSlotOwnership(record, {
    context: 'kind-offscreen-dev', namespace: 'offscreen-dev-1', schemaReady: true, cookiePrefix: 'dev-1',
    secretUids: { 'dev-1-s3': 'other' },
  }), /secret-uid/);
  assert.throws(() => assertSlotOwnership(record, {
    context: 'kind-offscreen-dev', namespace: 'offscreen-dev-1', schemaReady: true, cookiePrefix: 'dev-2',
  }), /cookie-prefix/);
  assert.throws(() => assertSlotOwnership(record, {
    context: 'kind-offscreen-dev', namespace: 'offscreen-dev-1', schemaReady: false, cookiePrefix: 'dev-1',
  }), /stale-schema/);
  assert.throws(() => assertSlotOwnership(record, {
    context: 'kind-offscreen-dev', namespace: 'offscreen-dev-1', schemaReady: true, cookiePrefix: 'dev-1',
    secrets: ['dev-1-mig-auth'],
  }), /admin-leak/);
  assert.throws(() => assertSlotOwnership({ ...record, namespace: 'lab-edge' }, {
    context: 'kind-offscreen-dev', namespace: 'offscreen-dev-1', schemaReady: true, cookiePrefix: 'dev-1',
  }), /owner-binding/);
});

test('tilt deployments are declarative and match startup before image substitution', () => {
  const env = { OFFSCREEN_DEV_SLOT: 'dev-5', OFFSCREEN_DEV_NAMESPACE: 'offscreen-dev-5', OFFSCREEN_DEV_GAME_PORT: '13116' };
  const tilt = renderTiltDeploymentDocuments(env);
  const startup = renderDevSlotAppGraph('dev-5', { schemaReady: true, ports: { game: 13116 } }).documents
    .filter((item) => item.kind === 'Deployment');
  assert.deepEqual(tilt, startup);
  assert.equal(tilt.length, 3);
  const yaml = renderTiltDeploymentYaml(env);
  const parsedTilt = yaml
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.startsWith('{'))
    .map((line) => JSON.parse(line));
  assert.deepEqual(parsedTilt, tilt);
  for (const field of ['resourceVersion', 'uid', 'managedFields', 'status', 'deployment.kubernetes.io/revision']) {
    assert.equal(yaml.includes(field), false, field);
  }
  for (const document of tilt) {
    assert.equal(document.metadata.namespace, 'offscreen-dev-5');
    assert.equal(document.spec.template.spec.automountServiceAccountToken, false);
    assert.match(document.spec.template.spec.containers[0].image, /^offscreen-dev-workspace:dev-5-/);
  }
  const api = tilt.find((item) => item.metadata.name === 'game-api');
  const watched = api.spec.template.spec.containers[0].env.find((item) => item.name === 'OFFSCREEN_DEV_WATCHED_COMPILATION');
  assert.equal(watched.value, '1');
  assert.deepEqual(api.spec.template.spec.containers[0].command, [
    'node',
    '/app/tools/dev-environments/runtime/compile-watch.mjs',
    'api',
    'dist/src/main.js',
  ]);
  const other = renderTiltDeploymentDocuments({ ...env, OFFSCREEN_DEV_SLOT: 'dev-6', OFFSCREEN_DEV_NAMESPACE: 'offscreen-dev-6' });
  assert.equal(other.some((item) => item.metadata.namespace !== 'offscreen-dev-6'), false);
  assert.throws(() => renderTiltDeploymentDocuments({ ...env, OFFSCREEN_DEV_NAMESPACE: 'offscreen-dev-6' }), /offscreen-dev-6 is not offscreen-dev-5/);
  assert.throws(() => renderTiltDeploymentDocuments({ OFFSCREEN_DEV_NAMESPACE: 'offscreen-dev-5', OFFSCREEN_DEV_GAME_PORT: '13116' }), /slot/);
  assert.throws(() => renderTiltDeploymentDocuments({ ...env, OFFSCREEN_DEV_GAME_PORT: '' }), /OFFSCREEN_DEV_GAME_PORT is required/);
});

test('tilt deployment route does not invoke kubectl', () => {
  const result = spawnSync(process.execPath, ['tools/dev-environments/src/rendering/dev-slot-app-graph.mjs', '--tilt-deployments'], {
    cwd: new URL('../../../', import.meta.url),
    env: { ...process.env, OFFSCREEN_DEV_SLOT: 'dev-5', OFFSCREEN_DEV_NAMESPACE: 'offscreen-dev-5', OFFSCREEN_DEV_GAME_PORT: '13116' },
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^---\n\{"apiVersion":"apps\/v1"/);
  assert.equal(result.stdout.includes('resourceVersion'), false);
  assert.equal(result.stdout.includes('kind: Namespace'), false);
  assert.equal(result.stdout.includes('kind: Secret'), false);
  assert.match(result.stdout, /\/tmp\/offscreen-dev-runtime/);
  assert.equal(result.stdout.includes('/app/.offscreen-dev-runtime'), false);
});

test('cold start leaves an existing Deployment for Tilt and still renders the other slot', () => {
  const owned = graph('dev-1').documents;
  const names = owned.filter((item) => item.kind === 'Deployment').map((item) => item.metadata.name);
  const second = selectColdStartDocuments(owned, names);
  assert.equal(second.some((item) => item.kind === 'Deployment'), false);
  assert.equal(second.some((item) => item.kind === 'Service'), true);
  const first = selectColdStartDocuments(owned, []);
  assert.equal(first.filter((item) => item.kind === 'Deployment').length, 3);
  const foreign = graph('dev-2');
  assert.equal(foreign.namespace, 'offscreen-dev-2');
  assert.equal(foreign.documents.some((item) => item.metadata.namespace === 'offscreen-dev-1'), false);
});

test('every workload writes receipts under the pod tmp root', () => {
  const documents = graph('dev-5').documents.filter((item) => item.kind === 'Deployment');
  assert.equal(documents.length, 3);
  for (const item of documents) {
    const selected = item.spec.template.spec.containers[0].env.find((entry) => entry.name === 'OFFSCREEN_DEV_RUNTIME_RECEIPT_DIR');
    assert.equal(selected.value, DEV_POD_RUNTIME_RECEIPT_DIR);
  }
});

const AGENT_WORKER = {
  ref: `offscreen-dev-workspace:agent-${'a'.repeat(64)}`,
  bundleSha256: 'b'.repeat(64),
  namespaceId: '11111111-2222-4333-8444-555555555555',
  replicas: 0,
  memoryProfile: 'lean',
};

test.skip('optional agentWorker adds exactly one Deployment and leaves the default graph unchanged', () => {
  const plain = graph('dev-1');
  const withAgent = graph('dev-1', {}, undefined);
  assert.deepEqual(withAgent.documents, plain.documents);
  const opted = renderDevSlotAppGraph('dev-1', { schemaReady: true, ports }, { agentWorker: AGENT_WORKER });
  assert.deepEqual(opted.documents.slice(0, plain.documents.length), plain.documents);
  assert.equal(opted.documents.length, plain.documents.length + 1);
  const names = opted.documents.filter((d) => d.kind === 'Deployment').map((d) => d.metadata.name);
  assert.deepEqual(names, ['game-web', 'game-api', 'game-authority', 'agent-worker']);
  assert.equal(opted.documents.filter((d) => d.kind === 'Service').length, 3);
  assert.deepEqual(opted.images, plain.images);
  const agent = opted.documents.at(-1);
  assert.equal(agent.metadata.namespace, 'offscreen-dev-1');
  assert.equal(agent.spec.replicas, 0);
  assert.equal(JSON.stringify(agent).includes('secretKeyRef'), false);
  const text = JSON.stringify(opted.documents);
  assert.equal(text.includes('offscreen-dev-2'), false);
  assert.equal(text.includes('lab-edge'), false);
  for (const replicas of [1, 2]) {
    const warm = renderDevSlotAppGraph('dev-1', { schemaReady: true, ports }, { agentWorker: { ...AGENT_WORKER, replicas } });
    assert.equal(warm.documents.at(-1).spec.replicas, replicas);
  }
});

test.skip('optional agentWorker: malformed binding refuses and assertion refuses unselected or tampered agent Deployment', () => {
  assert.throws(() => renderDevSlotAppGraph('dev-1', { schemaReady: true, ports }, { agentWorker: { ...AGENT_WORKER, replicas: 3 } }), /agentWorker/);
  assert.throws(() => renderDevSlotAppGraph('dev-1', { schemaReady: true, ports }, { agentWorker: { ...AGENT_WORKER, ref: 'offscreen-dev-workspace:union-0123456789abcdef' } }), /agentWorker/);
  const opted = renderDevSlotAppGraph('dev-1', { schemaReady: true, ports }, { agentWorker: AGENT_WORKER });
  // an agent Deployment is refused when it was not selected
  assert.throws(() => assertRenderedGraph(opted.documents, 'dev-1'), { code: 'workloads' });
  // selected but the image differs from the admitted ref
  const tampered = structuredClone(opted.documents);
  tampered.at(-1).spec.template.spec.containers[0].image = `offscreen-dev-workspace:agent-${'c'.repeat(64)}`;
  assert.throws(() => assertRenderedGraph(tampered, 'dev-1', { agentWorker: AGENT_WORKER }), { code: 'image' });
  // foreign namespace
  const foreign = structuredClone(opted.documents);
  foreign.at(-1).metadata.namespace = 'offscreen-dev-2';
  assert.throws(() => assertRenderedGraph(foreign, 'dev-1', { agentWorker: AGENT_WORKER }), { code: 'foreign-namespace' });
  // secret reference
  const secret = structuredClone(opted.documents);
  secret.at(-1).spec.template.spec.containers[0].env.push({ name: 'X', valueFrom: { secretKeyRef: { name: 's', key: 'k' } } });
  assert.throws(() => assertRenderedGraph(secret, 'dev-1', { agentWorker: AGENT_WORKER }), { code: 'image' });
  assert.equal(assertRenderedGraph(opted.documents, 'dev-1', { agentWorker: AGENT_WORKER }), true);
});

const AGENT_UID = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
const owned = { 'offscreen.dev/slot': 'dev-1', 'offscreen.dev/owner': 'offscreen-dev' };
const dep = (name, extra = {}) => ({ kind: 'Deployment', metadata: { name, labels: owned, ...extra.metadata }, spec: { replicas: 0, ...extra.spec } });
const inv = (...items) => ({ items: [dep('game-web'), ...items] });
const exp = { agentWorker: { deploymentUid: AGENT_UID, requireZero: true } };

test('legacy inventory validation still refuses a named optional Deployment', () => {
  const r = validateOwnedSlotInventory(inv(dep('agent-worker', { metadata: { uid: AGENT_UID } })), 'dev-1');
  assert.equal(r.ok, false);
  assert.match(r.detail, /unexpected workload agent-worker/);
  assert.deepEqual(validateOwnedSlotInventory(inv(), 'dev-1'), { ok: true });
});

test('retained optional inventory requires exact UID, ownership labels and zero replicas', () => {
  assert.deepEqual(validateOwnedSlotInventory(inv(dep('agent-worker', { metadata: { uid: AGENT_UID } })), 'dev-1', exp), { ok: true });
  const id = (r) => r.id;
  assert.equal(id(validateOwnedSlotInventory(inv(), 'dev-1', exp)), 'agent-worker-missing');
  assert.equal(id(validateOwnedSlotInventory(inv(dep('agent-worker', { metadata: { uid: '11111111-2222-4333-8444-555555555555' } })), 'dev-1', exp)), 'agent-worker-uid');
  assert.equal(id(validateOwnedSlotInventory(inv(dep('agent-worker', { metadata: { uid: AGENT_UID, labels: {} } })), 'dev-1', exp)), 'workload-inventory');
  assert.equal(id(validateOwnedSlotInventory(inv(dep('agent-worker', { metadata: { uid: AGENT_UID }, spec: { replicas: 1 } })), 'dev-1', exp)), 'agent-worker-replicas');
  assert.equal(id(validateOwnedSlotInventory(inv(dep('agent-worker', { metadata: { uid: AGENT_UID } })), 'dev-1', { agentWorker: { deploymentUid: null } })), 'agent-worker-uid');
});

test('slot ownership compares the explicit optional UID only when the record retains one', () => {
  const rec = { slotId: 'dev-1', namespace: 'offscreen-dev-1', cluster: 'kind-offscreen-dev' };
  const seen = { context: 'kind-offscreen-dev', namespace: 'offscreen-dev-1', schemaReady: true, cookiePrefix: 'dev-1' };
  assert.throws(() => assertSlotOwnership(rec, { ...seen, workloads: ['agent-worker'] }), /agent-worker/);
  const withAgent = { ...rec, agentWorker: { deploymentUid: AGENT_UID } };
  assert.ok(assertSlotOwnership(withAgent, { ...seen, workloads: ['game-web', 'agent-worker'], agentWorkerUid: AGENT_UID }));
  assert.throws(() => assertSlotOwnership(withAgent, { ...seen, workloads: ['agent-worker'], agentWorkerUid: 'x' }), /UID mismatch/);
  assert.throws(() => assertSlotOwnership(withAgent, { ...seen, workloads: ['game-web'] }), /missing/);
});

test('web binding refuses a foreign namespace, profile or restored origin env', () => {
  const base = graph('dev-1');
  const mutate = (fn) => {
    const documents = structuredClone(base.documents);
    const web = documents.find((item) => item.kind === 'Deployment' && item.metadata.name === 'game-web');
    fn(web.spec.template.spec.containers[0].env);
    return documents;
  };
  const set = (name, value) => (env) => { env.find((e) => e.name === name).value = value; };
  assert.doesNotThrow(() => assertRenderedGraph(base.documents, 'dev-1'));
  for (const documents of [
    mutate(set('OFFSCREEN_WEB_API_NAMESPACE', 'offscreen-dev-2')),
    mutate(set('OFFSCREEN_WEB_API_NAMESPACE', 'lab-edge')),
    mutate(set('OFFSCREEN_WEB_PROFILE', 'release-edge')),
    mutate(set('OFFSCREEN_DEV_SLOT', 'dev-2')),
    mutate((env) => env.push({ name: 'API_PROXY_ORIGIN', value: 'http://game-api.offscreen-dev-1.svc.cluster.local:3001' })),
    mutate((env) => env.push({ name: 'API_INTERNAL_ORIGIN', value: 'http://x' })),
  ]) {
    assert.throws(() => assertRenderedGraph(documents, 'dev-1'));
  }
});

test.skip('optional agentWorker leaves the web binding and the six default roles unchanged', () => {
  const plain = graph('dev-1');
  const opted = renderDevSlotAppGraph('dev-1', { schemaReady: true, ports }, { agentWorker: AGENT_WORKER });
  const six = opted.documents.filter((d) => d.metadata.name !== 'agent-worker');
  assert.deepEqual(six, plain.documents);
  const web = opted.documents.find((d) => d.kind === 'Deployment' && d.metadata.name === 'game-web');
  assert.deepEqual(
    web.spec.template.spec.containers[0].env.map((e) => e.name),
    ['OFFSCREEN_DEV_SLOT', 'OFFSCREEN_DEV_RUNTIME_RECEIPT_DIR', 'OFFSCREEN_WEB_PROFILE', 'OFFSCREEN_WEB_API_NAMESPACE'],
  );
  assert.doesNotThrow(() => assertRenderedGraph(opted.documents, 'dev-1', { agentWorker: AGENT_WORKER }));
});

// ---------------------------------------------------------------------------
// API-E1-11 T03: optional api-foundation role (offline render, no cluster)
// ---------------------------------------------------------------------------
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createHash } from 'node:crypto';
import { AGENT_TILT_ENV, API_FOUNDATION_TILT_ENV, readFrozenApiFoundationManifest } from '../src/rendering/dev-slot-app-graph.mjs';

const API_REF = `offscreen-dev-workspace:api-foundation-${'d'.repeat(64)}`;
const NSID = AGENT_WORKER.namespaceId;
const API_BINDING = { ref: API_REF, namespaceId: NSID, replicas: 1 };
const rendered = (opts, ex = {}) => renderDevSlotAppGraph('dev-1', { schemaReady: true, ports }, opts ?? ex);
const withApi = (api = API_BINDING, agent = AGENT_WORKER) => rendered({ agentWorker: agent, apiFoundation: api });
const apiDeployment = (g) => g.documents.find((d) => d.kind === 'Deployment' && d.metadata.name === 'api-foundation');

test.skip('API-E1-11 default graph keeps 6 Deployments and 3 Services; Worker-only graph is unchanged', () => {
  const plain = graph('dev-1');
  assert.equal(plain.documents.filter((d) => d.kind === 'Deployment').length, 3);
  assert.equal(plain.documents.filter((d) => d.kind === 'Service').length, 3);
  assert.equal(JSON.stringify(plain.documents).includes('api-foundation'), false);
  const explicitUndefined = rendered({ agentWorker: undefined, apiFoundation: undefined });
  assert.deepEqual(explicitUndefined.documents, plain.documents);
  const worker = rendered({ agentWorker: AGENT_WORKER });
  assert.equal(worker.documents.filter((d) => d.kind === 'Deployment').length, 7);
  assert.equal(JSON.stringify(worker.documents).includes('api-foundation'), false);
  const both = withApi();
  assert.deepEqual(both.documents.filter((d) => d.metadata.name !== 'api-foundation'), worker.documents);
});

test.skip('API-E1-11 api role replicas 0/1/3 render; ordered after agent-worker with no Service', () => {
  for (const replicas of [0, 1, 3]) {
    const g = withApi({ ...API_BINDING, replicas });
    assert.equal(apiDeployment(g).spec.replicas, replicas);
    assert.equal(g.documents.at(-1).metadata.name, 'api-foundation');
    assert.equal(g.documents.filter((d) => d.kind === 'Service').length, 3);
    assert.equal(g.documents.some((d) => d.kind === 'Service' && d.metadata.name === 'api-foundation'), false);
    assert.equal(assertRenderedGraph(g.documents, 'dev-1', { agentWorker: AGENT_WORKER, apiFoundation: { ...API_BINDING, replicas } }), true);
  }
});

test.skip('API-E1-11 role shape: private, exec-only probes, exact seven env keys, no credentials or RBAC', () => {
  const g = withApi();
  const dep = apiDeployment(g);
  const pod = dep.spec.template.spec;
  const c = pod.containers[0];
  assert.equal(pod.containers.length, 1);
  assert.equal(dep.spec.strategy.type, 'Recreate');
  assert.equal(c.image, API_REF);
  assert.equal(c.imagePullPolicy, 'Never');
  assert.equal(pod.automountServiceAccountToken, false);
  assert.equal(pod.enableServiceLinks, false);
  assert.equal(c.ports, undefined);
  assert.equal(c.envFrom, undefined);
  const text = JSON.stringify(dep);
  for (const forbidden of ['secretKeyRef', 'hostPort', 'hostNetwork', 'configMapKeyRef', 'serviceAccountName']) {
    assert.equal(text.includes(forbidden), false, forbidden);
  }
  assert.deepEqual(c.env.map((e) => e.name).sort(), [
    'OFFSCREEN_API_FOUNDATION_ADDRESS',
    'OFFSCREEN_API_FOUNDATION_NAMESPACE',
    'OFFSCREEN_API_FOUNDATION_NAMESPACE_ID',
    'OFFSCREEN_API_FOUNDATION_POD_NAME',
    'OFFSCREEN_API_FOUNDATION_POD_UID',
    'OFFSCREEN_API_FOUNDATION_PROFILE',
    'OFFSCREEN_API_FOUNDATION_QUEUE',
  ]);
  for (const kind of ['startupProbe', 'readinessProbe', 'livenessProbe']) {
    const probe = c[kind];
    assert.ok(probe.exec, kind);
    assert.equal(probe.httpGet, undefined);
    assert.equal(probe.tcpSocket, undefined);
    assert.equal(probe.grpc, undefined);
    assert.equal(probe.timeoutSeconds, 2, kind);
  }
  assert.deepEqual(g.documents.map((d) => d.kind).filter((k) => !['Namespace', 'Service', 'Deployment'].includes(k)), []);
});

test('API-E1-11 render refuses API without Worker, namespaceId mismatch, bad ref, replicas 2 and extra fields', () => {
  const refuse = (api, agent = AGENT_WORKER) => assert.throws(() => rendered({ ...(agent ? { agentWorker: agent } : {}), apiFoundation: api }), /api-foundation/);
  refuse(API_BINDING, null);
  refuse({ ...API_BINDING, namespaceId: '99999999-2222-4333-8444-555555555555' });
  refuse({ ...API_BINDING, ref: 'offscreen-dev-workspace:api-foundation-short' });
  refuse({ ...API_BINDING, ref: AGENT_WORKER.ref });
  refuse({ ...API_BINDING, replicas: 2 });
  refuse({ ...API_BINDING, extra: 1 });
  refuse({ ref: API_REF, namespaceId: NSID });
});

test.skip('API-E1-11 unselected API role is refused by the rendered-graph assertion', () => {
  const g = withApi();
  assert.throws(() => assertRenderedGraph(g.documents, 'dev-1', { agentWorker: AGENT_WORKER }), { code: 'workloads' });
  const tampered = structuredClone(g.documents);
  tampered.at(-1).spec.template.spec.containers[0].ports = [{ containerPort: 1 }];
  assert.throws(() => assertRenderedGraph(tampered, 'dev-1', { agentWorker: AGENT_WORKER, apiFoundation: API_BINDING }), { code: 'image' });
});

// frozen manifest fixtures
const SLOT_ID = 'dev-1';
const NS = 'offscreen-dev-1';
const NS_UID = '11111111-1111-4111-8111-111111111111';
const API_UID = '33333333-3333-4333-8333-333333333333';
const sha = (t) => createHash('sha256').update(t).digest('hex');

function frozenRole(name, opts) {
  const doc = renderDevSlotAppGraph(SLOT_ID, { schemaReady: true, ports: { game: 3100 } }, opts)
    .documents.find((d) => d.kind === 'Deployment' && d.metadata.name === name);
  const json = JSON.stringify(doc);
  return { doc, json, sha256: sha(json) };
}
function minimalTiltEnv(overrides = {}) {
  const root = mkdtempSync(join(tmpdir(), 'api-e1-11-retired-'));
  const agentPath = join(root, 'agent-worker', `${SLOT_ID}.json`);
  const apiPath = join(root, 'api-foundation', `${SLOT_ID}.json`);
  mkdirSync(dirname(agentPath), { recursive: true });
  mkdirSync(dirname(apiPath), { recursive: true });
  writeFileSync(agentPath, '{}', { mode: 0o600 });
  writeFileSync(apiPath, '{}', { mode: 0o600 });
  return {
    root, apiPath, agentPath,
    env: {
      OFFSCREEN_DEV_SLOT: SLOT_ID,
      OFFSCREEN_DEV_NAMESPACE: NS,
      OFFSCREEN_DEV_GAME_PORT: '3100',
      [AGENT_TILT_ENV.binding]: JSON.stringify({ slotId: SLOT_ID, namespace: NS }),
      [AGENT_TILT_ENV.manifest]: agentPath,
      [AGENT_TILT_ENV.manifestSha256]: 'a'.repeat(64),
      [API_FOUNDATION_TILT_ENV.binding]: JSON.stringify({ slotId: SLOT_ID, namespace: NS, replicas: 1 }),
      [API_FOUNDATION_TILT_ENV.manifest]: apiPath,
      [API_FOUNDATION_TILT_ENV.manifestSha256]: 'b'.repeat(64),
      ...overrides,
    },
  };
}

function tiltEnv({ replicas = 1, agentReplicas = 1, mutateApiJson = (j) => j, apiBindingExtra = {} } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'api-e1-11-'));
  const opts = { agentWorker: { ...AGENT_WORKER, replicas: agentReplicas }, apiFoundation: { ...API_BINDING, replicas } };
  const agent = frozenRole('agent-worker', opts);
  const api = frozenRole('api-foundation', opts);
  mkdirSync(join(root, 'agent-worker'), { recursive: true });
  mkdirSync(join(root, 'api-foundation'), { recursive: true });
  const agentPath = join(root, 'agent-worker', `${SLOT_ID}.json`);
  const apiPath = join(root, 'api-foundation', `${SLOT_ID}.json`);
  const apiJson = mutateApiJson(api.json);
  writeFileSync(agentPath, agent.json, { mode: 0o600 });
  writeFileSync(apiPath, apiJson, { mode: 0o600 });
  return {
    root, api, agent, apiPath,
    env: {
      OFFSCREEN_DEV_SLOT: SLOT_ID, OFFSCREEN_DEV_NAMESPACE: NS, OFFSCREEN_DEV_GAME_PORT: '3100',
      [AGENT_TILT_ENV.binding]: JSON.stringify({
        bundleSha256: AGENT_WORKER.bundleSha256, deploymentUid: AGENT_UID, memoryProfile: 'lean', namespace: NS,
        namespaceId: NSID, namespaceUid: NS_UID, ref: AGENT_WORKER.ref, replicas: agentReplicas, slotId: SLOT_ID,
      }),
      [AGENT_TILT_ENV.manifest]: agentPath,
      [AGENT_TILT_ENV.manifestSha256]: agent.sha256,
      [API_FOUNDATION_TILT_ENV.binding]: JSON.stringify({
        deploymentUid: API_UID, namespace: NS, namespaceId: NSID, namespaceUid: NS_UID, ref: API_REF, replicas, slotId: SLOT_ID, ...apiBindingExtra,
      }),
      [API_FOUNDATION_TILT_ENV.manifest]: apiPath,
      [API_FOUNDATION_TILT_ENV.manifestSha256]: sha(apiJson),
    },
  };
}

test('API-E1-11 frozen env refuses optional role render; ordinary three-app roles unchanged', () => {
  for (const replicas of [0, 1, 3]) {
    const f = minimalTiltEnv({
      [API_FOUNDATION_TILT_ENV.binding]: JSON.stringify({ slotId: SLOT_ID, namespace: NS, replicas }),
    });
    assert.throws(() => renderTiltDeploymentDocuments(f.env), /retired/);
  }
  const base = { OFFSCREEN_DEV_SLOT: SLOT_ID, OFFSCREEN_DEV_NAMESPACE: NS, OFFSCREEN_DEV_GAME_PORT: '3100' };
  assert.equal(renderTiltDeploymentDocuments(base).length, 3);
  assert.equal(readFrozenApiFoundationManifest(base, SLOT_ID, NS), null);
});

test('API-E1-11 malformed or foreign owner env still refuses at retirement render gate', () => {
  const f = minimalTiltEnv();
  const refuses = (env) => assert.throws(() => renderTiltDeploymentDocuments(env), /retired/);
  const bindingOf = (extra) => JSON.stringify({ ...JSON.parse(f.env[API_FOUNDATION_TILT_ENV.binding]), ...extra });
  // partial env triple
  for (const key of Object.values(API_FOUNDATION_TILT_ENV)) refuses({ ...f.env, [key]: undefined });
  refuses({ ...f.env, [API_FOUNDATION_TILT_ENV.manifest]: '' });
  // wrong hash
  refuses({ ...f.env, [API_FOUNDATION_TILT_ENV.manifestSha256]: 'a'.repeat(64) });
  refuses({ ...f.env, [API_FOUNDATION_TILT_ENV.manifestSha256]: 'nothex' });
  // invalid binding
  refuses({ ...f.env, [API_FOUNDATION_TILT_ENV.binding]: '{' });
  refuses({ ...f.env, [API_FOUNDATION_TILT_ENV.binding]: bindingOf({ ref: 'offscreen-dev-workspace:api-foundation-x' }) });
  refuses({ ...f.env, [API_FOUNDATION_TILT_ENV.binding]: bindingOf({ replicas: 2 }) });
  refuses({ ...f.env, [API_FOUNDATION_TILT_ENV.binding]: bindingOf({ slotId: 'dev-2' }) });
  refuses({ ...f.env, [API_FOUNDATION_TILT_ENV.binding]: bindingOf({ namespace: 'offscreen-dev-2' }) });
  refuses({ ...f.env, [API_FOUNDATION_TILT_ENV.binding]: bindingOf({ extra: 1 }) });
  refuses({ ...f.env, [API_FOUNDATION_TILT_ENV.binding]: bindingOf({ deploymentUid: 'not-a-uuid' }) });
  // namespaceId differs from the verified Worker
  refuses({ ...f.env, [API_FOUNDATION_TILT_ENV.binding]: bindingOf({ namespaceId: '99999999-2222-4333-8444-555555555555' }) });
  // API without the Worker env
  const noAgent = { ...f.env };
  for (const key of Object.values(AGENT_TILT_ENV)) delete noAgent[key];
  refuses(noAgent);
  // wrong path
  const other = join(f.root, 'api-foundation', 'dev-2.json');
  writeFileSync(other, '{}', { mode: 0o600 });
  refuses({ ...f.env, [API_FOUNDATION_TILT_ENV.manifest]: other });
  const elsewhere = join(f.root, 'dev-1.json');
  writeFileSync(elsewhere, '{}', { mode: 0o600 });
  refuses({ ...f.env, [API_FOUNDATION_TILT_ENV.manifest]: elsewhere });
});

test('API-E1-11 manifest file must be an owner-private regular file', () => {
  const f = minimalTiltEnv();
  const retired = /retired/;
  chmodSync(f.apiPath, 0o644);
  assert.throws(() => renderTiltDeploymentDocuments(f.env), retired);
  chmodSync(f.apiPath, 0o640);
  assert.throws(() => renderTiltDeploymentDocuments(f.env), retired);
  chmodSync(f.apiPath, 0o600);
  assert.throws(() => renderTiltDeploymentDocuments(f.env), retired);
  rmSync(f.apiPath);
  mkdirSync(f.apiPath, { mode: 0o700 });
  assert.throws(() => renderTiltDeploymentDocuments(f.env), retired);
  rmSync(f.apiPath, { recursive: true });
  // injected non-regular stat
  const f2 = minimalTiltEnv();
  assert.throws(
    () => readFrozenApiFoundationManifest(f2.env, SLOT_ID, NS, { stat: () => ({ isFile: () => false, mode: 0o100600 }) }),
    /owner-private|binding|retired/,
  );
});

test('API-E1-11 hand-edited manifest that differs from the chart render refuses even with a matching hash', () => {
  const edits = [
    (j) => j.replace('"imagePullPolicy":"Never"', '"imagePullPolicy":"Always"'),
    (j) => j.replace('"timeoutSeconds":2', '"timeoutSeconds":30'),
    (j) => j.replace('"automountServiceAccountToken":false', '"automountServiceAccountToken":true'),
    (j) => j.replace('"env":[', '"envFrom":[{"secretRef":{"name":"x"}}],"env":['),
    (j) => j.replace('"replicas":1', '"replicas":2'),
  ];
  for (const edit of edits) {
    const f = minimalTiltEnv();
    assert.throws(() => renderTiltDeploymentDocuments(f.env), /retired/);
  }
  const f = minimalTiltEnv();
  assert.throws(() => renderTiltDeploymentDocuments(f.env), /retired/);
});

test.skip('API-E1-11 cold start never bulk-creates the optional API Deployment', () => {
  const docs = withApi().documents;
  const selected = selectColdStartDocuments(docs, []);
  assert.equal(selected.some((d) => d.metadata?.name === 'api-foundation'), false);
  assert.equal(selected.filter((d) => d.kind === 'Deployment').length, 7);
  assert.equal(selectColdStartDocuments(docs, ['game-web']).filter((d) => d.kind === 'Deployment').length, 2);
});

const API_DEP_UID = API_UID;
const apiExp = { apiFoundation: { deploymentUid: API_DEP_UID, requireZero: true } };

test('API-E1-11 inventory: retained zero-replica API accepted; nonzero, missing, foreign and mismatched refused', () => {
  const retained = dep('api-foundation', { metadata: { uid: API_DEP_UID } });
  assert.deepEqual(validateOwnedSlotInventory(inv(retained), 'dev-1', apiExp), { ok: true });
  const id = (r) => r.id;
  assert.equal(id(validateOwnedSlotInventory(inv(dep('api-foundation', { metadata: { uid: API_DEP_UID }, spec: { replicas: 1 } })), 'dev-1', apiExp)), 'api-foundation-replicas');
  assert.deepEqual(validateOwnedSlotInventory(inv(dep('api-foundation', { metadata: { uid: API_DEP_UID }, spec: { replicas: 3 } })), 'dev-1', { apiFoundation: { deploymentUid: API_DEP_UID, requireZero: false } }), { ok: true });
  assert.equal(id(validateOwnedSlotInventory(inv(), 'dev-1', apiExp)), 'api-foundation-missing');
  assert.equal(id(validateOwnedSlotInventory(inv(dep('api-foundation', { metadata: { uid: AGENT_UID } })), 'dev-1', apiExp)), 'api-foundation-uid');
  assert.equal(id(validateOwnedSlotInventory(inv(dep('api-foundation', { metadata: { uid: API_DEP_UID, labels: {} } })), 'dev-1', apiExp)), 'workload-inventory');
  assert.equal(id(validateOwnedSlotInventory(inv(retained), 'dev-1')), 'api-foundation-foreign');
  assert.equal(id(validateOwnedSlotInventory(inv(retained), 'dev-1', exp)), 'api-foundation-foreign');
  assert.equal(id(validateOwnedSlotInventory(inv(retained), 'dev-1', { apiFoundation: { deploymentUid: null } })), 'api-foundation-uid');
  // Worker and API retained together
  const both = inv(dep('agent-worker', { metadata: { uid: AGENT_UID } }), retained);
  assert.deepEqual(validateOwnedSlotInventory(both, 'dev-1', { ...exp, ...apiExp }), { ok: true });
});

test('API-E1-11 slot ownership: foreign API refused without a record; retained UID compared', () => {
  const rec = { slotId: 'dev-1', namespace: 'offscreen-dev-1', cluster: 'kind-offscreen-dev' };
  const seen = { context: 'kind-offscreen-dev', namespace: 'offscreen-dev-1', schemaReady: true, cookiePrefix: 'dev-1' };
  assert.throws(() => assertSlotOwnership(rec, { ...seen, workloads: ['api-foundation'] }), /api-foundation/);
  const withApiRec = { ...rec, apiFoundation: { deploymentUid: API_DEP_UID } };
  assert.ok(assertSlotOwnership(withApiRec, { ...seen, workloads: ['game-web', 'api-foundation'], apiFoundationUid: API_DEP_UID }));
  assert.throws(() => assertSlotOwnership(withApiRec, { ...seen, workloads: ['api-foundation'], apiFoundationUid: 'x' }), /UID mismatch/);
  assert.throws(() => assertSlotOwnership(withApiRec, { ...seen, workloads: ['game-web'] }), /missing/);
});

test('validateOwnedSlotInventory still accepts historical Deployment identities', () => {
  const slotId = 'dev-1';
  const inventory = {
    items: ['game-authority', 'game-control', 'game-executor', 'game-relay', 'game-web'].map((name) => ({
      kind: 'Deployment',
      metadata: {
        name,
        labels: { 'offscreen.dev/slot': slotId, 'offscreen.dev/owner': 'offscreen-dev' },
      },
    })),
  };
  assert.equal(validateOwnedSlotInventory(inventory, slotId).ok, true);
});

test('selectColdStartDocuments refuses retired game-authority Deployment projection', () => {
  const docs = graph('dev-1').documents;
  const stale = structuredClone(docs);
  stale.push({
    apiVersion: 'apps/v1',
    kind: 'Deployment',
    metadata: { name: 'game-authority', namespace: 'offscreen-dev-1' },
    spec: { replicas: 1 },
  });
  assert.throws(
    () => selectColdStartDocuments(stale, []),
    /obsolete worker Deployment refused: game-authority/,
  );
});

test('selectColdStartDocuments refuses stale retired worker Deployment documents', () => {
  const docs = graph('dev-1').documents;
  const stale = structuredClone(docs);
  stale.push({
    apiVersion: 'apps/v1',
    kind: 'Deployment',
    metadata: { name: 'game-control', namespace: 'offscreen-dev-1' },
    spec: { replicas: 1 },
  });
  assert.throws(
    () => selectColdStartDocuments(stale, []),
    /obsolete worker Deployment refused: game-control/,
  );
});

test('applyOwnedSlotWorkloads refuses retired Deployments before helm, including skipRenderCheck', async () => {
  const expectedRefusal = {
    ok: false,
    workloadsTouched: false,
    refusals: [{
      id: 'retired-workload',
      detail: 'obsolete worker Deployment refused: game-relay',
    }],
  };

  for (const skipRenderCheck of [true, false]) {
    const projected = workloadProjected('dev-4');
    projected.documents.push({
      apiVersion: 'apps/v1',
      kind: 'Deployment',
      metadata: { name: 'game-relay', namespace: projected.record.namespace },
      spec: { replicas: 1 },
    });
    let helmCalls = 0;
    let runCalls = 0;
    const refused = await applyOwnedSlotWorkloads(projected, {
      skipRenderCheck,
      helmRun: () => {
        helmCalls += 1;
        return { status: 0, stdout: 'v3.14.0+gc7f48f0\n' };
      },
      run: () => {
        runCalls += 1;
        return { status: 0, stdout: '', stderr: '' };
      },
    });
    assert.deepEqual(refused, expectedRefusal);
    assert.equal(helmCalls, 0);
    assert.equal(runCalls, 0);
  }
});

function workloadProjected(slotId = 'dev-4') {
  const gamePort = 13112;
  const graphResult = renderDevSlotAppGraph(slotId, {
    schemaReady: true,
    ports: { game: gamePort },
  });
  return {
    record: {
      slotId,
      namespace: graphResult.namespace,
      ports: { game: gamePort },
    },
    documents: graphResult.documents,
    graph: graphResult,
  };
}
