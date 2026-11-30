import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import * as nodeFs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import vm from 'node:vm';
import {
  STAGES, STAGE_CASES, campaignDir, completenessOracle, main, parseArgs, readCampaignJournal, runStage, verifyOriginalWorker,
} from './foundation-qualification.mjs';
import { PREPARE_ARGV, REPLAY_FIELDS, SOCKET_LITERAL, authorizeProof, createNativeAdapters } from './foundation-qualification-native.mjs';
import { evaluatePrivacy } from '../../agent-worker/test/qualification.mjs';
import { CONTEXT } from '../../agent-worker/test/qualification-native.mjs';
import { writePrivateJson, CLAIM_FILE, STATE_FILE, metaFile, logFile } from '../../agent-worker/test/qualification-watch.mjs';

const SHA = 'a'.repeat(40);
const RUN = '11111111-1111-4111-8111-111111111111';
const WRUN = '22222222-2222-4222-8222-222222222222';
const SLOT = 'dev-7';
const NS = `offscreen-${SLOT}`;
const BUNDLE = 'c'.repeat(64);
const MIB = 1048576;
const PROBE = '/app/apps/api/dist/src/foundation/health/probe.js';
const FWD_PID = 4242;
const sha = (t) => createHash('sha256').update(t).digest('hex');
const argv = (stage) => ['--authorize-live', 'api-foundation-e1', '--instance', SLOT, '--candidate-sha', SHA, '--run-id', RUN, '--worker-root', '/srv/worker-baseline', '--worker-run-id', WRUN, '--stage', stage];
const tmp = () => nodeFs.mkdtempSync(join(tmpdir(), 'api-qn-'));
const HISTORY = JSON.stringify({ events: [{ id: 1 }, { id: 2 }, { id: 3 }] });
const WF = 'agent-core-e1-m-1';

// ------------------------------------------------------------ original Worker evidence (17 cases)
function workerFixture(over = {}) {
  const recs = [
    { type: 'stage-begin', stage: 'lean', runId: WRUN, attempt: 1 },
    { type: 'case-intent', stage: 'lean', attempt: 1, caseId: 'normal', seqKey: 'normal:0', missionId: 'm-1' },
    { type: 'case-run', stage: 'lean', attempt: 1, caseId: 'normal', seqKey: 'normal:0', missionId: 'm-1', temporalRunId: 'run-1', classification: 'completed' },
    { type: 'history-capture', stage: 'lean', attempt: 1, missionId: 'm-1', workflowId: WF, runId: 'run-1', oversized: false, historyBytes: Buffer.byteLength(HISTORY), historySha256: sha(HISTORY), historyJson: HISTORY },
  ].map((r, n) => ({ v: 1, n, ...r }));
  const cases = Array.from({ length: 17 }, (_, i) => ({ caseId: `c${i}`, outcome: 'PASS', reasons: [] }));
  const receipt = { schema: 'wr-e1-06-native-qualification/1', runId: WRUN, instance: 'dev-3', sourceSha: 'b'.repeat(40), image: { imageId: 'sha256:x' }, bundleSha256: BUNDLE, pins: {}, pluginSnapshot: {}, cases, structural: [], overall: 'PASS', ...over.receipt };
  const input = { journalText: recs.map((r) => `${JSON.stringify(r)}\n`).join(''), receiptText: JSON.stringify(receipt), git: { sourceSha: receipt.sourceSha, clean: true }, ...over.input };
  return { input, recs, receipt, cases };
}
const workerApi = (fx) => ({ completenessOracle: () => ({ overall: 'PASS', structural: [], cases: fx.cases }), evaluatePrivacy });

// ------------------------------------------------------------ fake cluster, runner, owners
const ok = (stdout = '') => ({ status: 0, stdout, stderr: '', timedOut: false, truncated: false });
const bad = () => ({ status: 1, stdout: '', stderr: 'x', timedOut: false, truncated: false });
const probes = () => Object.fromEntries([['startupProbe', 'startup'], ['readinessProbe', 'ready'], ['livenessProbe', 'live']].map(([k, kind]) => [k, { exec: { command: ['node', PROBE, kind] }, timeoutSeconds: 2, periodSeconds: 5, failureThreshold: 3 }]));
const SETS = {
  one: { gen: 1, api: ['a1'], worker: ['w1'] },
  'restart-one': { gen: 2, api: ['a2'], worker: ['w2'] },
  three: { gen: 3, api: ['a3', 'a4', 'a5'], worker: ['w3'] },
};
const GROUPS = { 'api-foundation': 'api', 'agent-worker': 'worker' };

function makeCluster() {
  const c = {
    mode: 'parked', calls: [], ipN: 10, socket: { l4: 1, l6: 0, loopback: true, pid1: true }, extra: [], services: ['game-api', 'game-authority', 'game-web'],
    serviceUid: 'svc-uid', probeFail: false, podMut: null, depMut: null, stray: [], tilt: { items: [] }, fwdArgv: null, restart: null,
    pods(role) {
      const set = SETS[c.mode];
      if (!set) return [];
      return set[GROUPS[role]].map((tag) => {
        const p = {
          metadata: { uid: `uid-${tag}`, name: `${role}-${tag}` },
          spec: { nodeName: 'node-1', containers: [{ name: role, resources: { limits: { memory: '256Mi' } }, ...(role === 'api-foundation' ? probes() : {}) }] },
          status: { phase: 'Running', podIP: `10.0.0.${c.ipN += 1}`, containerStatuses: [{ name: role, containerID: `containerd://cid-${tag}`, restartCount: c.restart === tag ? 1 : 0, ready: true }] },
        };
        c.podMut?.(p, role, tag);
        return p;
      });
    },
    dep(role) {
      const gen = SETS[c.mode]?.gen ?? SETS[c.lastMode]?.gen ?? 1;
      const d = { kind: 'Deployment', metadata: { uid: `dep-${role}`, name: role, generation: gen }, status: { observedGeneration: gen }, spec: { replicas: c.mode === 'parked' ? 0 : 1, template: { spec: { containers: [{ name: role, ...(role === 'api-foundation' ? probes() : {}) }] } } } };
      c.depMut?.(d, role);
      return d;
    },
  };
  return c;
}
const GOOD_HIST = JSON.stringify({ events: [{ eventType: 'EVENT_TYPE_WORKFLOW_EXECUTION_STARTED' }, { eventType: 'EVENT_TYPE_ACTIVITY_TASK_SCHEDULED' }, { eventType: 'EVENT_TYPE_ACTIVITY_TASK_COMPLETED' }, { eventType: 'EVENT_TYPE_WORKFLOW_EXECUTION_COMPLETED' }] });
const BODY = '[synthetic] Hello, traveller.';

