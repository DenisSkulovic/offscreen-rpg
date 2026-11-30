import assert from 'node:assert/strict';
import test from 'node:test';
import { defaultPayloadConverter } from '@temporalio/common';
import proto from '@temporalio/proto';
const { temporal } = proto;
import { createImmediateMissionClient } from '../dist/http-mission.js';
import { WORKFLOW_TYPE, WORKFLOW_EXECUTION_TIMEOUT } from '../dist/client-primitives.js';

const { EventType, HistoryEventFilterType: F, WorkflowExecutionStatus: S } = temporal.api.enums.v1;

const UUID = '3f2b8c1e-9a4d-4e6f-8b7c-1d2e3f4a5b6c';
const RUN = '6a1f0c2d-7b3e-4a5f-9c8d-0e1f2a3b4c5d';
const OTHER_RUN = '7b2f1d3e-8c4f-4b60-8d9e-1f203b4c5d6e';
const WF = `agent-core-e1-${UUID}`;
const QUEUE = 'agent-worker-e1-v1';
const NS = 'offscreen';
const NS_ID = 'ns-id-1';
const INPUT = 'hello';
const IDS = { missionId: UUID, workflowId: WF, runId: RUN };
const REQ = { missionId: UUID, input: INPUT };
const COMPLETED_TEXT = '[synthetic] Hello, traveller.';

const mission = (input = INPUT, id = UUID) => ({
  version: 1, missionId: id, definitionId: 'storyteller-developer', definitionVersion: 1, input, requestedTools: [], maxSteps: 1,
});
const payload = (v) => defaultPayloadConverter.toPayload(v);
const startedEvent = (over = {}, eventId = 1) => ({
  eventId,
  eventType: EventType.EVENT_TYPE_WORKFLOW_EXECUTION_STARTED,
  workflowExecutionStartedEventAttributes: {
    workflowType: { name: WORKFLOW_TYPE },
    taskQueue: { name: QUEUE },
    input: { payloads: [payload(mission())] },
    ...over,
  },
});
const COMPLETED_RESULT = { status: 'completed', text: COMPLETED_TEXT, steps: 1, toolCalls: 0 };
const DENIED_RESULT = { status: 'denied', code: 'policy-denied', steps: 0, toolCalls: 0 };
const closeEvent = (type, attrKey, attrs = {}, eventId = 7) => ({
  eventId, eventType: type, [attrKey]: attrs,
});
const CLOSES = {
  completed: [S.WORKFLOW_EXECUTION_STATUS_COMPLETED, 'COMPLETED', EventType.EVENT_TYPE_WORKFLOW_EXECUTION_COMPLETED, 'workflowExecutionCompletedEventAttributes'],
  failed: [S.WORKFLOW_EXECUTION_STATUS_FAILED, 'FAILED', EventType.EVENT_TYPE_WORKFLOW_EXECUTION_FAILED, 'workflowExecutionFailedEventAttributes'],
  cancelled: [S.WORKFLOW_EXECUTION_STATUS_CANCELED, 'CANCELLED', EventType.EVENT_TYPE_WORKFLOW_EXECUTION_CANCELED, 'workflowExecutionCanceledEventAttributes'],
  terminated: [S.WORKFLOW_EXECUTION_STATUS_TERMINATED, 'TERMINATED', EventType.EVENT_TYPE_WORKFLOW_EXECUTION_TERMINATED, 'workflowExecutionTerminatedEventAttributes'],
  'timed-out': [S.WORKFLOW_EXECUTION_STATUS_TIMED_OUT, 'TIMED_OUT', EventType.EVENT_TYPE_WORKFLOW_EXECUTION_TIMED_OUT, 'workflowExecutionTimedOutEventAttributes'],
};
const desc = (over = {}, code = S.WORKFLOW_EXECUTION_STATUS_RUNNING, name = 'RUNNING') => ({
  workflowId: WF, runId: RUN, type: WORKFLOW_TYPE, taskQueue: QUEUE, status: { code, name }, ...over,
});
const notFound = () => Object.assign(new Error('nf'), { name: 'WorkflowNotFoundError' });
const dup = () => Object.assign(new Error('dup'), { name: 'WorkflowExecutionAlreadyStartedError' });
const okNs = () => ({ namespaceInfo: { name: NS, id: NS_ID } });

