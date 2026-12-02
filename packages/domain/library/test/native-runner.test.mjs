/**
 * Offline proof for the native runner wiring (LIB-E1-12 T04 part c). Fake dependencies and local node
 * children only: no network, Docker, Kubernetes or PostgreSQL. None of this is a native result.
 */
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdtempSync, realpathSync, writeFileSync, readFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import * as T from '../test-dist/fixtures/native-target.js';
import * as J from '../test-dist/fixtures/native-journey.js';
import * as R from './native-runner.mjs';

const RUNNER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'native-runner.mjs');
const A5ID = 'a5-late-scene-failure-rollback';
const NONCE = '0123456789abcdef';
const SHA = 'a'.repeat(40);
const SCOPE = '11111111-1111-4111-8111-111111111111';
const U = (n) => `${String(n).repeat(8)}-${String(n).repeat(4)}-4${String(n).repeat(3)}-8${String(n).repeat(3)}-${String(n).repeat(12)}`;
const tmp = () => realpathSync(mkdtempSync(path.join(os.tmpdir(), 'lib-native-runner-')));

const SCOPE2 = '22222222-2222-4222-8222-222222222222';
function fixtureTarget(phase = 'run', scopeCount = 1) {
  const dir = tmp();
  const credsPath = path.join(dir, 'creds.json');
  writeFileSync(credsPath, JSON.stringify({ postgresPassword: 'pw', storage: [{ scopeId: SCOPE, accessKeyId: 'ak', secretAccessKey: 'sk' }, ...(scopeCount > 1 ? [{ scopeId: SCOPE2, accessKeyId: 'ak2', secretAccessKey: 'sk2' }] : [])] }), { mode: 0o600 });
  chmodSync(credsPath, 0o600);
  const body = {
    format: T.NATIVE_MANIFEST_FORMAT, sourceSha: SHA, nonce: NONCE, authorizationId: 'auth-1', repoRoot: dir,
    postgres: {
      containerId: 'c'.repeat(64), imageId: `sha256:${'d'.repeat(64)}`, host: '127.0.0.1', port: 55432,
      dbName: `offscreen_lib_${NONCE}`, role: `offscreen_lib_${NONCE}`, systemIdentifier: '7000000000000000001', databaseOid: '16384',
      dataDir: '/var/lib/postgresql/data/pgdata', mountSource: '/mnt/pg', mountDestination: '/var/lib/postgresql/data',
    },
    storage: {
      context: 'kind-test', clusterUid: U(3), namespace: `offscreen-lib-${NONCE}`, namespaceUid: U(4), deploymentName: 'seaweed', deploymentUid: U(5),
      containerName: 'seaweed', imageId: `registry.local/seaweed@sha256:${'e'.repeat(64)}`, serviceName: 'seaweed', serviceUid: U(6),
      podUid: U(7), replicaSetUid: U(8), servicePort: 8333, localPort: 19000,
      retainedVolumes: [{ pvcName: 'data', pvcUid: U(9), pvName: 'pv-data', pvUid: U(1) }], deploymentId: U(2),
      scopes: [{ scopeId: SCOPE, bucket: `lib-${NONCE}-00`, region: 'us-east-1', endpoint: 'http://127.0.0.1:19000', namespaceDigest: 'c'.repeat(64) }, ...(scopeCount > 1 ? [{ scopeId: SCOPE2, bucket: `lib-${NONCE}-01`, region: 'us-east-2', endpoint: 'http://127.0.0.1:19000', namespaceDigest: 'b'.repeat(64) }] : [])],
    },
    credentialsFile: credsPath,
    resource: { postgresMemoryBytes: 2 * 1024 ** 3, postgresDiskBytes: 8 * 1024 ** 3, storageMemoryBytes: 768 * 1024 ** 2, storageDiskBytes: 2 * 1024 ** 3 },
    permissions: { preflight: true, migrate: true, run: true, restart: true },
  };
  const manifest = { ...body, manifestDigest: T.computeManifestDigest(body) };
  return { dir, manifest, credsPath, target: T.authorizeTarget(manifest, phase, { hasJournal: phase === 'resume' }) };
}

const run = (argv) => spawnSync(process.execPath, [RUNNER, ...argv], { encoding: 'utf8', env: { PATH: '' } });

describe('native-runner case/group selection (refused before any subprocess)', () => {
  const m = path.join(tmp(), 'm.json');
  const refusals = [
    ['none', ['--manifest', m, '--phase', 'run'], /selection-missing/],
    ['none resume', ['--manifest', m, '--phase', 'resume'], /selection-missing/],
    ['multiple', ['--manifest', m, '--phase', 'run', '--case', 'a2-historical-asof-filter-cursor', '--group', 'A2'], /selection-multiple/],
    ['repeated', ['--manifest', m, '--phase', 'run', '--group', 'A2', '--group', 'A3'], /repeated --group/],
    ['unknown group', ['--manifest', m, '--phase', 'run', '--group', 'A9'], /selection-unknown/],
    ['unknown case', ['--manifest', m, '--phase', 'run', '--case', 'not-a-case'], /selection-unknown/],
    ['prototype key', ['--manifest', m, '--phase', 'run', '--group', 'constructor'], /selection-unknown/],
    ['preflight with selection', ['--manifest', m, '--phase', 'preflight', '--group', 'A2'], /no case\/group selection/],
    ['stress without journey manifest', ['--manifest', m, '--phase', 'run', '--group', 'stress'], /journey-manifest/],
    ['journey manifest on a non-stress group', ['--manifest', m, '--phase', 'run', '--group', 'A2', '--journey-manifest', m], /stress selection only/],
    ['cleanup stays a usage error', ['--manifest', m, '--phase', 'cleanup', '--group', 'A2'], /phase must be/],
  ];
  for (const [name, argv, re] of refusals) {
    it(name, () => {
      const r = run(argv);
      assert.equal(r.status, 2, r.stderr);
      assert.match(r.stderr, re);
      assert.equal(r.stdout, '');
      assert.ok(!existsSync(`${m}.journal.json`) && !existsSync(`${m}.receipt.json`));
    });
  }

  it('resolves exactly one case, journey or stress; multiple/missing refused', () => {
    assert.throws(() => J.resolveNativeSelection({}), { code: 'selection-missing' });
    assert.throws(() => J.resolveNativeSelection({ case: 'a', group: 'A2' }), { code: 'selection-multiple' });
    assert.throws(() => J.resolveNativeSelection({ case: 'no-such-case' }), { code: 'selection-unknown' });
    assert.equal(J.resolveNativeSelection({ group: 'journey' }).mode, 'journey');
    const stress = J.resolveNativeSelection({ group: 'stress' });
    assert.equal(stress.mode, 'stress');
    assert.ok(stress.cases.length > 0 && stress.cases.every((c) => c.tier === 'plan'));
    const one = J.resolveNativeSelection({ case: 'a2-historical-asof-filter-cursor' });
    assert.deepEqual([one.kind, one.mode, one.cases.length, one.id], ['case', 'cases', 1, 'a2-historical-asof-filter-cursor']);
  });

  it('independent A2-A7 groups are refused with no I/O, unknown groups stay unknown, plan cases need the stress group', () => {
    for (const g of ['A2', 'A3', 'A4', 'A5', 'A6', 'A7']) {
      assert.throws(() => J.resolveNativeSelection({ group: g }), { name: 'NativeSelectionError', code: 'independent-case-target-required' }, g);
    }
    for (const g of ['A9', 'a2', 'constructor', '__proto__', 'toString', '']) {
      assert.throws(() => J.resolveNativeSelection({ group: g }), { code: 'selection-unknown' }, g);
    }
    const plan = J.resolveNativeSelection({ group: 'stress' }).cases[0];
    assert.throws(() => J.resolveNativeSelection({ case: plan.id }), { code: 'stress-group-required' });
  });

  it('stdout/stderr refusal of an independent group leaves no journal, receipt, spawn or file read (exit 2)', () => {
    const dir = tmp();
    const m = path.join(dir, 'absent-manifest.json'); // never created: any manifest read would be a different failure
    for (const g of ['A2', 'A3', 'A4', 'A5', 'A6', 'A7']) {
      const r = spawnSync(process.execPath, [RUNNER, '--manifest', m, '--phase', 'run', '--group', g], { encoding: 'utf8' });
      assert.equal(r.status, 2, `${g}: ${r.stderr}`);
      // J (the compiled journey module) is loaded above, so fixtures are compiled: require the EXACT refusal code.
      assert.match(r.stderr, /independent-case-target-required/, g);
      assert.doesNotMatch(r.stderr, /worker-case-module-absent/, g);
      assert.ok(!existsSync(`${m}.journal.json`) && !existsSync(`${m}.receipt.json`), g);
    }
  });

  it('forged direct runNativeSelection with several cases or a group kind is refused before any host use', async () => {
    const cases = J.resolveNativeSelection({ group: 'stress' }).cases;
    const hostThrows = new Proxy({}, { get() { throw new Error('host-touched'); } });
    const bad = [
      { kind: 'group', id: 'A2', mode: 'cases', cases: [cases[0], cases[1]] },
      { kind: 'case', id: 'x', mode: 'cases', cases: [cases[0], cases[1]] },
      { kind: 'group', id: 'A2', mode: 'cases', cases: [cases[0]] },
      { kind: 'case', id: 'x', mode: 'cases', cases: [] },
    ];
    for (const selection of bad) {
      await assert.rejects(J.runNativeSelection(selection, { host: hostThrows, sourceSha: SHA, now: () => 1 }), { code: 'independent-case-target-required' });
    }
  });
});

describe('unimplemented seeds surface as HOLD, never PASS', () => {
  const hostOf = (target, originCounts) => J.createNativeJourneyHost({
    target, database: {}, actor: U(1), executor: { executorId: U(2), deadlineEpochMs: 0, stoppedExecutors: [] },
    namespaces: { original: [], swapped: [] }, originCounts, selectionId: 'sel-1',
    openSql: async () => ({ query: async () => ({ rows: [] }), close: async () => {} }),
  });

  it('a case with an unimplemented seed => HOLD with that reason even if counts are readable', async () => {
    const { target } = fixtureTarget();
    const host = hostOf(target, async () => ({}));
    // seedHistory (R12-05), R12-06 mutation seeds and R12-07 A5 adoption stages are implemented;
    // the A6 capacity stage is wired (R12-08c); worst-shape/over-cap/per-op members (R12-08d) are still pending.
    const sel = J.resolveNativeSelection({ case: 'a6-worst-shape-row-measurement' });
    const receipt = await J.runNativeSelection(sel, { host, sourceSha: SHA, now: () => 1 });
    assert.equal(receipt.status, 'HOLD');
    const [c] = receipt.cases;
    assert.equal(c.status, 'HOLD');
    assert.equal(c.reason, 'missing-family-receipt:a6-worst-shape-opening', 'aggregate obligation with no prior receipts is HOLD, never PASS');
    assert.equal(c.sourceSha, SHA);
    assert.equal(c.targetIds.nonce, NONCE);
  });

  it('a missing origin probe is HOLD for each single case, never PASS', async () => {
    const { target } = fixtureTarget();
    const probe = async () => { throw new J.JourneySeedError('origin-probe-unimplemented'); };
    for (const id of ['a2-historical-asof-filter-cursor', 'a3-opening-reserve-before-origin', 'a4-create-scratch-after-io-discard', A5ID, 'a6-max-group-accounting']) {
      const receipt = await J.runNativeSelection(J.resolveNativeSelection({ case: id }), { host: hostOf(target, probe), sourceSha: SHA, now: () => 1 });
      assert.notEqual(receipt.status, 'PASS', id);
      assert.equal(receipt.cases.length, 1, id);
      assert.notEqual(receipt.cases[0].status, 'PASS', id);
    }
    const one = await J.runNativeSelection(J.resolveNativeSelection({ case: 'a2-historical-asof-filter-cursor' }), { host: hostOf(target, probe), sourceSha: SHA, now: () => 1 });
    assert.match(one.cases[0].reason, /^hold:/);
  });

  it('worker for a case group sends one selection receipt; journey worker holds without executors', async () => {
    const { target } = fixtureTarget();
    const sent = [];
    await J.runNativeWorker({
      phase: 'run', selection: J.resolveNativeSelection({ case: 'a6-worst-shape-row-measurement' }), sourceSha: SHA, now: () => 1,
      send: (m) => sent.push(m), host: hostOf(target, async () => ({})),
    });
    assert.deepEqual(sent.map((m) => m.type), ['selection-receipt']);
    assert.equal(sent[0].receipt.status, 'HOLD');
    const jsent = [];
    await J.runNativeWorker({
      phase: 'run', selection: J.resolveNativeSelection({ group: 'journey' }), sourceSha: SHA, now: () => 1,
      send: (m) => jsent.push(m), host: hostOf(target, async () => ({})),
    });
    const seg = jsent[0];
    assert.equal(seg.segment, 'pre-restart');
    assert.equal(seg.restartRequired, false);
    assert.equal(seg.steps[0].status, 'HOLD');
    // Step 1 is wired (R12-10a); the empty owned scope pool makes the real executor HOLD on the seed refusal, not PASS.
    assert.match(seg.steps[0].reason, /^hold:seed:/);
    assert.ok(seg.steps.slice(1).every((s) => s.status === 'SKIPPED'));
    const all = J.assembleJourney(seg.steps, { sourceSha: SHA, targetIds: {}, nowMs: 0 });
    assert.equal(all.status, 'NOT PASS');
    assert.equal(all.steps.length, J.JOURNEY_STEPS.length);
    assert.equal(all.steps.find((s) => s.stepId === 'restart').reason, 'not-run');
  });
});

// ------------------------------------------------------------------ supervisor flow with fake deps

