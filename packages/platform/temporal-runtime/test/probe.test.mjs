import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { WorkflowExecutionAlreadyStartedError } from '@temporalio/client';
import { createProbeActivities, PROBE_RESULT } from './probe-activity.mjs';
import {
  assertDuplicateRefusal,
  assertPhysicalAttempts,
  assertProbeMode,
  probeSettled,
  runProbeQualification,
  scopeProbeObservations,
  summarizeProbeHistory,
  verifyEndpointNamespace,
} from './qualification.mjs';

const exec = { workflowId: 'w-1', runId: 'r-1' };
const sched = (eventId, name = 'probeActivity') => ({
  eventId,
  eventType: 'EVENT_TYPE_ACTIVITY_TASK_SCHEDULED',
  activityTaskScheduledEventAttributes: { activityType: { name }, activityId: String(eventId) },
});
const done = (eventId, scheduledEventId) => ({
  eventId,
  eventType: 'EVENT_TYPE_ACTIVITY_TASK_COMPLETED',
  activityTaskCompletedEventAttributes: { scheduledEventId },
});
const wft = (eventId) => ({ eventId, eventType: 'EVENT_TYPE_WORKFLOW_TASK_COMPLETED' });
const obs = (phase, attempt, over = {}) => ({ ...exec, kind: 'probe', phase, attempt, activityId: '5', ...over });
const summary = (events, observations = []) => summarizeProbeHistory({ events }, observations, exec);

test('mode refusal: unknown mode is rejected before native start and in the activity nonretryably', async () => {
  for (const mode of ['normal', 'retry-once', 'hold-after-activity']) assert.equal(assertProbeMode(mode), mode);
  for (const mode of ['', 'NORMAL', undefined, null, 'hold', 7]) assert.throws(() => assertProbeMode(mode), /unrecognized-probe-mode/);
  const recorded = [];
  const activities = createProbeActivities((item) => recorded.push(item), () => {
    throw new Error('context must not be read for a refused mode');
  });
  await assert.rejects(activities.probeActivity('bogus'), (error) => error.nonRetryable === true && error.type === 'unrecognized-probe-mode');
  assert.deepEqual(recorded, []);
});

test('activity: retry-once fails attempt 1 retryably and succeeds on attempt 2; other modes use one attempt', async () => {
  const recorded = [];
  let attempt = 1;
  const activities = createProbeActivities(
    (item) => recorded.push(item),
    () => ({ attempt, activityId: '5', workflowExecution: exec }),
  );
  await assert.rejects(activities.probeActivity('retry-once'), (error) => error.type === 'probe-retry-once' && error.nonRetryable === false);
  attempt = 2;
  assert.equal(await activities.probeActivity('retry-once'), PROBE_RESULT);
  assert.deepEqual(recorded.map((item) => `${item.phase}:${item.attempt}`), ['start:1', 'failed:1', 'start:2', 'completed:2']);
  assert.ok(recorded.every((item) => item.workflowId === 'w-1' && item.runId === 'r-1'));
  recorded.length = 0;
  attempt = 1;
  assert.equal(await activities.probeActivity('normal'), PROBE_RESULT);
  assert.deepEqual(recorded.map((item) => item.phase), ['start', 'completed']);
});

test('settled checkpoint requires the exact completion, a later task, and no later schedule', () => {
  assert.equal(probeSettled(summary([sched(5), done(8, 5), wft(9)])), true);
  // numeric, not lexical, ordering of event ids
  assert.equal(probeSettled(summary([sched(5), done(9, 5), wft(10)])), true);
  // completion for a different scheduled event
  assert.equal(probeSettled(summary([sched(5), done(8, 6), wft(9)])), false);
  // no workflow task after the completion
  assert.equal(probeSettled(summary([sched(5), done(8, 5), wft(7)])), false);
  // a later schedule means not settled
  assert.equal(probeSettled(summary([sched(5), done(8, 5), wft(9), sched(10)])), false);
  // not exactly one probe schedule
  assert.equal(probeSettled(summary([sched(5), sched(6), done(8, 5), wft(9)])), false);
  assert.equal(probeSettled(summary([sched(5, 'other'), done(8, 5), wft(9)])), false);
  // Long-like ids compare by string identity
  assert.equal(probeSettled(summary([sched({ toString: () => '5' }), done(8, { toString: () => '5' }), wft(9)])), true);
});

test('duplicate refusal requires exact native error, identity and unchanged original', () => {
  const original = { workflowId: 'w-1', runId: 'r-1' };
  const before = summary([sched(5), done(8, 5), wft(9)], [obs('start', 1)]);
  const after = summary([sched(5), done(8, 5), wft(9)], [obs('start', 1)]);
  const native = new WorkflowExecutionAlreadyStartedError('already started', 'w-1', 'probe');
  assertDuplicateRefusal(native, original, before, after);
  assert.throws(() => assertDuplicateRefusal(new Error('x'), original, before, after), /duplicate sdk error/);
  assert.throws(() => assertDuplicateRefusal(null, original, before, after), /duplicate sdk error/);
  assert.throws(
    () => assertDuplicateRefusal(new WorkflowExecutionAlreadyStartedError('x', 'w-2', 'probe'), original, before, after),
    /duplicate workflow id/,
  );
  assert.throws(
    () => assertDuplicateRefusal(native, original, before, { ...after, runId: 'r-2' }),
    /original run changed/,
  );
  assert.throws(
    () => assertDuplicateRefusal(native, original, before, summary([sched(5), done(8, 5), wft(9), wft(11)], [obs('start', 1)])),
    /history changed/,
  );
  assert.throws(
    () => assertDuplicateRefusal(native, original, before, summary([sched(5), done(8, 5), wft(9)], [obs('start', 1), obs('start', 1)])),
    /duplicate physical start/,
  );
});