/**
 * Instrumented world. Every native entry point records a call; `result`,
 * `fetchHistory`, and `terminate/cancel/signal` on handles record a forbidden call.
 */
function world(opts = {}) {
  const log = [];
  const mismatches = [];
  let scopeCalls = 0;
  const handleDescribe = opts.describe ?? ((_wf, run) => desc({ runId: run ?? RUN }));
  const history = opts.history ?? (() => ({ events: [startedEvent()] }));
  const client = {
    workflow: {
      start: async (type, options) => {
        log.push(['start', type, options]);
        if (opts.start) return opts.start(type, options);
        return { firstExecutionRunId: RUN };
      },
      getHandle: (workflowId, runId, options) => {
        log.push(['getHandle', workflowId, runId, options]);
        const forbidden = (n) => async () => { log.push(['FORBIDDEN', n]); throw new Error(`forbidden ${n}`); };
        return {
          describe: async () => { log.push(['describe', workflowId, runId]); return handleDescribe(workflowId, runId); },
          result: forbidden('result'), fetchHistory: forbidden('fetchHistory'),
          cancel: forbidden('cancel'), terminate: forbidden('terminate'), signal: forbidden('signal'),
        };
      },
    },
    workflowService: {
      describeNamespace: async (req) => {
        log.push(['describeNamespace', req]);
        if (opts.describeNamespace) return opts.describeNamespace(req);
        return okNs();
      },
      getWorkflowExecutionHistory: async (req) => {
        log.push(['history', req]);
        // Native response shape: events live under response.history.
        const page = history(req);
        return page !== null && typeof page === 'object' && 'events' in page ? { history: page } : page;
      },
    },
  };
  const scope = {
    rpc: async (fn) => {
      scopeCalls += 1;
      if (opts.scopeRefuses) { log.push(['scope-refused']); throw new Error('scope refused'); }
      return fn();
    },
  };
  const namespaceRefusal = (response, expected) => {
    const info = response?.namespaceInfo;
    if (!info) return 'namespace-unreadable';
    if (info.name !== expected.namespace || info.id !== expected.namespaceId) return 'namespace-mismatch';
    return null;
  };
  const mc = createImmediateMissionClient({
    client, namespace: NS, namespaceId: NS_ID, queue: QUEUE, namespaceRefusal,
    onNamespaceMismatch: (code) => mismatches.push(code),
  });
  const names = () => log.map((c) => c[0]);
  const count = (n) => log.filter((c) => c[0] === n).length;
  return { mc, scope, log, mismatches, names, count, scopeCalls: () => scopeCalls };
}

const expectedHistory = (filter, runId = RUN) => ({
  namespace: NS,
  execution: { workflowId: WF, runId },
  maximumPageSize: 1,
  waitNewEvent: false,
  skipArchival: true,
  historyEventFilterType: filter,
});
const noForbidden = (w) => assert.equal(w.count('FORBIDDEN'), 0);
const noStart = (w) => assert.equal(w.count('start'), 0);

// ---- submit ----

test('submit: valid ack -> accepted, one namespace check, one start with fixed options', async () => {
  const w = world();
  assert.deepEqual(await w.mc.submit(w.scope, REQ), { ok: true, status: 'accepted', ...IDS });
  assert.deepEqual(w.names(), ['describeNamespace', 'start']);
  assert.deepEqual(w.log[0][1], { namespace: NS });
  const [, type, options] = w.log[1];
  assert.equal(type, WORKFLOW_TYPE);
  assert.deepEqual(options, {
    workflowId: WF, taskQueue: QUEUE, args: [mission()], workflowIdReusePolicy: 'REJECT_DUPLICATE',
    workflowIdConflictPolicy: 'FAIL', followRuns: false, workflowExecutionTimeout: WORKFLOW_EXECUTION_TIMEOUT,
    retry: { maximumAttempts: 1 },
  });
  assert.equal(w.scopeCalls(), 2);
  assert.equal(w.count('history'), 0);
  noForbidden(w);
});

test('submit: duplicate -> already-started, no retry', async () => {
  const w = world({ start: () => { throw dup(); } });
  assert.deepEqual(await w.mc.submit(w.scope, REQ), { ok: false, code: 'already-started' });
  assert.equal(w.count('start'), 1);
});

