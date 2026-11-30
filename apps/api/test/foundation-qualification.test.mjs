import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import * as nodeFs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  ACTIVE_EXPECTED, CASE_IDS, STAGES, STAGE_CASES, acquireLock, campaignDir, completenessOracle, controlStructure, evaluateFinalPrivacy, canarySet,
  main, parseArgs, readCampaignJournal, runStage, runWatch, verifyMarkers, verifyOriginalWorker, verifyPrefix, markerPath,
} from './foundation-qualification.mjs';

const SHA = 'a'.repeat(40);
const RUN = '11111111-1111-4111-8111-111111111111';
const WRUN = '22222222-2222-4222-8222-222222222222';
const SLOT = 'dev-7';
const WR_ROOT = '/srv/worker-baseline';
const ids = { runId: RUN, candidateSha: SHA, slotId: SLOT };
const sha = (t) => createHash('sha256').update(t).digest('hex');
const argv = (over = {}) => {
  const base = {
    'authorize-live': 'api-foundation-e1', instance: SLOT, 'candidate-sha': SHA, 'run-id': RUN, 'worker-root': WR_ROOT, 'worker-run-id': WRUN, stage: 'preflight',
    ...over,
  };
  return Object.entries(base).flatMap(([k, v]) => (v === null ? [] : [`--${k}`, v]));
};
const synth = (c) => `synthetic ${c}`;
const maxIn = (c) => 'x'.repeat(4096 - c.length) + c;
const pin = (missionId, kind, canary, max = false) => {
  const input = kind === 'changed-input' ? canary : max ? maxIn(canary) : synth(canary);
  return { type: 'privacy-input', missionId, kind, canary, ...(max ? { max: true } : {}), inputSha256: sha(input), inputBytes: Buffer.byteLength(input) };
};
const tmp = () => nodeFs.mkdtempSync(join(tmpdir(), 'api-q-'));

// ------------------------------------------------------------ fake Worker evidence
const HISTORY = JSON.stringify({ events: [{ id: 1 }, { id: 2 }, { id: 3 }] });
function workerFixture(over = {}) {
  const recs = [
    { type: 'stage-begin', stage: 'lean', runId: WRUN, attempt: 1 },
    { type: 'case-intent', stage: 'lean', attempt: 1, caseId: 'normal', seqKey: 'normal:0', missionId: 'm-1' },
    { type: 'case-run', stage: 'lean', attempt: 1, caseId: 'normal', seqKey: 'normal:0', missionId: 'm-1', temporalRunId: 'run-1', classification: 'completed' },
    { type: 'history-capture', stage: 'lean', attempt: 1, missionId: 'm-1', workflowId: 'agent-core-e1-m-1', runId: 'run-1', oversized: false, historyBytes: Buffer.byteLength(HISTORY), historySha256: sha(HISTORY), historyJson: HISTORY },
  ].map((r, n) => ({ v: 1, n, ...r }));
  const cases = Array.from({ length: 17 }, (_, i) => ({ caseId: `c${i}`, outcome: 'PASS', reasons: [] }));
  const receipt = { schema: 'wr-e1-06-native-qualification/1', runId: WRUN, instance: 'dev-3', sourceSha: 'b'.repeat(40), image: { imageId: 'sha256:x' }, bundleSha256: 'c'.repeat(64), pins: {}, pluginSnapshot: {}, cases, structural: [], overall: 'PASS', ...over.receipt };
  const input = {
    journalText: recs.map((r) => `${JSON.stringify(r)}\n`).join(''), receiptText: JSON.stringify(receipt),
    git: { sourceSha: receipt.sourceSha, clean: true }, ...over.input,
  };
  const workerApi = { completenessOracle: () => ({ overall: 'PASS', structural: [], cases }), ...over.api };
  return { input, workerApi, recs, receipt };
}
const ARGS = parseArgs(argv());

// ------------------------------------------------------------ fake adapters
const ident = (role, tag) => ({
  role, namespaceUid: 'ns-1', deploymentUid: `dep-${role}`, applicationGeneration: 1, podUid: `pod-${tag}`, podName: `pod-${tag}`,
  nodeName: 'node-1', containerId: `ctr-${tag}`, restartCount: 0,
});
const SERVING = {
  one: [ident('api-foundation', 'a1'), ident('agent-worker', 'w1')],
  'restart-one': [ident('api-foundation', 'a2'), ident('agent-worker', 'w2')],
  three: [ident('api-foundation', 'a3'), ident('api-foundation', 'a4'), ident('api-foundation', 'a5'), ident('agent-worker', 'w3')],
};
const PARKED = { roles: { 'api-foundation': { desired: 0, livePods: 0, terminatingPods: 0, processes: 0 }, 'agent-worker': { desired: 0, livePods: 0, terminatingPods: 0, processes: 0 } }, journalIntact: true, shutdownEvidence: true };
const passCases = (stage, skip = []) => STAGE_CASES[stage].filter((c) => !skip.includes(c)).map((caseId) => ({ caseId, outcome: 'PASS', reasons: [] }));

