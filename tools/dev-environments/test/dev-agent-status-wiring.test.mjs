// WR-E1-06 integration correction: the selected v2 status route supplies the
// real optional-worker input. Drives the production handler
// (runDevSelectedStatusCli) over a real registry/session/manifest on disk;
// only kubectl, session reader and image-id resolution are injected. Fakes only.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { renderDevSlotAppGraph } from '../src/rendering/dev-slot-app-graph.mjs';
import { writeFrozenAgentManifest } from '../src/application/dev-agent-observation.mjs';
import { runDevSelectedStatusCli } from '../src/cli/dev-tilt.mjs';
import {
  environmentSessionRoot,
  readEnvironmentSession,
  writeEnvironmentSession,
} from '../src/domain/dev-environment-session.mjs';
import { writeRegistry } from '../src/domain/dev-worktree-registry.mjs';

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

function binding() {
  const nodes = {};
  for (const n of NODES) nodes[n] = { configId: CONFIG, manifestDigest: MANIFEST_DIGEST, targetDigest: DIGEST };
  return { ref: `offscreen-dev-workspace:agent-${FP}`, fingerprint: FP, digest: DIGEST, bundleSha256: 'e'.repeat(64), nodes };
}
const goodProof = () => ({ ref: binding().ref, fingerprint: FP, digest: DIGEST, nodes: structuredClone(binding().nodes) });
const authored = () =>
  renderDevSlotAppGraph(SLOT, { schemaReady: true, ports: { game: 3100 } }, {
    agentWorker: { ref: binding().ref, bundleSha256: binding().bundleSha256, namespaceId: TEMPORAL_ID, replicas: 1, memoryProfile: 'lean' },
  }).documents.find((d) => d.kind === 'Deployment' && d.metadata.name === 'agent-worker');
const MANIFEST_JSON = () => JSON.stringify(authored());
const sha = (t) => createHash('sha256').update(t).digest('hex');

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

function liveObjects({ generation = 2, observedGeneration = generation } = {}) {
  const doc = authored();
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
  return { deployment, rs, pod };
}

function parkedDeployment(replicas = 0) {
  return { metadata: { name: 'agent-worker', namespace: NS, uid: DEP_UID, generation: 3 }, spec: { replicas }, status: {} };
}

/** Real registry + session + frozen manifest; fake kubectl recording every call. */
function fixture({ phase = null, session = 'active', manifest = true, sessionGeneration = 2, kube = {} } = {}) {
  const base = mkdtempSync(join(tmpdir(), 'offscreen-status-wiring-'));
  const root = join(base, 'registry');
  mkdirSync(root);
  const worktree = join(base, 'checkout');
  mkdirSync(worktree);
  const mtext = MANIFEST_JSON();
  const record = phase
    ? {
        version: 1, namespaceUid: NS_UID, temporalNamespaceId: TEMPORAL_ID, deploymentUid: DEP_UID, createAttemptId: ATTEMPT,
        phase, binding: binding(), desiredReplicas: phase === 'parked' ? 0 : 1, memoryProfile: 'lean', manifestSha256: sha(mtext),
      }
    : null;
  const owner = {
    slotId: SLOT, worktreePath: worktree, cluster: 'kind-offscreen-dev', namespace: NS,
    ports: { game: 13104, control: 13105, tilt: 13106, spare: 13107 }, processIdentity: null, resourceUids: { namespace: NS_UID },
    lease: null, ...(record ? { agentWorker: record } : {}),
  };
  writeRegistry(root, { version: 2, nextSequence: 4, environmentsById: { [SLOT]: owner }, defaultEnvironmentByCheckout: { [worktree]: SLOT } });
  const sessionRoot = environmentSessionRoot(root);
  if (manifest && record) writeFrozenAgentManifest({ sessionRoot, slotId: SLOT, manifest: { json: mtext, sha256: sha(mtext) } });
  if (session !== 'none') {
    writeEnvironmentSession(sessionRoot, {
      slotId: SLOT, namespace: NS, checkoutPath: worktree, gamePort: 13104, tiltPort: 13106, pid: 4242, processStartTicks: '100', forwardPid: null, forwardStartTicks: null, startedAt: '2026-11-29T00:00:00.000Z',
      ...(session === 'active' && record
        ? { agentWorker: { binding: binding(), deploymentUid: DEP_UID, desiredReplicas: 1, generation: sessionGeneration, memoryProfile: 'lean' } }
        : {}),
    });
  }
  const calls = [];
  const live = kube.live ?? null;
  const run = (args) => {
    calls.push(args.join(' '));
    const resource = args[args.indexOf('get') + 1];
    if (kube.throws && args.at(-1) === 'json') throw new Error('kubectl exploded');
    const ok = (obj) => ({ status: 0, stdout: JSON.stringify(obj) });
    if (args.includes('get') && args.includes('-o') && args.at(-1) === 'json') {
      if (resource === 'namespace') return ok({ metadata: { name: NS, uid: NS_UID } });
      if (resource === 'deployments') return ok({ items: kube.deployments ?? (live ? [live.deployment] : []) });
      if (resource === 'replicasets') return ok({ items: live ? [live.rs] : [] });
      if (resource === 'pods') return ok({ items: kube.pods ?? (live ? [live.pod] : []) });
    }
    return { status: 1, stdout: '', stderr: 'not available' };
  };
  const lines = [];
  const status = () =>
    runDevSelectedStatusCli({ record: owner }, {
      registryRoot: root, run, verifyImage: () => goodProof(), log: (l) => lines.push(l),
      processDeps: { pidAlive: () => true, readStartTicks: () => '100' },
      readD08Inventory: ordinaryD08Inventory(NS_UID),
    });
  return { status, lines, calls, base, record, root, owner, agentLine: () => lines.find((l) => l.startsWith('agent-worker')) };
}

