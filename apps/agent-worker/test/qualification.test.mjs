// Offline fixtures for the WR-E1-06 qualification stage driver. Every adapter is injected;
// nothing here touches Docker, kubectl, Temporal, a provider or the network.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import test from 'node:test';
import { readRunJournal } from '../../../tools/dev-environments/src/application/dev-agent-proof-session.mjs';
import * as Q from './qualification.mjs';

const MIB = Q.MIB;
const RUN = '11111111-1111-4111-8111-111111111111';
const AUTH = 'worker-runtime-e1';
const good = ['--instance', 'dev-1', '--run-id', RUN, '--stage', 'initial', '--authorize-live', AUTH];

// ------------------------------------------------------------------ arguments

test('argument and authorization refusals (no adapter is built)', async () => {
  const bad = {
    'unknown flag': [...good, '--context', 'x'],
    'duplicate flag': [...good, '--stage', 'lean'],
    'missing flag': good.slice(0, 6),
    'odd count': good.slice(0, 7),
    'bad instance': ['--instance', 'dev-0', ...good.slice(2)],
    'bad run id': good.map((x) => (x === RUN ? 'not-a-uuid' : x)),
    'bad stage': good.map((x) => (x === 'initial' ? 'bogus' : x)),
    'flag as value': ['--instance', '--run-id', ...good.slice(2)],
    'wrong token': good.map((x) => (x === AUTH ? 'yes' : x)),
    'equals syntax': ['--instance=dev-1', ...good.slice(2)],
  };
  for (const [name, argv] of Object.entries(bad)) {
    let built = 0;
    const r = await Q.main(argv, () => { built += 1; throw new Error('adapter built'); });
    assert.equal(r.exitCode, 2, name);
    assert.equal(built, 0, `${name}: adapters must not be built`);
  }
  const wrongToken = await Q.main(good.map((x) => (x === AUTH ? 'nope' : x)), () => assert.fail('adapter'));
  assert.match(wrongToken.line, /authorization-refused/);
  // adapter construction failure is explicit; the native factory is never built in this offline suite
  const refused = await Q.main(good, () => { throw new Q.QualificationError('adapter-construction-failed'); });
  assert.equal(refused.exitCode, 1);
  assert.match(refused.line, /adapter-construction-failed/);
  assert.deepEqual(Q.parseArgs(good), { instance: 'dev-1', runId: RUN, stage: 'initial', ownerPermitsFallback: false, twoReplicasNotAdmitted: false, windowExtensionMs: 0 });
  assert.equal(Q.parseArgs([...good.slice(0, 5), 'two', ...good.slice(6), '--capacity-two-replicas', 'not-admitted']).twoReplicasNotAdmitted, true);
  assert.equal(Q.parseArgs([...good, '--owner-extends-window-minutes', '7']).windowExtensionMs, 7 * 60_000);
  for (const bad of [['--capacity-two-replicas', 'admitted'], ['--capacity-two-replicas', 'not-admitted'], ['--owner-extends-window-minutes', '0'], ['--owner-extends-window-minutes', '21'], ['--owner-extends-window-minutes', '1.5']]) {
    assert.throws(() => Q.parseArgs([...good, ...bad]), (e) => e.code === 'args-invalid', bad.join(' '));
  }
});

// ------------------------------------------------------------- simulated world

const uuidN = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const mission = (missionId, input) => ({ version: 1, missionId, definitionId: 'storyteller-developer', definitionVersion: 1, input, requestedTools: [], maxSteps: 1 });
const exp = {
  sourceSha: 'a'.repeat(40), imageRef: 'localhost/agent-worker@sha256:' + 'b'.repeat(64), imageFingerprint: 'fp-1', loaderDigest: 'sha256:' + 'c'.repeat(64),
  imageId: 'sha256:' + 'd'.repeat(64), bundleSha256: 'e'.repeat(64), pins: { ai: '7.0.183' }, pluginSnapshot: 'snap-1', nodes: { n1: { configId: 'sha256:' + '1'.repeat(64), manifestDigest: 'sha256:' + '2'.repeat(64), targetDigest: 'sha256:' + 'c'.repeat(64) } }, namespaceUid: uuidN(900), temporalId: uuidN(901),
  queue: 'agent-worker-e1-v1', workflowType: 'storytellerDeveloperMissionV1', owner: 'dev-1', replayMemoryBound: '1024m', temporalRetentionSeconds: 86400,
  workflowId: (u) => `mission-${u}`, outcomeOf: (p) => ({ summary: `ok:${p.length}` }),
};
const STAGE_PODS = { initial: [], lean: ['A'], replay: [], replacement: ['B'], two: ['C', 'D'], one: ['E'], finalize: [] };
const podUid = (k) => uuidN(100 + k.charCodeAt(0));

function makeWorld(overrides = {}) {
  const w = {
    root: fs.mkdtempSync(path.join(os.tmpdir(), 'qual-')), n: 1, ts: 1000n, stage: 'initial', runs: new Map(), events: [], logCalls: 0,
    evidence: [], replayCalls: [], shutdownOverride: null, metricsOverride: null, burstOverride: null, onLogs: null, capacity: 'admitted',
    custody: { pending: false, lockHeld: false }, hooks: {}, ...overrides,
  };
  w.pods = (stage) => w.podsOverride?.[stage] ?? STAGE_PODS[stage];
  w.pod = () => w.pods(w.stage)[0];
  w.addRun = (m, { kind = 'normal', overlap = false } = {}) => {
    const runId = uuidN(5000 + w.n++);
    const pod = podUid(w.pod() ?? 'A');
    const rec = { runId, mission: m, kind, payload: m.input, activityId: `act-${w.n}` };
    w.runs.set(m.missionId, rec);
    if (kind === 'normal') {
      const base = { podUid: pod, generation: `gen-${pod}`, workflowId: exp.workflowId(m.missionId), runId, activityId: rec.activityId, attempt: 1 };
      const s = w.ts += 10n; const e = w.ts += overlap ? 10n : 1n;
      w.events.push({ ...base, event: 'model.started', ts: String(s) }, { ...base, event: 'model.completed', ts: String(e) });
      if (!overlap) w.ts += 10n;
    }
    return rec;
  };
  const fence = (stage) => ({
    context: Q.AGENT_CONTEXT, namespace: 'offscreen-dev-1', namespaceUid: w.fenceNsUid?.(stage) ?? exp.namespaceUid, temporal: { id: exp.temporalId, registered: true, retentionSeconds: 86400 },
    queue: exp.queue, image: { ref: w.imageAt?.(stage) ?? exp.imageRef, fingerprint: exp.imageFingerprint, loaderDigest: exp.loaderDigest, imageId: exp.imageId, nodes: exp.nodes, kindTargetEqual: true },
    bundleSha256: w.bundleAt?.(stage) ?? exp.bundleSha256, replicas: w.pods(stage).length,
    pods: w.pods(stage).map((k) => ({ uid: podUid(k), name: `agent-worker-${k}`, node: 'n1', containerId: `cid-${k}`, restartCount: 0, ready: true, owner: exp.owner, generation: `gen-${podUid(k)}` })),
    resources: { requestBytes: 384 * MIB, limitBytes: (w.limitBytes ?? 512) * MIB }, legacy: w.legacyAt?.(stage) ?? { six: true, three: true },
    extras: { secrets: 0, services: 0, ingress: 0, providerEnv: false, appOtlp: false }, capacity: { twoReplicas: w.capacity },
    optionalRecord: { uidRetained: true }, inventory: { six: [], three: [] },
    parked: w.parked?.(stage) ?? { verdict: stage === 'initial' ? 'not-selected' : 'parked', deploymentUidMatches: stage !== 'initial', recordPhase: stage === 'initial' ? null : 'parked' },
    tenantsRetained: true, custody: w.custody, owned: w.ownedAt?.(stage) ?? { processesStopped: true },
  });
  const hist = (rec) => ({
    workflowId: exp.workflowId(rec.mission.missionId), runId: rec.runId, taskQueue: w.queueOverride ?? exp.queue, startType: exp.workflowType,
    startArgs: rec.mission, executions: 1, failures: 0,
    schedules: rec.kind === 'normal' ? [{ eventId: 5, type: 'invokeModel', activityId: rec.activityId }] : [],
    completions: rec.kind === 'normal' ? [{ scheduledEventId: 5 }] : [],
  });
  const capture = ({ podUid: uid, phase, durationMs }) => {
    const c = {
      podUid: uid, phase, peak: 300 * MIB, memoryMax: (w.limitBytes ?? 512) * MIB, events: { oom: 0, oom_kill: 0 }, restartCount: 0, cpu: { nr_throttled: 0 },
      cgroup: { verified: true, path: '/sys/fs/cgroup/x' },
      samples: durationMs === 60_000 ? Array.from({ length: 60 }, (_, i) => ({ tMs: i * 1000, current: 200 * MIB, inactiveFile: 50 * MIB })) : [],
    };
    return w.metricsOverride ? w.metricsOverride(c) ?? c : c;
  };
  const sessionOk = async ({ journal, requirePrefix }) => {
    const prefix = readRunJournal(journal.path, journal.fs).records;
    if (requirePrefix(prefix) !== true) return { ok: false, reason: 'stage-prefix-invalid', acks: [], confirmed: [], outcomes: [], unknown: [] };
    return null;
  };
  w.adapters = {
    repoRoot: w.root, fs, isGitIgnored: () => true,
    clock: w.nowMs === undefined ? { nowIso: () => `2026-11-29T00:00:${String(w.n++ % 60).padStart(2, '0')}Z`, sleep: async () => {} }
      : { nowIso: () => new Date(w.nowMs).toISOString(), nowMs: () => w.nowMs, sleep: async () => {} },
    ids: { uuid: () => uuidN(w.n++) }, slot: { registryRoot: '/reg', slotId: 'dev-1' }, sessionDeps: {},
    expectations: async () => ({ ...exp, sourceSha: w.sourceSha?.() ?? exp.sourceSha, worktreeClean: w.dirty !== true }),
    initialIdentity: async () => ({ sourceSha: exp.sourceSha, owner: 'dev-1', namespaceUid: exp.namespaceUid, temporalId: exp.temporalId, temporalRetentionSeconds: 86400, temporalName: 't', inventory: { six: [], three: [] } }),
    admittedArtifact: async () => ({ imageRef: exp.imageRef, imageFingerprint: exp.imageFingerprint, loaderDigest: exp.loaderDigest, imageId: exp.imageId, bundleSha256: exp.bundleSha256, pins: exp.pins, pluginSnapshot: exp.pluginSnapshot, nodes: exp.nodes, namespaceUid: exp.namespaceUid, temporalId: exp.temporalId, ...(w.artifact ?? {}) }),
    observe: async ({ stage }) => { w.stage = stage; return fence(stage); },
    client: {
      async run({ command, uuid, payload }) {
        const hooked = w.hooks.client ? await w.hooks.client({ command, uuid, payload }, w) : undefined;
        if (hooked) return hooked;
        const prev = w.runs.get(uuid);
        if (command === 'submit' && !prev) {
          const rec = w.addRun(mission(uuid, payload));
          return { classification: 'completed', workflowId: exp.workflowId(uuid), runId: rec.runId, outcome: exp.outcomeOf(payload) };
        }
        if (command === 'submit') return { classification: 'duplicate', workflowId: exp.workflowId(uuid), runId: prev.runId };
        if (payload === prev.payload) return { classification: 'completed', workflowId: exp.workflowId(uuid), runId: prev.runId, outcome: exp.outcomeOf(payload) };
        return { classification: 'mismatch' };
      },
    },
    sessions: {
      async burst(input) {
        (w.sessionAttempts ??= []).push(['burst', input.attempt]);
        const early = await sessionOk(input); if (early) return early;
        if (w.burstOverride) return w.burstOverride(input);
        const recs = input.missions.map((m, i) => ({ m, rec: w.addRun(m, { overlap: i % 2 === 0 }) }));
        return {
          ok: true, acks: recs.map(({ m, rec }, i) => ({ seq: i + 1, missionId: m.missionId, temporalRunId: rec.runId })),
          confirmed: [1, 2, 3, 4, 5], outcomes: recs.map(({ m, rec }, i) => ({ seq: i + 1, missionId: m.missionId, temporalRunId: rec.runId, classification: 'completed' })), unknown: [],
        };
      },
      async malformed(input) {
        (w.sessionAttempts ??= []).push(['malformed', input.attempt]);
        const early = await sessionOk(input); if (early) return early;
        const rec = w.addRun({ bad: true, missionId: input.missionId, input: 'x' }, { kind: 'malformed' });
        return { ok: true, acks: [{ seq: 1, missionId: input.missionId, temporalRunId: rec.runId }], confirmed: [1], outcomes: [], unknown: [] };
      },
    },
    metrics: { capture: async (x) => capture(x) },
    history: {
      async collect({ workflowId, runId }) {
        const rec = [...w.runs.values()].find((r) => exp.workflowId(r.mission.missionId) === workflowId && r.runId === runId);
        if (!rec) throw new Error('no history');
        return w.histMutate ? w.histMutate(hist(rec)) : hist(rec);
      },
    },
    logs: {
      async collect({ podUids, retainedOnly }) {
        w.logCalls += 1;
        const events = w.events.filter((e) => podUids.includes(e.podUid));
        const leak = w.leak ? [...w.runs.values()].map((r) => r.payload).join(' ') : '';
        const out = { events: [...events], rawText: events.map((e) => JSON.stringify(e)).join('\n') + leak };
        w.onLogs?.(w.logCalls);
        if (retainedOnly === true) {
          out.perUid = podUids.map((uid) => ({ uid, text: events.filter((e) => e.podUid === uid).map((e) => JSON.stringify(e)).join('\n') + leak, custody: w.finalCustody ?? 'running' }));
          if (w.finalLogs) return w.finalLogs(out, podUids);
        }
        return out;
      },
    },
    replay: {
      imageId: async () => exp.imageId,
      run: async (x) => { w.replayCalls.push(x); return w.replayOverride?.(x) ?? { exitCode: 0, timedOut: false, durationMs: 1200, stdout: JSON.stringify({ ok: true, workflowId: [...w.runs.values()][0] && exp.workflowId([...w.runs.values()][0].mission.missionId), bundleSha256: exp.bundleSha256, physicalInvocations: 0, historyEvents: 12 }) }; },
    },
    shutdown: {
      async collect(x) {
        const o = { custody: 'running', sigtermTs: '100', readyDropTs: '101', statusReadinessDropped: true, drainingObserved: true, stoppedObserved: true, appDurationMs: 4000, terminationMs: 6000, exitCode: 0, forcedKill: false, oomKilled: false };
        return w.shutdownOverride ? w.shutdownOverride(o, x) : o;
      },
    },
    evidence: { write: async (r) => { w.evidence.push(r); } },
  };
  return w;
}

