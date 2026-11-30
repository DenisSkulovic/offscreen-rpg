// WR-E1-05 Correction A: exact active Deployment generation. Fakes only.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { renderDevSlotAppGraph } from '../src/rendering/dev-slot-app-graph.mjs';
import {
  classifyAgentWorker,
  completeAgentActivation,
} from '../src/application/dev-agent-observation.mjs';
import { withOwnedAgentExec } from '../src/application/dev-agent-client.mjs';
import {
  environmentSessionRoot,
  writeEnvironmentSession,
} from '../src/domain/dev-environment-session.mjs';
import {
  acquireSlotOperationLock,
  compareAndWriteAgentWorker,
  writeRegistry,
} from '../src/domain/dev-worktree-registry.mjs';

const SLOT = 'dev-1';
const NS = 'offscreen-dev-1';
const FP = 'a'.repeat(64);
const DIGEST = `sha256:${'b'.repeat(64)}`;
const CONFIG = `sha256:${'c'.repeat(64)}`;
const MANIFEST_DIGEST = `sha256:${'d'.repeat(64)}`;
const NS_UID = '11111111-1111-4111-8111-111111111111';
const TEMPORAL_ID = '22222222-2222-4222-8222-222222222222';
const DEP_UID = '33333333-3333-4333-8333-333333333333';
const ATTEMPT = '44444444-4444-4444-8444-444444444444';
const RS_UID = '55555555-5555-4555-8555-555555555555';
const POD_UID = '66666666-6666-4666-8666-666666666661';
const NODES = ['offscreen-dev-control-plane', 'offscreen-dev-worker'];
const IMAGE_ID = CONFIG;
const U4 = '99999999-9999-4999-8999-999999999999';
const CHECKOUT = '/canonical/checkout-1';

function binding() {
  const nodes = {};
  for (const n of NODES) nodes[n] = { configId: CONFIG, manifestDigest: MANIFEST_DIGEST, targetDigest: DIGEST };
  return { ref: `offscreen-dev-workspace:agent-${FP}`, fingerprint: FP, digest: DIGEST, bundleSha256: 'e'.repeat(64), nodes };
}
const goodProof = () => ({ ref: binding().ref, fingerprint: FP, digest: DIGEST, nodes: structuredClone(binding().nodes) });
function record(phase, memoryProfile = 'lean') {
  return {
    version: 1, namespaceUid: NS_UID, temporalNamespaceId: TEMPORAL_ID, deploymentUid: DEP_UID,
    createAttemptId: ATTEMPT, phase, binding: binding(), desiredReplicas: 1, memoryProfile, manifestSha256: 'f'.repeat(64),
  };
}
const authored = (memoryProfile = 'lean') =>
  renderDevSlotAppGraph(SLOT, { schemaReady: true, ports: { game: 3100 } }, {
    agentWorker: { ref: binding().ref, bundleSha256: binding().bundleSha256, namespaceId: TEMPORAL_ID, replicas: 1, memoryProfile },
  }).documents.find((d) => d.kind === 'Deployment' && d.metadata.name === 'agent-worker');

/** Add the server defaults a real API server would add to an authored pod spec. */
function defaulted(spec) {
  const s = structuredClone(spec);
  Object.assign(s, { dnsPolicy: 'ClusterFirst', restartPolicy: 'Always', schedulerName: 'default-scheduler', serviceAccountName: 'default', serviceAccount: 'default' });
  for (const c of s.containers) {
    Object.assign(c, { terminationMessagePath: '/dev/termination-log', terminationMessagePolicy: 'File' });
    for (const p of ['livenessProbe', 'readinessProbe', 'startupProbe']) {
      if (c[p]) {
        c[p].successThreshold ??= 1;
        c[p].httpGet.scheme = 'HTTP';
      }
    }
    for (const e of c.env) if (e.valueFrom?.fieldRef) e.valueFrom.fieldRef.apiVersion = 'v1';
  }
  return s;
}