function fakeDeps(log, over = {}) {
  const manifestPodUid = U(7);
  return {
    now: () => log.length,
    newId: (() => { let n = 0; return () => U((n += 1) % 9 + 1); })(),
    preflight: async (expect) => { log.push(`preflight:${expect.mode}`); return { pod: { podUid: expect.mode === 'restarted' ? U(6) : manifestPodUid } }; },
    migrate: async () => { log.push('migrate'); },
    startForward: async () => { log.push('forward-start'); return { stop: () => { log.push('forward-stop'); return { exited: true }; } }; },
    restart: async (labelPhase) => { log.push(`restart:${labelPhase}`); return { commands: ['kubectl patch', 'kubectl rollout status'], patched: true }; },
    runWorker: async (workerPhase) => {
      log.push(`worker:${workerPhase}`);
      const given = over.messages?.[workerPhase] ?? [];
      const messages = given.some((m) => m.type === 'worker-close') ? given : [...given, { type: 'worker-close', outcome: { ok: true } }];
      return { result: { ok: true, exited: true, exitCode: 0, signal: null, reason: 'exit', uncertainRemote: false }, messages };
    },
    ...over.deps,
  };
}
const stepReceipt = (stepId, status, t) => ({ stepId, status, reason: 'x', sourceSha: SHA, targetIds: {}, commands: [], startedAtMs: 0, endedAtMs: 0, sqlCounts: {}, originCounts: {}, negativeResults: {}, resourceObservations: {}, ...t });

describe('executeSelection ordering (fake deps)', () => {
  const ids = (from, to) => J.JOURNEY_STEPS.slice(from, to).map((d) => stepReceipt(d.id, 'PASS'));
  const restartAt = J.JOURNEY_STEPS.findIndex((d) => d.id === 'restart');

  async function drive(selection, phase, messages, extra = {}) {
    const { dir, target } = fixtureTarget(phase);
    const log = [];
    const out = await R.executeSelection({
      t: T, j: J, target, selection, phase, journal: extra.journal ?? null,
      journalPath: path.join(dir, 'm.json.journal.json'), receiptPath: path.join(dir, 'm.json.receipt.json'),
      deps: fakeDeps(log, { messages }), prior: extra.prior,
    });
    return { out, log, dir };
  }

  it('journey: preflight -> migrate -> forward -> worker -> stop -> restart -> restarted preflight -> new forward -> second worker', async () => {
    const pre = ids(0, restartAt);
    const post = ids(restartAt + 1, J.JOURNEY_STEPS.length);
    const { out, log, dir } = await drive(J.resolveNativeSelection({ group: 'journey' }), 'run', {
      run: [{ type: 'journey-segment', segment: 'pre-restart', steps: pre, restartRequired: true }],
      resume: [{ type: 'journey-segment', segment: 'post-restart', steps: post, restartRequired: false }],
    });
    assert.deepEqual(log, [
      'preflight:manifest', 'migrate', 'forward-start', 'worker:run', 'forward-stop',
      'restart:run', 'preflight:restarted', 'forward-start', 'worker:resume', 'forward-stop',
    ]);
    assert.equal(out.output.status, 'PASS');
    assert.equal(out.exitCode, 0);
    const journal = T.parseJournalJson(readFileSync(path.join(dir, 'm.json.journal.json'), 'utf8'));
    assert.equal(journal.pendingRestart, false);
    assert.equal(journal.executors.length, 2);
    assert.equal(JSON.parse(readFileSync(path.join(dir, 'm.json.receipt.json'), 'utf8')).journey.status, 'PASS');
  });

  it('journey with a held pre-restart step never restarts; post/restart steps are HOLD and the exit is nonzero', async () => {
    const pre = [stepReceipt(J.JOURNEY_STEPS[0].id, 'HOLD', { reason: 'no-executor' })];
    const { out, log } = await drive(J.resolveNativeSelection({ group: 'journey' }), 'run', {
      run: [{ type: 'journey-segment', segment: 'pre-restart', steps: pre, restartRequired: false }],
    });
    assert.ok(!log.some((l) => l.startsWith('restart') || l === 'worker:resume'), log.join(','));
    assert.equal(out.output.status, 'HOLD');
    assert.notEqual(out.exitCode, 0);
    assert.equal(out.output.journey.status, 'NOT PASS');
  });

  it('a missing worker receipt is HOLD, never PASS; held single case exits nonzero', async () => {
    const sel = J.resolveNativeSelection({ case: 'a2-historical-asof-filter-cursor' });
    const none = await drive(sel, 'run', {});
    assert.equal(none.out.output.status, 'HOLD');
    assert.equal(none.out.exitCode, 15);
    const held = await drive(sel, 'run', { run: [{ type: 'selection-receipt', receipt: { selection: { kind: 'case', id: 'a2-historical-asof-filter-cursor' }, status: 'HOLD', cases: [] } }] });
    assert.equal(held.out.exitCode, 15);
    const pass = await drive(sel, 'run', { run: [{ type: 'selection-receipt', receipt: { selection: { kind: 'case', id: 'a2-historical-asof-filter-cursor' }, status: 'PASS', cases: [] } }] });
    assert.equal(pass.out.exitCode, 0, 'exit mapping only; PASS is the case registry verdict');
    assert.deepEqual(none.log, ['preflight:manifest', 'migrate', 'forward-start', 'worker:run', 'forward-stop']);
  });

  it('exit codes: PASS 0, HOLD nonzero, FAIL nonzero and distinct', () => {
    assert.deepEqual([R.exitCodeForStatus('PASS'), R.exitCodeForStatus('HOLD'), R.exitCodeForStatus('FAIL')], [0, 15, 16]);
  });
});

describe('orchestrateRestart (fake kubectl)', () => {
  it('patches with UID and resourceVersion tests before rollout status; the annotation key is added, others kept', () => {
    const { manifest } = fixtureTarget();
    const st = manifest.storage;
    const dep = {
      metadata: { uid: st.deploymentUid, name: st.deploymentName, namespace: st.namespace, resourceVersion: '41', labels: { [T.PROOF_LABEL_KEY]: NONCE } },
      spec: { template: { metadata: { labels: { app: 'x' }, annotations: { keep: 'me' } }, spec: { containers: [{ name: st.containerName, resources: { limits: { memory: '768Mi' } } }], volumes: [{ persistentVolumeClaim: { claimName: 'data' } }] } } },
    };
    const calls = [];
    const exec = (command, argv) => { calls.push([command, [...argv]]); return { status: 0, stdout: argv.includes('get') ? JSON.stringify(dep) : '', stderr: '' }; };
    let r;
    try { r = R.orchestrateRestart(T, manifest, exec, 'run'); } catch (error) {
      // verifyKubeDeployment is the owner of deployment identity checks; a synthetic shape it rejects
      // proves nothing about ordering, so report it rather than weaken the order assertions.
      assert.fail(`synthetic deployment rejected: ${error.code}: ${error.message}`);
    }
    const kinds = calls.map(([, a]) => (a.includes('patch') ? 'patch' : a.includes('rollout') ? 'rollout' : 'get'));
    assert.deepEqual(kinds, ['get', 'patch', 'rollout']);
    const patch = JSON.parse(calls[1][1][calls[1][1].indexOf('-p') + 1]);
    assert.deepEqual(patch.slice(0, 2), [
      { op: 'test', path: '/metadata/uid', value: st.deploymentUid },
      { op: 'test', path: '/metadata/resourceVersion', value: '41' },
    ]);
    assert.deepEqual(patch[2].value, { keep: 'me', 'offscreen.library-proof/restart': `${NONCE}-run` });
    assert.ok(calls[1][1].includes('--type=json'));
    assert.equal(r.patched, true);
    assert.equal(r.commands.length, 3);
    assert.ok(calls.every(([c]) => c === 'kubectl'));
  });

  it('resume with the nonce annotation already present skips only the patch', () => {
    const { manifest } = fixtureTarget();
    const st = manifest.storage;
    const dep = {
      metadata: { uid: st.deploymentUid, name: st.deploymentName, namespace: st.namespace, resourceVersion: '42', labels: { [T.PROOF_LABEL_KEY]: NONCE } },
      spec: { template: { metadata: { labels: { app: 'x' }, annotations: { 'offscreen.library-proof/restart': `${NONCE}-run` } }, spec: { containers: [{ name: st.containerName, resources: { limits: { memory: '768Mi' } } }], volumes: [{ persistentVolumeClaim: { claimName: 'data' } }] } } },
    };
    const calls = [];
    const exec = (command, argv) => { calls.push([...argv]); return { status: 0, stdout: argv.includes('get') ? JSON.stringify(dep) : '', stderr: '' }; };
    const r = R.orchestrateRestart(T, manifest, exec, 'resume');
    assert.equal(r.patched, false);
    assert.ok(!calls.some((a) => a.includes('patch')));
    assert.ok(calls.some((a) => a.includes('rollout')));
  });

  it('a failing kubectl step aborts (no rollout after a failed patch)', () => {
    const { manifest } = fixtureTarget();
    const st = manifest.storage;
    const dep = {
      metadata: { uid: st.deploymentUid, name: st.deploymentName, namespace: st.namespace, resourceVersion: '43', labels: { [T.PROOF_LABEL_KEY]: NONCE } },
      spec: { template: { metadata: { labels: { app: 'x' } }, spec: { containers: [{ name: st.containerName, resources: { limits: { memory: '768Mi' } } }], volumes: [{ persistentVolumeClaim: { claimName: 'data' } }] } } },
    };
    const calls = [];
    const exec = (command, argv) => { calls.push([...argv]); return argv.includes('patch') ? { status: 1, stdout: '', stderr: 'conflict' } : { status: 0, stdout: JSON.stringify(dep), stderr: '' }; };
    assert.throws(() => R.orchestrateRestart(T, manifest, exec, 'run'), { code: 'exec-failed' });
    assert.ok(!calls.some((a) => a.includes('rollout')));
  });
});


// ------------------------------------------------------------------ R12-02 part 2: host wiring (fake owned SQL/runner)

const S = await import('../test-dist/fixtures/schema.js');
const P = await import('../test-dist/fixtures/native-policy.js');
const O = await import('../test-dist/fixtures/native-observations.js');
const MODS = { t: T, j: J, schema: S, policy: P, obs: O };
const EXECUTOR = U(2);
const identityRow = (m) => [m.postgres.dbName, m.postgres.role, T.POSTGRES_SERVER_VERSION_NUM, 'UTF8', m.postgres.dataDir, m.postgres.systemIdentifier, m.postgres.databaseOid];

/** Fake owned SQL session: answers the catalog/allocation probes from a state object, records every statement. */
function fakeSql(log, o = {}) {
  const state = { present: [...(o.present ?? [])], library: o.library ?? ['library_release', 'library_root'], libraryRows: o.libraryRows ?? [], alloc: o.alloc ?? null };
  const sql = {
    state,
    async query(text) {
      log.push(text.replace(/\s+/g, ' ').slice(0, 70));
      if (o.failOn && o.failOn.test(text)) throw Object.assign(new Error('boom'), { code: '42P07' });
      if (/FROM pg_class/.test(text) && /fixture\\_%/.test(text)) return { rows: state.present.map((name) => ({ name })), rowCount: state.present.length };
      if (/FROM pg_class/.test(text) && /library\\_%/.test(text)) return { rows: state.library.map((name) => ({ name })), rowCount: state.library.length };
      const ex = /EXISTS \(SELECT 1 FROM "([a-z_]+)"\)/.exec(text);
      if (ex) return { rows: [{ present: state.libraryRows.includes(ex[1]) }], rowCount: 1 };
      if (/FROM fixture_allocation/.test(text)) return { rows: state.alloc ? [state.alloc] : [], rowCount: state.alloc ? 1 : 0 };
      if (/^\s*INSERT INTO fixture_allocation/.test(text)) {
        state.alloc = o.initialAlloc ?? { id: 1, max_bytes: S.FIXTURE_MAX_BYTES.toString(), used_bytes: '4096', owner_reserved_count: 0, opening_reserved_count: 0, reference_reserved_count: 0, operation_reserved_count: 0, campaign_reserved_count: 0 };
        state.present = S.fixtureSchemaCreateStatements().map((x) => /CREATE TABLE IF NOT EXISTS ([a-z_]+)/.exec(x)?.[1]).filter(Boolean);
      }
      return { rows: [], rowCount: 1 };
    },
    close: async () => { log.push('sql-close'); },
  };
  return sql;
}
const mutating = (log) => log.filter((x) => /^(BEGIN|COMMIT|ROLLBACK|CREATE|INSERT|SET LOCAL)/.test(x));
const deadlineFor = (ms = 60_000) => R.createMonotonicDeadline(ms);
const boot = (sql, over = {}) => R.bootstrapFixtureSchema({ mode: 'cases', phase: 'run', openSql: async () => sql, schema: S, policy: P, deadline: deadlineFor(), ...over });
const FRESH_ALLOC = { id: 1, max_bytes: '67108864', used_bytes: '4096', owner_reserved_count: 0, opening_reserved_count: 0, reference_reserved_count: 0, operation_reserved_count: 0, campaign_reserved_count: 0 };