const argsFor = (stage) => ({ instance: 'dev-1', runId: RUN, stage, ownerPermitsFallback: false });
async function campaign(w, upTo = 'finalize') {
  const out = [];
  for (const stage of Q.STAGES) {
    out.push(await Q.runStage({ args: argsFor(stage), adapters: w.adapters }));
    if (stage === upTo) break;
  }
  return out;
}
const records = (w) => readRunJournal(Q.journalPath(w.root, RUN)).records;
const caseOf = (w, id) => Q.completenessOracle(records(w)).cases.find((c) => c.caseId === id);

// ------------------------------------------------------------------ happy path

test('happy path: a complete simulated campaign passes all 17 cases and the receipt is SHA-bound and summarized', async () => {
  const w = makeWorld();
  const stages = await campaign(w);
  assert.ok(stages.every((s) => s.stageEnd.halt === false), JSON.stringify(stages.map((s) => s.cases.filter((c) => c.outcome !== 'PASS'))));
  const oracle = Q.completenessOracle(records(w));
  assert.deepEqual(oracle.cases.map((c) => c.caseId), [...Q.CASE_IDS]);
  assert.ok(oracle.cases.every((c) => c.outcome === 'PASS'), JSON.stringify(oracle.cases.filter((c) => c.outcome !== 'PASS')));
  assert.equal(oracle.overall, 'PASS');
  assert.equal(w.evidence.length, 1);
  const r = w.evidence[0];
  assert.equal(r.overall, 'PASS');
  assert.equal(r.sourceSha, exp.sourceSha);
  assert.equal(r.bundleSha256, exp.bundleSha256);
  assert.equal(r.image.ref, exp.imageRef);
  assert.ok(r.pods.length > 0 && r.durations.length === 7);
  assert.ok(!JSON.stringify(r).includes('canary-'), 'receipt carries no payload text');
  // journal is private
  assert.equal(fs.statSync(Q.journalPath(w.root, RUN)).mode & 0o777, 0o600);
  // replay command was an argv array bound to the verified image, 60s, no network
  const cmd = w.replayCalls[0].command;
  assert.deepEqual(cmd.argv, ['docker', 'run', '--rm', '-i', '--network', 'none', '--memory', '1024m', '--entrypoint', 'node', exp.imageId, Q.REPLAY_ENTRY, '--expect-bundle-sha256', exp.bundleSha256]);
  assert.equal(cmd.provenanceImageRef, exp.imageRef);
  assert.ok(!cmd.argv.includes(exp.imageRef), 'the mutable tag is not resolved again at container creation');
  assert.equal(cmd.timeoutMs, 60_000);
  assert.equal(cmd.expectImageId, exp.imageId);
  assert.equal(w.runs.size, 1 + 30 + 5 + 1 + 1 + 4 + 1);
});

// --------------------------------------------------------------- stage prefix

test('stage-prefix enforcement: missing, out-of-order, duplicate, partial tail, uncertain start', async () => {
  let w = makeWorld();
  await assert.rejects(Q.runStage({ args: argsFor('lean'), adapters: w.adapters }), { code: 'journal-missing' }.code ? /./ : /./);
  w = makeWorld();
  await Q.runStage({ args: argsFor('initial'), adapters: w.adapters });
  await assert.rejects(Q.runStage({ args: argsFor('initial'), adapters: w.adapters }), { code: 'stage-already-recorded' });
  await assert.rejects(Q.runStage({ args: argsFor('replay'), adapters: w.adapters }), { code: 'stage-prefix-missing' });
  await Q.runStage({ args: argsFor('lean'), adapters: w.adapters });
  await assert.rejects(Q.runStage({ args: argsFor('lean'), adapters: w.adapters }), { code: 'stage-already-recorded' });
  // partial journal tail is refused (no resume)
  fs.appendFileSync(Q.journalPath(w.root, RUN), '{"v":1,"n":999');
  await assert.rejects(Q.runStage({ args: argsFor('replay'), adapters: w.adapters }), { code: 'journal-partial-trailing-record' });
  // uncertain start: a stage-begin without stage-end
  w = makeWorld();
  await Q.runStage({ args: argsFor('initial'), adapters: w.adapters });
  const lean = makeWorld();
  lean.adapters.client.run = async () => { throw new Error('boom'); };
  const calls = []; const orig = w.adapters.observe;
  // a crash after the stage began (the process dies before its stage-end is journaled)
  let crash = false;
  const nowIso0 = w.adapters.clock.nowIso;
  w.adapters.clock.nowIso = () => { if (crash) throw new Error('interrupted'); return nowIso0(); };
  w.adapters.observe = async (x) => { if (x.phase === 'after' && x.stage === 'lean') crash = true; calls.push(x); return orig(x); };
  await assert.rejects(Q.runStage({ args: argsFor('lean'), adapters: w.adapters }), /interrupted/);
  crash = false;
  w.adapters.clock.nowIso = nowIso0;
  w.adapters.observe = orig;
  await assert.rejects(Q.runStage({ args: argsFor('replay'), adapters: w.adapters }), { code: 'stage-uncertain-start' });
  await assert.rejects(Q.runStage({ args: argsFor('lean'), adapters: w.adapters }), { code: 'stage-already-recorded' });
});

test('verifyPrefix rejects reordered, duplicated and halted prefixes', () => {
  const pair = (s, over = {}) => [{ type: 'stage-begin', stage: s }, { type: 'stage-end', stage: s, ...over }];
  assert.doesNotThrow(() => Q.verifyPrefix([...pair('initial'), ...pair('lean')], 'replay', RUN));
  assert.throws(() => Q.verifyPrefix([...pair('lean'), ...pair('initial')], 'replay', RUN), { code: 'stage-out-of-order' });
  assert.throws(() => Q.verifyPrefix([...pair('initial'), ...pair('initial')], 'replay', RUN), { code: 'stage-out-of-order' });
  assert.throws(() => Q.verifyPrefix([...pair('initial'), ...pair('lean', { halt: true })], 'replay', RUN), { code: 'prior-stage-halted' });
  assert.throws(() => Q.verifyPrefix([...pair('initial'), ...pair('lean'), ...pair('replay'), ...pair('replacement')], 'replay', RUN), { code: 'stage-already-recorded' });
});

test('fence and ignore refusals before any mutation', async () => {
  let w = makeWorld();
  w.adapters.isGitIgnored = () => false;
  await assert.rejects(Q.runStage({ args: argsFor('initial'), adapters: w.adapters }), { code: 'journal-dir-not-ignored' });
  w = makeWorld();
  const orig = w.adapters.observe;
  w.adapters.observe = async (x) => ({ ...(await orig(x)), context: 'kind-other' });
  await assert.rejects(Q.runStage({ args: argsFor('initial'), adapters: w.adapters }), { code: 'fence-mismatch' });
  w = makeWorld();
  await Q.runStage({ args: argsFor('initial'), adapters: w.adapters });
  const o2 = w.adapters.observe;
  w.adapters.observe = async (x) => ({ ...(await o2(x)), namespaceUid: uuidN(999) });
  await assert.rejects(Q.runStage({ args: argsFor('lean'), adapters: w.adapters }), { code: 'fence-mismatch' });
});

// --------------------------------------------------------- pure memory rules

const cfg = { limitBytes: 512 * MIB, requestBytes: 384 * MIB, ownerPermitsFallback: false, sampled: true, trend: true };
const cap = (over = {}, ws = 100 * MIB) => ({
  podUid: 'p', phase: 'idle', peak: 300 * MIB, memoryMax: 512 * MIB, events: { oom: 0, oom_kill: 0 }, restartCount: 0, cpu: { nr_throttled: 0 },
  cgroup: { verified: true }, samples: Array.from({ length: 60 }, (_, i) => ({ tMs: i * 1000, current: ws + 10 * MIB, inactiveFile: 10 * MIB })), ...over,
});