test('submit: missing / malformed ack run id -> start-uncertain', async () => {
  for (const ack of [{}, { firstExecutionRunId: undefined }, { firstExecutionRunId: 'not-a-uuid' }, { firstExecutionRunId: 5 }, { firstExecutionRunId: RUN.toUpperCase() }]) {
    const w = world({ start: () => ack });
    assert.deepEqual(await w.mc.submit(w.scope, REQ), { ok: false, code: 'start-uncertain' }, JSON.stringify(ack));
    assert.equal(w.count('start'), 1);
  }
});

test('submit: transport error after dispatch -> start-uncertain, single start', async () => {
  const w = world({ start: () => { throw new Error('ECONNRESET'); } });
  assert.deepEqual(await w.mc.submit(w.scope, REQ), { ok: false, code: 'start-uncertain' });
  assert.equal(w.count('start'), 1);
});

test('submit: scope refusal on namespace check -> not-ready, start never dispatched', async () => {
  const w = world({ scopeRefuses: true });
  assert.deepEqual(await w.mc.submit(w.scope, REQ), { ok: false, code: 'not-ready' });
  assert.equal(w.count('start'), 0);
  assert.equal(w.count('describeNamespace'), 0);
  assert.equal(w.mismatches.length, 0);
});

test('submit: namespace unreadable -> not-ready, no start, no mismatch signal', async () => {
  for (const describeNamespace of [() => { throw new Error('down'); }, () => ({})]) {
    const w = world({ describeNamespace });
    assert.deepEqual(await w.mc.submit(w.scope, REQ), { ok: false, code: 'not-ready' });
    assert.equal(w.count('start'), 0);
    assert.equal(w.mismatches.length, 0);
  }
});

test('submit: namespace mismatch -> not-ready, onNamespaceMismatch fired, no start', async () => {
  const w = world({ describeNamespace: () => ({ namespaceInfo: { name: NS, id: 'other-id' } }) });
  assert.deepEqual(await w.mc.submit(w.scope, REQ), { ok: false, code: 'not-ready' });
  assert.deepEqual(w.mismatches, ['namespace-mismatch']);
  assert.equal(w.count('start'), 0);
});

// ---- reads: running / terminal ----

test('reconcile running: exact request fields, zero close-event calls, no start', async () => {
  const w = world();
  assert.deepEqual(await w.mc.reconcile(w.scope, REQ), { ok: true, status: 'running', ...IDS });
  assert.deepEqual(w.names(), ['describeNamespace', 'getHandle', 'describe', 'getHandle', 'describe', 'history']);
  assert.deepEqual(w.log[1], ['getHandle', WF, undefined, { followRuns: false }]);
  assert.deepEqual(w.log[3], ['getHandle', WF, RUN, { followRuns: false }]);
  assert.deepEqual(w.log[5][1], expectedHistory(F.HISTORY_EVENT_FILTER_TYPE_ALL_EVENT));
  assert.ok(!('nextPageToken' in w.log[5][1]));
  assert.equal(w.log.filter((c) => c[0] === 'history' && c[1].historyEventFilterType === F.HISTORY_EVENT_FILTER_TYPE_CLOSE_EVENT).length, 0);
  assert.equal(w.count('describeNamespace'), 1);
  assert.equal(w.scopeCalls(), 4);
  noStart(w); noForbidden(w);
});

test('get running: exact run, namespace once, 3 scoped calls, no candidate lookup', async () => {
  const w = world();
  assert.deepEqual(await w.mc.get(w.scope, { missionId: UUID, runId: RUN }), { ok: true, status: 'running', ...IDS });
  assert.deepEqual(w.names(), ['describeNamespace', 'getHandle', 'describe', 'history']);
  assert.deepEqual(w.log[1], ['getHandle', WF, RUN, { followRuns: false }]);
  assert.equal(w.scopeCalls(), 3);
  noStart(w); noForbidden(w);
});