describe('fixture schema bootstrap (fake owned SQL)', () => {
  it('fresh run: one transaction with the full policy, setupFixtureSchema DDL, verified singleton (4096 / schema max), then COMMIT', async () => {
    const log = [];
    const sql = fakeSql(log);
    const r = await boot(sql);
    assert.deepEqual(r, { action: 'initialized', usedBytes: '4096', maxBytes: '67108864' });
    const m = mutating(log);
    assert.equal(m[0], 'BEGIN ISOLATION LEVEL READ COMMITTED READ WRITE');
    assert.deepEqual(m.slice(1, 4), ['SET LOCAL statement_timeout = 10000', 'SET LOCAL lock_timeout = 1000', 'SET LOCAL idle_in_transaction_session_timeout = 15000']);
    assert.ok(m.filter((x) => x.startsWith('CREATE')).length >= 11);
    assert.ok(m.some((x) => x.startsWith('INSERT INTO fixture_allocation')));
    assert.equal(m.at(-1), 'COMMIT');
    assert.ok(!m.includes('ROLLBACK'));
    assert.equal(log.at(-1), 'sql-close');
    // every probe precedes the BEGIN: nothing was initialized before the preexisting checks
    assert.ok(log.indexOf('BEGIN ISOLATION LEVEL READ COMMITTED READ WRITE') > log.findIndex((x) => x.includes('EXISTS')));
  });

  it('the policy helper carries every TransactionPolicy field (retry other than none and bad bounds refuse)', () => {
    const pol = P.nativeSchemaSetupPolicy();
    assert.deepEqual([pol.workload, pol.isolation, pol.readOnly, pol.retry], ['worker', 'read committed', false, 'none']);
    assert.throws(() => P.policyTransactionSql({ ...pol, retry: 'safe' }), /invalid-policy-retry/);
    assert.throws(() => P.policyTransactionSql({ ...pol, lockTimeoutMs: 0 }), /invalid-policy-lock/);
  });

  for (const [name, o, code] of [
    ['preexisting allocation', { present: ['fixture_allocation', 'fixture_owner'], alloc: FRESH_ALLOC }, 'fixture-schema-preexisting'],
    ['partial fixture relation', { present: ['fixture_owner'] }, 'fixture-schema-partial'],
    ['retained Library state', { libraryRows: ['library_root'] }, 'library-state-preexisting'],
    ['no migrated Library relation', { library: [] }, 'migrations-absent'],
  ]) {
    it(`fresh run rejects ${name} and issues no BEGIN/DDL/INSERT (no adoption)`, async () => {
      const log = [];
      await assert.rejects(() => boot(fakeSql(log, o)), { code });
      assert.deepEqual(mutating(log), []);
      assert.equal(log.at(-1), 'sql-close');
    });
  }

  it('setup failure rolls back, never commits, and surfaces a bounded code (no SQL text, no secret)', async () => {
    const log = [];
    await assert.rejects(() => boot(fakeSql(log, { failOn: /^\s*CREATE TABLE IF NOT EXISTS fixture_intent/ })), (e) => e.code === 'fixture-setup-failed' && !/CREATE|pw|sk/.test(e.message));
    const m = mutating(log);
    assert.equal(m.at(-1), 'ROLLBACK');
    assert.ok(!m.includes('COMMIT'));
  });

  it('a wrong initial singleton (used != 4096) rolls back before commit', async () => {
    const log = [];
    await assert.rejects(() => boot(fakeSql(log, { initialAlloc: { ...FRESH_ALLOC, used_bytes: '0' } })), { code: 'fixture-allocation-initial-mismatch' });
    assert.ok(!mutating(log).includes('COMMIT'));
    assert.equal(mutating(log).at(-1), 'ROLLBACK');
  });

  it('a failed ROLLBACK is its own failure code, not a silent pass', async () => {
    const log = [];
    const sql = fakeSql(log, { failOn: /^(CREATE TABLE IF NOT EXISTS fixture_owner|ROLLBACK)/ });
    await assert.rejects(() => boot(sql), { code: 'fixture-setup-rollback-failed' });
  });

  it('resume verifies the exact existing singleton and never initializes', async () => {
    const tables = S.fixtureSchemaCreateStatements().map((x) => /CREATE TABLE IF NOT EXISTS ([a-z_]+)/.exec(x)?.[1]).filter(Boolean);
    const log = [];
    const r = await boot(fakeSql(log, { present: tables, alloc: { ...FRESH_ALLOC, used_bytes: '8192' } }), { phase: 'resume' });
    assert.deepEqual([r.action, r.usedBytes], ['verified', '8192']);
    assert.deepEqual(mutating(log), []);
    for (const [bad, code] of [
      [{ present: tables.slice(1), alloc: FRESH_ALLOC }, 'fixture-schema-incomplete'],
      [{ present: tables, alloc: null }, 'fixture-allocation-not-singleton'],
      [{ present: tables, alloc: { ...FRESH_ALLOC, max_bytes: '1' } }, 'fixture-allocation-max-mismatch'],
      [{ present: tables, alloc: { ...FRESH_ALLOC, used_bytes: '100' } }, 'fixture-allocation-used-invalid'],
      [{ present: [], alloc: null }, 'fixture-schema-incomplete'],
    ]) {
      const l = [];
      await assert.rejects(() => boot(fakeSql(l, bad), { phase: 'resume' }), { code });
      assert.deepEqual(mutating(l), []);
    }
  });

  it('stress opens no SQL session and initializes nothing', async () => {
    let opened = 0;
    const r = await boot(fakeSql([]), { mode: 'stress', openSql: async () => { opened += 1; throw new Error('opened'); } });
    assert.equal(r.action, 'none');
    assert.equal(opened, 0);
  });

  it('an exhausted deadline stops before BEGIN', async () => {
    const log = [];
    const gone = R.createMonotonicDeadline(0);
    await assert.rejects(() => boot(fakeSql(log), { deadline: gone }), { code: 'deadline-expired' });
    assert.deepEqual(mutating(log), []);
  });
});

describe('namespace mapping (original / swapped, credential redaction)', () => {
  it('original mapping is the manifest scope + its own credential; credentials are not mutated', () => {
    const { manifest, target } = fixtureTarget('run', 2);
    const before = JSON.stringify(target.credentials);
    const original = R.buildOriginalNamespaces(manifest, target.credentials);
    assert.deepEqual(original.map((n) => [n.scopeId, n.bucket, n.region, n.credentials.accessKeyId]), [[SCOPE, `lib-${NONCE}-00`, 'us-east-1', 'ak'], [SCOPE2, `lib-${NONCE}-01`, 'us-east-2', 'ak2']]);
    assert.ok(original.every((n) => !('scopeId' in n.credentials) && n.deploymentId === manifest.storage.deploymentId));
    assert.equal(JSON.stringify(target.credentials), before);
  });

  it('swapped exchanges the complete descriptor+credential set, retains scopeIds, leaves originals unmutated', () => {
    const { manifest, target } = fixtureTarget('run', 2);
    const original = R.buildOriginalNamespaces(manifest, target.credentials);
    const snapshot = JSON.stringify(original);
    const sw = R.buildSwappedNamespaces(original);
    assert.equal(JSON.stringify(original), snapshot);
    const [a, b] = original;
    assert.deepEqual(sw[0], { scopeId: a.scopeId, deploymentId: b.deploymentId, endpoint: b.endpoint, region: b.region, bucket: b.bucket, credentials: { ...b.credentials } });
    assert.deepEqual(sw[1], { scopeId: b.scopeId, deploymentId: a.deploymentId, endpoint: a.endpoint, region: a.region, bucket: a.bucket, credentials: { ...a.credentials } });
    // never bucket-only rotation: bucket, region and credential all moved together
    assert.notEqual(sw[0].credentials.accessKeyId, a.credentials.accessKeyId);
    assert.equal(sw[0].credentials.accessKeyId, 'ak2');
    assert.equal(sw[0].region, 'us-east-2');
    assert.throws(() => { a.bucket = 'x'; }, TypeError);
  });

  it('fewer than two owned scopes refuse to construct swapped; indistinguishable scopes refuse', () => {
    const { manifest, target } = fixtureTarget('run', 1);
    const original = R.buildOriginalNamespaces(manifest, target.credentials);
    assert.throws(() => R.buildSwappedNamespaces(original), { code: 'swap-requires-two-owned-scopes' });
    assert.throws(() => R.buildSwappedNamespaces([]), { code: 'swap-requires-two-owned-scopes' });
    assert.throws(() => R.buildSwappedNamespaces([original[0], { ...original[0], scopeId: SCOPE2 }]), { code: 'swap-descriptors-indistinguishable' });
  });

  it('a scope without its credential refuses (no unowned or guessed credential)', () => {
    const { manifest, target } = fixtureTarget('run', 2);
    assert.throws(() => R.buildOriginalNamespaces(manifest, { ...target.credentials, storage: target.credentials.storage.slice(0, 1) }), { code: 'scope-credential-missing' });
  });

  it('receipt description carries no credential value', () => {
    const { manifest, target } = fixtureTarget('run', 2);
    const original = R.buildOriginalNamespaces(manifest, target.credentials);
    const text = JSON.stringify([R.describeNamespacesForReceipt(original), R.describeNamespacesForReceipt(R.buildSwappedNamespaces(original))]);
    for (const secret of ['ak', 'sk', 'ak2', 'sk2', 'accessKeyId', 'secretAccessKey']) assert.ok(!text.includes(`"${secret}"`) && !text.includes(`:"${secret}`), secret);
    assert.ok(text.includes('[redacted]'));
  });
});

describe('worker deadline (remaining allowance, never renewed)', () => {
  const ENV = 'OFFSCREEN_LIBRARY_NATIVE_DEADLINE_EPOCH_MS';
  it('supervisor deadline is an integer from the remaining allowance, not a fresh 45 minutes', () => {
    let t0 = 0;
    const run = R.createMonotonicDeadline(60_000, () => t0);
    t0 = 59_999.4;
    const epoch = R.supervisorDeadlineEpochMs(run, 1_000_000);
    assert.ok(Number.isSafeInteger(epoch));
    assert.ok(epoch <= 1_000_001 && epoch >= 1_000_000);
  });

  it('worker clips to what is left; a later phase gets less, not a renewal', () => {
    const calls = [];
    const mk = (ms) => { calls.push(ms); return R.createMonotonicDeadline(ms); };
    const env = { [ENV]: '1060000' };
    const first = R.workerRunDeadline(env, 1_000_000, 45 * 60_000, mk);
    const second = R.workerRunDeadline(env, 1_050_000, 45 * 60_000, mk);
    assert.deepEqual(calls, [60_000, 10_000]);
    assert.equal(first.deadlineEpochMs, 1_060_000);
    assert.equal(second.deadlineEpochMs, 1_060_000);
  });

  for (const [name, env, now, code] of [
    ['missing', {}, 1, 'deadline-missing'],
    ['non-integer', { [ENV]: '1.5e6' }, 1, 'deadline-missing'],
    ['expired', { [ENV]: '100' }, 100, 'deadline-expired'],
    ['beyond one run allowance', { [ENV]: String(10 + 45 * 60_000 + 1) }, 10, 'deadline-exceeds-allowance'],
  ]) {
    it(`refuses ${name}`, () => assert.throws(() => R.workerRunDeadline(env, now, 45 * 60_000), { code }));
  }
});

describe('closeWorkerHost (services before database; incomplete shutdown is a failure)', () => {
  const composedOf = (log, id, over = {}) => ({ service: { close: async () => { log.push(`service-${id}`); if (over.fail) throw new Error('x'); if (over.hang) await new Promise(() => {}); } } });
  const ledgerOf = (items) => ({ retained: () => items.map((composed, i) => ({ compositionId: `comp-${i + 1}`, composed })) });
  const database = (log) => ({ close: async () => { log.push('database'); } });

  it('awaits every retained service close, in order, before the database close', async () => {
    const log = [];
    const slow = { service: { close: () => new Promise((resolve) => setTimeout(() => { log.push('service-slow'); resolve(); }, 20)) } };
    const out = await R.closeWorkerHost({ ledger: ledgerOf([slow, composedOf(log, 2)]), database: database(log) });
    assert.equal(out.ok, true);
    assert.deepEqual(log.at(-1), 'database');
    assert.deepEqual(new Set(log.slice(0, 2)), new Set(['service-slow', 'service-2']));
    assert.deepEqual(out.services.map((x) => x.status), ['closed', 'closed']);
    assert.equal(out.database.status, 'closed');
  });

  it('a failed service still lets the others finish and the database close, but the outcome is not ok', async () => {
    const log = [];
    const out = await R.closeWorkerHost({ ledger: ledgerOf([composedOf(log, 1, { fail: true }), composedOf(log, 2)]), database: database(log) });
    assert.equal(out.ok, false);
    assert.deepEqual(out.services.map((x) => x.status), ['failed', 'closed']);
    assert.equal(log.at(-1), 'database');
  });

  it('a retained composition without a closable service (or never retained) is incomplete', async () => {
    const log = [];
    const out = await R.closeWorkerHost({ ledger: ledgerOf([undefined, { service: {} }]), database: database(log) });
    assert.equal(out.ok, false);
    assert.deepEqual(out.services.map((x) => x.status), ['missing-close', 'missing-close']);
  });

  it('a hung service times out, the database is NOT closed under it, and the result is not ok', async () => {
    const log = [];
    const out = await R.closeWorkerHost({ ledger: ledgerOf([composedOf(log, 1, { hang: true })]), database: database(log), closeMs: 30 });
    assert.equal(out.ok, false);
    assert.equal(out.services[0].status, 'timeout');
    assert.equal(out.database.status, 'not-attempted');
    assert.ok(!log.includes('database'));
  });

  it('a failing database close is recorded as failure', async () => {
    const out = await R.closeWorkerHost({ ledger: ledgerOf([]), database: { close: async () => { throw new Error('db'); } } });
    assert.equal(out.ok, false);
    assert.equal(out.database.status, 'failed');
  });
});

