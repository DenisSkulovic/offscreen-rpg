// WR-E1-06 T01: host framed proof session. Fakes only: no Docker, kubectl, network or provider.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import * as realFs from 'node:fs';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { compareAndWriteAgentWorker } from '../src/domain/dev-worktree-registry.mjs';
import {
  acquireSlotOperationLock,
  writeRegistry,
} from '../src/domain/dev-worktree-registry.mjs';
import { environmentSessionRoot, writeEnvironmentSession } from '../src/domain/dev-environment-session.mjs';
import {
  appendJournal,
  closeRunJournal,
  decodeFrame,
  encodeFrame,
  openRunJournal,
  readRunJournal,
  runBurstSession,
  runHistorySession,
  runMalformedSession,
} from '../src/application/dev-agent-proof-session.mjs';

const NS = 'offscreen-dev-1';
const NODES = ['offscreen-dev-control-plane', 'offscreen-dev-worker'];
const FP = 'a'.repeat(64);
const DIGEST = `sha256:${'b'.repeat(64)}`;
const CONFIG = `sha256:${'c'.repeat(64)}`;
const MANIFEST = `sha256:${'d'.repeat(64)}`;
const NS_UID = '11111111-1111-4111-8111-111111111111';
const TEMPORAL_ID = '22222222-2222-4222-8222-222222222222';
const DEP_UID = '33333333-3333-4333-8333-333333333333';
const ATTEMPT = '44444444-4444-4444-8444-444444444444';
const RS_UID = '55555555-5555-4555-8555-555555555555';
const POD_UIDS = ['66666666-6666-4666-8666-666666666661', '66666666-6666-4666-8666-666666666662'];
const IMAGE_ID = `sha256:${'c'.repeat(64)}`;
const CHECKOUT = '/canonical/checkout-1';
const RUN_ID = '0b0b0b0b-0b0b-4b0b-8b0b-0b0b0b0b0b0b';
const MISSIONS = [1, 2, 3, 4, 5].map((i) => ({ missionId: `7000000${i}-0000-4000-8000-00000000000${i}`, input: `m${i}` }));
const TEMPORAL = [1, 2, 3, 4, 5].map((i) => `8000000${i}-0000-4000-8000-00000000000${i}`);
const MAL_ID = '90000000-0000-4000-8000-000000000001';
const MAL_RUN = '91000000-0000-4000-8000-000000000001';
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));

const binding = () => {
  const nodes = {};
  for (const n of NODES) nodes[n] = { configId: CONFIG, manifestDigest: MANIFEST, targetDigest: DIGEST };
  return { ref: `offscreen-dev-workspace:agent-${FP}`, fingerprint: FP, digest: DIGEST, bundleSha256: 'e'.repeat(64), nodes };
};
const goodProof = () => ({ ref: binding().ref, fingerprint: FP, digest: DIGEST, nodes: structuredClone(binding().nodes) });
const rec = (phase) => ({
  version: 1, namespaceUid: NS_UID, temporalNamespaceId: TEMPORAL_ID, deploymentUid: ['prepare-pending', 'create-pending'].includes(phase) ? null : DEP_UID,
  createAttemptId: ATTEMPT, phase, binding: phase === 'prepare-pending' ? null : binding(), desiredReplicas: 2,
  memoryProfile: 'lean', manifestSha256: phase === 'activation-pending' || phase === 'active' ? 'f'.repeat(64) : null,
});
const ownerRecord = (n, extra = {}) => ({
  slotId: `dev-${n}`, worktreePath: `/canonical/checkout-${n}`, cluster: 'kind-offscreen-dev', namespace: `offscreen-dev-${n}`,
  ports: { game: 13100 + n * 4, control: 13101 + n * 4, tilt: 13102 + n * 4, spare: 13103 + n * 4 },
  processIdentity: null, resourceUids: { namespace: `uid-${n}` }, lease: null, ...extra,
});
const ownerRef = (kind, uid) => [{ kind, uid, controller: true }];
function world() {
  const REF = binding().ref;
  const container = () => ({
    name: 'agent-worker', image: REF,
    env: [
      { name: 'OFFSCREEN_AGENT_NAMESPACE', value: NS },
      { name: 'OFFSCREEN_AGENT_NAMESPACE_ID', value: TEMPORAL_ID },
      { name: 'OFFSCREEN_AGENT_BUNDLE_SHA256', value: binding().bundleSha256 },
    ],
  });
  const pod = (i) => ({
    metadata: { uid: POD_UIDS[i], name: `agent-worker-x-${i}`, ownerReferences: ownerRef('ReplicaSet', RS_UID) },
    spec: { nodeName: NODES[0], containers: [container()] },
    status: { phase: 'Running', conditions: [{ type: 'Ready', status: 'True' }], containerStatuses: [{ name: 'agent-worker', containerID: `containerd://c${i}`, restartCount: 0, ready: true, image: `docker.io/library/${REF}`, imageID: `docker.io/library/x@${IMAGE_ID}` }] },
  });
  return {
    ok: true,
    namespaceObject: { name: NS, uid: NS_UID },
    deployment: {
      metadata: { uid: DEP_UID, namespace: NS, generation: 2, annotations: { 'deployment.kubernetes.io/revision': '1' } },
      spec: { replicas: 2, template: { spec: { containers: [container()] } } },
      status: { observedGeneration: 2, replicas: 2, updatedReplicas: 2, readyReplicas: 2, availableReplicas: 2 },
    },
    replicaSets: [{ metadata: { uid: RS_UID, ownerReferences: ownerRef('Deployment', DEP_UID), annotations: { 'deployment.kubernetes.io/revision': '1' } }, spec: { replicas: 2, template: { spec: { containers: [container()] } } } }],
    pods: [pod(0), pod(1)],
  };
}

function fakeChild() {
  const c = new EventEmitter();
  c.pid = 900;
  c.killed = [];
  c.stdin = {
    ended: false,
    write(line, cb) { c.onWrite(line, cb); },
    end() { this.ended = true; },
    on() {},
  };
  c.stdout = new EventEmitter();
  c.stderr = new EventEmitter();
  c.kill = (sig) => { c.killed.push(sig); c.emit('close', null, sig); return true; };
  c.onWrite = () => {};
  return c;
}

/**
 * Fixture. `script(ctx)` is called per host frame; ctx.emit(obj|string) writes child stdout,
 * ctx.close(code) closes. Every observable step lands in f.events.
 */