for (const [name, [code, statusName, evType, attrKey]] of Object.entries(CLOSES)) {
  if (name === 'completed') continue;
  test(`get terminal ${name}: one close-event request, static code, no payload detail`, async () => {
    const closeEv = closeEvent(evType, attrKey, { failure: { message: 'SECRET-DETAIL' } });
    const w = world({
      describe: () => desc({}, code, statusName),
      history: (req) => req.historyEventFilterType === F.HISTORY_EVENT_FILTER_TYPE_CLOSE_EVENT
        ? { events: [closeEv] } : { events: [startedEvent()] },
    });
    const reply = await w.mc.get(w.scope, { missionId: UUID, runId: RUN });
    assert.deepEqual(reply, { ok: true, status: name, code: `workflow-${name}`, ...IDS });
    assert.ok(!JSON.stringify(reply).includes('SECRET'));
    const hist = w.log.filter((c) => c[0] === 'history');
    assert.equal(hist.length, 2);
    assert.deepEqual(hist[0][1], expectedHistory(F.HISTORY_EVENT_FILTER_TYPE_ALL_EVENT));
    assert.deepEqual(hist[1][1], expectedHistory(F.HISTORY_EVENT_FILTER_TYPE_CLOSE_EVENT));
    assert.equal(w.count('describeNamespace'), 1);
    assert.equal(w.scopeCalls(), 4);
    noStart(w); noForbidden(w);
  });
}

function completedWorld(result, extraAttrs = {}, evOver = {}) {
  const [code, statusName, evType, attrKey] = CLOSES.completed;
  return world({
    describe: () => desc({}, code, statusName),
    history: (req) => req.historyEventFilterType === F.HISTORY_EVENT_FILTER_TYPE_CLOSE_EVENT
      ? { events: [{ ...closeEvent(evType, attrKey, { result: { payloads: [payload(result)] }, ...extraAttrs }), ...evOver }] }
      : { events: [startedEvent()] },
  });
}

test('get terminal completed: result parsed, only IDs projected', async () => {
  const w = completedWorld(COMPLETED_RESULT);
  const reply = await w.mc.get(w.scope, { missionId: UUID, runId: RUN });
  assert.deepEqual(reply, { ok: true, status: 'completed', ...IDS });
  assert.equal(w.count('history'), 2);
  noStart(w); noForbidden(w);
});

test('get terminal denied: result code projected', async () => {
  const w = completedWorld(DENIED_RESULT);
  assert.deepEqual(await w.mc.get(w.scope, { missionId: UUID, runId: RUN }), { ok: true, status: 'denied', code: 'policy-denied', ...IDS });
  noStart(w); noForbidden(w);
});

test('terminal completed: eventType accepted as enum name string', async () => {
  const w = completedWorld(COMPLETED_RESULT, {}, { eventType: 'EVENT_TYPE_WORKFLOW_EXECUTION_COMPLETED' });
  assert.deepEqual(await w.mc.get(w.scope, { missionId: UUID, runId: RUN }), { ok: true, status: 'completed', ...IDS });
});

test('event IDs: native Long-like and string accepted; unsafe forms refused', async () => {
  const long = (s) => ({ low: 1, high: 0, toString: () => s });
  for (const id of ['1', long('1')]) {
    const w = world({ history: () => ({ events: [startedEvent({}, id)] }) });
    assert.equal((await w.mc.get(w.scope, { missionId: UUID, runId: RUN })).status, 'running');
  }
  for (const id of [2, '01', '1.0', -1, 1.5, 2 ** 60, undefined, null, '', long('0001'), { low: 1 }]) {
    const w = world({ history: () => ({ events: [{ ...startedEvent(), eventId: id }] }) });
    assert.deepEqual(await w.mc.get(w.scope, { missionId: UUID, runId: RUN }), { ok: false, code: 'execution-mismatch' }, String(id));
  }
});

// ---- reconcile ----

test('reconcile uses latest candidate only: resolves via no-run handle, observes that run, ignores others', async () => {
  const w = world({ describe: (_wf, run) => desc({ runId: run ?? OTHER_RUN }) });
  const reply = await w.mc.reconcile(w.scope, REQ);
  // candidate is OTHER_RUN; every later call targets exactly it
  assert.deepEqual(reply, { ok: true, status: 'running', ...IDS, runId: OTHER_RUN });
  const runs = w.log.filter((c) => c[0] === 'getHandle').map((c) => c[2]);
  assert.deepEqual(runs, [undefined, OTHER_RUN]);
  assert.equal(w.log.find((c) => c[0] === 'history')[1].execution.runId, OTHER_RUN);
  noStart(w); noForbidden(w);
});

test('reconcile: candidate invalid or non-string run id -> execution-mismatch, no history', async () => {
  for (const runId of [undefined, 'nope', 5, null]) {
    const w = world({ describe: () => ({ runId }) });
    assert.deepEqual(await w.mc.reconcile(w.scope, REQ), { ok: false, code: 'execution-mismatch' });
    assert.equal(w.count('history'), 0);
  }
});

