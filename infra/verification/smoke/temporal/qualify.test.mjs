import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import {
  MAX_RECORDS,
  custodyVerdict,
  inspectCustodyJournal,
  main,
  openCustodyJournal,
  validateCustodyPath,
} from './qualify.mjs';
import { REQUIRED_CASES, RESOURCE, SCOPE_NAME, buildSpan, hex } from '../../../../packages/foundation/temporal-runtime/verification/traces.mjs';
import { runProbeQualification } from '../../../../packages/foundation/temporal-runtime/verification/qualification.mjs';
import { createHarness, settledStatus, validateQualificationEnv } from '../../../../packages/ai/agent-core/verification/qualification.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const runnerPath = join(here, 'qualify.mjs');
const SHA = 'a'.repeat(40);
const ATTEMPT = 'b'.repeat(32);
const NAMESPACE = `offscreen-agent-poc-${ATTEMPT}`;
const TARGET = Object.freeze({ ok: true, profileId: 'dev', clusterName: 'c', contextName: 'ctx', port: 6443, baselineUid: 'uid-1' });

function privateDir() {
  const dir = mkdtempSync(join(tmpdir(), 'e1-custody-'));
  chmodSync(dir, 0o700);
  return dir;
}

function baseEnv(dir) {
  return {
    E1_QUALIFY: '1',
    OFFSCREEN_DURABLE_EXECUTION_PROOF: 'authorized',
    POC_TEMPORAL_ADDRESS: '127.0.0.1:7233',
    E1_SOURCE_SHA: SHA,
    E1_CUSTODY_PATH: join(dir, 'custody.jsonl'),
  };
}

function rows(path) {
  return readFileSync(path, 'utf8').trim().split('\n').map((line) => JSON.parse(line));
}

/** Fake owner library; every call is counted so refusal tests can prove nothing was reached. */
function makeLib(over = {}) {
  const calls = { target: 0, create: [], assert: 0, probe: [], agent: [], negative: [], order: [] };
  const lib = {
    validateEnv: validateQualificationEnv,
    NamespaceError: class extends Error {
      constructor(code, residualName) {
        super(code);
        this.code = code;
        this.residualName = residualName ?? null;
      }
    },
    assertPlatformTarget: () => {
      calls.target += 1;
      return { ...TARGET };
    },
    createNamespace: (profile, name, options) => {
      calls.create.push({ profile, name, options });
      calls.order.push('create');
      return Object.freeze({ profileId: 'dev', name, id: 'ns-id', retentionSeconds: 86400, target: Object.freeze({ ...TARGET }), attemptId: 'x' });
    },
    assertAdmission: (admission) => {
      calls.assert += 1;
      calls.order.push('recheck');
      return admission;
    },
    runProbe: async (admission) => {
      calls.probe.push(admission);
      calls.order.push('probe');
      return { status: 'passed' };
    },
    runAgent: async (admission) => {
      calls.agent.push(admission);
      calls.order.push('agent');
      return { status: 'pass' };
    },
    runProbeExporterNegative: async (admission, options, deps) => {
      calls.negative.push({ admission, deps });
      calls.order.push('negative');
      return { status: 'passed' };
    },
    ...over,
  };
  return { lib, calls };
}

async function run(env, lib, extra = {}) {
  const lines = [];
  const code = await main(env, {
    stdout: (line) => lines.push(line),
    argv: [],
    lib,
    git: (args) => (args[0] === 'rev-parse' ? `${SHA}\n` : ''),
    randomUUID: () => `${ATTEMPT.slice(0, 8)}-${ATTEMPT.slice(8, 12)}-${ATTEMPT.slice(12, 16)}-${ATTEMPT.slice(16, 20)}-${ATTEMPT.slice(20)}`,
    now: () => '2026-11-28T00:00:00.000Z',
    ...extra,
  });
  assert.equal(lines.length, 1, 'exactly one JSON summary line');
  return { code, summary: JSON.parse(lines[0]) };
}

test('import is side-effect free and raw direct invocation refuses before any command', () => {
  const bare = spawnSync(process.execPath, [runnerPath], { encoding: 'utf8', timeout: 10_000, env: { PATH: process.env.PATH } });
  assert.equal(bare.status, 1);
  assert.deepEqual(JSON.parse(bare.stdout), { status: 'refused', reason: 'opt-in-required' });
  const extra = spawnSync(process.execPath, [runnerPath, '--namespace', 'x'], { encoding: 'utf8', timeout: 10_000, env: { PATH: process.env.PATH } });
  assert.equal(extra.status, 1);
  assert.equal(JSON.parse(extra.stdout).reason, 'arguments-refused');
});

test('both package qualify scripts route to the common runner', () => {
  for (const pkg of ['packages/foundation/temporal-runtime', 'packages/ai/agent-core']) {
    const root = join(here, '../../../..', pkg);
    const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
    assert.equal(manifest.scripts.qualify, 'node ../../../infra/verification/smoke/temporal/qualify.mjs');
    assert.equal(join(root, '../../../infra/verification/smoke/temporal/qualify.mjs'), runnerPath);
  }
});