function makeRunner(c, o = {}) {
  const sampleFor = () => `${100 * MIB}\ninactive_file ${10 * MIB}\n`;
  const finalFor = () => JSON.stringify({ proc: '0::/\n', max: String(256 * MIB), peak: String(150 * MIB), events: 'oom 0\noom_kill 0\n', cpu: 'nr_throttled 0\n' });
  return async (cmd, args, opts) => {
    c.calls.push([cmd, ...args]);
    if (o.override) { const r = o.override(cmd, args, opts, c); if (r) return r; }
    if (cmd === 'git') return ok('x\n');
    if (cmd === 'bash') {
      const slot = args[args.length - 1];
      const isAgent = args.includes('--agent-artifact');
      return ok(`${JSON.stringify({ ref: `img/${isAgent ? 'agent' : 'api'}:${slot}`, fingerprint: 'fp', digest: `sha256:${(isAgent ? '1' : '2').repeat(64)}`, nodes: { 'node-1': {} }, ...(isAgent ? { bundleSha256: BUNDLE } : {}) })}\n`);
    }
    if (cmd === 'tilt') return ok(JSON.stringify(c.tilt));
    if (cmd === 'docker') {
      if (args[0] === 'image') return ok(`${args[args.length - 1]}\n`);
      if (args[0] === 'run') return ok(JSON.stringify({ bundleSha256: BUNDLE, historyEvents: 3, ok: true, physicalInvocations: 0, workflowId: WF, ...(o.replay ?? {}) }));
      if (args[0] === 'inspect') return ok(`${CONTEXT.replace(/^kind-/, '')}\n`);
      if (args[0] === 'exec') {
        const cid = args[args.length - 1];
        const tag = cid.replace('cid-', '');
        const role = /^a/.test(tag) ? 'api-foundation' : 'agent-worker';
        return ok(JSON.stringify({ status: { id: cid, labels: { 'io.kubernetes.pod.uid': `uid-${tag}`, 'io.kubernetes.pod.namespace': NS, 'io.kubernetes.container.name': role }, finishedAt: '2026-01-01T00:00:10Z', exitCode: 0, reason: 'Completed', ...(o.cri?.(tag) ?? {}) } }));
      }
    }
    if (cmd !== 'kubectl') return bad();
    const a = args.slice(2); // drop --context CTX
    if (a[0] === 'get' && a[1] === 'namespace') return ok(JSON.stringify({ metadata: { uid: 'ns-uid' } }));
    const rest = a[0] === '-n' ? a.slice(2) : a;
    if (rest[0] === 'get' && rest[1] === 'deployment') return ok(JSON.stringify(c.dep(rest[2])));
    if (rest[0] === 'get' && rest[1] === 'pods') return ok(JSON.stringify({ items: c.pods(rest[3].replace('app=', '')) }));
    if (rest[0] === 'get' && rest[1] === 'pod') {
      const all = [...c.pods('api-foundation'), ...c.pods('agent-worker')];
      const p = all.find((x) => x.metadata.name === rest[2]);
      return p ? ok(JSON.stringify(p)) : bad();
    }
    if (rest[0] === 'get' && /^deployments,/.test(rest[1])) {
      const dep = ['game-api', 'game-authority', 'game-control', 'game-executor', 'game-relay', 'game-web'].map((n) => ({ kind: 'Deployment', metadata: { name: n, uid: `d-${n}` }, spec: {} }));
      const opt = ['api-foundation', 'agent-worker'].map((r) => c.dep(r));
      const svc = c.services.map((n) => ({ kind: 'Service', metadata: { name: n, uid: `${c.serviceUid}-${n}` }, spec: { selector: { app: n } } }));
      return ok(JSON.stringify({ items: [...dep, ...opt, ...svc, ...c.extra] }));
    }
    if (rest[0] === 'exec') {
      const after = rest.slice(rest.indexOf('--') + 1);
      if (after[1] === '-e') {
        const lit = after[2];
        if (lit === SOCKET_LITERAL) return o.socket ? o.socket(c) : ok(JSON.stringify(c.socket));
        if (lit.includes('memory.stat') && !lit.includes('memory.peak')) return ok(sampleFor());
        return ok(finalFor());
      }
      if (after[1] === PROBE) return c.probeFail ? bad() : ok('');
    }
    return bad();
  };
}

function makeOwners(c, o = {}) {
  const hist = { ok: true, result: { historyJson: GOOD_HIST, historySha256: sha(GOOD_HIST), historyEvents: 4 } };
  const runIdOf = (m) => `run-${m}`;
  const podFirst = () => c.pods('api-foundation').map((p) => p.metadata).sort((x, y) => (x.name < y.name ? -1 : 1))[0]?.uid;
  const client = {
    calls: [],
    runApiOperatorCommand: async (x) => {
      client.calls.push(x.verb);
      if (x.verb === 'submit') return { outcome: 'acknowledged', durable: true, runId: runIdOf(x.missionId) };
      return { outcome: 'observed', state: 'completed', runId: x.runId ?? runIdOf(x.missionId), outcomeBody: BODY, podUid: podFirst() };
    },
    runApiDuplicateProof: async (x) => ({ outcome: 'observed', runId: runIdOf(x.missionId), state: 'completed' }),
    proveChangedInputReconcile: async () => (o.mismatch ?? { outcome: 'mismatch-observed', status: 409, code: 'execution-mismatch' }),
    runApiWithheldResponseProof: async () => ({ outcome: 'unknown', code: 'response-withheld' }),
    runApiProofBurst: async (x) => {
      const uids = c.pods('api-foundation').map((p) => p.metadata.uid);
      const pick = o.burstPods ?? [uids[0], uids[1], uids[1], uids[2], uids[2]];
      return { ok: true, items: x.missions.map((m, i) => ({ outcome: 'acknowledged', missionId: m.missionId, runId: runIdOf(m.missionId), podUid: pick[i], observed: { state: 'completed', outcomeBody: BODY } })) };
    },
  };
  const active = () => c.mode !== 'parked';
  return {
    client,
    acquireLock: () => ({ release() {} }), readRegistry: () => ({ environmentsById: { [SLOT]: { agentWorker: { deploymentUid: 'dep-agent-worker' }, apiFoundation: { deploymentUid: 'dep-api-foundation' } } } }),
    sessionRoot: () => 'sr', readSession: () => ({ state: 'present', session: {} }),
    observeOwnership: () => (active()
      ? { state: 'active', processesStopped: false, incarnation: { gamePort: 3100, tiltPort: 10350 }, forward: { pid: FWD_PID, processStartTicks: '5', state: 'owned' } }
      : { state: 'parked', processesStopped: true, forward: { state: 'absent' } }),
    validateInventory: () => ({ ok: true }), registryRoot: () => '/reg',
    verifyAgentImage: () => { if (o.drift) throw new Error('drift'); }, verifyApiImage: () => {},
    readBundleEvidence: () => ({ bundleSha256: o.bundle ?? BUNDLE, pins: {}, pluginSnapshot: {} }),
    startTicks: () => '77',
    proof: { openRunJournal: () => ({}), closeRunJournal: () => {}, runHistorySession: async () => hist, readRunJournal: () => ({ ok: true }) },
  };
}

function makeEnv(over = {}) {
  const root = tmp();
  const fx = over.fx ?? workerFixture();
  const c = makeCluster();
  const owners = makeOwners(c, over.owners);
  const clock = { t: 1_000_000 };
  const fwd = Buffer.from(`${['/usr/bin/kubectl', '--context', CONTEXT, '-n', NS, 'port-forward', 'svc/game-web', '3100:3000'].join('\0')}\0`);
  const fsx = { ...nodeFs, readFileSync: (p, ...r) => (p === `/proc/${FWD_PID}/cmdline` ? (c.fwdArgv ?? fwd) : nodeFs.readFileSync(p, ...r)) };
  const env = { root, fx, c, owners, clock, fsx, dir: campaignDir(root, RUN), results: {}, spawns: [], api: workerApi(fx) };
  env.deps = () => ({
    run: makeRunner(c, over.runner), owners, fs: fsx, nowMs: () => clock.t, sleep: async (ms) => { clock.t += ms; }, hostAvailableBytes: () => over.hostBytes ?? 8 * 1024 * MIB,
    registryRoot: '/reg', spawn: (...a) => { env.spawns.push(a); throw new Error('no-spawn'); }, ...(over.deps ?? {}),
  });
  return env;
}
const adaptersFor = async (env, stage, authorize = () => true) => {
  const a = await createNativeAdapters(parseArgs(argv(stage)), { repoRoot: env.root, campaignDir: env.dir, fs: env.fsx, authorizeProof: authorize }, env.deps());
  a.readOriginalWorker = async () => env.fx.input;
  return a;
};
const journal = (env) => readCampaignJournal(env.dir);
const lastEndFence = (env, stage) => journal(env).filter((r) => r.type === 'stage-end' && r.stage === stage).at(-1)?.fence;

// retained streams / watcher files that the external watcher would have produced
const writeClaim = (env, state = 'running') => {
  writePrivateJson(nodeFs, join(env.dir, CLAIM_FILE), { format: 1, runId: RUN, instance: SLOT, pid: 4321, processStartTicks: '77' });
  writePrivateJson(nodeFs, join(env.dir, STATE_FILE), { format: 1, runId: RUN, instance: SLOT, state });
};
const logText = (id) => `[boot] ${id.role} ${id.podName} ready\n`;
function retain(env, id, text = logText(id), state = 'complete', realRows = env.realRows === true) {
  const bytes = Buffer.from(text);
  nodeFs.writeFileSync(join(env.dir, logFile(id.podUid)), bytes, { mode: 0o600 });
  writePrivateJson(nodeFs, join(env.dir, metaFile(id.podUid)), { format: 1, uid: id.podUid, name: id.podName, node: id.nodeName, containerId: id.containerId, restartCount: id.restartCount, bytes: bytes.length, sha256: sha(bytes), state });
  // KNOWN T02 BUG (see todo test): rows carrying `identity` make later stages re-journal departed Pods as watch-observation.
  const row = JSON.stringify({ uid: id.podUid, deletionTimestamp: '2026-01-01T00:00:00Z', ...(realRows ? { identity: id } : {}) });
  nodeFs.appendFileSync(join(env.dir, 'watch.jsonl'), `${row}\n`, { mode: 0o600 });
}
const canaryOf = (env, pred) => journal(env).find((r) => r.type === 'privacy-input' && pred(r));
const CLUSTER_STAGE = { one: 'one', 'restart-one': 'restart-one', three: 'three' };
const PARK_AFTER = { 'park-one': 'one', 'park-restart': 'restart-one', restore: 'three' };