const ISO = (n) => new Date(Date.UTC(2026, 0, 1, 0, 0, n)).toISOString();
/** A structurally valid journal phase (supervisor-written shape); `over` overrides single fields. */
const ph = (over = {}, sel = { kind: 'case', id: 'a2-historical-asof-filter-cursor' }, n = 1) => ({
  phaseId: `phase-${n}`, phase: 'run', executorId: U(5), selection: { kind: sel.kind, id: sel.id }, startedAt: ISO(n), ...over,
});
describe('assembleWorkerHost (ordering and refusal; fake effects)', () => {
  function setup({ phase = 'run', scopes = 1, selection = { case: 'a2-historical-asof-filter-cursor' }, journalOver = {}, receiptSel, sqlOver = {} } = {}) {
    const { manifest, target } = fixtureTarget(phase, scopes);
    const sel = J.resolveNativeSelection(selection);
    const log = [];
    const journal = { ...T.newJournal(manifest), phases: [ph({ phase, executorId: EXECUTOR }, sel)], ...journalOver };
    const receipt = { selection: receiptSel ?? { kind: sel.kind, id: sel.id } };
    const tables = S.fixtureSchemaCreateStatements().map((x) => /CREATE TABLE IF NOT EXISTS ([a-z_]+)/.exec(x)?.[1]).filter(Boolean);
    const sqls = [];
    const input = (over = {}) => ({
      mods: MODS, parsed: { phase, manifest: '/m.json' }, selection: sel, manifest, journal, receipt,
      env: { OFFSCREEN_LIBRARY_NATIVE_EXECUTOR_ID: EXECUTOR, OFFSCREEN_LIBRARY_NATIVE_DEADLINE_EPOCH_MS: String(Date.now() + 120_000), ...(over.env ?? {}) },
      d: {
        log: (x) => log.push(x), nowEpochMs: () => Date.now(),
        openSql: async () => { const s = fakeSql(log, phase === 'resume' ? { present: tables, alloc: FRESH_ALLOC, ...sqlOver } : sqlOver); sqls.push(s); return s; },
        pgIdentity: async () => { log.push('pg-identity'); return identityRow(manifest); },
        journeyManifestDigest: () => 'j'.repeat(64),
        freeDiskBytes: () => async () => 1,
        createDatabase: () => { log.push('create-database'); return { db: {}, withClient() {}, checkConnection() {}, telemetrySnapshot() {}, close: async () => { log.push('database-close'); }, transaction: () => { throw new Error('no tx'); } }; },
        ...(over.d ?? {}),
      },
    });
    return { log, input, sel, manifest, sqls };
  }

  it('order: authorized -> current identity -> fresh schema (BEGIN..COMMIT) -> database -> host; the origin ledger is wired (no stub)', async () => {
    const { log, input } = setup();
    const ctx = await R.assembleWorkerHost(input());
    const at = (x) => log.findIndex((l) => l === x || l.startsWith(x));
    assert.ok(at('authorized') < at('pg-identity'));
    assert.ok(at('pg-identity') < at('BEGIN'));
    assert.ok(at('BEGIN') < at('COMMIT'));
    assert.ok(at('COMMIT') < at('create-database'));
    assert.ok(at('create-database') < at('host'));
    assert.equal(ctx.bootstrap.action, 'initialized');
    assert.ok(Number.isSafeInteger(ctx.deadlineEpochMs));
    // origin counts are the real ledger: zero-initialized scopes, then a real observer event is counted
    assert.deepEqual(await ctx.host.originCounts(), { [SCOPE]: { get: 0, head: 0, put: 0, other: 0 } });
    const composed = ctx.host.compose({ barrier: null, variant: 'original' });
    composed.observeOrigin({ scopeId: SCOPE, sequence: 1, event: 'send-start', method: 'PUT' });
    assert.equal((await ctx.host.originCounts())[SCOPE].put, 1);
    // one retained service closes before the database
    const closed = await ctx.close();
    assert.equal(closed.ok, true);
    assert.equal(closed.services.length, 1);
    assert.equal(log.at(-1), 'database-close');
    assert.ok(!JSON.stringify(ctx.namespaces).includes('"sk"') && !JSON.stringify(ctx.namespaces).includes('"ak"'));
  });

  it('budget identity is the selection id: same across workers of one selection, different for another selection', async () => {
    const a = setup(); const b = setup();
    const c = setup({ selection: { case: 'a3-opening-reserve-before-origin' } });
    const idOf = async (x) => (await R.assembleWorkerHost(x.input())).host.seedLifecycle.budgetIdOf('whatever-case');
    const first = await idOf(a); const second = await idOf(b);
    assert.equal(first, second);
    assert.equal(first, J.seedUuid(a.manifest.nonce, a.sel.id, 'budget'));
    assert.notEqual(await idOf(c), first);
  });

  it('single owned scope: original works, swapped composition is refused, nothing is mutated', async () => {
    const { input } = setup({ scopes: 1 });
    const ctx = await R.assembleWorkerHost(input());
    assert.throws(() => ctx.host.compose({ barrier: null, variant: 'swapped' }), { code: 'swapped-namespace-unavailable' });
    assert.equal(ctx.namespaces.swapped.length, 0);
  });

  it('two owned scopes: swapped composition is available', async () => {
    const { input } = setup({ scopes: 2 });
    const ctx = await R.assembleWorkerHost(input());
    ctx.host.compose({ barrier: null, variant: 'swapped' });
    assert.equal(ctx.namespaces.swapped.length, 2);
    assert.equal(ctx.namespaces.swapped[0].scopeId, SCOPE);
    assert.equal(ctx.namespaces.swapped[0].bucket, `lib-${NONCE}-01`);
    await ctx.close();
  });

  it('resume verifies only: no BEGIN/DDL/INSERT', async () => {
    const { log, input } = setup({ phase: 'resume', selection: { group: 'journey' } });
    const ctx = await R.assembleWorkerHost(input());
    assert.equal(ctx.bootstrap.action, 'verified');
    assert.deepEqual(mutating(log), []);
  });

  it('stress: no identity probe, no SQL session at assembly, no database, no schema, no service', async () => {
    const { log, input } = setup({ selection: { group: 'stress' } });
    const ctx = await R.assembleWorkerHost(input());
    assert.ok(ctx.planHost && !ctx.host);
    assert.ok(!log.includes('pg-identity') && !log.includes('create-database'));
    assert.deepEqual(mutating(log), []);
    assert.equal((await ctx.close()).ok, true);
  });

  for (const [name, over, code] of [
    ['journal for another manifest', { journalOver: { manifestDigest: 'f'.repeat(64) } }, 'journal-mismatch'],
    ['journal holder unknown', { journalOver: { holderUnknown: true } }, 'holder-unknown'],
    ['no open journal phase', { journalOver: { phases: [] } }, 'journal-phase-mismatch'],
    ['ended journal phase (closed without an exit receipt)', { journalOver: { phases: [ph({ endedAt: ISO(2) })] } }, 'journal-phase-unreceipted'],
    ['other selection than the receipt', { receiptSel: { kind: 'case', id: 'a3-opening-reserve-before-origin' } }, 'journal-selection-mismatch'],
  ]) {
    it(`refuses ${name} before any identity/SQL/database effect`, async () => {
      const { log, input } = setup(over);
      await assert.rejects(() => R.assembleWorkerHost(input()), { code });
      assert.deepEqual(log, []);
    });
  }

  it('missing or expired supervisor deadline refuses before identity/SQL/database; missing executor id refuses before database', async () => {
    const a = setup();
    await assert.rejects(() => R.assembleWorkerHost(a.input({ env: { OFFSCREEN_LIBRARY_NATIVE_DEADLINE_EPOCH_MS: '1' } })), { code: 'deadline-expired' });
    assert.ok(!a.log.includes('pg-identity'));
    const b = setup();
    await assert.rejects(() => R.assembleWorkerHost(b.input({ env: { OFFSCREEN_LIBRARY_NATIVE_EXECUTOR_ID: '' } })), { code: 'executor-id-missing' });
    assert.ok(!b.log.includes('create-database'));
  });

  it('an identity mismatch stops before the schema is touched', async () => {
    const { log, input, manifest } = setup();
    await assert.rejects(() => R.assembleWorkerHost(input({ d: { pgIdentity: async () => { log.push('pg-identity'); return [...identityRow(manifest).slice(0, 6), 'other']; } } })), { code: 'identity-mismatch' });
    assert.deepEqual(mutating(log), []);
  });

  it('preexisting schema stops the worker: no database is created, no host is returned', async () => {
    const { log, input } = setup({ sqlOver: { present: ['fixture_allocation'], alloc: FRESH_ALLOC } });
    await assert.rejects(() => R.assembleWorkerHost(input()), { code: 'fixture-schema-preexisting' });
    assert.ok(!log.includes('create-database'));
  });

  it('supervisor flow: migrate happens before the worker, and the worker initializes the schema only after it', async () => {
    const { dir, target } = fixtureTarget('run');
    const { log, input } = setup();
    const shared = [];
    const w = input({ d: { log: (x) => shared.push(`w:${x}`) } });
    const deps = fakeDeps(shared, { deps: { runWorker: async (phase) => {
      shared.push(`worker:${phase}`);
      await R.assembleWorkerHost(w);
      return { result: { ok: true, exited: true, exitCode: 0, signal: null, reason: 'exit', uncertainRemote: false }, messages: [{ type: 'selection-receipt', receipt: { status: 'HOLD' } }] };
    } } });
    await R.executeSelection({
      t: T, j: J, target, selection: J.resolveNativeSelection({ case: 'a2-historical-asof-filter-cursor' }), phase: 'run', journal: null,
      journalPath: path.join(dir, 'm.json.journal.json'), receiptPath: path.join(dir, 'm.json.receipt.json'), deps,
    });
    const idx = (x) => shared.findIndex((l) => l === x || l.startsWith(x));
    assert.ok(idx('preflight:manifest') < idx('migrate'));
    assert.ok(idx('migrate') < idx('worker:run'));
    assert.ok(idx('worker:run') < idx('w:authorized'));
    assert.ok(idx('w:authorized') < idx('w:identity'));
    assert.ok(idx('w:identity') < idx('w:schema-begin'));
    assert.ok(idx('w:schema-commit') < idx('w:host'));
    void log;
  });
});

describe('executeSelection forward and worker-close semantics (fake deps)', () => {
  async function driveWith(selection, workerResult, messages) {
    const { dir, target } = fixtureTarget('run');
    const log = [];
    const out = await R.executeSelection({
      t: T, j: J, target, selection, phase: 'run', journal: null,
      journalPath: path.join(dir, 'm.json.journal.json'), receiptPath: path.join(dir, 'm.json.receipt.json'),
      deps: fakeDeps(log, { deps: { runWorker: async (phase) => {
        log.push(`worker:${phase}`);
        return { result: workerResult, messages };
      } } }),
    });
    return { out, log };
  }
  const okResult = { ok: true, exited: true, exitCode: 0, signal: null, reason: 'exit', uncertainRemote: false };
  const exit = (code) => ({ ok: false, exited: true, exitCode: code, signal: null, reason: 'nonzero-exit', uncertainRemote: false });
  const receiptMsg = (status) => ({ type: 'selection-receipt', receipt: { status } });

  it('stress never starts or stops a storage forward and records no forward command', async () => {
    const { out, log } = await driveWith(J.resolveNativeSelection({ group: 'stress' }), okResult, [receiptMsg('PASS')]);
    assert.equal(log.filter((l) => l === 'forward-start').length, 0);
    assert.equal(log.filter((l) => l === 'forward-stop').length, 0);
    assert.ok(log.includes('worker:run'));
    assert.ok(!out.output.commands.some((c) => c.startsWith('kubectl port-forward')), out.output.commands.join('|'));
    assert.ok(!out.output.timings.some((x) => x.step === 'forward-started'));
  });

  it('non-stress starts then stops the forward exactly once', async () => {
    const { log } = await driveWith(J.resolveNativeSelection({ case: 'a2-historical-asof-filter-cursor' }), okResult, [receiptMsg('PASS')]);
    assert.equal(log.filter((l) => l === 'forward-start').length, 1);
    assert.equal(log.filter((l) => l === 'forward-stop').length, 1);
    assert.ok(log.indexOf('forward-start') < log.indexOf('worker:run') && log.indexOf('worker:run') < log.indexOf('forward-stop'));
  });

  it('worker exit 13 with incomplete close is HOLD (exit 15), a genuine worker failure is FAIL (exit 16)', async () => {
    const sel = J.resolveNativeSelection({ case: 'a2-historical-asof-filter-cursor' });
    const closeMsg = { type: 'worker-close', outcome: { ok: false } };
    const held = await driveWith(sel, exit(13), [receiptMsg('PASS'), closeMsg]);
    assert.equal(held.out.output.status, 'HOLD');
    assert.match(held.out.output.reason, /close-incomplete/);
    assert.equal(held.out.exitCode, 15);
    const failed = await driveWith(sel, exit(11), [closeMsg]);
    assert.equal(failed.out.output.status, 'FAIL');
    assert.equal(failed.out.exitCode, 16);
    const noClose = await driveWith(sel, exit(13), []);
    assert.equal(noClose.out.output.status, 'HOLD');
    assert.equal(noClose.out.output.reason, 'worker-close-evidence-missing');
    assert.equal(noClose.out.exitCode, 15);
    // an established discriminator FAIL stands even without close evidence
    const failRcpt = await driveWith(sel, exit(13), [receiptMsg('FAIL')]);
    assert.equal(failRcpt.out.output.status, 'FAIL');
    assert.equal(failRcpt.out.exitCode, 16);
  });
});

describe('real worker source carries no origin stub', () => {
  it('the supervisor sets the epoch deadline env from the remaining allowance and the worker no longer throws the probe stub', () => {
    const src = readFileSync(RUNNER, 'utf8');
    assert.ok(!src.includes('origin-probe-unimplemented'));
    assert.ok(src.includes('supervisorDeadlineEpochMs(run, Date.now())'));
  });
});