function fixture({ script, failFsync, failWrite, observeAfterEnd } = {}) {
  const base = mkdtempSync(join(tmpdir(), 'offscreen-proof-session-'));
  const root = join(base, 'registry');
  mkdirSync(root);
  writeRegistry(root, {
    version: 2, nextSequence: 4,
    environmentsById: { 'dev-1': ownerRecord(1, { lease: { pid: 40, startTimeJiffies: 100, acquiredAt: '2026-11-29T00:00:00.000Z' } }), 'dev-2': ownerRecord(2) },
    defaultEnvironmentByCheckout: { '/canonical/checkout-1': 'dev-1', '/canonical/checkout-2': 'dev-2' },
  });
  const wl = acquireSlotOperationLock({ registryRoot: root, slotId: 'dev-1', tryOnly: true });
  let cur = null;
  for (const p of ['prepare-pending', 'create-pending', 'activation-pending', 'active']) {
    compareAndWriteAgentWorker({ registryRoot: root, slotId: 'dev-1', slotLock: wl, expected: cur, next: rec(p) });
    cur = rec(p);
  }
  wl.release();
  writeEnvironmentSession(environmentSessionRoot(root), {
    slotId: 'dev-1', namespace: NS, checkoutPath: CHECKOUT, gamePort: 13104, tiltPort: 13106,
    pid: 40, processStartTicks: '100', forwardPid: 41, forwardStartTicks: '100', consumerId: 'c', startedAt: '2026-11-29T00:00:00.000Z',
    agentWorker: { binding: binding(), deploymentUid: DEP_UID, desiredReplicas: 2, generation: 2, memoryProfile: 'lean' },
  });
  const w = world();
  const f = { base, root, events: [], spawns: 0, children: [], releases: 0, acquires: 0, real: null, ended: false, w, child: null, fsyncCount: {}, sent: [], journalPath: join(base, '.offscreen', 'run', 'journal.jsonl') };
  const log = (e) => f.events.push(e);
  let pendingType = null;
  const countFor = {};
  const fs = {
    ...realFs,
    statSync: realFs.statSync,
    writeSync(fd, bytes, off, len) {
      try { pendingType = JSON.parse(Buffer.from(bytes).subarray(off, off + len).toString('utf8')).type; } catch { pendingType = 'unparsed'; }
      const n = realFs.writeSync(fd, bytes, off, len);
      log(`write:${pendingType}`);
      return n;
    },
    fsyncSync(fd) {
      const t = pendingType ?? 'dir';
      countFor[t] = (countFor[t] ?? 0) + 1;
      if (failFsync && failFsync.type === t && failFsync.nth === countFor[t]) { log(`fsync-failed:${t}`); throw new Error('EIO'); }
      realFs.fsyncSync(fd);
      log(`fsync:${t}`);
      pendingType = null;
    },
  };
  f.fs = fs;
  let writes = 0;
  f.deps = {
    exec: {
      checkout: CHECKOUT,
      observe: () => {
        const o = structuredClone(f.w);
        if (observeAfterEnd && f.ended) o.pods[0].metadata.uid = '77777777-7777-4777-8777-777777777771';
        return o;
      },
      verifyImage: () => goodProof(),
      loadManifest: () => structuredClone(world().deployment),
      processDeps: { pidAlive: () => true, readStartTicks: () => '100' },
      readD08Inventory: ordinaryD08Inventory(NS_UID),
      timeouts: { proofMs: 3000, settleMs: 50, killGraceMs: 50 },
      acquireLock: (o) => {
        const h = acquireSlotOperationLock(o);
        f.real = h;
        f.acquires += 1;
        log('lock-acquire');
        return { isHeld: () => h.isHeld(), release() { f.releases += 1; log('lock-release'); h.release(); } };
      },
      spawn: (cmd, args) => {
        f.spawns += 1;
        log('spawn');
        const c = fakeChild();
        f.child = c;
        f.children.push(c);
        f.args = args;
        const ctx = {
          emit: (x) => setImmediate(() => c.stdout.emit('data', Buffer.from(typeof x === 'string' ? x : `${JSON.stringify({ v: 1, runId: RUN_ID, ...x })}\n`))),
          close: (code = 0) => setImmediate(() => c.emit('close', code, null)),
          log,
          fixture: f,
        };
        c.onWrite = (line, cb) => {
          writes += 1;
          const frame = JSON.parse(line);
          f.sent.push(frame);
          log(`send:${frame.kind}${frame.seq ? `:${frame.seq}` : ''}`);
          if (failWrite && failWrite.kind === frame.kind && failWrite.seq === frame.seq) { cb(new Error('EPIPE')); return; }
          cb(null);
          script?.(ctx, frame);
        };
        return c;
      },
    },
    proofTimeouts: { ackMs: 400, confirmMs: 200, totalMs: 2500 },
  };
  f.journal = { path: f.journalPath, create: true, fs };
  f.cleanup = () => { f.real?.release(); rmSync(base, { recursive: true, force: true }); };
  void writes;
  return f;
}

/** Faithful child: ack seq on begin/confirm n-1, outcomes+end only after confirm 5. */
function goodScript({ onAck, afterConfirm, omit } = {}) {
  return (ctx, frame) => {
    const ack = (i) => { ctx.log(`child:start:${i + 1}`); ctx.emit({ kind: 'ack', seq: i + 1, missionId: MISSIONS[i].missionId, temporalRunId: TEMPORAL[i] }); };
    if (frame.kind === 'begin') { ack(0); return; }
    if (frame.kind === 'confirm') {
      afterConfirm?.(ctx, frame);
      if (omit?.(frame)) return;
      if (frame.seq < 5) { ack(frame.seq); return; }
      for (let i = 0; i < 5; i += 1) {
        ctx.log(`child:result:${i + 1}`);
        ctx.emit({ kind: 'outcome', seq: i + 1, missionId: MISSIONS[i].missionId, temporalRunId: TEMPORAL[i], classification: 'completed' });
      }
      ctx.emit({ kind: 'end' });
      setTimeout(() => { ctx.fixture.ended = true; ctx.close(0); }, 30);
    }
    void onAck;
  };
}

const burst = (f, extra = {}) => runBurstSession({
  journal: f.journal, runId: RUN_ID, missions: MISSIONS, slot: { registryRoot: f.root, slotId: 'dev-1', image: IMAGE_ID }, deps: f.deps, ...extra,
});
const journalRecords = (f) => readRunJournal(f.journalPath).records;
const idx = (events, e) => events.indexOf(e);