/** Run one stage with external fixtures set exactly as the owner/watcher would; `mut(stage, env)` may sabotage. */
async function stage(env, st, mut = {}) {
  const c = env.c;
  if (CLUSTER_STAGE[st]) { c.lastMode = c.mode; c.mode = CLUSTER_STAGE[st]; if (!nodeFs.existsSync(join(env.dir, CLAIM_FILE))) writeClaim(env); }
  if (PARK_AFTER[st]) {
    c.lastMode = c.mode; c.mode = 'parked';
    for (const id of lastEndFence(env, PARK_AFTER[st]).incarnations) retain(env, id, mut.text?.(id, env) ?? logText(id));
  }
  if (st === 'finalize') { c.mode = 'parked'; writeClaim(env, mut.watcherState ?? 'closed-after-finalize'); }
  mut.before?.(st, env);
  const adapters = await adaptersFor(env, st);
  if (mut.append) {
    const method = { 'prepare-artifacts': 'prepareArtifacts', 'park-one': 'parkOne', 'restart-one': 'restartOne', 'park-restart': 'parkRestart' }[st] ?? st;
    const orig = adapters[method];
    adapters[method] = (ctx) => orig({ ...ctx, append: (r) => mut.append(r, ctx.append, ctx) });
  }
  const res = await runStage({ args: parseArgs(argv(st)), adapters, repoRoot: env.root, fs: env.fsx, workerApi: env.api });
  env.results[st] = res;
  return res;
}
async function campaign(env, upto = 'finalize', mut = {}) {
  for (const st of STAGES) {
    const r = await stage(env, st, mut[st] ?? {});
    if (st === upto || r.halt) return r;
  }
  return null;
}
const caseOf = (res, id) => res.cases.find((x) => x.caseId === id);
const failing = (res) => res.cases.filter((x) => x.outcome !== 'PASS').map((x) => x.caseId);
const calledFactory = (env) => env.c.calls.filter((x) => x[0] === 'bash');

// =================================================================== positive campaign
test('positive native campaign: every fence explicit PASS, eight serving container scans, no raw canary/log in summary', async () => {
  const env = makeEnv();
  const res = await campaign(env);
  for (const st of STAGES) {
    const r = env.results[st];
    assert.equal(r.halt, false, `${st} halted: ${JSON.stringify(r.cases.filter((x) => x.outcome !== 'PASS'))}`);
    assert.equal(r.stageEnd.outcome, 'PASS');
    assert.deepEqual(r.cases.map((x) => x.caseId), STAGE_CASES[st]);
    assert.ok(r.cases.every((x) => x.outcome === 'PASS'), st);
  }
  assert.equal(res.overall, 'PASS');
  const recs = journal(env);
  const scans = recs.filter((r) => r.type === 'privacy-scan');
  assert.equal(scans.length, 8);
  assert.equal(new Set(scans.map((s) => s.identity.podUid)).size, 8);
  assert.ok(scans.every((s) => s.ok && s.hits === 0 && s.canaryCount > 0));
  const receiptText = nodeFs.readFileSync(join(env.dir, 'receipt.json'), 'utf8');
  const canaries = recs.filter((r) => r.type === 'privacy-input').map((r) => r.canary);
  assert.equal(canaries.length, 37);
  for (const cn of canaries) assert.ok(!receiptText.includes(cn));
  assert.ok(!receiptText.includes('[boot]'));
  assert.deepEqual(completenessOracle(recs).cases.filter((x) => x.outcome !== 'PASS'), []);
  assert.equal(env.spawns.length, 0);
});

// =================================================================== helpers for negatives
async function fails(over, upto, mut, caseId, reason) {
  const env = makeEnv(over);
  const r = await campaign(env, upto, mut);
  assert.equal(r.stageEnd.stage, upto, `campaign halted early at ${r.stageEnd.stage}: ${JSON.stringify(r.cases.filter((x) => x.outcome !== 'PASS'))}`);
  assert.equal(r.halt, true, 'stage must halt');
  const k = caseOf(r, caseId);
  assert.notEqual(k.outcome, 'PASS', `${caseId} must not PASS`);
  if (reason) assert.ok(k.reasons.some((x) => x.includes(reason)), `${reason} not in ${JSON.stringify(k.reasons)}`);
  return { env, r, k };
}
const isExec = (args) => args.includes('exec') && args.includes('--');
const podOf = (args) => args[args.indexOf('exec') + 1];
const litOf = (args) => args[args.indexOf('--') + 3];
const sampleOv = (fn) => (cmd, args) => (cmd === 'kubectl' && isExec(args) && args[args.indexOf('--') + 2] === '-e' && /memory\.stat/.test(litOf(args)) && !/memory\.peak/.test(litOf(args)) ? ok(fn(podOf(args))) : undefined);
const finalOv = (fn) => (cmd, args) => (cmd === 'kubectl' && isExec(args) && /memory\.peak/.test(litOf(args) ?? '') ? ok(JSON.stringify({ proc: '0::/\n', max: String(256 * MIB), peak: String(150 * MIB), events: 'oom 0\noom_kill 0\n', cpu: 'nr_throttled 0\n', ...fn(podOf(args)) })) : undefined);
const privateExposure = (env) => journal(env).filter((r) => r.type === 'private-exposure');
const wrapClient = (env, fn) => { const o = env.owners.client.runApiOperatorCommand; env.owners.client.runApiOperatorCommand = async (x) => (await fn(x, o)) ?? o(x); };

// =================================================================== authorization and no automatic start
test('authorization: adapter creation refuses without an owner proof; default proof is false; main refuses with no native calls', async () => {
  assert.equal(authorizeProof({ qualificationRunId: RUN, candidateSha: SHA, slotId: SLOT }), false);
  const env = makeEnv();
  const mk = (auth) => createNativeAdapters(parseArgs(argv('preflight')), { repoRoot: env.root, campaignDir: env.dir, fs: env.fsx, ...(auth === undefined ? {} : { authorizeProof: auth }) }, env.deps());
  for (const auth of [undefined, () => false, () => 1, () => 'true', authorizeProof]) await assert.rejects(mk(auth), (e) => e.code === 'api-proof-unauthorized');
  assert.equal(env.c.calls.length, 0);
  const a = await mk(() => true);
  assert.equal(env.c.calls.length, 0, 'creating adapters performs no native call');
  assert.deepEqual(Object.keys(a).sort(), ['compatibility', 'finalize', 'observeFence', 'one', 'parkOne', 'parkRestart', 'preflight', 'prepareArtifacts', 'readOriginalWorker', 'readRetainedStream', 'restartOne', 'restore', 'three', 'watch']);
  const root = tmp();
  const out = await main(argv('preflight'), undefined, { repoRoot: root });
  assert.deepEqual(JSON.parse(out.line), { refused: 'api-proof-unauthorized' });
  assert.equal(out.exitCode, 1);
  assert.equal(nodeFs.existsSync(campaignDir(root, RUN)), false);
  const out2 = await main(argv('preflight'), (...x) => createNativeAdapters(...x), { repoRoot: root, authorizeProof: () => false });
  assert.deepEqual(JSON.parse(out2.line), { refused: 'api-proof-unauthorized' });
});

test('no automatic native start: positive campaign issues only the fixed read-only/prepare/replay argv and never spawns', async () => {
  const env = makeEnv();
  await campaign(env);
  const forbidden = /^(scale|delete|apply|patch|create|rollout|edit|set|replace|label|annotate|cordon|drain|taint|run|expose|port-forward)$/;
  for (const call of env.c.calls) {
    if (call[0] === 'kubectl') {
      const verbs = call.slice(3).filter((x) => !x.startsWith('-'));
      assert.ok(!forbidden.test(verbs[0] === 'offscreen-dev-7' ? verbs[1] : verbs[0]) || verbs[0] === 'get' || verbs[0] === 'exec', call.join(' '));
      assert.ok(!call.some((x) => /^(scale|delete|apply|patch|rollout|port-forward)$/.test(x)), call.join(' '));
    } else assert.ok(['git', 'bash', 'docker', 'tilt'].includes(call[0]), call.join(' '));
  }
  const dockers = env.c.calls.filter((x) => x[0] === 'docker').map((x) => x[1]);
  assert.deepEqual([...new Set(dockers)].sort(), ['exec', 'image', 'inspect', 'run']);
  assert.equal(env.spawns.length, 0);
  assert.equal(env.c.calls.filter((x) => x[0] === 'tilt').every((x) => x[1] === 'get'), true);
});

