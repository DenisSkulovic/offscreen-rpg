// API-E1-16 T04 (host half): owner-side API exec client fixtures.
// ACTUAL bound journal and registry on a temp dir, the actual slot flock, the real
// owned-API identity classifier over a rendered manifest, and a FAKE spawn that emits
// helper frame lines. The loopback-HTTP helper is a separate fixture. No cluster, no
// network, no real kubectl. Faults are real file/registry faults, never stubs of the
// guarantee under test.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import * as realFs from 'node:fs';
import {
  chmodSync, copyFileSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, truncateSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { renderDevSlotAppGraph } from '../src/rendering/dev-slot-app-graph.mjs';
import {
  API_ATTEMPT_MS,
  API_EXEC_CONTAINER,
  API_HELPER_PATH,
  API_MAX_OUTPUT_BYTES,
  buildApiExecArgs,
  proveChangedInputReconcile,
  runApiDuplicateProof,
  runApiOperatorCommand,
  runApiProofBurst,
  runApiWithheldResponseProof,
  verifyApiIdentity,
  withOwnedApiExec,
} from '../src/application/dev-api-foundation-client.mjs';
import {
  API_JOURNAL_COMPLETED_TEXT,
  appendCommitted,
  apiJournalFreeze,
  apiJournalPath,
  canStartNewApiMission,
  closeApiJournal,
  computeApiJournalCheckpoint,
  encodeApiJournalHeader,
  initializeFreshApiJournal,
  normalizeApiJournalRecord,
  openApiJournal,
} from '../src/application/dev-api-foundation-journal.mjs';
import { environmentSessionRoot } from '../src/domain/dev-environment-session.mjs';
import {
  acquireSlotOperationLock,
  readApiFoundationRecord,
  readExistingRegistryV2,
  registryFilePath,
  writeRegistry,
} from '../src/domain/dev-worktree-registry.mjs';

// ------------------------------------------------------------------ constants

const SLOT = 'dev-1';
const NS = 'offscreen-dev-1';
const CHECKOUT = '/canonical/checkout-1';
const NS_UID = '11111111-1111-4111-8111-111111111111';
const TEMPORAL_ID = '22222222-2222-4222-8222-222222222222';
const DEP_UID = '33333333-3333-4333-8333-333333333333';
const ATTEMPT = '44444444-4444-4444-8444-444444444444';
const WORKER_UID = '55555555-5555-4555-8555-555555555555';
const RS_UID = '77777777-7777-4777-8777-777777777777';
const FOREIGN_RS = '99999999-9999-4999-8999-999999999999';
const PODS = ['66666666-6666-4666-8666-666666666661', '66666666-6666-4666-8666-666666666662', '66666666-6666-4666-8666-666666666663'];
const FP = 'a'.repeat(64);
const DIGEST = `sha256:${'b'.repeat(64)}`;
const CFG = `sha256:${'c'.repeat(64)}`;
const MAN = `sha256:${'d'.repeat(64)}`;
const NODES = ['offscreen-dev-control-plane', 'offscreen-dev-worker'];
const REF = `offscreen-dev-workspace:api-foundation-${FP}`;
const WREF = `offscreen-dev-workspace:agent-${'e'.repeat(64)}`;
const WBIND = { deploymentUid: WORKER_UID, ref: WREF, digest: DIGEST, bundleSha256: '9'.repeat(64), temporalNamespaceId: TEMPORAL_ID };
const SCOPE = { slotId: SLOT, namespaceUid: NS_UID, temporalNamespaceId: TEMPORAL_ID };
const AT = '2026-11-30T10:00:00.000Z';
const QRUN = 'dddddddd-dddd-dddd-dddd-dddddddddddd';
const SHA = '1'.repeat(40);
const INPUT = 'synthetic hello';
const COMPLETED = { status: 'completed', text: API_JOURNAL_COMPLETED_TEXT, steps: 1, toolCalls: 0 };

const mid = (n) => `b0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const runFor = (missionId) => `c${missionId.slice(1)}`;
const OTHER_RUN = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';

// ------------------------------------------------------------------ owned API fixtures (from lifecycle)

const binding = () => ({
  ref: REF, fingerprint: FP, digest: DIGEST,
  nodes: Object.fromEntries(NODES.map((n) => [n, { configId: CFG, manifestDigest: MAN, targetDigest: DIGEST }])),
});
const manifestDoc = (replicas) =>
  renderDevSlotAppGraph(SLOT, { schemaReady: true, ports: { game: 13104 } }, {
    agentWorker: { ref: WREF, bundleSha256: '9'.repeat(64), namespaceId: TEMPORAL_ID, replicas: 1, memoryProfile: 'lean' },
    apiFoundation: { ref: REF, namespaceId: TEMPORAL_ID, replicas },
  }).documents.find((d) => d.kind === 'Deployment' && d.metadata.name === 'api-foundation');

function liveCluster(replicas) {
  const doc = manifestDoc(replicas);
  const tl = doc.spec.template.metadata.labels;
  const generation = 2;
  const deployment = {
    metadata: { name: 'api-foundation', namespace: NS, uid: DEP_UID, generation, labels: { ...doc.metadata.labels },
      annotations: { 'deployment.kubernetes.io/revision': '1' } },
    spec: structuredClone(doc.spec),
    status: { observedGeneration: generation, replicas, updatedReplicas: replicas, readyReplicas: replicas, availableReplicas: replicas },
  };
  const rs = {
    metadata: { uid: RS_UID, ownerReferences: [{ kind: 'Deployment', uid: DEP_UID, controller: true }], annotations: { 'deployment.kubernetes.io/revision': '1' } },
    spec: { replicas, template: { metadata: { labels: { ...tl, 'pod-template-hash': 'h' } }, spec: structuredClone(doc.spec.template.spec) } },
  };
  const mkPod = (uid, node, i) => ({
    metadata: { name: `api-foundation-h-${uid.slice(-1)}`, uid, labels: { ...tl, 'pod-template-hash': 'h' }, ownerReferences: [{ kind: 'ReplicaSet', uid: RS_UID, controller: true }] },
    spec: { ...structuredClone(doc.spec.template.spec), nodeName: node },
    status: { phase: 'Running', conditions: [{ type: 'Ready', status: 'True' }],
      containerStatuses: [{ name: 'api-foundation', containerID: `containerd://c${i}`, restartCount: 0, ready: true, image: REF, imageID: `docker.io/library/x@${DIGEST}` }] },
  });
  const pods = PODS.slice(0, replicas).map((uid, i) => mkPod(uid, NODES[i % 2], i));
  return { doc, observation: { ok: true, namespaceObject: { name: NS, uid: NS_UID }, deployment, replicaSets: [rs], pods, services: [] } };
}

function agentRecord() {
  const nodes = Object.fromEntries(NODES.map((n) => [n, { configId: CFG, manifestDigest: MAN, targetDigest: DIGEST }]));
  return {
    version: 1, namespaceUid: NS_UID, temporalNamespaceId: TEMPORAL_ID, deploymentUid: WORKER_UID, createAttemptId: ATTEMPT, phase: 'active',
    binding: { ref: WREF, fingerprint: 'e'.repeat(64), digest: DIGEST, bundleSha256: '9'.repeat(64), nodes },
    desiredReplicas: 1, memoryProfile: 'lean', manifestSha256: 'f'.repeat(64),
  };
}
const ownerRec = (extra = {}) => ({
  slotId: SLOT, worktreePath: CHECKOUT, cluster: 'kind-offscreen-dev', namespace: NS,
  ports: { game: 13104, control: 13105, tilt: 13106, spare: 13107 },
  processIdentity: null, resourceUids: { namespace: 'uid-1' }, lease: null, ...extra,
});
const apiRecord = (replicas, journal) => ({
  version: 1, phase: 'active', namespaceUid: NS_UID, temporalNamespaceId: TEMPORAL_ID, deploymentUid: DEP_UID,
  createAttemptId: ATTEMPT, desiredReplicas: replicas, binding: binding(), workerBinding: WBIND,
  manifestSha256: '8'.repeat(64), journal,
});

// ------------------------------------------------------------------ the world

const fsWith = (over) => new Proxy(realFs, { get: (t, k) => (k in over ? over[k] : t[k]) });