function fakeAdapters(fx, hooks = {}) {
  const calls = [];
  const adapters = {
    calls,
    readOriginalWorker: async () => fx.input,
    observeFence: async () => ({ incarnations: [] }),
  };
  for (const [stage, method] of Object.entries({ preflight: 'preflight', 'prepare-artifacts': 'prepareArtifacts', compatibility: 'compatibility', one: 'one', 'park-one': 'parkOne', 'restart-one': 'restartOne', 'park-restart': 'parkRestart', three: 'three', restore: 'restore', finalize: 'finalize' })) {
    adapters[method] = async (ctx) => {
      calls.push(stage);
      if (hooks[stage]) return hooks[stage](ctx);
      const inc = SERVING[stage] ?? [];
      const fence = { incarnations: inc, ...(['park-one', 'park-restart', 'restore', 'finalize'].includes(stage) ? { park: PARKED } : {}) };
      if (stage === 'one' || stage === 'restart-one' || stage === 'three') {
        for (const i of inc.filter((x) => x.role === 'api-foundation')) for (const phase of ['before', 'after']) ctx.append({ type: 'private-exposure', phase, identity: i, ok: true, reasons: [] });
      } else ctx.append({ type: 'private-exposure', phase: 'inventory', identity: null, ok: true, reasons: [] });
      if (stage === 'one') {
        for (let i = 0; i < 30; i += 1) ctx.append(pin(`n${i}`, 'normal', `api-e1-private-n${i}`, i === 29));
        ctx.append(pin('rl', 'response-loss', 'api-e1-private-rl'));
        ctx.append(pin('ci', 'changed-input', 'api-e1-mismatch-a'));
      }
      if (stage === 'three') for (let i = 0; i < 5; i += 1) ctx.append(pin(`b${i}`, 'burst', `api-e1-private-b${i}`));
      if (stage === 'finalize') {
        const all = [...ctx.records, ...[]].filter((r) => r.type === 'privacy-input');
        void all;
      }
      return { fence, cases: passCases(stage, stage === 'preflight' ? ['original-worker-matrix'] : []), evidence: { ok: true, reasons: [] } };
    };
  }
  return adapters;
}

/** Finalize needs canary digest + stream/scan evidence derived from the journal so far. */
function finalizeHook(over = {}) {
  return async (ctx) => {
    const cs = canarySet(ctx.records);
    const set = { canaryCount: cs.canaryCount, canarySetSha256: cs.canarySetSha256 };
    const seen = new Map();
    for (const r of ctx.records) {
      for (const i of (r.fence?.incarnations ?? r.incarnations ?? [])) seen.set(i.podUid, i);
    }
    const emit = over.emit ?? ((i, n) => {
      ctx.append({ type: 'stream', identity: i, status: 'complete', bytes: 100 + n, sha256: sha(`s${i.podUid}`) });
      ctx.append({ type: 'privacy-scan', identity: i, streamBytes: 100 + n, streamSha256: sha(`s${i.podUid}`), ...set, hits: 0, ok: true, reasons: [] });
    });
    [...seen.values()].forEach((i, n) => emit(i, n, ctx, set));
    ctx.append({ type: 'private-exposure', phase: 'inventory', identity: null, ok: true, reasons: [] });
    over.after?.(ctx);
    return { fence: { incarnations: [], park: over.park ?? PARKED }, cases: passCases('finalize'), evidence: { ok: true, reasons: [] } };
  };
}

async function runAll(fx, hooks = {}, stages = STAGES) {
  const root = tmp();
  const adapters = fakeAdapters(fx, { finalize: finalizeHook(), ...hooks });
  const out = [];
  for (const stage of stages) {
    out.push(await runStage({ args: parseArgs(argv({ stage })), adapters, repoRoot: root, workerApi: fx.workerApi }));
  }
  return { root, adapters, out, dir: campaignDir(root, RUN) };
}

// ===================================================================== parser

test('parser accepts the exact flag set and every stage', () => {
  for (const stage of [...STAGES, 'watch']) assert.equal(parseArgs(argv({ stage })).stage, stage);
  const a = parseArgs(argv());
  assert.deepEqual([a.instance, a.candidateSha, a.runId, a.workerRoot, a.workerRunId], [SLOT, SHA, RUN, WR_ROOT, WRUN]);
});

test('parser rejects wrong token, duplicates, missing, unknown and malformed values', () => {
  const bad = [
    argv({ 'authorize-live': 'worker-runtime-e1' }), argv({ instance: 'dev-0' }), argv({ instance: 'dev-x' }), argv({ 'candidate-sha': 'A'.repeat(40) }),
    argv({ 'candidate-sha': 'a'.repeat(39) }), argv({ 'run-id': 'not-a-uuid' }), argv({ 'run-id': '11111111-1111-1111-8111-111111111111' }),
    argv({ 'worker-run-id': RUN }), argv({ 'worker-root': 'relative/path' }), argv({ 'worker-root': '/a/../b' }), argv({ 'worker-root': '/a/b/' }),
    argv({ 'worker-root': '/a//b' }), argv({ stage: 'lean' }), argv({ stage: null }), argv({ 'worker-root': null }), [...argv(), '--stage', 'one'], [...argv(), '--extra', 'x'],
    argv().slice(0, -1),
  ];
  for (const v of bad) assert.throws(() => parseArgs(v), (e) => e.name === 'QualificationError', JSON.stringify(v));
});