// =================================================================== original Worker evidence, replay, artifacts
test('original 17-case receipt replay: exact receipt/run/history hash accepted; wrong run, hash, case count and dirty checkout refuse', () => {
  const fx = workerFixture();
  const args = parseArgs(argv('preflight'));
  const good = verifyOriginalWorker(fx.input, args, workerApi(fx));
  assert.equal(good.ok, true);
  assert.equal(good.summary.historySha256, sha(HISTORY));
  assert.equal(good.summary.workflowId, WF);
  assert.equal(good.summary.historyEvents, 3);
  assert.equal(good.summary.temporalRunId, 'run-1');
  const bad = (input, api = workerApi(fx)) => verifyOriginalWorker(input, args, api);
  const hashed = bad({ ...fx.input, journalText: fx.input.journalText.replace(sha(HISTORY), 'f'.repeat(64)) });
  assert.equal(hashed.ok, false);
  assert.equal(bad({ ...fx.input, journalText: fx.input.journalText.replace('"runId":"run-1"', '"runId":"run-9"') }).ok, false);
  assert.equal(bad({ ...fx.input, receiptText: JSON.stringify({ ...fx.receipt, runId: '33333333-3333-4333-8333-333333333333' }) }).ok, false);
  assert.equal(bad(fx.input, { completenessOracle: () => ({ overall: 'PASS', structural: [], cases: fx.cases.slice(0, 16) }) }).ok, false);
  assert.equal(bad({ ...fx.input, git: { ...fx.input.git, clean: false } }).ok, false);
});

test('preflight with a wrong original run or history hash records FAIL for the matrix and never builds', async () => {
  const fx = workerFixture();
  fx.input.journalText = fx.input.journalText.replace(sha(HISTORY), 'f'.repeat(64));
  const env = makeEnv({ fx });
  const r = await stage(env, 'preflight');
  assert.equal(r.halt, true);
  assert.equal(caseOf(r, 'original-worker-matrix').outcome, 'FAIL');
  assert.equal(calledFactory(env).length, 0);
  assert.equal(nodeFs.existsSync(join(env.dir, 'receipt.json')), false);
});

test('preflight and compatibility never build/activate; preparation runs exactly the two fixed argv once, after its explicit stage', async () => {
  const env = makeEnv();
  await stage(env, 'preflight');
  assert.equal(calledFactory(env).length, 0);
  const pre = env.c.calls.length;
  assert.ok(pre > 0);
  const p = await stage(env, 'prepare-artifacts');
  assert.equal(p.halt, false);
  assert.deepEqual(calledFactory(env), PREPARE_ARGV(SLOT).map((s) => [...s.argv]));
  const c = await stage(env, 'compatibility');
  assert.equal(c.halt, false);
  assert.equal(calledFactory(env).length, 2, 'compatibility does not build');
  assert.equal(env.c.calls.filter((x) => x[0] === 'docker' && x[1] === 'run').length, 1);
  assert.ok(env.c.calls.filter((x) => x[0] === 'docker' && x[1] === 'run').every((x) => x.includes('--network') && x.includes('none')));
  await assert.rejects(stage(env, 'prepare-artifacts'), (e) => typeof e.code === 'string');
  assert.equal(calledFactory(env).length, 2, 'no repeat build');
  assert.ok(nodeFs.existsSync(join(env.dir, 'candidate-worker.json')) && nodeFs.existsSync(join(env.dir, 'candidate-api.json')));
});

test('preparation refuses an existing receipt without building, a failed/invalid build output and a bundle/artifact mismatch', async () => {
  let e = makeEnv();
  await stage(e, 'preflight');
  nodeFs.writeFileSync(join(e.dir, 'candidate-worker.json'), '{}\n');
  let r = await stage(e, 'prepare-artifacts');
  assert.equal(r.halt, true);
  assert.ok(caseOf(r, 'candidate-artifacts').reasons.includes('receipt-exists'));
  assert.equal(calledFactory(e).length, 0);
  e = makeEnv({ runner: { override: (cmd) => (cmd === 'bash' ? bad() : undefined) } });
  r = (await campaign(e, 'prepare-artifacts'));
  assert.ok(caseOf(r, 'candidate-artifacts').reasons.includes('prepare-failed'));
  e = makeEnv({ runner: { override: (cmd) => (cmd === 'bash' ? ok('not json\n') : undefined) } });
  assert.ok(caseOf(await campaign(e, 'prepare-artifacts'), 'candidate-artifacts').reasons.includes('prepare-output-invalid'));
  e = makeEnv({ owners: { bundle: 'd'.repeat(64) } });
  assert.ok(caseOf(await campaign(e, 'prepare-artifacts'), 'candidate-artifacts').reasons.includes('worker-bundle-mismatch'));
  e = makeEnv({ owners: { drift: true } });
  assert.ok(caseOf(await campaign(e, 'prepare-artifacts'), 'candidate-artifacts').reasons.includes('receipt-identity-mismatch'));
});

test('compatibility: replay output without Run ID is accepted only with exact count/bundle/Workflow/zero invocations', async () => {
  const env = makeEnv();
  const r = await campaign(env, 'compatibility');
  assert.equal(r.halt, false);
  const kase = caseOf(r, 'compatible-replay');
  assert.equal(kase.outcome, 'PASS');
  assert.deepEqual([...REPLAY_FIELDS], ['bundleSha256', 'historyEvents', 'ok', 'physicalInvocations', 'workflowId']);
  assert.equal(journal(env).find((x) => x.type === 'case' && x.caseId === 'compatible-replay').detail.historySha256, sha(HISTORY));
  const replay = async (patch, drop) => {
    const e = makeEnv({ runner: { override: (cmd, args) => (cmd === 'docker' && args[0] === 'run' ? ok(JSON.stringify((() => { const o = { bundleSha256: BUNDLE, historyEvents: 3, ok: true, physicalInvocations: 0, workflowId: WF, ...patch }; if (drop) delete o[drop]; return o; })())) : undefined) } });
    return caseOf(await campaign(e, 'compatibility'), 'compatible-replay');
  };
  assert.ok((await replay({ runId: 'r' })).reasons.includes('replay-output-shape'));
  assert.ok((await replay({}, 'workflowId')).reasons.includes('replay-output-shape'));
  assert.ok((await replay({ physicalInvocations: 1 })).reasons.includes('replay-physical-invocation'));
  assert.ok((await replay({ historyEvents: 4 })).reasons.includes('replay-history-events'));
  assert.ok((await replay({ bundleSha256: 'e'.repeat(64) })).reasons.includes('replay-bundle-sha'));
  assert.ok((await replay({ workflowId: 'agent-core-e1-other' })).reasons.includes('replay-workflow-id'));
  assert.ok((await replay({ ok: false })).reasons.includes('replay-not-ok'));
  const e2 = makeEnv({ runner: { override: (cmd, args) => (cmd === 'docker' && args[0] === 'run' ? { ...ok('{}'), timedOut: true } : undefined) } });
  assert.ok(caseOf(await campaign(e2, 'compatibility'), 'compatible-replay').reasons.includes('replay-timeout'));
});

test('compatibility: candidate artifact drift or a different docker image id refuses before the replay runs', async () => {
  const e = makeEnv();
  await campaign(e, 'prepare-artifacts');
  e.owners.verifyAgentImage = () => { throw new Error('moved'); };
  const r = await stage(e, 'compatibility');
  assert.equal(r.halt, true);
  assert.ok(caseOf(r, 'compatible-replay').reasons.includes('receipt-identity-mismatch'));
  assert.equal(e.c.calls.filter((x) => x[0] === 'docker' && x[1] === 'run').length, 0);
  const e2 = makeEnv({ runner: { override: (cmd, args) => (cmd === 'docker' && args[0] === 'image' ? ok('sha256:other\n') : undefined) } });
  const r2 = await campaign(e2, 'compatibility');
  assert.ok(caseOf(r2, 'compatible-replay').reasons.includes('candidate-docker-id-mismatch'));
  assert.equal(e2.c.calls.filter((x) => x[0] === 'docker' && x[1] === 'run').length, 0);
});