test('invalid authorization, credential, dirty tree, address, sha, path: nothing is created or contacted', async () => {
  const dir = privateDir();
  const env = baseEnv(dir);
  const refusals = [
    [{ ...env, E1_QUALIFY: undefined }, 'opt-in-required'],
    [{ ...env, OFFSCREEN_DURABLE_EXECUTION_PROOF: 'yes' }, 'proof-authorization-required'],
    [{ ...env, POC_NAMESPACE: 'offscreen-agent-poc-12345678' }, 'namespace-supplied'],
    [{ ...env, POC_TEMPORAL_ADDRESS: '127.0.0.1:7234' }, 'address-required'],
    [{ ...env, POC_TEMPORAL_ADDRESS: 'localhost:7233' }, 'address-required'],
    [{ ...env, E1_SOURCE_SHA: 'A'.repeat(40) }, 'source-sha-invalid'],
    [{ ...env, E1_SOURCE_SHA: 'a'.repeat(39) }, 'source-sha-invalid'],
    [{ ...env, E1_TRACE: '2' }, 'trace-invalid'],
    [{ ...env, E1_CUSTODY_PATH: undefined }, 'custody-path-required'],
    [{ ...env, OPENAI_API_KEY: 'x' }, 'credential-refused'],
    [{ ...env, OTEL_EXPORTER_OTLP_ENDPOINT: 'http://x' }, 'credential-refused'],
    [{ ...env, E1_CUSTODY_PATH: 'relative/custody.jsonl' }, 'custody-unavailable'],
    [{ ...env, E1_CUSTODY_PATH: join(dir, 'missing-parent', 'custody.jsonl') }, 'custody-unavailable'],
  ];
  for (const [candidate, reason] of refusals) {
    const { lib, calls } = makeLib();
    const { code, summary } = await run(candidate, lib);
    assert.equal(code, 1, reason);
    assert.deepEqual(summary, { status: 'refused', reason });
    assert.deepEqual([calls.target, calls.create.length, calls.assert, calls.probe.length, calls.agent.length], [0, 0, 0, 0, 0], reason);
  }
  // dirty candidate and sha mismatch
  for (const [git, reason] of [
    [(args) => (args[0] === 'rev-parse' ? `${SHA}\n` : ' M file\n'), 'source-dirty'],
    [(args) => (args[0] === 'rev-parse' ? `${'c'.repeat(40)}\n` : ''), 'source-sha-mismatch'],
    [() => {
      throw new Error('git failed');
    }, 'source-unverifiable'],
  ]) {
    const { lib, calls } = makeLib();
    const { code, summary } = await run(env, lib, { git });
    assert.equal(code, 1);
    assert.equal(summary.reason, reason);
    assert.equal(calls.create.length + calls.target, 0);
  }
  // none of the refusals created the custody file
  assert.throws(() => readFileSync(env.E1_CUSTODY_PATH));
});

test('custody path refusals: existing file, symlink directory, group-writable parent, foreign owner', () => {
  const dir = privateDir();
  const file = join(dir, 'custody.jsonl');
  writeFileSync(file, 'x');
  assert.throws(() => validateCustodyPath(file), /file-exists/);
  const link = join(privateDir(), 'link');
  symlinkSync(dir, link);
  assert.throws(() => validateCustodyPath(join(link, 'new.jsonl')), /parent-not-directory/);
  const open = privateDir();
  chmodSync(open, 0o770);
  assert.throws(() => validateCustodyPath(join(open, 'new.jsonl')), /parent-not-private/);
  assert.throws(() => validateCustodyPath(join(dir, 'new.jsonl'), { uid: (process.getuid?.() ?? 0) + 1 }), /parent-not-owned/);
  assert.throws(() => validateCustodyPath(join(dir, 'new.txt')), /path-invalid/);
  // the dangling symlink file itself is refused by lstat (exists)
  const dangling = join(dir, 'dangling.jsonl');
  symlinkSync(join(dir, 'nowhere'), dangling);
  assert.throws(() => validateCustodyPath(dangling), /file-exists/);
});

test('strict admission refusal: intent and refusal journaled, residual reported, no consumers, no retry', async () => {
  const dir = privateDir();
  const env = baseEnv(dir);
  const { lib, calls } = makeLib();
  lib.createNamespace = (profile, name) => {
    calls.create.push(name);
    throw new lib.NamespaceError('create-uncertain', name);
  };
  const { code, summary } = await run(env, lib);
  assert.equal(code, 1);
  assert.equal(summary.reason, 'create-uncertain');
  assert.equal(summary.residualNamespace, NAMESPACE);
  assert.equal(calls.create.length, 1);
  assert.equal(calls.assert + calls.probe.length + calls.agent.length, 0);
  const written = rows(env.E1_CUSTODY_PATH);
  assert.deepEqual(written.map((row) => row.event), ['namespace-intent', 'namespace-refused', 'final']);
  assert.equal(written[1].operationId, 1);
  assert.equal(written[1].residualName, NAMESPACE);
  assert.equal(written[0].namespace, NAMESPACE);
  assert.equal(written[0].sourceSha, SHA);
  assert.equal(written[0].attemptId, ATTEMPT);
  assert.equal(written[2].nativeStatus, 'failed');
  const inspected = inspectCustodyJournal(env.E1_CUSTODY_PATH);
  assert.equal(inspected.status, 'complete');
  assert.equal(custodyVerdict(inspected), false);
});

test('an unknown owner exception is treated as a potential residual; target failure creates nothing', async () => {
  const dir = privateDir();
  const { lib } = makeLib();
  lib.createNamespace = () => {
    throw new Error('kubectl exploded with /secret/path');
  };
  const { summary } = await run(baseEnv(dir), lib);
  assert.equal(summary.reason, 'owner-error');
  assert.equal(summary.residualNamespace, NAMESPACE);
  assert.ok(!JSON.stringify(summary).includes('secret'));

  const other = privateDir();
  const second = makeLib();
  second.lib.assertPlatformTarget = () => {
    throw new Error('unverified');
  };
  const result = await run(baseEnv(other), second.lib);
  assert.equal(result.summary.reason, 'target-unverified');
  assert.equal(second.calls.create.length, 0);
});