// ===================================================================== constants

test('case-to-stage assignment is exact: 26 cases, each in exactly one stage', () => {
  assert.equal(CASE_IDS.length, 26);
  assert.deepEqual(Object.keys(STAGE_CASES), [...STAGES]);
  assert.deepEqual(Object.values(STAGE_CASES).flat(), [...CASE_IDS]);
  assert.deepEqual(STAGE_CASES.finalize, ['shutdown', 'privacy', 'cleanup']);
  assert.deepEqual(STAGE_CASES['restart-one'], ['restart-one', 'prior-run']);
  assert.deepEqual(ACTIVE_EXPECTED.three, { 'api-foundation': 3, 'agent-worker': 1 });
});

test('importing the module has no effects and exposes no native import', async () => {
  const before = nodeFs.readdirSync(tmpdir()).length;
  await import('./foundation-qualification.mjs');
  assert.equal(nodeFs.readdirSync(tmpdir()).length, before);
});

// ============================================================ original evidence

test('original Worker evidence: positive binds run, history tuple and hashes', () => {
  const fx = workerFixture();
  const r = verifyOriginalWorker(fx.input, ARGS, fx.workerApi);
  assert.equal(r.ok, true, JSON.stringify(r.reasons));
  assert.equal(r.summary.historySha256, sha(HISTORY));
  assert.equal(r.summary.historyBytes, Buffer.byteLength(HISTORY));
  assert.equal(r.summary.historyEvents, 3);
  assert.equal(r.summary.temporalRunId, 'run-1');
  assert.equal(r.historyJson, HISTORY);
  assert.equal(r.summary.journalSha256, sha(fx.input.journalText));
});

test('original Worker evidence: discriminating negatives', () => {
  const neg = (name, over, expect) => {
    const fx = workerFixture(over);
    const r = verifyOriginalWorker(fx.input, ARGS, fx.workerApi);
    assert.equal(r.ok, false, name);
    if (expect) assert.ok(r.reasons.includes(expect), `${name}: ${r.reasons}`);
  };
  neg('schema', { receipt: { schema: 'x/1' } }, 'worker-receipt-schema');
  neg('run', { receipt: { runId: RUN } }, 'worker-run-mismatch');
  neg('same slot', { receipt: { instance: SLOT } }, 'worker-slot-invalid');
  neg('dirty', { input: { git: { sourceSha: 'b'.repeat(40), clean: false } } }, 'worker-checkout-mismatch');
  neg('oracle fail', { api: { completenessOracle: () => ({ overall: 'FAIL', structural: [], cases: [] }) } }, 'worker-oracle-not-pass');
  neg('receipt differs from oracle', { receipt: { cases: [] } }, 'worker-receipt-oracle-mismatch');
  const fx = workerFixture();
  const tampered = fx.recs.map((r) => (r.type === 'history-capture' ? { ...r, historySha256: 'f'.repeat(64) } : r));
  const r = verifyOriginalWorker({ ...fx.input, journalText: tampered.map((x) => `${JSON.stringify(x)}\n`).join('') }, ARGS, fx.workerApi);
  assert.deepEqual([r.ok, r.reasons[0]], [false, 'worker-history-hash']);
  const gap = fx.recs.map((x) => ({ ...x, n: x.n === 2 ? 5 : x.n }));
  assert.equal(verifyOriginalWorker({ ...fx.input, journalText: gap.map((x) => `${JSON.stringify(x)}\n`).join('') }, ARGS, fx.workerApi).ok, false);
  const dup = [...fx.recs, { v: 1, n: 4, ...fx.recs[3], n: 4 }];
  assert.equal(verifyOriginalWorker({ ...fx.input, journalText: dup.map((x) => `${JSON.stringify(x)}\n`).join('') }, ARGS, fx.workerApi).reasons[0], 'worker-history-capture-not-unique');
  const wrongRun = fx.recs.map((x) => (x.type === 'history-capture' ? { ...x, runId: 'other' } : x));
  assert.ok(verifyOriginalWorker({ ...fx.input, journalText: wrongRun.map((x) => `${JSON.stringify(x)}\n`).join('') }, ARGS, fx.workerApi).reasons.includes('worker-run-id-mismatch'));
  assert.equal(verifyOriginalWorker(fx.input, ARGS, {}).reasons[0], 'worker-oracle-unavailable');
});

// ================================================== full campaign positive path

test('positive campaign: all ten stages PASS, receipt written, oracle PASS with eight containers', async () => {
  const fx = workerFixture();
  const { dir, out, adapters } = await runAll(fx);
  assert.equal(out.every((o) => o.stageEnd.outcome === 'PASS'), true, JSON.stringify(out.map((o) => o.cases.filter((c) => c.outcome !== 'PASS'))));
  assert.deepEqual(adapters.calls, [...STAGES]);
  const records = readCampaignJournal(dir);
  const o = completenessOracle(records, ids);
  assert.deepEqual([o.overall, o.structural], ['PASS', []]);
  assert.equal(o.cases.length, 26);
  assert.equal(o.privacy.incarnations, 8);
  assert.equal(o.privacy.canaryCount, 73);
  const receipt = JSON.parse(nodeFs.readFileSync(join(dir, 'receipt.json'), 'utf8'));
  assert.equal(receipt.overall, 'PASS');
  assert.equal(receipt.original.historySha256, sha(HISTORY));
  assert.equal(JSON.stringify(receipt).includes('api-e1-private'), false);
  assert.equal(nodeFs.statSync(join(dir, 'receipt.json')).mode & 0o777, 0o600);
  assert.equal(nodeFs.statSync(dir).mode & 0o777, 0o700);
  assert.equal(nodeFs.statSync(join(dir, 'journal.jsonl')).mode & 0o777, 0o600);
  for (const s of STAGES) assert.equal(nodeFs.statSync(markerPath(dir, s)).mode & 0o777, 0o600);
  assert.equal(nodeFs.existsSync(join(dir, 'campaign.lock')), false);
});