// ------------------------------------------------------------------ R12-04 a: stopped-holder supervisor custody

describe('stopped-holder custody (pure supervisor recording; no native claim)', () => {
  const CASE = 'a4-recovery-stopped-holder';
  const SEL = () => J.resolveNativeSelection({ case: CASE });
  const uid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const cpOf = (executorId, over = {}) => ({
    format: T.CHECKPOINT_FORMAT, selection: { kind: 'case', id: CASE }, phase: 'run', key: 'orig-key-1', namespace: 'ns-1',
    sqlStateDigest: 'd'.repeat(64), executorId, originDelta: 1, ...over,
  });
  const okExit = { ok: true, exited: true, exitCode: 0, signal: null, reason: 'exit', uncertainRemote: false };
  const closeOk = { type: 'worker-close', outcome: { ok: true } };

  function setup(o = {}) {
    const { dir, target } = fixtureTarget('run');
    const log = [];
    const launches = [];
    let n = 0;
    let remaining = o.remaining ?? 1000;
    const journalPath = path.join(dir, 'm.json.journal.json');
    const receiptPath = path.join(dir, 'm.json.receipt.json');
    const deps = fakeDeps(log, { deps: {
      newId: () => uid((n += 1)),
      remainingMs: () => { const r = remaining; remaining -= 100; return o.remainingFn ? o.remainingFn() : r; },
      startForward: async () => { log.push('forward-start'); return { stop: async () => { log.push('forward-stop'); return { exited: o.forwardExited !== false }; } }; },
      runWorker: async (phase, executorId, extra) => {
        log.push(`worker:${phase}`);
        const journalNow = existsSync(journalPath) ? T.parseJournalJson(readFileSync(journalPath, 'utf8')) : null;
        launches.push({ phase, executorId, extra, executorsAtLaunch: journalNow?.executors.map((e) => e.executorId) ?? [] });
        if (phase === 'run') {
          return { sessionNonce: 'N1', result: o.firstResult ?? okExit, messages: o.firstMessages?.(executorId) ?? [{ type: 'checkpoint', nonce: 'N1', executorId, checkpoint: cpOf(executorId, o.caseId ? { selection: { kind: 'case', id: o.caseId } } : {}) }, closeOk] };
        }
        return { sessionNonce: 'N2', result: okExit, messages: o.secondMessages ?? [{ type: 'selection-receipt', receipt: { status: 'PASS', cases: [] } }, closeOk] };
      },
    } });
    const exec = (over = {}) => R.executeSelection({
      t: T, j: J, target, selection: o.caseId ? J.resolveNativeSelection({ case: o.caseId }) : SEL(), phase: 'run', journal: null, journalPath, receiptPath, deps, ...over,
    });
    return { dir, target, log, launches, exec, journalPath, receiptPath, deps };
  }

  // R12-05: the two A3 partial-restart ids run the same observed-exit two-worker custody (recording supervisor; NOT native).
  for (const id of ['a3-opening-partial-restart', 'a3-reference-partial-restart']) {
    it(`${id}: resolves to stopped-holder and launches exactly worker1 -> observed exit -> fresh worker2`, async () => {
      assert.equal(J.resolveNativeSelection({ case: id }).custody, 'stopped-holder');
      assert.ok(J.STOPPED_HOLDER_CASE_IDS.has(id));
      const s = setup({ caseId: id });
      const out = await s.exec();
      assert.equal(out.output.status, 'PASS');
      assert.deepEqual(s.log, ['preflight:manifest', 'migrate', 'forward-start', 'worker:run', 'forward-stop', 'forward-start', 'worker:resume', 'forward-stop']);
      assert.deepEqual(s.launches[1].executorsAtLaunch, [s.launches[0].executorId]);
      assert.notEqual(s.launches[0].executorId, s.launches[1].executorId);
      const u = setup({ caseId: id, firstResult: { ok: false, exited: false, reason: 'spawn-failed', uncertainRemote: false } });
      const held = await u.exec();
      assert.equal(held.output.reason, 'worker-exit-not-observed', 'no observed exit => no recovery');
      assert.deepEqual(u.launches.map((l) => l.phase), ['run']);
    });
  }

  it('exact 2-worker sequence: worker1 -> checkpoint -> observed exit receipt -> worker2 (new executor, same allocation, remaining deadline)', async () => {
    const s = setup();
    const out = await s.exec();
    assert.deepEqual(s.log, ['preflight:manifest', 'migrate', 'forward-start', 'worker:run', 'forward-stop', 'forward-start', 'worker:resume', 'forward-stop']);
    assert.equal(out.output.status, 'PASS');
    const [w1, w2] = s.launches;
    assert.notEqual(w1.executorId, w2.executorId);
    assert.deepEqual(w2.executorsAtLaunch, [w1.executorId], 'the exit receipt exists before the recovery worker starts');
    assert.equal(w2.extra.checkpoint.executorId, w1.executorId);
    const journal = T.parseJournalJson(readFileSync(s.journalPath, 'utf8'));
    assert.deepEqual(journal.phases.map((p) => p.phase), ['run', 'resume']);
    assert.equal(journal.executors.length, 2);
    // receipt fields come from the observed exit, not the worker message
    assert.equal(journal.executors[0].exitCode, 0);
    assert.equal(journal.executors[0].executorId, w1.executorId);
    assert.ok(out.output.workers[1].remainingMsAtLaunch < out.output.workers[0].remainingMsAtLaunch, 'one deadline, never renewed');
    assert.equal(JSON.parse(readFileSync(s.receiptPath, 'utf8')).checkpoint.key, 'orig-key-1');
  });

  it('unobserved exit: HOLD, journal holderUnknown, no recovery worker, no forged receipt', async () => {
    const s = setup({ firstResult: { ok: false, exited: false, reason: 'spawn-failed', uncertainRemote: false } });
    const out = await s.exec();
    assert.equal(out.output.reason, 'worker-exit-not-observed');
    assert.deepEqual(s.launches.map((l) => l.phase), ['run']);
    const journal = T.parseJournalJson(readFileSync(s.journalPath, 'utf8'));
    assert.equal(journal.holderUnknown, true);
    assert.equal(journal.executors.length, 0);
  });

  it('deadline-killed first worker (exit observed but uncertain) never starts recovery', async () => {
    const s = setup({ firstResult: { ok: false, exited: true, exitCode: null, signal: 'SIGTERM', reason: 'deadline', uncertainRemote: true } });
    const out = await s.exec();
    assert.notEqual(out.output.status, 'PASS');
    assert.deepEqual(s.launches.map((l) => l.phase), ['run']);
  });

  const refusals = [
    ['missing checkpoint', { firstMessages: () => [closeOk] }, /checkpoint-missing/],
    ['forged nonce', { firstMessages: (id) => [{ type: 'checkpoint', nonce: 'EVIL', executorId: id, checkpoint: cpOf(id) }, closeOk] }, /checkpoint-forged/],
    ['forged executor', { firstMessages: (id) => [{ type: 'checkpoint', nonce: 'N1', executorId: uid(99), checkpoint: cpOf(id) }, closeOk] }, /checkpoint-forged/],
    ['duplicate', { firstMessages: (id) => [{ type: 'checkpoint', nonce: 'N1', executorId: id, checkpoint: cpOf(id) }, { type: 'checkpoint', nonce: 'N1', executorId: id, checkpoint: cpOf(id) }, closeOk] }, /checkpoint-duplicate/],
    ['oversized', { firstMessages: (id) => [{ type: 'checkpoint', nonce: 'N1', executorId: id, checkpoint: cpOf(id, { key: 'k'.repeat(9000) }) }, closeOk] }, /checkpoint-invalid:checkpoint-oversized/],
    ['extra field', { firstMessages: (id) => [{ type: 'checkpoint', nonce: 'N1', executorId: id, checkpoint: { ...cpOf(id), extra: 1 } }, closeOk] }, /checkpoint-invalid:unknown-field/],
    ['other selection', { firstMessages: (id) => [{ type: 'checkpoint', nonce: 'N1', executorId: id, checkpoint: cpOf(id, { selection: { kind: 'case', id: 'other' } }) }, closeOk] }, /checkpoint-mismatch/],
    ['checkpoint executor not the spawned one', { firstMessages: (id) => [{ type: 'checkpoint', nonce: 'N1', executorId: id, checkpoint: cpOf(uid(98)) }, closeOk] }, /checkpoint-mismatch/],
    ['worker kept running to a receipt', { firstMessages: (id) => [{ type: 'checkpoint', nonce: 'N1', executorId: id, checkpoint: cpOf(id) }, { type: 'selection-receipt', receipt: { status: 'PASS', cases: [] } }, closeOk] }, /first-worker-not-stopped/],
    ['no close evidence', { firstMessages: (id) => [{ type: 'checkpoint', nonce: 'N1', executorId: id, checkpoint: cpOf(id) }] }, /close-evidence-missing/],
  ];
  for (const [name, over, re] of refusals) {
    it(`HOLD with no recovery worker: ${name}`, async () => {
      const s = setup(over);
      const out = await s.exec();
      assert.equal(out.output.status, 'HOLD');
      assert.match(out.output.reason, re);
      assert.deepEqual(s.launches.map((l) => l.phase), ['run']);
    });
  }

  it('an unobserved forward stop HOLDs before the recovery worker; exhausted deadline launches nothing and keeps the checkpoint', async () => {
    const f = setup({ forwardExited: false });
    assert.equal((await f.exec()).output.reason, 'forward-exit-not-observed');
    assert.deepEqual(f.launches.map((l) => l.phase), ['run']);
    const d = setup({ remainingFn: () => 0 });
    const out = await d.exec();
    assert.equal(out.output.reason, 'deadline-exhausted');
    assert.deepEqual(d.launches.map((l) => l.phase), ['run']);
    assert.equal(JSON.parse(readFileSync(d.receiptPath, 'utf8')).reason, 'checkpoint-recorded');
  });

  it('a recovery worker with the same executor id is refused before its journal phase opens', async () => {
    const s = setup();
    const ids = [uid(1), uid(2), uid(1)];
    let k = 0;
    s.deps.newId = () => ids[k++];
    const out = await s.exec();
    assert.equal(out.output.reason, 'recovery-executor-not-fresh');
    assert.deepEqual(s.launches.map((l) => l.phase), ['run']);
  });

  it('--phase resume: exact journal + selection + checkpoint resume; missing/other selection/already-attempted refuse before any dependency call', async () => {
    const s = setup({ remainingFn: () => 0 });
    await s.exec(); // leaves a recorded checkpoint, no recovery worker
    const journal = T.parseJournalJson(readFileSync(s.journalPath, 'utf8'));
    const prior = JSON.parse(readFileSync(s.receiptPath, 'utf8'));
    const resumeTarget = T.authorizeTarget(s.target.manifest, 'resume', { hasJournal: true });
    const go = (over) => {
      const log = [];
      const launches = [];
      const deps = fakeDeps(log, { deps: {
        newId: (() => { let k = 50; return () => uid((k += 1)); })(),
        remainingMs: () => 500,
        runWorker: async (phase, executorId, extra) => { log.push(`worker:${phase}`); launches.push({ phase, executorId, extra }); return { sessionNonce: 'N3', result: okExit, messages: [{ type: 'selection-receipt', receipt: { status: 'PASS', cases: [] } }, closeOk] }; },
      } });
      return R.executeSelection({ t: T, j: J, target: resumeTarget, selection: SEL(), phase: 'resume', journal, journalPath: s.journalPath, receiptPath: s.receiptPath, deps, prior, ...over }).then((out) => ({ out, log, launches }));
    };
    const missing = await go({ prior: { ...prior, checkpoint: undefined } });
    assert.equal(missing.out.output.reason, 'checkpoint-missing');
    assert.deepEqual(missing.log, []);
    const other = await go({ prior: { ...prior, selection: { kind: 'case', id: 'other' } } });
    assert.equal(other.out.output.reason, 'selection-mismatch');
    assert.deepEqual(other.log, []);
    const unobserved = await go({ journal: { ...journal, executors: [] } });
    assert.equal(unobserved.out.output.reason, 'journal-invalid:journal-phase-unreceipted', 'an invalid journal HOLDs before anything is derived or launched');
    assert.deepEqual(unobserved.log, []);
    const tampered = await go({ prior: { ...prior, checkpoint: { ...prior.checkpoint, extra: 1 } } });
    assert.match(tampered.out.output.reason, /unknown-field/);
    const good = await go({});
    assert.equal(good.out.output.status, 'PASS');
    assert.deepEqual(good.log, ['preflight:manifest', 'forward-start', 'worker:resume', 'forward-stop'].filter((x) => good.log.includes(x)));
    assert.ok(!good.log.includes('migrate'), 'no reseed, no migrate on resume');
    assert.equal(good.launches[0].extra.checkpoint.key, 'orig-key-1');
    const again = await go({ journal: T.parseJournalJson(readFileSync(s.journalPath, 'utf8')), prior: JSON.parse(readFileSync(s.receiptPath, 'utf8')) });
    assert.notEqual(again.out.output.status, 'PASS', 'a second recovery over the same allocation is refused');
    assert.deepEqual(again.launches, []);
  });

  it('stress and the journey stay on their existing paths (no custody, stress opens no forward)', () => {
    assert.equal(J.resolveNativeSelection({ group: 'stress' }).custody, undefined);
    assert.equal(J.resolveNativeSelection({ group: 'journey' }).custody, undefined);
    assert.equal(SEL().custody, 'stopped-holder');
  });

  it('recovery worker binding refuses before effects without the exact retained checkpoint', () => {
    const { manifest } = fixtureTarget('run');
    const journal = { ...T.newJournal(manifest), phases: [ph({ phase: 'run', executorId: uid(1), endedAt: ISO(2) }, { kind: 'case', id: CASE }, 1), ph({ phase: 'resume', executorId: uid(3), startedAt: ISO(3) }, { kind: 'case', id: CASE }, 2)],
      executors: [{ executorId: uid(1), exitReceiptId: uid(2), phase: 'run', exitCode: 0, signal: null, manifestDigest: manifest.manifestDigest }] };
    const cp = cpOf(uid(1));
    const receipt = { selection: { kind: 'case', id: CASE }, status: 'HOLD', reason: 'checkpoint-recorded', checkpoint: cp };
    const base = { manifest, journal, receipt, selection: SEL(), phase: 'resume', t: T, executorId: uid(3), checkpointRaw: JSON.stringify(cp) };
    assert.deepEqual(R.verifyWorkerBinding(base), cp);
    assert.throws(() => R.verifyWorkerBinding({ ...base, checkpointRaw: undefined }), /checkpoint-missing/);
    assert.throws(() => R.verifyWorkerBinding({ ...base, checkpointRaw: JSON.stringify({ ...cp, key: 'other' }) }), /differs from the retained/);
    assert.throws(() => R.verifyWorkerBinding({ ...base, executorId: uid(1) }), /recovery-executor-not-fresh/);
    assert.throws(() => R.verifyWorkerBinding({ ...base, journal: { ...journal, executors: [] } }), { code: 'journal-phase-unreceipted' });
  });

  it('worker custody ports: first worker emits a strict checkpoint; absent ports/mismatched capture HOLD without effect', async () => {
    const sent = [];
    const input = (over) => ({ phase: 'run', selection: SEL(), sourceSha: SHA, now: () => 0, send: (m) => sent.push(m), host: {}, sessionNonce: 'N1', executorId: uid(1), ...over });
    await J.runNativeWorker(input({}));
    assert.equal(sent.pop().receipt.reason, 'custody-ports-unimplemented');
    await J.runNativeWorker(input({ custodyPorts: { first: async () => ({ key: 'k', namespace: 'n', sqlStateDigest: 'a'.repeat(64), originDelta: 1 }), recover: async () => { throw new Error('no'); } } }));
    const m = sent.pop();
    assert.equal(m.type, 'checkpoint');
    assert.equal(m.nonce, 'N1');
    assert.equal(m.checkpoint.executorId, uid(1));
    assert.throws(() => J.assertCheckpointMatchesCapture(m.checkpoint, { key: 'k', namespace: 'n', sqlStateDigest: 'b'.repeat(64) }), /state-mismatch/);
    J.assertCheckpointMatchesCapture(m.checkpoint, { key: 'k', namespace: 'n', sqlStateDigest: 'a'.repeat(64) });
    await assert.rejects(() => J.runNativeWorker(input({ custodyPorts: { first: async () => ({ key: 'k', namespace: 'n', sqlStateDigest: 'zz', originDelta: 1 }), recover: async () => { throw new Error('no'); } } })), /checkpoint\.sqlStateDigest/);
  });
});