/** Observation of a legitimately applied, healthy, active Deployment. */
function observe({ generation = 2, observedGeneration = generation, mutate, profile = 'lean' } = {}) {
  const doc = authored(profile);
  const templateLabels = doc.spec.template.metadata.labels;
  const deployment = {
    metadata: {
      name: 'agent-worker', namespace: NS, uid: DEP_UID, generation, resourceVersion: '77', creationTimestamp: '2026-11-29T00:00:00Z',
      managedFields: [{ manager: 'tilt' }], labels: { ...doc.metadata.labels, 'app.kubernetes.io/managed-by': 'tilt' },
      annotations: { 'deployment.kubernetes.io/revision': '1', 'kubectl.kubernetes.io/last-applied-configuration': '{}' },
    },
    spec: {
      ...structuredClone(doc.spec), revisionHistoryLimit: 10, progressDeadlineSeconds: 600,
      template: { metadata: { creationTimestamp: null, labels: { ...templateLabels } }, spec: defaulted(doc.spec.template.spec) },
    },
    status: { observedGeneration, replicas: 1, updatedReplicas: 1, readyReplicas: 1, availableReplicas: 1 },
  };
  const rs = {
    metadata: { uid: RS_UID, ownerReferences: [{ kind: 'Deployment', uid: DEP_UID, controller: true }], annotations: { 'deployment.kubernetes.io/revision': '1' } },
    spec: { replicas: 1, template: { metadata: { labels: { ...templateLabels, 'pod-template-hash': 'abc' } }, spec: defaulted(doc.spec.template.spec) } },
  };
  const container = deployment.spec.template.spec.containers[0];
  const pod = {
    metadata: { name: 'agent-worker-abc-x', uid: POD_UID, labels: { ...templateLabels, 'pod-template-hash': 'abc' }, ownerReferences: [{ kind: 'ReplicaSet', uid: RS_UID, controller: true }] },
    spec: { ...defaulted(doc.spec.template.spec), nodeName: NODES[0], priority: 0, preemptionPolicy: 'PreemptLowerPriority', tolerations: [{ key: 'node.kubernetes.io/not-ready', operator: 'Exists', effect: 'NoExecute', tolerationSeconds: 300 }] },
    status: { phase: 'Running', conditions: [{ type: 'Ready', status: 'True' }], containerStatuses: [{ name: 'agent-worker', containerID: 'containerd://c0', restartCount: 0, ready: true, image: container.image, imageID: `docker.io/library/x@${IMAGE_ID}` }] },
  };
  const obs = { ok: true, namespaceObject: { name: NS, uid: NS_UID }, deployment, replicaSets: [rs], pods: [pod] };
  mutate?.(obs);
  return obs;
}
const classify = (obs, { phase = 'active', session = { generation: 2 }, manifest = authored(), profile = 'lean' } = {}) =>
  classifyAgentWorker({ record: record(phase, profile), observation: obs, namespace: NS, session, manifest, imageProof: goodProof() });
const reasons = (c) => c.reasons.join();

test('active: exact generation, observedGeneration, defaults and controller fields accepted', () => {
  const c = classify(observe());
  assert.equal(c.state, 'ready');
  assert.equal(c.ok, true);
  assert.equal(c.generation, 2);
});

test('retained-profile: the matching new resource manifest is ready; stale old resource values are refused', () => {
  for (const [now, old] of [['fallback', 'lean'], ['lean', 'fallback']]) {
    const manifest = authored(now);
    const ok = classify(observe({ profile: now }), { manifest, profile: now });
    assert.equal(ok.state, 'ready', `${old}->${now}`);
    // The re-admitted record/manifest are new, but the live Deployment, ReplicaSet and Pod still carry the old template.
    const stale = classify(observe({ profile: old }), { manifest, profile: now });
    assert.notEqual(stale.state, 'ready', `${old}->${now} stale`);
    assert.equal(stale.ok, false);
    assert.match(reasons(stale), /manifest-drift|template-drift|drift/);
    // Pending activation likewise accepts only the new template.
    assert.equal(classify(observe({ generation: 3, profile: now }), { manifest, profile: now, phase: 'activation-pending', session: { generation: 2 } }).state, 'ready');
    assert.notEqual(classify(observe({ generation: 3, profile: old }), { manifest, profile: now, phase: 'activation-pending', session: { generation: 2 } }).state, 'ready');
  }
});

test('pending: baseline is only the floor; any newer generation (incl. a jump over one) is capturable', () => {
  for (const gen of [2, 5]) {
    const c = classify(observe({ generation: gen }), { phase: 'activation-pending', session: { generation: 1 } });
    assert.equal(c.state, 'ready', `generation ${gen}`);
    assert.equal(c.generation, gen);
  }
  // not yet applied: still the baseline generation is not ready (pending, not a mismatch)
  const same = classify(observe({ generation: 1 }), { phase: 'activation-pending', session: { generation: 1 } });
  assert.equal(same.state, 'pending');
  assert.match(reasons(same), /generation-not-advanced/);
  // an older generation than the baseline is a mismatch
  assert.equal(classify(observe({ generation: 1 }), { phase: 'activation-pending', session: { generation: 3 } }).state, 'mismatch');
});