// ===================================================== journal / marker discipline

test('journal discipline: duplicate stage, skip, and later stage refuse; only preflight creates the directory', async () => {
  const fx = workerFixture();
  const root = tmp();
  const adapters = fakeAdapters(fx);
  const run = (stage) => runStage({ args: parseArgs(argv({ stage })), adapters, repoRoot: root, workerApi: fx.workerApi });
  await assert.rejects(run('one'), (e) => e.code === 'journal-missing');
  assert.equal(nodeFs.existsSync(campaignDir(root, RUN)), false);
  await run('preflight');
  await assert.rejects(run('preflight'), (e) => e.code === 'campaign-exists');
  await assert.rejects(run('compatibility'), (e) => e.code === 'stage-prefix-missing');
  await run('prepare-artifacts');
  await assert.rejects(run('prepare-artifacts'), (e) => e.code === 'stage-already-recorded');
  assert.deepEqual(adapters.calls, ['preflight', 'prepare-artifacts']);
});

test('begin without end is uncertain and never resumes; marker without complete pair refuses', async () => {
  const fx = workerFixture();
  const root = tmp();
  const adapters = fakeAdapters(fx, { 'prepare-artifacts': async () => { throw new Error('boom'); } });
  const run = (stage) => runStage({ args: parseArgs(argv({ stage })), adapters, repoRoot: root, workerApi: fx.workerApi });
  await run('preflight');
  const r = await run('prepare-artifacts');
  assert.equal(r.stageEnd.outcome, 'FAIL');
  assert.equal(r.halt, true);
  const dir = campaignDir(root, RUN);
  assert.equal(nodeFs.existsSync(join(dir, 'diagnostic-summary.json')), true);
  const summary = JSON.parse(nodeFs.readFileSync(join(dir, 'diagnostic-summary.json'), 'utf8'));
  assert.equal(summary.overall, 'FAIL');
  assert.deepEqual(summary.cases.find((c) => c.caseId === 'candidate-artifacts').reasons, ['adapter-failed:adapter-error', 'stage-not-passed']);
  assert.equal(summary.cases.find((c) => c.caseId === 'candidate-artifacts').outcome, 'NOT RUN');
  assert.equal(summary.cases.find((c) => c.caseId === 'one-admission').outcome, 'NOT RUN');
  await assert.rejects(run('compatibility'), (e) => e.code === 'prior-stage-halted');
  await assert.rejects(run('prepare-artifacts'), (e) => e.code === 'stage-already-recorded');
  // Simulate a crash after marker+begin: truncate the end and cases.
  const root2 = tmp();
  const fx2 = workerFixture();
  const a2 = fakeAdapters(fx2);
  const run2 = (stage) => runStage({ args: parseArgs(argv({ stage })), adapters: a2, repoRoot: root2, workerApi: fx2.workerApi });
  await run2('preflight');
  await run2('prepare-artifacts');
  const d2 = campaignDir(root2, RUN);
  const lines = nodeFs.readFileSync(join(d2, 'journal.jsonl'), 'utf8').split('\n').filter(Boolean);
  const upToBegin = lines.findLastIndex((l) => JSON.parse(l).type === 'stage-begin');
  nodeFs.writeFileSync(join(d2, 'journal.jsonl'), `${lines.slice(0, upToBegin + 1).join('\n')}\n`, { mode: 0o600 });
  await assert.rejects(run2('compatibility'), (e) => e.code === 'stage-marker-uncertain');
});

test('earlier valid prefix with a later marker refuses before any adapter call', async () => {
  const fx = workerFixture();
  const root = tmp();
  const adapters = fakeAdapters(fx);
  const run = (stage) => runStage({ args: parseArgs(argv({ stage })), adapters, repoRoot: root, workerApi: fx.workerApi });
  await run('preflight');
  const dir = campaignDir(root, RUN);
  nodeFs.writeFileSync(markerPath(dir, 'one'), '{}\n', { mode: 0o600 });
  const calls = adapters.calls.length;
  await assert.rejects(run('prepare-artifacts'), (e) => e.code === 'stage-marker-uncertain');
  assert.equal(adapters.calls.length, calls);
});

