// Offline fixtures for the WR-E1-06 native adapters and the read-only watcher. Every process,
// owner, clock and filesystem seam is injected; nothing here touches kubectl, Docker, Temporal,
// a provider or the network.
import assert from 'node:assert/strict';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import test from 'node:test';
import * as Q from './qualification.mjs';
import * as NRaw from './qualification-native.mjs';
import * as W from './qualification-watch.mjs';
import { observeV2SessionOwnership } from '../../../tools/dev-environments/src/domain/dev-environment-session.mjs';

// DER-E1-H03: a fresh non-initial stage needs live watcher custody. This fixture seam gives every adapter built here a
// live running claimant and, at each observation, the watch row and pending follower marker for every Pod the owner
// observation reports. `custody: false` (or `custody: { ... }` overrides) builds the adapter with whatever files the
// test itself provides, so each discriminator controls exactly one custody gate.
const LIVE_PROC = { pidAlive: () => true, readStartTicks: () => '777' };
const CLAIM = { format: 1, runId: '11111111-1111-4111-8111-111111111111', instance: 'dev-1', pid: 4242, processStartTicks: '777' };
function seedPodCustody(runDir, p) {
  const cs = (p.status?.containerStatuses ?? [])[0] ?? {};
  const id = { uid: p.metadata.uid, name: p.metadata.name, node: p.spec?.nodeName ?? null, containerId: String(cs.containerID ?? '').replace(/^[a-z]+:\/\//, ''), restartCount: cs.restartCount ?? 0 };
  const metaPath = path.join(runDir, `logs-${id.uid}.meta.json`);
  if (!fs.existsSync(metaPath)) fs.writeFileSync(metaPath, `${JSON.stringify({ format: 1, ...id, bytes: 0, sha256: crypto.createHash('sha256').update('').digest('hex'), state: 'pending' })}\n`, { mode: 0o600 });
  const rowsPath = path.join(runDir, 'watch.jsonl');
  const row = `${JSON.stringify({ ...id, ready: true, running: true })}\n`;
  const have = fs.existsSync(rowsPath) ? fs.readFileSync(rowsPath, 'utf8') : '';
  if (!have.includes(`"uid":"${id.uid}"`)) fs.appendFileSync(rowsPath, row, { mode: 0o600 });
}
const CUSTODY_FILES = /^(watch-owner\.json|watch-state\.json|watch\.jsonl|logs-.*\.meta\.json)$/;
/** Remove every seeded custody file so a test can exercise the historical/legacy path on the same run directory. */
const unseed = (runDir) => { for (const n of fs.readdirSync(runDir)) if (CUSTODY_FILES.test(n)) fs.rmSync(path.join(runDir, n)); };
const N = {
  ...NRaw,
  async createNativeAdapters(args, deps = {}) {
    const { custody, ...rest } = deps;
    const raw = await NRaw.createNativeAdapters(args, { watcherProcessDeps: LIVE_PROC, ...rest });
    if (custody === false || args.stage === 'initial') return raw;
    const runDir = path.join(rest.repoRoot, '.offscreen', 'qualification', args.runId);
    // Lazy, only at a fresh-qualification boundary, so historical/retained-only tests keep their legacy files.
    const seed = (pods) => {
      fs.mkdirSync(runDir, { recursive: true });
      const put = (name, v) => { const f = path.join(runDir, name); if (!fs.existsSync(f)) fs.writeFileSync(f, `${JSON.stringify(v)}\n`, { mode: 0o600 }); };
      put('watch-owner.json', { ...CLAIM, runId: args.runId });
      put('watch-state.json', { format: 1, runId: args.runId, instance: args.instance, state: 'running' });
      if (pods) { try { for (const p of rest.owners.collectObservation({ namespace: `offscreen-${args.instance}`, run: () => ({}) })?.pods ?? []) seedPodCustody(runDir, p); } catch { /* the owner seam decides */ } }
    };
    const { observe } = raw;
    const { collect } = raw.logs;
    const { capture } = raw.metrics;
    raw.observe = (o) => { seed(true); return observe(o); };
    raw.logs.collect = (o) => { if (o?.retainedOnly !== true) seed(false); return collect.call(raw.logs, o); };
    raw.metrics.capture = (o) => { seed(false); return capture.call(raw.metrics, o); };
    return raw;
  },
};

const MIB = 1048576;
const RUN = '11111111-1111-4111-8111-111111111111';
const POD = '22222222-2222-4222-8222-222222222222';
const POD2 = '22222222-2222-4222-8222-222222222223';
const NS_UID = '33333333-3333-4333-8333-333333333333';
const TEMPORAL = '44444444-4444-4444-8444-444444444444';
const DEP_UID = '55555555-5555-4555-8555-555555555555';
const MISSION = '66666666-6666-4666-8666-666666666666';
const TRUN = '77777777-7777-4777-8777-777777777777';
const BUNDLE = 'a'.repeat(64);
const FP = 'b'.repeat(64);
const DIGEST = `sha256:${'c'.repeat(64)}`;
const CONFIG = `sha256:${'d'.repeat(64)}`;
const REF = `offscreen-dev-workspace:agent-${FP}`;
const GEN = 'gen-1';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'qual-native-'));
const ok = (stdout = '') => ({ status: 0, stdout, stderr: '', timedOut: false, truncated: false, durationMs: 1 });
const bad = (extra = {}) => ({ status: 1, stdout: '', stderr: 'x', timedOut: false, truncated: false, durationMs: 1, ...extra });

const binding = () => ({ ref: REF, fingerprint: FP, digest: DIGEST, bundleSha256: BUNDLE, nodes: { n1: { configId: CONFIG, manifestDigest: DIGEST, targetDigest: DIGEST } } });
const record = (over = {}) => ({ namespaceUid: NS_UID, temporalNamespaceId: TEMPORAL, deploymentUid: DEP_UID, phase: 'active', binding: binding(), ...over });
const app = { queue: 'agent-worker-e1-v1', env: { namespaceId: 'OFFSCREEN_AGENT_NAMESPACE_ID', queue: 'OFFSCREEN_AGENT_QUEUE', bundleSha256: 'OFFSCREEN_AGENT_BUNDLE_SHA256', profile: 'OFFSCREEN_AGENT_PROFILE', namespace: 'OFFSCREEN_AGENT_NAMESPACE' }, workflowType: 'storytellerDeveloperMissionV1', completedText: '[synthetic] Hello, traveller.', pluginSnapshot: 'snap-1', pins: { ai: '7.0.183' } };

function podJson(uid = POD, over = {}) {
  return {
    metadata: { uid, name: `agent-worker-${uid.slice(-2)}`, namespace: 'offscreen-dev-1', ...(over.metadata ?? {}) },
    spec: { nodeName: 'n1', containers: [{ name: 'agent-worker', resources: { limits: { memory: '512Mi' }, requests: { memory: '384Mi' } } }] },
    status: { phase: 'Running', conditions: [{ type: 'Ready', status: 'True' }], containerStatuses: [{ name: 'agent-worker', ready: true, restartCount: 0, containerID: 'containerd://abc123', ...(over.cs ?? {}) }] },
  };
}

/** Recording process seam. `handler(command, argv, opts)` returns a result or undefined (-> bad). */
function recorder(handler) {
  const calls = [];
  const run = async (command, argv, opts) => { calls.push({ command, argv, opts }); return (await handler(command, argv, opts)) ?? bad(); };
  return { run, calls };
}
const verbOf = (argv) => argv.find((a, i) => i > 1 && !a.startsWith('-') && !['kind-offscreen-dev', 'offscreen-dev-1'].includes(a) && argv[i - 1] !== '-n' && argv[i - 1] !== '--context');

const GAME_PORT = 3101;
const TILT_PORT = 10351;
/** A settled parked v2 session: both original processes recorded (pid + start ticks), flags consistent. */
const parkedSession = (root, over = {}) => ({
  slotId: 'dev-1', namespace: 'offscreen-dev-1', checkoutPath: root, gamePort: GAME_PORT, tiltPort: TILT_PORT, cluster: N.CONTEXT,
  pid: 111, processStartTicks: '1000', forwardPid: 222, forwardStartTicks: '2000', startedAt: '2026-01-01T00:00:00.000Z',
  parked: true, released: true, stopped: true, ...over,
});
/** Injected process table: pid -> start ticks (absent pid is gone). Never signals. */
const procDeps = (table = {}) => ({ pidAlive: (pid) => pid in table, readStartTicks: (pid) => table[pid] ?? null });

function baseOwners(over = {}) {
  return {
    readRegistry: () => ({ environmentsById: { 'dev-1': { slotId: 'dev-1', worktreePath: over.root, namespace: 'offscreen-dev-1', cluster: N.CONTEXT, ports: { game: GAME_PORT, tilt: TILT_PORT }, lease: null, ...(over.ownerExtra ?? {}) } } }),
    readSession: () => { if (over.sessionThrows) throw new Error('corrupt-session'); return 'session' in over ? over.session : parkedSession(over.root); },
    observeOwnership: observeV2SessionOwnership, processDeps: over.processDeps ?? procDeps(over.procs ?? {}),
    probePort: over.probePort ?? (async (host, port) => (over.occupied ?? []).includes(port)),
    readRecord: () => ('record' in over ? over.record : record()), sessionRoot: () => '/s', assertSession: () => ({ generation: 2 }),
    collectObservation: () => ({ ok: true, deployment: over.deployment ?? deploymentJson(), replicaSets: [], pods: over.pods ?? [podJson()] }),
    loadManifest: () => ({}), classify: () => over.verdict ?? { state: 'ready', required: true, ok: true, reasons: [], podUids: [POD] },
    verifyImage: over.verifyImage ?? ((b) => ({ ref: b.ref, fingerprint: b.fingerprint, digest: b.digest, nodes: structuredClone(b.nodes) })),
    readBundleEvidence: over.readBundleEvidence ?? (() => ({ bundleSha256: BUNDLE, bundleBytes: 10, pins: { ai: '7.0.183' }, pluginSnapshot: 'snap-1' })),
    resolveImageIds: () => [CONFIG], acquireLock: () => ({ release() {} }), startTicks: () => 1,
    temporalName: (slot) => `tenant-${slot}`, describeTemporal: over.describeTemporal ?? (async () => ({ status: 'ready', id: TEMPORAL, retentionSeconds: 86400 })),
    observeRegistered: over.observeRegistered ?? (async (name, id) => ({ ok: true, namespace: name, id, retentionSeconds: 86400 })),
    runAgentCommand: over.runAgentCommand, runHistorySession: over.runHistorySession, registryRoot: () => '/reg',
  };
}
function deploymentJson(over = {}) {
  return {
    metadata: { uid: DEP_UID, name: 'agent-worker' }, spec: { replicas: 1, template: { spec: { containers: [{
      name: 'agent-worker', image: REF, resources: { limits: { memory: '512Mi' }, requests: { memory: '384Mi' } },
      env: [{ name: 'OFFSCREEN_AGENT_NAMESPACE_ID', value: TEMPORAL }, { name: 'OFFSCREEN_AGENT_QUEUE', value: app.queue }, { name: 'OFFSCREEN_AGENT_BUNDLE_SHA256', value: BUNDLE }, ...(over.env ?? [])],
    }] } } },
  };
}
const CANON6 = ['game-api', 'game-authority', 'game-control', 'game-executor', 'game-relay', 'game-web'];
const CANON3 = ['game-api', 'game-authority', 'game-web'];
const items = (names, spec = {}) => ({ items: names.map((n) => ({ metadata: { name: n, uid: `uid-${n}` }, spec: { replicas: 0, ...spec } })) });

function kubeWorld(w = {}) {
  return recorder((command, argv) => {
    if (command !== 'kubectl') return undefined;
    const rest = argv.slice(2);
    const j = (o) => ok(JSON.stringify(o));
    if (rest[0] === 'get' && rest[1] === 'namespace') return j({ metadata: { uid: w.nsUid ?? NS_UID } });
    const nsArgs = rest[0] === '-n' ? rest.slice(2) : rest;
    if (nsArgs[0] === 'get') {
      if (nsArgs[1] === 'deployments') return j(w.deploymentItems ?? items(w.deployments ?? [...CANON6, 'agent-worker']));
      if (nsArgs[1] === 'statefulsets') return j(items(w.statefulsets ?? ['pg']));
      if (nsArgs[1] === 'secrets') return j(items(w.secrets ?? ['s1']));
      if (nsArgs[1] === 'services') return j(items(w.services ?? CANON3));
      if (nsArgs[1] === 'ingresses') return j(items(w.ingresses ?? []));
      if (nsArgs[1] === 'pods') return j({ items: w.pods ?? [podJson(POD)] });
      if (nsArgs[1] === 'pod') {
        if (w.podAfter) return j(w.podAfter(nsArgs[2]));
        const hit = (w.pods ?? [podJson(POD)]).find((p) => p.metadata.name === nsArgs[2]);
        return hit ? j(hit) : bad({ stderr: `Error from server (NotFound): pods "${nsArgs[2]}" not found` });
      }
    }
    if (nsArgs[0] === 'logs') return ok(w.logs ?? `${JSON.stringify({ event: 'startup', generation: GEN, ts: '10' })}\n${JSON.stringify({ event: 'ready', generation: GEN, ts: '11' })}\n`);
    if (nsArgs[0] === 'exec') return w.exec?.(nsArgs.slice(5)) ?? bad();
    return undefined;
  });
}