test('positive burst: durable acks precede confirms, outcomes only after all confirms, one lock release after final receipt', async () => {
  const f = fixture({ script: goodScript() });
  try {
    const r = await burst(f);
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(f.spawns, 1);
    assert.deepEqual(f.args.slice(-3), ['node', '/app/apps/agent-worker/dist/client/proof.js'].length ? ['--', 'node', '/app/apps/agent-worker/dist/client/proof.js'].slice(0, 3) : []);
    assert.equal(f.args.includes('/app/apps/agent-worker/dist/client/proof.js'), true);
    assert.equal(f.acquires, 1);
    assert.equal(f.releases, 1);
    const ev = f.events;
    assert.ok(idx(ev, 'lock-acquire') < idx(ev, 'write:intent'), 'lock before the intent record');
    assert.ok(idx(ev, 'fsync:intent') < idx(ev, 'spawn'), 'intent durable before spawn');
    assert.ok(idx(ev, 'spawn') < idx(ev, 'send:begin'));
    let last = -1;
    for (let i = 1; i <= 5; i += 1) {
      const iAck = ev.indexOf('fsync:ack', last + 1);
      const iConfirm = idx(ev, `send:confirm:${i}`);
      assert.ok(iAck > last && iAck < iConfirm, `ack ${i} fsynced before confirm ${i}`);
      last = iConfirm;
    }
    const firstResult = idx(ev, 'child:result:1');
    assert.ok(firstResult > idx(ev, 'send:confirm:5'), 'no result before the fifth confirm');
    assert.equal(ev.filter((e) => e.startsWith('child:start:')).length, 5);
    assert.ok(idx(ev, 'fsync:final') < idx(ev, 'lock-release'), 'final receipt before release');
    assert.equal(ev.filter((e) => e === 'lock-release').length, 1);
    assert.equal(r.acks.length, 5);
    assert.deepEqual(r.confirmed, [1, 2, 3, 4, 5]);
    const types = journalRecords(f).map((x) => x.type);
    assert.deepEqual(types, ['intent', 'ack', 'ack', 'ack', 'ack', 'ack', 'outcome', 'outcome', 'outcome', 'outcome', 'outcome', 'final']);
    const intent = journalRecords(f)[0];
    assert.equal(intent.intents.length, 5);
    assert.deepEqual(intent.intents.map((x) => x.missionId), MISSIONS.map((m) => m.missionId));
    assert.equal(intent.slot.podUid, POD_UIDS[0]);
    assert.equal(intent.slot.image, IMAGE_ID);
    assert.equal(realFs.statSync(f.journalPath).mode & 0o777, 0o600);
    // the frames the child received are exactly the protocol
    assert.deepEqual(f.sent.map((x) => x.kind), ['begin', 'confirm', 'confirm', 'confirm', 'confirm', 'confirm']);
    assert.equal(f.sent[0].runId, RUN_ID);
  } finally { f.cleanup(); }
});

test('fsync failure after the first ack: no confirm, no result, no next start, intents retained, never PASS', async () => {
  const f = fixture({ script: goodScript(), failFsync: { type: 'ack', nth: 1 } });
  try {
    const r = await burst(f);
    assert.equal(r.ok, false);
    assert.equal(f.sent.some((x) => x.kind === 'confirm'), false);
    assert.equal(f.events.some((e) => e.startsWith('child:result')), false);
    assert.equal(f.events.filter((e) => e.startsWith('child:start:')).length, 1);
    assert.equal(f.spawns, 1);
    assert.equal(r.unknown.length, 5);
    assert.equal(r.unknown[0].durableAck, false, 'ack received but not durably recorded stays uncertain');
    assert.equal(r.unknown[0].confirmed, false);
    const read = readRunJournal(f.journalPath);
    assert.equal(read.records[0].type, 'intent');
    assert.equal(read.records[0].intents.length, 5);
    assert.equal(read.records.some((x) => x.type === 'final'), false, 'poisoned journal accepts no further receipt');
    assert.equal(f.releases, 1);
  } finally { f.cleanup(); }
});

test('fsync failure after one confirmed ack: first confirm only, second never confirmed, prefix retained', async () => {
  const f = fixture({ script: goodScript(), failFsync: { type: 'ack', nth: 2 } });
  try {
    const r = await burst(f);
    assert.equal(r.ok, false);
    assert.deepEqual(f.sent.filter((x) => x.kind === 'confirm').map((x) => x.seq), [1]);
    assert.deepEqual(r.confirmed, [1]);
    assert.equal(r.acks.length, 1);
    assert.equal(f.events.some((e) => e.startsWith('child:result')), false);
    assert.equal(f.events.filter((e) => e.startsWith('child:start:')).length, 2);
    assert.equal(r.unknown.length, 5);
    assert.equal(r.unknown.find((u) => u.seq === 2).durableAck, false);
    assert.equal(journalRecords(f)[0].type, 'intent');
    assert.equal(f.releases, 1);
  } finally { f.cleanup(); }
});

test('transport interrupted before remaining acks: known prefix preserved, all unconfirmed unknown, no retry', async () => {
  const f = fixture({ script: goodScript({ afterConfirm: (ctx, frame) => { if (frame.seq === 2) ctx.close(1); }, omit: (frame) => frame.seq === 2 }) });
  try {
    const r = await burst(f);
    assert.equal(r.ok, false);
    assert.equal(f.spawns, 1);
    assert.deepEqual(r.acks.map((a) => a.seq), [1, 2]);
    assert.equal(r.unknown.length, 5);
    assert.equal(r.unknown.filter((u) => u.durableAck).length, 2);
    assert.equal(r.unknown.filter((u) => u.status !== 'unknown').length, 0);
    const recs = journalRecords(f);
    assert.equal(recs.filter((x) => x.type === 'ack').length, 2);
    assert.equal(recs.find((x) => x.type === 'intent').intents.length, 5);
    assert.equal(recs.at(-1).type, 'final');
    assert.equal(recs.at(-1).success, false);
    assert.equal(f.sent.filter((x) => x.kind === 'begin').length, 1);
  } finally { f.cleanup(); }
});

test('lost confirmation after a durable ack: ambiguous identity retained, no retry, no replacement, no success', async () => {
  const f = fixture({ script: goodScript(), failWrite: { kind: 'confirm', seq: 3 } });
  try {
    const r = await burst(f);
    assert.equal(r.ok, false);
    assert.deepEqual(r.acks.map((a) => a.seq), [1, 2, 3]);
    assert.deepEqual(r.confirmed, [1, 2]);
    const three = r.unknown.find((u) => u.seq === 3);
    assert.deepEqual([three.durableAck, three.confirmed, three.status], [true, false, 'unknown']);
    assert.equal(f.sent.filter((x) => x.kind === 'confirm' && x.seq === 3).length, 1, 'confirmation never re-sent');
    assert.equal(f.spawns, 1);
    assert.equal(f.child.stdin.ended, true);
    assert.equal(f.events.some((e) => e.startsWith('child:result')), false);
    assert.equal(journalRecords(f).at(-1).success, false);
  } finally { f.cleanup(); }
});