test('reconcile: not-found candidate -> execution-unknown, no start', async () => {
  const w = world({ describe: () => { throw notFound(); } });
  assert.deepEqual(await w.mc.reconcile(w.scope, REQ), { ok: false, code: 'execution-unknown' });
  assert.equal(w.count('history'), 0);
  noStart(w);
});

test('reconcile: gRPC NOT_FOUND code 5 -> execution-unknown', async () => {
  const w = world({ describe: () => { throw Object.assign(new Error('x'), { code: 5 }); } });
  assert.deepEqual(await w.mc.reconcile(w.scope, REQ), { ok: false, code: 'execution-unknown' });
});

test('reconcile: original-input mismatch -> execution-mismatch', async () => {
  const w = world();
  assert.deepEqual(await w.mc.reconcile(w.scope, { missionId: UUID, input: 'different' }), { ok: false, code: 'execution-mismatch' });
  noStart(w);
});

test('get does not compare input (expected null): other input still running', async () => {
  const w = world({ history: () => ({ events: [startedEvent({ input: { payloads: [payload(mission('anything'))] } })] }) });
  assert.equal((await w.mc.get(w.scope, { missionId: UUID, runId: RUN })).status, 'running');
});

// ---- mismatches ----

const mismatchCases = {
  'describe type': { describe: () => desc({ type: 'other' }) },
  'describe queue': { describe: () => desc({ taskQueue: 'default' }) },
  'describe run': { describe: () => desc({ runId: OTHER_RUN }) },
  'describe workflow id': { describe: () => desc({ workflowId: 'agent-core-e1-other' }) },
  'describe null': { describe: () => null },
  'started type': { history: () => ({ events: [startedEvent({ workflowType: { name: 'other' } })] }) },
  'started queue': { history: () => ({ events: [startedEvent({ taskQueue: { name: 'default' } })] }) },
  'started input payload': { history: () => ({ events: [startedEvent({ input: { payloads: [] } })] }) },
  'started malformed payload': { history: () => ({ events: [startedEvent({ input: { payloads: [{ metadata: { encoding: Buffer.from('binary/unknown') }, data: Buffer.from('x') }] } })] }) },
  'started other mission id': { history: () => ({ events: [startedEvent({ input: { payloads: [payload(mission(INPUT, '8a1f0c2d-7b3e-4a5f-9c8d-0e1f2a3b4c5d'))] } })] }) },
  'started wrong eventType': { history: () => ({ events: [{ ...startedEvent(), eventType: EventType.EVENT_TYPE_WORKFLOW_TASK_SCHEDULED }] }) },
  'wrong eventId 2': { history: () => ({ events: [startedEvent({}, 2)] }) },
  'extra events': { history: () => ({ events: [startedEvent(), startedEvent({}, 2)] }) },
  'event not an object': { history: () => ({ events: [null] }) },
  'unsupported status PAUSED': { describe: () => desc({}, S.WORKFLOW_EXECUTION_STATUS_PAUSED ?? 8, 'PAUSED') },
  'unsupported status CONTINUED_AS_NEW': { describe: () => desc({}, S.WORKFLOW_EXECUTION_STATUS_CONTINUED_AS_NEW, 'CONTINUED_AS_NEW') },
  'unknown status code': { describe: () => desc({}, 99, 'WHAT') },
  'status name disagrees': { describe: () => desc({}, S.WORKFLOW_EXECUTION_STATUS_RUNNING, 'COMPLETED') },
  'status missing': { describe: () => ({ ...desc(), status: undefined }) },
  'status code not number': { describe: () => desc({}, 'RUNNING', 'RUNNING') },
};
for (const [name, over] of Object.entries(mismatchCases)) {
  test(`get mismatch fails closed: ${name}`, async () => {
    const w = world(over);
    assert.deepEqual(await w.mc.get(w.scope, { missionId: UUID, runId: RUN }), { ok: false, code: 'execution-mismatch' });
    assert.equal(w.count('history') <= 1, true);
    noStart(w); noForbidden(w);
  });
}