test('successful route shares the SAME admitted object, creates once, rechecks around each consumer', async () => {
  const dir = privateDir();
  const env = { ...baseEnv(dir), E1_TRACE: '1' };
  const fixture = traceFixture();
  const { lib, calls } = makeLib(fixture.libOver({
    runProbe: async (admission) => { calls0.probe.push(admission); calls0.order.push('probe'); return (await fixture.libOver().runProbe()); },
    runAgent: async (admission) => { calls0.agent.push(admission); calls0.order.push('agent'); return (await fixture.libOver().runAgent()); },
    runProbeExporterNegative: async (admission, options, deps) => { calls0.negative.push({ admission, deps }); calls0.order.push('negative'); return { status: 'passed', trace: { status: 'export-failed', queried: false } }; },
  }));
  const calls0 = calls;
  const { code, summary } = await run(env, lib, { queryFetch: fixture.fetch() });
  assert.equal(code, 0);
  assert.equal(summary.telemetryStatus, 'backend-verified');
  assert.equal(summary.status, 'passed');
  assert.equal(calls.create.length, 1);
  assert.deepEqual(calls.create[0].options, { authorized: true, retentionDays: 1, expectedTarget: TARGET });
  assert.equal(calls.create[0].name, NAMESPACE);
  assert.equal(calls.probe[0], calls.agent[0]);
  assert.equal(calls.agent[0], calls.negative[0].admission);
  assert.equal(calls.negative[0].admission.name, NAMESPACE);
  assert.equal(typeof calls.negative[0].deps.fetch, 'function');
  await assert.rejects(calls.negative[0].deps.fetch(), /exporter-unavailable/);
  assert.deepEqual(calls.order, ['create', 'recheck', 'probe', 'recheck', 'agent', 'recheck', 'negative', 'recheck']);
  const written = rows(env.E1_CUSTODY_PATH);
  assert.deepEqual(written.map((row) => row.event), ['namespace-intent', 'namespace-admitted', 'final']);
  assert.equal(written[1].operationId, 1);
  assert.equal(written[1].namespaceId, 'ns-id');
  assert.equal(written[1].targetUnchanged, true);
  assert.equal(written[2].nativeStatus, 'passed');
  assert.equal(custodyVerdict(inspectCustodyJournal(env.E1_CUSTODY_PATH)), true);
  assert.equal(summary.trace, 'enabled');
  assert.equal(summary.backend.calls, 5);
  assert.equal(summary.suites.probe.trace.cases[0].spans, undefined);
});

test('trace disabled omits the exporter-negative case; a consumer failure stops later suites', async () => {
  const dir = privateDir();
  const { lib, calls } = makeLib();
  const ok = await run(baseEnv(dir), lib);
  assert.equal(ok.code, 0);
  assert.equal(calls.negative.length, 0);

  const failing = makeLib();
  failing.lib.runProbe = async () => ({ status: 'failed' });
  const failure = await run(baseEnv(privateDir()), failing.lib);
  assert.equal(failure.code, 1);
  assert.equal(failing.calls.agent.length, 0);

  const thrown = makeLib();
  thrown.lib.runProbe = async () => {
    throw new Error('admission-refused');
  };
  assert.equal((await run(baseEnv(privateDir()), thrown.lib)).code, 1);
  assert.equal(thrown.calls.agent.length, 0);
});

test('a failed recheck, a substituted recheck result, and a suite ceiling never start the consumer', async () => {
  for (const make of [
    (lib) => {
      lib.assertAdmission = () => {
        throw new Error('target-drift');
      };
    },
    (lib) => {
      lib.assertAdmission = () => ({});
    },
  ]) {
    const { lib, calls } = makeLib();
    make(lib);
    const { code, summary } = await run(baseEnv(privateDir()), lib);
    assert.equal(code, 1);
    assert.equal(summary.suites.probe.status, 'not-started');
    assert.equal(calls.probe.length + calls.agent.length, 0);
  }
  const hang = makeLib();
  hang.lib.runProbe = () => new Promise(() => undefined);
  const { code, summary } = await run(baseEnv(privateDir()), hang.lib, { suiteCeilingMs: 20, ceilingCleanupMs: 20 });
  assert.equal(code, 1);
  assert.equal(summary.suites.probe.reason, 'suite-ceiling');
});

test('final admission recheck failure fails an otherwise passed run', async () => {
  const { lib } = makeLib();
  let count = 0;
  lib.assertAdmission = (admission) => {
    count += 1;
    if (count === 3) throw new Error('target-drift');
    return admission;
  };
  const { code, summary } = await run(baseEnv(privateDir()), lib);
  assert.equal(code, 1);
  assert.equal(summary.reason, 'final-admission-recheck-failed');
});

test('journal write failure before creation performs no create; failure after keeps no further work', async () => {
  const dir = privateDir();
  const { lib, calls } = makeLib();
  const io = { write: () => { throw new Error('disk'); } };
  const { code, summary } = await run(baseEnv(dir), lib, { io });
  assert.equal(code, 1);
  assert.equal(summary.reason, 'custody-write-failed');
  assert.equal(calls.create.length, 0);
  assert.equal(summary.journal.status, 'failed');
});

// ---------------------------------------------------------------------------------------------------------------
// Real consumers with fake hosts: pre-mutation ordering, endpoint identity, journal-failure behavior
// ---------------------------------------------------------------------------------------------------------------

const admission = Object.freeze({ name: NAMESPACE, id: 'ns-id' });
const options = (rec) => ({ address: '127.0.0.1:7233', recordCustody: rec, attemptId: ATTEMPT });

function fakeHost(log, { ns = { namespaceInfo: { name: NAMESPACE, id: 'ns-id' }, config: { workflowExecutionRetentionTtl: { seconds: 86400 } } }, startDelay, neverSettle = false, unknownStatus = null } = {}) {
  const cancelledRuns = new Set();
  return {
    client: {
      workflowService: { describeNamespace: async () => ns },
      workflow: {
        start: async (type, opts) => {
          log.push(`native-start:${opts.workflowId}`);
          if (startDelay) await startDelay;
          return { firstExecutionRunId: 'run-1' };
        },
        getHandle: (workflowId, runId) => ({
          describe: async () => ({ workflowId, runId, status: { name: unknownStatus ?? (cancelledRuns.has(runId) && !neverSettle ? 'CANCELLED' : 'RUNNING') } }),
          result: async () => {
            throw new Error('stop here');
          },
          fetchHistory: async () => ({ events: [] }),
          cancel: async () => {
            log.push(`native-cancel:${runId}`);
            cancelledRuns.add(runId);
          },
          signal: async () => undefined,
        }),
      },
    },
    startWorker: async () => {
      log.push('native-worker');
      return { termination: new Promise(() => undefined) };
    },
    stopWorker: async () => {
      log.push('native-stop');
    },
    close: async () => {
      log.push('native-close');
    },
  };
}

function recorder(log, failOn) {
  const captured = [];
  const rec = (row) => {
    if (failOn?.(row)) throw new Error('disk full /secret');
    captured.push(row);
    log.push(`rec:${row.event}${row.outcome ? `:${row.outcome}` : ''}${row.kind ? `:${row.kind}` : ''}`);
    return captured.length;
  };
  return { rec, captured };
}