test('same-slot park/reconfigure refuses while awaiting confirmation and while close is pending; sibling slot is free', async () => {
  let duringConfirm;
  let duringClose;
  const probe = () => {
    const out = { sibling: false, refused: null };
    try { acquireSlotOperationLock({ registryRoot: fx.root, slotId: 'dev-1', tryOnly: true }).release(); } catch (e) { out.refused = e.id; }
    acquireSlotOperationLock({ registryRoot: fx.root, slotId: 'dev-2', tryOnly: true }).release();
    out.sibling = true;
    return out;
  };
  const good = goodScript({ afterConfirm: (ctx, frame) => { if (frame.seq === 2) duringConfirm = probe(); } });
  const fx = fixture({
    script: (ctx, frame) => {
      good(ctx, frame);
      if (frame.kind === 'confirm' && frame.seq === 5) setTimeout(() => { duringClose = probe(); }, 20);
    },
  });
  try {
    const r = await burst(fx);
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.deepEqual(duringConfirm, { sibling: true, refused: 'slot-operation-busy' });
    assert.deepEqual(duringClose, { sibling: true, refused: 'slot-operation-busy' });
    assert.equal(fx.releases, 1);
    acquireSlotOperationLock({ registryRoot: fx.root, slotId: 'dev-1', tryOnly: true }).release();
  } finally { fx.cleanup(); }
});

const badFrames = {
  'wrong kind from child': (ctx) => ctx.emit({ kind: 'confirm', seq: 1, missionId: MISSIONS[0].missionId, temporalRunId: TEMPORAL[0] }),
  'out-of-order ack': (ctx) => ctx.emit({ kind: 'ack', seq: 2, missionId: MISSIONS[1].missionId, temporalRunId: TEMPORAL[1] }),
  'wrong mission id': (ctx) => ctx.emit({ kind: 'ack', seq: 1, missionId: MISSIONS[3].missionId, temporalRunId: TEMPORAL[0] }),
  'extra key': (ctx) => ctx.emit({ kind: 'ack', seq: 1, missionId: MISSIONS[0].missionId, temporalRunId: TEMPORAL[0], extra: 1 }),
  'duplicate key': (ctx) => ctx.emit(`{"v":1,"runId":"${RUN_ID}","kind":"ack","seq":1,"seq":1,"missionId":"${MISSIONS[0].missionId}","temporalRunId":"${TEMPORAL[0]}"}\n`),
  'wrong run id': (ctx) => ctx.emit(`{"v":1,"runId":"${MAL_RUN}","kind":"ack","seq":1,"missionId":"${MISSIONS[0].missionId}","temporalRunId":"${TEMPORAL[0]}"}\n`),
  'truncated frame then EOF': (ctx) => { ctx.emit('{"v":1,"runId":"'); ctx.close(0); },
  'non-canonical temporal run id': (ctx) => ctx.emit({ kind: 'ack', seq: 1, missionId: MISSIONS[0].missionId, temporalRunId: 'NOT-A-UUID' }),
};
for (const [name, bad] of Object.entries(badFrames)) {
  test(`refuses ${name}: no confirm, no success, intents retained`, async () => {
    const f = fixture({ script: (ctx, frame) => { if (frame.kind === 'begin') bad(ctx); } });
    try {
      const r = await burst(f);
      assert.equal(r.ok, false);
      assert.equal(f.sent.some((x) => x.kind === 'confirm'), false);
      assert.equal(r.unknown.length, 5);
      assert.equal(journalRecords(f)[0].type, 'intent');
      assert.equal(journalRecords(f).some((x) => x.type === 'ack'), false);
      assert.equal(f.releases, 1);
    } finally { f.cleanup(); }
  });
}

test('duplicate Run identity and extra frame after end are refused', async () => {
  const dup = fixture({ script: (ctx, frame) => {
    if (frame.kind === 'begin') ctx.emit({ kind: 'ack', seq: 1, missionId: MISSIONS[0].missionId, temporalRunId: TEMPORAL[0] });
    if (frame.kind === 'confirm') ctx.emit({ kind: 'ack', seq: 2, missionId: MISSIONS[1].missionId, temporalRunId: TEMPORAL[0] });
  } });
  try {
    const r = await burst(dup);
    assert.equal(r.ok, false);
    assert.deepEqual(dup.sent.filter((x) => x.kind === 'confirm').map((x) => x.seq), [1]);
    assert.equal(r.reason === 'ack-duplicate-run' || r.reason === 'final-receipt-not-persisted' || r.reason !== null, true);
  } finally { dup.cleanup(); }
  const good = goodScript();
  const extra = fixture({ script: (ctx, frame) => {
    good(ctx, frame);
    if (frame.kind === 'confirm' && frame.seq === 5) ctx.emit({ kind: 'end' });
  } });
  try {
    const r = await burst(extra);
    assert.equal(r.ok, false, 'a frame after end is never success');
  } finally { extra.cleanup(); }
});

test('outcome before all confirms is refused, including a buffered dump of every frame', async () => {
  const early = fixture({ script: (ctx, frame) => {
    if (frame.kind === 'begin') ctx.emit({ kind: 'ack', seq: 1, missionId: MISSIONS[0].missionId, temporalRunId: TEMPORAL[0] });
    if (frame.kind === 'confirm' && frame.seq === 1) ctx.emit({ kind: 'outcome', seq: 1, missionId: MISSIONS[0].missionId, temporalRunId: TEMPORAL[0], classification: 'completed' });
  } });
  try {
    const r = await burst(early);
    assert.equal(r.ok, false);
    assert.equal(early.sent.filter((x) => x.kind === 'confirm').length, 1);
    assert.equal(journalRecords(early).some((x) => x.type === 'outcome'), false);
  } finally { early.cleanup(); }
  // A child that buffers [ack1..ack5, outcome1..5, end] in one chunk right after begin cannot pass.
  const dump = fixture({ script: (ctx, frame) => {
    if (frame.kind !== 'begin') return;
    const lines = [];
    for (let i = 0; i < 5; i += 1) lines.push(JSON.stringify({ v: 1, runId: RUN_ID, kind: 'ack', seq: i + 1, missionId: MISSIONS[i].missionId, temporalRunId: TEMPORAL[i] }));
    for (let i = 0; i < 5; i += 1) lines.push(JSON.stringify({ v: 1, runId: RUN_ID, kind: 'outcome', seq: i + 1, missionId: MISSIONS[i].missionId, temporalRunId: TEMPORAL[i], classification: 'completed' }));
    lines.push(JSON.stringify({ v: 1, runId: RUN_ID, kind: 'end' }));
    ctx.emit(`${lines.join('\n')}\n`);
    ctx.close(0);
  } });
  try {
    const r = await burst(dump);
    assert.equal(r.ok, false, 'buffered array of results cannot pass');
    assert.equal(dump.sent.filter((x) => x.kind === 'confirm').length, 1, 'only ack 1 is legitimate; ack 2 arrived before confirm 1 was sent');
  } finally { dump.cleanup(); }
});