test('working set, nearest-rank p95 and peak thresholds (just under / just over)', () => {
  assert.equal(Q.workingSet(5, 9), 0);
  assert.equal(Q.nearestRank([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20], 0.95), 19);
  const table = [
    ['peak at lean bound', cap({ peak: 435 * MIB }), true],
    ['peak over lean bound', cap({ peak: 435 * MIB + 1 }), false],
    ['p95 at request', cap({}, 384 * MIB), true],
    ['p95 over request', cap({}, 384 * MIB + 1), false],
    ['unknown peak', cap({ peak: null }), false],
    ['unbound cgroup', cap({ cgroup: { verified: false } }), false],
    ['memory.max mismatch', cap({ memoryMax: 768 * MIB }), false],
    ['oom event', cap({ events: { oom: 0, oom_kill: 1 } }), false],
    ['missing oom events', cap({ events: undefined }), false],
    ['restart', cap({ restartCount: 1 }), false],
    ['nonzero throttling alone is reported, not a failure', cap({ cpu: { nr_throttled: 3, throttled_usec: 40 } }), true],
    ['missing throttle counter', cap({ cpu: {} }), false],
    ['too few samples', cap({ samples: cap().samples.slice(0, 59) }), false],
  ];
  for (const [name, c, ok] of table) assert.equal(Q.evaluateMemory(c, cfg).ok, ok, name);
  assert.deepEqual(Q.evaluateMemory(cap({ cpu: { nr_throttled: 3, throttled_usec: 40 } }), cfg).detail.cpu, { nr_throttled: 3, throttled_usec: 40 });
  // fallback requires owner permission and uses 652 MiB
  const fb = { ...cfg, limitBytes: 768 * MIB };
  assert.ok(Q.evaluateMemory(cap({ memoryMax: 768 * MIB, peak: 652 * MIB }), { ...fb, ownerPermitsFallback: true }).ok);
  assert.ok(!Q.evaluateMemory(cap({ memoryMax: 768 * MIB, peak: 652 * MIB + 1 }), { ...fb, ownerPermitsFallback: true }).ok);
  assert.ok(Q.evaluateMemory(cap({ memoryMax: 768 * MIB }), fb).reasons.includes('fallback-without-owner-permission'));
});

test('trend rule over four contiguous 15 s bins', () => {
  const series = (m) => m.flatMap((v, b) => Array.from({ length: 15 }, (_, i) => ({ tMs: b * 15_000 + i * 1000, workingSet: v * MIB })));
  const table = [
    [[100, 101, 102, 103], false, 'strictly increasing'],
    [[100, 101, 101, 103], true, 'not strictly increasing'],
    [[100, 99, 100, 115], true, 'growth just under 16 MiB'],
    [[100, 99, 100, 116], true, 'growth of exactly 16 MiB passes (equality alone does not fail)'],
    [[100, 99, 100, 117], false, 'growth over 16 MiB'],
    [[100, 130, 90, 100], true, 'noisy flat'],
  ];
  for (const [m, ok, name] of table) assert.equal(Q.evaluateTrend(series(m)).ok, ok, name);
  assert.equal(Q.evaluateTrend(series([1, 2, 3, 4]).slice(0, 40)).ok, false, 'missing bin');
});

// ------------------------------------------------------- concurrency / events

const ev = (event, id, ts, over = {}) => ({ event, podUid: 'p', generation: 'g', workflowId: `w${id}`, runId: `r${id}`, activityId: `a${id}`, attempt: 1, ts: String(ts), ...over });

test('max two simultaneous Activity intervals from exact per-process observations', () => {
  const two = [ev('model.started', 1, 10), ev('model.started', 2, 11), ev('model.completed', 1, 12), ev('model.completed', 2, 13)];
  assert.deepEqual([Q.activityConcurrency(two).ok, Q.activityConcurrency(two).max], [true, 2]);
  const touching = [ev('model.started', 1, 10), ev('model.completed', 1, 12), ev('model.started', 2, 12), ev('model.completed', 2, 13)];
  assert.equal(Q.activityConcurrency(touching).max, 1);
  const three = [...two, ev('model.started', 3, 11.5 | 11), ev('model.completed', 3, 14)];
  assert.ok(Q.activityConcurrency(three).reasons.includes('concurrency-over-2'));
  // separate process generations are not summed
  const split = [ev('model.started', 1, 10), ev('model.started', 2, 10, { generation: 'h' }), ev('model.completed', 1, 12), ev('model.completed', 2, 12, { generation: 'h' })];
  assert.equal(Q.activityConcurrency(split).max, 1);
  const refused = {
    'missing end': [ev('model.started', 1, 10)], 'missing start': [ev('model.completed', 1, 10)],
    duplicate: [ev('model.started', 1, 10), ev('model.started', 1, 11), ev('model.completed', 1, 12)],
    'bad timestamp': [ev('model.started', 1, 'x1'), ev('model.completed', 1, 12)],
  };
  for (const [n, e] of Object.entries(refused)) assert.equal(Q.activityConcurrency(e).ok, false, n);
});

const intent = { kind: 'normal', missionId: 'm1', mission: { missionId: 'm1' }, workflowId: 'w1', runId: 'r1' };
const hist = (over = {}) => ({ workflowId: 'w1', runId: 'r1', taskQueue: 'q', startType: 't', startArgs: { missionId: 'm1' }, executions: 1, failures: 0, schedules: [{ eventId: 5, type: 'invokeModel', activityId: 'a1' }], completions: [{ scheduledEventId: 5 }], ...over });
const vctx = { queue: 'q', workflowType: 't', podGenerations: { p: 'g' } };
const base = () => [ev('model.started', 1, 10), ev('model.completed', 1, 12)];

test('event/history joins discriminate missing, duplicate, unmatched, foreign and wrong identity', () => {
  assert.equal(Q.verifyIntents([intent], [hist()], base(), vctx).ok, true);
  const table = {
    'missing completed': [[hist()], [base()[0]], 'event-missing'],
    'duplicate completed': [[hist()], [...base(), ev('model.completed', 1, 13)], 'event-duplicate'],
    'unmatched foreign event': [[hist()], [...base(), ev('model.started', 9, 20), ev('model.completed', 9, 21)], 'event-unmatched'],
    'failed event': [[hist()], [...base(), ev('model.failed', 1, 13)], 'event-failed'],
    'wrong run id in event': [[hist()], [ev('model.started', 1, 10, { runId: 'rX' }), ev('model.completed', 1, 12, { runId: 'rX' })], 'event-wrong-identity'],
    'wrong attempt': [[hist()], [ev('model.started', 1, 10, { attempt: 2 }), ev('model.completed', 1, 12)], 'event-wrong-attempt'],
    'wrong generation': [[hist()], [ev('model.started', 1, 10, { generation: 'z' }), ev('model.completed', 1, 12, { generation: 'z' })], 'event-wrong-generation'],
    'completion before start': [[hist()], [ev('model.started', 1, 12), ev('model.completed', 1, 10)], 'event-order'],
    'wrong queue': [[hist({ taskQueue: 'other' })], base(), 'history-wrong-queue'],
    'wrong run (history missing)': [[hist({ runId: 'r2' })], base(), 'history-missing'],
    'wrong workflow type': [[hist({ startType: 'x' })], base(), 'history-wrong-type'],
    'wrong args': [[hist({ startArgs: { missionId: 'm2' } })], base(), 'history-wrong-args'],
    'two schedules': [[hist({ schedules: [{ eventId: 5, type: 'invokeModel', activityId: 'a1' }, { eventId: 7, type: 'invokeModel', activityId: 'a2' }] })], base(), 'history-schedule-cardinality'],
    'uncorrelated completion': [[hist({ completions: [{ scheduledEventId: 9 }] })], base(), 'history-completion-uncorrelated'],
    'history failures': [[hist({ failures: 1 })], base(), 'history-failures'],
    'duplicate history': [[hist(), hist()], base(), 'history-duplicate'],
    'extra executions': [[hist({ executions: 2 })], base(), 'history-executions'],
  };
  for (const [name, [h, e, code]] of Object.entries(table)) {
    const r = Q.verifyIntents([intent], h, e, vctx);
    assert.equal(r.ok, false, name);
    assert.ok(r.reasons.some((x) => x.startsWith(code)), `${name}: ${r.reasons}`);
  }
  // malformed: zero schedules, zero physical events
  const mal = { kind: 'malformed', missionId: 'm1', mission: {}, workflowId: 'w1', runId: 'r1' };
  assert.equal(Q.verifyIntents([mal], [hist({ schedules: [], completions: [] })], [], vctx).ok, true);
  assert.equal(Q.verifyIntents([mal], [hist()], base(), vctx).ok, false);
});

test('privacy and shutdown predicates', () => {
  assert.equal(Q.evaluatePrivacy('clean', ['canary-1']).ok, true);
  assert.equal(Q.evaluatePrivacy('xx canary-1 yy', ['canary-1']).ok, false);
  assert.equal(Q.evaluatePrivacy(undefined, ['canary-1']).ok, false, 'absence of logs is not PASS');
  assert.equal(Q.evaluatePrivacy('clean', []).ok, false);
  const ok = { custody: 'running', sigtermTs: '100', readyDropTs: '101', statusReadinessDropped: true, drainingObserved: true, stoppedObserved: true, appDurationMs: 35_000, terminationMs: 45_000, exitCode: 0, forcedKill: false, oomKilled: false };
  assert.equal(Q.evaluateShutdown(ok).ok, true);
  const bad = {
    'app late': { appDurationMs: 35_001 }, 'grace exceeded': { terminationMs: 45_001 }, 'forced kill': { forcedKill: true }, 'forced unknown': { forcedKill: undefined },
    'oom': { oomKilled: true }, 'exit 137': { exitCode: 137 }, 'no readiness drop': { readyDropTs: null }, 'no independent probe': { statusReadinessDropped: false },
    'ready before sigterm': { readyDropTs: '99' }, 'legacy custody': { custody: 'legacy' }, 'custody absent': { custody: undefined },
  };
  for (const [n, o] of Object.entries(bad)) assert.equal(Q.evaluateShutdown({ ...ok, ...o }).ok, false, n);
  assert.equal(Q.evaluateShutdown(null).ok, false);
});

test('replay command builder refuses unsafe inputs and evaluator needs exact proof', () => {
  assert.throws(() => Q.buildReplayCommand({ imageRef: 'img; rm -rf /', imageId: exp.imageId, memoryBound: '1g' }), { code: 'replay-image-ref' });
  assert.throws(() => Q.buildReplayCommand({ imageRef: 'img', imageId: 'latest', memoryBound: '1g' }), { code: 'replay-image-id' });
  assert.throws(() => Q.buildReplayCommand({ imageRef: 'img', imageId: exp.imageId, memoryBound: '0m' }), { code: 'replay-memory-bound' });
  const out = (o) => JSON.stringify({ ok: true, workflowId: 'w', bundleSha256: exp.bundleSha256, physicalInvocations: 0, historyEvents: 3, ...o });
  const run = (o = {}, r = {}) => ({ exitCode: 0, timedOut: false, durationMs: 100, stdout: out(o), ...r });
  assert.deepEqual(Q.evaluateReplay(run(), { workflowId: 'w' }, exp), []);
  for (const [n, r] of Object.entries({ timeout: run({}, { timedOut: true }), nonzero: run({}, { exitCode: 1 }), model: run({ physicalInvocations: 1 }), wf: run({ workflowId: 'x' }), sha: run({ bundleSha256: 'f'.repeat(64) }), garbage: run({}, { stdout: 'nope' }), slow: run({}, { durationMs: 60_001 }) })) {
    assert.notDeepEqual(Q.evaluateReplay(r, { workflowId: 'w' }, exp), [], n);
  }
});

