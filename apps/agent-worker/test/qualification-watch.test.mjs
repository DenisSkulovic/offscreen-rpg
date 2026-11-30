// Offline fixtures for the retained-log custody of the read-only watcher (DER-E1-03 T03). Every process, filesystem
// liveness and pod-read seam is injected; nothing here touches kubectl, Docker, Temporal, a provider or the network.
import assert from 'node:assert/strict';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import test from 'node:test';
import * as W from './qualification-watch.mjs';

const RUN = '11111111-1111-4111-8111-111111111111';
const POD = '22222222-2222-4222-8222-222222222222';
const POD2 = '22222222-2222-4222-8222-222222222223';
const NAME = (uid) => `agent-worker-${uid.slice(-2)}`;
const tick = () => new Promise((r) => { setTimeout(r, 5); });
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const ID = { pid: 4242, processStartTicks: '777' };

function podJson(uid = POD, over = {}) {
  return {
    metadata: { uid, name: NAME(uid), namespace: 'offscreen-dev-1', ...(over.metadata ?? {}) },
    spec: { nodeName: 'n1' },
    status: { phase: 'Running', conditions: [{ type: 'Ready', status: 'True' }], containerStatuses: [{ name: 'agent-worker', ready: true, restartCount: 0, containerID: 'containerd://abc123', state: { running: {} }, ...(over.cs ?? {}) }] },
  };
}
const evt = (type, uid, over) => `${JSON.stringify({ type, object: podJson(uid, over) })}\n`;
const TERM = { cs: { ready: false, state: { terminated: { exitCode: 0, reason: 'Completed', finishedAt: '2026-11-29T10:00:05Z' } } } };
const startup = (gen = 'g1') => `${JSON.stringify({ event: 'startup', generation: gen, ts: '1' })}\n`;

function fakeSpawn() {
  const procs = [];
  const spawn = (command, argv, opts) => {
    const h = {};
    const proc = { command, argv, opts, killed: [], stdout: { on: (ev, fn) => { h[`out:${ev}`] = fn; } }, on: (ev, fn) => { h[ev] = fn; }, kill: (s) => { proc.killed.push(s); return true; }, emit: (t) => h['out:data']?.(typeof t === 'string' ? Buffer.from(t) : t), close: (code = 0, signal = null) => h.close?.(code, signal), error: () => h.error?.(new Error('x')) };
    procs.push(proc);
    return proc;
  };
  return { spawn, procs };
}

function setup({ journal = true, deps = {} } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qual-watch-'));
  const runDir = path.join(root, '.offscreen', 'qualification', RUN);
  fs.mkdirSync(runDir, { recursive: true });
  if (journal) fs.writeFileSync(path.join(runDir, 'journal.jsonl'), `${JSON.stringify({ v: 1, n: 0, type: 'stage-begin', stage: 'initial', runId: RUN, fence: { pods: [] } })}\n`, { mode: 0o600 });
  const sp = fakeSpawn();
  const reads = [];
  const readPod = async (name) => { reads.push(name); return podJson(name === NAME(POD2) ? POD2 : POD); };
  const start = (over = {}) => W.runWatcher({ instance: 'dev-1', runId: RUN }, { repoRoot: root, spawn: sp.spawn, now: () => 'T', readPod, processIdentity: () => ID, finalized: () => false, ...deps, ...over });
  const json = (n) => JSON.parse(fs.readFileSync(path.join(runDir, n), 'utf8'));
  const meta = (uid = POD) => json(W.metaFile(uid));
  return { root, runDir, ...sp, reads, start, json, meta };
}