test('active: later generation drift refuses despite matching image and replica count', () => {
  const c = classify(observe({ generation: 3 }), { session: { generation: 2 } });
  assert.equal(c.state, 'mismatch');
  assert.match(reasons(c), /generation-mismatch/);
  assert.equal(c.ok, false);
  // lower than the accepted generation also refuses
  assert.equal(classify(observe({ generation: 1 }), { session: { generation: 2 } }).state, 'mismatch');
});

test('stale observedGeneration is pending, never ready', () => {
  const active = classify(observe({ generation: 2, observedGeneration: 1 }));
  assert.equal(active.state, 'pending');
  assert.match(reasons(active), /generation-pending/);
  const pend = classify(observe({ generation: 4, observedGeneration: 3 }), { phase: 'activation-pending', session: { generation: 1 } });
  assert.equal(pend.state, 'pending');
  assert.equal(pend.ok, false);
});

test('missing or invalid session generation and missing manifest refuse', () => {
  for (const session of [null, {}, { generation: 0 }, { generation: '2' }, { generation: 1.5 }]) {
    const c = classify(observe(), { session: session ?? undefined, ...(session === null ? { session: null } : {}) });
    assert.equal(c.state, 'mismatch');
    assert.match(reasons(c), /session-generation-invalid/);
  }
  const noManifest = classifyAgentWorker({ record: record('active'), observation: observe(), namespace: NS, session: { generation: 2 }, imageProof: goodProof() });
  assert.deepEqual([noManifest.state, noManifest.ok], ['unknown', false]);
});

test('altered command, resources, security, probe, env or grace period refuses (deployment, replicaset and pod)', () => {
  const edits = {
    command: (c) => { c.command = ['node', '/tmp/evil.js']; },
    args: (c) => { c.args = ['--extra']; },
    resources: (c) => { c.resources.limits.memory = '4Gi'; },
    containerSecurity: (c) => { c.securityContext.allowPrivilegeEscalation = true; },
    privileged: (c) => { c.securityContext.privileged = true; },
    probe: (c) => { c.readinessProbe.httpGet.path = '/other'; },
    env: (c) => { c.env.push({ name: 'EXTRA', value: '1' }); },
    pullPolicy: (c) => { c.imagePullPolicy = 'Always'; },
  };
  for (const [name, edit] of Object.entries(edits)) {
    const dep = classify(observe({ mutate: (o) => edit(o.deployment.spec.template.spec.containers[0]) }));
    assert.equal(dep.state, 'stale', `deployment ${name}`);
    assert.match(reasons(dep), /manifest-drift/);
    const pod = classify(observe({ mutate: (o) => edit(o.pods[0].spec.containers[0]) }));
    assert.equal(pod.state, 'stale', `pod ${name}`);
    assert.match(reasons(pod), /pod-drift/);
    const rs = classify(observe({ mutate: (o) => edit(o.replicaSets[0].spec.template.spec.containers[0]) }));
    assert.equal(rs.state, 'stale', `replicaset ${name}`);
  }
  const podLevel = {
    podSecurity: (s) => { s.securityContext.runAsUser = 0; },
    grace: (s) => { s.terminationGracePeriodSeconds = 1; },
    hostNetwork: (s) => { s.hostNetwork = true; },
    hostPathVolume: (s) => { s.volumes = [{ name: 'h', hostPath: { path: '/' } }]; },
  };
  for (const [name, edit] of Object.entries(podLevel)) {
    assert.equal(classify(observe({ mutate: (o) => edit(o.deployment.spec.template.spec) })).state, 'stale', name);
    assert.equal(classify(observe({ mutate: (o) => edit(o.pods[0].spec) })).state, 'stale', `pod ${name}`);
  }
  assert.equal(classify(observe({ mutate: (o) => { o.deployment.spec.strategy = { type: 'RollingUpdate' }; } })).state, 'stale');
  assert.equal(classify(observe({ mutate: (o) => { o.deployment.metadata.labels['offscreen.dev/slot'] = 'dev-2'; } })).state, 'stale');
  assert.equal(classify(observe({ mutate: (o) => { o.replicaSets[0].spec.replicas = 2; } })).state, 'stale');
});