// =================================================================== stage order and exact fences
test('stage order and exact fences: 1+1, parked, new 1+1, parked, new 3+1 distinct Pod UIDs, parked, parked', async () => {
  const env = makeEnv();
  await campaign(env);
  const ends = journal(env).filter((r) => r.type === 'stage-end');
  assert.deepEqual(ends.map((e) => e.stage), [...STAGES]);
  assert.ok(ends.every((e) => e.outcome === 'PASS' && e.halt === false && e.evidence.ok === true));
  const uids = (e) => e.fence.incarnations.map((i) => i.podUid);
  const byStage = Object.fromEntries(ends.map((e) => [e.stage, e]));
  assert.deepEqual(uids(byStage.one), ['uid-a1', 'uid-w1']);
  assert.deepEqual(uids(byStage['restart-one']), ['uid-a2', 'uid-w2']);
  assert.deepEqual(uids(byStage.three).sort(), ['uid-a3', 'uid-a4', 'uid-a5', 'uid-w3']);
  assert.equal(new Set(uids(byStage.three)).size, 4);
  const all = ['one', 'restart-one', 'three'].flatMap((s) => uids(byStage[s]));
  assert.equal(new Set(all).size, 8, 'no Pod UID reused across active stages');
  assert.ok(Number(byStage['restart-one'].fence.incarnations[0].applicationGeneration) > Number(byStage.one.fence.incarnations[0].applicationGeneration));
  for (const s of ['park-one', 'park-restart', 'restore', 'finalize']) {
    assert.deepEqual(uids(byStage[s]), []);
    assert.equal(byStage[s].fence.park.shutdownEvidence, true);
    assert.equal(byStage[s].fence.park.journalIntact, true);
    for (const role of Object.values(byStage[s].fence.park.roles)) assert.deepEqual(role, { desired: 0, livePods: 0, terminatingPods: 0, processes: 0 });
  }
  const exposures = privateExposure(env);
  for (const id of [...byStage.one.fence.incarnations, ...byStage.three.fence.incarnations].filter((i) => i.role === 'api-foundation')) {
    for (const phase of ['before', 'after']) assert.ok(exposures.some((x) => x.phase === phase && x.ok === true && x.identity.podUid === id.podUid), `${id.podUid} ${phase}`);
  }
  assert.ok(exposures.filter((x) => x.phase === 'inventory').length >= 6);
});

test('stage-order refusals: skipped park, repeated stage, incomplete begin and a later marker refuse before any native call or credit', async () => {
  const env = makeEnv();
  await campaign(env, 'one');
  const before = env.c.calls.length;
  const jBefore = nodeFs.readFileSync(join(env.dir, 'journal.jsonl'), 'utf8');
  await assert.rejects(stage(env, 'restart-one'), (e) => typeof e.code === 'string'); // park-one missing
  await assert.rejects(stage(env, 'one'), (e) => typeof e.code === 'string'); // repeated
  nodeFs.writeFileSync(join(env.dir, 'stage-three.begin'), '{}\n');
  await assert.rejects(stage(env, 'park-one'), (e) => typeof e.code === 'string'); // valid prefix with a later marker
  nodeFs.rmSync(join(env.dir, 'stage-three.begin'));
  nodeFs.writeFileSync(join(env.dir, 'stage-park-one.begin'), '{}\n');
  await assert.rejects(stage(env, 'park-one'), (e) => typeof e.code === 'string'); // begun without a complete pair
  assert.equal(env.c.calls.length, before, 'no native call after a refusal');
  assert.equal(nodeFs.readFileSync(join(env.dir, 'journal.jsonl'), 'utf8'), jBefore, 'journal unchanged');
});

test('park failures: survivor Pod, missing/invalid/partial retained stream, non-zero CRI exit, late exit, non-quiescent processes', async () => {
  await fails({}, 'park-one', { 'park-one': { before: (_s, e) => { e.c.mode = 'one'; } } }, 'park-one', 'survivor-pods');
  await fails({}, 'park-one', { 'park-one': { before: (_s, e) => nodeFs.rmSync(join(e.dir, metaFile('uid-a1'))) } }, 'park-one', 'retained-meta-absent');
  await fails({}, 'park-one', { 'park-one': { before: (_s, e) => writePrivateJson(nodeFs, join(e.dir, metaFile('uid-w1')), { ...JSON.parse(nodeFs.readFileSync(join(e.dir, metaFile('uid-w1')), 'utf8')), state: 'pending' }) } }, 'park-one', 'retained-pending');
  await fails({}, 'park-one', { 'park-one': { before: (_s, e) => nodeFs.appendFileSync(join(e.dir, logFile('uid-a1')), 'tamper') } }, 'park-one', 'retained-log-digest-mismatch');
  await fails({ runner: { cri: (tag) => (tag === 'a1' ? { exitCode: 137, reason: 'OOMKilled' } : {}) } }, 'park-one', {}, 'park-one', 'exit-not-zero');
  await fails({ runner: { cri: (tag) => (tag === 'w1' ? { finishedAt: '2026-01-01T00:02:00Z' } : {}) } }, 'park-one', {}, 'park-one', 'grace-exceeded');
  await fails({}, 'park-one', { 'park-one': { before: (_s, e) => { e.owners.observeOwnership = () => ({ state: 'active', processesStopped: false, incarnation: {}, forward: {} }); } } }, 'park-one', 'park-not-quiescent');
});

test('restart-one refuses the same old Pod, a restarted container, a wrong prior Run and a changed prior history', async () => {
  await fails({}, 'restart-one', { 'restart-one': { before: (_s, e) => { e.c.mode = 'one'; } } }, 'restart-one', 'pod-uid-reused');
  const r = await fails({}, 'restart-one', { 'restart-one': { before: (_s, e) => { e.c.restart = 'a2'; } } }, 'restart-one', 'restart-count-nonzero');
  assert.equal(caseOf(r.r, 'prior-run').outcome, 'NOT RUN');
  const w = await fails({}, 'restart-one', { 'restart-one': { before: (_s, e) => wrapClient(e, (x) => (x.verb === 'get' ? { outcome: 'observed', state: 'completed', runId: 'other-run', outcomeBody: BODY } : null)) } }, 'prior-run', 'prior-run-changed');
  assert.deepEqual(caseOf(w.r, 'restart-one').reasons, ['stage-not-passed'], 'only the stage-level reason, no admission defect');
  await fails({}, 'restart-one', { 'restart-one': { before: (_s, e) => { e.owners.proof.runHistorySession = async () => ({ ok: true, result: { historyJson: GOOD_HIST, historySha256: 'f'.repeat(64), historyEvents: 4 } }); } } }, 'prior-run', 'prior-history-changed');
});

test('different artifact after preparation fails cleanup at finalize and compatibility never credits it', async () => {
  await fails({}, 'finalize', { finalize: { before: (_s, e) => { e.owners.verifyApiImage = () => { throw new Error('moved'); }; } } }, 'cleanup', 'receipt-identity-mismatch');
  await fails({}, 'finalize', { finalize: { before: (_s, e) => nodeFs.writeFileSync(join(e.dir, 'worker-history.jsonl'), 'x') ?? (e.owners.proof.readRunJournal = () => ({ ok: false })) } }, 'cleanup', 'history-journal-invalid');
});

// =================================================================== watcher custody
test('watcher: absent, invalid, not-live and non-running custody refuse admission; late invalidation fails the park', async () => {
  await fails({}, 'one', { one: { before: (_s, e) => nodeFs.rmSync(join(e.dir, STATE_FILE)) } }, 'one-admission', 'watcher-custody-invalid');
  await fails({}, 'one', { one: { before: (_s, e) => writeClaim(e, 'invalid') } }, 'one-admission', 'watcher-invalid');
  await fails({ owners: {} }, 'one', { one: { before: (_s, e) => { e.owners.startTicks = () => '99'; } } }, 'one-admission', 'watcher-not-live');
  await fails({}, 'park-one', { 'park-one': { before: (_s, e) => writeClaim(e, 'invalid') } }, 'park-one', 'late-invalidation');
  await fails({}, 'park-one', { 'park-one': { before: (_s, e) => writePrivateJson(nodeFs, join(e.dir, metaFile('uid-w1')), { ...JSON.parse(nodeFs.readFileSync(join(e.dir, metaFile('uid-w1')), 'utf8')), state: 'invalid' }) } }, 'park-one', 'retained-invalid');
  await fails({}, 'finalize', { finalize: { watcherState: 'running' } }, 'shutdown', 'watcher-not-closed');
});