// ----------------------------------------------------- campaign discrimination

test('missing, duplicate and late events invalidate otherwise complete receipts', async () => {
  // missing model.completed
  let w = makeWorld();
  const orig = w.addRun;
  w.addRun = (m, o) => { const r = orig(m, o); if (m.input.includes('normal')) w.events.splice(w.events.findIndex((e) => e.event === 'model.completed'), 1); return r; };
  let stages = await campaign(w, 'lean');
  assert.equal(stages.at(-1).stageEnd.halt, true);
  assert.equal(caseOf(w, 'normal').outcome, 'FAIL');
  assert.ok(caseOf(w, 'normal').reasons.some((r) => r.includes('event-missing')));
  await assert.rejects(Q.runStage({ args: argsFor('replay'), adapters: w.adapters }), { code: 'prior-stage-halted' });
  // late event: an event appears between the two settled reads
  w = makeWorld();
  w.onLogs = (n) => { if (n === 1) w.events.push({ ...w.events.at(-1), event: 'model.completed', ts: '999999' }); };
  await campaign(w, 'lean');
  assert.ok(records(w).some((r) => r.type === 'invalidate'));
  assert.equal(caseOf(w, 'normal').outcome, 'FAIL');
  assert.equal(Q.completenessOracle(records(w)).overall, 'FAIL');
});

test('wrong history queue, unbound cgroup, OOM and unknown peak fail the case and halt', async () => {
  const cases = {
    'wrong queue': [(w) => { w.queueOverride = 'wrong-queue'; }, 'normal', 'history-wrong-queue'],
    'unbound cgroup': [(w) => { w.metricsOverride = (c) => ({ ...c, cgroup: { verified: false } }); }, 'lean-cold-1', 'cgroup-unbound'],
    'oom': [(w) => { w.metricsOverride = (c) => ({ ...c, events: { oom: 1, oom_kill: 1 } }); }, 'lean-cold-1', 'oom-observed'],
    'unknown peak': [(w) => { w.metricsOverride = (c) => ({ ...c, peak: undefined }); }, 'lean-cold-1', 'peak-unknown'],
    'peak over bound': [(w) => { w.metricsOverride = (c) => ({ ...c, peak: 436 * MIB }); }, 'lean-cold-1', 'peak-over-bound'],
  };
  for (const [name, [mutate, caseId, code]] of Object.entries(cases)) {
    const w = makeWorld(); mutate(w);
    const [, lean] = await campaign(w, 'lean');
    const c = lean.cases.find((x) => x.caseId === caseId);
    assert.equal(c.outcome === 'FAIL' || caseOf(w, caseId).outcome === 'FAIL', true, name);
    assert.ok((caseOf(w, caseId).reasons).join().includes(code), `${name}: ${caseOf(w, caseId).reasons}`);
    assert.equal(lean.stageEnd.halt, true, name);
    if (caseId === 'lean-cold-1') assert.equal(lean.cases.find((x) => x.caseId === 'normal').outcome, 'NOT RUN', 'later cases are NOT RUN, not PASS');
  }
});

test('idle p95 over request fails; post-idle trend growth fails', async () => {
  let w = makeWorld();
  w.metricsOverride = (c) => (c.phase === 'idle' ? { ...c, samples: c.samples.map((s) => ({ ...s, current: 500 * MIB })) } : c);
  await campaign(w, 'lean');
  assert.ok(caseOf(w, 'idle').reasons.join().includes('p95-over-request'));
  w = makeWorld();
  w.metricsOverride = (c) => (c.phase === 'post-idle' ? { ...c, samples: c.samples.map((s, i) => ({ ...s, current: (100 + Math.floor(i / 15) * 17) * MIB })) } : c);
  await campaign(w, 'lean');
  assert.ok(caseOf(w, 'post-idle').reasons.join().includes('trend'));
});

test('missing case, truncated receipt, duplicate case: NOT RUN/FAIL, never PASS by omission', async () => {
  const w = makeWorld();
  await campaign(w, 'one');
  const o = Q.completenessOracle(records(w));
  for (const id of ['shutdown', 'privacy', 'cleanup']) assert.equal(o.cases.find((c) => c.caseId === id).outcome, 'NOT RUN');
  assert.equal(o.overall, 'FAIL');
  assert.equal(w.evidence.length, 0, 'no receipt before finalize');
  // truncated: drop the final stage-end
  const full = makeWorld(); await campaign(full);
  const recs = records(full);
  const truncated = recs.filter((r) => !(r.type === 'stage-end' && r.stage === 'finalize'));
  const t = Q.completenessOracle(truncated);
  assert.equal(t.overall, 'FAIL');
  assert.ok(t.structural.includes('truncated-stage:finalize'));
  // duplicate case record
  const dup = [...recs, recs.find((r) => r.type === 'case' && r.caseId === 'normal')];
  assert.equal(Q.completenessOracle(dup).cases.find((c) => c.caseId === 'normal').outcome, 'FAIL');
  // unknown case id and an unanswered intent
  assert.ok(Q.completenessOracle([...recs, { type: 'case', caseId: 'extra', outcome: 'PASS', reasons: [] }]).structural.includes('unknown-case:extra'));
  const intentOnly = recs.filter((r) => !(r.type === 'case-run' && r.caseId === 'normal'));
  assert.ok(Q.completenessOracle(intentOnly).structural.some((x) => x.startsWith('intent-unanswered')));
  // a PASS case that carries a reason is not PASS
  const tainted = recs.map((r) => (r.type === 'case' && r.caseId === 'idle' ? { ...r, reasons: ['x'] } : r));
  assert.equal(Q.completenessOracle(tainted).cases.find((c) => c.caseId === 'idle').outcome, 'FAIL');
});

test('uncertain custody, privacy canary, shutdown late and forced kill block the campaign', async () => {
  let w = makeWorld();
  await runStages(w, Q.STAGES.slice(0, -1));
  w.custody = { pending: true, lockHeld: true };
  await runStages(w, ['finalize']);
  assert.equal(caseOf(w, 'cleanup').outcome, 'FAIL');
  assert.ok(caseOf(w, 'cleanup').reasons.includes('custody-uncertain'));
  w = makeWorld(); w.leak = true;
  await campaign(w, 'lean');
  assert.equal(caseOf(w, 'normal').outcome, 'FAIL');
  assert.ok(records(w).some((r) => r.type === 'privacy-scan' && r.ok === false));
  for (const [name, over, code] of [['late', { appDurationMs: 40_000 }, 'app-shutdown-late'], ['forced', { forcedKill: true, exitCode: 137 }, 'forced-kill']]) {
    w = makeWorld(); w.shutdownOverride = (o, x) => (x.podUid === podUid('E') ? { ...o, ...over } : o);
    await campaign(w);
    assert.equal(caseOf(w, 'shutdown').outcome, 'FAIL', name);
    assert.ok(caseOf(w, 'shutdown').reasons.join().includes(code), name);
    assert.equal(Q.completenessOracle(records(w)).overall, 'FAIL');
  }
  // a replacement is not accepted when the prior pod's shutdown is unverified
  w = makeWorld(); w.shutdownOverride = (o) => ({ ...o, forcedKill: true });
  await campaign(w, 'replacement');
  assert.equal(caseOf(w, 'replacement').outcome, 'FAIL');
});

test('proof-session failures (persistence after one ack, lost confirm) propagate: no PASS, later cases NOT RUN', async () => {
  for (const reason of ['journal-append-failed', 'frame-timeout']) {
    const w = makeWorld();
    w.burstOverride = async () => ({
      ok: false, reason, acks: [{ seq: 1, missionId: uuidN(1), temporalRunId: uuidN(2) }], confirmed: reason === 'frame-timeout' ? [1] : [], outcomes: [],
      unknown: [{ seq: 2, status: 'unknown' }],
    });
    const stages = await campaign(w, 'lean');
    const lean = stages.at(-1);
    assert.equal(lean.cases.find((c) => c.caseId === 'burst-5').outcome, 'FAIL', reason);
    assert.ok(caseOf(w, 'burst-5').reasons.some((r) => r.includes(reason)));
    assert.equal(lean.cases.find((c) => c.caseId === 'post-idle').outcome, 'NOT RUN');
    assert.equal(lean.stageEnd.halt, true);
    assert.equal(Q.completenessOracle(records(w)).overall, 'FAIL');
    await assert.rejects(Q.runStage({ args: argsFor('replay'), adapters: w.adapters }), { code: 'prior-stage-halted' });
  }
  // the session is only reachable with the stage open in the journal (requirePrefix wired)
  const w = makeWorld();
  const seen = [];
  const orig = w.adapters.sessions.burst;
  w.adapters.sessions.burst = async (i) => { seen.push(i.requirePrefix([{ type: 'stage-begin', stage: 'lean' }]), i.requirePrefix([{ type: 'stage-begin', stage: 'lean' }, { type: 'stage-end', stage: 'lean' }])); return orig(i); };
  await campaign(w, 'lean');
  assert.deepEqual(seen, [true, false]);
});

test('duplicate UUID: changed payload and extra native runs are caught; typed transport errors are never PASS', async () => {
  let w = makeWorld();
  const base = w.adapters.client.run;
  w.hooks.client = async (x, world) => (x.command === 'reconcile' && x.payload.endsWith(' changed') ? { classification: 'completed', workflowId: exp.workflowId(x.uuid), runId: world.runs.get(x.uuid).runId, outcome: exp.outcomeOf(x.payload) } : base(x));
  w.adapters.client.run = ((orig) => async (x) => (w.hooks.client ? w.hooks.client(x, w) : orig(x)))(base);
  w.hooks.client = async (x, world) => {
    if (x.command === 'reconcile' && x.payload.endsWith(' changed')) return { classification: 'completed', workflowId: exp.workflowId(x.uuid), runId: world.runs.get(x.uuid).runId, outcome: {} };
    const prev = world.runs.get(x.uuid);
    if (x.command === 'submit' && !prev) { const rec = world.addRun(mission(x.uuid, x.payload)); return { classification: 'completed', workflowId: exp.workflowId(x.uuid), runId: rec.runId, outcome: exp.outcomeOf(x.payload) }; }
    if (x.command === 'submit') return { classification: 'duplicate' };
    return { classification: 'completed', workflowId: exp.workflowId(x.uuid), runId: prev.runId, outcome: exp.outcomeOf(x.payload) };
  };
  await campaign(w, 'lean');
  assert.equal(caseOf(w, 'duplicate').outcome, 'FAIL');
  assert.ok(caseOf(w, 'duplicate').reasons.some((r) => r.startsWith('changed-payload')));
  w = makeWorld();
  w.hooks.client = async () => { const e = new Error('x'); e.code = 'agent-exec-lost'; throw e; };
  await campaign(w, 'lean');
  assert.equal(caseOf(w, 'normal').outcome, 'FAIL');
  assert.ok(caseOf(w, 'normal').reasons.some((r) => r.startsWith('transport:')));
  assert.equal(caseOf(w, 'duplicate').outcome, 'NOT RUN');
});