/** Journal lines for fence rows: [{type:'stage-begin'|'stage-end', pods:[row...]}]. */
const journalText = (recs) => (recs.length === 0 ? '' : `${recs.map((r, n) => JSON.stringify({ v: 1, n, runId: RUN, ...r, fence: r.fence ?? { pods: r.pods } })).join('\n')}\n`);
const tuple = (uid = POD, over = {}) => ({ uid, name: `agent-worker-${uid.slice(-2)}`, node: 'n1', containerId: 'abc123', restartCount: 0, generation: GEN, ready: true, owner: 'dev-1', ...over });
const jfile = (root) => path.join(root, '.offscreen', 'qualification', RUN, 'journal.jsonl');
async function adapters(root, { world = {}, ownerOver = {}, deps = {}, journal } = {}) {
  const k = kubeWorld(world);
  const { run, ...rest } = deps;
  if (journal !== false) { const dir = path.join(root, '.offscreen', 'qualification', RUN); fs.mkdirSync(dir, { recursive: true }); const f = path.join(dir, 'journal.jsonl'); if (!fs.existsSync(f)) fs.writeFileSync(f, journalText(journal ?? [{ type: 'stage-begin', stage: 'lean', pods: [tuple(POD)] }]), { mode: 0o600 }); }
  const a = await N.createNativeAdapters({ instance: 'dev-1', runId: RUN, stage: 'lean', twoReplicasNotAdmitted: false }, {
    repoRoot: root, runSync: () => ({ status: 0, stdout: '', stderr: '' }), owners: baseOwners({ root, ...ownerOver }), app,
    sleep: async () => {}, ...rest, run: run ?? k.run,
  });
  return { a, k };
}

// ------------------------------------------------------------------ parsers

test('history normalization: native numeric and proto-JSON enum event types give the same exact-run shape', () => {
  const payload = { metadata: { encoding: Buffer.from('json/plain').toString('base64') }, data: Buffer.from(JSON.stringify({ missionId: MISSION })).toString('base64') };
  const started = (type) => ({ eventId: type === 1 ? 1 : '1', eventType: type, workflowExecutionStartedEventAttributes: { workflowType: { name: 'wf' }, taskQueue: { name: 'q' }, input: { payloads: [payload] } } });
  const native = { events: [started(1), { eventId: 5, eventType: 10, activityTaskScheduledEventAttributes: { activityId: 'a1', activityType: { name: 'invokeModel' } } }, { eventId: 8, eventType: 12, activityTaskCompletedEventAttributes: { scheduledEventId: 5 } }, { eventId: 9, eventType: 2 }] };
  const json = { events: [started('EVENT_TYPE_WORKFLOW_EXECUTION_STARTED'), { eventId: '5', eventType: 'EVENT_TYPE_ACTIVITY_TASK_SCHEDULED', activityTaskScheduledEventAttributes: { activityId: 'a1', activityType: { name: 'invokeModel' } } }, { eventId: '8', eventType: 'EVENT_TYPE_ACTIVITY_TASK_COMPLETED', activityTaskCompletedEventAttributes: { scheduledEventId: '5' } }, { eventId: '9', eventType: 'EVENT_TYPE_WORKFLOW_EXECUTION_COMPLETED' }] };
  const id = { workflowId: 'w', runId: 'r' };
  const a = N.normalizeHistory(native, id);
  const b = N.normalizeHistory(JSON.stringify(json), id);
  assert.deepEqual(a, b);
  assert.deepEqual(a.schedules, [{ eventId: 5, type: 'invokeModel', activityId: 'a1' }]);
  assert.deepEqual(a.completions, [{ scheduledEventId: 5 }]);
  assert.deepEqual([a.executions, a.failures, a.taskQueue, a.startType, a.startArgs], [1, 0, 'q', 'wf', { missionId: MISSION }]);
  // failures and continue-as-new are counted, never ignored
  const failed = N.normalizeHistory({ events: [...json.events, { eventId: '10', eventType: 'EVENT_TYPE_ACTIVITY_TASK_FAILED' }, { eventId: '11', eventType: 20 }] }, id);
  assert.deepEqual([failed.failures, failed.executions], [1, 2]);
  for (const [name, h] of Object.entries({
    empty: { events: [] }, 'not started first': { events: [json.events[1]] }, 'text not json': 'nope',
    'unsupported payload': { events: [{ ...json.events[0], workflowExecutionStartedEventAttributes: { input: { payloads: [{ metadata: { encoding: Buffer.from('binary/plain').toString('base64') }, data: '' }] } } }] },
  })) assert.throws(() => N.normalizeHistory(h, id), (e) => e instanceof N.NativeAdapterError, name);
});

test('cgroup and log parsers are exact and refuse partial input', () => {
  assert.deepEqual(N.parseSample('1000\nanon 1\ninactive_file 40\nfile 2\n'), { current: 1000, inactiveFile: 40 });
  assert.equal(N.parseSample('abc\ninactive_file 4'), null);
  assert.equal(N.parseSample('1000\nanon 1'), null);
  assert.deepEqual([N.parseQuantity('384Mi'), N.parseQuantity('1Gi'), N.parseQuantity('512'), N.parseQuantity('1.5Gi'), N.parseQuantity(undefined)], [384 * MIB, 1024 * MIB, 512, null, null]);
  const ev = N.parseLogEvents(`${JSON.stringify({ event: 'draining', generation: 'g', ts: '5' })}\nnot json\n{"nope":1}\n`, POD);
  assert.deepEqual(ev, [{ event: 'draining', generation: 'g', ts: '5', podUid: POD }]);
});

// -------------------------------------------------------------- expectations

test('expectations are static plus the current source state; tracked or untracked non-ignored changes are visible', async () => {
  const root = tmp();
  const git = (porcelain = '', sha = 'f'.repeat(40)) => ({ run: async (command, argv) => {
    if (command !== 'git') return undefined;
    return argv.includes('rev-parse') ? ok(`${sha}\n`) : ok(porcelain);
  } });
  const mk = async (deps, ownerOver) => (await adapters(root, { deps, ownerOver })).a.expectations();
  const e = await mk(git());
  assert.deepEqual([e.sourceSha, e.worktreeClean, e.queue, e.owner], ['f'.repeat(40), true, app.queue, 'dev-1']);
  assert.equal(e.workflowId(MISSION), `agent-core-e1-${MISSION}`);
  assert.deepEqual(e.outcomeOf(), { status: 'completed', text: '[synthetic] Hello, traveller.', steps: 1, toolCalls: 0 });
  assert.equal('imageRef' in e, false, 'no tenant or artifact identity is derived from the active deployment here');
  assert.equal((await mk(git(' M apps/agent-worker/src/x.ts\n'))).worktreeClean, false);
  assert.equal((await mk(git('?? apps/agent-worker/test/new.mjs\n'))).worktreeClean, false, 'untracked non-ignored files count');
  await assert.rejects(mk(git('', 'zz')), (x) => x.code === 'source-sha-unavailable');
  await assert.rejects(mk(git(), { root: '/elsewhere' }), (x) => x.code === 'foreign-checkout');
});

test('initial identity works for a never-selected slot: cluster UID, strict registered Temporal identity and retention, canonical inventory', async () => {
  const root = tmp();
  const kube0 = kubeWorld();
  const git = { run: async (command, argv) => (command === 'git' ? (argv.includes('rev-parse') ? ok(`${'f'.repeat(40)}\n`) : ok('')) : kube0.run(command, argv)) };
  const { a } = await adapters(root, { ownerOver: { record: null, pods: [] }, deps: git });
  const id = await a.initialIdentity();
  assert.deepEqual([id.sourceSha, id.owner, id.namespaceUid, id.temporalId, id.temporalRetentionSeconds, id.temporalName], ['f'.repeat(40), 'dev-1', NS_UID, TEMPORAL, 86400, 'tenant-dev-1']);
  assert.deepEqual(id.inventory.six.map((x) => x.split('@')[0]), CANON6);
  const fence = await a.observe({});
  assert.deepEqual(fence.parked, { verdict: 'ready', deploymentUidMatches: false, recordPhase: null }, 'never selected: no record, nothing retained');
  assert.deepEqual(fence.temporal, { id: TEMPORAL, registered: true, retentionSeconds: 86400 });
  // the strict WR-E1-05 observer is consulted; an unregistered or mismatched namespace refuses
  const seen = [];
  const strict = await adapters(root, { ownerOver: { record: null, observeRegistered: async (n, i) => { seen.push([n, i]); return { ok: false, reason: 'not-registered' }; } }, deps: git });
  await assert.rejects(strict.a.initialIdentity(), (e) => e.code === 'temporal-not-registered');
  assert.deepEqual(seen, [['tenant-dev-1', TEMPORAL]]);
  const absent = await adapters(root, { ownerOver: { record: null, describeTemporal: async () => ({ status: 'absent' }) }, deps: git });
  await assert.rejects(absent.a.initialIdentity(), (e) => e.code === 'temporal-namespace-unobserved');
});

test('first admitted artifact: exact immutable identity from the active record; unadmitted, drifted and ambiguous refuse', async () => {
  const root = tmp();
  const mk = async (ownerOver) => (await adapters(root, { ownerOver })).a.admittedArtifact();
  const a1 = await mk({});
  assert.deepEqual([a1.imageRef, a1.imageFingerprint, a1.loaderDigest, a1.imageId, a1.bundleSha256, a1.namespaceUid, a1.temporalId], [REF, FP, DIGEST, DIGEST, BUNDLE, NS_UID, TEMPORAL]);
  assert.notEqual(a1.imageId, CONFIG, 'imageId is the Docker target, never the config ID');
  assert.equal(a1.pluginSnapshot, 'snap-1');
  assert.deepEqual(a1.nodes, binding().nodes);
  assert.deepEqual(a1.pins, { ai: '7.0.183' });
  await assert.rejects(mk({ record: record({ phase: 'parked' }) }), (x) => x.code === 'artifact-unadmitted');
  await assert.rejects(mk({ record: null }), (x) => x.code === 'artifact-unadmitted');
  await assert.rejects(mk({ record: record({ binding: { ...binding(), bundleSha256: 'e'.repeat(64) } }) }), (x) => x.code === 'bundle-receipt-differs-from-admitted-image');
  // The host bundle hash is not an input at all: a different host app hash cannot matter, an actual-image mismatch refuses.
  const evid = (o) => () => ({ bundleSha256: BUNDLE, bundleBytes: 10, pins: { ai: '7.0.183' }, pluginSnapshot: 'snap-1', ...o });
  await assert.rejects(mk({ readBundleEvidence: evid({ bundleSha256: 'f'.repeat(64) }) }), (x) => x.code === 'bundle-receipt-differs-from-admitted-image');
  await assert.rejects(mk({ readBundleEvidence: evid({ pins: { ai: '7.0.184' } }) }), (x) => x.code === 'image-composition-differs-from-host');
  await assert.rejects(mk({ readBundleEvidence: evid({ pins: {} }) }), (x) => x.code === 'image-composition-differs-from-host');
  await assert.rejects(mk({ readBundleEvidence: evid({ pluginSnapshot: 'snap-2' }) }), (x) => x.code === 'image-composition-differs-from-host');
  await assert.rejects(mk({ readBundleEvidence: () => { throw new Error('boom'); } }), (x) => x.code === 'image-proof-failed');
  await assert.rejects(mk({ verifyImage: () => { throw new Error('retargeted'); } }), (x) => x.code === 'image-proof-failed');
  const two = binding();
  two.nodes.n2 = { configId: `sha256:${'9'.repeat(64)}`, manifestDigest: DIGEST, targetDigest: DIGEST };
  // Several nodes with different config IDs are fine: the Docker target digest (not a config ID) is the identity.
  const multi = await mk({ record: record({ binding: two }), verifyImage: (b) => ({ ref: b.ref, fingerprint: b.fingerprint, digest: b.digest, nodes: structuredClone(b.nodes) }) });
  assert.equal(multi.imageId, DIGEST);
  assert.deepEqual(Object.keys(multi.nodes), ['n1', 'n2']);
  // Fresh proof whose actual nodes differ from the stored map (retargeted node) refuses.
  await assert.rejects(mk({ verifyImage: (b) => ({ ref: b.ref, fingerprint: b.fingerprint, digest: b.digest, nodes: { n1: { ...b.nodes.n1, targetDigest: `sha256:${'8'.repeat(64)}` } } }) }), (x) => x.code === 'image-proof-mismatch');
});

// ---------------------------------------------------------------- observation

