/**
 * Offline proof for the native runner wiring (LIB-E1-12 T04 part c). Fake dependencies and local node
 * children only: no network, Docker, Kubernetes or PostgreSQL. None of this is a native result.
 */
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdtempSync, realpathSync, writeFileSync, readFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { spawnSync } from 'node:child_process';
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

function fixtureTarget(phase = 'run') {
  const dir = tmp();
  const credsPath = path.join(dir, 'creds.json');
  writeFileSync(credsPath, JSON.stringify({ postgresPassword: 'pw', storage: [{ scopeId: SCOPE, accessKeyId: 'ak', secretAccessKey: 'sk' }] }), { mode: 0o600 });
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
      scopes: [{ scopeId: SCOPE, bucket: `lib-${NONCE}-00`, region: 'us-east-1', endpoint: 'http://127.0.0.1:19000', namespaceDigest: 'c'.repeat(64) }],
    },
    credentialsFile: credsPath,
    resource: { postgresMemoryBytes: 2 * 1024 ** 3, postgresDiskBytes: 8 * 1024 ** 3, storageMemoryBytes: 768 * 1024 ** 2, storageDiskBytes: 2 * 1024 ** 3 },
    permissions: { preflight: true, migrate: true, run: true, restart: true },
  };
  const manifest = { ...body, manifestDigest: T.computeManifestDigest(body) };
  return { dir, manifest, target: T.authorizeTarget(manifest, phase, { hasJournal: phase === 'resume' }) };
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
    namespaces: { original: [], swapped: [] }, originCounts,
    openSql: async () => ({ query: async () => ({ rows: [] }), close: async () => {} }),
  });

  it('A2 case with seed-unimplemented => HOLD with that reason even if counts are readable', async () => {
    const { target } = fixtureTarget();
    const host = hostOf(target, async () => ({}));
    const sel = J.resolveNativeSelection({ case: 'a2-historical-asof-filter-cursor' });
    const receipt = await J.runNativeSelection(sel, { host, sourceSha: SHA, now: () => 1 });
    assert.equal(receipt.status, 'HOLD');
    const [c] = receipt.cases;
    assert.equal(c.status, 'HOLD');
    assert.match(c.reason, /^hold:seed-unimplemented:seedHistory$/);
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
      phase: 'run', selection: J.resolveNativeSelection({ case: 'a2-historical-asof-filter-cursor' }), sourceSha: SHA, now: () => 1,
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
    assert.equal(seg.steps[0].reason, 'no-executor');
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
    startForward: async () => { log.push('forward-start'); return { stop: () => log.push('forward-stop') }; },
    restart: async (labelPhase) => { log.push(`restart:${labelPhase}`); return { commands: ['kubectl patch', 'kubectl rollout status'], patched: true }; },
    runWorker: async (workerPhase) => {
      log.push(`worker:${workerPhase}`);
      const messages = over.messages?.[workerPhase] ?? [];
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