test('watcher: a duplicate or prior-evidence start refuses before claiming; spawn seam is never invoked offline', async () => {
  const env = makeEnv();
  await campaign(env, 'compatibility');
  writeClaim(env);
  const a = await adaptersFor(env, 'one');
  const res = await a.watch({ args: parseArgs(argv('watch')), records: [] });
  assert.deepEqual(res, { ok: false, reasons: ['prior-watch-evidence'] });
  assert.equal(env.spawns.length, 0);
  const env2 = makeEnv();
  await campaign(env2, 'compatibility');
  const a2 = await adaptersFor(env2, 'one');
  nodeFs.writeFileSync(join(env2.dir, CLAIM_FILE), 'x', { flag: 'wx' });
  assert.deepEqual(await a2.watch({ args: parseArgs(argv('watch')), records: [] }), { ok: false, reasons: ['prior-watch-evidence'] });
});

// =================================================================== owner flows
test('native mismatch: only the actual 409 execution-mismatch passes; a host-side refusal fails changed-input without crediting later cases', async () => {
  const good = await fails({}, 'one', { one: { before: (_s, e) => { e.owners.client.proveChangedInputReconcile = async () => ({ outcome: 'mismatch-observed', status: 500, code: 'execution-mismatch' }); } } }, 'changed-input', 'mismatch-not-409');
  assert.deepEqual(caseOf(good.r, 'sequential-30').reasons, ['stage-not-passed']);
  assert.equal(caseOf(good.r, 'response-loss').outcome, 'NOT RUN');
  const host = await fails({ owners: { mismatch: { outcome: 'refused', code: 'host-refused' } } }, 'one', {}, 'changed-input', 'mismatch-not-409');
  assert.equal(caseOf(host.r, 'one-envelope').outcome, 'NOT RUN');
  const h = journal(host.env).filter((x) => x.type === 'evidence' && x.kind === 'sentinel');
  assert.equal(h.length, 1, 'sentinel run/history evidence is retained once and unchanged');
  await fails({}, 'one', { one: { before: (_s, e) => wrapClient(e, (x) => (x.verb === 'reconcile' && x.input?.startsWith('synthetic') ? { outcome: 'observed', state: 'completed', runId: 'changed-run', outcomeBody: BODY } : null)) } }, 'changed-input', 'original-get-changed');
});

test('lost response: must be withheld/unknown, then exact reconcile to a completed run', async () => {
  await fails({}, 'one', { one: { before: (_s, e) => { e.owners.client.runApiWithheldResponseProof = async () => ({ outcome: 'acknowledged' }); } } }, 'response-loss', 'withheld-not-unknown');
  await fails({}, 'one', { one: { before: (_s, e) => wrapClient(e, (x) => (x.verb === 'reconcile' && x.input !== undefined && !String(x.input).startsWith('synthetic api-e1-private') ? null : (x.verb === 'reconcile' ? { outcome: 'refused' } : null))) } }, 'changed-input', 'original-get-changed');
  const env = makeEnv();
  await campaign(env, 'one');
  assert.ok(env.owners.client.calls.includes('reconcile'));
  const inputs = journal(env).filter((r) => r.type === 'privacy-input');
  assert.deepEqual(['normal', 'response-loss', 'changed-input'].map((k) => inputs.filter((r) => r.kind === k).length), [30, 1, 1]);
  const max = inputs.filter((r) => r.max === true);
  assert.equal(max.length, 1);
  assert.equal(max[0].inputBytes, 4096);
  assert.equal(max[0].inputSha256, sha('x'.repeat(4096 - max[0].canary.length) + max[0].canary));
});

test('history effect conservation: wrong physical effect count or missing history refuses', async () => {
  const none = JSON.stringify({ events: [{ eventType: 'EVENT_TYPE_WORKFLOW_EXECUTION_STARTED' }] });
  await fails({}, 'one', { one: { before: (_s, e) => { e.owners.proof.runHistorySession = async () => ({ ok: true, result: { historyJson: none, historySha256: sha(none), historyEvents: 1 } }); } } }, 'sequential-30', 'history-effect-count');
  await fails({}, 'one', { one: { before: (_s, e) => { e.owners.proof.runHistorySession = async () => ({ ok: false }); } } }, 'sequential-30', 'history-session-failed');
});

test('three: 2/2/1 burst distribution and cross-replica distinct verified Pod UID', async () => {
  const env = makeEnv();
  const r = await campaign(env, 'three');
  assert.equal(r.halt, false);
  const bad = (pick) => fails({ owners: { burstPods: pick } }, 'three', {}, 'burst-5', 'burst-shape');
  await bad(['uid-a3', 'uid-a3', 'uid-a3', 'uid-a4', 'uid-a5']);
  await bad(['uid-a3', 'uid-a3', 'uid-a4', 'uid-a4', 'uid-a4']);
  await bad(['uid-a3', 'uid-a3', 'uid-a4', 'uid-a4', 'uid-zzz']);
  await bad(['uid-a3', 'uid-a3', 'uid-a4', 'uid-a4', 'uid-a4']);
  const x = await fails({}, 'three', { three: { before: (_s, e) => { const o = e.owners.client.runApiProofBurst; e.owners.client.runApiProofBurst = async (a) => { const b = await o(a); b.items.pop(); return b; }; } } }, 'burst-5', 'burst-not-acknowledged');
  assert.equal(caseOf(x.r, 'cross-replica').outcome, 'NOT RUN');
  await fails({}, 'three', { three: { before: (_s, e) => wrapClient(e, (a) => (a.verb === 'get' ? { outcome: 'observed', state: 'completed', runId: a.runId, outcomeBody: BODY, podUid: 'uid-a4' } : null)) } }, 'cross-replica', 'cross-pod-unproved');
  await fails({}, 'three', { three: { before: (_s, e) => { e.c.podMut = (p, role, tag) => { if (tag === 'a4') p.metadata.uid = 'uid-a3'; }; } } }, 'three-admission', 'pod-uid-duplicate');
});

// =================================================================== per-Pod memory envelope
test('memory envelope: per-Pod p95, trend, peak, cgroup binding, OOM and host headroom each refuse', async () => {
  const hi = (name) => name === 'api-foundation-a1';
  await fails({ runner: { override: sampleOv((n) => (hi(n) ? `${300 * MIB}\ninactive_file 0\n` : `${100 * MIB}\ninactive_file 0\n`)) } }, 'one', {}, 'one-idle', 'p95-over-bound');
  const cnt = {};
  await fails({ runner: { override: sampleOv((n) => { cnt[n] = (cnt[n] ?? 0) + 1; return `${100 * MIB + (hi(n) ? cnt[n] * 1000 : 0)}\ninactive_file 0\n`; }) } }, 'one', {}, 'one-idle', 'trend-strictly-increasing');
  const c2 = {};
  await fails({ runner: { override: sampleOv((n) => { c2[n] = (c2[n] ?? 0) + 1; return `${100 * MIB + (hi(n) ? Math.floor((c2[n] % 60) * MIB / 2) * (c2[n] > 30 ? 1 : 0) : 0)}\ninactive_file 0\n`; }) } }, 'one', {}, 'one-idle', 'trend');
  await fails({ runner: { override: finalOv((n) => (hi(n) ? { peak: String(300 * MIB) } : {})) } }, 'one', {}, 'one-envelope', 'peak-over-bound');
  await fails({ runner: { override: finalOv((n) => (hi(n) ? { max: '1' } : {})) } }, 'one', {}, 'one-envelope', 'cgroup-unbound');
  await fails({ runner: { override: finalOv((n) => (hi(n) ? { events: 'oom 0\noom_kill 1\n' } : {})) } }, 'one', {}, 'one-envelope', 'oom-observed');
  await fails({ hostBytes: 1024 }, 'one', {}, 'one-envelope', 'host-headroom-low');
  await fails({ runner: { override: sampleOv(() => 'garbage') } }, 'one', {}, 'one-idle', 'metrics-read-failed');
  // only one of three API Pods over the per-Pod bound
  await fails({ runner: { override: finalOv((n) => (n === 'api-foundation-a4' ? { peak: String(300 * MIB) } : {})) } }, 'three', {}, 'three-envelope', 'peak-over-bound');
  await fails({ runner: { override: sampleOv((n) => (n === 'api-foundation-a5' ? `${300 * MIB}\ninactive_file 0\n` : `${100 * MIB}\ninactive_file 0\n`)) } }, 'three', {}, 'three-idle', 'p95-over-bound');
});

// =================================================================== PROOF 5.1 privacy negatives
const leakText = (pick, payload) => (id, env) => (id.podUid === 'uid-a3' || id.podUid === 'uid-a1' ? `${logText(id)}${payload(canaryOf(env, pick))}\n` : logText(id));
const raw = (r) => r.canary;
const full = (r) => (r.max ? 'x'.repeat(4096 - r.canary.length) + r.canary : r.kind === 'changed-input' ? r.canary : `synthetic ${r.canary}`);