test('observation fence reuses owner classification and cluster reads; the admission predicate accepts it', async () => {
  const root = tmp();
  const { a } = await adapters(root, {});
  const exp = await (async () => ({ temporalRetentionSeconds: 86400, namespaceUid: NS_UID, temporalId: TEMPORAL, queue: app.queue, imageRef: REF, imageFingerprint: FP, loaderDigest: DIGEST, imageId: DIGEST, nodes: binding().nodes, bundleSha256: BUNDLE, owner: 'dev-1' }))();
  const f = await a.observe({ phase: 'before', stage: 'lean' });
  assert.deepEqual([f.context, f.namespace, f.namespaceUid, f.temporal, f.queue], [N.CONTEXT, 'offscreen-dev-1', NS_UID, { id: TEMPORAL, registered: true, retentionSeconds: 86400 }, app.queue]);
  assert.deepEqual(f.pods, [{ uid: POD, name: `agent-worker-${POD.slice(-2)}`, node: 'n1', containerId: 'abc123', restartCount: 0, ready: true, owner: 'dev-1', generation: GEN }]);
  assert.deepEqual(f.resources, { requestBytes: 384 * MIB, limitBytes: 512 * MIB });
  assert.deepEqual(Q.evaluateAdmission(f, exp, 'dev-1'), { ok: true, reasons: [] });
  assert.equal(f.capacity.twoReplicas, 'admitted');
  // An active stage with a live optional Pod is not a parked slot: processes are not asserted stopped.
  assert.deepEqual([f.custody, f.owned, f.optionalRecord.uidRetained, f.tenantsRetained], [{ pending: false, lockHeld: false }, { processesStopped: false }, true, true]);
});

test('observation refuses what the owners refuse: foreign checkout, wrong identity, drift, extras, provider env, foreign namespace UID', async () => {
  const root = tmp();
  const f0 = await (await adapters(root)).a.observe({});
  const base = { ...f0, inventory: f0.inventory };
  fs.mkdirSync(path.join(root, '.offscreen', 'qualification', RUN), { recursive: true });
  fs.writeFileSync(path.join(root, '.offscreen', 'qualification', RUN, 'journal.jsonl'), journalText([{ type: 'stage-begin', stage: 'initial', fence: base }]));
  const exp = { temporalRetentionSeconds: 86400, namespaceUid: NS_UID, temporalId: TEMPORAL, queue: app.queue, imageRef: REF, imageFingerprint: FP, loaderDigest: DIGEST, imageId: DIGEST, nodes: binding().nodes, bundleSha256: BUNDLE, owner: 'dev-1' };
  const reasons = async (world, ownerOver) => Q.evaluateAdmission(await (await adapters(root, { world, ownerOver })).a.observe({}), exp, 'dev-1').reasons;
  assert.deepEqual(await reasons({}, {}), []);
  assert.deepEqual(await reasons({ secrets: ['s1', 's2'] }, {}), ['extra-resources']);
  assert.deepEqual(await reasons({ services: [...CANON3, 'agent-svc'] }, {}), ['legacy-roles-changed', 'extra-resources']);
  assert.deepEqual(await reasons({ deployments: ['web', 'agent-worker'] }, {}), ['legacy-roles-changed']);
  assert.deepEqual(await reasons({ services: ['game-api', 'game-web'] }, {}), ['legacy-roles-changed']);
  assert.deepEqual(await reasons({ deployments: [...CANON6, 'game-extra', 'agent-worker'] }, {}), ['legacy-roles-changed']);
  assert.deepEqual(await reasons({ nsUid: '99999999-9999-4999-8999-999999999999' }, {}), ['namespace-uid-mismatch']);
  assert.deepEqual(await reasons({}, { deployment: deploymentJson({ env: [{ name: 'OPENAI_API_KEY', value: 'x' }] }) }), ['provider-or-otlp-env']);
  assert.deepEqual(await reasons({}, { deployment: deploymentJson({ env: [{ name: 'OTEL_EXPORTER_OTLP_ENDPOINT', value: 'x' }] }) }), ['provider-or-otlp-env']);
  assert.deepEqual(await reasons({}, { verdict: { state: 'stale', reasons: ['image-identity'], podUids: [] } }), ['image-identity', 'pod-identity']);
  await assert.rejects((await adapters(root, { ownerOver: { root: '/elsewhere' } })).a.observe({}), (e) => e.code === 'foreign-checkout');
  const parked = await (await adapters(root, { world: { pods: [] }, ownerOver: { pods: [], record: record({ phase: 'parked' }), deployment: { ...deploymentJson(), spec: { ...deploymentJson().spec, replicas: 0 } } } })).a.observe({});
  assert.deepEqual([parked.replicas, parked.pods, parked.custody.pending], [0, [], false]);
  const pending = await (await adapters(root, { ownerOver: { record: record({ phase: 'park-incomplete' }) } })).a.observe({});
  assert.equal(pending.custody.pending, true);
  const locked = await (await adapters(root, { ownerOver: { } })).a;
  void locked;
  const held = await adapters(root);
  const lockedOwners = { ...baseOwners({ root }), acquireLock: () => { throw new Error('held'); } };
  const a2 = await N.createNativeAdapters({ instance: 'dev-1', runId: RUN, stage: 'lean' }, { repoRoot: root, run: kubeWorld().run, runSync: () => ({ status: 0, stdout: '' }), owners: lockedOwners, app });
  assert.equal((await a2.observe({})).custody.lockHeld, true);
  void held;
  const two = await N.createNativeAdapters({ instance: 'dev-1', runId: RUN, stage: 'two', twoReplicasNotAdmitted: true }, { repoRoot: root, run: kubeWorld().run, runSync: () => ({ status: 0, stdout: '' }), owners: baseOwners({ root }), app });
  assert.equal((await two.observe({})).capacity.twoReplicas, 'not-admitted');
});

// ------------------------------------------------------------- normal client

test('normal client goes through runAgentCommand; uncertain custody is never reported as a result', async () => {
  const root = tmp();
  const calls = [];
  const runAgentCommand = async (parsed, options) => {
    calls.push({ parsed, options });
    const line = JSON.stringify({ classification: 'completed', workflowId: 'w', runId: TRUN });
    return options.payload === 'uncertain' ? { exitCode: 1, line, result: { uncertain: true, classification: { code: 'agent-exec-identity-lost' } } } : { exitCode: 0, line, result: { uncertain: false } };
  };
  const { a } = await adapters(root, { ownerOver: { runAgentCommand } });
  assert.deepEqual(await a.client.run({ command: 'submit', uuid: MISSION, payload: 'hello' }), { classification: 'completed', workflowId: 'w', runId: TRUN });
  assert.deepEqual(calls[0].parsed, { command: 'agent-submit', instance: 'dev-1', agentArgs: { uuid: MISSION, runUuid: null } });
  assert.deepEqual([calls[0].options.registryRoot, calls[0].options.checkout, calls[0].options.payload], ['/reg', root, 'hello']);
  await a.client.run({ command: 'reconcile', uuid: MISSION, payload: 'hello' });
  assert.equal(calls[1].parsed.command, 'agent-reconcile');
  assert.deepEqual(await a.client.run({ command: 'submit', uuid: MISSION, payload: 'uncertain' }), { classification: 'transport-uncertain', code: 'agent-exec-identity-lost' });
  await assert.rejects(a.client.run({ command: 'get', uuid: MISSION, payload: '' }), (e) => e.code === 'client-command-refused');
  const garbage = await adapters(root, { ownerOver: { runAgentCommand: async () => ({ exitCode: 0, line: 'not json', result: { uncertain: false } }) } });
  await assert.rejects(garbage.a.client.run({ command: 'submit', uuid: MISSION, payload: 'x' }), (e) => e.code === 'client-output-invalid');
});

// --------------------------------------------------------------- exact history

test('exact-run history goes through the owned proof session seam, validated and normalized', async () => {
  const root = tmp();
  const payload = { metadata: { encoding: Buffer.from('json/plain').toString('base64') }, data: Buffer.from('{"missionId":"m"}').toString('base64') };
  const historyJson = JSON.stringify({ events: [{ eventId: '1', eventType: 'EVENT_TYPE_WORKFLOW_EXECUTION_STARTED', workflowExecutionStartedEventAttributes: { workflowType: { name: 'wf' }, taskQueue: { name: 'q' }, input: { payloads: [payload] } } }] });
  const seen = [];
  const runHistorySession = async (input) => { seen.push(input); return input.missionId === MISSION ? { ok: true, result: { historyJson, historyEvents: 1, historySha256: 'x' } } : { ok: false, reason: 'frame-timeout' }; };
  const { a } = await adapters(root, { ownerOver: { runHistorySession } });
  await a.expectations().catch(() => undefined);
  const h = await a.history.collect({ workflowId: `agent-core-e1-${MISSION}`, runId: TRUN });
  assert.deepEqual([h.workflowId, h.runId, h.startType, h.taskQueue, h.executions, h.raw.events.length], [`agent-core-e1-${MISSION}`, TRUN, 'wf', 'q', 1, 1]);
  assert.deepEqual([seen[0].runId, seen[0].missionId, seen[0].temporalRunId, seen[0].slot.slotId, seen[0].deps], [RUN, MISSION, TRUN, 'dev-1', { exec: { checkout: root } }]);
  assert.equal(seen[0].journal.path, path.join(root, '.offscreen', 'qualification', RUN, 'journal.jsonl'));
  // each intentional read-only observation has its own operation identity and its own bounded budget
  const second = await a.history.collect({ workflowId: `agent-core-e1-${MISSION}`, runId: TRUN, budgetMs: 12_345 });
  assert.equal(second.runId, TRUN);
  assert.match(seen[0].operationId, /^[0-9a-f-]{36}$/);
  assert.notEqual(seen[0].operationId, seen[1].operationId);
  assert.deepEqual(seen[1].deps, { exec: { checkout: root, timeouts: { proofMs: 12_345 } } });
  assert.deepEqual(seen[0].deps, { exec: { checkout: root } });
  // stage must be open: begins === ends + 1
  assert.equal(seen[0].requirePrefix([{ type: 'stage-begin' }]), true);
  assert.equal(seen[0].requirePrefix([{ type: 'stage-begin' }, { type: 'stage-end' }]), false);
  await assert.rejects(a.history.collect({ workflowId: `agent-core-e1-${'8'.repeat(8)}-8888-4888-8888-888888888888`, runId: TRUN }), (e) => e.code === 'history-session:frame-timeout');
  await assert.rejects(a.history.collect({ workflowId: 'other-prefix', runId: TRUN }), (e) => e.code === 'history-workflow-id-invalid');
});

// ------------------------------------------------------------------------ logs