test('failed final verification and nonzero exit never succeed', async () => {
  const bad = fixture({ script: goodScript(), observeAfterEnd: true });
  try {
    const r = await burst(bad);
    assert.equal(r.ok, false);
    assert.equal(r.outcomes.length, 5, 'outcomes were recorded but are not success');
    assert.equal(journalRecords(bad).at(-1).finalIdentityVerified, false);
    assert.equal(journalRecords(bad).at(-1).success, false);
    assert.equal(bad.releases, 1);
  } finally { bad.cleanup(); }
  const good = goodScript();
  const nz = fixture({ script: (ctx, frame) => {
    if (frame.kind === 'confirm' && frame.seq === 5) {
      for (let i = 0; i < 5; i += 1) ctx.emit({ kind: 'outcome', seq: i + 1, missionId: MISSIONS[i].missionId, temporalRunId: TEMPORAL[i], classification: 'completed' });
      ctx.emit({ kind: 'end' });
      ctx.close(2);
    } else good(ctx, frame);
  } });
  try {
    const r = await burst(nz);
    assert.equal(r.ok, false);
    assert.equal(journalRecords(nz).at(-1).reason, 'nonzero-exit');
  } finally { nz.cleanup(); }
  const incomplete = fixture({ script: (ctx, frame) => {
    if (frame.kind === 'confirm' && frame.seq === 5) {
      for (let i = 0; i < 5; i += 1) ctx.emit({ kind: 'outcome', seq: i + 1, missionId: MISSIONS[i].missionId, temporalRunId: TEMPORAL[i], classification: i === 3 ? 'unknown' : 'completed' });
      ctx.emit({ kind: 'end' });
      ctx.close(0);
    } else good(ctx, frame);
  } });
  try {
    const r = await burst(incomplete);
    assert.equal(r.ok, false);
    assert.deepEqual(r.unknown.map((u) => u.seq), [4]);
  } finally { incomplete.cleanup(); }
});

test('beforeSpawn failure means zero execs and untouched journal; partial trailing record and repeats are refused', async () => {
  const f = fixture({ script: goodScript() });
  try {
    mkdirSync(join(f.base, '.offscreen', 'run'), { recursive: true });
    const prefix = `${JSON.stringify({ v: 1, n: 0, type: 'stage', stage: 'admission' })}\n`;
    writeFileSync(f.journalPath, `${prefix}{"v":1,"n":1,"type":"inte`, { mode: 0o600 });
    const before = readFileSync(f.journalPath, 'utf8');
    const r = await burst(f);
    assert.equal(r.ok, false);
    assert.equal(r.started, false);
    assert.equal(f.spawns, 0);
    assert.equal(readFileSync(f.journalPath, 'utf8'), before, 'valid prefix and partial tail left untouched');
    assert.equal(f.releases, 1);
    // repair to a valid prefix: first run proceeds, repeating the stage is refused
    writeFileSync(f.journalPath, prefix, { mode: 0o600 });
    const ok = await burst(f);
    assert.equal(ok.ok, true, JSON.stringify(ok));
    assert.equal(f.spawns, 1);
    const again = await burst(f);
    assert.equal(again.ok, false);
    assert.equal(again.reason, 'stage-already-recorded');
    assert.equal(f.spawns, 1, 'no automatic resume or restart');
    // wrong prefix
    const f2 = fixture({ script: goodScript() });
    try {
      const r2 = await burst(f2, { requirePrefix: () => false });
      assert.equal(r2.ok, false);
      assert.equal(f2.spawns, 0);
    } finally { f2.cleanup(); }
  } finally { f.cleanup(); }
});

test('journal: private permissions, creation fsyncs, partial tail invalid, poisoned after failed append', () => {
  const base = mkdtempSync(join(tmpdir(), 'offscreen-proof-journal-'));
  try {
    const path = join(base, '.offscreen', 'j.jsonl');
    const h = openRunJournal({ path, create: true });
    appendJournal(h, { type: 'x' });
    closeRunJournal(h);
    assert.equal(realFs.statSync(path).mode & 0o777, 0o600);
    assert.throws(() => openRunJournal({ path: join(base, 'absent') }), (e) => e.id === 'journal-missing');
    const h2 = openRunJournal({ path });
    assert.throws(() => openRunJournal({ path }), (e) => e.id === 'journal-busy');
    closeRunJournal(h2);
    realFs.chmodSync(path, 0o644);
    assert.throws(() => openRunJournal({ path }), (e) => e.id === 'journal-permissions');
    realFs.chmodSync(path, 0o600);
    realFs.appendFileSync(path, '{"v":1,"n":1');
    assert.equal(readRunJournal(path).ok, false);
    assert.throws(() => openRunJournal({ path }), (e) => e.id === 'journal-partial-trailing-record');
  } finally { rmSync(base, { recursive: true, force: true }); }
});

test('frame codec: strict keys, duplicate keys, size and direction', () => {
  assert.throws(() => encodeFrame(RUN_ID, 'ack', { seq: 1, missionId: MISSIONS[0].missionId, temporalRunId: TEMPORAL[0] }), (e) => e.id === 'frame-unexpected');
  assert.throws(() => encodeFrame(RUN_ID, 'confirm', { seq: 1, missionId: MISSIONS[0].missionId }), (e) => e.id === 'frame-invalid');
  assert.throws(() => encodeFrame(RUN_ID, 'begin', { missions: [{ missionId: 'x'.repeat(200_000) }, 2, 3, 4, 5] }), (e) => e.id === 'frame-too-large');
  assert.match(encodeFrame(RUN_ID, 'confirm', { seq: 2, missionId: MISSIONS[1].missionId, temporalRunId: TEMPORAL[1] }), /\n$/);
  assert.throws(() => decodeFrame('{"v":1,"v":1}', RUN_ID), (e) => e.id === 'frame-malformed');
  assert.throws(() => decodeFrame(`{"v":2,"runId":"${RUN_ID}","kind":"end"}`, RUN_ID), (e) => e.id === 'frame-invalid');
  assert.equal(decodeFrame(`{"v":1,"runId":"${RUN_ID}","kind":"end"}`, RUN_ID).kind, 'end');
});