test('plain consumer: intent precedes every native call, ack precedes use, cleanup is journaled', async () => {
  const log = [];
  const { rec, captured } = recorder(log);
  const receipt = await runProbeQualification(admission, options(rec), { assertAdmission: (a) => a, openHost: async () => fakeHost(log) });
  assert.equal(receipt.status, 'failed');
  const index = (entry) => log.indexOf(entry);
  assert.ok(index('rec:worker-start-intent') < index('native-worker'));
  assert.ok(index('native-worker') < index('rec:worker-start-result:started'));
  const start = log.findIndex((entry) => entry.startsWith('native-start:'));
  assert.ok(index('rec:workflow-start-intent:fresh') < start);
  assert.ok(start < index('rec:workflow-start-result:acknowledged'));
  assert.ok(index('rec:workflow-start-result:acknowledged') < index('rec:cleanup-intent'));
  const ack = captured.find((row) => row.event === 'workflow-start-result');
  assert.equal(ack.runId, 'run-1');
  assert.equal(ack.operationId, captured.findIndex((row) => row.event === 'workflow-start-intent') + 1);
  // the failed case leaves an owned open run: cancelled by exact handle before the host closes
  assert.ok(index('rec:cleanup-intent') < index('native-cancel:run-1'));
  assert.ok(index('native-cancel:run-1') < index('native-close'));
  assert.ok(captured.some((row) => row.event === 'cleanup-result' && row.target === 'host' && row.outcome === 'settled'));
  assert.ok(captured.every((row) => !('error' in row) && row.consumer === 'probe' && row.namespaceId === 'ns-id'));
});

test('plain consumer: a failed intent append precludes the native start and later starts', async () => {
  const log = [];
  const { rec } = recorder(log, (row) => row.event === 'workflow-start-intent');
  const receipt = await runProbeQualification(admission, options(rec), { assertAdmission: (a) => a, openHost: async () => fakeHost(log) });
  assert.equal(receipt.status, 'failed');
  assert.match(receipt.failure, /custody-journal-failed/);
  assert.ok(!log.some((entry) => entry.startsWith('native-start:')));
  assert.ok(!JSON.stringify(receipt).includes('secret'));
  assert.ok(log.includes('native-close'));
});

test('plain consumer: a failed ack append still retains and cleans the acknowledged run, starts nothing more', async () => {
  const log = [];
  const { rec } = recorder(log, (row) => row.event === 'workflow-start-result' && row.outcome === 'acknowledged');
  const receipt = await runProbeQualification(admission, options(rec), { assertAdmission: (a) => a, openHost: async () => fakeHost(log) });
  assert.equal(receipt.status, 'failed');
  assert.equal(log.filter((entry) => entry.startsWith('native-start:')).length, 1);
  assert.ok(log.includes('native-cancel:run-1'));
});

test('plain consumer: mismatched SDK namespace never reaches a Worker or journal a worker start', async () => {
  for (const ns of [
    { namespaceInfo: { name: NAMESPACE, id: 'other' }, config: { workflowExecutionRetentionTtl: { seconds: 86400 } } },
    { namespaceInfo: { name: 'other', id: 'ns-id' }, config: { workflowExecutionRetentionTtl: { seconds: 86400 } } },
  ]) {
    const log = [];
    const { rec, captured } = recorder(log);
    const receipt = await runProbeQualification(admission, options(rec), { assertAdmission: (a) => a, openHost: async () => fakeHost(log, { ns }) });
    assert.equal(receipt.status, 'failed');
    assert.ok(!log.includes('native-worker'));
    assert.ok(!captured.some((row) => row.event === 'worker-start-intent'));
  }
});

test('Agent consumer: intent precedes native start and Worker, ack precedes exposure, replacement rechecks', async () => {
  const log = [];
  const { rec, captured } = recorder(log);
  let rechecks = 0;
  const harness = await createHarness(admission, options(rec), {
    assertAdmission: (a) => {
      rechecks += 1;
      return a;
    },
    openHost: async () => fakeHost(log),
    verifyNamespace: async () => undefined,
  });
  await harness.startWorker();
  const started = await harness.startRaw({ missionId: 'm' }, 'wf-1');
  assert.equal(started.runId, 'run-1');
  const index = (entry) => log.indexOf(entry);
  assert.ok(index('rec:worker-start-intent') < index('native-worker'));
  assert.ok(index('native-worker') < index('rec:worker-start-result:started'));
  assert.ok(index('rec:workflow-start-intent:fresh') < index('native-start:wf-1'));
  assert.ok(index('native-start:wf-1') < index('rec:workflow-start-result:acknowledged'));
  const before = rechecks;
  await harness.stopWorker();
  await harness.startWorker();
  assert.equal(rechecks, before + 1, 'recheck before the replacement Worker only');
  assert.ok(index('native-stop') < log.lastIndexOf('rec:worker-start-intent'));
  assert.ok(captured.some((row) => row.event === 'cleanup-intent' && row.target === 'worker'));
  await harness.close();
  assert.ok(index('rec:cleanup-intent') > 0 && log.indexOf('native-cancel:run-1') < log.indexOf('native-close'));
});

test('Agent consumer: failed intent or ack append stops new starts, keeps acknowledged handle, still cleans up', async () => {
  const log = [];
  const intentFail = recorder(log, (row) => row.event === 'workflow-start-intent');
  const harness = await createHarness(admission, options(intentFail.rec), {
    assertAdmission: (a) => a, openHost: async () => fakeHost(log), verifyNamespace: async () => undefined,
  });
  await assert.rejects(harness.startRaw({}, 'wf-a'), /custody-journal-failed/);
  assert.ok(!log.some((entry) => entry.startsWith('native-start:')));
  await harness.close();

  const ackLog = [];
  const ackFail = recorder(ackLog, (row) => row.event === 'workflow-start-result' && row.outcome === 'acknowledged');
  const second = await createHarness(admission, options(ackFail.rec), {
    assertAdmission: (a) => a, openHost: async () => fakeHost(ackLog), verifyNamespace: async () => undefined,
  });
  await assert.rejects(second.startRaw({}, 'wf-b'), /custody-journal-failed/);
  assert.equal(second.handle('wf-b') !== undefined, true, 'acknowledged owned handle retained in memory');
  await assert.rejects(second.startRaw({}, 'wf-c'), /custody-journal-failed/);
  assert.equal(ackLog.filter((entry) => entry.startsWith('native-start:')).length, 1);
  await second.close();
  assert.ok(ackLog.includes('native-cancel:run-1'));
  assert.equal(second.custodyFailure() instanceof Error, true);
});