test('logs: complete live read has no server-side selection; retained copy only when the Pod is positively gone', async () => {
  const root = tmp();
  const runDir = path.join(root, '.offscreen', 'qualification', RUN);
  fs.mkdirSync(runDir, { recursive: true });
  const line = (event, ts, generation = GEN) => JSON.stringify({ event, generation, ts, workflowId: 'w' });
  const full = `${line('startup', '1')}\n${line('model.started', '5')}\n${line('model.completed', '6')}\n`;
  const live = await adapters(root, { world: { logs: full } });
  const r = await live.a.logs.collect({ podUids: [POD], budgetMs: 5000 });
  assert.deepEqual(r.events.map((e) => [e.event, e.podUid]), [['startup', POD], ['model.started', POD], ['model.completed', POD]]);
  assert.match(r.rawText, /model\.completed/);
  const logCalls = live.k.calls.filter((c) => c.argv.includes('logs'));
  assert.equal(logCalls.length, 1);
  for (const forbidden of ['--limit-bytes', '--since', '--since-time', '--previous']) assert.ok(!logCalls[0].argv.some((x) => x.startsWith(forbidden)), forbidden);
  assert.ok(logCalls[0].argv.every((x) => !x.startsWith('--tail') || x === '--tail=-1'));
  assert.equal(logCalls[0].opts.maxBytes, N.MAX_OUTPUT_BYTES);
  assert.ok(logCalls[0].opts.timeoutMs <= 5000);
  // the Pod is read by exact name before and after the log read
  const order = live.k.calls.map((c) => (c.argv.includes('logs') ? 'logs' : c.argv.includes('pod') ? 'pod' : 'x')).filter((x) => x !== 'x');
  assert.deepEqual(order, ['pod', 'logs', 'pod']);
  const refused = async (logs, code = 'logs-unavailable') => {
    const k2 = kubeWorld();
    const run = recorder((command, argv) => (argv.includes('logs') ? { ...ok(full), ...logs } : k2.run(command, argv)));
    const w = await adapters(root, { deps: { run: run.run } });
    await assert.rejects(w.a.logs.collect({ podUids: [POD] }), (e) => e.code === code, JSON.stringify(Object.keys(logs)));
  };
  await refused({ truncated: true });
  await refused({ timedOut: true });
  await refused({ status: 1 });
  await refused({ stdoutBytes: Buffer.from([0x7b, 0xff, 0xfe, 0x7d]) }, 'logs-invalid-utf8');
  await refused({ stdout: `${full}\uFFFD` }, 'logs-invalid-utf8');
  await refused({ stdout: `${line('startup', '1', 'gen-other')}\n` }, 'generation-mismatch');
  // a failed live read never falls back to a retained copy
  fs.writeFileSync(path.join(runDir, `logs-${POD}.log`), `${line('stopped', '9')}\n`);
  await refused({ status: 1 });
  // same name, new UID: refuses and never reads the log
  const swapped = await adapters(root, { world: { pods: [podJson(POD2, { metadata: { name: podJson(POD).metadata.name } })] } });
  await assert.rejects(swapped.a.logs.collect({ podUids: [POD] }), (e) => e.code === 'pod-identity-changed');
  assert.ok(!swapped.k.calls.some((c) => c.argv.includes('logs')));
  // positively gone (NotFound) -> retained copy; unknown observation failure -> refusal
  unseed(runDir); // the historical (unmarked) retained path needs a run directory with no custody files
  const gone = await adapters(root, { world: { pods: [] }, deps: { ...LIVE, custody: false } });
  await assert.rejects(gone.a.logs.collect({ podUids: [POD] }), (e) => e.code === 'watcher-missing', 'a non-initial live evidence boundary without watcher custody refuses before any read');
  await assert.rejects(gone.a.logs.collect({ podUids: [POD], retainedOnly: true }), (e) => e.code === 'retained-unmarked', 'legacy unmarked retained log is never a fresh candidate');
  fs.rmSync(path.join(runDir, `logs-${POD}.log`));
  const fresh = markRetained(runDir, full);
  assert.deepEqual((await gone.a.logs.collect({ podUids: [POD] })).events.map((e) => e.event), ['startup', 'model.started', 'model.completed']);
  assert.equal((await gone.a.logs.collect({ podUids: [POD], retainedOnly: true })).perUid[0].text, full);
  void fresh;
  const k3 = kubeWorld();
  const unknown = recorder((command, argv) => (argv.includes('pod') ? bad({ stderr: 'connection refused' }) : k3.run(command, argv)));
  const u = await adapters(root, { deps: { run: unknown.run, ...LIVE } });
  await assert.rejects(u.a.logs.collect({ podUids: [POD] }), (e) => e.code === 'pod-read-failed');
  fs.rmSync(path.join(runDir, `logs-${POD}.log`));
  await assert.rejects(gone.a.logs.collect({ podUids: [POD] }), (e) => e.code === 'retained-incomplete');
  // a UID absent from the journal and never first-observed is unknown
  const none = await adapters(tmp(), { journal: [] });
  await assert.rejects(none.a.logs.collect({ podUids: [POD] }), (e) => e.code === 'pod-unknown');
});

// ------------------------------------------------------------ retained custody fixtures

const LIVE = { watcherProcessDeps: { pidAlive: () => true, readStartTicks: () => '777' } };
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const ROW = { uid: POD, name: `agent-worker-${POD.slice(-2)}`, node: 'n1', containerId: 'abc123', restartCount: 0 };
/** Write a complete, valid retained custody set for POD; `over` mutates one gate at a time. */
function markRetained(runDir, text, over = {}) {
  const w = (name, v) => fs.writeFileSync(path.join(runDir, name), typeof v === 'string' || Buffer.isBuffer(v) ? v : `${JSON.stringify(v)}\n`, { mode: 0o600 });
  const bytes = Buffer.isBuffer(text) ? text : Buffer.from(text);
  if (over.claim !== null) w('watch-owner.json', over.claim ?? { format: 1, runId: RUN, instance: 'dev-1', pid: 4242, processStartTicks: '777' });
  if (over.state !== null) w('watch-state.json', over.state ?? { format: 1, runId: RUN, instance: 'dev-1', state: 'running' });
  w(`logs-${POD}.log`, over.logBytes ?? bytes);
  if (over.meta !== null) w(`logs-${POD}.meta.json`, over.meta ?? { format: 1, uid: POD, name: ROW.name, node: 'n1', containerId: 'abc123', restartCount: 0, bytes: bytes.length, sha256: sha(bytes), state: 'complete' });
  w('watch.jsonl', over.watch ?? `${[{ ...ROW, ready: true, running: true }, { ...ROW, ready: false, running: false, deletionTimestamp: '2026-11-29T10:00:45Z', deletionGracePeriodSeconds: 45, terminated: { exitCode: 0, reason: 'Completed', finishedAt: '2026-11-29T10:00:05Z' } }].map((r) => JSON.stringify(r)).join('\n')}\n`);
}
const genText = (events = ['startup', 'draining', 'stopped'], gen = GEN) => `${events.map((e, i) => JSON.stringify({ event: e, generation: gen, ts: String((i + 1) * 3000000000) })).join('\n')}\n`;

test('retained custody: every gate refuses and a complete valid stream passes', async () => {
  const text = genText();
  const attempt = async (over, mutate, probe) => {
    const root = tmp();
    const runDir = path.join(root, '.offscreen', 'qualification', RUN);
    fs.mkdirSync(runDir, { recursive: true });
    const { a } = await adapters(root, { world: { pods: [] }, deps: probe ?? LIVE });
    markRetained(runDir, text, over);
    mutate?.(runDir);
    return { a, runDir };
  };
  const good = await attempt({});
  assert.equal((await good.a.logs.collect({ podUids: [POD], retainedOnly: true })).perUid[0].custody, 'running');
  assert.equal((await good.a.shutdown.collect({ podUid: POD, generation: GEN })).custody, 'running');
  const refused = async (name, code, over, mutate, probe) => {
    const r = await attempt(over, mutate, probe);
    await assert.rejects(r.a.logs.collect({ podUids: [POD], retainedOnly: true }), (e) => e.code === code, `logs ${name}`);
    await assert.rejects(r.a.shutdown.collect({ podUid: POD, generation: GEN }), (e) => e.code === code, `shutdown ${name}`);
  };
  await refused('state missing', 'watcher-state-invalid', { state: null });
  await refused('state malformed', 'watcher-state-invalid', { state: '{nope' });
  await refused('state invalid', 'watcher-invalid', { state: { format: 1, runId: RUN, instance: 'dev-1', state: 'invalid' } });
  await refused('claim malformed', 'watcher-claim-invalid', { claim: '{nope' });
  await refused('claim other run', 'watcher-claim-invalid', { claim: { format: 1, runId: POD, instance: 'dev-1', pid: 4242, processStartTicks: '777' } });
  await refused('dead claimant with valid-looking rows', 'watcher-not-live', {}, undefined, { watcherProcessDeps: { pidAlive: () => false } });
  await refused('reused pid', 'watcher-not-live', {}, undefined, { watcherProcessDeps: { pidAlive: () => true, readStartTicks: () => '778' } });
  await refused('meta absent', 'retained-meta-absent', { meta: null });
  await refused('meta pending', 'retained-incomplete', { meta: { format: 1, uid: POD, name: ROW.name, node: 'n1', containerId: 'abc123', restartCount: 0, bytes: 0, sha256: sha(''), state: 'pending' } });
  await refused('meta invalid', 'retained-incomplete', { meta: { format: 1, uid: POD, name: ROW.name, node: 'n1', containerId: 'abc123', restartCount: 0, bytes: 0, sha256: sha(''), state: 'invalid' } });
  await refused('meta other container', 'retained-meta-mismatch', { meta: { format: 1, uid: POD, name: ROW.name, node: 'n1', containerId: 'other', restartCount: 0, bytes: Buffer.byteLength(text), sha256: sha(text), state: 'complete' } });
  await refused('meta malformed', 'retained-meta-invalid', { meta: '{nope' });
  await refused('hash mismatch', 'retained-hash-mismatch', { logBytes: `${text} ` });
  const bad = Buffer.concat([Buffer.from(text), Buffer.from([0xff, 0xfe])]);
  await refused('invalid utf8 with matching hash', 'logs-invalid-utf8', { logBytes: bad, meta: { format: 1, uid: POD, name: ROW.name, node: 'n1', containerId: 'abc123', restartCount: 0, bytes: bad.length, sha256: sha(bad), state: 'complete' } });
  await refused('partial watch row', 'watch-malformed', { watch: '{"uid":"x"' });
  await refused('malformed watch json', 'watch-malformed', { watch: 'not json\n' });
  await refused('no terminal row', 'retained-no-terminal', { watch: `${JSON.stringify({ ...ROW, ready: true, running: true })}\n` });
  await refused('watch identity drift', 'watch-identity-conflict', { watch: `${JSON.stringify({ ...ROW, containerId: 'zzz', terminated: { exitCode: 0 } })}\n` });
  // generation: two startups
  const two = genText(['startup', 'stopped']) + genText(['startup'], 'gen-2');
  await refused('two generations', 'generation-unavailable', { logBytes: two, meta: { format: 1, uid: POD, name: ROW.name, node: 'n1', containerId: 'abc123', restartCount: 0, bytes: Buffer.byteLength(two), sha256: sha(two), state: 'complete' } });
  // closed-after-finalize keeps the historical evidence valid
  const closed = await attempt({ state: { format: 1, runId: RUN, instance: 'dev-1', state: 'closed-after-finalize' } }, undefined, { watcherProcessDeps: { pidAlive: () => false } });
  assert.equal((await closed.a.shutdown.collect({ podUid: POD, generation: GEN })).custody, 'closed-after-finalize');
  // legacy unmarked: shutdown history readable, never a fresh candidate for logs; an orphan marker refuses
  const legacy = await attempt({ claim: null, state: null, meta: null });
  assert.equal((await legacy.a.shutdown.collect({ podUid: POD, generation: GEN })).custody, 'legacy');
  await assert.rejects(legacy.a.logs.collect({ podUids: [POD], retainedOnly: true }), (e) => e.code === 'retained-unmarked');
  // live pod + retainedOnly never reads the live log
  const live = await adapters(tmp());
  await assert.rejects(live.a.logs.collect({ podUids: [POD], retainedOnly: true }));
  assert.ok(!live.k.calls.some((c) => c.argv.includes('logs')));
});

// ------------------------------------------------------------------ resources

test('cgroup measurement: paced samples, exact peak, bound memory.max, OOM/restart/throttle counters, identity rechecked', async () => {
  const root = tmp();
  let t = 0;
  const execs = [];
  const files = { '/proc/1/cgroup': '0::/\n', '/sys/fs/cgroup/memory.max': `${512 * MIB}\n`, '/sys/fs/cgroup/memory.peak': `${300 * MIB}\n`, '/sys/fs/cgroup/memory.events': 'low 0\nhigh 0\nmax 0\noom 0\noom_kill 0\n', '/sys/fs/cgroup/cpu.stat': 'usage_usec 5\nnr_periods 9\nnr_throttled 3\nthrottled_usec 77\n' };
  const exec = (argv) => {
    execs.push(argv);
    if (argv.length === 3) return ok(`${200 * MIB}\nanon 1\ninactive_file ${50 * MIB}\n`);
    return files[argv[1]] === undefined ? bad() : ok(files[argv[1]]);
  };
  const { a, k } = await adapters(root, { world: { exec }, deps: { nowMs: () => t, sleep: async (ms) => { t += ms; } } });
  await a.observe({});
  const cap = await a.metrics.capture({ podUid: POD, phase: 'idle', durationMs: 5000 });
  assert.equal(cap.samples.length, 5);
  assert.deepEqual(cap.samples.map((s) => s.tMs), [0, 1000, 2000, 3000, 4000]);
  assert.deepEqual(cap.samples[0], { tMs: 0, current: 200 * MIB, inactiveFile: 50 * MIB });
  assert.deepEqual([cap.peak, cap.memoryMax, cap.events, cap.restartCount, cap.cpu, cap.cgroup], [300 * MIB, 512 * MIB, { oom: 0, oom_kill: 0 }, 0, { nr_throttled: 3, throttled_usec: 77 }, { verified: true, path: '0::/' }]);
  assert.deepEqual(Q.evaluateMemory(cap, { limitBytes: 512 * MIB, requestBytes: 384 * MIB, ownerPermitsFallback: false, sampled: false }).ok, true);
  // every exec is a fixed read of cgroup files; no shell
  assert.ok(execs.every((e) => e[0] === 'cat' && e.slice(1).every((f) => f.startsWith('/sys/fs/cgroup/') || f === '/proc/1/cgroup')));
  // unbound cgroup, configured-limit mismatch, missing peak, unreadable counters are all non-verifying
  for (const [name, patch] of Object.entries({
    'nested cgroup path': { '/proc/1/cgroup': '0::/kubepods/x\n' }, 'limit mismatch': { '/sys/fs/cgroup/memory.max': `${768 * MIB}\n` },
    'unlimited': { '/sys/fs/cgroup/memory.max': 'max\n' },
  })) {
    Object.assign(files, patch);
    const c = await a.metrics.capture({ podUid: POD, phase: 'cold', durationMs: 0 });
    assert.equal(c.cgroup.verified, false, name);
    Object.assign(files, { '/proc/1/cgroup': '0::/\n', '/sys/fs/cgroup/memory.max': `${512 * MIB}\n` });
  }
  delete files['/sys/fs/cgroup/memory.peak'];
  await assert.rejects(a.metrics.capture({ podUid: POD, phase: 'cold', durationMs: 0 }), (e) => e.code === 'metrics-read-failed', 'a missing read is never silently accepted');
  files['/sys/fs/cgroup/memory.peak'] = `${300 * MIB}\n`;
  // the exact Pod must still exist with the same UID after measurement
  const swapped = await adapters(root, { world: { exec, podAfter: () => podJson(POD2) } });
  await assert.rejects(swapped.a.metrics.capture({ podUid: POD, phase: 'cold', durationMs: 0 }), (e) => e.code === 'pod-identity-changed');
  const deleting = await adapters(root, { world: { exec, podAfter: () => podJson(POD, { metadata: { deletionTimestamp: 'x' } }) } });
  await assert.rejects(deleting.a.metrics.capture({ podUid: POD, phase: 'cold', durationMs: 0 }), (e) => e.code === 'pod-identity-changed');
  void k;
});