test('claim: custody files are private and the follower waits for an exact pod read, then streams the whole log', async () => {
  const t = setup();
  const pending = t.start({ finalized: () => true });
  await tick();
  const mode = (n) => fs.statSync(path.join(t.runDir, n)).mode & 0o777;
  assert.deepEqual(t.json(W.CLAIM_FILE), { format: 1, runId: RUN, instance: 'dev-1', pid: 4242, processStartTicks: '777' });
  assert.deepEqual(t.json(W.STATE_FILE), { format: 1, runId: RUN, instance: 'dev-1', state: 'running' });
  assert.deepEqual([mode(W.CLAIM_FILE), mode(W.STATE_FILE)], [0o600, 0o600]);
  const watch = t.procs[0];
  watch.emit(evt('ADDED', POD).slice(0, 30));
  watch.emit(evt('ADDED', POD).slice(30));
  watch.emit(evt('MODIFIED', POD));
  await tick();
  const logs = t.procs.filter((p) => p.argv.includes('logs'));
  assert.equal(logs.length, 1, 'single follower per UID');
  assert.deepEqual(logs[0].argv, ['--context', 'kind-offscreen-dev', '-n', 'offscreen-dev-1', 'logs', '-f', NAME(POD), '-c', 'agent-worker', '--tail=-1']);
  assert.deepEqual(t.reads, [NAME(POD)]);
  assert.equal(t.meta().state, 'pending', 'pending recorded before the stream completes');
  // multi-byte code point split across chunks: byte-exact hash, never per-chunk string conversion
  const whole = Buffer.from(`${startup()}${JSON.stringify({ event: 'note', text: '€😀' })}\n`);
  const cut = whole.indexOf(0xe2) + 1;
  logs[0].emit(whole.subarray(0, cut));
  logs[0].emit(whole.subarray(cut, cut + 3));
  logs[0].emit(whole.subarray(cut + 3));
  logs[0].close(0);
  await tick();
  assert.equal(t.meta().state, 'pending', 'log closed but no terminal watch observation: deferred');
  watch.emit(evt('MODIFIED', POD, TERM));
  await tick();
  assert.deepEqual(Object.fromEntries(Object.entries(t.meta()).filter(([k]) => ['state', 'bytes', 'sha256'].includes(k))), { state: 'complete', bytes: whole.length, sha256: sha(whole) });
  assert.equal(fs.statSync(path.join(t.runDir, W.metaFile(POD))).mode & 0o777, 0o600);
  assert.ok(Buffer.compare(fs.readFileSync(path.join(t.runDir, W.logFile(POD))), whole) === 0);
  watch.close(0);
  const r = await pending;
  assert.equal(r.state, 'closed-after-finalize');
  assert.equal(t.json(W.STATE_FILE).state, 'closed-after-finalize');
  assert.equal(t.meta().state, 'complete', 'history stays valid');
});

test('claim: a second watcher never opens, appends, reinitializes or spawns; the winner is unchanged', async () => {
  const t = setup();
  const winner = t.start();
  await tick();
  t.procs[0].emit(evt('ADDED', POD));
  await tick();
  const snap = () => fs.readdirSync(t.runDir).sort().map((n) => [n, fs.readFileSync(path.join(t.runDir, n), 'utf8')]);
  const before = snap();
  const spawned = t.procs.length;
  const loser = fakeSpawn();
  await assert.rejects(t.start({ spawn: loser.spawn }), (e) => e.code === 'prior-watch-evidence');
  // both prechecks passed concurrently: the exclusive create alone is decisive
  const blind = { ...fs, readdirSync: (d, ...r) => (String(d) === t.runDir ? [] : fs.readdirSync(d, ...r)) };
  await assert.rejects(t.start({ spawn: loser.spawn, fs: blind }), (e) => e.code === 'claim-exists');
  assert.equal(loser.procs.length, 0);
  assert.equal(t.procs.length, spawned);
  assert.deepEqual(snap(), before);
  t.procs[0].close(0);
  await winner;
});

