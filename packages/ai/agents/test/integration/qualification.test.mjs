import assert from 'node:assert/strict';
import test from 'node:test';
import { publicFailure, scopeObservations, summarizeHistory, validateQualificationEnv } from '../../verification/qualification.mjs';
import { replayCompletedMission, toolCompletionSettled } from '../../verification/qualification-recovery.mjs';

import { waitForHeldDuplicateBaseline } from '../../verification/qualification-scenarios.mjs';

test('replay passes original Workflow identity and refuses a foreign or noncompleted run', async () => {
  const identity = { workflowId: 'original-workflow', runId: 'original-run' };
  const described = { ...identity, status: { name: 'COMPLETED' } };
  const history = { events: [{ eventId: 1 }] };
  let reads = 0;
  let replays = 0;
  const harness = (description) => ({
    workflowsPath: '/fixture/mission.workflow.ts',
    awaitActive: (operation) => operation,
    handle: (workflowId) => {
      assert.equal(workflowId, identity.workflowId);
      return {
        describe: async () => description,
        fetchHistory: async () => { reads += 1; return history; },
      };
    },
  });
  const replay = async (...args) => {
    replays += 1;
    assert.equal(args.length, 3);
    assert.equal(args[0].workflowsPath, '/fixture/mission.workflow.ts');
    assert.equal(args[0].plugins.length, 1);
    assert.equal(args[1], history);
    assert.equal(args[2], identity.workflowId);
  };
  assert.deepEqual(await replayCompletedMission(harness(described), identity, replay), {
    ...identity, historyEventCount: 1, observations: 0,
  });
  for (const changed of [
    { ...described, workflowId: 'foreign' },
    { ...described, runId: 'foreign' },
    { ...described, status: { name: 'RUNNING' } },
  ]) {
    await assert.rejects(replayCompletedMission(harness(changed), identity, replay), /replay completed identity/);
  }
  await assert.rejects(replayCompletedMission(harness(described), { workflowId: identity.workflowId }, replay), /completed P1 identity/);
  assert.equal(reads, 1);
  assert.equal(replays, 1);
  await assert.rejects(replayCompletedMission(harness(described), identity, async () => { throw new Error('replay-failed'); }), /replay-failed/);
});

test('active duplicate baseline waits for the held Workflow task and refuses effects or wrong execution', async () => {
  const started = { workflowId: 'w', runId: 'r', handle: {} };
  const early = { workflowId: 'w', runId: 'r', eventCount: 2, scheduled: [], completions: [], observations: [], workflowTaskCompleted: [] };
  const settled = { ...early, eventCount: 4, workflowTaskCompleted: ['4'] };
  let reads = 0;
  const fixture = (samples) => ({
    history: async (handle) => {
      assert.equal(handle, started.handle);
      reads += 1;
      return samples.shift();
    },
    waitFor: async (predicate, ms) => {
      assert.equal(ms, 20_000);
      while (samples.length) if (await predicate()) return;
      throw new Error('wait-deadline');
    },
  });
  assert.equal(await waitForHeldDuplicateBaseline(fixture([early, settled]), started), settled);
  assert.equal(reads, 2);
  await assert.rejects(waitForHeldDuplicateBaseline(fixture([early]), started), /wait-deadline/);
  for (const changed of [{ ...settled, runId: 'other' }, { ...settled, workflowId: 'other' }]) {
    await assert.rejects(waitForHeldDuplicateBaseline(fixture([changed]), started), /duplicate baseline identity/);
  }
  for (const field of ['scheduled', 'completions', 'observations']) {
    await assert.rejects(waitForHeldDuplicateBaseline(fixture([{ ...settled, [field]: [{}] }]), started), /duplicate baseline effects/);
  }
});

const base = {
  E1_QUALIFY: '1',
  POC_TEMPORAL_ADDRESS: '127.0.0.1:7233',
  POC_NAMESPACE: 'offscreen-agent-poc-e1-1127193045-ab12cd',
  PATH: '/usr/bin',
  HOME: '/tmp',
};