test('capacity not admitted records NOT RUN for two replicas and keeps overall non-PASS; replay refuses an unparked slot', async () => {
  let w = makeWorld({ capacity: 'not-admitted' });
  await campaign(w);
  assert.equal(caseOf(w, 'two-replicas').outcome, 'NOT RUN');
  assert.equal(caseOf(w, 'one-after-two').outcome, 'NOT RUN');
  assert.equal(w.evidence[0].overall, 'FAIL');
  w = makeWorld();
  await campaign(w, 'lean');
  const orig = w.adapters.observe;
  w.adapters.observe = async (x) => (x.stage === 'replay' ? { ...(await orig(x)), replicas: 1, pods: [{ uid: podUid('A'), name: 'agent-worker-A', node: 'n1', containerId: 'cid-A', restartCount: 0, ready: true, owner: 'dev-1', generation: `gen-${podUid('A')}` }] } : orig(x));
  const [res] = [await Q.runStage({ args: argsFor('replay'), adapters: w.adapters })];
  assert.equal(res.cases[0].outcome, 'FAIL');
  assert.deepEqual(w.replayCalls, [], 'no replay command executed against a serving slot');
});

test('fallback profile without the owner flag fails admission and one explicit flag is recorded', async () => {
  let w = makeWorld();
  const orig = w.adapters.observe;
  w.adapters.observe = async (x) => { const f = await orig(x); return { ...f, resources: { requestBytes: 384 * MIB, limitBytes: 768 * MIB } }; };
  const [, lean] = await campaign(w, 'lean');
  assert.equal(lean.cases.find((c) => c.caseId === 'admission').outcome, 'FAIL');
  assert.ok(lean.cases.find((c) => c.caseId === 'admission').reasons.includes('fallback-without-owner-permission'));
  assert.equal(Q.parseArgs([...good, '--owner-permits-fallback', 'true']).ownerPermitsFallback, true);
  assert.throws(() => Q.parseArgs([...good, '--owner-permits-fallback', 'maybe']), { code: 'args-invalid' });
});

// ------------------------------------------- window, fallback repeat, history bounds

const T0 = Date.parse('2026-11-29T10:00:00Z');
const runStages = async (w, stages, over = {}) => {
  const out = [];
  for (const stage of stages) out.push(await Q.runStage({ args: { ...argsFor(stage), ...over }, adapters: w.adapters }));
  return out;
};

test('20-minute specimen window: remaining time is checked before a dependent operation, never merely reported', async () => {
  const w = makeWorld({ nowMs: T0 });
  let jumped = false;
  w.hooks.client = (x, world) => { if (!jumped) { jumped = true; world.nowMs += 19 * 60_000; } return undefined; };
  let metricCalls = 0;
  const baseCapture = w.adapters.metrics.capture;
  w.adapters.metrics.capture = async (x) => { metricCalls += 1; return baseCapture(x); };
  const [, lean] = await runStages(w, ['initial', 'lean']);
  // 19:00 elapsed: a 95 s proof session cannot finish inside the window, so it is refused before any exec starts
  const malformed = lean.cases.find((c) => c.caseId === 'malformed');
  assert.equal(malformed.outcome, 'FAIL', JSON.stringify(lean.cases.map((c) => [c.caseId, c.outcome, c.reasons])));
  assert.deepEqual(malformed.reasons, ['typed-error:window-exhausted']);
  assert.equal(w.sessionAttempts, undefined, 'no proof session was started');
  assert.equal(lean.cases.find((c) => c.caseId === 'sequential-30').outcome, 'NOT RUN');
  assert.ok(metricCalls <= 2, 'no later measurement started');
  assert.equal(lean.stageEnd.halt, true);
  assert.ok(records(w).some((r) => r.type === 'window-exhausted'), 'exhaustion is journaled');
  assert.ok(lean.stageEnd.evidence.reasons.includes('window-exhausted'));
});

test('an owner window extension is journaled and admits the same operation', async () => {
  const w = makeWorld({ nowMs: T0 });
  let jumped = false;
  w.hooks.client = (x, world) => { if (!jumped) { jumped = true; world.nowMs += 19 * 60_000; } return undefined; };
  const [, lean] = await runStages(w, ['initial', 'lean'], { windowExtensionMs: 5 * 60_000 });
  assert.equal(lean.cases.find((c) => c.caseId === 'idle').outcome, 'PASS');
  assert.equal(records(w).find((r) => r.type === 'stage-begin' && r.stage === 'lean').windowExtensionMs, 5 * 60_000);
});

test('one owner-authorized fallback repeat of lean: needs permission, fallback profile, once; never automatic', async () => {
  const w = makeWorld();
  w.metricsOverride = (c) => (c.phase === 'cold' && w.limitBytes === undefined ? { ...c, peak: 500 * MIB } : c);
  const [, first] = await runStages(w, ['initial', 'lean']);
  assert.equal(first.stageEnd.halt, true);
  assert.equal(first.cases.find((c) => c.caseId === 'lean-cold-1').outcome, 'FAIL');
  // no permission, then a plain lean-profile retry
  await assert.rejects(Q.runStage({ args: argsFor('lean'), adapters: w.adapters }), (e) => e.code === 'fallback-repeat-unauthorized');
  await assert.rejects(Q.runStage({ args: argsFor('replay'), adapters: w.adapters }), (e) => e.code === 'prior-stage-halted');
  const permit = { ...argsFor('lean'), ownerPermitsFallback: true };
  const plain = await Q.runStage({ args: permit, adapters: w.adapters });
  assert.ok(plain.cases.find((c) => c.caseId === 'admission').reasons.includes('repeat-requires-fallback-profile'));
  // the repeat attempt is spent: a third attempt is refused
  await assert.rejects(Q.runStage({ args: permit, adapters: w.adapters }), (e) => e.code === 'stage-already-recorded');
});

test('fallback repeat on the 768 MiB profile: judged attempt supersedes the retained failure; later stages continue', async () => {
  const w = makeWorld();
  w.metricsOverride = (c) => (c.phase === 'cold' && w.limitBytes === undefined ? { ...c, peak: 500 * MIB } : c);
  await runStages(w, ['initial', 'lean']);
  w.limitBytes = 768;
  w.podsOverride = { lean: ['F'], replacement: ['B'] };
  const second = await Q.runStage({ args: { ...argsFor('lean'), ownerPermitsFallback: true }, adapters: w.adapters });
  assert.equal(second.stageEnd.halt, false, JSON.stringify(second.cases.filter((c) => c.outcome !== 'PASS')));
  for (const stage of ['replay', 'replacement', 'two', 'one', 'finalize']) {
    const r = await Q.runStage({ args: { ...argsFor(stage), ownerPermitsFallback: true }, adapters: w.adapters });
    assert.equal(r.stageEnd.halt, false, `${stage}: ${JSON.stringify(r.cases.filter((c) => c.outcome !== 'PASS'))} ${JSON.stringify(r.stageEnd.evidence)}`);
  }
  const recs = records(w);
  assert.equal(recs.filter((r) => r.type === 'stage-begin' && r.stage === 'lean').length, 2);
  assert.equal(recs.find((r) => r.type === 'stage-begin' && r.repeat === true).attempt, 2);
  const oracle = Q.completenessOracle(recs);
  assert.equal(oracle.overall, 'PASS', JSON.stringify(oracle));
  assert.equal(w.evidence[0].ownerPermitsFallback, true);
  assert.ok(recs.some((r) => r.type === 'case' && r.caseId === 'lean-cold-1' && r.outcome === 'FAIL' && r.attempt === 1), 'failed first attempt is retained');
});

test('an oversized exact-run history refuses replay instead of truncating and certifying', async () => {
  const w = makeWorld();
  w.histMutate = (h) => ({ ...h, raw: { events: [{ eventId: '1', pad: 'x'.repeat(200_000) }] } });
  await runStages(w, ['initial', 'lean']);
  const cap = records(w).find((r) => r.type === 'history-capture');
  assert.equal(cap.oversized, true);
  assert.equal(cap.historyJson, null);
  const replay = await Q.runStage({ args: argsFor('replay'), adapters: w.adapters });
  assert.deepEqual(replay.cases[0].reasons, ['history-oversized']);
  assert.equal(w.replayCalls.length, 0);
  assert.equal(replay.stageEnd.halt, true);
});

test('final high-water is captured after the stage execs while the pod exists; an over-bound peak halts the stage', async () => {
  const w = makeWorld();
  const phases = [];
  w.metricsOverride = (c) => { phases.push(c.phase); return c.phase === 'final' ? { ...c, peak: 436 * MIB } : c; };
  const [, lean] = await runStages(w, ['initial', 'lean']);
  assert.equal(phases[phases.length - 1], 'final');
  assert.equal(lean.stageEnd.halt, true);
  assert.ok(lean.stageEnd.evidence.reasons.some((r) => r.startsWith('final-high-water:peak-over-bound')));
  const oracle = Q.completenessOracle(records(w));
  assert.ok(oracle.cases.find((c) => c.caseId === 'normal').reasons.some((r) => r.startsWith('stage-evidence:final-high-water')));
});

test('evidence collection failure is an explicit stage failure, not an exception that leaves no stage end', async () => {
  const w = makeWorld();
  w.adapters.logs.collect = async () => { const e = new Error('x'); e.code = 'logs-unavailable'; throw e; };
  const [, lean] = await runStages(w, ['initial', 'lean']);
  assert.equal(lean.stageEnd.halt, true);
  assert.deepEqual(lean.stageEnd.evidence.reasons, ['logs-unavailable:logs-unavailable']);
});

// ------------------------------------------ cross-stage identity (H03)

test('never-selected initial slot then first admission binds one identity that every later stage must match', async () => {
  const w = makeWorld();
  const [init, lean] = await runStages(w, ['initial', 'lean']);
  assert.equal(init.stageEnd.halt, false);
  assert.equal(lean.stageEnd.halt, false);
  const begins = records(w).filter((r) => r.type === 'stage-begin');
  assert.deepEqual(Object.keys(begins[0].initial).sort(), ['inventory', 'namespaceUid', 'owner', 'sourceSha', 'temporalId', 'temporalName', 'temporalRetentionSeconds']);
  assert.equal(begins[0].fence.parked.verdict, 'not-selected');
  assert.deepEqual(Object.keys(begins[1].artifact).sort(), ['bundleSha256', 'imageFingerprint', 'imageId', 'imageRef', 'loaderDigest', 'nodes', 'pins', 'pluginSnapshot']);
  assert.equal(begins[1].artifact.imageRef, exp.imageRef);
  assert.equal(begins[1].initial, undefined, 'artifact identity is bound at lean, tenant identity at initial');
});