// ------------------------------------------------------------------ R12-04 b: returned-holder, attempt cap, live holder

describe('custody kinds and IPC gate (pure supervisor recording; no native claim)', () => {
  const uid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const okExit = { ok: true, exited: true, exitCode: 0, signal: null, reason: 'exit', uncertainRemote: false };
  const closeOk = { type: 'worker-close', outcome: { ok: true } };
  const cpOf = (CASE, phase, executorId, over = {}) => ({
    format: T.CHECKPOINT_FORMAT, selection: { kind: 'case', id: CASE }, phase, key: 'k1', namespace: 'ns', sqlStateDigest: 'd'.repeat(64), executorId, originDelta: 1, ...over,
  });
  const pauseOf = (CASE, executorId, over = {}) => ({ type: 'pause', nonce: 'N', selection: { kind: 'case', id: CASE }, phase: 'run', executorId, point: 'permit-confirmed-before-origin', seq: 1, ...over });

  function setup(CASE, o = {}) {
    const { dir, target } = fixtureTarget('run');
    const log = [];
    const launches = [];
    const handles = [];
    let n = 0;
    const journalPath = path.join(dir, 'm.json.journal.json');
    const receiptPath = path.join(dir, 'm.json.receipt.json');
    let rem = 100000;
    const deps = fakeDeps(log, { deps: {
      newId: () => uid((n += 1)),
      remainingMs: () => (o.remaining === 0 && launches.length >= (o.remainingZeroAfter ?? 1) ? 0 : (rem -= 10)),
      startForward: async () => {
        const h = { stops: 0 };
        handles.push(h);
        log.push('forward-start');
        return { stop: async () => { h.stops += 1; log.push('forward-stop'); return { exited: o.forwardExited !== false }; } };
      },
      runWorker: async (phase, executorId, extra) => {
        const idx = launches.length;
        const journalNow = existsSync(journalPath) ? T.parseJournalJson(readFileSync(journalPath, 'utf8')) : null;
        launches.push({ phase, executorId, extra, executorsAtLaunch: journalNow?.executors.map((e) => e.executorId) ?? [] });
        log.push(`worker:${phase}`);
        return o.worker(idx, phase, executorId, extra, log, launches);
      },
    } });
    const exec = (over = {}) => R.executeSelection({ t: T, j: J, target, selection: J.resolveNativeSelection({ case: CASE }), phase: 'run', journal: null, journalPath, receiptPath, deps, ...over });
    return { log, launches, handles, exec, journalPath, receiptPath };
  }

  describe('returned-holder', () => {
    const CASE = 'a4-recovery-returned-holder';
    const worker = (o = {}) => async (idx, phase, executorId, extra, log) => {
      if (phase === 'run') {
        if (!o.noPause) {
          const calls = o.pauses ?? [pauseOf(CASE, executorId)];
          for (const p of calls) {
            const d = await extra.onPause(p, {});
            log.push(`pause-decision:${d}`);
          }
        }
        const cp = cpOf(CASE, 'run', executorId, { holderState: o.holderState === undefined ? 'returned' : o.holderState });
        if (o.holderState === null) delete cp.holderState;
        return { sessionNonce: 'N', result: okExit, messages: [{ type: 'checkpoint', nonce: 'N', executorId, checkpoint: cp }, closeOk] };
      }
      return { sessionNonce: 'N2', result: okExit, messages: [{ type: 'selection-receipt', receipt: { status: 'PASS', cases: [] } }, closeOk] };
    };

    it('exact 2-worker sequence: pause -> owned forward stopped (once, observed) -> release -> exit receipt -> verified restore -> recovery on a NEW forward', async () => {
      const s = setup(CASE, { worker: worker() });
      const out = await s.exec();
      assert.equal(out.output.status, 'PASS');
      assert.deepEqual(s.log, ['preflight:manifest', 'migrate', 'forward-start', 'worker:run', 'forward-stop', 'pause-decision:release', 'preflight:manifest', 'forward-start', 'worker:resume', 'forward-stop']);
      assert.deepEqual(s.handles.map((h) => h.stops), [1, 1], 'each owned handle is stopped exactly once; the restored forward is a new owned handle');
      assert.deepEqual(s.launches[1].executorsAtLaunch, [s.launches[0].executorId]);
      assert.equal(s.launches[1].extra.checkpoint.holderState, 'returned');
      assert.equal(typeof s.launches[0].extra.onPause, 'function');
      assert.equal(s.launches[1].extra.onPause, undefined, 'the recovery worker never pauses');
      const j = T.parseJournalJson(readFileSync(s.journalPath, 'utf8'));
      assert.deepEqual(j.phases.map((p) => p.phase), ['run', 'resume']);
      assert.ok(j.phases.every((p) => p.endedAt));
    });
    it('unobserved forward stop at the pause: worker withheld, HOLD, no recovery worker', async () => {
      const s = setup(CASE, { worker: worker(), forwardExited: false });
      const out = await s.exec();
      assert.equal(out.output.reason, 'forward-exit-not-observed');
      assert.ok(s.log.includes('pause-decision:withhold'));
      assert.deepEqual(s.launches.map((l) => l.phase), ['run']);
    });
    it('missing pause, duplicate pause, wrong executor, non-returned production state: HOLD and never a recovery worker', async () => {
      const cases = [
        [{ noPause: true }, /pause-checkpoint-missing/],
        [{ pauses: [pauseOf(CASE, uid(1)), pauseOf(CASE, uid(1))] }, /ipc-refused:duplicate-pause/],
        [{ pauses: [pauseOf(CASE, uid(77))] }, /ipc-refused:wrong-executor-or-selection/],
        [{ holderState: 'stopped' }, /returned-state-not-recorded/],
        [{ holderState: null }, /returned-state-not-recorded/],
      ];
      for (const [o, re] of cases) {
        const s = setup(CASE, { worker: worker(o) });
        const out = await s.exec();
        assert.equal(out.output.status, 'HOLD');
        assert.match(out.output.reason, re);
        assert.deepEqual(s.launches.map((l) => l.phase), ['run']);
      }
    });
    it('deadline is never renewed: exhausted remainder after the checkpoint launches no recovery and keeps the checkpoint', async () => {
      const s = setup(CASE, { worker: worker(), remaining: 0 });
      const out = await s.exec();
      assert.equal(out.output.reason, 'deadline-exhausted');
      assert.deepEqual(s.launches.map((l) => l.phase), ['run']);
      assert.equal(JSON.parse(readFileSync(s.receiptPath, 'utf8')).checkpoint.holderState, 'returned');
    });
  });

  describe('attempt-cap', () => {
    const CASE = 'a4-recovery-attempt-cap';
    const worker = (o = {}) => async (idx, phase, executorId) => {
      if (idx === 0) {
        const cp1 = cpOf(CASE, 'run', executorId, { holderState: 'stopped', attemptNumber: 1, ...(o.cp1 ?? {}) });
        if (cp1.holderState === undefined) delete cp1.holderState;
        return { sessionNonce: 'N1', result: okExit, messages: [{ type: 'checkpoint', nonce: 'N1', executorId, checkpoint: cp1 }, closeOk] };
      }
      if (idx === 1) {
        return { sessionNonce: 'N2', result: o.secondResult ?? okExit, messages: [{ type: 'checkpoint', nonce: 'N2', executorId, checkpoint: cpOf(CASE, 'resume', executorId, { holderState: 'returned', attemptNumber: 2, ...(o.cp2 ?? {}) }) }, closeOk] };
      }
      const receipt = { status: 'PASS', cases: [], ...(o.noLedger ? {} : { ledger: { originDelta: 0, permitDelta: 0, ...(o.ledger ?? {}) } }) };
      return { sessionNonce: 'N3', result: okExit, messages: [{ type: 'selection-receipt', receipt }, closeOk] };
    };
    it('3 actual workers with exit receipts; third recovery refuses with zero origin/permit deltas', async () => {
      const s = setup(CASE, { worker: worker() });
      const out = await s.exec();
      assert.equal(out.output.status, 'PASS', out.output.reason);
      assert.deepEqual(s.launches.map((l) => l.phase), ['run', 'resume', 'resume']);
      const ids = s.launches.map((l) => l.executorId);
      assert.equal(new Set(ids).size, 3);
      assert.deepEqual(s.launches[1].executorsAtLaunch, [ids[0]]);
      assert.deepEqual(s.launches[2].executorsAtLaunch, [ids[0], ids[1]]);
      assert.equal(s.launches[2].extra.checkpoint.executorId, ids[1]);
      assert.deepEqual(out.output.originCounts, { [ids[0]]: 1, [ids[1]]: 1, [ids[2]]: 0 });
      assert.equal(JSON.parse(readFileSync(s.receiptPath, 'utf8')).status, 'PASS');
    });
    const neg = [
      ['third reaches origin', { ledger: { originDelta: 1 } }, 'FAIL', /third-recovery-extra-origin/],
      ['third issues a permit', { ledger: { permitDelta: 1 } }, 'FAIL', /third-recovery-new-permit/],
      ['no ledger', { noLedger: true }, 'HOLD', /third-recovery-ledger-missing/],
    ];
    for (const [name, o, status, re] of neg) {
      it(`${name}: ${status}`, async () => {
        const out = await setup(CASE, { worker: worker(o) }).exec();
        assert.equal(out.output.status, status);
        assert.match(out.output.reason, re);
      });
    }
    it('wrong attempt number / missing holder state / unobserved second exit: HOLD and no third worker', async () => {
      for (const [o, re] of [[{ cp2: { attemptNumber: 1 } }, /attempt-number-mismatch/], [{ cp1: { holderState: undefined } }, /holder-state-not-recorded/], [{ secondResult: { ok: false, exited: false, reason: 'spawn-failed', uncertainRemote: false } }, /worker-exit-not-observed/]]) {
        const s = setup(CASE, { worker: worker(o) });
        const out = await s.exec();
        assert.equal(out.output.status, 'HOLD');
        assert.match(out.output.reason, re);
        assert.ok(s.launches.length <= 2);
      }
    });
  });

  describe('live-holder negative', () => {
    const CASE = 'a4-recovery-holder-alive';
    const worker = (o = {}) => async (idx, phase, executorId, extra, log) => {
      if (phase === 'run') {
        const d = await extra.onPause(pauseOf(CASE, executorId, { checkpoint: cpOf(CASE, 'run', executorId) }), {});
        log.push(`holder-decision:${d}`);
        return { sessionNonce: 'N', result: okExit, messages: [{ type: 'selection-receipt', receipt: { status: 'PASS', cases: [] } }, closeOk] };
      }
      if (o.probeUnobserved) return { sessionNonce: 'P', result: { ok: false, exited: false, reason: 'spawn-failed', uncertainRemote: false }, messages: [] };
      const receipt = { status: 'PASS', cases: [], ...(o.noLedger ? {} : { ledger: { originDelta: 0, permitDelta: 0, ...(o.ledger ?? {}) } }) };
      return { sessionNonce: 'P', result: okExit, messages: [{ type: 'selection-receipt', receipt }, closeOk] };
    };
    it('separate executor probes while the holder is paused (no exit receipt, shared forward), then the original is released', async () => {
      const s = setup(CASE, { worker: worker() });
      const out = await s.exec();
      assert.equal(out.output.status, 'PASS', out.output.reason);
      assert.deepEqual(s.log, ['preflight:manifest', 'migrate', 'forward-start', 'worker:run', 'worker:resume', 'holder-decision:release', 'forward-stop']);
      assert.deepEqual(s.launches[1].executorsAtLaunch, [], 'the holder has no exit receipt when the probe runs');
      assert.notEqual(s.launches[1].executorId, s.launches[0].executorId);
      const j = T.parseJournalJson(readFileSync(s.journalPath, 'utf8'));
      assert.deepEqual(j.phases.map((p) => p.phase), ['run', 'resume']);
      assert.ok(j.phases.every((p) => p.endedAt), 'both phases close by their own index');
      assert.equal(j.executors.length, 2);
      assert.equal(out.output.originCounts[s.launches[1].executorId], 0);
    });
    it('an extra origin or new permit fails; a missing ledger holds; an unobserved probe exit withholds the release', async () => {
      const a = await setup(CASE, { worker: worker({ ledger: { originDelta: 1 } }) }).exec();
      assert.equal(a.output.status, 'FAIL');
      assert.match(a.output.reason, /live-holder-probe-extra-origin/);
      const b = await setup(CASE, { worker: worker({ ledger: { permitDelta: 1 } }) }).exec();
      assert.match(b.output.reason, /live-holder-probe-new-permit/);
      const c = await setup(CASE, { worker: worker({ noLedger: true }) }).exec();
      assert.equal(c.output.status, 'HOLD');
      const s = setup(CASE, { worker: worker({ probeUnobserved: true }) });
      const d = await s.exec();
      assert.equal(d.output.status, 'HOLD');
      assert.ok(s.log.includes('holder-decision:withhold'));
    });
  });

  it('custody kinds come only from registry ids; unwired cases HOLD with a typed reason', async () => {
    const kinds = { 'a4-recovery-stopped-holder': 'stopped-holder', 'a4-recovery-returned-holder': 'returned-holder', 'a4-recovery-attempt-cap': 'attempt-cap', 'a4-recovery-holder-alive': 'live-holder' };
    for (const [id, kind] of Object.entries(kinds)) {
      assert.equal(J.resolveNativeSelection({ case: id }).custody, kind);
      assert.equal(J.custodyKindOf(id), kind);
    }
    assert.equal(J.custodyKindOf('a4-recovery-unknown-ack'), undefined);
    assert.deepEqual([...J.PAUSING_CUSTODY].sort(), ['live-holder', 'returned-holder']);
    for (const id of Object.keys(kinds)) {
      const sent = [];
      await J.runNativeWorker({ phase: 'run', selection: J.resolveNativeSelection({ case: id }), sourceSha: SHA, now: () => 0, send: (m) => sent.push(m), host: {}, sessionNonce: 'N', executorId: uid(1) });
      assert.equal(sent[0].receipt.reason, 'custody-ports-unimplemented');
    }
    const sent = [];
    await J.runNativeWorker({ phase: 'run', selection: J.resolveNativeSelection({ case: 'a4-recovery-returned-holder' }), sourceSha: SHA, now: () => 0, send: (m) => sent.push(m), host: {}, sessionNonce: 'N', executorId: uid(1), custodyPorts: { first: async () => { throw new Error('no'); }, recover: async () => { throw new Error('no'); } } });
    assert.equal(sent[0].receipt.reason, 'custody-gate-missing');
    const src = readFileSync(RUNNER, 'utf8');
    assert.ok(!/markHolderStopped|markHolderReturned|exhaustAttempts/.test(src), 'no raw state mutation in the supervisor');
  });

  it('WorkerIpcSession refuses wrong/duplicate/late/out-of-order messages and allows exactly one command', () => {
    const mk = (over = {}) => new R.WorkerIpcSession({ nonce: 'N', selection: { kind: 'case', id: 'c' }, phase: 'run', executorId: uid(1), expectPause: true, ...over });
    const p = (over = {}) => ({ type: 'pause', nonce: 'N', selection: { kind: 'case', id: 'c' }, phase: 'run', executorId: uid(1), point: 'permit-confirmed-before-origin', seq: 1, ...over });
    const bad = [
      [{ nonce: 'X' }, 'wrong-nonce'], [{ selection: { kind: 'case', id: 'o' } }, 'wrong-selection'], [{ phase: 'resume' }, 'wrong-phase'],
      [{ executorId: uid(2) }, 'wrong-executor'], [{ point: 'x' }, 'wrong-point'], [{ seq: 2 }, 'bad-seq'], [{ extra: 1 }, 'unknown-field'], [{ checkpoint: 'k'.repeat(20000) }, 'oversized'],
    ];
    for (const [over, reason] of bad) assert.deepEqual(mk().receive(p(over)), { accept: false, reason });
    assert.equal(mk({ expectPause: false }).receive(p()).reason, 'unexpected-pause');
    assert.equal(mk().receive({ type: 'checkpoint' }).reason, 'out-of-order', 'result before the pause');
    const s = mk();
    const sent = [];
    s.bind((c) => sent.push(c));
    assert.throws(() => s.release(), /release-without-pause/);
    assert.equal(s.receive(p()).accept, true);
    assert.equal(s.receive({ type: 'selection-receipt' }).reason, 'out-of-order', 'anything while paused');
    s.poisoned = false;
    assert.equal(s.receive(p()).reason, 'duplicate-pause');
    s.poisoned = false;
    s.release();
    assert.throws(() => s.release(), /command-in-flight/, 'second command while one is in flight');
    assert.equal(sent.length, 1);
    assert.deepEqual(sent[0], { type: 'release', nonce: 'N', selection: { kind: 'case', id: 'c' }, phase: 'run', executorId: uid(1), point: 'permit-confirmed-before-origin', seq: 1 });
    assert.equal(s.receive(p()).reason, 'late-pause');
    const q = mk();
    q.bind(() => {});
    q.receive(p());
    q.receive(p({ nonce: 'bad' }));
    assert.throws(() => q.release(), /session-poisoned/, 'no release after any refusal');
    const f = mk();
    for (let i = 0; i < 16; i += 1) f.receive({ type: 'worker-close' });
    assert.equal(f.receive({ type: 'worker-close' }).reason, 'too-many-messages');
  });

  it('worker gate: exact release only; wrong/duplicate/late commands and timeout are bounded holds', async () => {
    const mkGate = (timeoutMs = 50) => {
      let handler;
      const sent = [];
      let unsubs = 0;
      const g = R.createWorkerGate({ nonce: 'N', selection: { kind: 'case', id: 'c' }, phase: 'run', executorId: uid(1), send: (m) => sent.push(m), subscribe: (h) => { handler = h; return () => { unsubs += 1; }; }, timeoutMs, makeHold: (c) => new Error(c) });
      return { g, sent, fire: (m) => handler(m), unsubs: () => unsubs };
    };
    const rel = (over = {}) => ({ type: 'release', nonce: 'N', selection: { kind: 'case', id: 'c' }, phase: 'run', executorId: uid(1), point: 'permit-confirmed-before-origin', seq: 1, ...over });
    const a = mkGate();
    const pa = a.g.pause('permit-confirmed-before-origin');
    a.fire(rel());
    await pa;
    assert.equal(a.sent[0].type, 'pause');
    assert.equal(a.unsubs(), 1);
    await assert.rejects(() => a.g.pause('permit-confirmed-before-origin'), /pause-duplicate/);
    for (const [over, why] of [[{ nonce: 'X' }, 'wrong-nonce'], [{ executorId: uid(2) }, 'wrong-executor'], [{ seq: 2 }, 'wrong-point'], [{ extra: 1 }, 'unknown-field'], [{ type: 'other' }, 'not-release']]) {
      const b = mkGate();
      const pb = b.g.pause('permit-confirmed-before-origin');
      b.fire(rel(over));
      await assert.rejects(() => pb, new RegExp(`release-invalid:${why}`));
    }
    const t = mkGate(20);
    await assert.rejects(() => t.g.pause('permit-confirmed-before-origin'), /release-timeout/);
    assert.equal(t.unsubs(), 1);
  });

  it('local node child over real IPC: release is the only command; withhold or a forged pause never releases', async () => {
    const url = (await import('node:url')).pathToFileURL(RUNNER).href;
    const code = `
      const R = await import(process.env.RUNNER_URL);
      const E = process.env.E, mode = process.env.MODE;
      const base = { nonce: mode === 'forged' ? 'EVIL' : process.env.N, selection: { kind: 'case', id: 'c' }, phase: 'run', executorId: E };
      const gate = R.createWorkerGate({ ...base, nonce: process.env.N, send: (m) => process.send(m), subscribe: (h) => { process.on('message', h); return () => process.off('message', h); }, timeoutMs: 400, makeHold: (c) => new Error(c) });
      try {
        if (mode === 'forged') { process.send({ type: 'pause', ...base, point: 'permit-confirmed-before-origin', seq: 1 }); await new Promise((r) => setTimeout(r, 450)); process.send({ type: 'hold', code: 'no-release' }); process.exit(13); }
        await gate.pause('permit-confirmed-before-origin');
        process.send({ type: 'resumed' });
        process.exit(0);
      } catch (e) { process.send({ type: 'hold', code: e.message }); process.exit(13); }`;
    const drive = (mode, decision) => {
      const session = new R.WorkerIpcSession({ nonce: 'N1', selection: { kind: 'case', id: 'c' }, phase: 'run', executorId: uid(1), expectPause: true });
      return R.runWorkerWithIpc({
        spawn: spawn, command: process.execPath, argv: ['--input-type=module', '-e', code],
        options: { stdio: ['ignore', 'inherit', 'inherit', 'ipc'], env: { ...process.env, RUNNER_URL: url, E: uid(1), N: 'N1', MODE: mode } },
        deadline: R.createMonotonicDeadline(5000), killAfterMs: 200, session, onPause: async () => decision, handlerTimeoutMs: 1000,
      }).then((r) => ({ ...r, session }));
    };
    const rel = await drive('ok', 'release');
    assert.equal(rel.result.exitCode, 0);
    assert.deepEqual(rel.messages.map((m) => m.type), ['pause', 'resumed']);
    assert.equal(rel.session.commandsSent, 1);
    const held = await drive('ok', 'withhold');
    assert.equal(held.result.exitCode, 13);
    assert.equal(held.session.commandsSent, 0);
    assert.deepEqual(held.ipcRefusals, ['out-of-order'], 'the worker timeout report while still paused is itself out of order, never accepted');
    const forged = await drive('forged', 'release');
    assert.equal(forged.ipcRefusals[0], 'wrong-nonce');
    assert.equal(forged.pauses, 0);
    assert.equal(forged.session.commandsSent, 0);
  });

  it('attempt-cap third and live probe worker bindings refuse before effects without the exact journal evidence', () => {
    const { manifest } = fixtureTarget('run');
    const ex = (id, phase) => ({ executorId: id, exitReceiptId: uid(50 + Number(id.slice(-2))), phase, exitCode: 0, signal: null, manifestDigest: manifest.manifestDigest });
    const cap = J.resolveNativeSelection({ case: 'a4-recovery-attempt-cap' });
    const cp2 = cpOf('a4-recovery-attempt-cap', 'resume', uid(2), { holderState: 'stopped', attemptNumber: 2 });
    const AC = { kind: 'case', id: 'a4-recovery-attempt-cap' };
    const journal = { ...T.newJournal(manifest), phases: [ph({ phase: 'run', executorId: uid(1), endedAt: ISO(2) }, AC, 1), ph({ phase: 'resume', executorId: uid(2), startedAt: ISO(3), endedAt: ISO(4) }, AC, 2), ph({ phase: 'resume', executorId: uid(3), startedAt: ISO(5) }, AC, 3)], executors: [ex(uid(1), 'run'), ex(uid(2), 'resume')] };
    const receipt = { selection: { kind: 'case', id: cap.id }, status: 'HOLD', reason: 'checkpoint-recorded', checkpoint: cp2 };
    const base = { manifest, journal, receipt, selection: cap, phase: 'resume', t: T, executorId: uid(3), checkpointRaw: JSON.stringify(cp2) };
    assert.deepEqual(R.verifyWorkerBinding(base), cp2);
    assert.throws(() => R.verifyWorkerBinding({ ...base, journal: { ...journal, executors: [ex(uid(2), 'resume')] } }), { code: 'journal-phase-unreceipted' });
    const live = J.resolveNativeSelection({ case: 'a4-recovery-holder-alive' });
    const hcp = cpOf(live.id, 'run', uid(1));
    const lj = { ...T.newJournal(manifest), phases: [ph({ phase: 'run', executorId: uid(1) }, { kind: 'case', id: live.id }, 1), ph({ phase: 'resume', executorId: uid(9), startedAt: ISO(2) }, { kind: 'case', id: live.id }, 2)], executors: [] };
    const lbase = { manifest, journal: lj, receipt: { selection: { kind: 'case', id: live.id } }, selection: live, phase: 'resume', t: T, executorId: uid(9), checkpointRaw: JSON.stringify(hcp) };
    assert.deepEqual(R.verifyWorkerBinding(lbase), hcp);
    assert.throws(() => R.verifyWorkerBinding({ ...lbase, journal: { ...lj, executors: [ex(uid(1), 'run')] } }), { code: 'journal-receipt-orphan' });
  });

  it('stress never opens a forward and has no custody', async () => {
    const { dir, target } = fixtureTarget('run');
    const log = [];
    const deps = fakeDeps(log, { messages: { run: [{ type: 'selection-receipt', receipt: { status: 'PASS', cases: [] } }, closeOk] } });
    await R.executeSelection({ t: T, j: J, target, selection: J.resolveNativeSelection({ group: 'stress' }), phase: 'run', journal: null, journalPath: path.join(dir, 'm.json.journal.json'), receiptPath: path.join(dir, 'm.json.receipt.json'), deps });
    assert.ok(!log.includes('forward-start'));
  });
});