// -------------------------------------------------------------------- shutdown

test('shutdown evidence comes from the retained watcher and exact process generation; missing evidence is never success', async () => {
  const root = tmp();
  const runDir = path.join(root, '.offscreen', 'qualification', RUN);
  fs.mkdirSync(runDir, { recursive: true });
  const { a, k } = await adapters(root);
  const watch = (rows) => fs.writeFileSync(path.join(runDir, 'watch.jsonl'), `${rows.map((r) => JSON.stringify({ uid: POD, name: `agent-worker-${POD.slice(-2)}`, node: 'n1', containerId: 'abc123', restartCount: 0, ...r })).join('\n')}\n`);
  const logs = (gen = GEN) => fs.writeFileSync(path.join(runDir, `logs-${POD}.log`), [{ event: 'startup', ts: '1' }, { event: 'ready', ts: '2' }, { event: 'draining', ts: '3000000000' }, { event: 'stopped', ts: '7000000000' }].map((e) => JSON.stringify({ ...e, generation: gen })).join('\n'));
  assert.equal(await a.shutdown.collect({ podUid: POD, generation: GEN }), null, 'no watcher record');
  watch([{ ready: true, running: true }, { ready: false, running: true, deletionTimestamp: '2026-11-29T10:00:45Z', deletionGracePeriodSeconds: 45 }, { ready: false, running: false, deletionTimestamp: '2026-11-29T10:00:45Z', deletionGracePeriodSeconds: 45, terminated: { exitCode: 0, reason: 'Completed', finishedAt: '2026-11-29T10:00:05Z' } }]);
  logs();
  const obs = await a.shutdown.collect({ podUid: POD, generation: GEN });
  assert.deepEqual(obs, { custody: 'legacy', sigtermBasis: 'application-draining-event', sigtermTs: '3000000000', readyDropTs: '3000000000', statusReadinessDropped: true, drainingObserved: true, stoppedObserved: true, appDurationMs: 4000, terminationMs: 5000, exitCode: 0, forcedKill: false, oomKilled: false });
  assert.deepEqual(Q.evaluateShutdown(obs), { ok: false, reasons: ['shutdown-custody:legacy'] }, 'legacy custody is never a fresh candidate PASS');
  assert.deepEqual(Q.evaluateShutdown({ ...obs, custody: 'running' }), { ok: true, reasons: [] });
  // wrong process generation: events are not attributed
  logs('other-gen');
  const wrong = await a.shutdown.collect({ podUid: POD, generation: GEN });
  assert.deepEqual([wrong.drainingObserved, wrong.stoppedObserved], [false, false]);
  assert.equal(Q.evaluateShutdown(wrong).ok, false);
  logs();
  // forced kill and OOM are classified
  watch([{ ready: false, running: true, deletionTimestamp: '2026-11-29T10:00:45Z', deletionGracePeriodSeconds: 45 }, { terminated: { exitCode: 137, reason: 'OOMKilled', finishedAt: '2026-11-29T10:00:50Z' } }]);
  const killed = await a.shutdown.collect({ podUid: POD, generation: GEN });
  assert.deepEqual([killed.forcedKill, killed.oomKilled, killed.terminationMs], [true, true, 50000]);
  assert.ok(Q.evaluateShutdown(killed).reasons.includes('forced-kill'));
  // readiness drop never observed independently
  watch([{ ready: true, running: true }, { terminated: { exitCode: 0, reason: 'Completed', finishedAt: '2026-11-29T10:00:05Z' }, deletionTimestamp: '2026-11-29T10:00:45Z', deletionGracePeriodSeconds: 45 }]);
  assert.equal((await a.shutdown.collect({ podUid: POD, generation: GEN })).statusReadinessDropped, false);
  void k;
});

test('shutdown falls back to the exact CRI container on a verified Kind node, read-only, when the Pod vanished first', async () => {
  const root = tmp();
  const runDir = path.join(root, '.offscreen', 'qualification', RUN);
  fs.mkdirSync(runDir, { recursive: true });
  const ID = { name: `agent-worker-${POD.slice(-2)}`, node: 'n1', containerId: 'abc123', restartCount: 0 };
  fs.writeFileSync(path.join(runDir, 'watch.jsonl'), `${JSON.stringify({ uid: POD, ...ID, ready: false, running: true, deletionTimestamp: '2026-11-29T10:00:45Z', deletionGracePeriodSeconds: 45 })}\n`);
  const goodStatus = { id: 'abc123', exitCode: 0, reason: 'Completed', finishedAt: '2026-11-29T10:00:04Z', labels: { 'io.kubernetes.pod.uid': POD, 'io.kubernetes.pod.namespace': 'offscreen-dev-1', 'io.kubernetes.container.name': 'agent-worker' } };
  const docker = (label, status = goodStatus) => recorder((command, argv) => {
    if (command !== 'docker') return undefined;
    if (argv[0] === 'inspect') return ok(`${label}\n`);
    if (argv[0] === 'exec') return ok(JSON.stringify({ status }));
    return undefined;
  });
  const good = docker('offscreen-dev');
  const { a } = await adapters(root, { deps: { run: good.run } });
  const obs = await a.shutdown.collect({ podUid: POD, generation: GEN, budgetMs: 30000 });
  assert.deepEqual([obs.exitCode, obs.terminationMs], [0, 4000]);
  assert.deepEqual(good.calls.map((c) => [c.command, c.argv.slice(0, 3)]), [['docker', ['inspect', '--format', '{{ index .Config.Labels "io.x-k8s.kind.cluster" }}']], ['docker', ['exec', 'n1', 'crictl']]]);
  assert.deepEqual(good.calls[1].argv, ['exec', 'n1', 'crictl', 'inspect', '--output', 'json', 'abc123']);
  assert.ok(good.calls.every((c) => c.opts.timeoutMs <= 30000));
  const refusal = async (d, code, over = {}) => {
    const w = await adapters(over.journal ? tmp() : root, { deps: { run: d.run }, ...over });
    await assert.rejects(w.a.shutdown.collect({ podUid: POD, generation: GEN }), (e) => e.code === code, code);
  };
  const foreign = docker('some-other-cluster');
  await refusal(foreign, 'cri-node-unverified');
  assert.equal(foreign.calls.length, 1, 'unverified node is never inspected');
  await refusal(docker('offscreen-dev', { ...goodStatus, id: 'other' }), 'cri-identity-mismatch');
  await refusal(docker('offscreen-dev', { ...goodStatus, labels: { ...goodStatus.labels, 'io.kubernetes.pod.uid': POD2 } }), 'cri-identity-mismatch');
  await refusal(docker('offscreen-dev', { ...goodStatus, labels: { ...goodStatus.labels, 'io.kubernetes.pod.namespace': 'other' } }), 'cri-identity-mismatch');
  await refusal(docker('offscreen-dev', { ...goodStatus, labels: { ...goodStatus.labels, 'io.kubernetes.container.name': 'sidecar' } }), 'cri-identity-mismatch');
  await refusal(docker('offscreen-dev', { ...goodStatus, labels: undefined }), 'cri-identity-mismatch');
  await refusal(docker('offscreen-dev', { id: 'abc123', labels: goodStatus.labels }), 'cri-not-terminated');
  // recorded node outside the admitted set is never inspected
  const off = docker('offscreen-dev');
  const offRoot = tmp();
  const offAdapters = await adapters(offRoot, { deps: { run: off.run }, journal: [{ type: 'stage-begin', stage: 'lean', pods: [tuple(POD, { node: 'n9' })], artifact: { nodes: { n1: {} } } }] });
  fs.writeFileSync(path.join(offRoot, '.offscreen', 'qualification', RUN, 'watch.jsonl'), `${JSON.stringify({ uid: POD, ...ID, node: 'n9', ready: false, running: true, deletionTimestamp: 'x' })}\n`);
  await assert.rejects(offAdapters.a.shutdown.collect({ podUid: POD, generation: GEN }), (e) => e.code === 'cri-node-not-admitted');
  assert.equal(off.calls.length, 0);
  // unavailable CRI refuses instead of inferring
  await refusal(recorder((command, argv) => (command === 'docker' && argv[0] === 'inspect' ? ok('offscreen-dev\n') : bad())), 'cri-unavailable');
});

// --------------------------------------------------------------- replay/evidence

test('replay: frozen image identity, host headroom, one bounded isolated docker run, no shell', async () => {
  const root = tmp();
  const docker = recorder((command, argv) => {
    if (argv[0] === 'image') return ok(`${CONFIG}\n`);
    if (argv[0] === 'run') return { ...ok('{"ok":true}\n'), durationMs: 1234 };
    return undefined;
  });
  const meminfo = (kb) => () => `MemTotal: 1 kB\nMemAvailable: ${kb} kB\n`;
  const { a } = await adapters(root, { deps: { run: docker.run, readMeminfo: meminfo(4 * 1024 * 1024) } });
  assert.equal(await a.replay.imageId(REF), CONFIG);
  assert.deepEqual(docker.calls[0], { command: 'docker', argv: ['image', 'inspect', '--format', '{{.Id}}', REF], opts: undefined });
  const command = Q.buildReplayCommand({ imageRef: REF, imageId: CONFIG, memoryBound: N.REPLAY_MEMORY_BOUND, expectBundleSha256: BUNDLE });
  const r = await a.replay.run({ command, stdin: '{"events":[]}' });
  assert.deepEqual([r.exitCode, r.timedOut, r.durationMs, r.stdout], [0, false, 1234, '{"ok":true}\n']);
  const call = docker.calls[1];
  assert.equal(call.command, 'docker');
  assert.deepEqual(call.argv, command.argv.slice(1));
  assert.deepEqual([call.opts.input, call.opts.timeoutMs], ['{"events":[]}', 60_000]);
  assert.ok(!call.argv.some((x) => ['-v', '--volume', '--mount', '--privileged', '-e', '--env', '-p'].includes(x)), 'no mounts, env, ports or privileges');
  // low host headroom and non-isolated commands refuse before any process starts
  const low = await adapters(root, { deps: { run: docker.run, readMeminfo: meminfo(1024 * 1024) } });
  await assert.rejects(low.a.replay.run({ command, stdin: 'x' }), (e) => e.code === 'replay-host-headroom');
  await assert.rejects(a.replay.run({ command: { argv: ['docker', 'run', '--rm', '-i', '--network', 'none', '--entrypoint', 'node', REF], timeoutMs: 1 }, stdin: 'x' }), (e) => e.code === 'replay-command-refused');
  await assert.rejects(a.replay.run({ command: { argv: ['docker', 'run', '--rm', '--network', 'none', '--entrypoint', 'node', CONFIG], timeoutMs: 1 }, stdin: 'x' }), (e) => e.code === 'replay-command-refused', 'no -i');
  await assert.rejects(a.replay.run({ command: { argv: ['sh', '-c', 'x'], timeoutMs: 1 }, stdin: 'x' }), (e) => e.code === 'replay-command-refused');
  assert.equal(docker.calls.length, 2);
  const timed = recorder(() => ({ ...ok(''), status: null, timedOut: true, durationMs: 60_001 }));
  const t = await adapters(root, { deps: { run: timed.run, readMeminfo: meminfo(4 * 1024 * 1024) } });
  const tr = await t.a.replay.run({ command, stdin: 'x' });
  assert.deepEqual([tr.exitCode, tr.timedOut], [null, true]);
  assert.ok(Q.evaluateReplay(tr, { workflowId: 'w' }, { bundleSha256: BUNDLE }).includes('replay-timeout'));
  const bad2 = await adapters(root, { deps: { run: recorder(() => bad()).run } });
  await assert.rejects(bad2.a.replay.imageId(REF), (e) => e.code === 'image-inspect-failed');
});