test('start gates: journal, matching initial control record and no prior evidence are all required before touching anything', async () => {
  const none = setup({ journal: false });
  await assert.rejects(none.start(), (e) => e.code === 'journal-missing');
  const wrongRun = setup();
  fs.writeFileSync(path.join(wrongRun.runDir, 'journal.jsonl'), `${JSON.stringify({ v: 1, n: 0, type: 'stage-begin', stage: 'initial', runId: POD, fence: { pods: [] } })}\n`);
  await assert.rejects(wrongRun.start(), (e) => e.code === 'control-record-mismatch');
  const notInitial = setup();
  fs.writeFileSync(path.join(notInitial.runDir, 'journal.jsonl'), `${JSON.stringify({ v: 1, n: 0, type: 'stage-begin', stage: 'lean', runId: RUN, fence: { pods: [] } })}\n`);
  await assert.rejects(notInitial.start(), (e) => e.code === 'control-record-mismatch');
  const partial = setup();
  fs.appendFileSync(path.join(partial.runDir, 'journal.jsonl'), '{"v":1');
  await assert.rejects(partial.start(), (e) => e.code === 'journal-invalid');
  for (const stale of ['watch.jsonl', `logs-${POD}.log`, `logs-${POD}.meta.json`, W.STATE_FILE, W.CLAIM_FILE]) {
    const t = setup();
    fs.writeFileSync(path.join(t.runDir, stale), '');
    await assert.rejects(t.start(), (e) => ['prior-watch-evidence', 'claim-exists'].includes(e.code), stale);
    assert.equal(t.procs.length, 0, `${stale}: nothing spawned`);
    assert.ok(!fs.existsSync(path.join(t.runDir, W.STATE_FILE)) || stale === W.STATE_FILE);
  }
  const noTicks = setup();
  await assert.rejects(noTicks.start({ processIdentity: () => ({ pid: 1, processStartTicks: null }) }), (e) => e.code === 'process-identity-unavailable');
  assert.ok(!fs.existsSync(path.join(noTicks.runDir, W.CLAIM_FILE)));
});

const settle = async (t, mutate) => {
  const pending = t.start();
  await tick();
  const watch = t.procs[0];
  watch.emit(evt('ADDED', POD));
  await tick();
  const follower = t.procs.find((p) => p.argv.includes('logs'));
  await mutate({ watch, follower });
  await tick();
  return pending;
};

