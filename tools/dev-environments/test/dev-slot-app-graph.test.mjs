import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { assertRenderedGraph, assertSlotOwnership, deriveSlotCookiePrefix, DEV_POD_RUNTIME_RECEIPT_DIR, renderDevSlotAppGraph, renderTiltDeploymentDocuments, renderTiltDeploymentYaml, selectColdStartDocuments, validateOwnedSlotInventory } from '../src/rendering/dev-slot-app-graph.mjs';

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
  assert.match(JSON.stringify(left.documents), /access-key-id/);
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
  assert.match(leftText, /TEMPORAL_NAMESPACE/);
  assert.equal(leftText.includes('"value":"default"'), false);
  assert.equal(leftText.includes('dev-1-mig-auth'), false);
  assert.match(leftText, /DB_POOL_MAX/);
  for (const name of ['game-api', 'game-authority', 'game-relay']) {
    const deployment = left.documents.find((item) => item.kind === 'Deployment' && item.metadata.name === name);
    const selected = deployment.spec.template.spec.containers[0].env.find((item) => item.name === 'OFFSCREEN_DOCUMENT_STORE');
    const bucket = deployment.spec.template.spec.containers[0].env.find((item) => item.name === 'OFFSCREEN_DOCUMENT_S3_BUCKET');
    const key = deployment.spec.template.spec.containers[0].env.find((item) => item.name === 'OFFSCREEN_DOCUMENT_S3_ACCESS_KEY_ID');
    const mode = deployment.spec.template.spec.containers[0].env.find((item) => item.name === 'GAME_AUTHORITY_MODE');
    assert.equal(selected.value, 's3');
    assert.equal(bucket.value, 'offscreen-dev-1');
    assert.equal(key.valueFrom.secretKeyRef.name, 'dev-1-s3');
    if (name === 'game-api') {
      assert.equal(mode.value, 'distributed');
      const host = deployment.spec.template.spec.containers[0].env.find((item) => item.name === 'API_HOST');
      assert.equal(host.value, '0.0.0.0');
      const command = deployment.spec.template.spec.containers[0].command.join(' ');
      assert.match(command, /compile-watch\.mjs api dist\/src\/main.js/);
      const watched = deployment.spec.template.spec.containers[0].env.find((item) => item.name === 'OFFSCREEN_DEV_WATCHED_COMPILATION');
      assert.equal(watched.value, '1');
    }
    if (name === 'game-authority') {
      const host = deployment.spec.template.spec.containers[0].env.find((item) => item.name === 'GAME_AUTHORITY_HOST');
      assert.equal(host.value, '0.0.0.0');
    }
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
  assert.equal(tilt.length, 6);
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
  assert.equal(first.filter((item) => item.kind === 'Deployment').length, 6);
  const foreign = graph('dev-2');
  assert.equal(foreign.namespace, 'offscreen-dev-2');
  assert.equal(foreign.documents.some((item) => item.metadata.namespace === 'offscreen-dev-1'), false);
});

test('every workload writes receipts under the pod tmp root', () => {
  const documents = graph('dev-5').documents.filter((item) => item.kind === 'Deployment');
  assert.equal(documents.length, 6);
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

test('optional agentWorker adds exactly one Deployment and leaves the default graph unchanged', () => {
  const plain = graph('dev-1');
  const withAgent = graph('dev-1', {}, undefined);
  assert.deepEqual(withAgent.documents, plain.documents);
  const opted = renderDevSlotAppGraph('dev-1', { schemaReady: true, ports }, { agentWorker: AGENT_WORKER });
  assert.deepEqual(opted.documents.slice(0, plain.documents.length), plain.documents);
  assert.equal(opted.documents.length, plain.documents.length + 1);
  const names = opted.documents.filter((d) => d.kind === 'Deployment').map((d) => d.metadata.name);
  assert.deepEqual(names, ['game-web', 'game-api', 'game-authority', 'game-control', 'game-executor', 'game-relay', 'agent-worker']);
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

test('optional agentWorker: malformed binding refuses and assertion refuses unselected or tampered agent Deployment', () => {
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

test('optional agentWorker leaves the web binding and the six default roles unchanged', () => {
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