test('physical counts come from observations, scoped to the exact run, not history', () => {
  const events = [sched(5), done(8, 5), wft(9)];
  const retried = summary(events, [obs('start', 1), obs('failed', 1), obs('start', 2), obs('completed', 2)]);
  assertPhysicalAttempts(retried, [1, 2]);
  assert.throws(() => assertPhysicalAttempts(retried, [1]), /physical attempts/);
  assert.throws(() => assertPhysicalAttempts(retried, [2, 1]), /physical attempts/);
  // history alone (one schedule) says nothing about physical attempts
  assert.throws(() => assertPhysicalAttempts(summary(events, []), [1]), /physical attempts/);
  // other run or workflow observations are excluded
  const foreign = summary(events, [obs('start', 1), obs('start', 1, { runId: 'r-2' }), obs('start', 1, { workflowId: 'w-2' })]);
  assertPhysicalAttempts(foreign, [1]);
  assert.throws(() => scopeProbeObservations([], { workflowId: 'w-1' }), /execution identity required/);
});

function fakeHost(log, { namespaceInfo = { name: 'ns-a', id: 'id-a' }, ttl = 86400 } = {}) {
  return {
    client: {
      workflowService: {
        describeNamespace: async (request) => {
          log.push(`describe:${request.namespace}`);
          return { namespaceInfo, config: { workflowExecutionRetentionTtl: { seconds: ttl } } };
        },
      },
      workflow: {
        start: async () => {
          log.push('start');
          throw new Error('no start expected');
        },
      },
    },
    startWorker: async () => {
      log.push('worker');
      return { termination: new Promise(() => undefined) };
    },
    stopWorker: async () => undefined,
    close: async () => {
      log.push('close');
    },
  };
}

const admission = Object.freeze({ name: 'ns-a', id: 'id-a' });
const goodOptions = { address: '127.0.0.1:7233', recordCustody: () => undefined, attemptId: 'a'.repeat(32) };

test('guarded entry refuses before opening any host', async () => {
  const log = [];
  const deps = {
    openHost: async () => {
      log.push('open');
      return fakeHost(log);
    },
    assertAdmission: (value) => value,
  };
  await assert.rejects(runProbeQualification(admission, { ...goodOptions, recordCustody: undefined }, deps), /admission-refused/);
  await assert.rejects(runProbeQualification(admission, { ...goodOptions, attemptId: '' }, deps), /admission-refused/);
  await assert.rejects(runProbeQualification(admission, { ...goodOptions, address: '' }, deps), /admission-refused/);
  await assert.rejects(
    runProbeQualification({ name: 'forged' }, goodOptions, {
      ...deps,
      assertAdmission: () => {
        throw new Error('admission-unrecognized');
      },
    }),
    /admission-unrecognized/,
  );
  // a recheck returning a different object is refused
  await assert.rejects(runProbeQualification(admission, goodOptions, { ...deps, assertAdmission: () => ({ ...admission }) }), /admission-refused/);
  assert.deepEqual(log, []);
});

test('real admission owner refuses a forged object before host open', async () => {
  const log = [];
  await assert.rejects(
    runProbeQualification({ ...admission }, goodOptions, {
      openHost: async () => {
        log.push('open');
        return fakeHost(log);
      },
    }),
    (error) => error.code === 'admission-unrecognized',
  );
  assert.deepEqual(log, []);
});

test('endpoint namespace mismatch fails before the first Worker and closes the host', async () => {
  for (const host of [
    { namespaceInfo: { name: 'other', id: 'id-a' } },
    { namespaceInfo: { name: 'ns-a', id: 'other' } },
    { namespaceInfo: { name: 'ns-a', id: 'id-a' }, ttl: 3600 },
  ]) {
    const log = [];
    const receipt = await runProbeQualification(admission, goodOptions, {
      assertAdmission: (value) => value,
      openHost: async () => fakeHost(log, host),
    });
    assert.equal(receipt.status, 'failed');
    assert.match(receipt.failure, /endpoint-namespace-/);
    assert.ok(!log.includes('worker') && !log.includes('start'), JSON.stringify(log));
    assert.equal(log.at(-1), 'close');
  }
  await verifyEndpointNamespace(fakeHost([]).client, admission);
});

test('direct CLI execution refuses before any host or command', () => {
  const file = fileURLToPath(new URL('./qualification.mjs', import.meta.url));
  const child = spawnSync(process.execPath, [file], { encoding: 'utf8', timeout: 10_000, env: { PATH: process.env.PATH } });
  assert.equal(child.status, 1);
  assert.deepEqual(JSON.parse(child.stdout), { status: 'refused', reason: 'joint-runner-required' });
});

// ---- DE-E1-02 T03: consumer custody helper ----
import { createCustody, CUSTODY_FAILED } from './qualification.mjs';

test('custody helper: failed append blocks new intents but not cleanup results; fields carry no raw error', () => {
  const rows = [];
  let fail = false;
  const custody = createCustody((row) => {
    if (fail) throw new Error('disk /secret');
    rows.push(row);
    return rows.length;
  }, 'probe', { namespaceId: 'id' });
  const op = custody.intent('workflow-start-intent', { workflowId: 'w' });
  assert.equal(op, 1);
  fail = true;
  assert.throws(() => custody.result('workflow-start-result', op, { outcome: 'acknowledged' }), new RegExp(CUSTODY_FAILED));
  assert.throws(() => custody.intent('workflow-start-intent', {}), new RegExp(CUSTODY_FAILED));
  assert.equal(custody.intent('cleanup-intent', { target: 'run' }, true), undefined);
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0], { event: 'workflow-start-intent', consumer: 'probe', namespaceId: 'id', workflowId: 'w' });
});