test('every continuity or stream failure makes state and stream invalid and sticky, never complete', async () => {
  const cases = {
    'log cap overflow': [{ maxLogBytes: 10 }, ({ follower }) => follower.emit(startup())],
    'follower nonzero exit': [{}, ({ follower, watch }) => { follower.emit(startup()); follower.close(1); watch.emit(evt('MODIFIED', POD, TERM)); }],
    'follower killed by signal': [{}, ({ follower, watch }) => { follower.emit(startup()); follower.close(null, 'SIGTERM'); watch.emit(evt('MODIFIED', POD, TERM)); }],
    'follower error': [{}, ({ follower, watch }) => { follower.emit(startup()); follower.error(); watch.emit(evt('MODIFIED', POD, TERM)); }],
    'invalid utf8': [{}, ({ follower, watch }) => { follower.emit(Buffer.concat([Buffer.from(startup()), Buffer.from([0xff])])); follower.close(0); watch.emit(evt('MODIFIED', POD, TERM)); }],
    'two startup generations': [{}, ({ follower, watch }) => { follower.emit(startup('a') + startup('b')); follower.close(0); watch.emit(evt('MODIFIED', POD, TERM)); }],
    'no startup generation': [{}, ({ follower, watch }) => { follower.emit('plain\n'); follower.close(0); watch.emit(evt('MODIFIED', POD, TERM)); }],
    'container drift': [{}, ({ follower, watch }) => { follower.emit(startup()); follower.close(0); watch.emit(evt('MODIFIED', POD, { cs: { containerID: 'containerd://zzz', restartCount: 1, ...TERM.cs } })); }],
    'malformed watch json': [{}, ({ follower, watch }) => { follower.emit(startup()); follower.close(0); watch.emit('{broken\n'); watch.emit(evt('MODIFIED', POD, TERM)); }],
    'kubernetes ERROR event': [{}, ({ follower, watch }) => { follower.emit(startup()); follower.close(0); watch.emit(`${JSON.stringify({ type: 'ERROR', object: { kind: 'Status' } })}\n`); watch.emit(evt('MODIFIED', POD, TERM)); }],
    'oversize watch line': [{}, ({ follower, watch }) => { follower.emit(startup()); follower.close(0); watch.emit(Buffer.alloc(W.MAX_LINE_BYTES + 2, 0x61)); watch.emit(evt('MODIFIED', POD, TERM)); }],
    'watch closed before finalize': [{}, ({ follower, watch }) => { follower.emit(startup()); follower.close(0); watch.close(0); }],
    'failed watch row write': [{ fs: 'FAIL' }, ({ follower, watch }) => { follower.emit(startup()); follower.close(0); watch.emit(evt('MODIFIED', POD, TERM)); }],
  };
  for (const [name, [over, mutate]] of Object.entries(cases)) {
    const t = setup();
    const o = { ...over };
    if (o.fs === 'FAIL') o.fs = { ...fs, appendFileSync: (f, ...r) => { if (String(f).endsWith('watch.jsonl') && fs.existsSync(path.join(t.runDir, W.logFile(POD))) && fs.statSync(path.join(t.runDir, W.logFile(POD))).size > 0) throw new Error('disk'); return fs.appendFileSync(f, ...r); } };
    const pending = t.start(o);
    await tick();
    t.procs[0].emit(evt('ADDED', POD));
    await tick();
    const follower = t.procs.find((p) => p.argv.includes('logs'));
    await mutate({ watch: t.procs[0], follower });
    await tick();
    // a later valid row never resets the sticky failure
    t.procs[0].emit(evt('MODIFIED', POD, TERM));
    await tick();
    const streamOnly = ['invalid utf8', 'two startup generations', 'no startup generation'].includes(name);
    assert.equal(t.json(W.STATE_FILE).state, streamOnly ? 'running' : 'invalid', name);
    assert.equal(t.meta().state, 'invalid', name);
    assert.notEqual(t.meta().state, 'complete', name);
    t.procs[0].close(0);
    await pending;
    assert.equal(t.json(W.STATE_FILE).state, 'invalid', `${name}: unfinalized stop leaves state invalid`);
    assert.notEqual(t.meta().state, 'complete', name);
  }
});

test('unfinalized stop leaves an unclosed follower invalid and the state invalid; a pod read mismatch spawns nothing', async () => {
  const t = setup();
  const r = await settle(t, ({ follower, watch }) => { follower.emit(startup()); watch.close(0); });
  assert.equal(r.state, 'invalid');
  assert.equal(t.meta().state, 'invalid');
  assert.ok(t.procs.find((p) => p.argv.includes('logs')).killed.includes('SIGTERM'));
  const m = setup();
  const pending = m.start({ readPod: async () => podJson(POD, { cs: { containerID: 'containerd://other' } }) });
  await tick();
  m.procs[0].emit(evt('ADDED', POD));
  await tick();
  assert.equal(m.procs.filter((p) => p.argv.includes('logs')).length, 0);
  assert.ok(!fs.existsSync(path.join(m.runDir, W.metaFile(POD))));
  assert.equal(m.json(W.STATE_FILE).state, 'invalid');
  m.procs[0].close(0);
  await pending;
  // irrelevant well-formed events are ignored without invalidating
  const ok = setup();
  const p2 = ok.start();
  await tick();
  ok.procs[0].emit(`${JSON.stringify({ type: 'BOOKMARK', object: { kind: 'Pod', metadata: { resourceVersion: '1' } } })}\n`);
  await tick();
  assert.equal(ok.json(W.STATE_FILE).state, 'running');
  ok.procs[0].close(0);
  await p2;
});