test('known server-defaulted and controller-managed differences alone are accepted', () => {
  const c = classify(observe({
    mutate: (o) => {
      o.deployment.metadata.annotations['deployment.kubernetes.io/revision'] = '1';
      o.pods[0].spec.volumes = [{ name: 'kube-api-access-xyz', projected: {} }];
      o.pods[0].spec.containers[0].volumeMounts = [{ name: 'kube-api-access-xyz', mountPath: '/var/run/secrets/kubernetes.io/serviceaccount' }];
    },
  }));
  assert.equal(c.state, 'ready');
});

// ---- activation ordering and failure custody -------------------------------

function activationFake({ persistThrows = false, casThrows = false } = {}) {
  const events = [];
  return {
    events,
    agent: { cas: ({ next }) => { events.push(`cas:${next.phase}`); if (casThrows) throw new Error('cas'); } },
    persistSession: (next) => { events.push(`persist:${next.generation}`); if (persistThrows) throw new Error('disk'); },
  };
}
const baseline = () => ({ binding: binding(), deploymentUid: DEP_UID, desiredReplicas: 1, generation: 1, memoryProfile: 'lean' });

test('activation persists the verified active generation before the durable record becomes active', () => {
  const f = activationFake();
  const r = completeAgentActivation({ agent: f.agent, record: record('activation-pending'), session: baseline(), activeGeneration: 4, persistSession: f.persistSession });
  assert.equal(r.ok, true);
  assert.deepEqual(f.events, ['persist:4', 'cas:active']);
  assert.equal(r.session.generation, 4);
  assert.equal(r.record.phase, 'active');
});

test('failed session persistence never announces active and never writes the record active', () => {
  const f = activationFake({ persistThrows: true });
  const r = completeAgentActivation({ agent: f.agent, record: record('activation-pending'), session: baseline(), activeGeneration: 2, persistSession: f.persistSession });
  assert.equal(r.ok, false);
  assert.equal(r.id, 'agent-session');
  assert.deepEqual(f.events, ['persist:2']);
  const cas = activationFake({ casThrows: true });
  const c = completeAgentActivation({ agent: cas.agent, record: record('activation-pending'), session: baseline(), activeGeneration: 2, persistSession: cas.persistSession });
  assert.equal(c.ok, false);
  assert.equal(c.id, 'agent-journal');
  for (const bad of [undefined, null, 1, 0, '2', 1.5]) {
    const g = activationFake();
    assert.equal(completeAgentActivation({ agent: g.agent, record: record('activation-pending'), session: baseline(), activeGeneration: bad, persistSession: g.persistSession }).ok, false);
    assert.deepEqual(g.events, []);
  }
  const notPending = activationFake();
  assert.equal(completeAgentActivation({ agent: notPending.agent, record: record('active'), session: baseline(), activeGeneration: 2, persistSession: notPending.persistSession }).ok, false);
  assert.deepEqual(notPending.events, []);
});

// ---- exec admission --------------------------------------------------------