test('get: unsupported status issues no close-event request', async () => {
  const w = world({ describe: () => desc({}, S.WORKFLOW_EXECUTION_STATUS_CONTINUED_AS_NEW, 'CONTINUED_AS_NEW'), history: () => ({ events: [startedEvent()] }) });
  await w.mc.get(w.scope, { missionId: UUID, runId: RUN });
  assert.equal(w.log.filter((c) => c[0] === 'history' && c[1].historyEventFilterType === F.HISTORY_EVENT_FILTER_TYPE_CLOSE_EVENT).length, 0);
});

test('namespace mismatch on read: observation-unavailable, mismatch fired, no read call', async () => {
  for (const op of ['get', 'reconcile']) {
    const w = world({ describeNamespace: () => ({ namespaceInfo: { name: 'evil', id: NS_ID } }) });
    const reply = op === 'get' ? await w.mc.get(w.scope, { missionId: UUID, runId: RUN }) : await w.mc.reconcile(w.scope, REQ);
    assert.deepEqual(reply, { ok: false, code: 'observation-unavailable' });
    assert.deepEqual(w.mismatches, ['namespace-mismatch']);
    assert.deepEqual(w.names(), ['describeNamespace']);
  }
});

test('namespace unreadable on read: observation-unavailable, no mismatch signal, no read call', async () => {
  const w = world({ describeNamespace: () => { throw new Error('down'); } });
  assert.deepEqual(await w.mc.get(w.scope, { missionId: UUID, runId: RUN }), { ok: false, code: 'observation-unavailable' });
  assert.equal(w.mismatches.length, 0);
  assert.deepEqual(w.names(), ['describeNamespace']);
});

test('scope refusal on read: observation-unavailable, nothing dispatched', async () => {
  const w = world({ scopeRefuses: true });
  assert.deepEqual(await w.mc.get(w.scope, { missionId: UUID, runId: RUN }), { ok: false, code: 'observation-unavailable' });
  assert.deepEqual(w.names(), ['scope-refused']);
});

// ---- history / transport ----

test('empty events -> observation-unavailable', async () => {
  for (const history of [() => ({ events: [] }), () => ({}), () => ({ events: undefined })]) {
    const w = world({ history });
    assert.deepEqual(await w.mc.get(w.scope, { missionId: UUID, runId: RUN }), { ok: false, code: 'observation-unavailable' });
  }
});

test('missing history response -> observation-unavailable', async () => {
  for (const history of [() => undefined, () => null]) {
    const w = world({ history });
    assert.deepEqual(await w.mc.get(w.scope, { missionId: UUID, runId: RUN }), { ok: false, code: 'observation-unavailable' });
  }
});

test('transport error on describe/history -> observation-unavailable, no retry', async () => {
  const a = world({ describe: () => { throw new Error('ECONNRESET'); } });
  assert.deepEqual(await a.mc.get(a.scope, { missionId: UUID, runId: RUN }), { ok: false, code: 'observation-unavailable' });
  assert.equal(a.count('describe'), 1);
  const b = world({ history: () => { throw new Error('ECONNRESET'); } });
  assert.deepEqual(await b.mc.get(b.scope, { missionId: UUID, runId: RUN }), { ok: false, code: 'observation-unavailable' });
  assert.equal(b.count('history'), 1);
});

test('not-found on describe or history -> execution-unknown', async () => {
  const a = world({ describe: () => { throw notFound(); } });
  assert.deepEqual(await a.mc.get(a.scope, { missionId: UUID, runId: RUN }), { ok: false, code: 'execution-unknown' });
  const b = world({ history: () => { throw notFound(); } });
  assert.deepEqual(await b.mc.get(b.scope, { missionId: UUID, runId: RUN }), { ok: false, code: 'execution-unknown' });
  noStart(a); noStart(b);
});

// ---- close-event fail-closed ----