test('qualification import does not require a live endpoint', async () => {
  const loaded = await import('../../verification/qualification.mjs');
  assert.equal(typeof loaded.createHarness, 'function');
  assert.equal(typeof loaded.main, 'function');
});

function scheduled(eventId, name, activityId) {
  return {
    eventId,
    eventType: 'EVENT_TYPE_ACTIVITY_TASK_SCHEDULED',
    activityTaskScheduledEventAttributes: { activityType: { name }, activityId },
  };
}

test('native numeric history preserves Agent counts, exact observations and restart boundary', () => {
  const execution = { workflowId: 'mission-a', runId: 'run-a' };
  const events = [
    { ...scheduled('5', 'invokeModel', 'm'), eventType: 10 },
    { eventId: '7', eventType: 12, activityTaskCompletedEventAttributes: { scheduledEventId: '5' } },
    { ...scheduled('8', 'runSyntheticTool', 't'), eventType: 10 },
    { eventId: '9', eventType: 7 },
    { eventId: '11', eventType: 12, activityTaskCompletedEventAttributes: { scheduledEventId: '8' } },
  ];
  const observations = [
    { ...execution, activityId: 'm', kind: 'model', phase: 'completed' },
    { ...execution, activityId: 't', kind: 'tool', phase: 'completed' },
    { ...execution, activityId: 'foreign', kind: 'tool', phase: 'completed' },
    { ...execution, runId: 'run-b', activityId: 't', kind: 'tool', phase: 'completed' },
  ];
  const early = summarizeHistory({ events }, observations, execution);
  assert.deepEqual(early.counts, { invokeModel: 1, runSyntheticTool: 1 });
  assert.deepEqual(early.completedIds, ['5', '8']);
  assert.deepEqual(early.observations.map(o => o.activityId), ['m', 't']);
  assert.equal(toolCompletionSettled(early), false);
  const boundary = [...events, { eventId: '12', eventType: 7 }];
  assert.equal(toolCompletionSettled(summarizeHistory({ events: boundary }, observations, execution)), true);
  const later = [...boundary, { ...scheduled('13', 'invokeModel', 'm2'), eventType: 10 }];
  assert.equal(toolCompletionSettled(summarizeHistory({ events: later }, observations, execution)), false);
  const wrong = summarizeHistory({ events: [
    { ...events[0], eventType: 11 },
    { ...events[1], eventType: 'NOT_ACTIVITY_TASK_COMPLETED' },
    { eventId: '12', eventType: '7' },
  ] }, [], execution);
  assert.deepEqual(wrong.counts, { invokeModel: 0, runSyntheticTool: 0 });
  assert.deepEqual(wrong.completions, []);
  assert.deepEqual(wrong.workflowTaskCompleted, []);
});

test('history observations stay inside one workflow run and activity', () => {
  const observations = [
    { workflowId: 'mission-a', runId: 'run-a', activityId: '1', attempt: 1, phase: 'completed', kind: 'model', workerGeneration: 1 },
    { workflowId: 'mission-b', runId: 'run-b', activityId: '1', attempt: 1, phase: 'completed', kind: 'tool', toolName: 'calculate', workerGeneration: 2 },
  ];
  const historyA = { events: [scheduled('10', 'invokeModel', '1')] };
  const historyB = { events: [scheduled('10', 'runSyntheticTool', '1')] };
  const summaryA = summarizeHistory(historyA, observations, { workflowId: 'mission-a', runId: 'run-a' });
  const summaryB = summarizeHistory(historyB, observations, { workflowId: 'mission-b', runId: 'run-b' });
  assert.deepEqual(summaryA.observations.map((item) => item.kind), ['model']);
  assert.deepEqual(summaryB.observations.map((item) => item.kind), ['tool']);
  assert.equal(summaryA.observations.some((item) => item.workflowId === 'mission-b'), false);
  assert.equal(summaryB.observations.some((item) => item.workflowId === 'mission-a'), false);
  assert.equal(scopeObservations(observations, { workflowId: 'mission-a', runId: 'run-a' }, ['1']).length, 1);
});