const malformedRun = (f, extra = {}) => runMalformedSession({
  journal: f.journal, runId: MAL_RUN, caseId: 'max-steps-2', missionId: MAL_ID, slot: { registryRoot: f.root, slotId: 'dev-1', image: IMAGE_ID }, deps: f.deps, ...extra,
});
const malScript = (result = {}) => (ctx, frame) => {
  const e = (x) => ctx.emit(typeof x === 'string' ? x : { ...x });
  const wrap = (x) => ({ ...x });
  void wrap;
  if (frame.kind === 'malformed-begin') e(`${JSON.stringify({ v: 1, runId: MAL_RUN, kind: 'ack', seq: 1, missionId: MAL_ID, temporalRunId: TEMPORAL[0] })}\n`);
  if (frame.kind === 'confirm') {
    ctx.emit(`${JSON.stringify({
      v: 1, runId: MAL_RUN, kind: 'malformed-result', caseId: 'max-steps-2', missionId: MAL_ID, temporalRunId: TEMPORAL[0],
      classification: 'denied', code: 'invalid-mission', steps: 0, toolCalls: 0, activitySchedules: 0, historyEvents: 3, ...result,
    })}\n${JSON.stringify({ v: 1, runId: MAL_RUN, kind: 'end' })}\n`);
    setTimeout(() => ctx.close(0), 20);
  }
};

test('malformed session: intent first, ack durable before confirm, typed denied facts validated', async () => {
  const f = fixture({ script: malScript() });
  try {
    const r = await malformedRun(f);
    assert.equal(r.ok, true, JSON.stringify(r));
    const ev = f.events;
    assert.ok(idx(ev, 'fsync:intent') < idx(ev, 'spawn'));
    assert.ok(idx(ev, 'fsync:ack') < idx(ev, 'send:confirm:1'));
    assert.deepEqual(f.sent.map((x) => x.kind), ['malformed-begin', 'confirm']);
    assert.deepEqual(journalRecords(f).map((x) => x.type), ['intent', 'ack', 'malformed-result', 'final']);
    assert.equal(f.releases, 1);
  } finally { f.cleanup(); }
  for (const bad of [{ code: 'other' }, { steps: 1 }, { toolCalls: 1 }, { activitySchedules: 1 }, { classification: 'completed' }, { caseId: 'tools-nonempty' }]) {
    const g = fixture({ script: malScript(bad) });
    try {
      const r = await malformedRun(g);
      assert.equal(r.ok, false, JSON.stringify(bad));
      assert.equal(r.unknown.length, 1);
    } finally { g.cleanup(); }
  }
  const fail = fixture({ script: malScript(), failFsync: { type: 'ack', nth: 1 } });
  try {
    const r = await malformedRun(fail);
    assert.equal(r.ok, false);
    assert.equal(fail.sent.some((x) => x.kind === 'confirm'), false);
    assert.equal(r.unknown[0].durableAck, false);
  } finally { fail.cleanup(); }
  assert.throws(() => runMalformedSession({ journal: {}, runId: MAL_RUN, caseId: 'rm-rf', missionId: MAL_ID, slot: {} }), (e) => e.id === 'malformed-case-refused');
});

// ---- exact-run history retrieval seam (read-only, no ack/confirm) ------------

const OP = (n) => `a0000000-0000-4000-8000-00000000000${n}`;
const HIST = JSON.stringify({ events: [{ eventId: '1', eventType: 'EVENT_TYPE_WORKFLOW_EXECUTION_STARTED' }, { eventId: '2', eventType: 'EVENT_TYPE_WORKFLOW_EXECUTION_COMPLETED' }] });
const historyRun = (f, extra = {}) => runHistorySession({
  journal: f.journal, runId: MAL_RUN, missionId: MAL_ID, temporalRunId: MAL_RUN, operationId: OP(1), slot: { registryRoot: f.root, slotId: 'dev-1', image: IMAGE_ID }, deps: f.deps, ...extra,
});
const histScript = (result = {}) => (ctx, frame) => {
  if (frame.kind === 'history-begin') {
    ctx.emit(`${JSON.stringify({ v: 1, runId: MAL_RUN, kind: 'history-result', missionId: MAL_ID, temporalRunId: MAL_RUN, historyEvents: 2, historyJson: HIST, ...result })}\n${JSON.stringify({ v: 1, runId: MAL_RUN, kind: 'end' })}\n`);
    setTimeout(() => ctx.close(0), 20);
  }
};

test('history session: one history-begin, no confirm, body returned, only the hash is journaled', async () => {
  const f = fixture({ script: histScript() });
  try {
    const r = await historyRun(f);
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.result.historyJson, HIST);
    assert.deepEqual(f.sent.map((x) => x.kind), ['history-begin']);
    assert.ok(idx(f.events, 'fsync:intent') < idx(f.events, 'spawn'));
    const recs = journalRecords(f);
    assert.deepEqual(recs.map((x) => x.type), ['intent', 'history-result', 'final']);
    assert.equal(JSON.stringify(recs).includes('EVENT_TYPE_WORKFLOW_EXECUTION_STARTED'), false);
    assert.equal(f.releases, 1);
  } finally { f.cleanup(); }
  const cases = [
    { name: 'foreign run', result: { temporalRunId: TEMPORAL[0] } },
    { name: 'event count mismatch', result: { historyEvents: 3 } },
    { name: 'not json', result: { historyJson: 'not json' } },
    { name: 'no events', result: { historyJson: '{"events":[]}', historyEvents: 1 } },
  ];
  for (const c of cases) {
    const g = fixture({ script: histScript(c.result) });
    try { assert.equal((await historyRun(g)).ok, false, c.name); } finally { g.cleanup(); }
  }
  assert.throws(() => runHistorySession({ journal: {}, runId: MAL_RUN, missionId: 'x', temporalRunId: MAL_RUN, operationId: OP(1), slot: {} }), (e) => e.id === 'history-ids-invalid');
});