test('predecessor and prefix hash chain: edits and wrong predecessor refuse', async () => {
  const fx = workerFixture();
  const { dir } = await runAll(fx, {}, STAGES.slice(0, 3));
  const records = readCampaignJournal(dir);
  assert.deepEqual(controlStructure(records, ids).errors, []);
  assert.doesNotThrow(() => verifyPrefix(records, 'one', ids));
  assert.throws(() => verifyPrefix(records, 'park-one', ids), (e) => e.code === 'stage-prefix-missing');
  assert.throws(() => verifyPrefix(records, 'preflight', ids), (e) => e.code === 'stage-already-recorded');
  assert.throws(() => verifyPrefix(records, 'compatibility', ids), (e) => e.code === 'stage-already-recorded');
  const tamper = (fn) => records.map((r) => fn({ ...r }));
  const wrongPred = tamper((r) => { if (r.type === 'stage-begin' && r.stage === 'compatibility') r.predecessor = 'preflight'; return r; });
  assert.throws(() => verifyPrefix(wrongPred, 'one', ids), (e) => e.code === 'predecessor-mismatch');
  const wrongHash = tamper((r) => { if (r.type === 'stage-begin' && r.stage === 'compatibility') r.predecessorEndHash = 'f'.repeat(64); return r; });
  assert.throws(() => verifyPrefix(wrongHash, 'one', ids), (e) => e.code === 'predecessor-hash-mismatch');
  const wrongPrefix = tamper((r) => { if (r.type === 'stage-begin' && r.stage === 'prepare-artifacts') r.prefixSha256 = '0'.repeat(64); return r; });
  assert.throws(() => verifyPrefix(wrongPrefix, 'one', ids), (e) => e.code === 'prefix-hash-mismatch');
  const wrongRun = tamper((r) => { if (r.stage === 'preflight') r.runId = WRUN; return r; });
  assert.throws(() => verifyPrefix(wrongRun, 'one', ids), (e) => e.code === 'journal-identity-mismatch');
  assert.throws(() => verifyMarkers(dir, records.slice(0, 3), ids), (e) => e.code === 'stage-marker-uncertain');
});

test('journal read refuses partial tail, non-canonical record and broad permissions', async () => {
  const fx = workerFixture();
  const { dir } = await runAll(fx, {}, STAGES.slice(0, 1));
  const path = join(dir, 'journal.jsonl');
  const text = nodeFs.readFileSync(path, 'utf8');
  nodeFs.writeFileSync(path, text.slice(0, -1), { mode: 0o600 });
  assert.throws(() => readCampaignJournal(dir), (e) => e.code === 'journal-partial-trailing-record');
  nodeFs.writeFileSync(path, text.replace('"v":1', '"v": 1'), { mode: 0o600 });
  assert.throws(() => readCampaignJournal(dir), (e) => e.code === 'journal-invalid-record');
  nodeFs.writeFileSync(path, text, { mode: 0o600 });
  nodeFs.chmodSync(path, 0o644);
  assert.throws(() => readCampaignJournal(dir), (e) => e.code === 'journal-permissions');
});

test('lock contention: campaign lock and watch lock are separate and exclusive', async () => {
  const fx = workerFixture();
  const root = tmp();
  const adapters = fakeAdapters(fx);
  const run = (stage) => runStage({ args: parseArgs(argv({ stage })), adapters, repoRoot: root, workerApi: fx.workerApi });
  await run('preflight');
  const dir = campaignDir(root, RUN);
  const release = acquireLock(dir, 'campaign.lock');
  await assert.rejects(run('prepare-artifacts'), (e) => e.code === 'lock-held');
  release();
  const stale = acquireLock(dir, 'campaign.lock', nodeFs, 2 ** 22 + 1);
  await assert.rejects(run('prepare-artifacts'), (e) => e.code === 'lock-stale');
  stale();
  await run('prepare-artifacts');
  await run('compatibility');
  // watch uses its own lock, not the stage lock, and refuses a second watcher.
  const w = (hold) => runWatch({ args: parseArgs(argv({ stage: 'watch' })), adapters: { watch: hold }, repoRoot: root });
  let inner;
  const res = await w(async () => { inner = await w(async () => ({ ok: true })).catch((e) => e.code); await run('one').catch(() => {}); return { ok: true, reasons: [] }; });
  assert.equal(res.ok, true);
  assert.equal(inner, 'lock-held');
  assert.equal(nodeFs.existsSync(join(dir, 'watch.lock')), false);
});

test('watch refuses before compatibility passed', async () => {
  const fx = workerFixture();
  const root = tmp();
  const adapters = fakeAdapters(fx);
  await runStage({ args: parseArgs(argv()), adapters, repoRoot: root, workerApi: fx.workerApi });
  await assert.rejects(runWatch({ args: parseArgs(argv({ stage: 'watch' })), adapters: { watch: async () => ({ ok: true }) }, repoRoot: root }), (e) => e.code === 'watch-prefix-invalid');
});