test('workflow task completion before the tool completion is not a restart boundary', () => {
  const early = summarizeHistory({
    events: [
      {
        eventId: '5',
        eventType: 'EVENT_TYPE_ACTIVITY_TASK_SCHEDULED',
        activityTaskScheduledEventAttributes: { activityType: { name: 'invokeModel' }, activityId: 'm' },
      },
      {
        eventId: '8',
        eventType: 'EVENT_TYPE_ACTIVITY_TASK_SCHEDULED',
        activityTaskScheduledEventAttributes: { activityType: { name: 'runSyntheticTool' }, activityId: 't' },
      },
      { eventId: '9', eventType: 'EVENT_TYPE_WORKFLOW_TASK_COMPLETED' },
      {
        eventId: '11',
        eventType: 'EVENT_TYPE_ACTIVITY_TASK_COMPLETED',
        activityTaskCompletedEventAttributes: { scheduledEventId: '8' },
      },
    ],
  }, [], { workflowId: 'mission-a', runId: 'run-a' });
  assert.equal(toolCompletionSettled(early), false);
  const settled = summarizeHistory({
    events: [
      ...early.scheduled.map((item) => ({
        eventId: item.eventId,
        eventType: 'EVENT_TYPE_ACTIVITY_TASK_SCHEDULED',
        activityTaskScheduledEventAttributes: { activityType: { name: item.name }, activityId: item.activityId },
      })),
      {
        eventId: '11',
        eventType: 'EVENT_TYPE_ACTIVITY_TASK_COMPLETED',
        activityTaskCompletedEventAttributes: { scheduledEventId: '8' },
      },
      { eventId: '12', eventType: 'EVENT_TYPE_WORKFLOW_TASK_COMPLETED' },
    ],
  }, [], { workflowId: 'mission-a', runId: 'run-a' });
  assert.equal(toolCompletionSettled(settled), true);
});

test('failure evidence drops secrets and keeps a bounded message', () => {
  assert.equal(publicFailure(new Error('OPENAI_API_KEY sk-secret')), 'redacted-failure');
  assert.equal(publicFailure(new Error('wait-deadline')), 'wait-deadline');
});

test('qualification env refuses missing opt-in, unsafe endpoint, namespace, and credentials', () => {
  assert.equal(validateQualificationEnv({ ...base, E1_QUALIFY: '0' }).ok, false);
  assert.equal(validateQualificationEnv({ ...base, POC_TEMPORAL_ADDRESS: 'temporal:7233' }).ok, false);
  assert.equal(validateQualificationEnv({ ...base, POC_NAMESPACE: 'default' }).ok, false);
  assert.equal(validateQualificationEnv({ ...base, OPENAI_API_KEY: 'present' }).reason, 'credential-refused');
  assert.equal(validateQualificationEnv({ ...base, OTEL_EXPORTER_OTLP_ENDPOINT: 'http://collector' }).reason, 'credential-refused');
  assert.equal(validateQualificationEnv(base).ok, true);
});

// --- DE-E1-02 T02: host-routed harness, active await guard, exact M01 proof ---
import { WorkflowExecutionAlreadyStartedError } from '@temporalio/client';
import { createHarness, isHarnessFailure, main, runAgentQualification } from '../../verification/qualification.mjs';
import { assertRestartProof } from '../../verification/qualification-recovery.mjs';

const admission = { name: base.POC_NAMESPACE, id: 'ns-id' };
const options = { address: '127.0.0.1:7233', recordCustody: () => undefined, attemptId: 'a'.repeat(32) };