function makeWorld({ replicas = 3 } = {}) {
  const base = mkdtempSync(join(tmpdir(), 'offscreen-api-client-'));
  const root = join(base, 'registry');
  mkdirSync(root, { mode: 0o700 });
  const seed = (api) => writeRegistry(root, {
    version: 2, nextSequence: 2,
    environmentsById: { [SLOT]: ownerRec({ agentWorker: agentRecord(), ...(api ? { apiFoundation: api } : {}) }) },
    defaultEnvironmentByCheckout: { [CHECKOUT]: SLOT },
  });
  seed(null);
  const initLock = acquireSlotOperationLock({ registryRoot: root, slotId: SLOT, tryOnly: true });
  const init = initializeFreshApiJournal({
    registryRoot: root, slotId: SLOT, slotLock: initLock, namespaceUid: NS_UID, temporalNamespaceId: TEMPORAL_ID, createAttemptId: ATTEMPT,
  });
  seed(apiRecord(replicas, init.journal));
  initLock.release();

  const cluster = liveCluster(replicas);
  const w = {
    base, root, path: apiJournalPath(root, SLOT), replicas, doc: cluster.doc, observation: cluster.observation,
    events: [], calls: [], watermarks: [], acquired: [], opened: [], idSeq: 0, observeCalls: 0, observeHook: null, retainedLocks: [],
    pendingSpawn: false, session: null,
  };
  w.session = {
    slotId: SLOT, namespace: NS, checkoutPath: CHECKOUT, gamePort: 13104, tiltPort: 13106,
    pid: 4242, processStartTicks: '100', forwardPid: null, forwardStartTicks: null, startedAt: '2026-11-29T00:00:00.000Z',
    apiFoundation: { binding: binding(), deploymentUid: DEP_UID, desiredReplicas: replicas, generation: 2, workerBinding: WBIND },
    agentWorker: { binding: agentRecord().binding, deploymentUid: WORKER_UID, desiredReplicas: 1, generation: 1, memoryProfile: 'lean' },
  };
  w.pods = () => w.observation.pods;
  w.podName = (i) => w.pods()[i].metadata.name;
  w.record = () => readApiFoundationRecord(root, SLOT);
  w.regBytes = () => readFileSync(registryFilePath(root));
  w.fileBytes = () => readFileSync(w.path);
  w.records = () => w.fileBytes().toString('utf8').split('\n').filter(Boolean).slice(1).map((l) => JSON.parse(l));
  w.types = () => w.records().map((r) => r.type);
  w.regTmp = () => `${registryFilePath(root)}.tmp-${process.pid}`;
  w.nextId = () => {
    w.idSeq += 1;
    return `a0000000-0000-4000-8000-${String(w.idSeq).padStart(12, '0')}`;
  };
  w.setContainer = (i, id) => {
    w.pods()[i].status.containerStatuses[0].containerID = id;
  };
  /** Open the journal read-only under a fresh test lock and report fold facts. */
  w.state = () => {
    const lock = acquireSlotOperationLock({ registryRoot: root, slotId: SLOT, tryOnly: true });
    try {
      const h = openApiJournal({ registryRoot: root, slotId: SLOT, slotLock: lock, readOnly: true });
      const out = { frozen: apiJournalFreeze(h.fold.state).frozen, canStart: canStartNewApiMission(h.fold), records: h.fold.recordCount, checkpoint: { ...h.checkpoint } };
      closeApiJournal(h);
      return out;
    } finally {
      lock.release();
    }
  };
  /** Rebind the registry checkpoint to on-disk bytes (same inode), as the journal fixtures do. */
  w.rebind = (bytes) => {
    const st = lstatSync(w.path, { bigint: true });
    const cp = computeApiJournalCheckpoint(st, bytes, bytes.toString('utf8').split('\n').length - 1);
    const snap = readExistingRegistryV2(root);
    snap.environmentsById[SLOT].apiFoundation.journal = cp;
    writeRegistry(root, snap);
  };

  // helper-frame script: returns { stdout?, stderr?, hang?, code? } or undefined for the default replies
  w.script = null;
  w.replyFor = (item) => {
    const b = { missionId: item.missionId, workflowId: `agent-core-e1-${item.missionId}`, runId: runFor(item.missionId) };
    return item.verb === 'submit' ? { status: 202, body: { ...b, state: 'accepted' } } : { status: 200, body: { ...b, state: 'running' } };
  };
  const snapshot = () => ({ types: w.types(), registryRecords: w.record().journal.records, fileLines: w.fileBytes().toString('utf8').split('\n').filter(Boolean).length });
  w.spawn = (cmd, args, opts) => {
    const call = { cmd, args, opts, n: w.calls.length, kills: [], frameText: null, frame: null, snapshot: snapshot(), podName: args[6] };
    w.calls.push(call);
    w.events.push('spawn');
    const child = new EventEmitter();
    child.pid = 5000 + call.n;
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.kill = (sig) => { call.kills.push(sig); };
    let ended = false;
    child.stdin = Object.assign(new EventEmitter(), {
      end(buf, cb) {
        if (ended || buf === undefined) return;
        ended = true;
        call.frameText = Buffer.from(buf).toString('utf8');
        call.frame = JSON.parse(call.frameText);
        for (const item of call.frame.items) w.events.push(`frame:${item.verb}`);
        setImmediate(() => {
          cb?.();
          const scripted = w.script?.(call);
          if (scripted?.onFrame) scripted.onFrame();
          const out = scripted?.stdout ?? call.frame.items
            .map((item) => `${JSON.stringify({ opId: item.opId, reply: scripted?.replyFor?.(item) ?? w.replyFor(item, call) })}\n`).join('');
          if (scripted?.stderr) child.stderr.emit('data', Buffer.from(scripted.stderr));
          if (out.length > 0) child.stdout.emit('data', Buffer.from(out));
          if (!scripted?.hang) child.emit('close', scripted?.code ?? 0, null);
        });
      },
    });
    return child;
  };

  const loggingFs = fsWith({
    fsyncSync: (fd) => {
      w.events.push('fsync');
      if (w.fsyncHook) w.fsyncHook();
      return realFs.fsyncSync(fd);
    },
  });
  w.deps = (over = {}) => ({
    checkout: CHECKOUT,
    observe: () => {
      w.observeCalls += 1;
      w.observeHook?.(w.observeCalls);
      return w.observation;
    },
    readSession: () => {
      const s = structuredClone(w.session);
      if (w.pendingSpawn) s.pendingSpawn = { attemptId: 'x' };
      return s;
    },
    processDeps: { pidAlive: () => true, readStartTicks: () => '100' },
    readD08Inventory: ordinaryD08Inventory(NS_UID),
    loadManifest: () => w.doc,
    verifyImage: () => structuredClone(binding()),
    spawn: w.spawn,
    journalFs: loggingFs,
    acquireLock: (o) => {
      const lock = acquireSlotOperationLock(o);
      const rec = { lock, releases: 0 };
      const release = lock.release.bind(lock);
      lock.release = () => { rec.releases += 1; release(); };
      w.acquired.push(rec);
      return lock;
    },
    openJournal: (o) => {
      const h = openApiJournal(o);
      w.opened.push(h);
      return h;
    },
    appendCommitted: (h, rec, opts) => {
      w.events.push(`append:${rec.type}${opts?.reserveIntents ? ':reserve' : ''}`);
      const out = appendCommitted(h, rec, opts);
      w.watermarks.push(w.record().journal.records);
      return out;
    },
    randomUUID: w.nextId,
    authorizeProof: ({ qualificationRunId, candidateSha, slotId }) => qualificationRunId === QRUN && candidateSha === SHA && slotId === SLOT,
    timeouts: { attemptMs: 2_000, termGraceMs: 30, settleMs: 30 },
    ...over,
  });
  w.input = (extra = {}) => ({ registryRoot: root, slotId: SLOT, ...extra });
  w.proofInput = (extra = {}) => ({ registryRoot: root, slotId: SLOT, qualificationRunId: QRUN, candidateSha: SHA, ...extra });
  w.op = (verb, missionId, extra = {}, over = {}) => runApiOperatorCommand(w.input({ verb, missionId, ...extra }), w.deps(over));
  w.cleanup = () => {
    for (const h of w.opened) { try { closeApiJournal(h); } catch { /* closed */ } }
    for (const { lock } of w.acquired) { try { lock.release(); } catch { /* released */ } }
    try { rmSync(w.regTmp(), { recursive: true, force: true }); } catch { /* absent */ }
    try { chmodSync(join(environmentSessionRoot(root), 'api-foundation-receipts'), 0o700); } catch { /* absent */ }
    rmSync(base, { recursive: true, force: true });
  };
  return w;
}

async function withWorld(opts, fn) {
  const w = makeWorld(typeof opts === 'function' ? {} : opts);
  try {
    return await (typeof opts === 'function' ? opts : fn)(w);
  } finally {
    w.cleanup();
  }
}

const assertNoLeak = (result, ...secrets) => {
  const text = JSON.stringify(result);
  for (const s of secrets) assert.ok(!text.includes(s), `result must not carry ${s}`);
};
const verbs = (w) => w.calls.flatMap((c) => c.frame?.items.map((i) => i.verb) ?? []);