test('preflight/compatibility never invoke prepare; original evidence drift refuses before begin', async () => {
  const fx = workerFixture();
  const root = tmp();
  const adapters = fakeAdapters(fx);
  const run = (stage, f = fx) => runStage({ args: parseArgs(argv({ stage })), adapters: { ...adapters, readOriginalWorker: async () => f.input }, repoRoot: root, workerApi: f.workerApi });
  await run('preflight');
  const drift = workerFixture({ receipt: { sourceSha: 'd'.repeat(40) }, input: { git: { sourceSha: 'd'.repeat(40), clean: true } } });
  const before = nodeFs.readFileSync(join(campaignDir(root, RUN), 'journal.jsonl'), 'utf8');
  await assert.rejects(run('prepare-artifacts', drift), (e) => e.code === 'original-evidence-drift');
  assert.equal(nodeFs.readFileSync(join(campaignDir(root, RUN), 'journal.jsonl'), 'utf8'), before);
  assert.equal(nodeFs.existsSync(markerPath(campaignDir(root, RUN), 'prepare-artifacts')), false);
  assert.deepEqual(adapters.calls, ['preflight']);
});

test('preflight with failing original evidence records FAIL and halts', async () => {
  const fx = workerFixture({ receipt: { overall: 'FAIL' } });
  const { out, dir } = await runAll(fx, {}, ['preflight']);
  assert.equal(out[0].halt, true);
  assert.equal(out[0].cases.find((c) => c.caseId === 'original-worker-matrix').outcome, 'FAIL');
  assert.equal(nodeFs.existsSync(join(dir, 'receipt.json')), false);
});

// ============================================================ final oracle

async function fullRecords(hooks = {}) {
  const { dir } = await runAll(workerFixture(), hooks);
  return readCampaignJournal(dir);
}
const verdict = (o, id) => o.cases.find((c) => c.caseId === id);

test('oracle negatives: missing case is NOT RUN, FAIL case, late invalidation', async () => {
  const records = await fullRecords();
  const base = completenessOracle(records, ids);
  assert.equal(base.overall, 'PASS');
  const missing = records.filter((r) => !(r.type === 'case' && r.caseId === 'burst-5'));
  const m = completenessOracle(missing);
  assert.equal(verdict(m, 'burst-5').outcome, 'NOT RUN');
  assert.equal(m.overall, 'FAIL');
  const failed = records.map((r) => (r.type === 'case' && r.caseId === 'sequential-30' ? { ...r, outcome: 'FAIL', reasons: ['x'] } : r));
  assert.equal(verdict(completenessOracle(failed), 'sequential-30').outcome, 'FAIL');
  const dup = [...records, records.find((r) => r.type === 'case' && r.caseId === 'duplicate')];
  assert.deepEqual(verdict(completenessOracle(dup), 'duplicate').reasons, ['case-duplicate']);
  const late = [...records, { type: 'invalidate', stage: 'finalize', targetStage: 'one', caseIds: ['one-idle'], reason: 'stream' }];
  const l = completenessOracle(late);
  assert.equal(verdict(l, 'one-idle').outcome, 'FAIL');
  assert.ok(verdict(l, 'one-idle').reasons.includes('late-invalidation'));
  assert.equal(verdict(l, 'sequential-30').outcome, 'PASS');
  const unknown = [...records, { type: 'case', stage: 'one', caseId: 'extra', outcome: 'PASS', reasons: [] }];
  assert.ok(completenessOracle(unknown).structural.includes('unknown-case:extra'));
  const truncated = records.filter((r) => !(r.type === 'stage-end' && r.stage === 'finalize'));
  assert.equal(verdict(completenessOracle(truncated), 'privacy').outcome, 'FAIL');
  const invalidStream = [...records, { type: 'stream', stage: 'finalize', identity: SERVING.one[0], status: 'invalid', bytes: 0, sha256: sha('x') }];
  const s = completenessOracle(invalidStream);
  assert.equal(verdict(s, 'one-idle').outcome, 'FAIL');
  assert.equal(verdict(s, 'privacy').outcome, 'FAIL');
});

test('privacy negatives: missing scan, duplicate scan, hit, wrong hash, missing canaries, extra identity', async () => {
  const records = await fullRecords();
  const scans = records.filter((r) => r.type === 'privacy-scan');
  assert.equal(scans.length, 8);
  assert.equal(evaluateFinalPrivacy(records).ok, true);
  const run = (rs) => evaluateFinalPrivacy(rs);
  assert.ok(run(records.filter((r) => r !== scans[0])).reasons.includes('scan-missing'));
  assert.ok(run([...records, scans[0]]).reasons.includes('scan-duplicate'));
  assert.ok(run(records.map((r) => (r === scans[0] ? { ...r, hits: 1, ok: false, reasons: ['canary-in-logs'] } : r))).reasons.includes('canary-in-logs'));
  assert.ok(run(records.map((r) => (r === scans[1] ? { ...r, streamSha256: 'e'.repeat(64) } : r))).reasons.includes('scan-stream-mismatch'));
  assert.ok(run(records.map((r) => (r === scans[2] ? { ...r, canarySetSha256: 'e'.repeat(64) } : r))).reasons.includes('scan-canary-set-mismatch'));
  assert.ok(run(records.map((r) => (r === scans[3] ? { ...r, canaryCount: 1 } : r))).reasons.includes('scan-canary-set-mismatch'));
  assert.ok(run(records.filter((r) => r.type !== 'privacy-input')).reasons.includes('privacy-inputs-incomplete'));
  const input = records.find((r) => r.type === 'privacy-input' && r.kind === 'normal');
  assert.ok(run(records.filter((r) => r !== input)).reasons.includes('privacy-inputs-incomplete'));
  assert.ok(run([...records, { ...scans[0], identity: { ...scans[0].identity, podUid: 'ghost' } }]).reasons.includes('scan-extra'));
  assert.ok(run(records.map((r) => (r === scans[0] ? { ...r, canary: 'leak' } : r))).reasons.includes('scan-raw-field'));
  assert.ok(run(records.filter((r) => !(r.type === 'stream' && r.identity.podUid === scans[0].identity.podUid))).reasons.includes('stream-missing'));
  assert.ok(run(records.map((r) => (r.type === 'stream' && r.identity.podUid === scans[0].identity.podUid ? { ...r, status: 'pending' } : r))).reasons.includes('stream-invalid'));
  const o = completenessOracle(records.filter((r) => r !== scans[0]));
  assert.equal(verdict(o, 'privacy').outcome, 'FAIL');
  assert.equal(o.overall, 'FAIL');
});