function fakeHost({ onStart } = {}) {
  const calls = { opened: 0, closed: 0, started: [], stopped: 0, workflowStarts: [] };
  let terminate;
  let failTermination;
  const host = {
    client: {
      workflowService: {},
      workflow: {
        start: async (type, opts) => {
          calls.workflowStarts.push(opts.workflowId);
          if (onStart) return onStart(opts);
          return { firstExecutionRunId: 'run-1' };
        },
        getHandle: (workflowId, runId, opts) => ({
          workflowId,
          runId,
          opts,
          describe: async () => ({ workflowId, runId, status: { name: 'RUNNING' } }),
          cancel: async () => undefined,
        }),
      },
    },
    startWorker: async (opts) => {
      calls.started.push(opts);
      const termination = new Promise((resolve, reject) => {
        terminate = resolve;
        failTermination = reject;
      });
      termination.catch(() => undefined);
      return { termination };
    },
    stopWorker: async () => {
      calls.stopped += 1;
      terminate();
    },
    close: async () => {
      calls.closed += 1;
    },
  };
  return { host, calls, fail: (error) => failTermination(error) };
}

const seams = (fake, extra = {}) => ({
  assertAdmission: (value) => value,
  openHost: async () => {
    fake.calls.opened += 1;
    return fake.host;
  },
  verifyNamespace: async () => undefined,
  ...extra,
});

test('forged env or admission never reaches the host or credential path', async () => {
  const fake = fakeHost();
  // legacy fake checked env is not an admission
  await assert.rejects(createHarness({ ok: true, address: '127.0.0.1:7233', namespace: base.POC_NAMESPACE }, options), /./);
  // real admission recheck refuses an object the owner did not create
  await assert.rejects(createHarness(admission, options, { openHost: seams(fake).openHost }), /admission-unrecognized/);
  // missing custody callback or attempt identity
  await assert.rejects(createHarness(admission, { address: options.address }, seams(fake)), /admission-refused/);
  // a substituted admission result is refused
  await assert.rejects(createHarness(admission, options, seams(fake, { assertAdmission: () => ({}) })), /admission-refused/);
  assert.equal(fake.calls.opened, 0);
  const lines = [];
  const log = console.log;
  console.log = (line) => lines.push(line);
  try {
    assert.equal(await main(base), 1);
    assert.equal(await main(base, { admission: { name: 'offscreen-agent-poc-other-00000000' } }), 1);
  } finally {
    console.log = log;
  }
  assert.ok(lines.every((line) => JSON.parse(line).status === 'refused'));
  assert.equal(JSON.parse(lines[0]).reason, 'joint-runner-required');
});

test('endpoint namespace mismatch closes the host before any Worker', async () => {
  const fake = fakeHost();
  await assert.rejects(
    createHarness(admission, options, seams(fake, { verifyNamespace: async () => { throw new Error('endpoint-namespace-id-mismatch'); } })),
    /endpoint-namespace-id-mismatch/,
  );
  assert.equal(fake.calls.closed, 1);
  assert.equal(fake.calls.started.length, 0);
});

test('worker failure interrupts a pending wait; intentional stop does not', async () => {
  const fake = fakeHost();
  const harness = await createHarness(admission, options, seams(fake));
  await harness.startWorker();
  assert.equal(fake.calls.started[0].taskQueue, harness.taskQueue);
  assert.equal('connection' in fake.calls.started[0], false);
  const never = new Promise(() => undefined);
  const pending = harness.awaitActive(never, 5000, 'result');
  fake.fail(new Error('native worker died'));
  await assert.rejects(pending, (error) => isHarnessFailure(error) && /worker-terminated/.test(error.message));
  // latched: later waits refuse immediately and are classified as harness failures
  await assert.rejects(harness.awaitActive(Promise.resolve(1)), (error) => isHarnessFailure(error));
  const evidence = await harness.failureEvidence(harness.hostFailure());
  assert.equal(evidence.hostFailure, true);
  await harness.close();
  assert.equal(fake.calls.closed, 1);

  const second = fakeHost();
  const h2 = await createHarness(admission, options, seams(second, { limits: { checkpointMs: 40 } }));
  await h2.startWorker();
  const waiting = h2.awaitActive(new Promise((resolve) => setTimeout(() => resolve('done'), 30)), 1000, 'result');
  await h2.stopWorker();
  assert.equal(await waiting, 'done');
  await h2.startWorker();
  await assert.rejects(h2.awaitActive(new Promise(() => undefined), 20, 'result'), (error) => isHarnessFailure(error) && /result-deadline/.test(error.message));
  await h2.close();
});