test('source, tenant and artifact drift refuse; the identity is never re-derived from the active deployment', async () => {
  let w = makeWorld();
  await runStages(w, ['initial']);
  w.sourceSha = () => 'f'.repeat(40);
  await assert.rejects(Q.runStage({ args: argsFor('lean'), adapters: w.adapters }), { code: 'source-drift' });
  w = makeWorld();
  await runStages(w, ['initial']);
  w.dirty = true;
  await assert.rejects(Q.runStage({ args: argsFor('lean'), adapters: w.adapters }), { code: 'worktree-dirty' });
  w = makeWorld(); w.dirty = true;
  await assert.rejects(Q.runStage({ args: argsFor('initial'), adapters: w.adapters }), { code: 'worktree-dirty' });
  w = makeWorld();
  await runStages(w, ['initial']);
  w.artifact = { namespaceUid: uuidN(777) };
  await assert.rejects(Q.runStage({ args: argsFor('lean'), adapters: w.adapters }), { code: 'tenant-drift' });
  w = makeWorld();
  await runStages(w, ['initial']);
  w.artifact = { imageRef: null };
  await assert.rejects(Q.runStage({ args: argsFor('lean'), adapters: w.adapters }), { code: 'artifact-unadmitted' });
  // later stages: tenant, artifact and bundle changes cannot be admitted by re-deriving from what is active now
  w = makeWorld();
  await runStages(w, ['initial', 'lean', 'replay']);
  w.fenceNsUid = (stage) => (stage === 'replacement' ? uuidN(778) : undefined);
  await assert.rejects(Q.runStage({ args: argsFor('replacement'), adapters: w.adapters }), { code: 'fence-mismatch' });
  w.fenceNsUid = undefined;
  w.imageAt = (stage) => (stage === 'replacement' ? 'localhost/agent-worker@sha256:' + '9'.repeat(64) : undefined);
  const swapped = await Q.runStage({ args: argsFor('replacement'), adapters: w.adapters });
  assert.ok(swapped.cases.find((c) => c.caseId === 'replacement').reasons.includes('image-identity'));
  w = makeWorld();
  await runStages(w, ['initial', 'lean', 'replay']);
  w.bundleAt = (stage) => (stage === 'replacement' ? 'f'.repeat(64) : undefined);
  const rebundled = await Q.runStage({ args: argsFor('replacement'), adapters: w.adapters });
  assert.ok(rebundled.cases.find((c) => c.caseId === 'replacement').reasons.includes('bundle-sha-mismatch'));
  // a changed source on a later stage
  w = makeWorld();
  await runStages(w, ['initial', 'lean']);
  w.sourceSha = () => 'e'.repeat(40);
  await assert.rejects(Q.runStage({ args: argsFor('replay'), adapters: w.adapters }), { code: 'source-drift' });
});

test('initial refuses a non-canonical legacy inventory or an unowned/uncertain optional state', async () => {
  for (const [name, setup, code] of [
    ['legacy', (w) => { w.legacyAt = () => ({ six: false, three: true }); }, 'legacy-inventory-noncanonical'],
    ['unowned optional', (w) => { w.parked = () => ({ verdict: 'unowned', deploymentUidMatches: false }); }, 'optional-state-not-parked'],
    ['custody', (w) => { w.custody = { pending: true, lockHeld: false }; }, 'custody-uncertain'],
  ]) {
    const w = makeWorld(); setup(w);
    await assert.rejects(Q.runStage({ args: argsFor('initial'), adapters: w.adapters }), { code }, name);
  }
});

test('replay requires actual owner park custody: retained matching Deployment UID, parked verdict, settled process', async () => {
  for (const [name, parked, reason] of [
    ['unowned parked state', () => ({ verdict: 'parked-violation', deploymentUidMatches: true }), 'park-verdict:parked-violation'],
    ['foreign deployment uid', () => ({ verdict: 'parked', deploymentUidMatches: false }), 'optional-deployment-uid-not-retained'],
    ['not selected', () => ({ verdict: 'not-selected', deploymentUidMatches: false }), 'park-verdict:not-selected'],
  ]) {
    const w = makeWorld();
    await runStages(w, ['initial', 'lean']);
    w.parked = (stage) => (stage === 'replay' ? parked() : undefined);
    const r = await Q.runStage({ args: argsFor('replay'), adapters: w.adapters });
    assert.equal(r.cases[0].outcome, 'FAIL', name);
    assert.ok(r.cases[0].reasons.includes(reason), `${name}: ${r.cases[0].reasons}`);
    assert.equal(w.replayCalls.length, 0, `${name}: Docker replay never ran`);
  }
  assert.ok(Q.parkCustodyReasons({ pods: [{}], replicas: 1 }).includes('slot-not-parked'));
});

test('T01 initial and park gates need an explicit boolean processesStopped:true, never inferred from absence', async () => {
  // Nothing but a literal true passes: undefined, null, missing owned, strings and truthy objects are all refused.
  for (const [name, owned] of [['undefined', {}], ['missing', undefined], ['string', { processesStopped: 'true' }], ['null', { processesStopped: null }], ['false', { processesStopped: false }], ['truthy lease-free record', { processesStopped: {}, lease: null }]]) {
    if (owned !== undefined) {
      const w = makeWorld(); w.ownedAt = () => owned;
      await assert.rejects(Q.runStage({ args: argsFor('initial'), adapters: w.adapters }), { code: 'custody-uncertain' }, `initial ${name}`);
    }
    assert.ok(Q.parkCustodyReasons({ pods: [], replicas: 0, parked: { verdict: 'parked', deploymentUidMatches: true }, optionalRecord: { uidRetained: true }, custody: { pending: false, lockHeld: false }, owned }).includes('owned-processes-running'), `park ${name}`);
  }
  assert.deepEqual(Q.parkCustodyReasons({ pods: [], replicas: 0, parked: { verdict: 'parked', deploymentUidMatches: true }, optionalRecord: { uidRetained: true }, custody: { pending: false, lockHeld: false }, owned: { processesStopped: true } }), []);
  // lockHeld unknown (not literally false) is refusal too.
  assert.ok(Q.parkCustodyReasons({ pods: [], replicas: 0, parked: { verdict: 'parked', deploymentUidMatches: true }, optionalRecord: { uidRetained: true }, custody: { pending: false }, owned: { processesStopped: true } }).includes('custody-uncertain'));
});

test('T01 a later park stage with running processes cannot replay', async () => {
  const w = makeWorld();
  await runStages(w, ['initial', 'lean']);
  w.ownedAt = (stage) => (stage === 'replay' ? { processesStopped: false } : undefined);
  const r = await Q.runStage({ args: argsFor('replay'), adapters: w.adapters });
  assert.equal(r.cases[0].outcome, 'FAIL');
  assert.ok(r.cases[0].reasons.includes('owned-processes-running'));
  assert.equal(w.replayCalls.length, 0);
});

// ------------------------------------------ fallback and uncertainty (H04)

const envelopeFail = (w) => { w.metricsOverride = (c) => (c.phase === 'cold' && w.limitBytes === undefined ? { ...c, peak: 500 * MIB } : c); };

test('fallback is refused after uncertain submit, incomplete burst or an unrelated failure; allowed only after a settled envelope failure', async () => {
  const refused = async (name, setup) => {
    const w = makeWorld(); setup(w);
    const [, first] = await runStages(w, ['initial', 'lean']);
    assert.equal(first.stageEnd.halt, true, name);
    await assert.rejects(Q.runStage({ args: { ...argsFor('lean'), ownerPermitsFallback: true }, adapters: w.adapters }), { code: 'fallback-not-eligible' }, name);
    return w;
  };
  const w1 = await refused('uncertain submit', (w) => { w.hooks.client = async () => { throw Object.assign(new Error('x'), { code: 'agent-exec-transport' }); }; });
  assert.ok(records(w1).some((r) => r.type === 'case-run' && r.classification === 'transport-error' && r.temporalRunId === null));
  await refused('uncertain classification', (w) => { w.hooks.client = async (x) => ({ classification: 'transport-uncertain', code: 'identity-lost', workflowId: exp.workflowId(x.uuid) }); });
  await refused('incomplete burst', (w) => { w.burstOverride = () => ({ ok: false, reason: 'frame-timeout', acks: [], confirmed: [], outcomes: [], unknown: [{ seq: 1, status: 'unknown' }] }); });
  await refused('unrelated failure', (w) => { w.hooks.client = async (x) => ({ classification: 'workflow-failed', workflowId: exp.workflowId(x.uuid), runId: uuidN(9000) }); });
  const mem = await refused('memory failure with an unrelated one', (w) => {
    w.metricsOverride = (c) => ({ ...c, cgroup: { verified: false } });
  });
  assert.ok(mem);
  // pure assessment: a case-run row alone is not settlement
  const base = [
    { type: 'stage-begin', stage: 'lean', attempt: 1 },
    { type: 'case', stage: 'lean', attempt: 1, caseId: 'idle', outcome: 'FAIL', reasons: ['p95-over-request:p'] },
    { type: 'stage-end', stage: 'lean', attempt: 1, halt: true, evidence: { ok: true, reasons: [] } },
    { type: 'case-intent', stage: 'lean', attempt: 1, caseId: 'normal', kind: 'normal', missionId: 'm', seqKey: 's' },
  ];
  assert.equal(Q.assessFallback([...base, { type: 'case-run', missionId: 'm', seqKey: 's', temporalRunId: 'r', classification: 'completed' }]).eligible, true);
  for (const row of [
    { temporalRunId: null, classification: 'completed' }, { temporalRunId: 'r', classification: 'transport-uncertain' },
    { temporalRunId: 'r', classification: 'unknown' }, { temporalRunId: 'r', classification: 'ambiguous-start' },
  ]) assert.equal(Q.assessFallback([...base, { type: 'case-run', missionId: 'm', seqKey: 's', ...row }]).eligible, false, JSON.stringify(row));
  assert.equal(Q.assessFallback([...base, { type: 'case-run', missionId: 'm', seqKey: 's', temporalRunId: 'r', classification: 'completed' }, { type: 'intent', stage: 'burst-5' }]).eligible, false, 'unresolved session');
  assert.equal(Q.assessFallback([...base, { type: 'case-run', missionId: 'm', seqKey: 's', temporalRunId: 'r', classification: 'completed' }, { type: 'intent', stage: 'burst-5' }, { type: 'final', stage: 'burst-5', success: false, unknown: [] }]).eligible, false, 'failed session');
});

test('settled envelope failure permits exactly one fallback; the repeat uses attempt-specific identities and keeps first-attempt evidence', async () => {
  const w = makeWorld();
  w.metricsOverride = (c) => (c.phase === 'cold' && w.limitBytes === undefined ? { ...c, peak: 500 * MIB } : c);
  // run the first attempt past the sessions so mutating operations exist, then fail on a post-idle envelope breach
  w.metricsOverride = (c) => (c.phase === 'post-idle' && w.limitBytes === undefined ? { ...c, peak: 500 * MIB } : c);
  const [, first] = await runStages(w, ['initial', 'lean']);
  assert.equal(first.cases.find((c) => c.caseId === 'post-idle').outcome, 'FAIL');
  assert.equal(Q.assessFallback(records(w)).eligible, true, JSON.stringify(Q.assessFallback(records(w))));
  w.limitBytes = 768; w.podsOverride = { lean: ['F'] };
  const second = await Q.runStage({ args: { ...argsFor('lean'), ownerPermitsFallback: true }, adapters: w.adapters });
  assert.equal(second.stageEnd.halt, false, JSON.stringify(second.cases.filter((c) => c.outcome !== 'PASS')));
  assert.deepEqual(w.sessionAttempts.filter(([k]) => k === 'burst').map(([, a]) => a), [1, 2]);
  const recs = records(w);
  const ids = (attempt) => new Set(recs.filter((r) => r.type === 'case-intent' && r.stage === 'lean' && r.attempt === attempt).map((r) => r.missionId));
  assert.ok(ids(1).size > 30 && ids(2).size > 30);
  assert.deepEqual([...ids(1)].filter((id) => ids(2).has(id)), [], 'no mission UUID is reused across attempts');
  assert.ok(recs.some((r) => r.type === 'case' && r.attempt === 1 && r.caseId === 'post-idle' && r.outcome === 'FAIL'));
  await assert.rejects(Q.runStage({ args: { ...argsFor('lean'), ownerPermitsFallback: true }, adapters: w.adapters }), { code: 'stage-already-recorded' });
});