/** Submit one mission and return its acknowledged result. */
async function ackedMission(w, n, input = INPUT) {
  const r = await w.op('submit', mid(n), { input });
  assert.equal(r.outcome, 'acknowledged', JSON.stringify(r));
  return r;
}
/** Acknowledged AND terminal (reconcile reply completed). */
async function terminalMission(w, n, input) {
  const prior = w.script;
  w.script = null;
  await ackedMission(w, n, input);
  w.script = (call) => (call.frame.items[0].verb === 'submit' ? undefined : { replyFor: completedBody });
  const r = await w.op('reconcile', mid(n), { input }, {});
  assert.equal(r.outcome, 'observed');
  w.script = prior;
  return r;
}
const completedBody = (item) => ({
  status: 200,
  body: { missionId: item.missionId, workflowId: `agent-core-e1-${item.missionId}`, runId: runFor(item.missionId), state: 'completed', outcome: COMPLETED },
});

// ====================================================================== argv / frame / fsync order

test('exact argv, frame, env: no input in argv or stderr, intent fsynced before spawn, ack committed before return', async () => {
  await withWorld(async (w) => {
    w.script = () => ({ stderr: `kubectl stderr leaks ${INPUT}` });
    const r = await w.op('submit', mid(1), { input: INPUT });
    assert.equal(r.ok, true);
    assert.equal(r.outcome, 'acknowledged');
    assert.equal(r.runId, runFor(mid(1)));
    assert.equal(r.durable, true);
    assert.equal(w.calls.length, 1);
    const [call] = w.calls;
    // lexicographically first ready owned Pod
    assert.equal(call.podName, w.podName(0));
    assert.equal(call.cmd, 'kubectl');
    assert.deepEqual(call.args, [
      '--context', 'kind-offscreen-dev', '-n', NS, 'exec', '-i', w.podName(0), '-c', API_EXEC_CONTAINER, '--', 'node', API_HELPER_PATH,
    ]);
    assert.deepEqual(call.args, buildApiExecArgs({ namespace: NS, podName: w.podName(0) }));
    assert.equal(API_HELPER_PATH, '/app/apps/api/dist/src/foundation/operator/http-client.js');
    assert.equal(API_EXEC_CONTAINER, 'api-foundation');
    assert.equal(call.opts.shell, false);
    assert.deepEqual(call.opts.stdio, ['pipe', 'pipe', 'pipe']);
    assert.deepEqual(Object.keys(call.opts.env).sort(), ['HOME', 'KUBECONFIG', 'PATH']);
    // exact frame bytes: one newline JSON frame {v:1,items:[{opId,verb,missionId,input}]}
    const intent = w.records().find((x) => x.type === 'intent');
    assert.equal(call.frameText, `${JSON.stringify({ v: 1, items: [{ opId: intent.opId, verb: 'submit', missionId: mid(1), input: INPUT }] })}\n`);
    // input never in argv, result or stderr echo
    assert.ok(!call.args.join(' ').includes(INPUT));
    assertNoLeak(r, INPUT, 'kubectl stderr');
    // intent durable and checkpointed BEFORE the spawn call
    assert.deepEqual(call.snapshot.types, ['intent']);
    assert.equal(call.snapshot.registryRecords, call.snapshot.fileLines, 'registry checkpoint already covers the intent at spawn');
    const e = w.events;
    assert.ok(e.indexOf('append:intent') < e.indexOf('fsync') && e.indexOf('fsync') < e.indexOf('spawn'), e.join(','));
    assert.ok(e.indexOf('spawn') < e.indexOf('append:ack'));
    assert.deepEqual(w.types(), ['intent', 'ack']);
    assert.equal(w.record().journal.records, w.state().records + 0, 'watermark equals the replayed journal');
    // lock acquired and released exactly once, journal reopenable (no leak)
    assert.equal(w.acquired.length, 1);
    assert.equal(w.acquired[0].releases, 1);
    assert.deepEqual(w.calls.map((c) => c.kills), [[]], 'no cancel/kill on a settled child');
  });
});

test('submit argument discipline: bad mission/input refuse before any lock, journal write or spawn', async () => {
  await withWorld(async (w) => {
    await assert.rejects(() => w.op('submit', 'not-a-uuid', { input: INPUT }), (e) => e.id === 'api-exec-args');
    await assert.rejects(() => w.op('submit', mid(1), { input: '   ' }), (e) => e.id === 'api-exec-args');
    await assert.rejects(() => w.op('submit', mid(1), { input: INPUT, runId: runFor(mid(1)) }), (e) => e.id === 'api-exec-args');
    await assert.rejects(() => w.op('get', mid(1), { runId: runFor(mid(1)), input: INPUT }), (e) => e.id === 'api-exec-args');
    await assert.rejects(() => w.op('cancel', mid(1), { input: INPUT }), (e) => e.id === 'api-exec-args');
    assert.equal(w.acquired.length, 0);
    assert.equal(w.calls.length, 0);
    assert.deepEqual(w.types(), []);
  });
});

// ====================================================================== identity

test('no spawn and no intent on foreign, unknown, pending-spawn or not-ready identity', async () => {
  const cases = {
    'foreign Pod owner': (w) => { w.pods()[0].metadata.ownerReferences[0].uid = FOREIGN_RS; },
    'unobservable cluster': (w) => { w.observation = { ok: false }; },
    'pendingSpawn session': (w) => { w.pendingSpawn = true; },
    'unready Pod': (w) => { w.pods()[0].status.conditions[0].status = 'False'; },
    'wrong image': (w) => { w.pods()[0].status.containerStatuses[0].image = 'offscreen-dev-workspace:api-foundation-x'; },
    'dead owner process': (w) => { w.deadProcess = true; },
  };
  for (const [label, tamper] of Object.entries(cases)) {
    await withWorld(async (w) => {
      tamper(w);
      const over = w.deadProcess ? { processDeps: { pidAlive: () => false, readStartTicks: () => null } } : {};
      const r = await w.op('submit', mid(1), { input: INPUT }, over);
      assert.equal(r.ok, false, label);
      assert.equal(r.outcome, 'refused', label);
      assert.equal(r.durable, false, label);
      assert.equal(w.calls.length, 0, `${label}: zero spawn`);
      assert.deepEqual(w.types(), [], `${label}: no intent`);
      assert.equal(w.acquired[0].releases, 1, `${label}: lock released`);
      // read-only verbs refuse the same way
      assert.equal((await w.op('get', mid(1), { runId: runFor(mid(1)) }, over)).outcome, 'refused', label);
      assert.equal(w.calls.length, 0, label);
    });
  }
});

test('identity re-read before spawn: a changed Pod records not-dispatched and spawns nothing', async () => {
  await withWorld(async (w) => {
    // 1st observation = runItem, 2nd = runApiHelperFrame pre-spawn re-verify (drift only from then on)
    w.observeHook = (n) => { if (n === 2) w.setContainer(0, 'containerd://replaced'); };
    const r = await w.op('submit', mid(1), { input: INPUT });
    assert.equal(r.outcome, 'not-dispatched');
    assert.equal(r.code, 'identity-changed');
    assert.equal(w.calls.length, 0);
    assert.deepEqual(w.types(), ['intent', 'not-dispatched']);
  });
});

test('final identity loss after close is unknown, never an ack; journal freezes and no retry/cancel happens', async () => {
  await withWorld(async (w) => {
    w.script = () => ({ onFrame: () => w.setContainer(0, 'containerd://restarted') }); // reply is otherwise a perfect 202
    const r = await w.op('submit', mid(1), { input: INPUT });
    assert.equal(r.outcome, 'unknown');
    assert.equal(r.code, 'identity-drift');
    assert.equal(r.ok, false);
    assert.equal(w.calls.length, 1, 'exactly one dispatch, no retry');
    assert.deepEqual(w.types(), ['intent', 'unknown']);
    assert.ok(!w.types().includes('ack'));
    assert.deepEqual(w.calls[0].kills, []);
    const s = w.state();
    assert.equal(s.frozen, true);
    assert.equal(s.canStart, false);
    // no duplicate UUID and no new mission while unknown
    assert.equal((await w.op('submit', mid(1), { input: INPUT })).code, 'api-mission-known');
    assert.equal((await w.op('submit', mid(2), { input: INPUT })).code, 'api-journal-frozen');
    assert.equal(w.calls.length, 1);
  });
});

// ====================================================================== response validation