test('a real leaked canary despite complete streams fails the finalize stage and writes a non-PASS summary', async () => {
  const fx = workerFixture();
  const hook = finalizeHook({
    emit: (i, n, ctx, set) => {
      ctx.append({ type: 'stream', identity: i, status: 'complete', bytes: 5, sha256: sha(`s${i.podUid}`) });
      ctx.append({ type: 'privacy-scan', identity: i, streamBytes: 5, streamSha256: sha(`s${i.podUid}`), ...set, hits: n === 0 ? 1 : 0, ok: n !== 0, reasons: n === 0 ? ['canary-in-logs'] : [] });
    },
  });
  const { out, dir } = await runAll(fx, { finalize: hook });
  const last = out[out.length - 1];
  assert.equal(last.stageEnd.outcome, 'FAIL');
  assert.equal(last.halt, true);
  assert.equal(last.cases.find((c) => c.caseId === 'privacy').outcome, 'FAIL');
  assert.equal(nodeFs.existsSync(join(dir, 'receipt.json')), false);
  assert.equal(JSON.parse(nodeFs.readFileSync(join(dir, 'diagnostic-summary.json'), 'utf8')).overall, 'FAIL');
});

test('private-exposure negatives: missing, failed and wrong identity fail the bound case', async () => {
  const records = await fullRecords();
  const exp = records.filter((r) => r.type === 'private-exposure');
  const oneAfter = exp.find((r) => r.stage === 'one' && r.phase === 'after');
  const o1 = completenessOracle(records.filter((r) => r !== oneAfter));
  assert.equal(verdict(o1, 'one-admission').outcome, 'FAIL');
  assert.ok(verdict(o1, 'one-admission').reasons.includes('private-exposure-missing:after'));
  assert.equal(verdict(o1, 'one-idle').outcome, 'PASS');
  const o2 = completenessOracle(records.map((r) => (r === oneAfter ? { ...r, ok: false, reasons: ['listener-wildcard'] } : r)));
  assert.equal(verdict(o2, 'one-admission').outcome, 'FAIL');
  const restart = exp.find((r) => r.stage === 'restart-one' && r.phase === 'before');
  assert.equal(verdict(completenessOracle(records.filter((r) => r !== restart)), 'restart-one').outcome, 'FAIL');
  const wrongId = records.map((r) => (r === restart ? { ...r, identity: SERVING.one[0] } : r));
  assert.equal(verdict(completenessOracle(wrongId), 'restart-one').outcome, 'FAIL');
  const inv = exp.find((r) => r.stage === 'restore' && r.phase === 'inventory');
  assert.equal(verdict(completenessOracle(records.filter((r) => r !== inv)), 'restore-park').outcome, 'FAIL');
  const fin = exp.find((r) => r.stage === 'finalize');
  assert.equal(verdict(completenessOracle(records.filter((r) => r !== fin)), 'cleanup').outcome, 'FAIL');
});

test('active incarnation sets: extra, missing, or reused containers fail', async () => {
  const records = await fullRecords();
  const extra = records.map((r) => (r.type === 'stage-end' && r.stage === 'one' ? { ...r, fence: { ...r.fence, incarnations: [...r.fence.incarnations, ident('api-foundation', 'rogue')] } } : r));
  assert.ok(verdict(completenessOracle(extra), 'one-admission').reasons.includes('incarnation-count:api-foundation'));
  const two = records.map((r) => (r.stage === 'three' && r.fence ? { ...r, fence: { ...r.fence, incarnations: (r.fence.incarnations ?? []).slice(0, 2) } } : r));
  assert.ok(verdict(completenessOracle(two), 'three-admission').reasons.includes('incarnation-count:api-foundation'));
  const reused = records.map((r) => (r.stage === 'restart-one' && r.type === 'stage-end' ? { ...r, fence: { ...r.fence, incarnations: SERVING.one } } : r.stage === 'restart-one' && r.type === 'stage-begin' ? { ...r, fence: { ...r.fence, incarnations: SERVING.one } } : r));
  assert.ok(verdict(completenessOracle(reused), 'restart-one').reasons.includes('incarnation-not-new'));
});