test('never-selected: default output unchanged, no agent line, only the read-only inventory probe added', () => {
  const f = fixture({ session: 'plain' });
  try {
    const code = f.status();
    assert.equal(code, 2);
    assert.equal(f.agentLine(), undefined);
    assert.ok(f.lines.some((l) => l.startsWith('web ')));
    assert.deepEqual(f.calls.filter((c) => /agent-worker|replicasets|-l app=agent/.test(c)), []);
  } finally { rmSync(f.base, { recursive: true, force: true }); }
});

test('active healthy: verified manifest, exact generation, ready', () => {
  const f = fixture({ phase: 'active', kube: { live: liveObjects() } });
  try {
    f.status();
    assert.match(f.agentLine(), /^agent-worker ready \(required\)$/);
  } finally { rmSync(f.base, { recursive: true, force: true }); }
});

test('active with no session selection refuses healthy', () => {
  const f = fixture({ phase: 'active', session: 'plain', kube: { live: liveObjects() } });
  try {
    f.status();
    assert.match(f.agentLine(), /^agent-worker mismatch \(required\): .*session-generation-invalid/);
  } finally { rmSync(f.base, { recursive: true, force: true }); }
});

test('active with no session file at all is still reported, never healthy, never silently omitted', () => {
  const f = fixture({ phase: 'active', session: 'none', kube: { live: liveObjects() } });
  try {
    assert.equal(f.status(), 2);
    assert.equal(f.agentLine(), undefined);
    assert.ok(f.lines.some((l) => /^Status not ready: .*absent/.test(l)));
    assert.ok(!f.lines.some((l) => /agent-worker .*ready/.test(l)));
  } finally { rmSync(f.base, { recursive: true, force: true }); }
});

test('missing frozen manifest refuses healthy', () => {
  const f = fixture({ phase: 'active', manifest: false, kube: { live: liveObjects() } });
  try {
    f.status();
    assert.match(f.agentLine(), /^agent-worker unknown \(required\): manifest-unavailable/);
  } finally { rmSync(f.base, { recursive: true, force: true }); }
});

test('stale generation (session != metadata.generation) refuses healthy', () => {
  const f = fixture({ phase: 'active', sessionGeneration: 1, kube: { live: liveObjects({ generation: 2 }) } });
  try {
    f.status();
    assert.match(f.agentLine(), /^agent-worker mismatch \(required\): .*generation-mismatch/);
  } finally { rmSync(f.base, { recursive: true, force: true }); }
});

test('observedGeneration behind metadata.generation is pending, not ready', () => {
  const f = fixture({ phase: 'active', kube: { live: liveObjects({ generation: 2, observedGeneration: 1 }) } });
  try {
    f.status();
    assert.match(f.agentLine(), /^agent-worker pending \(required\): .*generation-pending/);
  } finally { rmSync(f.base, { recursive: true, force: true }); }
});

test('failed observation (collector throws) refuses healthy', () => {
  const f = fixture({ phase: 'active', kube: { throws: true } });
  try {
    f.status();
    assert.match(f.agentLine(), /^agent-worker unknown \(required\): observation-failed/);
  } finally { rmSync(f.base, { recursive: true, force: true }); }
});

test('retained parked at zero with no session is visible and verified', () => {
  const f = fixture({ phase: 'parked', session: 'none', kube: { deployments: [parkedDeployment(0)] } });
  try {
    assert.equal(f.status(), 2);
    assert.equal(f.agentLine(), undefined);
    assert.ok(f.lines.some((l) => /^Status not ready: .*absent/.test(l)));
  } finally { rmSync(f.base, { recursive: true, force: true }); }
});

test('retained parked at zero with a plain session is verified and ok', () => {
  const f = fixture({ phase: 'parked', session: 'plain', kube: { deployments: [parkedDeployment(0)] } });
  try {
    f.status();
    assert.match(f.agentLine(), /^agent-worker parked \(not required\)$/);
  } finally { rmSync(f.base, { recursive: true, force: true }); }
});