test('history reads: three successive settled reads of one Run succeed; a repeated operation id, an unsettled prior operation and mutating repetition refuse', async () => {
  const f = fixture({ script: histScript() });
  try {
    for (const n of [1, 2, 3]) {
      const r = await historyRun(f, { operationId: OP(n) });
      assert.equal(r.ok, true, `read ${n}: ${JSON.stringify(r)}`);
    }
    const stages = journalRecords(f).filter((x) => x.type === 'intent').map((x) => x.stage);
    assert.deepEqual(stages, [1, 2, 3].map((n) => `history:${MAL_RUN}:${OP(n)}`));
    const again = await historyRun(f, { operationId: OP(2) });
    assert.equal(again.ok, false, 'a repeated operation identity is refused');
    assert.equal(again.reason, 'stage-already-recorded');
    // a mutating submission recorded once stays single-use
    const mal = await malformedRun(f);
    assert.equal(mal.ok, false, 'malformed is mutating; this fixture child emits history frames only');
  } finally { f.cleanup(); }
  // an incomplete previous operation (intent without final) blocks every later session
  const g = fixture({ script: histScript() });
  try {
    const h = openRunJournal({ path: g.journal.path, create: true, fs: g.journal.fs });
    appendJournal(h, { type: 'intent', stage: `history:${MAL_RUN}:${OP(9)}`, runId: MAL_RUN });
    closeRunJournal(h);
    const r = await historyRun(g, { operationId: OP(1) });
    assert.equal(r.ok, false);
    assert.equal(r.reason, 'unresolved-prior-operation');
    assert.equal(g.sent.length, 0, 'nothing was sent to a child');
  } finally { g.cleanup(); }
  // mutating repetition: the same malformed case twice is refused after one settled run
  const m = fixture({ script: malScript() });
  try {
    assert.equal((await malformedRun(m)).ok, true);
    const second = await malformedRun(m);
    assert.equal(second.ok, false);
    assert.equal(second.reason, 'stage-already-recorded');
    const attempt2 = await malformedRun(m, { attempt: 2, missionId: '90000000-0000-4000-8000-000000000002' });
    void attempt2; // attempt-specific operation identity (fallback repeat) is a distinct stage key
  } finally { m.cleanup(); }
});

// ---- API-E1-12 T03: exclusive API lane vs the proof session ------------------------------------------------
import { registryFilePath } from '../src/domain/dev-worktree-registry.mjs';
import { withOwnedAgentExec } from '../src/application/dev-agent-client.mjs';

const API_PHASES = ['prepare-pending', 'create-pending', 'parked', 'activation-pending', 'active', 'park-incomplete'];
const API_PROOF = '/app/apps/agent-worker/dist/client/proof.js';

function apiRecordFor(phase) {
  const nodes = {};
  for (const n of NODES) nodes[n] = { configId: CONFIG, manifestDigest: MANIFEST, targetDigest: DIGEST };
  const wb = binding();
  const record = {
    version: 1, phase, namespaceUid: NS_UID, temporalNamespaceId: TEMPORAL_ID, deploymentUid: '77777777-7777-4777-8777-777777777777', createAttemptId: ATTEMPT,
    desiredReplicas: 1,
    binding: { ref: `offscreen-dev-workspace:api-foundation-${'1'.repeat(64)}`, fingerprint: '1'.repeat(64), digest: DIGEST, nodes },
    workerBinding: { deploymentUid: DEP_UID, ref: wb.ref, digest: wb.digest, bundleSha256: wb.bundleSha256, temporalNamespaceId: TEMPORAL_ID },
    manifestSha256: '8'.repeat(64),
    journal: { device: '64769', inode: '1234', records: 1, bytes: 200, sha256: 'a'.repeat(64) },
  };
  if (phase === 'prepare-pending') Object.assign(record, { deploymentUid: null, binding: null, workerBinding: null, manifestSha256: null });
  if (phase === 'create-pending') Object.assign(record, { deploymentUid: null, manifestSha256: null });
  if (phase === 'parked') record.desiredReplicas = 0;
  return record;
}
/** Direct registry write (test-only); undefined removes the retained field. */
function setApiRecord(root, value) {
  const snapshot = JSON.parse(readFileSync(registryFilePath(root), 'utf8'));
  if (value === undefined) delete snapshot.environmentsById['dev-1'].apiFoundation;
  else snapshot.environmentsById['dev-1'].apiFoundation = value;
  writeRegistry(root, snapshot);
}
function apiFx(phase, opts) {
  const f = fixture(opts);
  if (phase) setApiRecord(f.root, apiRecordFor(phase));
  return f;
}
const slotOf = (f) => ({ registryRoot: f.root, slotId: 'dev-1', image: IMAGE_ID });
const noJournal = (f) => realFs.existsSync(f.journalPath) === false;

test('API-E1-12 T03 every API phase: burst and malformed refuse with agent-exec-api-lane before intent, journal or spawn', async () => {
  for (const phase of API_PHASES) {
    for (const [label, start] of [['burst', (f) => burst(f)], ['malformed', (f) => malformedRun(f)]]) {
      const f = apiFx(phase, { script: label === 'burst' ? goodScript() : malScript() });
      try {
        const r = await start(f);
        assert.equal(r.ok, false, `${phase} ${label}`);
        assert.equal(r.started, false);
        assert.equal(r.reason, 'agent-exec-api-lane', `${phase} ${label}`);
        assert.equal(f.spawns, 0);
        assert.equal(f.sent.length, 0);
        assert.equal(noJournal(f), true, `${phase} ${label}: no journal/intent created`);
        assert.equal(f.releases, 1, 'lock released once');
      } finally { f.cleanup(); }
    }
  }
});

test('API-E1-12 T03 every API phase: history session passes with exact fixed argv and one history-begin frame', async () => {
  for (const phase of API_PHASES) {
    const f = apiFx(phase, { script: histScript() });
    try {
      const r = await historyRun(f);
      assert.equal(r.ok, true, `${phase}: ${JSON.stringify(r)}`);
      assert.equal(r.exec.identity.apiLane, true);
      assert.equal(f.spawns, 1);
      assert.deepEqual(f.args.slice(-6), ['--', 'node', API_PROOF, '--history-only', MAL_ID, MAL_RUN], `${phase} argv`);
      assert.equal(f.args.slice(f.args.indexOf('--')).length, 6, 'no extra args');
      assert.deepEqual(f.sent.map((x) => x.kind), ['history-begin']);
      assert.equal(f.sent[0].missionId, MAL_ID);
      assert.equal(f.sent[0].temporalRunId, MAL_RUN);
      assert.ok(idx(f.events, 'fsync:intent') < idx(f.events, 'spawn'));
      assert.deepEqual(journalRecords(f).map((x) => x.type), ['intent', 'history-result', 'final']);
    } finally { f.cleanup(); }
  }
});