test('privacy: a complete stream containing a normal, max-4096 or fixed-mismatch canary fails finalize and writes no PASS receipt', async () => {
  const cases = [
    [(r) => r.kind === 'normal' && !r.max, raw], [(r) => r.kind === 'normal' && !r.max, full], [(r) => r.max === true, raw], [(r) => r.max === true, full],
    [(r) => r.kind === 'changed-input', raw], [(r) => r.kind === 'response-loss', raw], [(r) => r.kind === 'burst', raw],
  ];
  for (const [pick, payload] of cases) {
    const stageName = pick({ kind: 'burst' }) ? 'restore' : 'park-one';
    const env = makeEnv();
    const r = await campaign(env, 'finalize', { [stageName]: { text: leakText(pick, payload) } });
    assert.equal(r.stageEnd.stage, 'finalize');
    assert.equal(r.halt, true);
    assert.notEqual(r.overall, 'PASS');
    assert.equal(caseOf(r, 'privacy').outcome, 'FAIL');
    assert.ok(caseOf(r, 'privacy').reasons.some((x) => /canary|hit/.test(x)), JSON.stringify(caseOf(r, 'privacy').reasons));
    assert.equal(nodeFs.existsSync(join(env.dir, 'receipt.json')), false);
    const summary = nodeFs.readdirSync(env.dir).filter((n) => /summary/.test(n)).map((n) => nodeFs.readFileSync(join(env.dir, n), 'utf8')).join('');
    for (const rec of journal(env).filter((x) => x.type === 'privacy-input')) assert.ok(!summary.includes(rec.canary));
  }
});

test('privacy: missing restart-only incarnation stream, unreadable/partial streams and missing canary evidence fail', async () => {
  const lost = await fails({}, 'finalize', { finalize: { before: (_s, e) => nodeFs.rmSync(join(e.dir, metaFile('uid-a2'))) } }, 'shutdown', 'retained-meta-absent');
  assert.notEqual(caseOf(lost.r, 'privacy').outcome, 'PASS');
  assert.equal(nodeFs.existsSync(join(lost.env.dir, 'receipt.json')), false);
  await fails({}, 'finalize', { finalize: { before: (_s, e) => nodeFs.rmSync(join(e.dir, logFile('uid-w2'))) } }, 'shutdown', 'retained-log-absent');
  await fails({}, 'finalize', { finalize: { before: (_s, e) => nodeFs.writeFileSync(join(e.dir, logFile('uid-a5')), Buffer.from([0xff, 0xfe])) } }, 'shutdown', 'retained-log-invalid-utf8');
  // empty canary evidence at adapter level: no privacy-input records at all
  const env = makeEnv();
  await campaign(env, 'restore');
  env.c.mode = 'parked';
  writeClaim(env, 'closed-after-finalize');
  const a = await adaptersFor(env, 'finalize');
  const out = [];
  const res = await a.finalize({ args: parseArgs(argv('finalize')), stage: 'finalize', records: journal(env).filter((r) => r.type !== 'privacy-input'), original: null, append: (r) => out.push(r) });
  assert.equal(caseOf(res, 'privacy').outcome, 'FAIL');
  assert.ok(caseOf(res, 'privacy').reasons.includes('canaries-missing'));
  assert.ok(out.filter((r) => r.type === 'privacy-scan').every((r) => r.canaryCount === 0));
});

test('privacy: duplicate, wrong-identity, wrong-hash scan evidence and a late invalidation each fail finalize', async () => {
  const run = async (append) => {
    const env = makeEnv();
    const r = await campaign(env, 'finalize', { finalize: { append } });
    assert.equal(r.stageEnd.stage, 'finalize');
    assert.equal(r.halt, true);
    assert.notEqual(r.overall, 'PASS');
    assert.equal(nodeFs.existsSync(join(env.dir, 'receipt.json')), false);
    return r;
  };
  await run((rec, app) => { app(rec); if (rec.type === 'privacy-scan') app(rec); });
  await run((rec, app) => app(rec.type === 'privacy-scan' ? { ...rec, streamSha256: 'e'.repeat(64) } : rec));
  await run((rec, app) => app(rec.type === 'privacy-scan' ? { ...rec, identity: { ...rec.identity, podUid: 'uid-ghost' } } : rec));
  await run((rec, app) => app(rec.type === 'privacy-scan' ? { ...rec, canarySetSha256: 'e'.repeat(64) } : rec));
  await run((rec, app) => app(rec.type === 'privacy-scan' ? { ...rec, canaryCount: 1 } : rec));
  await run((rec, app) => { if (!(rec.type === 'privacy-scan' && rec.identity.podUid === 'uid-w3')) app(rec); });
  await run((rec, app) => { app(rec); if (rec.type === 'private-exposure') app({ type: 'invalidate', reason: 'late' }); });
});

// =================================================================== PROOF 5.2 private exposure
const FD = 'sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode';
const row = (n, addr, port, st, inode) => `   ${n}: ${addr}:${port} 00000000:0000 ${st} 00000000:00000000 00:00000000 00000000     0        0 ${inode} 1 0 100 0 0`;
function runSocket({ t4 = [], t6 = [], fds = {}, fail = {}, header = FD, flip = false } = {}) {
  let n = 0;
  const table = (rows) => Buffer.from([header, ...rows].join('\n') + '\n');
  const fsSim = {
    readFileSync: (p) => {
      if (fail[p]) throw new Error(fail[p]);
      if (p === '/proc/net/tcp') { n += 1; return flip && n > 1 ? table([...t4, row(9, '0100007F', '0BBC', '0A', '999')]) : table(t4); }
      if (p === '/proc/net/tcp6') return table(t6);
      throw new Error('ENOENT');
    },
    readdirSync: () => Object.keys(fds),
    readlinkSync: (p) => { const k = p.split('/').pop(); if (!(k in fds)) { const e = new Error('gone'); e.code = 'ENOENT'; throw e; } return fds[k]; },
  };
  let out = '';
  vm.runInNewContext(SOCKET_LITERAL, { require: () => fsSim, process: { stdout: { write: (x) => { out += x; } } }, JSON, Buffer, Error, Object });
  return JSON.parse(out);
}
const LISTEN = row(0, '0100007F', '0BBC', '0A', '555');
test('SOCKET_LITERAL on synthetic proc inputs: only one PID1-owned IPv4 loopback listener on 3004 passes', () => {
  assert.deepEqual(runSocket({ t4: [LISTEN], fds: { 3: 'socket:[555]', 0: '/dev/null' } }), { l4: 1, l6: 0, loopback: true, pid1: true });
  assert.deepEqual(runSocket({ t4: [row(0, '00000000', '0BBC', '0A', '555')], fds: { 3: 'socket:[555]' } }), { l4: 1, l6: 0, loopback: false, pid1: false });
  assert.deepEqual(runSocket({ t4: [LISTEN, row(1, '0100007F', '0BBC', '0A', '556')], fds: { 3: 'socket:[555]' } }).loopback, false);
  assert.deepEqual(runSocket({ t4: [LISTEN, row(1, '00000000', '0BBC', '0A', '556')], fds: { 3: 'socket:[555]' } }).l4, 2);
  assert.equal(runSocket({ t4: [LISTEN], t6: [row(0, '00000000000000000000000001000000', '0BBC', '0A', '600')], fds: { 3: 'socket:[555]' } }).l6, 1);
  assert.equal(runSocket({ t4: [LISTEN], t6: [row(0, '00000000000000000000000000000000', '0BBC', '0A', '600')], fds: { 3: 'socket:[555]' } }).l6, 1);
  assert.equal(runSocket({ t4: [LISTEN], fds: { 3: 'socket:[777]' } }).pid1, false, 'listener not owned by PID 1');
  assert.deepEqual(runSocket({ t4: [row(0, '0100007F', '0BBC', '01', '555')], fds: { 3: 'socket:[555]' } }), { l4: 0, l6: 0, loopback: false, pid1: false });
  assert.deepEqual(runSocket({ t4: [row(0, '0100007F', '1F90', '0A', '555')], fds: { 3: 'socket:[555]' } }).l4, 0, 'other port is not the 3004 listener');
  assert.equal(runSocket({ t4: [LISTEN], fds: { 3: 'socket:[555]' }, fail: { '/proc/net/tcp6': 'EACCES' } }).err, 'EACCES');
  assert.equal(runSocket({ t4: [LISTEN], header: 'garbage' }).err, 'table-header');
  assert.equal(runSocket({ t4: ['0: nonsense'] }).err, 'table-malformed');
  assert.equal(runSocket({ t4: [LISTEN], fds: { 3: 'socket:[555]' }, flip: true }).err, 'unstable');
  assert.equal(runSocket({ t4: [LISTEN], fds: Object.fromEntries(Array.from({ length: 4097 }, (_, i) => [i, 'socket:[1]'])) }).err, 'fd-overflow');
  assert.equal(runSocket({ t4: Array.from({ length: 2500 }, (_, i) => row(i, '0100007F', '1F90', '01', '1')) }).err, 'table-overflow');
  assert.ok(!/Date|random|fetch|connect/.test(SOCKET_LITERAL), 'literal is read-only');
});