function execFixture({ sessionGeneration = 2, observeSeq } = {}) {
  const base = mkdtempSync(join(tmpdir(), 'offscreen-gen-exec-'));
  const root = join(base, 'registry');
  mkdirSync(root);
  writeRegistry(root, {
    version: 2, nextSequence: 4,
    environmentsById: {
      [SLOT]: {
        slotId: SLOT, worktreePath: CHECKOUT, cluster: 'kind-offscreen-dev', namespace: NS,
        ports: { game: 13104, control: 13105, tilt: 13106, spare: 13107 }, processIdentity: null, resourceUids: { namespace: 'uid-1' },
        lease: { pid: 40, startTimeJiffies: 100, acquiredAt: '2026-11-29T00:00:00.000Z' },
      },
    },
    defaultEnvironmentByCheckout: { [CHECKOUT]: SLOT },
  });
  const lock = acquireSlotOperationLock({ registryRoot: root, slotId: SLOT, tryOnly: true });
  let cur = null;
  for (const phase of ['prepare-pending', 'create-pending', 'activation-pending', 'active']) {
    const next = { ...record(phase), ...(phase === 'prepare-pending' ? { deploymentUid: null, binding: null, manifestSha256: null } : {}), ...(phase === 'create-pending' ? { deploymentUid: null, manifestSha256: null } : {}) };
    compareAndWriteAgentWorker({ registryRoot: root, slotId: SLOT, slotLock: lock, expected: cur, next });
    cur = next;
  }
  lock.release();
  writeEnvironmentSession(environmentSessionRoot(root), {
    slotId: SLOT, namespace: NS, checkoutPath: CHECKOUT, gamePort: 13104, tiltPort: 13106,
    pid: 40, processStartTicks: '100', forwardPid: 41, forwardStartTicks: '100', consumerId: 'c', startedAt: '2026-11-29T00:00:00.000Z',
    agentWorker: { binding: binding(), deploymentUid: DEP_UID, desiredReplicas: 1, generation: sessionGeneration, memoryProfile: 'lean' },
  });
  let calls = 0;
  const f = { root, base, spawns: 0, real: null };
  f.deps = {
    checkout: CHECKOUT,
    observe: () => { const g = observeSeq ? observeSeq[Math.min(calls, observeSeq.length - 1)] : 2; calls += 1; return observe({ generation: g }); },
    loadManifest: () => authored(),
    verifyImage: () => goodProof(),
    processDeps: { pidAlive: () => true, readStartTicks: () => '100' },
    timeouts: { normalMs: 2000, proofMs: 2000, settleMs: 30, killGraceMs: 30 },
    acquireLock: (o) => { const h = acquireSlotOperationLock(o); f.real = h; return h; },
    spawn: () => {
      f.spawns += 1;
      const c = new EventEmitter();
      c.pid = 900;
      c.stdin = { end(_d, cb) { if (cb) cb(); }, on() {} };
      c.stdout = new EventEmitter();
      c.stderr = new EventEmitter();
      c.kill = () => true;
      setImmediate(() => { c.stdout.emit('data', Buffer.from(JSON.stringify({ classification: 'completed', workflowId: 'w' }))); c.emit('close', 0, null); });
      return c;
    },
  };
  f.cleanup = () => { f.real?.release(); rmSync(base, { recursive: true, force: true }); };
  return f;
}
const run = (f, input = {}) => withOwnedAgentExec({ registryRoot: f.root, slotId: SLOT, mode: 'normal', clientArgs: ['submit', U4], ...input }, {}, f.deps);

test('exec admission: exact active generation admits and the identity carries it', async () => {
  const f = execFixture();
  try {
    const r = await run(f);
    assert.equal(r.started, true);
    assert.equal(r.uncertain, false);
    assert.equal(r.identity.sessionGeneration, 2);
    assert.equal(r.identity.deploymentGeneration, 2);
  } finally { f.cleanup(); }
});

test('exec admission refuses a Deployment generation that differs from the persisted active generation', async () => {
  const f = execFixture({ observeSeq: [3] });
  try {
    await assert.rejects(run(f), (e) => e.id === 'agent-exec-not-ready' && /generation-mismatch/.test(e.message ?? e.detail ?? ''));
    assert.equal(f.spawns, 0);
  } finally { f.cleanup(); }
});

test('exec admission refuses missing or invalid session generation', async () => {
  for (const generation of [null, 0, '2', 1.5, undefined]) {
    const f = execFixture();
    try {
      f.deps.readSession = (root, slot) => ({
        slotId: slot, namespace: NS, pid: 40, processStartTicks: '100',
        agentWorker: { binding: binding(), deploymentUid: DEP_UID, desiredReplicas: 1, memoryProfile: 'lean', ...(generation === undefined ? {} : { generation }) },
      });
      await assert.rejects(run(f), (e) => e.id === 'agent-exec-session', String(generation));
      assert.equal(f.spawns, 0);
    } finally { f.cleanup(); }
  }
});

test('generation change between the pre-spawn re-verification and exec refuses before any exec', async () => {
  const f = execFixture({ observeSeq: [2, 3] });
  try {
    await assert.rejects(run(f), (e) => e.id === 'agent-exec-not-ready');
    assert.equal(f.spawns, 0);
  } finally { f.cleanup(); }
});

test('generation change during exec makes the final identity unverified and the outcome uncertain', async () => {
  const f = execFixture({ observeSeq: [2, 2, 3] });
  try {
    const r = await run(f);
    assert.equal(f.spawns, 1);
    assert.equal(r.uncertain, true);
    assert.equal(r.finalIdentity, null);
    assert.equal(r.classification.classification, 'transport-uncertain');
    assert.ok(r.reasons.includes('final-identity-unverified'));
  } finally { f.cleanup(); }
});