test('readWatcherCustody never reports running for missing, malformed or foreign files', () => {
  const t = setup();
  const read = () => W.readWatcherCustody(fs, t.runDir, { runId: RUN, instance: 'dev-1' });
  assert.equal(read().legacy, true);
  fs.writeFileSync(path.join(t.runDir, W.CLAIM_FILE), `${JSON.stringify({ format: 1, runId: RUN, instance: 'dev-1', pid: 1, processStartTicks: '5' })}\n`);
  assert.equal(read().problem, 'watcher-state-invalid');
  fs.writeFileSync(path.join(t.runDir, W.STATE_FILE), `${JSON.stringify({ format: 1, runId: RUN, instance: 'dev-1', state: 'running' })}\n`);
  assert.deepEqual([read().problem, read().state], [null, 'running']);
  fs.writeFileSync(path.join(t.runDir, W.STATE_FILE), `${JSON.stringify({ format: 1, runId: RUN, instance: 'dev-2', state: 'running' })}\n`);
  assert.equal(read().problem, 'watcher-state-invalid');
  fs.writeFileSync(path.join(t.runDir, W.STATE_FILE), `${JSON.stringify({ format: 1, runId: RUN, instance: 'dev-1', state: 'running', extra: 1 })}\n`);
  assert.equal(read().problem, 'watcher-state-invalid');
});

// ------------------------------------------------------------ H03: fail-closed custody

/** Replace the run journal with begin/end pairs and optional extra tail records. */
function writeJournal(t, { stages = ['initial', 'finalize'], endOver = {}, tail = [] } = {}) {
  const recs = [];
  for (const stage of stages) {
    recs.push({ type: 'stage-begin', stage, runId: RUN, fence: { pods: [] } });
    recs.push({ type: 'stage-end', stage, runId: RUN, halt: false, evidence: { ok: true, reasons: [] }, ...(stage === 'finalize' ? endOver : {}) });
  }
  recs.push(...tail);
  fs.writeFileSync(path.join(t.runDir, 'journal.jsonl'), `${recs.map((r, n) => JSON.stringify({ v: 1, n, ...r })).join('\n')}\n`, { mode: 0o600 });
}
const writeReceipt = (t, over = {}) => fs.writeFileSync(path.join(t.runDir, 'receipt.json'), `${JSON.stringify({ schema: 'wr-e1-06-native-qualification/1', runId: RUN, instance: 'dev-1', cases: [{ caseId: 'x', outcome: 'PASS' }], structural: [], overall: 'PASS', ...over })}\n`);
const valid = (t) => W.finalizeReceiptValid(fs, t.runDir, { runId: RUN, instance: 'dev-1' });

test('H03 finalize receipt validation: closed-after-finalize needs a matching complete finalize journal and receipt', () => {
  const t = setup();
  writeJournal(t);
  assert.equal(valid(t), false, 'no receipt');
  writeReceipt(t);
  assert.equal(valid(t), true);
  const bad = (name, mutate) => { const u = setup(); writeJournal(u); writeReceipt(u); mutate(u); assert.equal(valid(u), false, name); };
  bad('receipt for another run', (u) => writeReceipt(u, { runId: POD }));
  bad('receipt for another instance', (u) => writeReceipt(u, { instance: 'dev-2' }));
  bad('receipt not json', (u) => fs.writeFileSync(path.join(u.runDir, 'receipt.json'), '{nope'));
  bad('receipt without cases', (u) => writeReceipt(u, { cases: [] }));
  bad('halted finalize', (u) => writeJournal(u, { endOver: { halt: true } }));
  bad('finalize evidence not ok', (u) => writeJournal(u, { endOver: { evidence: { ok: false, reasons: ['x'] } } }));
  bad('finalize end for another run', (u) => writeJournal(u, { endOver: { runId: POD } }));
  bad('durable invalidation present', (u) => writeJournal(u, { tail: [] }) || fs.appendFileSync(path.join(u.runDir, 'journal.jsonl'), `${JSON.stringify({ v: 1, n: 4, type: 'invalidate', stage: 'finalize' })}\n`));
  bad('last record is not the finalize end', (u) => writeJournal(u, { stages: ['initial'] }));
  bad('unreadable journal', (u) => fs.writeFileSync(path.join(u.runDir, 'journal.jsonl'), '{"v":1'));
  bad('begin without end', (u) => {
    const rows = [{ type: 'stage-begin', stage: 'initial', runId: RUN }, { type: 'stage-begin', stage: 'lean', runId: RUN }, { type: 'stage-begin', stage: 'finalize', runId: RUN }, { type: 'stage-end', stage: 'finalize', runId: RUN, halt: false, evidence: { ok: true, reasons: [] } }];
    fs.writeFileSync(path.join(u.runDir, 'journal.jsonl'), `${rows.map((r, n) => JSON.stringify({ v: 1, n, ...r })).join('\n')}\n`);
  });
});