// ------------------------------------------------------------------ R12-04 corrections (single finalization, journal, stop, shared gate)

describe('R12-04 corrections: live-holder finalization, journal refusal, forward stop, shared gate', () => {
  const uid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const okExit = { ok: true, exited: true, exitCode: 0, signal: null, reason: 'exit', uncertainRemote: false };
  const closeOk = { type: 'worker-close', outcome: { ok: true } };
  const cpOf = (CASE, phase, executorId, over = {}) => ({
    format: T.CHECKPOINT_FORMAT, selection: { kind: 'case', id: CASE }, phase, key: 'k1', namespace: 'ns', sqlStateDigest: 'd'.repeat(64), executorId, originDelta: 1, ...over,
  });
  const pauseOf = (CASE, executorId, over = {}) => ({ type: 'pause', nonce: 'N', selection: { kind: 'case', id: CASE }, phase: 'run', executorId, point: 'permit-confirmed-before-origin', seq: 1, ...over });
  const rcpt = (status, ledger) => ({ type: 'selection-receipt', receipt: { status, cases: [], ...(ledger ? { ledger } : {}) } });

  function rig(selection, worker, o = {}) {
    const { dir, target } = fixtureTarget('run');
    const log = [];
    const launches = [];
    const handles = [];
    const writes = [];
    let n = 0;
    const journalPath = path.join(dir, 'm.json.journal.json');
    const receiptPath = path.join(dir, 'm.json.receipt.json');
    const t = { ...T, writeJournalAtomic: (p, j) => { writes.push({ p, status: j.status, reason: j.reason }); return T.writeJournalAtomic(p, j); } };
    const deps = fakeDeps(log, { deps: {
      newId: () => uid((n += 1)),
      remainingMs: () => 100000,
      ...(o.forwardStopTimeoutMs ? { forwardStopTimeoutMs: o.forwardStopTimeoutMs } : {}),
      startForward: async () => {
        if (o.noHandle) return undefined;
        const h = { stops: 0 };
        handles.push(h);
        log.push('forward-start');
        return { stop: o.stop ? () => { h.stops += 1; return o.stop(); } : async () => { h.stops += 1; return { exited: true }; } };
      },
      runWorker: async (phase, executorId, extra) => {
        const idx = launches.length;
        launches.push({ phase, executorId, extra });
        log.push(`worker:${phase}`);
        return worker(idx, phase, executorId, extra, log);
      },
    } });
    const exec = (over = {}) => R.executeSelection({ t, j: J, target, selection, phase: 'run', journal: null, journalPath, receiptPath, deps, ...over });
    return { log, launches, handles, writes, exec, receiptPath, journalPath, target, deps };
  }
  const finals = (r) => r.writes.filter((w) => w.p.endsWith('.receipt.json'));

  describe('item 1: live-holder evaluates, then persists once', () => {
    const CASE = 'a4-recovery-holder-alive';
    const mk = (probeMsgs, holderMsgs) => async (idx, phase, executorId, extra) => {
      if (phase === 'run') {
        await extra.onPause(pauseOf(CASE, executorId, { checkpoint: cpOf(CASE, 'run', executorId) }));
        return { sessionNonce: 'N', result: okExit, messages: [...holderMsgs, closeOk] };
      }
      return { sessionNonce: 'P', result: okExit, messages: [...probeMsgs, closeOk] };
    };
    const zero = { originDelta: 0, permitDelta: 0 };
    const cases = [
      ['probe PASS + holder FAIL => FAIL', [rcpt('PASS', zero)], [rcpt('FAIL')], 'FAIL'],
      ['probe PASS + holder HOLD => HOLD', [rcpt('PASS', zero)], [rcpt('HOLD')], 'HOLD'],
      ['probe FAIL => FAIL', [rcpt('PASS', { originDelta: 1, permitDelta: 0 })], [rcpt('PASS')], 'FAIL'],
      ['both PASS => PASS', [rcpt('PASS', zero)], [rcpt('PASS')], 'PASS'],
    ];
    for (const [name, probe, holder, want] of cases) {
      it(name, async () => {
        const r = rig(J.resolveNativeSelection({ case: CASE }), mk(probe, holder));
        const out = await r.exec();
        assert.equal(out.output.status, want);
        const w = finals(r);
        assert.equal(w.length, 1, 'exactly one final receipt write; the probe PASS is never persisted alone');
        assert.equal(w[0].status, want);
        assert.equal(JSON.parse(readFileSync(r.receiptPath, 'utf8')).status, want);
      });
    }
  });

  describe('item 2: invalid journal refuses before derivation or launch', () => {
    it('supervisor: retained invalid journal HOLDs with no dependency call', async () => {
      const r = rig(J.resolveNativeSelection({ case: 'a2-historical-asof-filter-cursor' }), async () => { throw new Error('launched'); });
      const bad = { ...T.newJournal(r.target.manifest), phases: [ph({ endedAt: ISO(2) })] };
      const out = await r.exec({ journal: bad });
      assert.equal(out.output.reason, 'journal-invalid:journal-phase-unreceipted');
      assert.deepEqual(r.log, []);
      assert.deepEqual(r.launches, []);
    });
    it('worker host: no stopped list is derived from an invalid journal (duplicate receipt, no exit evidence)', () => {
      const { manifest } = fixtureTarget('run');
      const sel = J.resolveNativeSelection({ case: 'a2-historical-asof-filter-cursor' });
      const rc = (e, id, over = {}) => ({ executorId: e, exitReceiptId: id, phase: 'run', exitCode: 0, signal: null, manifestDigest: manifest.manifestDigest, ...over });
      const phases = [ph({ executorId: uid(1), endedAt: ISO(2) }, sel, 1), ph({ phase: 'resume', executorId: uid(2), startedAt: ISO(3) }, sel, 2)];
      const base = { ...T.newJournal(manifest), phases };
      assert.deepEqual(R.deriveStoppedExecutors(T, { ...base, executors: [rc(uid(1), uid(11))] }, sel, 1), [{ executorId: uid(1), exitReceiptId: uid(11) }]);
      assert.throws(() => R.deriveStoppedExecutors(T, { ...base, executors: [rc(uid(1), uid(11)), rc(uid(1), uid(12))] }, sel, 1), { code: 'journal-receipt-duplicate' });
      assert.throws(() => R.deriveStoppedExecutors(T, { ...base, executors: [rc(uid(1), uid(11), { exitCode: null })] }, sel, 1), { code: 'journal-exit-evidence' });
      assert.throws(() => R.deriveStoppedExecutors(T, { ...base, executors: [rc(uid(3), uid(11))] }, sel, 1), { code: 'journal-receipt-orphan' });
      assert.throws(() => R.deriveStoppedExecutors(T, { ...base, executors: [rc(uid(1), uid(11))] }, sel, 0), { code: 'journal-phase-unclosed' });
    });
  });

  describe('item 3: stopOnce caches the in-flight promise', () => {
    const CASE = 'a4-recovery-returned-holder';
    const worker = (concurrent) => async (idx, phase, executorId, extra) => {
      if (phase === 'run') {
        const p = extra.onPause(pauseOf(CASE, executorId));
        if (!concurrent) await p;
        return { sessionNonce: 'N', result: okExit, messages: [{ type: 'checkpoint', nonce: 'N', executorId, checkpoint: cpOf(CASE, 'run', executorId, { holderState: 'returned' }) }, closeOk] };
      }
      return { sessionNonce: 'N2', result: okExit, messages: [rcpt('PASS'), closeOk] };
    };
    it('a second caller while the first stop is in flight awaits the same stop; the handle stops once', async () => {
      const r = rig(J.resolveNativeSelection({ case: CASE }), worker(true), { stop: () => new Promise((res) => setTimeout(() => res({ exited: true }), 30)) });
      const out = await r.exec();
      assert.equal(r.handles[0].stops, 1);
      assert.notEqual(out.output.reason, 'forward-exit-not-observed');
    });
    it('a never-resolving stop is an unobserved exit: HOLD, no release, no next worker', async () => {
      const r = rig(J.resolveNativeSelection({ case: CASE }), worker(false), { stop: () => new Promise(() => {}), forwardStopTimeoutMs: 20 });
      const out = await r.exec();
      assert.equal(out.output.status, 'HOLD');
      assert.equal(out.output.reason, 'forward-exit-not-observed');
      assert.equal(r.handles[0].stops, 1);
      assert.deepEqual(r.launches.map((l) => l.phase), ['run']);
    });
    it('a missing handle HOLDs before any worker is launched', async () => {
      const r = rig(J.resolveNativeSelection({ case: 'a2-historical-asof-filter-cursor' }), async () => { throw new Error('launched'); }, { noHandle: true });
      const out = await r.exec();
      assert.equal(out.output.status, 'HOLD');
      assert.equal(out.output.reason, 'forward-handle-missing');
      assert.deepEqual(r.launches, []);
    });
    it('a stop that throws or reports exited:false is HOLD', async () => {
      for (const stop of [() => { throw new Error('x'); }, async () => ({ exited: false }), async () => undefined]) {
        const out = await rig(J.resolveNativeSelection({ case: 'a2-historical-asof-filter-cursor' }), async () => ({ result: okExit, messages: [rcpt('PASS'), closeOk] }), { stop }).exec();
        assert.equal(out.output.reason, 'forward-exit-not-observed');
      }
    });
  });

  describe('item 4: one shared gate across ordinary, custody and journey modes', () => {
    const restartAt = J.JOURNEY_STEPS.findIndex((d) => d.id === 'restart');
    const stepsOf = (a, b, failId) => J.JOURNEY_STEPS.slice(a, b).map((d) => stepReceipt(d.id, d.id === failId ? 'FAIL' : 'PASS'));
    // each mode: the FINAL worker's messages are produced by `fin(failed)`; `mut` then corrupts that worker's return.
    const modes = {
      ordinary: {
        selection: () => J.resolveNativeSelection({ case: 'a2-historical-asof-filter-cursor' }),
        worker: (fin) => async () => fin(),
        fin: (failed) => [rcpt(failed ? 'FAIL' : 'PASS')],
        dup: (msgs) => [...msgs, msgs[0]],
      },
      custody: {
        selection: () => J.resolveNativeSelection({ case: 'a4-recovery-stopped-holder' }),
        worker: (fin) => async (idx, phase, executorId) => (phase === 'run'
          ? { sessionNonce: 'N1', result: okExit, messages: [{ type: 'checkpoint', nonce: 'N1', executorId, checkpoint: cpOf('a4-recovery-stopped-holder', 'run', executorId) }, closeOk] }
          : fin()),
        fin: (failed) => [rcpt(failed ? 'FAIL' : 'PASS')],
        dup: (msgs) => [...msgs, msgs[0]],
      },
      journey: {
        selection: () => J.resolveNativeSelection({ group: 'journey' }),
        worker: (fin) => async (idx, phase) => (phase === 'run'
          ? { result: okExit, messages: [{ type: 'journey-segment', segment: 'pre-restart', steps: stepsOf(0, restartAt), restartRequired: true }, closeOk] }
          : fin()),
        fin: (failed) => [{ type: 'journey-segment', segment: 'post-restart', steps: stepsOf(restartAt + 1, J.JOURNEY_STEPS.length, failed ? J.JOURNEY_STEPS[restartAt + 1].id : undefined), restartRequired: false }],
        dup: (msgs) => [...msgs, msgs[0]],
      },
    };
    const finalWorker = (mode, failed, how) => () => {
      const m = modes[mode];
      let msgs = m.fin(failed);
      let extra = {};
      if (how === 'duplicate') msgs = m.dup(msgs);
      if (how === 'poison') extra = { ipcRefusals: ['wrong-nonce'], poisoned: true };
      return { sessionNonce: 'N2', result: okExit, messages: how === 'no-close' ? msgs : [...msgs, closeOk], ...extra };
    };
    for (const mode of Object.keys(modes)) {
      it(`${mode}: baseline PASS`, async () => {
        const r = rig(modes[mode].selection(), modes[mode].worker(finalWorker(mode, false, 'none')));
        assert.equal((await r.exec()).output.status, 'PASS');
      });
      for (const [how, reason] of [['poison', /^ipc-refused:wrong-nonce$/], ['duplicate', /^duplicate-receipt:/], ['no-close', /^worker-close-evidence-missing$/]]) {
        it(`${mode}: ${how} never PASSes (HOLD) and an observed FAIL stays FAIL`, async () => {
          const held = await rig(modes[mode].selection(), modes[mode].worker(finalWorker(mode, false, how))).exec();
          assert.equal(held.output.status, 'HOLD');
          assert.match(held.output.reason, reason);
          assert.notEqual(held.exitCode, 0);
          const failed = await rig(modes[mode].selection(), modes[mode].worker(finalWorker(mode, true, how))).exec();
          assert.equal(failed.output.status, 'FAIL');
          assert.match(failed.output.reason, reason);
          assert.equal(failed.exitCode, 16);
        });
      }
    }
  });
});