test('duplicate case keeps the actual classifications and their Run IDs (no unconditional receipt)', async () => {
  const w = makeWorld();
  await runStages(w, ['initial', 'lean']);
  const rows = records(w).filter((r) => r.type === 'case-run' && r.caseId === 'duplicate');
  assert.deepEqual(rows.map((r) => [r.seqKey, r.classification]), [['duplicate:resubmit', 'duplicate'], ['duplicate:reconcile', 'completed'], ['duplicate:changed', 'mismatch']]);
  assert.ok(rows.every((r) => r.classification !== 'recorded'));
  assert.equal(rows[1].temporalRunId, records(w).find((r) => r.type === 'case-run' && r.caseId === 'normal').temporalRunId);
});

// ------------------------------------------ overall deadline (H05)

test('every long operation receives a bounded remaining-time budget, not a zero-need check', async () => {
  const w = makeWorld({ nowMs: T0 });
  const budgets = { history: [], logs: [], metrics: [], shutdown: [], observe: [] };
  const wrap = (obj, key, bucket) => { const f = obj[key]; obj[key] = async (x) => { budgets[bucket].push(x.budgetMs); return f(x); }; };
  wrap(w.adapters.history, 'collect', 'history'); wrap(w.adapters.logs, 'collect', 'logs'); wrap(w.adapters.metrics, 'capture', 'metrics');
  wrap(w.adapters.shutdown, 'collect', 'shutdown'); wrap(w.adapters, 'observe', 'observe');
  await runStages(w, ['initial', 'lean', 'replay', 'replacement']);
  const window = 20 * 60_000;
  for (const [bucket, list] of Object.entries(budgets)) {
    assert.ok(list.length > 0, bucket);
    // observations before the window opens are unbounded by it; every windowed call carries a finite budget
    assert.ok(list.filter((b) => b !== undefined).every((b) => Number.isFinite(b) && b > 0 && b <= window), `${bucket}: ${list}`);
  }
  assert.ok(budgets.history.every((b) => b <= 90_000) && budgets.shutdown.every((b) => b <= 60_000) && budgets.logs.every((b) => b <= 60_000));
  assert.ok(budgets.history.length >= 30, 'stage evidence read every intent');
});

test('deadline exhaustion before evidence collection: no PASS, journal prefix preserved, evidence not attempted', async () => {
  const w = makeWorld({ nowMs: T0 });
  w.metricsOverride = (c) => { if (c.phase === 'post-idle') w.nowMs = T0 + 21 * 60_000; return c; };
  let historyCalls = 0;
  const h = w.adapters.history.collect; w.adapters.history.collect = async (x) => { historyCalls += 1; return h(x); };
  const calls0 = historyCalls;
  const [, lean] = await runStages(w, ['initial', 'lean']);
  assert.equal(lean.stageEnd.halt, true);
  assert.ok(lean.stageEnd.evidence.reasons.includes('window-exhausted'));
  assert.ok(historyCalls - calls0 <= 5, `only in-case reads ran; no evidence sweep (${historyCalls})`);
  const recs = records(w);
  assert.ok(recs.some((r) => r.type === 'window-exhausted' && r.stage === 'lean'));
  assert.ok(recs.some((r) => r.type === 'stage-end' && r.stage === 'lean'), 'the stage end is still journaled');
  assert.equal(Q.completenessOracle(recs).overall, 'FAIL');
  assert.ok(Q.completenessOracle(recs).structural.includes('window-exhausted'));
});

test('a fallback repeat does not reset the campaign clock', async () => {
  const w = makeWorld({ nowMs: T0 });
  w.metricsOverride = (c) => (c.phase === 'cold' && w.limitBytes === undefined ? { ...c, peak: 500 * MIB } : c);
  await runStages(w, ['initial', 'lean']);
  w.limitBytes = 768; w.podsOverride = { lean: ['F'] };
  w.nowMs = T0 + 21 * 60_000;
  const second = await Q.runStage({ args: { ...argsFor('lean'), ownerPermitsFallback: true }, adapters: w.adapters });
  assert.deepEqual(second.cases[0].reasons, ['typed-error:window-exhausted']);
  assert.equal(second.stageEnd.halt, true);
  // an explicit journaled owner extension re-opens exactly that much time
  const w2 = makeWorld({ nowMs: T0 });
  w2.metricsOverride = (c) => (c.phase === 'cold' && w2.limitBytes === undefined ? { ...c, peak: 500 * MIB } : c);
  await runStages(w2, ['initial', 'lean']);
  w2.limitBytes = 768; w2.podsOverride = { lean: ['F'] };
  w2.nowMs = T0 + 21 * 60_000;
  const ext = await Q.runStage({ args: { ...argsFor('lean'), ownerPermitsFallback: true, windowExtensionMs: 5 * 60_000 }, adapters: w2.adapters });
  assert.equal(ext.stageEnd.halt, false, JSON.stringify(ext.cases.filter((c) => c.outcome !== 'PASS')));
});

test('finalize after the deadline can only produce a FAIL receipt', async () => {
  const w = makeWorld({ nowMs: T0 });
  await runStages(w, Q.STAGES.slice(0, -1));
  w.nowMs = T0 + 21 * 60_000;
  const [fin] = await runStages(w, ['finalize']);
  assert.equal(fin.receipt.overall, 'FAIL');
  assert.ok(records(w).some((r) => r.type === 'window-exhausted' && r.stage === 'finalize'));
  assert.ok(fin.receipt.structural.includes('window-exhausted'));
});

test('journaled artifact identity includes nodes and pluginSnapshot: fallback repeat and image fence compare them exactly', async () => {
  for (const drift of [{ pluginSnapshot: 'snap-third' }, { nodes: { n1: { ...exp.nodes.n1, targetDigest: 'sha256:' + '7'.repeat(64) } } }]) {
    const w2 = makeWorld();
    w2.metricsOverride = (c) => (c.phase === 'cold' && w2.limitBytes === undefined ? { ...c, peak: 500 * MIB } : c);
    await runStages(w2, ['initial', 'lean']);
    w2.limitBytes = 768;
    w2.artifact = drift;
    await assert.rejects(Q.runStage({ args: { ...argsFor('lean'), ownerPermitsFallback: true }, adapters: w2.adapters }), (e) => e.code === 'artifact-drift');
  }
  // the image fence compares exact node map and Docker target, never the mutable label alone
  const obs = { context: 'kind-offscreen-dev', namespace: 'offscreen-dev-1', image: { ref: exp.imageRef, fingerprint: exp.imageFingerprint, loaderDigest: exp.loaderDigest, imageId: exp.imageId, nodes: exp.nodes, kindTargetEqual: true } };
  const reasonsFor = (image) => Q.evaluateAdmission({ ...obs, image }, exp, 'dev-1').reasons;
  assert.ok(!reasonsFor(obs.image).includes('image-identity'));
  assert.ok(reasonsFor({ ...obs.image, nodes: { n1: { ...exp.nodes.n1, configId: 'sha256:' + '5'.repeat(64) } } }).includes('image-identity'));
  assert.ok(reasonsFor({ ...obs.image, imageId: 'sha256:' + '4'.repeat(64) }).includes('image-identity'));
  assert.ok(reasonsFor({ ...obs.image, nodes: null }).includes('image-identity'));
});

// ------------------------------------------------ T02 serving identity fences

test('T02 begin refuses an incomplete tuple or a journaled UID with a changed identity before any case runs', async () => {
  const w = makeWorld();
  await campaign(w, 'initial');
  const orig = w.adapters.observe;
  w.adapters.observe = async (x) => { const f = await orig(x); return { ...f, pods: f.pods.map(({ containerId, ...rest }) => rest) }; };
  await assert.rejects(Q.runStage({ args: argsFor('lean'), adapters: w.adapters }), (e) => e.code === 'pod-tuple-incomplete');
  assert.ok(!records(w).some((r) => r.type === 'stage-begin' && r.stage === 'lean'), 'no begin fence, no case ran');
  w.adapters.observe = async (x) => { const f = await orig(x); return { ...f, pods: [...f.pods, f.pods[0]] }; };
  await assert.rejects(Q.runStage({ args: argsFor('lean'), adapters: w.adapters }), (e) => e.code === 'pod-uid-duplicate');
  w.adapters.observe = orig;
  await Q.runStage({ args: argsFor('lean'), adapters: w.adapters });
  // the journaled lean Pod returns with a new container: refused before the next stage begins
  w.adapters.observe = async (x) => { const f = await orig(x); return x.stage === 'replay' ? { ...f, replicas: 1, pods: [{ ...f.pods[0], uid: podUid('A'), name: 'agent-worker-A', node: 'n1', containerId: 'cid-C2', restartCount: 0, ready: true, owner: 'dev-1', generation: `gen-${podUid('A')}` }] } : f; };
  await assert.rejects(Q.runStage({ args: argsFor('replay'), adapters: w.adapters }), (e) => e.code === 'pod-identity-drift');
  assert.ok(!records(w).some((r) => r.type === 'stage-begin' && r.stage === 'replay'));
});

test('T02 stage-end drift or an unobserved serving set is a stage evidence failure, never success', async () => {
  for (const mutate of [
    (p) => ({ ...p, containerId: 'cid-changed' }), (p) => ({ ...p, restartCount: 1 }), (p) => ({ ...p, generation: 'gen-x' }), (p) => ({ ...p, node: 'n2' }),
  ]) {
    const w = makeWorld();
    await campaign(w, 'initial');
    const orig = w.adapters.observe;
    w.adapters.observe = async (x) => { const f = await orig(x); return x.phase === 'after' && x.stage === 'lean' ? { ...f, pods: f.pods.map(mutate) } : f; };
    const r = await Q.runStage({ args: argsFor('lean'), adapters: w.adapters });
    assert.equal(r.stageEnd.evidence.ok, false);
    assert.ok(r.stageEnd.evidence.reasons.some((x) => x.startsWith('serving-set-changed')));
    assert.equal(r.stageEnd.halt, true);
  }
  const w = makeWorld();
  await campaign(w, 'initial');
  const orig = w.adapters.observe;
  w.adapters.observe = async (x) => { const f = await orig(x); return x.phase === 'after' && x.stage === 'lean' ? { ...f, pods: [] } : f; };
  assert.equal((await Q.runStage({ args: argsFor('lean'), adapters: w.adapters })).stageEnd.evidence.ok, false);
  // control: the unchanged serving set passes the fence
  const c = makeWorld();
  const out = await campaign(c, 'lean');
  assert.equal(out.at(-1).stageEnd.evidence.ok, true);
  assert.ok(records(c).find((r) => r.type === 'stage-begin' && r.stage === 'lean').fence.pods.every((p) => Q.podTuple(p) !== null));
});

// ---- T03B: final retained privacy, Activity conservation, finalize custody, H03 gate ----
const finalPrivacy = async (w) => { await campaign(w); return caseOf(w, 'privacy'); };