test('wrong response ids, malformed, missing and overlarge output settle unknown (never ack), zero retries', async () => {
  const cases = {
    'wrong opId': [(item) => JSON.stringify({ opId: 'a1111111-1111-4111-8111-111111111111', reply: { status: 202, body: {} } }), 'response-invalid'],
    'wrong missionId in body': [(item, w) => JSON.stringify({ opId: item.opId, reply: { status: 202, body: { missionId: mid(99), workflowId: `agent-core-e1-${mid(99)}`, runId: runFor(mid(99)), state: 'accepted' } } }), 'response-invalid'],
    'wrong workflowId': [(item) => JSON.stringify({ opId: item.opId, reply: { status: 202, body: { missionId: item.missionId, workflowId: 'agent-core-e1-other', runId: runFor(item.missionId), state: 'accepted' } } }), 'response-invalid'],
    'extra key': [(item) => JSON.stringify({ opId: item.opId, reply: w0(item), extra: 1 }), 'response-invalid'],
    'not json': [() => 'raw stack trace', 'response-invalid'],
    'two lines for one item': [(item) => `${JSON.stringify({ opId: item.opId, reply: w0(item) })}\n${JSON.stringify({ opId: item.opId, reply: w0(item) })}`, 'response-invalid'],
    'no output': [() => '', 'response-missing'],
    'overlarge output': [() => 'x'.repeat(API_MAX_OUTPUT_BYTES + 1), 'response-too-large'],
  };
  function w0(item) {
    return { status: 202, body: { missionId: item.missionId, workflowId: `agent-core-e1-${item.missionId}`, runId: runFor(item.missionId), state: 'accepted' } };
  }
  for (const [label, [make, code]] of Object.entries(cases)) {
    await withWorld(async (w) => {
      w.script = (call) => {
        const text = make(call.frame.items[0], w);
        return { stdout: text === '' || text.endsWith('\n') || text.length > API_MAX_OUTPUT_BYTES ? text : `${text}\n` };
      };
      const r = await w.op('submit', mid(1), { input: INPUT });
      assert.equal(r.outcome, 'unknown', label);
      assert.equal(r.code, code, label);
      assert.equal(w.calls.length, 1, `${label}: no retry`);
      assert.deepEqual(w.types(), ['intent', 'unknown'], label);
      assertNoLeak(r, 'raw stack trace');
    });
  }
});

test('an HTTP refusal code (native gate) settles refused; an arbitrary code settles unknown; neither is an ack', async () => {
  await withWorld(async (w) => {
    w.script = () => ({ replyFor: () => ({ status: 429, body: { code: 'admission-busy' } }) });
    const r = await w.op('submit', mid(1), { input: INPUT });
    assert.equal(r.outcome, 'refused');
    assert.deepEqual(w.types(), ['intent', 'refused']);
    assert.equal(w.state().frozen, false, 'known pre-effect refusal does not freeze');
  });
  await withWorld(async (w) => {
    w.script = () => ({ replyFor: () => ({ status: 503, body: { code: 'start-uncertain' } }) });
    const r = await w.op('submit', mid(1), { input: INPUT });
    assert.equal(r.outcome, 'unknown');
    assert.deepEqual(w.types(), ['intent', 'unknown']);
    assert.equal(w.state().frozen, true);
  });
});

// ====================================================================== lost response / reconcile

test('lost response: read-only reconcile of the original input only, ack recovered, no second intent, no cancel', async () => {
  await withWorld(async (w) => {
    w.script = (call) => (call.frame.items[0].verb === 'submit' ? { stdout: '', code: 1 } : undefined);
    const lost = await w.op('submit', mid(1), { input: INPUT });
    assert.equal(lost.outcome, 'unknown');
    assert.equal(lost.code, 'response-missing');
    assert.deepEqual(w.types(), ['intent', 'unknown']);
    const before = w.calls.length;
    // ordinary different input: refused, zero helper/HTTP calls, journal untouched
    const bytes = w.fileBytes();
    const regBytes = w.regBytes();
    const diff = await w.op('reconcile', mid(1), { input: 'api-e1-mismatch-b' });
    assert.equal(diff.outcome, 'refused');
    assert.equal(diff.code, 'api-input-mismatch');
    assert.equal(w.calls.length, before, 'ordinary CLI different-input refusal makes zero helper/HTTP calls');
    assert.ok(w.fileBytes().equals(bytes) && w.regBytes().equals(regBytes));
    // get without a known Run, and an unknown mission, refuse with zero calls
    assert.equal((await w.op('get', mid(1), { runId: runFor(mid(1)) })).code, 'api-run-unknown');
    assert.equal((await w.op('reconcile', mid(7), { input: INPUT })).code, 'api-mission-unknown');
    assert.equal(w.calls.length, before);
    // exact original input reconciles read-only: one reconcile frame, original input, no submit
    const ok = await w.op('reconcile', mid(1), { input: INPUT });
    assert.equal(ok.outcome, 'observed');
    assert.equal(ok.runId, runFor(mid(1)));
    assert.equal(w.calls.length, before + 1);
    assert.equal(w.calls.at(-1).frame.items.length, 1);
    assert.equal(w.calls.at(-1).frame.items[0].verb, 'reconcile');
    assert.equal(w.calls.at(-1).frame.items[0].input, INPUT);
    assert.equal(w.calls.at(-1).frame.items[0].missionId, mid(1));
    assert.deepEqual(w.types(), ['intent', 'unknown', 'ack']);
    assert.deepEqual(verbs(w), ['submit', 'reconcile']);
    assert.ok(w.calls.every((c) => c.kills.length === 0), 'no automatic cancel');
    // the known Run is now readable by exact GET
    assert.equal((await w.op('get', mid(1), { runId: runFor(mid(1)) })).outcome, 'observed');
    assert.equal((await w.op('get', mid(1), { runId: OTHER_RUN })).code, 'api-run-unknown');
  });
});

test('known-Run exact equality: a reply naming another Run refuses and writes nothing', async () => {
  await withWorld(async (w) => {
    await ackedMission(w, 1);
    const bytes = w.fileBytes();
    const regBytes = w.regBytes();
    w.script = () => ({ replyFor: (item) => ({ status: 200, body: { missionId: item.missionId, workflowId: `agent-core-e1-${item.missionId}`, runId: OTHER_RUN, state: 'running' } }) });
    const r = await w.op('reconcile', mid(1), { input: INPUT });
    assert.equal(r.outcome, 'refused');
    assert.equal(r.code, 'api-run-mismatch');
    assert.ok(w.fileBytes().equals(bytes) && w.regBytes().equals(regBytes), 'no ack/observation for a different Run');
    // a GET naming another Run is a response-invalid uncertainty, not an observation
    const g = await w.op('get', mid(1), { runId: runFor(mid(1)) });
    assert.equal(g.outcome, 'unknown');
    assert.equal(g.code, 'response-invalid');
    assert.ok(w.fileBytes().equals(bytes));
  });
});

test('terminal reconcile settles the observation; an identical re-read is read-only; a conflicting terminal refuses', async () => {
  await withWorld(async (w) => {
    await ackedMission(w, 1);
    w.script = () => ({ replyFor: completedBody });
    const r = await w.op('reconcile', mid(1), { input: INPUT });
    assert.equal(r.state, 'completed');
    assert.deepEqual(r.outcomeBody, COMPLETED);
    assert.deepEqual(w.types(), ['intent', 'ack', 'observation']);
    const bytes = w.fileBytes();
    assert.equal((await w.op('reconcile', mid(1), { input: INPUT })).outcome, 'observed');
    assert.ok(w.fileBytes().equals(bytes), 'identical terminal is read-only');
    w.script = () => ({ replyFor: (item) => ({ ...completedBody(item), body: { ...completedBody(item).body, state: 'failed', outcome: undefined, code: 'workflow-failed' } }) });
    const c = await w.op('reconcile', mid(1), { input: INPUT });
    assert.equal(c.outcome, 'unknown');
    assert.ok(w.fileBytes().equals(bytes), 'conflicting terminal never overwrites');
  });
});

test('recovery reservation: a journal at capacity still reconciles (ack + terminal) but refuses a new mission', async () => {
  await withWorld(async (w) => {
    // 1 header + 681 settled ops (3 records each) + 1 unsettled intent = 2045 records; settlement room 3 reserved.
    const lines = [];
    let n = 1;
    const add = (rec) => { lines.push(JSON.stringify(normalizeApiJournalRecord({ ...rec, n }, SCOPE))); n += 1; };
    const intentOf = (opId, missionId) => ({
      v: 1, type: 'intent', opId, missionId, workflowId: `agent-core-e1-${missionId}`, input: 'x', slotId: SLOT, namespaceUid: NS_UID,
      temporalNamespaceId: TEMPORAL_ID, apiDeploymentUid: DEP_UID, apiImageDigest: DIGEST, workerBinding: WBIND, podUid: PODS[0], at: AT,
    });
    for (let c = 0; c < 681; c += 1) {
      const opId = w.nextId();
      const runId = `f${String(c).padStart(7, '0')}-0000-4000-8000-000000000000`;
      add(intentOf(opId, `b${String(c).padStart(7, '0')}-0000-4000-8000-000000000000`));
      add({ v: 1, type: 'ack', opId, runId, at: AT });
      add({ v: 1, type: 'observation', opId, runId, state: 'completed', outcome: COMPLETED, at: AT });
    }
    const lastOp = w.nextId();
    const lastMission = mid(500);
    add(intentOf(lastOp, lastMission));
    const header = w.fileBytes().subarray(0, encodeApiJournalHeader({ ...SCOPE, createAttemptId: ATTEMPT }).length);
    const bytes = Buffer.concat([header, Buffer.from(`${lines.join('\n')}\n`)]);
    writeFileSync(w.path, bytes);
    w.rebind(bytes);
    assert.equal(w.record().journal.records, 2045);

    // the unsettled intent from a prior process: new missions are frozen, reconcile is still possible
    assert.equal((await w.op('submit', mid(501), { input: 'x' })).code, 'api-journal-frozen');
    w.script = () => ({ replyFor: completedBody });
    const r = await w.op('reconcile', lastMission, { input: 'x' });
    assert.equal(r.outcome, 'observed');
    assert.equal(r.state, 'completed');
    assert.equal(w.record().journal.records, 2047, 'ack + terminal fit the reserved room');
    assert.equal(w.watermarks.at(-1), 2047);
    const full = w.fileBytes();
    const refused = await w.op('submit', mid(502), { input: 'x' });
    assert.equal(refused.outcome, 'refused');
    assert.equal(refused.code, 'api-journal-capacity');
    assert.ok(w.fileBytes().equals(full));
    assert.equal(w.calls.length, 1, 'only the reconcile child ever ran');
  });
});