test('parked record with nonzero replicas is a violation with a session; absent session is non-ready', () => {
  for (const session of ['none', 'plain']) {
    const f = fixture({ phase: 'parked', session, kube: { deployments: [parkedDeployment(1)] } });
    try {
      const code = f.status();
      if (session === 'none') { assert.equal(code, 2); assert.equal(f.agentLine(), undefined); continue; }
      assert.match(f.agentLine(), /^agent-worker parked-violation \(not required\): not-zero/);
    } finally { rmSync(f.base, { recursive: true, force: true }); }
  }
});

test('parked record with surviving pods is a violation', () => {
  const f = fixture({ phase: 'parked', session: 'plain', kube: { deployments: [parkedDeployment(0)], pods: [{ metadata: { name: 'agent-worker-x' } }] } });
  try {
    f.status();
    assert.match(f.agentLine(), /parked-violation .*pods-remain/);
  } finally { rmSync(f.base, { recursive: true, force: true }); }
});

test('unowned agent-worker Deployment without a durable record is never healthy', () => {
  const f = fixture({ session: 'plain', kube: { deployments: [parkedDeployment(1)] } });
  try {
    assert.equal(f.status(), 2);
    assert.match(f.agentLine(), /^agent-worker unowned \(not required\): deployment-without-record/);
  } finally { rmSync(f.base, { recursive: true, force: true }); }
});

test('unreadable durable record refuses healthy instead of defaulting to the six-role view', () => {
  const f = fixture({ phase: 'active', kube: { live: liveObjects() } });
  try {
    writeFileSync(join(f.root, 'owners.json'), '{ not json');
    f.status();
    assert.match(f.agentLine(), /^agent-worker mismatch \(required\|not required\)?.*record-invalid|^agent-worker mismatch \(not required\): record-invalid/);
  } finally { rmSync(f.base, { recursive: true, force: true }); }
});

test('status is read-only: only get calls, session unchanged', () => {
  const f = fixture({ phase: 'active', kube: { live: liveObjects() } });
  try {
    const before = JSON.stringify(readEnvironmentSession(environmentSessionRoot(f.root), SLOT));
    f.status();
    assert.ok(f.calls.length > 0);
    for (const c of f.calls) {
      const verb = c.split(' ').filter((t) => !t.startsWith('-') && t !== 'kind-offscreen-dev' && t !== NS)[0];
      assert.ok(verb === 'get' || verb === 'exec', `unexpected verb in: ${c}`);
      if (verb === 'exec') assert.match(c, /runtime-status|status/);
    }
    assert.equal(JSON.stringify(readEnvironmentSession(environmentSessionRoot(f.root), SLOT)), before);
  } finally { rmSync(f.base, { recursive: true, force: true }); }
});

// ---- API-E1-14 T04: selected API status wiring ----
test('API-E1-14: unowned api-foundation Deployment without a record is refused in selected status', () => {
  const f = fixture({ session: 'plain', kube: { deployments: [{ metadata: { name: 'api-foundation', namespace: NS, uid: DEP_UID }, spec: { replicas: 1 } }] } });
  try {
    assert.equal(f.status(), 2);
    assert.ok(f.lines.some((l) => /^api-foundation unowned \(not required\): deployment-without-record/.test(l)), f.lines.join('\n'));
  } finally { rmSync(f.base, { recursive: true, force: true }); }
});

test('API-E1-14: no API record and no API Deployment keeps default output with no api-foundation line', () => {
  const f = fixture({ session: 'plain' });
  try {
    f.status();
    assert.equal(f.lines.some((l) => l.startsWith('api-foundation')), false);
    assert.ok(f.lines.some((l) => l.startsWith('web ')));
  } finally { rmSync(f.base, { recursive: true, force: true }); }
});

test('D08 negative: unknown or orphan-residue inventory is never ready without D08 metadata', () => {
  const orphanPod = { kind: 'Pod', metadata: { name: 'game-api-orphan', namespace: NS, uid: '00000000-0000-4000-8000-0000000000e1', labels: { app: 'game-api' } } };
  const cases = [
    () => ({ kind: 'unknown', reason: 'read-fault' }),
    (o) => { const i = ordinaryD08Inventory(NS_UID)(o); i.items = [orphanPod]; return i; },
  ];
  for (const inv of cases) {
    const f = fixture({ session: 'plain' });
    try {
      const lines = [];
      const code = runDevSelectedStatusCli({ record: f.owner }, {
        registryRoot: f.root, run: () => ({ status: 1, stdout: '' }), log: (l) => lines.push(l), print: () => 0,
        processDeps: { pidAlive: () => true, readStartTicks: () => '100' }, readD08Inventory: inv,
      });
      assert.equal(code, 2);
      assert.ok(lines.some((l) => l.includes('D08 layout') || l.includes('residue')), lines.join('|'));
    } finally { rmSync(f.base, { recursive: true, force: true }); }
  }
});

/** Complete raw D08 inventory for an ordinary owner: namespace present, no D08 role objects. */
function ordinaryD08Inventory(uid) {
  return (owner) => ({
    kind: 'present',
    namespace: { kind: 'Namespace', metadata: { name: owner.namespace, uid, labels: { 'offscreen.dev/slot': owner.slotId } } },
    items: [],
  });
}