const closeCases = {
  'close empty': () => ({ events: [] }),
  'close extra events': (r) => ({ events: [r, r] }),
  'close wrong type': (r) => ({ events: [{ ...r, eventType: EventType.EVENT_TYPE_WORKFLOW_EXECUTION_FAILED }] }),
  'close id 1': (r) => ({ events: [{ ...r, eventId: 1 }] }),
  'close id 0': (r) => ({ events: [{ ...r, eventId: 0 }] }),
  'close id missing': (r) => ({ events: [{ ...r, eventId: undefined }] }),
  'close attrs missing': (r) => ({ events: [{ ...r, workflowExecutionCompletedEventAttributes: undefined }] }),
  'successor run': (r) => ({ events: [{ ...r, workflowExecutionCompletedEventAttributes: { ...r.workflowExecutionCompletedEventAttributes, newExecutionRunId: OTHER_RUN } }] }),
  'result missing': (r) => ({ events: [{ ...r, workflowExecutionCompletedEventAttributes: {} }] }),
  'result two payloads': (r) => ({ events: [{ ...r, workflowExecutionCompletedEventAttributes: { result: { payloads: [payload(COMPLETED_RESULT), payload(COMPLETED_RESULT)] } } }] }),
  'result zero payloads': (r) => ({ events: [{ ...r, workflowExecutionCompletedEventAttributes: { result: { payloads: [] } } }] }),
  'result raw string': (r) => ({ events: [{ ...r, workflowExecutionCompletedEventAttributes: { result: { payloads: [payload('hello')] } } }] }),
  'result extra key': (r) => ({ events: [{ ...r, workflowExecutionCompletedEventAttributes: { result: { payloads: [payload({ ...COMPLETED_RESULT, extra: 1 })] } } }] }),
  'result wrong text': (r) => ({ events: [{ ...r, workflowExecutionCompletedEventAttributes: { result: { payloads: [payload({ ...COMPLETED_RESULT, text: 'x' })] } } }] }),
  'result bad denial code': (r) => ({ events: [{ ...r, workflowExecutionCompletedEventAttributes: { result: { payloads: [payload({ ...DENIED_RESULT, code: 'Bad Code!' })] } } }] }),
  'result malformed payload': (r) => ({ events: [{ ...r, workflowExecutionCompletedEventAttributes: { result: { payloads: [{ metadata: { encoding: Buffer.from('binary/unknown') }, data: Buffer.from('x') }] } } }] }),
  'result data not bytes': (r) => ({ events: [{ ...r, workflowExecutionCompletedEventAttributes: { result: { payloads: [{ metadata: {}, data: 'x' }] } } }] }),
};
for (const [name, make] of Object.entries(closeCases)) {
  test(`completed close fails closed: ${name}`, async () => {
    const [code, statusName, evType, attrKey] = CLOSES.completed;
    const base = closeEvent(evType, attrKey, { result: { payloads: [payload(COMPLETED_RESULT)] } });
    const w = world({
      describe: () => desc({}, code, statusName),
      history: (req) => req.historyEventFilterType === F.HISTORY_EVENT_FILTER_TYPE_CLOSE_EVENT ? make(base) : { events: [startedEvent()] },
    });
    const reply = await w.mc.get(w.scope, { missionId: UUID, runId: RUN });
    assert.equal(reply.ok, false, name);
    assert.ok(['execution-mismatch', 'observation-unavailable'].includes(reply.code));
    assert.equal(w.count('history'), 2);
    noStart(w); noForbidden(w);
  });
}

test('failed close with successor run id fails closed', async () => {
  const [code, statusName, evType, attrKey] = CLOSES.failed;
  const w = world({
    describe: () => desc({}, code, statusName),
    history: (req) => req.historyEventFilterType === F.HISTORY_EVENT_FILTER_TYPE_CLOSE_EVENT
      ? { events: [closeEvent(evType, attrKey, { newExecutionRunId: OTHER_RUN })] } : { events: [startedEvent()] },
  });
  assert.deepEqual(await w.mc.get(w.scope, { missionId: UUID, runId: RUN }), { ok: false, code: 'execution-mismatch' });
});

test('close-event transport error -> observation-unavailable, one close request only', async () => {
  const [code, statusName] = CLOSES.failed;
  const w = world({
    describe: () => desc({}, code, statusName),
    history: (req) => { if (req.historyEventFilterType === F.HISTORY_EVENT_FILTER_TYPE_CLOSE_EVENT) throw new Error('boom'); return { events: [startedEvent()] }; },
  });
  assert.deepEqual(await w.mc.get(w.scope, { missionId: UUID, runId: RUN }), { ok: false, code: 'observation-unavailable' });
  assert.equal(w.count('history'), 2);
});

test('get rejects an invalid run id before any native call', async () => {
  const w = world();
  await assert.rejects(() => w.mc.get(w.scope, { missionId: UUID, runId: 'bad' }));
  assert.deepEqual(w.log, []);
});