// ---------------------------------------------------------------------------------------------------------------
// Journal discipline and interrupted-child survival
// ---------------------------------------------------------------------------------------------------------------

function newJournal(dir, io) {
  return openCustodyJournal({ path: join(dir, 'custody.jsonl'), sourceSha: SHA, attemptId: ATTEMPT, now: () => 't', io });
}

test('journal: exclusive private create, one fsync per record, bounded fields, never reused or truncated', () => {
  const dir = privateDir();
  let syncs = 0;
  const journal = newJournal(dir, { sync: () => { syncs += 1; } });
  assert.equal(journal.append({ event: 'namespace-intent', namespace: NAMESPACE, retentionDays: 1 }), 1);
  assert.equal(syncs, 1);
  assert.equal(statSync(join(dir, 'custody.jsonl')).mode & 0o777, 0o600);
  assert.throws(() => newJournal(dir), /file-exists/);
  assert.equal(rows(join(dir, 'custody.jsonl')).length, 1);
  assert.throws(() => journal.append({ event: 'namespace-admitted', operationId: 99 }), /unbound-result/);
  assert.throws(() => journal.append({ event: 'final' }), /append-after-failure/, 'after a failed append nothing more is written');
  journal.close();
});

test('journal: rejects secrets-shaped, unknown, reserved fields and caps record count', () => {
  for (const row of [
    { event: 'cleanup-intent', error: 'boom' },
    { event: 'cleanup-intent', env: 'x' },
    { event: 'cleanup-intent', sequence: 5 },
    { event: 'cleanup-intent', target: 'a\nb' },
    { event: 'cleanup-intent', target: 'x'.repeat(201) },
    { event: 'nope' },
  ]) {
    const journal = newJournal(privateDir(), { sync: () => undefined });
    assert.throws(() => journal.append(row), /custody-journal/);
    journal.close();
  }
  const journal = newJournal(privateDir(), { sync: () => undefined });
  for (let count = 0; count < MAX_RECORDS; count += 1) journal.append({ event: 'worker-start-intent', consumer: 'probe', queue: 'q', generation: 1 });
  assert.throws(() => journal.append({ event: 'worker-start-intent' }), /record-cap|append-after-failure/);
  journal.close();
});

test('interrupted owned child: durable prefix survives, no final, unpaired Workflow intent is uncertain, never PASS', async () => {
  const dir = privateDir();
  const path = join(dir, 'custody.jsonl');
  const script = `
    import { openCustodyJournal } from ${JSON.stringify(new URL('./qualify.mjs', import.meta.url).href)};
    const journal = openCustodyJournal({ path: process.argv[1], sourceSha: ${JSON.stringify(SHA)}, attemptId: ${JSON.stringify(ATTEMPT)} });
    const intent = journal.append({ event: 'namespace-intent', namespace: ${JSON.stringify(NAMESPACE)}, retentionDays: 1 });
    journal.append({ event: 'namespace-admitted', operationId: intent, namespaceId: 'ns-id' });
    journal.append({ event: 'workflow-start-intent', consumer: 'probe', queue: 'q', workflowId: 'wf-1', kind: 'fresh' });
    process.stdout.write('ready\\n');
    setInterval(() => undefined, 1000);
  `;
  const child = spawn(process.execPath, ['--input-type=module', '-e', script, path], {
    env: { PATH: process.env.PATH },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const exited = new Promise((resolve) => child.once('exit', (code, signal) => resolve({ code, signal })));
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('child did not become ready')), 5000);
    child.stdout.on('data', (chunk) => {
      if (String(chunk).includes('ready')) {
        clearTimeout(timer);
        resolve();
      }
    });
    child.once('exit', () => reject(new Error('child exited early')));
  });
  child.kill('SIGKILL');
  let bound;
  const outcome = await Promise.race([exited, new Promise((_, reject) => { bound = setTimeout(() => reject(new Error('child exit bound')), 5000); })]).finally(() => clearTimeout(bound));
  assert.equal(outcome.signal, 'SIGKILL');
  const written = rows(path);
  assert.deepEqual(written.map((row) => row.event), ['namespace-intent', 'namespace-admitted', 'workflow-start-intent']);
  assert.ok(written.every((row, i) => row.sequence === i + 1 && row.sourceSha === SHA && row.attemptId === ATTEMPT));
  const inspected = inspectCustodyJournal(path);
  assert.equal(inspected.status, 'incomplete');
  assert.equal(inspected.reason, 'missing-final');
  assert.deepEqual(inspected.unresolved, [3]);
  assert.equal(inspected.final, null);
  assert.equal(custodyVerdict(inspected), false);
});