// ====================================================================== custody: lock + journal faults

test('failed child close retains the slot lock and journal until exit: no ack, SIGTERM then SIGKILL, lock stays busy', async () => {
  await withWorld(async (w) => {
    w.script = () => ({ hang: true });
    const r = await w.op('submit', mid(1), { input: INPUT }, { timeouts: { attemptMs: 20, termGraceMs: 20, settleMs: 20 } });
    assert.equal(r.outcome, 'refused');
    assert.equal(r.code, 'api-exec-unsettled');
    assert.equal(r.ok, false);
    assert.deepEqual(w.calls[0].kills, ['SIGTERM', 'SIGKILL'], 'exactly one local termination ladder');
    assert.equal(w.acquired[0].releases, 0, 'lock is NOT released while the child may live');
    assert.throws(() => acquireSlotOperationLock({ registryRoot: w.root, slotId: SLOT, tryOnly: true }), (e) => e.id === 'slot-operation-busy');
    assert.deepEqual(w.types(), ['intent'], 'no settlement without a closed child');
    // a competing owner operation is refused rather than racing the unsettled child
    assert.throws(() => w.deps().acquireLock({ registryRoot: w.root, slotId: SLOT, tryOnly: true }), (e) => e.id === 'slot-operation-busy');
    w.acquired[0].lock.release();
    assert.throws(() => w.state(), (e) => e.id === 'api-journal-busy', 'the journal claim is retained with the lock');
    assert.equal(w.calls.length, 1, 'no retry');
  });
});

test('invalid checkpoint before the command: replaced, truncated or hard-linked journal refuses with zero spawn', async () => {
  // replacement inode with copied complete bytes
  await withWorld(async (w) => {
    await ackedMission(w, 1);
    const spawns = w.calls.length;
    const copy = join(w.base, 'swap.jsonl');
    writeFileSync(copy, w.fileBytes(), { mode: 0o600 });
    renameSync(copy, w.path);
    const reg = w.regBytes();
    const r = await w.op('submit', mid(2), { input: INPUT });
    assert.equal(r.outcome, 'refused');
    assert.equal(r.ok, false);
    assert.equal(w.calls.length, spawns, 'replacement: zero spawn');
    assert.ok(w.regBytes().equals(reg), 'no adoption of the replacement');
    assert.equal((await w.op('reconcile', mid(1), { input: INPUT })).outcome, 'refused');
    assert.equal(w.calls.length, spawns);
    assert.equal(w.acquired.at(-1).releases, 1);
  });
  // same-inode truncation to an earlier valid prefix
  await withWorld(async (w) => {
    await ackedMission(w, 1);
    const spawns = w.calls.length;
    const header = encodeApiJournalHeader({ ...SCOPE, createAttemptId: ATTEMPT }).length;
    truncateSync(w.path, header);
    const r = await w.op('submit', mid(2), { input: INPUT });
    assert.equal(r.outcome, 'refused');
    assert.equal(w.calls.length, spawns, 'truncation: zero spawn');
    assert.equal(w.fileBytes().length, header, 'no repair or regrowth');
  });
  // registry checkpoint no longer matches the file (disk ahead)
  await withWorld(async (w) => {
    await ackedMission(w, 1);
    const spawns = w.calls.length;
    writeFileSync(w.path, Buffer.concat([w.fileBytes(), Buffer.from('{"junk":1}\n')]));
    const r = await w.op('submit', mid(2), { input: INPUT });
    assert.equal(r.outcome, 'refused');
    assert.equal(w.calls.length, spawns);
  });
});

test('replacement between the committed intent and the spawn: zero spawn, no ack, no result claimed durable', async () => {
  await withWorld(async (w) => {
    const real = w.deps().appendCommitted;
    const r = await w.op('submit', mid(1), { input: INPUT }, {
      appendCommitted: (h, rec, opts) => {
        const out = real(h, rec, opts);
        if (rec.type === 'intent') {
          const copy = join(w.base, 'swap2.jsonl');
          copyFileSync(w.path, copy);
          renameSync(copy, w.path); // the fd is now stale: new inode at the path
        }
        return out;
      },
    });
    assert.equal(w.calls.length, 0, 'zero spawn after replacement');
    assert.equal(r.ok, false);
    assert.notEqual(r.outcome, 'acknowledged');
    assert.equal(r.durable, false);
    assert.ok(!w.types().includes('ack'));
  });
});

test('CAS publication failure on the intent: no spawn and no result; on the ack: unknown, not acknowledged', async () => {
  await withWorld(async (w) => {
    w.fsyncHook = () => { if (!w.regFault) { w.regFault = true; mkdirSync(w.regTmp()); } };
    const r = await w.op('submit', mid(1), { input: INPUT });
    assert.equal(r.outcome, 'refused');
    assert.equal(r.code, 'api-journal-append-uncertain');
    assert.equal(r.ok, false);
    assert.equal(w.calls.length, 0, 'intent CAS failure: zero spawn');
  });
  await withWorld(async (w) => {
    // arm the fault only after the (successful) dispatch: the next fsync is the settlement's
    w.script = () => ({ onFrame: () => { w.fsyncHook = () => { if (!w.regFault) { w.regFault = true; mkdirSync(w.regTmp()); } }; } });
    const r = await w.op('submit', mid(1), { input: INPUT });
    assert.equal(r.outcome, 'unknown');
    assert.equal(r.code, 'journal-failure');
    assert.equal(r.durable, false);
    assert.equal(r.ok, false);
    assert.notEqual(r.runId, runFor(mid(1)), 'no Run credited without a committed ack');
    assert.equal(w.calls.length, 1, 'no retry');
    assert.equal(w.record().journal.records, 2, 'registry checkpoint never advanced past the intent: the ack is not committed');
    assert.throws(() => w.state(), (e) => e.id === 'api-journal-continuity', 'the uncommitted suffix refuses a fresh open and is never adopted');
  });
});

test('no recursive lock: withOwnedApiExec acquires once, nests identity/frames/appends without re-acquiring, releases once', async () => {
  await withWorld(async (w) => {
    const seen = await withOwnedApiExec({ registryRoot: w.root, slotId: SLOT, journal: 'ro' }, async (ctx) => {
      const id1 = verifyApiIdentity(ctx);
      const id2 = verifyApiIdentity(ctx, { podUid: PODS[2] });
      assert.equal(id1.podUid, PODS[0]);
      assert.equal(id2.podUid, PODS[2]);
      assert.deepEqual(id1.readyPodUids, PODS);
      assert.equal(typeof ctx.lock.isHeld, 'function');
      assert.equal(ctx.lock.isHeld(), true);
      return w.acquired.length;
    }, w.deps());
    assert.equal(seen, 1);
    assert.equal(w.acquired.length, 1);
    assert.equal(w.acquired[0].releases, 1);
    // identity API refuses a Pod that is not a current verified owned Pod
    await assert.rejects(
      () => withOwnedApiExec({ registryRoot: w.root, slotId: SLOT, journal: 'none' }, (ctx) => verifyApiIdentity(ctx, { podUid: 'ffffffff-ffff-4fff-8fff-ffffffffffff' }), w.deps()),
      (e) => e.id === 'api-exec-pod',
    );
    // the lock is released even when the callback throws
    await assert.rejects(() => withOwnedApiExec({ registryRoot: w.root, slotId: SLOT, journal: 'none' }, () => { throw new Error('boom'); }, w.deps()), /boom/);
    assert.equal(w.acquired.at(-1).releases, 1);
    const again = acquireSlotOperationLock({ registryRoot: w.root, slotId: SLOT, tryOnly: true });
    again.release();
  });
});

// ====================================================================== bounded burst