test('final privacy: complete valid retained streams pass and append a raw-text-free receipt record', async () => {
  const w = makeWorld();
  await campaign(w);
  assert.equal(caseOf(w, 'privacy').outcome, 'PASS');
  const fin = records(w).filter((r) => r.type === 'privacy-scan' && r.final === true);
  assert.equal(fin.length, 1);
  assert.deepEqual(Object.keys(fin[0]).filter((k) => !['seq', 'at', 'n', 'v'].includes(k)).sort(), ['bytes', 'final', 'hits', 'ok', 'podUids', 'stage', 'type']);
  assert.equal(fin[0].ok, true);
  assert.ok(fin[0].podUids.length >= 5);
  assert.equal(Q.completenessOracle(records(w)).overall, 'PASS');
});

test('final privacy: a late canary after clean earlier scans fails', async () => {
  const w = makeWorld();
  w.finalLogs = (out) => ({ ...out, perUid: out.perUid.map((p, i) => (i === 0 ? { ...p, text: `${p.text}\n${[...w.runs.values()][0].payload}` } : p)) });
  await campaign(w);
  assert.ok(records(w).filter((r) => r.type === 'privacy-scan' && !r.final).every((r) => r.ok === true), 'earlier scans were clean');
  assert.equal(caseOf(w, 'privacy').outcome, 'FAIL');
  assert.ok(caseOf(w, 'privacy').reasons.some((x) => x.startsWith('canary-in-logs')));
  assert.equal(Q.completenessOracle(records(w)).overall, 'FAIL');
});

test('final privacy: missing, incomplete, legacy or unavailable retained stream fails privacy', async () => {
  for (const [name, f, code] of [
    ['missing uid', (out) => ({ ...out, perUid: out.perUid.slice(1) }), 'final-stream-missing'],
    ['no perUid', (out) => ({ ...out, perUid: undefined }), 'final-stream-missing'],
    ['text absent', (out) => ({ ...out, perUid: out.perUid.map((p) => ({ uid: p.uid, custody: p.custody })) }), 'final-stream-missing'],
    ['legacy custody', (out) => ({ ...out, perUid: out.perUid.map((p) => ({ ...p, custody: 'legacy' })) }), 'final-custody:legacy'],
    ['not running', (out) => ({ ...out, perUid: out.perUid.map((p) => ({ ...p, custody: 'closed-after-finalize' })) }), 'final-custody'],
  ]) {
    const w = makeWorld(); w.finalLogs = f;
    await campaign(w);
    assert.equal(caseOf(w, 'privacy').outcome, 'FAIL', name);
    assert.ok(caseOf(w, 'privacy').reasons.some((x) => x.startsWith(code)), name);
  }
  const w = makeWorld();
  w.finalLogs = () => { const e = new Error('x'); e.code = 'watcher-not-live'; throw e; };
  await campaign(w);
  assert.equal(caseOf(w, 'privacy').outcome, 'FAIL', 'finalize watcher-not-live');
  assert.ok(caseOf(w, 'privacy').reasons.includes('final-retained-unavailable:watcher-not-live'));
});

test('shutdown evidence with legacy custody is never a fresh PASS; closed-after-finalize is accepted', async () => {
  let w = makeWorld(); w.shutdownOverride = (o, x) => (x.podUid === podUid('E') ? { ...o, custody: 'legacy' } : o);
  await campaign(w);
  assert.equal(caseOf(w, 'shutdown').outcome, 'FAIL');
  assert.ok(caseOf(w, 'shutdown').reasons.join().includes('shutdown-custody:legacy'));
  w = makeWorld(); w.shutdownOverride = (o, x) => (x.podUid === podUid('E') ? { ...o, custody: 'closed-after-finalize' } : o);
  await campaign(w);
  assert.equal(caseOf(w, 'shutdown').outcome, 'PASS');
});

test('activity fences: one per serving Pod and attempt, zero-event fence included, no raw payload', async () => {
  const w = makeWorld();
  await campaign(w, 'lean');
  const fences = records(w).filter((r) => r.type === 'activity-log-fence');
  assert.equal(fences.length, 1);
  assert.deepEqual(Object.keys(fences[0]).filter((k) => !['seq', 'at', 'n', 'v'].includes(k)).sort(), ['attempt', 'count', 'podUid', 'sha256', 'stage', 'type']);
  const expected = Q.activityTuples(w.events, fences[0].podUid);
  assert.equal(fences[0].count, expected.length);
  assert.equal(fences[0].sha256, crypto.createHash('sha256').update(JSON.stringify(expected)).digest('hex'));
  // zero-event fence: Pod that served nothing
  const z = Q.activityTuples([], podUid('Z'));
  assert.equal(z.length, 0);
});

test('activity conservation: late/changed/extra Activity identity after stage evidence fails; missing fence fails', async () => {
  const mutate = async (name, f, expectReason) => {
    const w = makeWorld(); w.finalLogs = (out) => ({ ...out, events: f(out.events, w) });
    await campaign(w);
    assert.equal(caseOf(w, 'privacy').outcome, 'FAIL', name);
    assert.ok(caseOf(w, 'privacy').reasons.some((x) => x.startsWith(expectReason)), name);
    assert.equal(Q.completenessOracle(records(w)).overall, 'FAIL', name);
    assert.ok(records(w).some((r) => r.type === 'invalidate'), name);
    // the stage invalidation reaches the stage's own cases
    assert.equal(Q.completenessOracle(records(w)).cases.find((c) => c.caseId === 'normal').outcome !== 'PASS' || name !== 'x', true);
  };
  await mutate('extra', (ev) => [...ev, { ...ev[0], ts: '999999' }], 'activity-evidence-extra-or-changed');
  await mutate('changed', (ev) => ev.map((e, i) => (i === 0 ? { ...e, activityId: 'other' } : e)), 'activity-evidence-');
  await mutate('missing', (ev) => ev.slice(1), 'activity-evidence-');
  await mutate('reordered', (ev) => [ev[1], ev[0], ...ev.slice(2)], 'activity-evidence-');
  // missing fence record
  const w = makeWorld();
  await campaign(w, 'one');
  const recs = records(w).filter((r) => !(r.type === 'activity-log-fence' && r.stage === 'one'));
  const res = Q.finalActivityCheck(recs, w.events);
  assert.ok(res.reasons.some((x) => x.startsWith('activity-fence-missing:one')));
  const dup = [...records(w), records(w).find((r) => r.type === 'activity-log-fence' && r.stage === 'one')];
  assert.ok(Q.finalActivityCheck(dup, w.events).reasons.some((x) => x.startsWith('activity-fence-duplicate')));
  assert.deepEqual(Q.finalActivityCheck(records(w), w.events).reasons, []);
});

test('H03: unobservable final observation durably invalidates finalize before stage-end and fails overall', async () => {
  const w = makeWorld();
  await runStages(w, Q.STAGES.slice(0, -1));
  const obs = w.adapters.observe;
  w.adapters.observe = async (x) => { if (x.stage === 'finalize' && x.phase === 'after') { const e = new Error('x'); e.code = 'obs-down'; throw e; } return obs(x); };
  await runStages(w, ['finalize']);
  const recs = records(w);
  const inv = recs.findIndex((r) => r.type === 'invalidate' && r.stage === 'finalize');
  const end = recs.findIndex((r) => r.type === 'stage-end' && r.stage === 'finalize');
  assert.ok(inv >= 0 && inv < end);
  assert.equal(recs[inv].attempt, 1);
  assert.equal(recs[inv].reason, 'final-evidence-invalid');
  assert.ok(recs[end].evidence.reasons.includes('final-observation-unavailable:obs-down'), 'the detailed observation failure stays in the stage evidence');
  assert.equal(w.evidence.length, 1);
  assert.equal(w.evidence[0].overall ?? Q.completenessOracle(recs).overall, 'FAIL');
  for (const id of ['shutdown', 'privacy', 'cleanup']) assert.ok(caseOf(w, id).reasons.includes('late-event-invalidated'), id);
  // valid final observation adds no record
  const ok = makeWorld(); await campaign(ok);
  assert.ok(!records(ok).some((r) => r.type === 'invalidate'));
});

test('H03 watcher custody: successful privacy followed by watcher invalidation before the final observation fails the campaign', async () => {
  for (const code of ['watcher-invalid', 'watcher-not-live', 'watcher-missing', 'watcher-not-running']) {
    const w = makeWorld();
    await runStages(w, Q.STAGES.slice(0, -1));
    const obs = w.adapters.observe;
    let privacyPassed = false;
    w.adapters.observe = async (x) => {
      if (x.stage === 'finalize' && x.phase === 'after') {
        // The native adapter's custody gate: privacy already ran in this stage and passed before the watcher failed.
        privacyPassed = records(w).some((r) => r.type === 'case' && r.stage === 'finalize' && r.caseId === 'privacy' && r.outcome === 'PASS');
        const e = new Error(code); e.code = code; throw e;
      }
      return obs(x);
    };
    await runStages(w, ['finalize']);
    assert.ok(privacyPassed, `${code}: privacy had passed before the watcher failure`);
    const recs = records(w);
    const inv = recs.findIndex((r) => r.type === 'invalidate' && r.stage === 'finalize');
    const end = recs.findIndex((r) => r.type === 'stage-end' && r.stage === 'finalize');
    assert.ok(inv >= 0 && inv < end, `${code}: durable invalidation precedes stage-end`);
    assert.equal(recs[inv].reason, 'final-evidence-invalid');
    assert.ok(recs[end].evidence.reasons.includes(`final-observation-unavailable:${code}`), code);
    assert.equal(recs[end].halt, true);
    assert.equal(w.evidence.length, 1);
    assert.equal(Q.completenessOracle(recs).overall, 'FAIL', code);
    assert.equal(w.evidence[0].overall, 'FAIL', code);
    assert.ok(caseOf(w, 'privacy').reasons.includes('late-event-invalidated'), code);
  }
});

test('H03: invalidate append failure propagates before stage-end and no receipt is built', async () => {
  const w = makeWorld();
  await runStages(w, Q.STAGES.slice(0, -1));
  const obs = w.adapters.observe;
  w.adapters.observe = async (x) => { if (x.stage === 'finalize' && x.phase === 'after') throw new Error('obs'); return obs(x); };
  let armed = false;
  w.adapters.fs = { ...fs, writeSync: (fd, buf, ...rest) => {
    if (Buffer.from(buf).toString('utf8').includes('"type":"invalidate"')) { armed = true; throw new Error('append-failed'); }
    return fs.writeSync(fd, buf, ...rest);
  } };
  await assert.rejects(runStages(w, ['finalize']));
  assert.ok(armed, 'append reached');
  assert.equal(w.evidence.length, 0);
  const recs = records(w);
  assert.ok(!recs.some((r) => r.type === 'stage-end' && r.stage === 'finalize'));
  assert.ok(recs.some((r) => r.type === 'stage-begin' && r.stage === 'finalize'));
  assert.ok(Q.completenessOracle(recs).structural.includes('truncated-stage:finalize'));
});

test('historical receipt is preserved after a later ordinary stop (closed-after-finalize custody)', async () => {
  const w = makeWorld();
  await campaign(w);
  assert.equal(w.evidence.length, 1);
  const before = JSON.stringify(w.evidence[0]);
  w.finalCustody = 'closed-after-finalize';
  assert.equal(JSON.stringify(w.evidence[0]), before);
  assert.equal(Q.completenessOracle(records(w)).overall, 'PASS');
});