test('truncated final line, sequence gap and mixed identity are incomplete, never PASS', () => {
  const dir = privateDir();
  const journal = newJournal(dir, { sync: () => undefined });
  const intent = journal.append({ event: 'namespace-intent', namespace: NAMESPACE, retentionDays: 1 });
  journal.append({ event: 'namespace-admitted', operationId: intent, namespaceId: 'ns-id' });
  journal.append({ event: 'final', nativeStatus: 'passed', telemetryStatus: 'disabled', journalStatus: 'complete', unresolved: [] });
  journal.close();
  const path = join(dir, 'custody.jsonl');
  const whole = readFileSync(path, 'utf8');
  assert.equal(custodyVerdict(inspectCustodyJournal(path)), true);

  const truncated = join(dir, 'truncated.jsonl');
  writeFileSync(truncated, whole.slice(0, whole.length - 15));
  const cut = inspectCustodyJournal(truncated);
  assert.equal(cut.status, 'incomplete');
  assert.equal(cut.reason, 'truncated-tail');
  assert.equal(custodyVerdict(cut), false);
  assert.equal(readFileSync(truncated, 'utf8'), whole.slice(0, whole.length - 15), 'inspection never modifies the file');

  const noNewline = join(dir, 'nonewline.jsonl');
  writeFileSync(noNewline, whole.trimEnd());
  assert.equal(inspectCustodyJournal(noNewline).reason, 'truncated-tail');

  const lines = whole.trim().split('\n');
  const gap = join(dir, 'gap.jsonl');
  writeFileSync(gap, `${[lines[0], lines[2]].join('\n')}\n`);
  assert.equal(inspectCustodyJournal(gap).reason, 'sequence-gap');
  const mixed = join(dir, 'mixed.jsonl');
  writeFileSync(mixed, `${[lines[0], lines[1].replace(SHA, 'f'.repeat(40)), lines[2]].join('\n')}\n`);
  assert.equal(inspectCustodyJournal(mixed).reason, 'identity-mismatch');
  const failedFinal = join(dir, 'failed.jsonl');
  writeFileSync(failedFinal, `${lines.slice(0, 2).join('\n')}\n${lines[2].replace('"passed"', '"failed"')}\n`);
  assert.equal(inspectCustodyJournal(failedFinal).status, 'complete');
  assert.equal(custodyVerdict(inspectCustodyJournal(failedFinal)), false);
  assert.equal(inspectCustodyJournal(join(dir, 'absent.jsonl')).status, 'incomplete');
});

// ---- DE-E1-02R T01: runner backend query over the five positive receipts (fake fetch only) ----
function traceFixture() {
  const receipts = REQUIRED_CASES.map((spec) => {
    const traceId = hex(16);
    const run = hex(8);
    const spans = Array.from({ length: spec.count }, (_, index) => ({
      key: `k${index}`,
      span: buildSpan({ traceId, spanId: `${String(index + 1).padStart(2, '0')}${hex(7)}`, name: 'execution.probe.start', run, startNs: '1', endNs: '2', outcome: 'ok', ...(spec.candidate ? { candidate: spec.candidate } : {}) }),
    }));
    return {
      name: spec.name, suite: spec.suite, status: 'valid', traceId, run, expected: spec.count,
      execution: { workflowId: `wf-${spec.name}`, runId: `run-${spec.name}` },
      observationKeys: [], spans, spanIds: spans.map((item) => item.span.spanId), failures: [], incomplete: [],
    };
  });
  const bodyFor = (receipt, mutate) => {
    const spans = receipt.spans.map((item) => structuredClone(item.span));
    mutate?.(spans);
    return {
      batches: [{
        resource: { attributes: Object.entries(RESOURCE).map(([key, value]) => ({ key, value: { stringValue: value } })) },
        scopeSpans: [{ scope: { name: SCOPE_NAME }, spans }],
      }],
    };
  };
  const exportsOf = (list) => list.map((item) => ({ name: item.name, status: 'exported' }));
  const probeCases = receipts.filter((item) => item.suite === 'probe');
  const agentCases = receipts.filter((item) => item.suite === 'agent');
  return {
    receipts,
    libOver: (over = {}) => ({
      runProbe: async () => ({ status: 'passed', trace: { status: 'local-valid', queried: false, cases: probeCases, exports: exportsOf(probeCases) } }),
      runAgent: async () => ({ status: 'pass', trace: { status: 'local-valid', queried: false, cases: agentCases, exports: exportsOf(agentCases) } }),
      runProbeExporterNegative: async () => ({ status: 'passed', trace: { status: 'export-failed', queried: false } }),
      ...over,
    }),
    fetch: (mutate = {}, log = []) => async (url, init) => {
      log.push({ url, method: init?.method });
      const receipt = receipts.find((item) => url.endsWith(item.traceId));
      if (!receipt) return { ok: false, status: 404, text: async () => '' };
      return { ok: true, status: 200, text: async () => JSON.stringify(bodyFor(receipt, mutate[receipt.name])) };
    },
  };
}

async function backendRun(mutate, over) {
  const fixture = traceFixture();
  const log = [];
  const env = { ...baseEnv(privateDir()), E1_TRACE: '1' };
  const { lib } = makeLib(fixture.libOver(over));
  const result = await run(env, lib, { queryFetch: fixture.fetch(mutate, log), queryDeadlineMs: 1500, queryDeps: { pollMs: 5, requestMs: 200 } });
  return { ...result, log, fixture, final: rows(env.E1_CUSTODY_PATH).at(-1) };
}

test('runner queries exactly the five positive traces by GET and verifies 28 spans; never the negative case', async () => {
  const result = await backendRun();
  assert.equal(result.code, 0);
  assert.equal(result.summary.telemetryStatus, 'backend-verified');
  assert.equal(result.final.telemetryStatus, 'backend-verified');
  assert.equal(result.log.length, 5);
  assert.ok(result.log.every((item) => item.method === 'GET'));
  assert.deepEqual(result.log.map((item) => item.url.split('/').at(-1)).sort(), result.fixture.receipts.map((item) => item.traceId).sort());
  assert.equal(result.summary.suites['exporter-negative'].trace.queried, false);
  assert.equal(result.fixture.receipts.reduce((sum, item) => sum + item.spans.length, 0), 28);
});

test('missing, wrong or duplicate backend evidence fails the joint result while native stays passed', async () => {
  const cases = {
    missing: { 'plain-normal': (spans) => spans.pop() },
    wrongName: { 'plain-retry': (spans) => { spans[0].name = 'execution.probe.result'; } },
    wrongAttribute: { 'fresh-worker': (spans) => { spans[1].attributes[1].value.stringValue = 'error'; } },
    duplicateKey: { 'plain-replacement': (spans) => { spans[0].attributes.push({ ...spans[0].attributes[0] }); } },
    duplicateSpan: { 'researcher-tool': (spans) => { spans[1] = structuredClone(spans[0]); } },
  };
  for (const [label, mutate] of Object.entries(cases)) {
    const result = await backendRun(mutate);
    assert.equal(result.code, 1, label);
    assert.equal(result.final.nativeStatus, 'passed', label);
    assert.equal(result.final.telemetryStatus, 'backend-failed', label);
    assert.equal(result.summary.status, 'failed', label);
    assert.ok(result.summary.backend.reasons.length > 0 && result.summary.backend.reasons.every((r) => r.length <= 90), label);
  }
});