test('burst: all five intents committed (one reserved batch, ascending watermark) before any dispatch; exactly 2/2/1 children; every ack before any GET', async () => {
  await withWorld(async (w) => {
    w.script = (call) => (call.frame.items[0].verb === 'get' ? { replyFor: completedBody } : undefined);
    const missions = [1, 2, 3, 4, 5].map((n) => ({ missionId: mid(n), input: `burst ${n}` }));
    const r = await runApiProofBurst(w.proofInput({ missions, observe: true }), w.deps());
    assert.equal(r.outcome, 'acknowledged', JSON.stringify(r));
    assert.equal(r.ok, true);
    const e = w.events;
    // five intents (first one declares the reservation) all precede the first spawn
    const firstSpawn = e.indexOf('spawn');
    const intentIdx = e.flatMap((x, i) => (x.startsWith('append:intent') ? [i] : []));
    assert.equal(intentIdx.length, 5);
    assert.ok(intentIdx.every((i) => i < firstSpawn), e.join(','));
    assert.equal(e[intentIdx[0]], 'append:intent:reserve');
    assert.deepEqual(w.calls[0].snapshot.types, ['intent', 'intent', 'intent', 'intent', 'intent']);
    assert.equal(w.calls[0].snapshot.registryRecords, w.calls[0].snapshot.fileLines, 'registry checkpoint covers all five at first dispatch');
    // exactly three submit children, one per Pod, groups 2/2/1
    const submits = w.calls.filter((c) => c.frame.items[0].verb === 'submit');
    assert.equal(submits.length, 3);
    assert.deepEqual(submits.map((c) => c.frame.items.length), [2, 2, 1]);
    assert.deepEqual(submits.map((c) => c.podName), [w.podName(0), w.podName(1), w.podName(2)]);
    assert.equal(new Set(submits.map((c) => c.podName)).size, 3);
    assert.deepEqual(submits.flatMap((c) => c.frame.items.map((i) => i.missionId)), missions.map((m) => m.missionId));
    assert.equal(new Set(submits.flatMap((c) => c.frame.items.map((i) => i.opId))).size, 5, 'five distinct ops');
    assert.ok(submits.every((c) => c.frame.items.every((i) => i.verb === 'submit')));
    // every ack committed before the first GET
    const firstGet = e.indexOf('frame:get');
    const ackIdx = e.flatMap((x, i) => (x === 'append:ack' ? [i] : []));
    assert.equal(ackIdx.length, 5);
    assert.ok(firstGet > Math.max(...ackIdx), e.join(','));
    assert.equal(w.calls.filter((c) => c.frame.items[0].verb === 'get').length, 5);
    // one outer lock, never recursive
    assert.equal(w.acquired.length, 1);
    assert.equal(w.acquired[0].releases, 1);
    // every settlement advances the registry watermark strictly; final equals the replayed journal
    assert.ok(w.watermarks.length >= 15);
    for (let i = 1; i < w.watermarks.length; i += 1) assert.ok(w.watermarks[i] > w.watermarks[i - 1], `watermark ${i}`);
    assert.equal(w.watermarks.at(-1), w.state().records);
    assert.deepEqual(w.types(), [...Array(5).fill('intent'), ...Array(5).fill('ack'), ...Array(5).fill('observation')]);
    assert.equal(w.state().frozen, false);
  });
});

test('burst: uncertainty before dispatch stops later groups; truly undispatched intents get not-dispatched evidence', async () => {
  await withWorld(async (w) => {
    // 4 verifications precede the first helper frame; the 5th (group 1 pre-spawn re-read) sees a replaced container.
    w.observeHook = (n) => { if (n >= 5) w.setContainer(0, 'containerd://replaced'); };
    const missions = [1, 2, 3, 4, 5].map((n) => ({ missionId: mid(n), input: `burst ${n}` }));
    const r = await runApiProofBurst(w.proofInput({ missions }), w.deps());
    assert.equal(w.calls.length, 0, 'nothing dispatched');
    assert.equal(r.ok, false);
    assert.deepEqual(w.types(), [...Array(5).fill('intent'), ...Array(5).fill('not-dispatched')]);
    assert.deepEqual(w.records().filter((x) => x.type === 'not-dispatched').map((x) => x.code), [
      'identity-changed', 'identity-changed', 'burst-stopped', 'burst-stopped', 'burst-stopped',
    ]);
    assert.equal(w.state().frozen, false, 'positively not dispatched: no unresolved op');
  });
});

test('burst: a lost response in the last group is settled unknown, earlier acks stay, no GET and no retry', async () => {
  await withWorld(async (w) => {
    w.script = (call) => (call.podName === w.podName(2) ? { stdout: '', code: 1 } : undefined);
    const missions = [1, 2, 3, 4, 5].map((n) => ({ missionId: mid(n), input: `burst ${n}` }));
    const r = await runApiProofBurst(w.proofInput({ missions, observe: true }), w.deps());
    assert.equal(r.outcome, 'unknown');
    assert.equal(r.ok, false);
    assert.deepEqual(r.items.map((i) => i.outcome), ['acknowledged', 'acknowledged', 'acknowledged', 'acknowledged', 'unknown']);
    assert.equal(w.calls.length, 3, 'three children, no retry, no outcome GET');
    assert.ok(!verbs(w).includes('get'));
    assert.deepEqual(w.types().slice(5).sort(), ['ack', 'ack', 'ack', 'ack', 'unknown']);
    assert.equal(w.state().frozen, true);
  });
});

test('burst: argument and Pod-count refusals write nothing; authorization is required before any lock', async () => {
  await withWorld(async (w) => {
    const five = [1, 2, 3, 4, 5].map((n) => ({ missionId: mid(n), input: `burst ${n}` }));
    await assert.rejects(() => runApiProofBurst(w.proofInput({ missions: five.slice(0, 4) }), w.deps()), (e) => e.id === 'api-proof-args');
    await assert.rejects(() => runApiProofBurst(w.proofInput({ missions: [...five.slice(0, 4), five[0]] }), w.deps()), (e) => e.id === 'api-proof-args');
    await assert.rejects(() => runApiProofBurst(w.proofInput({ missions: five }), w.deps({ authorizeProof: () => false })), (e) => e.id === 'api-proof-unauthorized');
    await assert.rejects(() => runApiProofBurst(w.proofInput({ missions: five }), w.deps({ authorizeProof: () => 'yes' })), (e) => e.id === 'api-proof-unauthorized');
    await assert.rejects(() => runApiProofBurst(w.proofInput({ missions: five }), w.deps({ authorizeProof: undefined })), (e) => e.id === 'api-proof-unauthorized');
    await assert.rejects(() => runApiProofBurst(w.proofInput({ missions: five, candidateSha: 'abc' }), w.deps()), (e) => e.id === 'api-proof-args');
    await assert.rejects(() => runApiProofBurst(w.proofInput({ missions: five, qualificationRunId: 'nope' }), w.deps()), (e) => e.id === 'api-proof-args');
    assert.equal(w.acquired.length, 0);
    assert.equal(w.calls.length, 0);
    assert.deepEqual(w.types(), []);
  });
  await withWorld({ replicas: 1 }, async (w) => {
    const five = [1, 2, 3, 4, 5].map((n) => ({ missionId: mid(n), input: `burst ${n}` }));
    const r = await runApiProofBurst(w.proofInput({ missions: five }), w.deps());
    assert.equal(r.outcome, 'refused');
    assert.equal(r.code, 'api-exec-pod');
    assert.equal(w.calls.length, 0);
    assert.deepEqual(w.types(), [], 'a one-Pod slot admits no burst intent');
  });
  await withWorld(async (w) => {
    await ackedMission(w, 1);
    w.script = () => ({ stdout: '', code: 1 });
    await w.op('submit', mid(2), { input: INPUT });
    const spawns = w.calls.length;
    const r = await runApiProofBurst(w.proofInput({ missions: [3, 4, 5, 6, 7].map((n) => ({ missionId: mid(n), input: 'b' })) }), w.deps());
    assert.equal(r.code, 'api-journal-frozen', 'a frozen journal admits no burst');
    assert.equal(w.calls.length, spawns);
  });
});

// ====================================================================== duplicate / withheld proofs

test('duplicate proof: durable duplicate-proof record precedes the exact submit; native already-started; exact original Run reconciled; UUID stays known', async () => {
  await withWorld(async (w) => {
    await ackedMission(w, 1);
    w.script = (call) => (call.frame.items[0].verb === 'submit'
      ? { replyFor: () => ({ status: 409, body: { code: 'already-started' } }) }
      : { replyFor: completedBody });
    const before = w.calls.length;
    const r = await runApiDuplicateProof(w.proofInput({ missionId: mid(1), input: INPUT }), w.deps());
    assert.equal(r.outcome, 'observed', JSON.stringify(r));
    assert.equal(r.code, 'already-started');
    assert.equal(r.runId, runFor(mid(1)));
    const proofCalls = w.calls.slice(before);
    assert.deepEqual(proofCalls.map((c) => c.frame.items[0].verb), ['submit', 'reconcile']);
    assert.equal(proofCalls[0].frame.items[0].missionId, mid(1));
    assert.equal(proofCalls[0].frame.items[0].input, INPUT);
    assert.equal(proofCalls[1].frame.items[0].input, INPUT);
    assert.deepEqual(proofCalls[0].snapshot.types, ['intent', 'ack', 'duplicate-proof'], 'proof record durable before the duplicate submit');
    assert.deepEqual(w.types(), ['intent', 'ack', 'duplicate-proof', 'duplicate-result', 'observation']);
    assert.equal(w.acquired.length, 2);
    assert.equal(w.state().frozen, false);
    // no new operation with the same UUID, from the ordinary route
    const callsAfter = w.calls.length;
    assert.equal((await w.op('submit', mid(1), { input: INPUT })).code, 'api-mission-known');
    assert.equal(w.calls.length, callsAfter);
  });
});