test('startRaw pins the exact run, keeps owned handles and refuses foreign lookup', async () => {
  const fake = fakeHost();
  const harness = await createHarness(admission, options, seams(fake));
  await harness.startWorker();
  const started = await harness.startRaw({ missionId: 'm-1' }, 'wf-1');
  assert.equal(started.runId, 'run-1');
  assert.deepEqual(started.handle.opts, { followRuns: false });
  assert.equal(harness.handle('wf-1'), started.handle);
  assert.throws(() => harness.handle('wf-foreign'), /workflow-not-owned/);
  await harness.close();
});

test('duplicate start refusal keeps the original owned handle; ambiguous start is recorded, never resent', async () => {
  let mode = 'ok';
  const fake = fakeHost({
    onStart: (opts) => {
      if (mode === 'dup') throw new WorkflowExecutionAlreadyStartedError('exists', opts.workflowId, 'mission');
      if (mode === 'hang') return new Promise(() => undefined);
      return { firstExecutionRunId: 'run-original' };
    },
  });
  const harness = await createHarness(admission, options, seams(fake, { limits: { checkpointMs: 30 } }));
  await harness.startWorker();
  const original = await harness.startRaw({ missionId: 'm' }, 'wf');
  mode = 'dup';
  await assert.rejects(harness.startRaw({ missionId: 'm' }, 'wf'), WorkflowExecutionAlreadyStartedError);
  assert.equal(harness.handle('wf'), original.handle);
  mode = 'hang';
  await assert.rejects(harness.startRaw({ missionId: 'x' }, 'wf-hang'), (error) => isHarnessFailure(error));
  assert.deepEqual(harness.ambiguousStarts(), ['wf-hang']);
  assert.equal(fake.calls.workflowStarts.filter((id) => id === 'wf-hang').length, 1);
  await harness.close();
});

test('M01 exact proof: same run, two model starts, one completed tool, history retained', () => {
  const run = { workflowId: 'w', runId: 'r' };
  const ob = (kind, phase) => ({ ...run, kind, phase });
  const hist = (...ids) => ({
    ...run,
    scheduled: ids.map((eventId) => ({ eventId })),
    completions: [{ eventId: '9' }],
  });
  const good = {
    initialRunId: 'r',
    before: hist('5', '8'),
    final: hist('5', '8', '12'),
    first: [ob('model', 'started'), ob('model', 'completed'), ob('tool', 'completed')],
    second: [ob('model', 'started')],
  };
  assert.doesNotThrow(() => assertRestartProof(good));
  assert.throws(() => assertRestartProof({ ...good, initialRunId: 'other' }), /run id changed/);
  assert.throws(() => assertRestartProof({ ...good, final: { ...good.final, runId: 'r2' } }), /run id changed/);
  assert.throws(() => assertRestartProof({ ...good, second: [] }), /model starts 1/);
  assert.throws(() => assertRestartProof({ ...good, second: [ob('model', 'started'), ob('model', 'started')] }), /model starts 3/);
  assert.throws(() => assertRestartProof({ ...good, second: [ob('model', 'started'), ob('tool', 'completed')] }), /worker2 tool|tool completions 2/);
  assert.throws(() => assertRestartProof({ ...good, first: [ob('model', 'started'), ob('tool', 'started')] }), /tool completions 0/);
  assert.throws(() => assertRestartProof({ ...good, final: { ...good.final, scheduled: [{ eventId: '5' }] } }), /schedules lost/);
  assert.throws(() => assertRestartProof({ ...good, final: { ...good.final, completions: [] } }), /completions lost/);
});

test('suite receipt fails on host failure and on cleanup failure', async () => {
  const fake = fakeHost();
  fake.host.close = async () => {
    throw new Error('close failed');
  };
  fake.host.startWorker = async () => {
    throw new Error('worker acquisition failed');
  };
  const receipt = await runAgentQualification(admission, options, seams(fake));
  assert.equal(receipt.status, 'failed');
  assert.match(receipt.failure, /worker acquisition failed/);
  assert.match(receipt.cleanupFailure, /close failed/);
});