const exposureFails = (over, mutBefore, reason) => fails(over, 'one', { one: { before: mutBefore } }, 'one-admission', reason);
test('exposure negatives: wildcard/IPv6/second/non-PID1 listener, unreadable table, failed probe and changed spec fail admission', async () => {
  const sock = (o) => ({ runner: { override: (cmd, args) => (cmd === 'kubectl' && isExec(args) && litOf(args) === SOCKET_LITERAL ? ok(JSON.stringify(o)) : undefined) } });
  await exposureFails(sock({ l4: 1, l6: 0, loopback: false, pid1: false }), () => {}, 'listener-scope');
  await exposureFails(sock({ l4: 1, l6: 1, loopback: true, pid1: true }), () => {}, 'listener-scope');
  await exposureFails(sock({ l4: 2, l6: 0, loopback: false, pid1: false }), () => {}, 'listener-scope');
  await exposureFails(sock({ l4: 1, l6: 0, loopback: true, pid1: false }), () => {}, 'listener-scope');
  await exposureFails(sock({ l4: 1, l6: 0, loopback: true, pid1: true, extra: 1 }), () => {}, 'listener-scope');
  await exposureFails(sock({ err: 'table-header' }), () => {}, 'socket-table-header');
  await exposureFails(sock({ err: 'EACCES' }), () => {}, 'socket-inspect-error');
  await exposureFails({ runner: { override: (cmd, args) => (cmd === 'kubectl' && isExec(args) && litOf(args) === SOCKET_LITERAL ? ok('not json') : undefined) } }, () => {}, 'socket-output-invalid');
  await exposureFails({ runner: { override: (cmd, args) => (cmd === 'kubectl' && isExec(args) && litOf(args) === SOCKET_LITERAL ? bad() : undefined) } }, () => {}, 'socket-exec-failed');
  await exposureFails({}, (_s, e) => { e.c.probeFail = true; }, 'probe-startup-failed');
  await exposureFails({}, (_s, e) => { e.c.podMut = (p, role) => { if (role === 'api-foundation') p.spec.containers[0].readinessProbe.exec.command[2] = 'live'; }; }, 'probe-spec');
  await exposureFails({}, (_s, e) => { e.c.podMut = (p, role) => { if (role === 'api-foundation') p.spec.containers[0].livenessProbe = { httpGet: { path: '/', port: 3004 }, timeoutSeconds: 2 }; }; }, 'probe-spec');
  await exposureFails({}, (_s, e) => { e.c.podMut = (p, role) => { if (role === 'api-foundation') p.spec.containers[0].startupProbe.timeoutSeconds = 5; }; }, 'probe-timeout');
  await exposureFails({}, (_s, e) => { e.c.depMut = (d, role) => { if (role === 'api-foundation') d.spec.template.spec.containers[0].startupProbe.periodSeconds = 99; }; }, 'probe-thresholds');
  await exposureFails({}, (_s, e) => { e.c.podMut = (p, role) => { if (role === 'api-foundation') p.spec.containers[0].ports = [{ containerPort: 3004, hostPort: 3004 }]; }; }, 'host-port');
  await exposureFails({}, (_s, e) => { e.c.podMut = (p, role) => { if (role === 'api-foundation') p.spec.hostNetwork = true; }; }, 'host-network');
  await exposureFails({}, (_s, e) => { e.c.podMut = (p, role) => { if (role === 'api-foundation') p.spec.containers.push({ name: 'sidecar' }); }; }, 'container-set');
  const r = await exposureFails({}, (_s, e) => { e.c.probeFail = true; }, 'probe-startup-failed');
  assert.ok(privateExposure(r.env).some((x) => x.phase === 'before' && x.ok === false && x.reasons.includes('probe-startup-failed')));
  assert.ok(!JSON.stringify(privateExposure(r.env)).includes('stderr'), 'static reason codes only');
});

test('inventory negatives: extra Service/Ingress/EndpointSlice/hostPort/forward, changed defaults and a missing read fail', async () => {
  const slice = (target) => ({ kind: 'EndpointSlice', metadata: { name: 'es' }, endpoints: [{ addresses: ['10.9.9.9'], targetRef: target }] });
  await exposureFails({}, (_s, e) => { e.c.extra.push({ kind: 'Ingress', metadata: { name: 'i' } }); }, 'ingress-present');
  await exposureFails({}, (_s, e) => { e.c.services = [...e.c.services, 'extra-svc']; }, 'services-set');
  await exposureFails({}, (_s, e) => { e.c.extra.push(slice({ uid: 'uid-a1', name: 'api-foundation-a1' })); }, 'endpoint-targets-api');
  await exposureFails({}, (_s, e) => { e.c.extra.push({ kind: 'Endpoints', metadata: { name: 'e' }, subsets: [{ addresses: [{ ip: '10.9.9.8', targetRef: { name: 'api-foundation-a1' } }] }] }); }, 'endpoint-targets-api');
  await exposureFails({}, (_s, e) => { e.c.depMut = (d, role) => { if (role === 'api-foundation') d.spec.template.spec.containers[0].ports = [{ hostPort: 8080 }]; }; }, 'template-host-port');
  await exposureFails({}, (_s, e) => { e.c.depMut = (d, role) => { if (role === 'agent-worker') d.spec.template.spec.hostNetwork = true; }; }, 'template-host-network');
  await exposureFails({}, (_s, e) => { e.c.serviceUid = 'changed-uid'; }, 'default-inventory-drift');
  await exposureFails({ owners: {} }, (_s, e) => { e.owners.validateInventory = () => ({ ok: false, id: 'extra-thing' }); }, 'inventory-extra-thing');
  await exposureFails({}, (_s, e) => { e.c.fwdArgv = Buffer.from('kubectl\0--context\0x\0port-forward\0svc/game-api\0'); }, 'forward-argv');
  await exposureFails({}, (_s, e) => { e.c.fwdArgv = Buffer.from('nonsense'); }, 'forward-cmdline-unreadable');
  await exposureFails({}, (_s, e) => { e.c.tilt = { items: [{ metadata: { name: 'pf' } }] }; }, 'tilt-forward-present');
  await exposureFails({ runner: { override: (cmd) => (cmd === 'tilt' ? bad() : undefined) } }, () => {}, 'tilt-query-failed');
  await exposureFails({}, (_s, e) => { let n = 0; e.owners.observeOwnership = () => { n += 1; return { state: 'active', processesStopped: false, incarnation: { gamePort: 3100, tiltPort: 1 }, forward: { pid: FWD_PID, processStartTicks: String(n), state: 'owned' } }; }; }, 'forward-incarnation-changed');
  await fails({ runner: { override: (cmd, args) => (cmd === 'kubectl' && args.some((x) => /^deployments,/.test(x)) ? bad() : undefined) } }, 'preflight', {}, 'fresh-slot', 'observation-unavailable');
  await exposureFails({}, (_s, e) => { const o = e.owners.readRegistry; e.owners.readRegistry = () => { if (e.c.mode !== 'parked') throw new Error('unreadable'); return o(); }; }, 'observation-unavailable');
  await exposureFails({ runner: { override: (cmd, args) => (cmd === 'kubectl' && isExec(args) && litOf(args) === SOCKET_LITERAL ? { ...ok('{}'), timedOut: true } : undefined) } }, () => {}, 'socket-exec-failed');
  // survivor forward after park
  await fails({}, 'park-one', { 'park-one': { before: (_s, e) => { e.owners.observeOwnership = () => ({ state: 'parked', processesStopped: true, forward: { state: 'owned' } }); } } }, 'park-one', 'owned-process-survivor');
});

// =================================================================== T02 defect found by T03 (documented, not fixed here)
test('real watcher rows (carrying identity) must not re-journal departed Pods into a later active stage', async () => {
  const env = makeEnv();
  env.realRows = true;
  const r = await campaign(env, 'restart-one');
  assert.equal(r.halt, false, JSON.stringify(r.cases.filter((x) => x.outcome !== 'PASS')));
});