test('duplicate proof negatives: accepted/other code freezes; unacked, wrong input, unknown mission and noncommissioned refuse with zero spawn', async () => {
  await withWorld(async (w) => {
    await ackedMission(w, 1);
    const before = w.calls.length;
    w.script = () => ({ replyFor: (item) => w.replyFor(item) }); // native 202: a DIFFERENT start would be a defect
    const r = await runApiDuplicateProof(w.proofInput({ missionId: mid(1), input: INPUT }), w.deps());
    assert.notEqual(r.outcome, 'observed');
    assert.equal(r.ok, false);
    assert.equal(w.calls.length - before, 1, 'no reconcile after a non-already-started result');
    assert.equal(w.state().frozen, true, 'unexpected duplicate result freezes the lane');
  });
  await withWorld(async (w) => {
    await ackedMission(w, 1);
    const before = w.calls.length;
    const wrong = await runApiDuplicateProof(w.proofInput({ missionId: mid(1), input: 'different' }), w.deps());
    assert.equal(wrong.outcome, 'refused');
    assert.equal((await runApiDuplicateProof(w.proofInput({ missionId: mid(9), input: INPUT }), w.deps())).code, 'api-mission-unknown');
    await assert.rejects(() => runApiDuplicateProof(w.proofInput({ missionId: mid(1), input: INPUT }), w.deps({ authorizeProof: () => false })), (e) => e.id === 'api-proof-unauthorized');
    assert.equal(w.calls.length, before);
    assert.deepEqual(w.types(), ['intent', 'ack']);
  });
  await withWorld(async (w) => {
    w.script = () => ({ stdout: '', code: 1 });
    await w.op('submit', mid(1), { input: INPUT }); // unknown, never acked
    const spawns = w.calls.length;
    const r = await runApiDuplicateProof(w.proofInput({ missionId: mid(1), input: INPUT }), w.deps());
    assert.equal(r.outcome, 'refused');
    assert.equal(w.calls.length, spawns);
  });
});

test('withheld-response proof: one real dispatch, unknown with no ack consumed; exact reconcile then recovers the original Run', async () => {
  await withWorld(async (w) => {
    const r = await runApiWithheldResponseProof(w.proofInput({ missionId: mid(1), input: INPUT }), w.deps());
    assert.equal(r.outcome, 'unknown');
    assert.equal(r.code, 'response-withheld');
    assert.equal(w.calls.length, 1, 'exactly one real dispatch');
    assert.equal(w.calls[0].frame.items[0].verb, 'submit');
    assert.deepEqual(w.types(), ['intent', 'unknown']);
    assert.ok(!w.types().includes('ack'));
    assert.equal(w.state().frozen, true);
    assertNoLeak(r, runFor(mid(1)));
    // known mission and frozen journal refuse a second withheld proof
    assert.equal((await runApiWithheldResponseProof(w.proofInput({ missionId: mid(1), input: INPUT }), w.deps())).code, 'api-mission-known');
    assert.equal(w.calls.length, 1);
    // subsequent exact reconcile recovers the same Run
    const rec = await w.op('reconcile', mid(1), { input: INPUT });
    assert.equal(rec.outcome, 'observed');
    assert.equal(rec.runId, runFor(mid(1)));
    assert.deepEqual(w.types(), ['intent', 'unknown', 'ack']);
    await assert.rejects(() => runApiWithheldResponseProof(w.proofInput({ missionId: mid(2), input: INPUT }), w.deps({ authorizeProof: () => false })), (e) => e.id === 'api-proof-unauthorized');
    await assert.rejects(() => runApiWithheldResponseProof(w.proofInput({ missionId: 'x', input: INPUT }), w.deps()), (e) => e.id === 'api-proof-args');
  });
});

// ====================================================================== changed-input reconcile proof

test('proveChangedInputReconcile: deterministic changed input a<->b, exact 409 execution-mismatch, journal/registry bytes unchanged, zero submit', async () => {
  for (const [original, changed] of [['api-e1-mismatch-a', 'api-e1-mismatch-b'], ['api-e1-mismatch-b', 'api-e1-mismatch-a'], ['something else', 'api-e1-mismatch-a']]) {
    await withWorld(async (w) => {
      await terminalMission(w, 1, original);
      const file = w.fileBytes();
      const reg = w.regBytes();
      const checkpoint = { ...w.record().journal };
      const before = w.calls.length;
      const typesBefore = w.types();
      w.script = () => ({ replyFor: () => ({ status: 409, body: { code: 'execution-mismatch' } }) });
      const r = await proveChangedInputReconcile(w.proofInput({ missionId: mid(1), runId: runFor(mid(1)) }), w.deps());
      assert.equal(r.outcome, 'mismatch-observed', JSON.stringify(r));
      assert.equal(r.ok, true);
      assert.equal(r.status, 409);
      assert.equal(r.code, 'execution-mismatch');
      assert.equal(r.missionId, mid(1));
      assert.equal(r.runId, runFor(mid(1)));
      assert.equal(r.podUid, PODS[0]);
      assert.deepEqual(r.checkpoint, checkpoint);
      assert.equal(r.durable, false);
      const calls = w.calls.slice(before);
      assert.equal(calls.length, 1, 'one helper frame, no retry');
      assert.equal(calls[0].frame.items.length, 1);
      assert.equal(calls[0].frame.items[0].verb, 'reconcile');
      assert.equal(calls[0].frame.items[0].input, changed);
      assert.equal(calls[0].frame.items[0].missionId, mid(1));
      assert.ok(!verbs(w).slice(before).includes('submit'), 'zero submit');
      assert.ok(w.fileBytes().equals(file), 'original journal prefix untouched: no intent/observation/ack appended');
      assert.ok(w.regBytes().equals(reg), 'registry watermark untouched');
      assert.deepEqual(w.types(), typesBefore);
      assert.deepEqual(w.calls[before].kills, []);
    });
  }
});

test('proveChangedInputReconcile: wrong code or status, unexpected 200/202, uncertainty and drift all refuse as unexpected (never a pass)', async () => {
  const replies = {
    'native mismatch with wrong code': { status: 409, body: { code: 'already-started' } },
    'execution-unknown 404': { status: 404, body: { code: 'execution-unknown' } },
    'observation-unavailable 503': { status: 503, body: { code: 'observation-unavailable' } },
    'mismatch code with wrong status': { status: 400, body: { code: 'execution-mismatch' } },
    'extra body key': { status: 409, body: { code: 'execution-mismatch', detail: 'x' } },
    'unexpected 200 running': (item) => ({ status: 200, body: { missionId: item.missionId, workflowId: `agent-core-e1-${item.missionId}`, runId: runFor(item.missionId), state: 'running' } }),
    'unexpected 200 completed': completedBody,
    'uncertain': { uncertain: 'deadline' },
  };
  for (const [label, reply] of Object.entries(replies)) {
    await withWorld(async (w) => {
      await terminalMission(w, 1, 'api-e1-mismatch-a');
      const file = w.fileBytes();
      const reg = w.regBytes();
      const before = w.calls.length;
      w.script = () => ({ replyFor: typeof reply === 'function' ? reply : () => reply });
      const r = await proveChangedInputReconcile(w.proofInput({ missionId: mid(1), runId: runFor(mid(1)) }), w.deps());
      assert.notEqual(r.outcome, 'mismatch-observed', label);
      assert.equal(r.ok, false, label);
      assert.equal(r.exitCode, 1, label);
      assert.equal(w.calls.length - before, 1, `${label}: no retry`);
      assert.ok(!verbs(w).slice(before).includes('submit'), label);
      assert.ok(w.fileBytes().equals(file) && w.regBytes().equals(reg), `${label}: nothing appended`);
    });
  }
});