test('H03 the default stop disposition is closed-after-finalize only for a valid receipt; an invalid one leaves invalid state', async () => {
  const ok = setup();
  const p = ok.start({ finalized: undefined });
  await tick();
  writeJournal(ok); // the journal grows after the watcher started; the stop reads the final one
  writeReceipt(ok);
  ok.procs[0].close(0);
  const r = await p;
  assert.deepEqual([r.state, r.published, ok.json(W.STATE_FILE).state], ['closed-after-finalize', true, 'closed-after-finalize']);
  const forged = setup();
  const q = forged.start({ finalized: undefined });
  await tick();
  writeJournal(forged);
  writeReceipt(forged, { runId: POD });
  forged.procs[0].close(0);
  assert.equal((await q).state, 'invalid');
  assert.equal(forged.json(W.STATE_FILE).state, 'invalid');
  const bare = setup();
  const s = bare.start({ finalized: undefined });
  await tick();
  bare.procs[0].close(0);
  assert.equal((await s).state, 'invalid');
});

test('H03 invalid-state persistence failure stops the watch and every follower and ends the watcher; the claimant is never left running', async () => {
  const t = setup();
  let failState = false;
  const fsx = { ...fs, renameSync: (a, b, ...r) => { if (failState && String(b).endsWith(W.STATE_FILE)) throw new Error('disk'); return fs.renameSync(a, b, ...r); } };
  const pending = t.start({ fs: fsx });
  await tick();
  t.procs[0].emit(evt('ADDED', POD));
  await tick();
  const follower = t.procs.find((p) => p.argv.includes('logs'));
  follower.emit(startup());
  failState = true;
  t.procs[0].emit('{broken\n'); // continuity failure; the invalid state cannot be published
  // No watch close is delivered: the watcher itself must terminate.
  const r = await Promise.race([pending, new Promise((res) => { setTimeout(() => res('hung'), 500); })]);
  assert.notEqual(r, 'hung', 'the watcher ended on its own');
  assert.deepEqual([r.state, r.published], ['invalid', false]);
  assert.ok(t.procs[0].killed.includes('SIGTERM'), 'watch stopped');
  assert.ok(follower.killed.includes('SIGTERM'), 'follower stopped');
  assert.equal(t.meta().state, 'invalid');
  // The file may still say running, but the custody reader plus a dead claimant cannot qualify.
  assert.equal(t.json(W.STATE_FILE).state, 'running');
});

test('H03 the CLI exits nonzero for an invalid or unpublished watcher and zero only after a published valid close', () => {
  const src = fs.readFileSync(new URL('./qualification-watch.mjs', import.meta.url), 'utf8');
  assert.match(src, /process\.exit\(r\.state === 'closed-after-finalize' && r\.published === true \? 0 : 1\)/);
});