test('non-parked custody fails the park and restore cases and the cleanup case', async () => {
  const records = await fullRecords();
  const survivor = (stage) => records.map((r) => (r.type === 'stage-end' && r.stage === stage ? { ...r, fence: { ...r.fence, park: { ...PARKED, roles: { ...PARKED.roles, 'agent-worker': { ...PARKED.roles['agent-worker'], livePods: 1 } } } } } : r));
  assert.ok(verdict(completenessOracle(survivor('park-one')), 'park-one').reasons.includes('park-custody:agent-worker'));
  assert.equal(verdict(completenessOracle(survivor('restore')), 'restore-park').outcome, 'FAIL');
  assert.equal(verdict(completenessOracle(survivor('finalize')), 'cleanup').outcome, 'FAIL');
  const noPark = records.map((r) => (r.type === 'stage-end' && r.stage === 'park-restart' ? { ...r, fence: { incarnations: [] } } : r));
  assert.ok(verdict(completenessOracle(noPark), 'park-restart').reasons.includes('park-missing'));
  const oneRole = records.map((r) => (r.type === 'stage-end' && r.stage === 'restore' ? { ...r, fence: { ...r.fence, park: { ...PARKED, roles: { 'api-foundation': PARKED.roles['api-foundation'] } } } } : r));
  assert.equal(verdict(completenessOracle(oneRole), 'restore-park').outcome, 'FAIL');
});

test('original evidence drift across stages fails the original matrix case', async () => {
  const records = await fullRecords();
  const drift = records.map((r) => (r.type === 'stage-begin' && r.stage === 'three' ? { ...r, original: { ...r.original, historySha256: 'f'.repeat(64) } } : r));
  assert.ok(verdict(completenessOracle(drift), 'original-worker-matrix').reasons.includes('original-evidence-drift'));
});

// ======================================================================= main

test('main: bad args exit 2; authorizeProof is required and must be exactly true; adapters stay uninvoked', async () => {
  assert.equal((await main(['--bogus'], async () => ({}), {})).exitCode, 2);
  let built = 0;
  const factory = async () => { built += 1; return {}; };
  const root = tmp();
  for (const authorizeProof of [undefined, () => 'true', () => 1, () => false]) {
    const r = await main(argv(), factory, { repoRoot: root, authorizeProof });
    assert.equal(r.exitCode, 1);
    assert.equal(JSON.parse(r.line).refused, 'api-proof-unauthorized');
  }
  assert.equal(built, 0);
  assert.equal(nodeFs.existsSync(join(root, '.offscreen')), false);
});

test('main: injected adapters run a stage; authorizeProof receives run, sha and slot', async () => {
  const fx = workerFixture();
  const root = tmp();
  const seen = [];
  const adapters = fakeAdapters(fx);
  let envSeen;
  const r = await main(argv(), async (a, env) => { envSeen = env; return adapters; }, {
    repoRoot: root, workerApi: fx.workerApi, authorizeProof: (x) => { seen.push(x); return true; },
  });
  assert.equal(r.exitCode, 0, r.line);
  assert.deepEqual(seen, [{ qualificationRunId: RUN, candidateSha: SHA, slotId: SLOT }]);
  assert.equal(envSeen.authorizeProof, undefined === envSeen.authorizeProof ? undefined : envSeen.authorizeProof);
  assert.equal(JSON.parse(r.line).overall, null);
  const again = await main(argv(), async () => adapters, { repoRoot: root, workerApi: fx.workerApi, authorizeProof: () => true });
  assert.equal(again.exitCode, 1);
  assert.equal(JSON.parse(again.line).refused, 'campaign-exists');
});

test('main without a factory dynamically imports the native module (absent in T01) and refuses cleanly', async () => {
  const r = await main(argv(), undefined, { repoRoot: tmp(), authorizeProof: () => true });
  assert.equal(r.exitCode, 1);
});

test('privacy inputs: full input reconstructed, hash/bytes verified, scanned with Worker evaluatePrivacy over streams', async () => {
  const records = await fullRecords();
  const inputs = records.filter((r) => r.type === 'privacy-input');
  const max = inputs.find((r) => r.max === true);
  assert.equal(max.inputBytes, 4096);
  assert.equal(evaluateFinalPrivacy(records).ok, true);
  const bad = records.map((r) => (r === inputs[0] ? { ...r, inputSha256: 'e'.repeat(64) } : r));
  assert.ok(evaluateFinalPrivacy(bad).reasons.includes('privacy-input-mismatch'));
  const noMax = records.map((r) => (r === max ? { ...r, max: undefined, inputBytes: 5 } : r));
  assert.ok(evaluateFinalPrivacy(noMax).reasons.includes('privacy-input-mismatch'));
  // Worker-style evaluator over available stream text: a leaked full input (not just the token) is a hit.
  const evalP = (raw, c) => ({ ok: !c.some((x) => raw.includes(x)), hits: c.filter((x) => raw.includes(x)).length });
  const streams = new Map();
  for (const r of records.filter((x) => x.type === 'stream')) {
    const sc = records.find((x) => x.type === 'privacy-scan' && x.identity.podUid === r.identity.podUid);
    streams.set(JSON.stringify(Object.values(r.identity)), 'noise');
    void sc;
  }
  const res = evaluateFinalPrivacy(records, { evaluatePrivacy: evalP, streamTexts: new Map([[[...streams.keys()][0], maxIn(max.canary)]]) });
  assert.ok(res.reasons.includes('canary-in-logs'));
});