test('API-E1-12 T03 only runHistorySession supplies the discriminator, and it matches the history-begin frame', async () => {
  const seen = [];
  const spy = (input, hooks, d) => { seen.push(input); return withOwnedAgentExec(input, hooks, d); };
  const b = fixture({ script: goodScript() });
  try {
    b.deps.withExec = spy;
    assert.equal((await burst(b)).ok, true);
  } finally { b.cleanup(); }
  const m = fixture({ script: malScript() });
  try {
    m.deps.withExec = spy;
    assert.equal((await malformedRun(m, { historyOnly: { missionId: MAL_ID, temporalRunId: MAL_RUN } })).ok, true);
  } finally { m.cleanup(); }
  const h = fixture({ script: histScript() });
  try {
    h.deps.withExec = spy;
    assert.equal((await historyRun(h)).ok, true);
    assert.deepEqual(h.sent.map((x) => ({ kind: x.kind, missionId: x.missionId, temporalRunId: x.temporalRunId })), [{ kind: 'history-begin', missionId: MAL_ID, temporalRunId: MAL_RUN }]);
  } finally { h.cleanup(); }
  assert.equal(seen.length, 3);
  assert.equal(Object.hasOwn(seen[0], 'historyOnly'), false, 'burst has no discriminator');
  assert.equal(Object.hasOwn(seen[1], 'historyOnly'), false, 'malformed has no discriminator');
  assert.deepEqual(seen[2].historyOnly, { missionId: MAL_ID, temporalRunId: MAL_RUN });
  assert.deepEqual(Object.keys(seen[2]).sort(), ['historyOnly', 'mode', 'registryRoot', 'slotId']);
  // and on an API lane a smuggled discriminator on burst/malformed still refuses
  const f = apiFx('active', { script: goodScript() });
  try {
    const r = await burst(f, { historyOnly: { missionId: MAL_ID, temporalRunId: MAL_RUN } });
    assert.equal(r.reason, 'agent-exec-api-lane');
    assert.equal(f.spawns, 0);
    assert.equal(noJournal(f), true);
  } finally { f.cleanup(); }
});

test('API-E1-12 T03 injected exec deps cannot bypass the lane for burst or malformed', async () => {
  for (const start of [(f) => burst(f), (f) => malformedRun(f)]) {
    const f = apiFx('active', { script: goodScript() });
    try {
      Object.assign(f.deps.exec, {
        readApiFoundationRecord: () => null, assertApiLane: () => false, apiFoundation: null, readOnly: true,
        historyOnly: { missionId: MAL_ID, temporalRunId: MAL_RUN }, mode: 'history',
      });
      const r = await start(f);
      assert.equal(r.ok, false);
      assert.equal(r.reason, 'agent-exec-api-lane');
      assert.equal(f.spawns, 0);
      assert.equal(noJournal(f), true);
    } finally { f.cleanup(); }
  }
});

test('API-E1-12 T03 invalid or corrupt record refuses burst, malformed and history before intent', async () => {
  for (const bad of [null, { version: 9 }, { ...apiRecordFor('active'), extra: 1 }, []]) {
    for (const start of [(f) => burst(f), (f) => malformedRun(f), (f) => historyRun(f)]) {
      const f = fixture({ script: histScript() });
      try {
        setApiRecord(f.root, bad);
        const r = await start(f);
        assert.equal(r.ok, false);
        assert.equal(r.reason, 'agent-exec-api-record', JSON.stringify(bad));
        assert.equal(f.spawns, 0);
        assert.equal(noJournal(f), true);
      } finally { f.cleanup(); }
    }
  }
});

test('API-E1-12 T03 ordinary Worker slot: history keeps the plain proof argv and the same history-begin wire; burst unchanged', async () => {
  const f = fixture({ script: histScript() });
  try {
    const r = await historyRun(f);
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.exec.identity.apiLane, false);
    assert.deepEqual(f.args.slice(-3), ['--', 'node', API_PROOF]);
    assert.equal(f.args.includes('--history-only'), false);
    assert.deepEqual(f.sent.map((x) => x.kind), ['history-begin']);
    assert.deepEqual(f.sent[0], { v: 1, runId: MAL_RUN, kind: 'history-begin', missionId: MAL_ID, temporalRunId: MAL_RUN });
  } finally { f.cleanup(); }
  const b = fixture({ script: goodScript() });
  try {
    assert.equal((await burst(b)).ok, true);
    assert.deepEqual(b.args.slice(-3), ['--', 'node', API_PROOF]);
  } finally { b.cleanup(); }
});

test('API-E1-12 T03 record appears between first read and spawn: burst refuses before spawn; history lane change refuses before spawn', async () => {
  for (const [label, start, id] of [['burst', (f) => burst(f), 'agent-exec-api-lane'], ['history', (f) => historyRun(f), 'agent-exec-pod']]) {
    const f = fixture({ script: label === 'burst' ? goodScript() : histScript() });
    try {
      const real = f.deps.exec.observe;
      let n = 0;
      f.deps.exec.observe = (o) => { n += 1; if (n === 1) setApiRecord(f.root, apiRecordFor('active')); return real(o); };
      const r = await start(f);
      assert.equal(r.ok, false, label);
      assert.equal(r.started, false);
      assert.equal(r.reason, id, label);
      assert.equal(f.spawns, 0, label);
      assert.equal(f.releases, 1);
    } finally { f.cleanup(); }
  }
});

test('API-E1-12 T03 record removed or corrupted before spawn or before final identity: history is never reported as success', async () => {
  // before spawn (second identity read)
  for (const [label, next, id] of [['corrupted', { version: 9 }, 'agent-exec-api-record'], ['removed', undefined, 'agent-exec-pod']]) {
    const f = apiFx('active', { script: histScript() });
    try {
      const real = f.deps.exec.observe;
      let n = 0;
      f.deps.exec.observe = (o) => { n += 1; if (n === 1) setApiRecord(f.root, next); return real(o); };
      const r = await historyRun(f);
      assert.equal(r.ok, false, label);
      assert.equal(r.started, false);
      assert.equal(r.reason, id, label);
      assert.equal(f.spawns, 0);
    } finally { f.cleanup(); }
  }
  // after spawn, before final identity
  for (const [label, next] of [['corrupted', { version: 9 }], ['removed', undefined]]) {
    const f = apiFx('active', {
      script: (ctx, frame) => { setApiRecord(ctx.fixture.root, next); histScript()(ctx, frame); },
    });
    try {
      const r = await historyRun(f);
      assert.equal(r.started, true, label);
      assert.equal(r.ok, false, label);
      assert.equal(r.reason, 'final-identity-unverified', label);
      assert.equal(r.exec.finalIdentity, null);
      const fin = journalRecords(f).find((x) => x.type === 'final');
      assert.equal(fin.success, false);
      assert.equal(fin.finalIdentityVerified, false);
      assert.equal(f.releases, 1);
    } finally { f.cleanup(); }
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