test('private evidence: 0600, atomic, never overwrites, failure propagates', async () => {
  const root = tmp();
  fs.mkdirSync(path.join(root, '.offscreen', 'qualification', RUN), { recursive: true });
  const { a } = await adapters(root);
  const file = await a.evidence.write({ overall: 'PASS' });
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { overall: 'PASS' });
  assert.deepEqual(fs.readdirSync(path.dirname(file)), ['journal.jsonl', 'receipt.json']);
  await assert.rejects(a.evidence.write({ overall: 'FAIL' }), (e) => e.code === 'receipt-exists');
  const noDir = await adapters(tmp(), { journal: false });
  await assert.rejects(noDir.a.evidence.write({}), (e) => e.code === 'ENOENT');
});

// ------------------------------------------------------- read-only discipline

test('every kubectl/docker verb the adapters can issue is read-only or the one isolated replay', async () => {
  const root = tmp();
  const runDir = path.join(root, '.offscreen', 'qualification', RUN);
  fs.mkdirSync(runDir, { recursive: true });
  fs.writeFileSync(path.join(runDir, 'watch.jsonl'), `${JSON.stringify({ uid: POD, name: `agent-worker-${POD.slice(-2)}`, node: 'n1', containerId: 'abc123', restartCount: 0, ready: false, running: true, deletionTimestamp: 'x' })}\n`);
  const world = kubeWorld({ exec: (argv) => (argv.length === 3 ? ok(`${MIB}\ninactive_file 1\n`) : ok('0::/\n')) });
  const docker = recorder((command, argv) => (command === 'docker' ? (argv[0] === 'inspect' ? ok('offscreen-dev\n') : ok(JSON.stringify({ status: { id: 'abc123', exitCode: 0, finishedAt: '2026-11-29T10:00:04Z', labels: { 'io.kubernetes.pod.uid': POD, 'io.kubernetes.pod.namespace': 'offscreen-dev-1', 'io.kubernetes.container.name': 'agent-worker' } } }))) : world.run(command, argv)));
  const { a } = await adapters(root, { deps: { run: docker.run, readMeminfo: () => 'MemAvailable: 99999999 kB' } });
  await a.observe({});
  await a.logs.collect({ podUids: [POD] });
  await a.metrics.capture({ podUid: POD, phase: 'cold', durationMs: 0 });
  unseed(runDir); // the historical shutdown read (including the CRI fallback) works on the unmarked run directory
  fs.writeFileSync(path.join(runDir, 'watch.jsonl'), `${JSON.stringify({ uid: POD, name: `agent-worker-${POD.slice(-2)}`, node: 'n1', containerId: 'abc123', restartCount: 0, ready: false, running: true, deletionTimestamp: 'x' })}\n`);
  await a.shutdown.collect({ podUid: POD, generation: GEN });
  await a.replay.imageId(REF);
  const kinds = new Set(docker.calls.map((c) => (c.command === 'kubectl' ? `kubectl:${verbOf(c.argv)}` : `docker:${c.argv[0]}`)));
  const allowed = new Set(['kubectl:get', 'kubectl:logs', 'kubectl:exec', 'docker:inspect', 'docker:exec', 'docker:image']);
  for (const k of kinds) assert.ok(allowed.has(k), `unexpected verb ${k}`);
  const text = JSON.stringify(docker.calls);
  for (const forbidden of ['scale', 'delete', 'patch', 'apply', 'rollout', 'edit', 'replace', 'create', '--force', 'port-forward']) {
    assert.ok(!docker.calls.some((c) => c.argv.includes(forbidden)), forbidden);
  }
  void text;
  assert.ok(docker.calls.filter((c) => c.command === 'kubectl').every((c) => c.argv[0] === '--context' && c.argv[1] === N.CONTEXT), 'explicit context on every kubectl call');
  assert.ok(docker.calls.filter((c) => c.argv.includes('exec') && c.command === 'kubectl').every((c) => c.argv.includes('-c') && c.argv.includes('agent-worker') && c.argv.includes('--')), 'exec is container-scoped with a fixed argv');
});

// ----------------------------------------------------------------------- git

test('git ignore check: ignored, not ignored and failure are three distinct results', async () => {
  const root = tmp();
  const mk = (status) => N.createNativeAdapters({ instance: 'dev-1', runId: RUN, stage: 'initial' }, { repoRoot: root, run: kubeWorld().run, runSync: () => ({ status }), owners: baseOwners({ root }), app });
  assert.equal((await mk(0)).isGitIgnored(path.join(root, '.offscreen', 'qualification', RUN)), true);
  assert.equal((await mk(1)).isGitIgnored(path.join(root, '.offscreen', 'qualification', RUN)), false);
  const failing = await mk(128);
  assert.throws(() => failing.isGitIgnored('x'), (e) => e.code === 'git-check-ignore-failed');
});

// -------------------------------------------------------------------- watcher

function fakeSpawn() {
  const procs = [];
  const spawn = (command, argv, opts) => {
    const handlers = {};
    const out = { on: (ev, fn) => { handlers[`out:${ev}`] = fn; } };
    const proc = { command, argv, opts, killed: [], stdout: out, on: (ev, fn) => { handlers[ev] = fn; }, kill: (s) => { proc.killed.push(s); return true; }, emit: (text) => handlers['out:data']?.(Buffer.from(text)), close: (code = 0) => handlers.close?.(code) };
    procs.push(proc);
    return proc;
  };
  return { spawn, procs };
}

test('watcher arguments are strict and authorization is judged first', () => {
  const good = ['--instance', 'dev-1', '--run-id', RUN, '--authorize-live', W.AUTHORIZATION_TOKEN];
  assert.deepEqual(W.parseArgs(good), { instance: 'dev-1', runId: RUN });
  for (const argv of [good.slice(0, 4), [...good, '--stage', 'lean'], good.map((x) => (x === 'dev-1' ? 'dev-0' : x)), good.map((x) => (x === RUN ? 'nope' : x)), ['--instance', 'dev-1', '--instance', 'dev-2', '--authorize-live', W.AUTHORIZATION_TOKEN], good.map((x) => (x === W.AUTHORIZATION_TOKEN ? 'yes' : x))]) {
    assert.throws(() => W.parseArgs(argv), (e) => e instanceof W.WatchError);
  }
});

// -------------------------------------------------- end to end with the driver

test('the driver builds native adapters only through the factory and refuses on construction failure', async () => {
  const r = await Q.main(['--instance', 'dev-1', '--run-id', RUN, '--stage', 'initial', '--authorize-live', 'worker-runtime-e1'], async () => { throw new N.NativeAdapterError('foreign-checkout'); });
  assert.deepEqual([r.exitCode, JSON.parse(r.line)], [1, { refused: 'foreign-checkout' }]);
});

// ------------------------------------------------------- T01 process custody

const parkedOver = (root, extra = {}) => ({ root, record: record({ phase: 'parked' }), pods: [], verdict: { state: 'parked', required: true, ok: true, reasons: [], podUids: [] }, deployment: { ...deploymentJson(), spec: { ...deploymentJson().spec, replicas: 0 } }, ...extra });
const stoppedOf = async (root, { ownerOver = {}, world = {} } = {}) => {
  const killed = [];
  const orig = process.kill;
  process.kill = (...a) => { killed.push(a); throw new Error('signal attempted'); };
  try {
    const { a } = await adapters(root, { ownerOver: parkedOver(root, ownerOver), world: { pods: [], ...world } });
    const f = await a.observe({});
    assert.deepEqual(killed, [], 'observation never signals');
    return f;
  } finally { process.kill = orig; }
};

test('T01 parked with both original processes gone, zero replicas and free ports is the only processesStopped true', async () => {
  const f = await stoppedOf(tmp());
  assert.deepEqual([f.owned.processesStopped, f.custody], [true, { pending: false, lockHeld: false }]);
  const cases = [Q.parkCustodyReasons(f)];
  assert.deepEqual(cases, [[]]);
});

test('T01 a v2 active session with a null lease never yields processesStopped, even with both pids gone', async () => {
  const root = tmp();
  const active = parkedSession(root, { parked: undefined, released: undefined, stopped: undefined });
  const gone = await stoppedOf(root, { ownerOver: { session: active, procs: {} } });
  assert.equal(gone.owned.processesStopped, false);
  const live = await stoppedOf(root, { ownerOver: { session: active, procs: { 111: '1000' } } });
  assert.equal(live.owned.processesStopped, false);
});

test('T01 missing, corrupt or unreadable session, or a parked session whose process is live, is never stopped', async () => {
  const root = tmp();
  assert.equal((await stoppedOf(root, { ownerOver: { session: null } })).owned.processesStopped, false, 'missing session is not promoted to parked');
  assert.equal((await stoppedOf(root, { ownerOver: { sessionThrows: true } })).owned.processesStopped, false, 'corrupt/unreadable session');
  assert.equal((await stoppedOf(root, { ownerOver: { procs: { 111: '1000' } } })).owned.processesStopped, false, 'live original tilt');
  assert.equal((await stoppedOf(root, { ownerOver: { procs: { 222: '2000' } } })).owned.processesStopped, false, 'live original forward');
  assert.equal((await stoppedOf(root, { ownerOver: { session: parkedSession(root, { parkIncomplete: true }) } })).owned.processesStopped, false, 'incomplete park');
  assert.equal((await stoppedOf(root, { ownerOver: { session: parkedSession(root, { pid: 'x' }) } })).owned.processesStopped, false, 'malformed process identity');
  const unknown = await stoppedOf(root, { ownerOver: { procs: {} } });
  assert.equal(unknown.owned.processesStopped, true, 'control: same fixture with both gone is stopped');
  assert.equal((await stoppedOf(root, { ownerOver: { processDeps: { pidAlive: () => null, readStartTicks: () => null } } })).owned.processesStopped, false, 'unknown process probe');
});

test('T01 stale nonparked PIDs, foreign owner or namespace and pending spawn refuse', async () => {
  const root = tmp();
  const stale = parkedSession(root, { parked: false, released: false, stopped: false });
  assert.equal((await stoppedOf(root, { ownerOver: { session: stale, procs: {} } })).owned.processesStopped, false, 'stale nonparked');
  assert.equal((await stoppedOf(root, { ownerOver: { session: parkedSession(root, { namespace: 'offscreen-dev-9' }) } })).owned.processesStopped, false, 'foreign namespace session');
  assert.equal((await stoppedOf(root, { ownerOver: { session: parkedSession(root, { checkoutPath: '/elsewhere' }) } })).owned.processesStopped, false, 'foreign checkout session');
  await assert.rejects(stoppedOf(root, { ownerOver: { ownerExtra: { namespace: 'offscreen-dev-9' } } }), (e) => e.code === 'slot-identity', 'foreign owner namespace is refused outright');
  assert.equal((await stoppedOf(root, { ownerOver: { session: parkedSession(root, { gamePort: 4000 }) } })).owned.processesStopped, false, 'port scope mismatch');
  assert.equal((await stoppedOf(root, { ownerOver: { record: record({ phase: 'spawning' }) } })).owned.processesStopped, false, 'pending optional record');
});

test('T01 a reused historical parked PID is not a live owned process, is never signalled and still counts as stopped', async () => {
  const root = tmp();
  const f = await stoppedOf(root, { ownerOver: { procs: { 111: '9999', 222: '8888' } } });
  assert.equal(f.owned.processesStopped, true);
  const nonparked = parkedSession(root, { parked: false, released: false, stopped: false });
  assert.equal((await stoppedOf(root, { ownerOver: { session: nonparked, procs: { 111: '9999' } } })).owned.processesStopped, false, 'reused nonparked never passes');
});

test('T01 occupied or unknown loopback port, nonzero or unobserved legacy replicas and live optional UID refuse', async () => {
  const root = tmp();
  assert.equal((await stoppedOf(root, { ownerOver: { occupied: [GAME_PORT] } })).owned.processesStopped, false, 'game port occupied');
  assert.equal((await stoppedOf(root, { ownerOver: { occupied: [TILT_PORT] } })).owned.processesStopped, false, 'tilt port occupied');
  assert.equal((await stoppedOf(root, { ownerOver: { probePort: async () => { throw new Error('probe'); } } })).owned.processesStopped, false, 'probe throws');
  assert.equal((await stoppedOf(root, { ownerOver: { probePort: async () => undefined } })).owned.processesStopped, false, 'probe unknown');
  const six = (spec) => ({ items: [...CANON6, 'agent-worker'].map((n) => ({ metadata: { name: n, uid: `uid-${n}` }, spec })) });
  assert.equal((await stoppedOf(root, { world: { deploymentItems: six({ replicas: 1 }) } })).owned.processesStopped, false, 'a legacy replica running');
  assert.equal((await stoppedOf(root, { world: { deploymentItems: six({}) } })).owned.processesStopped, false, 'legacy replicas unobserved');
  assert.equal((await stoppedOf(root, { ownerOver: { pods: [podJson(POD)] }, world: { pods: [podJson(POD)] } })).owned.processesStopped, false, 'optional Pod present');
  assert.equal((await stoppedOf(root, { ownerOver: { deployment: deploymentJson() } })).owned.processesStopped, false, 'selected optional UID not at zero');
  assert.equal((await stoppedOf(root, { ownerOver: { deployment: { ...deploymentJson(), metadata: { uid: 'other', name: 'agent-worker' }, spec: { ...deploymentJson().spec, replicas: 0 } } } })).owned.processesStopped, false, 'different optional UID');
  const never = await stoppedOf(root, { ownerOver: { record: null, deployment: null } });
  assert.equal(never.owned.processesStopped, true, 'never-selected optional role with an ordinarily parked owner is valid');
});