test('proveChangedInputReconcile: foreign or changed Pod, and identity loss during the frame, never pass', async () => {
  // changed Pod during the frame: a perfect 409 is downgraded by the final identity check
  await withWorld(async (w) => {
    await terminalMission(w, 1, 'api-e1-mismatch-a');
    w.script = () => ({ onFrame: () => w.setContainer(0, 'containerd://restarted'), replyFor: () => ({ status: 409, body: { code: 'execution-mismatch' } }) });
    const r = await proveChangedInputReconcile(w.proofInput({ missionId: mid(1), runId: runFor(mid(1)) }), w.deps());
    assert.notEqual(r.outcome, 'mismatch-observed');
    assert.equal(r.ok, false);
    assert.equal(r.code, 'identity-drift');
  });
  // foreign Pod before the frame: refusal, zero spawn
  await withWorld(async (w) => {
    await terminalMission(w, 1, 'api-e1-mismatch-a');
    const before = w.calls.length;
    w.pods()[0].metadata.ownerReferences[0].uid = FOREIGN_RS;
    const r = await proveChangedInputReconcile(w.proofInput({ missionId: mid(1), runId: runFor(mid(1)) }), w.deps());
    assert.equal(r.outcome, 'refused');
    assert.equal(w.calls.length, before);
  });
  // Pod replaced between the identity read and the pre-spawn re-read
  await withWorld(async (w) => {
    await terminalMission(w, 1, 'api-e1-mismatch-a');
    const before = w.calls.length;
    const startObs = w.observeCalls;
    w.observeHook = (n) => { if (n > startObs + 1) w.setContainer(0, 'containerd://replaced'); };
    const r = await proveChangedInputReconcile(w.proofInput({ missionId: mid(1), runId: runFor(mid(1)) }), w.deps());
    assert.equal(r.outcome, 'refused');
    assert.equal(w.calls.length, before, 'no frame sent to a changed Pod');
  });
});

test('proveChangedInputReconcile: nonterminal, unknown, unacknowledged, wrong Run, unknown mission and noncommissioned all refuse with zero spawn', async () => {
  // nonterminal (acknowledged, still running)
  await withWorld(async (w) => {
    await ackedMission(w, 1, 'api-e1-mismatch-a');
    const before = w.calls.length;
    const file = w.fileBytes();
    const r = await proveChangedInputReconcile(w.proofInput({ missionId: mid(1), runId: runFor(mid(1)) }), w.deps());
    assert.equal(r.outcome, 'refused');
    assert.equal(r.code, 'api-op-not-reconcilable');
    assert.equal(w.calls.length, before);
    assert.ok(w.fileBytes().equals(file));
  });
  // unknown (lost response) and missing ack (intent only)
  await withWorld(async (w) => {
    w.script = () => ({ stdout: '', code: 1 });
    await w.op('submit', mid(1), { input: 'api-e1-mismatch-a' });
    const before = w.calls.length;
    const r = await proveChangedInputReconcile(w.proofInput({ missionId: mid(1), runId: runFor(mid(1)) }), w.deps());
    assert.equal(r.outcome, 'refused');
    assert.equal(w.calls.length, before);
  });
  await withWorld(async (w) => {
    const real = w.deps().appendCommitted;
    await w.op('submit', mid(1), { input: 'api-e1-mismatch-a' }, { spawn: () => { throw new Error('spawn blocked'); }, appendCommitted: (h, rec, o) => (rec.type === 'intent' ? real(h, rec, o) : (() => { throw new Error('no settlement'); })()) });
    assert.deepEqual(w.types(), ['intent'], 'intent without any settlement');
    const r = await proveChangedInputReconcile(w.proofInput({ missionId: mid(1), runId: runFor(mid(1)) }), w.deps());
    assert.equal(r.outcome, 'refused');
    assert.equal(w.calls.length, 0);
  });
  // wrong Run, unknown mission, noncommissioned, malformed args
  await withWorld(async (w) => {
    await terminalMission(w, 1, 'api-e1-mismatch-a');
    const before = w.calls.length;
    assert.equal((await proveChangedInputReconcile(w.proofInput({ missionId: mid(1), runId: OTHER_RUN }), w.deps())).outcome, 'refused');
    assert.equal((await proveChangedInputReconcile(w.proofInput({ missionId: mid(8), runId: runFor(mid(8)) }), w.deps())).code, 'api-mission-unknown');
    const acquiredBefore = w.acquired.length;
    for (const authorizeProof of [() => false, () => 1, undefined]) {
      await assert.rejects(
        () => proveChangedInputReconcile(w.proofInput({ missionId: mid(1), runId: runFor(mid(1)) }), w.deps({ authorizeProof })),
        (e) => e.id === 'api-proof-unauthorized',
      );
    }
    await assert.rejects(
      () => proveChangedInputReconcile(w.proofInput({ missionId: mid(1), runId: runFor(mid(1)), candidateSha: 'f'.repeat(39) }), w.deps()),
      (e) => e.id === 'api-proof-args',
    );
    await assert.rejects(() => proveChangedInputReconcile(w.proofInput({ missionId: 'not-a-uuid', runId: runFor(mid(1)) }), w.deps()), (e) => e.id === 'api-proof-args');
    assert.equal(w.acquired.length, acquiredBefore, 'unauthorized/malformed proof takes no lock');
    assert.equal(w.calls.length, before);
  });
});

test('ordinary CLI surface never reaches the changed-input path: different input on a terminal Run refuses with zero helper/HTTP calls', async () => {
  await withWorld(async (w) => {
    await terminalMission(w, 1, 'api-e1-mismatch-a');
    const before = w.calls.length;
    const file = w.fileBytes();
    for (const input of ['api-e1-mismatch-b', 'other']) {
      const r = await w.op('reconcile', mid(1), { input });
      assert.equal(r.outcome, 'refused');
      assert.equal(r.code, 'api-input-mismatch');
      assert.equal(r.ok, false);
    }
    assert.equal((await w.op('submit', mid(1), { input: 'api-e1-mismatch-b' })).code, 'api-mission-known');
    assert.equal(w.calls.length, before, 'zero helper/HTTP calls');
    assert.ok(w.fileBytes().equals(file));
    assert.ok(w.calls.every((c) => c.frame.items.every((i) => ['submit', 'reconcile', 'get'].includes(i.verb))), 'no cancel verb ever sent');
  });
});

test('timeout attempt window is the card value; a closed child past the deadline is TERMed, not left or retried', async () => {
  assert.equal(API_ATTEMPT_MS, 25_000);
  await withWorld(async (w) => {
    // child closes only after SIGTERM: deadline -> TERM -> close -> unknown, one dispatch, no SIGKILL
    w.script = () => ({ hang: true, stdout: '' });
    const realSpawn = w.spawn;
    const r = await w.op('submit', mid(1), { input: INPUT }, {
      timeouts: { attemptMs: 15, termGraceMs: 200, settleMs: 50 },
      spawn: (cmd, args, opts) => {
        const child = realSpawn(cmd, args, opts);
        const kill = child.kill;
        child.kill = (sig) => { kill(sig); if (sig === 'SIGTERM') setImmediate(() => child.emit('close', null, 'SIGTERM')); };
        return child;
      },
    });
    assert.equal(r.outcome, 'unknown');
    assert.equal(w.calls.length, 1);
    assert.deepEqual(w.calls[0].kills, ['SIGTERM']);
    assert.deepEqual(w.types(), ['intent', 'unknown']);
    assert.equal(w.acquired[0].releases, 1, 'a settled child releases the lock');
  });
});

test('valid reply without close by the attempt deadline remains unknown; exact reconcile recovers', async () => {
  await withWorld(async (w) => {
    // Default fake output is a valid 202; withhold the close event until TERM.
    w.script = () => ({ hang: true });
    const realSpawn = w.spawn;
    const r = await w.op('submit', mid(1), { input: INPUT }, {
      timeouts: { attemptMs: 30, termGraceMs: 200, settleMs: 50 },
      spawn: (cmd, args, opts) => {
        const child = realSpawn(cmd, args, opts);
        const kill = child.kill;
        child.kill = (sig) => { kill(sig); if (sig === 'SIGTERM') setImmediate(() => child.emit('close', null, 'SIGTERM')); };
        return child;
      },
    });
    assert.equal(r.outcome, 'unknown');
    assert.equal(r.code, 'deadline');
    assert.equal(w.calls.length, 1);
    assert.deepEqual(w.calls[0].kills, ['SIGTERM']);
    assert.deepEqual(w.types(), ['intent', 'unknown']);
    assert.equal(w.acquired[0].releases, 1);
    w.script = undefined;
    const recovered = await w.op('reconcile', mid(1), { input: INPUT });
    assert.equal(recovered.ok, true);
    assert.equal(w.calls.length, 2);
    assert.equal(w.calls[1].frame.items[0].verb, 'reconcile');
    assert.equal(w.types().filter((t) => t === 'intent').length, 1);
  });
});

/** Complete raw D08 inventory for an ordinary owner: namespace present, no D08 role objects. */
function ordinaryD08Inventory(uid) {
  return (owner) => ({
    kind: 'present',
    namespace: { kind: 'Namespace', metadata: { name: owner.namespace, uid, labels: { 'offscreen.dev/slot': owner.slotId } } },
    items: [],
  });
}