// ---- DE-E1-02 T03: custody journal wiring at start/duplicate/ambiguous boundaries ----
import { WorkflowExecutionAlreadyStartedError as AlreadyStarted } from '@temporalio/client';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

function journalFixture(onStart) {
  const fake = fakeHost({ onStart });
  const rows = [];
  const rec = (row) => {
    rows.push(row);
    return rows.length;
  };
  return { fake, rows, rec };
}

test('custody: duplicate refusal journals existing owned run and keeps the original handle', async () => {
  let mode = 'ok';
  const { fake, rows, rec } = journalFixture((opts) => {
    if (mode === 'dup') throw new AlreadyStarted('exists', opts.workflowId, 'mission');
    return { firstExecutionRunId: 'run-original' };
  });
  const harness = await createHarness(admission, { ...options, recordCustody: rec }, seams(fake));
  const original = await harness.startRaw({ missionId: 'm' }, 'wf');
  mode = 'dup';
  await assert.rejects(harness.startRaw({ missionId: 'm' }, 'wf'), AlreadyStarted);
  const intent = rows.filter((r) => r.event === 'workflow-start-intent');
  assert.deepEqual(intent.map((r) => r.kind), ['fresh', 'duplicate']);
  assert.equal(intent[1].originalRunId, 'run-original');
  const refused = rows.find((r) => r.event === 'workflow-start-result' && r.outcome === 'refused');
  assert.equal(refused.existingRunId, 'run-original');
  assert.equal(harness.handle('wf'), original.handle);
  await harness.close();
});

test('custody: unexpected acknowledged duplicate is journaled, never replaces the original, blocks further starts', async () => {
  let n = 0;
  const { fake, rows, rec } = journalFixture(() => ({ firstExecutionRunId: n++ === 0 ? 'run-1' : 'run-2' }));
  const harness = await createHarness(admission, { ...options, recordCustody: rec }, seams(fake));
  const original = await harness.startRaw({}, 'wf');
  await assert.rejects(harness.startRaw({}, 'wf'), /unexpected-acknowledged-run/);
  assert.equal(harness.handle('wf'), original.handle);
  assert.ok(rows.some((r) => r.outcome === 'unexpected-acknowledged' && r.runId === 'run-2' && r.originalRunId === 'run-1'));
  await assert.rejects(harness.startRaw({}, 'other'), /unexpected-acknowledged-run/);
  assert.equal(fake.calls.workflowStarts.length, 2);
  await harness.close();
});

test('custody: ambiguous start stays an unpaired intent; a late acknowledgment is recorded, never resent', async () => {
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const { fake, rows, rec } = journalFixture(() => gate.then(() => ({ firstExecutionRunId: 'run-late' })));
  const harness = await createHarness(admission, { ...options, recordCustody: rec }, seams(fake, { limits: { checkpointMs: 20 } }));
  await assert.rejects(harness.startRaw({}, 'wf-hang'), (e) => isHarnessFailure(e));
  assert.equal(rows.filter((r) => r.event === 'workflow-start-result').length, 0);
  release();
  await new Promise((resolve) => setTimeout(resolve, 20));
  const late = rows.find((r) => r.event === 'workflow-start-result');
  assert.equal(late.runId, 'run-late');
  assert.equal(fake.calls.workflowStarts.length, 1);
  await harness.close();
});

test('direct CLI with a valid env but no in-process admission refuses before any host', () => {
  const file = fileURLToPath(new URL('../../verification/qualification.mjs', import.meta.url));
  const child = spawnSync(process.execPath, [file], { encoding: 'utf8', timeout: 10_000, env: { PATH: process.env.PATH, E1_QUALIFY: '1', POC_TEMPORAL_ADDRESS: '127.0.0.1:7233', POC_NAMESPACE: base.POC_NAMESPACE } });
  assert.equal(child.status, 1);
  assert.equal(JSON.parse(child.stdout).reason, 'joint-runner-required');
});