test('T01 lock probe: only a successful acquire and release is free; throwing release or malformed lock is held', async () => {
  const root = tmp();
  assert.equal((await stoppedOf(root)).custody.lockHeld, false);
  const release = async (acquireLock) => (await (await adapters(root, { ownerOver: parkedOver(root) })).a.observe({}), (await N.createNativeAdapters({ instance: 'dev-1', runId: RUN, stage: 'lean' }, { repoRoot: root, run: kubeWorld({ pods: [] }).run, runSync: () => ({ status: 0, stdout: '' }), owners: { ...baseOwners(parkedOver(root)), acquireLock }, app })).observe({}));
  assert.equal((await release(() => ({ release() { throw new Error('x'); } }))).custody.lockHeld, true);
  assert.equal((await release(() => ({}))).custody.lockHeld, true);
  assert.equal((await release(() => undefined)).custody.lockHeld, true);
});

test('T01 observation does not mutate the registry or the session', async () => {
  const root = tmp();
  const owners = baseOwners(parkedOver(root));
  const before = JSON.stringify([owners.readRegistry(), owners.readSession()]);
  fs.mkdirSync(path.dirname(jfile(root)), { recursive: true });
  fs.writeFileSync(jfile(root), '', { mode: 0o600 });
  const a = await N.createNativeAdapters({ instance: 'dev-1', runId: RUN, stage: 'lean' }, { repoRoot: root, run: kubeWorld({ pods: [] }).run, runSync: () => ({ status: 0, stdout: '' }), owners, app });
  await a.observe({});
  assert.equal(JSON.stringify([owners.readRegistry(), owners.readSession()]), before);
});

// ------------------------------------------------- T02 journal-hydrated identity fences

const podNamed = (uid, over = {}) => podJson(uid, over);
const withWorld = (pods, extra = {}) => ({ world: { pods, ...extra }, ownerOver: { pods } });

test('T02 a journaled C1 refuses C2, restart, node and generation drift in a freshly constructed adapter', async () => {
  const journal = [{ type: 'stage-begin', stage: 'lean', pods: [tuple(POD)] }, { type: 'stage-end', stage: 'lean', pods: [tuple(POD)] }];
  const drifts = {
    'new container': { cs: { containerID: 'containerd://other' } },
    'restart count': { cs: { restartCount: 1 } },
  };
  for (const [name, over] of Object.entries(drifts)) {
    const pod = podNamed(POD, over);
    const fresh = await adapters(tmp(), { journal, ...withWorld([pod]) });
    await assert.rejects(fresh.a.observe({}), (e) => e.code === 'pod-identity-drift', `observe ${name}`);
    await assert.rejects(fresh.a.logs.collect({ podUids: [POD] }), (e) => e.code === 'pod-identity-changed', `logs ${name}`);
    await assert.rejects(fresh.a.metrics.capture({ podUid: POD, phase: 'cold', durationMs: 0 }), (e) => e.code === 'pod-identity-changed', `metrics ${name}`);
    assert.ok(!fresh.k.calls.some((c) => c.argv.includes('logs') || c.argv.includes('exec')), `no log/exec credited for ${name}`);
  }
  const moved = podNamed(POD);
  moved.spec.nodeName = 'n2';
  const nodeAdapter = await adapters(tmp(), { journal, ...withWorld([moved]) });
  await assert.rejects(nodeAdapter.a.observe({}), (e) => ['pod-identity-drift', 'pod-node-not-admitted'].includes(e.code));
  await assert.rejects(nodeAdapter.a.logs.collect({ podUids: [POD] }), (e) => e.code === 'pod-identity-changed');
  // same container, but the application generation differs from the frozen one
  const gen = await adapters(tmp(), { journal, ...withWorld([podNamed(POD)], { logs: `${JSON.stringify({ event: 'startup', generation: 'gen-2', ts: '1' })}\n` }) });
  await assert.rejects(gen.a.observe({}), (e) => e.code === 'pod-identity-drift');
  // control: the unchanged tuple passes in independent invocations from the journal alone
  for (let i = 0; i < 2; i += 1) {
    const same = await adapters(tmp(), { journal, ...withWorld([podNamed(POD)]) });
    const f = await same.a.observe({});
    assert.deepEqual(f.pods.map((p) => [p.uid, p.name, p.node, p.containerId, p.restartCount, p.generation]), [[POD, `agent-worker-${POD.slice(-2)}`, 'n1', 'abc123', 0, GEN]]);
    assert.equal((await same.a.logs.collect({ podUids: [POD] })).events.length, 2);
  }
});

test('T02 a name reused by a new UID refuses; a permitted new UID leaves the prior C1 available for shutdown', async () => {
  const journal = [{ type: 'stage-begin', stage: 'lean', pods: [tuple(POD)] }, { type: 'stage-end', stage: 'lean', pods: [tuple(POD)] }];
  const reused = podNamed(POD2, { metadata: { name: podNamed(POD).metadata.name } });
  const w = await adapters(tmp(), { journal, ...withWorld([reused]) });
  await assert.rejects(w.a.observe({}), (e) => e.code === 'pod-name-reused');
  // planned replacement: C1 is gone, a new UID with its own name is frozen on first observation
  const root = tmp();
  const rep = await adapters(root, { journal, ...withWorld([podNamed(POD2)]) });
  const f = await rep.a.observe({});
  assert.deepEqual(f.pods.map((p) => [p.uid, p.generation, p.containerId]), [[POD2, GEN, 'abc123']]);
  assert.equal((await rep.a.metrics.capture({ podUid: POD2, phase: 'cold', durationMs: 0 }).catch((e) => e.code)), 'metrics-read-failed', 'new UID is usable only through the exact bracket (exec fixture absent)');
  const runDir = path.join(root, '.offscreen', 'qualification', RUN);
  unseed(runDir); // historical shutdown evidence of the replaced C1 is read from the unmarked run directory
  const ID = { name: `agent-worker-${POD.slice(-2)}`, node: 'n1', containerId: 'abc123', restartCount: 0 };
  fs.writeFileSync(path.join(runDir, 'watch.jsonl'), `${[{ ready: true, running: true }, { ready: false, running: true, deletionTimestamp: '2026-11-29T10:00:45Z', deletionGracePeriodSeconds: 45 }, { terminated: { exitCode: 0, reason: 'Completed', finishedAt: '2026-11-29T10:00:05Z' }, deletionTimestamp: '2026-11-29T10:00:45Z', deletionGracePeriodSeconds: 45 }].map((r) => JSON.stringify({ uid: POD, ...ID, ...r })).join('\n')}\n`);
  const obs = await rep.a.shutdown.collect({ podUid: POD, generation: GEN });
  assert.equal(obs.exitCode, 0);
  // conflicting restart/identity in a watcher row refuses
  fs.writeFileSync(path.join(runDir, 'watch.jsonl'), `${JSON.stringify({ uid: POD, ...ID, restartCount: 1, terminated: { exitCode: 0, finishedAt: '2026-11-29T10:00:05Z' } })}\n`);
  await assert.rejects(rep.a.shutdown.collect({ podUid: POD, generation: GEN }), (e) => e.code === 'watch-identity-conflict');
  await assert.rejects(rep.a.shutdown.collect({ podUid: POD, generation: 'other' }), (e) => e.code === 'generation-mismatch');
});

test('T02 malformed, inconsistent, partial or unreadable journals refuse; nothing passes from an in-memory map alone', async () => {
  const bads = {
    'missing tuple field': [{ type: 'stage-begin', stage: 'lean', pods: [tuple(POD, { containerId: undefined })] }],
    'bad restart count': [{ type: 'stage-begin', stage: 'lean', pods: [tuple(POD, { restartCount: -1 })] }],
    'repeated uid with another container': [{ type: 'stage-begin', stage: 'lean', pods: [tuple(POD)] }, { type: 'stage-end', stage: 'lean', pods: [tuple(POD, { containerId: 'zzz' })], halt: true }],
    'repeated uid with another generation': [{ type: 'stage-begin', stage: 'lean', pods: [tuple(POD)] }, { type: 'stage-begin', stage: 'lean', attempt: 2, pods: [tuple(POD, { generation: 'g2' })] }],
    'foreign run id': [{ type: 'stage-begin', stage: 'lean', runId: '99999999-9999-4999-8999-999999999999', pods: [tuple(POD)] }],
    'duplicate row': [{ type: 'stage-begin', stage: 'lean', pods: [tuple(POD), tuple(POD)] }],
    'no pods array': [{ type: 'stage-end', stage: 'lean', fence: { context: 'x' } }],
  };
  for (const [name, journal] of Object.entries(bads)) {
    const w = await adapters(tmp(), { journal: journal.map((r) => ({ ...r })), ...withWorld([podNamed(POD)]) });
    await assert.rejects(w.a.observe({}), (e) => /^journal-/.test(e.code), name);
    await assert.rejects(w.a.logs.collect({ podUids: [POD] }), (e) => /^journal-/.test(e.code), name);
    await assert.rejects(w.a.shutdown.collect({ podUid: POD, generation: GEN }), (e) => /^journal-/.test(e.code), name);
  }
  // an unobserved stage-end carries no identity and does not rescue anything
  const unobs = await adapters(tmp(), { journal: [{ type: 'stage-end', stage: 'lean', fence: { unobserved: true, reason: 'x' } }], ...withWorld([podNamed(POD)]) });
  await unobs.a.observe({});
  // unreadable and partial journals
  const missing = await adapters(tmp(), { journal: false, ...withWorld([podNamed(POD)]) });
  await assert.rejects(missing.a.observe({}), (e) => e.code === 'journal-unreadable');
  const partialRoot = tmp();
  const partial = await adapters(partialRoot, { journal: [{ type: 'stage-begin', stage: 'lean', pods: [tuple(POD)] }], ...withWorld([podNamed(POD)]) });
  fs.appendFileSync(jfile(partialRoot), '{"v":1,"n":1');
  await assert.rejects(partial.a.observe({}), (e) => e.code === 'journal-partial-trailing-record');
  await assert.rejects(partial.a.logs.collect({ podUids: [POD] }), (e) => e.code === 'journal-partial-trailing-record');
  // in-memory only: adapter 1 first-observes POD (journal empty); a new adapter on the same journal knows nothing
  const root = tmp();
  const one = await adapters(root, { journal: [], ...withWorld([podNamed(POD)]) });
  assert.equal((await one.a.observe({})).pods[0].generation, GEN);
  assert.equal((await one.a.logs.collect({ podUids: [POD] })).events.length, 2, 'same invocation, first observation');
  const two = await adapters(root, { ...withWorld([podNamed(POD)]) });
  await assert.rejects(two.a.logs.collect({ podUids: [POD] }), (e) => e.code === 'pod-unknown');
  await assert.rejects(two.a.shutdown.collect({ podUid: POD, generation: GEN }), (e) => e.code === 'pod-unknown');
  // a drifted live Pod is refused even in the adapter that first-observed the old container
  const drift = podNamed(POD, { cs: { containerID: 'containerd://c2' } });
  const k = kubeWorld({ pods: [podNamed(POD)] });
  let swap = false;
  const run = async (command, argv) => (swap && argv.includes('pod') ? ok(JSON.stringify(drift)) : k.run(command, argv));
  const sticky = await adapters(tmp(), { journal: [], deps: { run }, ownerOver: { pods: [podNamed(POD)] } });
  await sticky.a.observe({});
  swap = true;
  await assert.rejects(sticky.a.logs.collect({ podUids: [POD] }), (e) => e.code === 'pod-identity-changed');
});