test('absent backend (404) shares one deadline and never extends it per case', async () => {
  const fixture = traceFixture();
  const env = { ...baseEnv(privateDir()), E1_TRACE: '1' };
  const { lib } = makeLib(fixture.libOver());
  let calls = 0;
  const started = Date.now();
  const { code, summary } = await run(env, lib, {
    queryFetch: async () => { calls += 1; return { ok: false, status: 404, text: async () => '' }; },
    queryDeadlineMs: 300,
    queryDeps: { pollMs: 20, requestMs: 100 },
  });
  assert.equal(code, 1);
  assert.ok(Date.now() - started < 3000);
  assert.equal(summary.telemetryStatus, 'backend-failed');
  assert.ok(calls >= 5);
  assert.ok(summary.backend.reasons.some((r) => /not-found|deadline/.test(r)));
});

test('invalid receipts or failed exports are not queried; malformed receipt mapping fails closed', async () => {
  const exportFailed = traceFixture();
  const env1 = { ...baseEnv(privateDir()), E1_TRACE: '1' };
  const log = [];
  const over = exportFailed.libOver({
    runAgent: async () => ({ status: 'pass', trace: { status: 'local-valid', queried: false, cases: exportFailed.receipts.filter((r) => r.suite === 'agent'), exports: [{ status: 'failed' }, { status: 'exported' }] } }),
  });
  const first = await run(env1, makeLib(over).lib, { queryFetch: exportFailed.fetch({}, log) });
  assert.equal(first.code, 1);
  assert.equal(log.length, 0);
  assert.equal(first.summary.backend.status, 'not-queried');

  const broken = traceFixture();
  broken.receipts[3].execution = undefined;
  const env2 = { ...baseEnv(privateDir()), E1_TRACE: '1' };
  const second = await run(env2, makeLib(broken.libOver()).lib, { queryFetch: broken.fetch({}, log) });
  assert.equal(second.code, 1);
  assert.equal(log.length, 0);
  assert.ok(second.summary.backend.reasons.includes('case-execution:researcher-tool'));
});

test('runner telemetryStatus: disabled, export-failed, failed; query-not-run never reported verified without backend proof', async () => {
  const disabled = await run(baseEnv(privateDir()), makeLib().lib);
  assert.equal(disabled.code, 0);
  assert.equal(disabled.summary.telemetryStatus, 'disabled');

  const negativeBad = await backendRun(undefined, { runProbeExporterNegative: async () => ({ status: 'passed', trace: { status: 'local-valid', queried: false } }) });
  assert.equal(negativeBad.final.telemetryStatus, 'failed');
  assert.equal(negativeBad.code, 1);
  const queried = await backendRun(undefined, { runProbeExporterNegative: async () => ({ status: 'passed', trace: { status: 'export-failed', queried: true } }) });
  assert.equal(queried.final.telemetryStatus, 'failed');
  assert.equal(queried.code, 1);
});

// ---------------------------------------------------------------------------------------------------------------
// DE-E1-02R T02: terminal settlement, unresolved custody never passes, suite ceiling stops mutations
// ---------------------------------------------------------------------------------------------------------------

test('plain consumer: an acknowledged cancel that never reaches a terminal status is a residual and fails', async () => {
  const log = [];
  const { rec, captured } = recorder(log);
  const receipt = await runProbeQualification(admission, options(rec), {
    assertAdmission: (a) => a,
    openHost: async () => fakeHost(log, { neverSettle: true }),
    limits: { checkpointMs: 150 },
  });
  assert.equal(receipt.status, 'failed');
  assert.deepEqual(receipt.residuals, [{ workflowId: receipt.residuals[0].workflowId, runId: 'run-1' }]);
  assert.ok(log.includes('native-cancel:run-1'), 'cancel was acknowledged');
  assert.ok(captured.some((row) => row.event === 'cleanup-result' && row.target === 'run' && row.outcome === 'uncertain'));
  assert.ok(receipt.failure.length > 0);
});

test('plain consumer: an ambiguous start is reported, never resent, and fails', async () => {
  const log = [];
  const { rec } = recorder(log);
  const host = fakeHost(log);
  host.client.workflow.start = async (type, opts) => {
    log.push(`native-start:${opts.workflowId}`);
    throw new Error('network');
  };
  const receipt = await runProbeQualification(admission, options(rec), { assertAdmission: (a) => a, openHost: async () => host });
  assert.equal(receipt.status, 'failed');
  assert.equal(receipt.ambiguousStarts.length, 1);
  assert.equal(log.filter((entry) => entry.startsWith('native-start:')).length, 1);
});

test('Agent consumer: unsettled-after-cancel is a residual with exact identity and error', async () => {
  const log = [];
  const { rec, captured } = recorder(log);
  const harness = await createHarness(admission, options(rec), {
    assertAdmission: (a) => a,
    openHost: async () => fakeHost(log, { neverSettle: true }),
    verifyNamespace: async () => undefined,
    limits: { cleanupMs: 150 },
  });
  await harness.startWorker();
  await harness.startRaw({ missionId: 'm' }, 'wf-1');
  await harness.close();
  const [residual] = harness.residuals();
  assert.equal(residual.workflowId, 'wf-1');
  assert.equal(residual.runId, 'run-1');
  assert.match(residual.error, /cleanup-deadline/);
  assert.ok(log.includes('native-cancel:run-1'));
  assert.ok(captured.some((row) => row.event === 'cleanup-result' && row.target === 'run' && row.outcome === 'uncertain'));
});