test('T02 metrics before/after drift invalidates the whole capture; reads are bounded by the remaining budget', async () => {
  const exec = (argv) => (argv.length === 3 ? ok(`${MIB}\ninactive_file 1\n`) : ok(argv[1] === '/proc/1/cgroup' ? '0::/\n' : argv[1].endsWith('memory.max') ? `${512 * MIB}\n` : argv[1].endsWith('memory.events') ? 'oom 0\noom_kill 0\n' : argv[1].endsWith('cpu.stat') ? 'nr_throttled 0\nthrottled_usec 0\n' : `${MIB}\n`));
  for (const [name, after] of Object.entries({ container: { cs: { containerID: 'containerd://c2' } }, restart: { cs: { restartCount: 1 } }, uid: null })) {
    let n = 0;
    const w = await adapters(tmp(), { world: { exec, podAfter: () => { n += 1; return n === 1 ? podJson(POD) : podJson(after === null ? POD2 : POD, after ?? {}); } } });
    await assert.rejects(w.a.metrics.capture({ podUid: POD, phase: 'cold', durationMs: 0, budgetMs: 8000 }), (e) => e.code === 'pod-identity-changed', name);
    assert.ok(w.k.calls.filter((c) => c.argv.includes('exec')).every((c) => c.opts.timeoutMs <= 8000));
  }
  const ok1 = await adapters(tmp(), { world: { exec } });
  assert.equal((await ok1.a.metrics.capture({ podUid: POD, phase: 'cold', durationMs: 0 })).cgroup.verified, true);
  // truncated or timed-out read, and an exhausted budget, are never silently accepted
  for (const patch of [{ truncated: true }, { timedOut: true }]) {
    const k = kubeWorld({ exec });
    const run = async (command, argv) => (argv.includes('exec') ? { ...ok('0::/\n'), ...patch } : k.run(command, argv));
    const w = await adapters(tmp(), { deps: { run } });
    await assert.rejects(w.a.metrics.capture({ podUid: POD, phase: 'cold', durationMs: 0 }), (e) => e.code === 'metrics-read-failed');
  }
  const expired = await adapters(tmp(), { world: { exec }, deps: { nowMs: () => 1000 } });
  await assert.rejects(expired.a.metrics.capture({ podUid: POD, phase: 'cold', durationMs: 0, budgetMs: 0 }), (e) => e.code === 'window-exhausted');
});

// ------------------------------------------------------------ H03 native watcher custody discriminators

const CUSTODY_RUN = (root) => path.join(root, '.offscreen', 'qualification', RUN);
const writeJson = (root, name, v) => fs.writeFileSync(path.join(CUSTODY_RUN(root), name), typeof v === 'string' ? v : `${JSON.stringify(v)}\n`, { mode: 0o600 });
const stateRec = (state) => ({ format: 1, runId: RUN, instance: 'dev-1', state });
const POD_ID = { uid: POD, name: `agent-worker-${POD.slice(-2)}`, node: 'n1', containerId: 'abc123', restartCount: 0 };
const podMeta = (state = 'pending', over = {}) => ({ format: 1, ...POD_ID, bytes: 0, sha256: sha(''), state, ...over });
/** Valid live custody for one serving Pod; each `over` key replaces or (null) removes one file. */
function liveCustody(root, over = {}) {
  fs.mkdirSync(CUSTODY_RUN(root), { recursive: true });
  const put = (name, v, dflt) => { if (v === null) return; writeJson(root, name, v ?? dflt); };
  put('watch-owner.json', over.claim, { format: 1, runId: RUN, instance: 'dev-1', pid: 4242, processStartTicks: '777' });
  put('watch-state.json', over.state, stateRec('running'));
  put('watch.jsonl', over.watch, `${JSON.stringify({ ...POD_ID, ready: true, running: true })}\n`);
  put(`logs-${POD}.meta.json`, over.meta, podMeta());
}
/** Raw adapter (no fixture seeding): the test controls every custody gate. */
const rawAdapter = (root, { stage = 'lean', world = {}, deps = {}, journal } = {}) => {
  fs.mkdirSync(CUSTODY_RUN(root), { recursive: true });
  const f = path.join(CUSTODY_RUN(root), 'journal.jsonl');
  if (!fs.existsSync(f)) fs.writeFileSync(f, journalText(journal ?? [{ type: 'stage-begin', stage: 'lean', pods: [tuple(POD)] }]), { mode: 0o600 });
  const k = kubeWorld(world);
  return NRaw.createNativeAdapters({ instance: 'dev-1', runId: RUN, stage }, { repoRoot: root, run: k.run, runSync: () => ({ status: 0, stdout: '', stderr: '' }), owners: baseOwners({ root }), app, sleep: async () => {}, watcherProcessDeps: LIVE_PROC, ...deps }).then((a) => ({ a, k }));
};
const boundaries = {
  observe: (a) => a.observe({ phase: 'before', stage: 'lean' }),
  'live logs': (a) => a.logs.collect({ podUids: [POD], budgetMs: 5000 }),
  metrics: (a) => a.metrics.capture({ podUid: POD, phase: 'cold', durationMs: 0 }),
};

test('H03 watcher: every non-initial observation and live evidence boundary needs a live exact running watcher', async () => {
  const gates = {
    'no custody at all': [{ claim: null, state: null, meta: null, watch: null }, 'watcher-missing'],
    'claim without state': [{ state: null }, 'watcher-state-invalid'],
    'malformed claim': [{ claim: '{nope' }, 'watcher-claim-invalid'],
    'invalid state': [{ state: stateRec('invalid') }, 'watcher-invalid'],
    'closed after finalize is never fresh': [{ state: stateRec('closed-after-finalize') }, 'watcher-not-running'],
  };
  for (const [name, [over, code]] of Object.entries(gates)) {
    for (const [bname, call] of Object.entries(boundaries)) {
      const root = tmp();
      liveCustody(root, over);
      const { a } = await rawAdapter(root);
      await assert.rejects(call(a), (e) => e.code === code, `${name} / ${bname}`);
    }
  }
  const dead = { pidAlive: () => false, readStartTicks: () => null };
  const reused = { pidAlive: () => true, readStartTicks: () => '778' };
  for (const [name, probe] of [['dead claimant', dead], ['reused pid', reused]]) {
    for (const [bname, call] of Object.entries(boundaries)) {
      const root = tmp();
      liveCustody(root);
      const { a } = await rawAdapter(root, { deps: { watcherProcessDeps: probe } });
      await assert.rejects(call(a), (e) => e.code === 'watcher-not-live', `${name} / ${bname}`);
    }
  }
  // positive: a live running watcher with the serving row and a pending or complete marker passes every boundary
  for (const state of ['pending', 'complete']) {
    const root = tmp();
    liveCustody(root, { meta: podMeta(state) });
    const { a } = await rawAdapter(root, { world: { exec: (argv) => (argv.length === 3 ? ok(`${MIB}\ninactive_file 1\n`) : ok('0::/\n')) } });
    assert.equal((await a.observe({ phase: 'before', stage: 'lean' })).pods[0].uid, POD, state);
    assert.equal((await a.logs.collect({ podUids: [POD], budgetMs: 5000 })).events.length > 0, true);
    assert.equal((await a.metrics.capture({ podUid: POD, phase: 'cold', durationMs: 0 })).podUid, POD);
  }
  // initial is the only pre-watcher exemption
  const root = tmp();
  const { a } = await rawAdapter(root, { stage: 'initial', world: { pods: [] }, deps: { owners: baseOwners({ root, pods: [], record: null }) } });
  assert.equal((await a.observe({ phase: 'before', stage: 'initial' })).pods.length, 0);
});

test('H03 watcher: custody that fails during the boundary is refused by the after check', async () => {
  const flip = async (trigger, name, call) => {
    const root = tmp();
    liveCustody(root);
    const base = kubeWorld({ exec: (argv) => (argv.length === 3 ? ok(`${MIB}\ninactive_file 1\n`) : ok('0::/\n')) });
    let flipped = false;
    const run = recorder((command, argv, opts) => {
      if (!flipped && trigger(argv)) { flipped = true; writeJson(root, 'watch-state.json', stateRec('invalid')); }
      return base.run(command, argv, opts);
    });
    const { a } = await rawAdapter(root, { deps: { run: run.run } });
    await assert.rejects(call(a), (e) => e.code === 'watcher-invalid', name);
    assert.ok(flipped, `${name}: the failure was injected inside the boundary`);
  };
  await flip((argv) => argv.includes('namespace'), 'observe', boundaries.observe);
  await flip((argv) => argv.includes('logs'), 'live logs', boundaries['live logs']);
  await flip((argv) => argv.includes('exec'), 'metrics', boundaries.metrics);
  // a claimant that dies after the read began
  const root = tmp();
  liveCustody(root);
  let alive = true;
  const base = kubeWorld();
  const run = recorder((command, argv, opts) => { if (argv.includes('logs')) alive = false; return base.run(command, argv, opts); });
  const { a } = await rawAdapter(root, { deps: { run: run.run, watcherProcessDeps: { pidAlive: () => alive, readStartTicks: () => '777' } } });
  await assert.rejects(a.logs.collect({ podUids: [POD], budgetMs: 5000 }), (e) => e.code === 'watcher-not-live');
});

test('H03 watcher: serving admission needs the matching watch row and follower marker for each serving incarnation', async () => {
  const row = (over = {}) => `${JSON.stringify({ ...POD_ID, ready: true, running: true, ...over })}\n`;
  const cases = {
    'no watch file': [{ watch: null }, 'watcher-row-missing'],
    'row for another uid only': [{ watch: row({ uid: POD2 }) }, 'watcher-row-missing'],
    'row for the same name with another container': [{ watch: row({ containerId: 'zzz' }) }, 'watch-identity-conflict'],
    'row for another restart count': [{ watch: row({ restartCount: 1 }) }, 'watch-identity-conflict'],
    'malformed watch row': [{ watch: '{"uid"' }, 'watch-malformed'],
    'marker absent': [{ meta: null }, 'retained-meta-absent'],
    'marker malformed': [{ meta: '{nope' }, 'retained-meta-invalid'],
    'marker invalid': [{ meta: podMeta('invalid') }, 'watcher-follower-invalid'],
    'marker for another container': [{ meta: podMeta('pending', { containerId: 'zzz' }) }, 'retained-meta-mismatch'],
    'marker for another node': [{ meta: podMeta('pending', { node: 'n2' }) }, 'retained-meta-mismatch'],
  };
  for (const [name, [over, code]] of Object.entries(cases)) {
    const root = tmp();
    liveCustody(root, over);
    const { a } = await rawAdapter(root);
    await assert.rejects(a.observe({ phase: 'before', stage: 'lean' }), (e) => e.code === code, name);
  }
  // two serving incarnations: both need their own row and marker
  const root = tmp();
  liveCustody(root);
  const second = podJson(POD2);
  const { a } = await rawAdapter(root, { world: { pods: [podJson(POD), second] }, deps: { owners: baseOwners({ root, pods: [podJson(POD), second] }) } });
  await assert.rejects(a.observe({ phase: 'before', stage: 'lean' }), (e) => ['watcher-row-missing', 'retained-meta-absent'].includes(e.code), 'second incarnation lacks custody');
  // an unready (not serving) Pod needs no follower
  const root2 = tmp();
  liveCustody(root2);
  const unready = podJson(POD2, { cs: { ready: false } });
  const b = await rawAdapter(root2, { world: { pods: [podJson(POD), unready] }, deps: { owners: baseOwners({ root: root2, pods: [podJson(POD), unready] }) } });
  assert.equal((await b.a.observe({ phase: 'before', stage: 'lean' })).pods.length, 2);
  // retained evidence still requires a complete marker even under a live watcher
  const root3 = tmp();
  liveCustody(root3, { meta: podMeta('pending'), watch: `${[{ ...POD_ID, ready: true, running: true }, { ...POD_ID, ready: false, running: false, terminated: { exitCode: 0, finishedAt: '2026-11-29T10:00:05Z' } }].map((r) => JSON.stringify(r)).join('\n')}\n` });
  const c = await rawAdapter(root3, { world: { pods: [] } });
  await assert.rejects(c.a.logs.collect({ podUids: [POD], retainedOnly: true }), (e) => e.code === 'retained-incomplete');
});

test('H03 watcher: historical closed-after-finalize evidence stays readable but never admits a new qualification', async () => {
  const text = genText();
  const root = tmp();
  liveCustody(root, { state: stateRec('closed-after-finalize'), meta: podMeta('complete', { bytes: Buffer.byteLength(text), sha256: sha(text) }), watch: `${[{ ...POD_ID, ready: true, running: true }, { ...POD_ID, ready: false, running: false, deletionTimestamp: '2026-11-29T10:00:45Z', deletionGracePeriodSeconds: 45, terminated: { exitCode: 0, reason: 'Completed', finishedAt: '2026-11-29T10:00:05Z' } }].map((r) => JSON.stringify(r)).join('\n')}\n` });
  fs.writeFileSync(path.join(CUSTODY_RUN(root), `logs-${POD}.log`), text);
  const { a } = await rawAdapter(root, { world: { pods: [] }, deps: { watcherProcessDeps: { pidAlive: () => false, readStartTicks: () => null } } });
  assert.equal((await a.shutdown.collect({ podUid: POD, generation: GEN })).custody, 'closed-after-finalize');
  assert.equal((await a.logs.collect({ podUids: [POD], retainedOnly: true })).perUid[0].custody, 'closed-after-finalize');
  await assert.rejects(a.observe({ phase: 'before', stage: 'lean' }), (e) => e.code === 'watcher-not-running');
  await assert.rejects(a.logs.collect({ podUids: [POD] }), (e) => e.code === 'watcher-not-running');
  assert.equal(Q.evaluateShutdown({ custody: 'closed-after-finalize', sigtermBasis: 'application-draining-event', drainingObserved: true, stoppedObserved: true, statusReadinessDropped: true, appDurationMs: 4000, terminationMs: 5000, exitCode: 0, forcedKill: false, oomKilled: false }).reasons.includes('shutdown-custody:closed-after-finalize'), false);
});