test('a complete journal with unresolved custody cannot certify success', () => {
  const finalRow = (unresolved) => ({ event: 'final', nativeStatus: 'passed', telemetryStatus: 'disabled', journalStatus: 'complete', unresolved });
  const build = (mutate) => {
    const dir = privateDir();
    const journal = newJournal(dir, { sync: () => undefined });
    mutate(journal);
    journal.close();
    return inspectCustodyJournal(join(dir, 'custody.jsonl'));
  };
  const clean = build((j) => {
    const op = j.append({ event: 'workflow-start-intent', consumer: 'probe', kind: 'fresh' });
    j.append({ event: 'workflow-start-result', operationId: op, outcome: 'acknowledged' });
    const cleanup = j.append({ event: 'cleanup-intent', consumer: 'probe', target: 'run' });
    j.append({ event: 'cleanup-result', operationId: cleanup, outcome: 'cancelled' });
    j.append(finalRow([]));
  });
  assert.equal(custodyVerdict(clean), true);
  const unpaired = build((j) => {
    j.append({ event: 'workflow-start-intent', consumer: 'probe', kind: 'fresh' });
    j.append(finalRow([]));
  });
  const failedCleanup = build((j) => {
    const cleanup = j.append({ event: 'cleanup-intent', consumer: 'probe', target: 'run' });
    j.append({ event: 'cleanup-result', operationId: cleanup, outcome: 'uncertain' });
    j.append(finalRow([]));
  });
  const claimedUnresolved = build((j) => j.append(finalRow([1])));
  for (const inspection of [unpaired, failedCleanup, claimedUnresolved]) {
    assert.equal(inspection.status === 'complete' || inspection.status === 'incomplete', true);
    assert.equal(custodyVerdict(inspection), false);
  }
  assert.equal(failedCleanup.status, 'complete');
  assert.deepEqual(failedCleanup.unresolved, [2]);
});

test('suite ceiling: no new mutation, late ack retained, acknowledged cleanup only, ambiguous never resent', async () => {
  const dir = privateDir();
  const env = baseEnv(dir);
  const { lib } = makeLib();
  const attempted = [];
  lib.runProbe = async (_admission, opts) => {
    const start = opts.recordCustody({ event: 'workflow-start-intent', consumer: 'probe', kind: 'fresh', workflowId: 'wf-a' });
    const ambiguous = opts.recordCustody({ event: 'workflow-start-intent', consumer: 'probe', kind: 'fresh', workflowId: 'wf-b' });
    await new Promise((resolve) => setTimeout(resolve, 60)); // past the 20ms ceiling
    opts.recordCustody({ event: 'workflow-start-result', consumer: 'probe', operationId: start, workflowId: 'wf-a', runId: 'run-a', outcome: 'acknowledged' });
    try {
      opts.recordCustody({ event: 'workflow-start-intent', consumer: 'probe', kind: 'fresh', workflowId: 'wf-c' });
      attempted.push('wf-c');
    } catch {
      // refused: the consumer would not perform the start
    }
    const cleanup = opts.recordCustody({ event: 'cleanup-intent', consumer: 'probe', target: 'run', workflowId: 'wf-a', runId: 'run-a' });
    opts.recordCustody({ event: 'cleanup-result', consumer: 'probe', operationId: cleanup, target: 'run', workflowId: 'wf-a', runId: 'run-a', outcome: 'cancelled' });
    void ambiguous; // never resolved: the ambiguous start stays unpaired
    return { status: 'passed' };
  };
  const { code, summary } = await run(env, lib, { suiteCeilingMs: 20, ceilingCleanupMs: 500 });
  assert.equal(code, 1);
  assert.equal(summary.suites.probe.reason, 'suite-ceiling');
  assert.equal(summary.nativeStatus, 'failed');
  assert.deepEqual(attempted, []);
  const written = rows(env.E1_CUSTODY_PATH);
  assert.ok(written.some((row) => row.event === 'workflow-start-result' && row.runId === 'run-a'), 'late ack retained');
  assert.ok(written.some((row) => row.event === 'cleanup-result' && row.runId === 'run-a'), 'acknowledged resource cleaned');
  assert.ok(!written.some((row) => row.workflowId === 'wf-c'), 'no new mutation after ceiling');
  assert.ok(!written.some((row) => row.workflowId === 'wf-b' && row.event === 'workflow-start-result'), 'ambiguous never adopted');
  assert.equal(custodyVerdict(inspectCustodyJournal(env.E1_CUSTODY_PATH)), false);
  assert.ok(summary.journal.unresolved.length > 0);
});

test('Agent consumer: a passing scenario status cannot survive a residual or an ambiguous start', () => {
  assert.equal(settledStatus('pass', [], []), 'pass');
  assert.equal(settledStatus('pass', [{ workflowId: 'w', runId: 'r', error: 'cleanup-deadline' }], []), 'failed');
  assert.equal(settledStatus('pass', [], ['wf-b']), 'failed');
  assert.equal(settledStatus('failed', [], []), 'failed');
});

test('Agent consumer: an unknown or unspecified status never certifies settlement', async () => {
  const { isTerminalStatus } = await import('../../../../packages/ai/agent-core/verification/qualification.mjs');
  for (const status of ['COMPLETED', 'FAILED', 'CANCELLED', 'TERMINATED', 'TIMED_OUT', 'CONTINUED_AS_NEW']) {
    assert.equal(isTerminalStatus(status), true, status);
  }
  for (const status of ['', undefined, null, 'RUNNING', 'UNSPECIFIED', 'PAUSED', 'completed', 'WORKFLOW_EXECUTION_STATUS_COMPLETED']) {
    assert.equal(isTerminalStatus(status), false, String(status));
  }
  for (const unknownStatus of ['UNSPECIFIED', '']) {
    const log = [];
    const { rec, captured } = recorder(log);
    const harness = await createHarness(admission, options(rec), {
      assertAdmission: (a) => a,
      openHost: async () => fakeHost(log, { unknownStatus }),
      verifyNamespace: async () => undefined,
      limits: { cleanupMs: 150 },
    });
    await harness.startWorker();
    await harness.startRaw({ missionId: 'm' }, 'wf-u');
    await harness.close();
    const [residual] = harness.residuals();
    assert.equal(residual.workflowId, 'wf-u', `status ${JSON.stringify(unknownStatus)} must stay a residual`);
    assert.match(residual.error, /cleanup-deadline/);
    assert.ok(captured.some((row) => row.event === 'cleanup-result' && row.target === 'run' && row.outcome === 'uncertain'));
  }
});
