import assert from 'node:assert/strict';
import test from 'node:test';
import { defaultPayloadConverter } from '@temporalio/common';
import { ENV, TASK_QUEUE, TEMPORAL_ADDRESS } from '../dist/config.js';
import { Refusal } from '../dist/diagnostics.js';
import { get, readBoundedText, reconcile, submit } from '../dist/client/execution.js';
import { runCli } from '../dist/client/main.js';

const UUID = '3f2b8c1e-9a4d-4e6f-8b7c-1d2e3f4a5b6c';
const RUN = '6a1f0c2d-7b3e-4a5f-9c8d-0e1f2a3b4c5d';
const OTHER_RUN = '7b2f1d3e-8c4f-4b60-8d9e-1f203b4c5d6e';
const WF = `agent-core-e1-${UUID}`;
const NS_ID = '0b3c1f6a-5d2e-4f7a-9c11-2e8d4b6a7c90';
const COMPLETED = { status: 'completed', text: '[synthetic] Hello, traveller.', steps: 1, toolCalls: 0 };
const mission = (input = 'hello', id = UUID) => ({
  version: 1, missionId: id, definitionId: 'storyteller-developer', definitionVersion: 1, input, requestedTools: [], maxSteps: 1,
});
const startedEvent = (over = {}) => ({
  eventType: 1,
  workflowExecutionStartedEventAttributes: {
    workflowType: { name: 'storytellerDeveloperMissionV1' },
    taskQueue: { name: TASK_QUEUE },
    input: { payloads: [defaultPayloadConverter.toPayload(mission())] },
    ...over,
  },
});
const okDescription = (over = {}) => ({ workflowId: WF, runId: RUN, type: 'storytellerDeveloperMissionV1', taskQueue: TASK_QUEUE, ...over });

function fake(over = {}) {
  const log = { starts: [], handles: [], aborts: [], order: [] };
  const handleFor = (workflowId, runId) => ({
    describe: async () => (over.describe ? over.describe(workflowId, runId) : okDescription({ runId: runId ?? over.latestRun ?? RUN })),
    fetchHistory: async () => (over.history ? over.history() : { events: [startedEvent()] }),
    result: () => (over.result ? over.result() : Promise.resolve(COMPLETED)),
  });
  const client = {
    connection: {
      withDeadline: (_d, fn) => fn(),
      withAbortSignal: (signal, fn) =>
        new Promise((resolve, reject) => {
          signal.addEventListener('abort', () => {
            log.aborts.push(true);
            reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
          });
          fn().then(resolve, reject);
        }),
    },
    workflow: {
      start: async (type, options) => {
        log.order.push('start');
        log.starts.push({ type, options });
        if (over.start) return over.start();
        return { firstExecutionRunId: RUN, ...handleFor(options.workflowId, RUN) };
      },
      getHandle: (workflowId, runId, options) => {
        log.handles.push({ workflowId, runId, options });
        return handleFor(workflowId, runId);
      },
    },
  };
  return { client, log };
}
const opts = (extra = {}) => ({ queue: TASK_QUEUE, rpcMs: 200, windowMs: 400, graceMs: 20, ...extra });

test('submit records UUID before start and starts with exact options, binding the first Run', async () => {
  const { client, log } = fake();
  const receipts = [];
  const result = await submit(client, UUID, 'hello', opts({ record: (r) => { log.order.push(r.receipt); receipts.push(r); } }));
  assert.deepEqual(log.order, ['recorded', 'start', 'started']);
  assert.equal(log.starts.length, 1);
  const { type, options } = log.starts[0];
  assert.equal(type, 'storytellerDeveloperMissionV1');
  assert.deepEqual(options, {
    workflowId: WF, taskQueue: 'agent-worker-e1-v1', args: [mission()], workflowIdReusePolicy: 'REJECT_DUPLICATE',
    workflowIdConflictPolicy: 'FAIL', followRuns: false, workflowExecutionTimeout: '120s', retry: { maximumAttempts: 1 },
  });
  assert.deepEqual(log.handles, [{ workflowId: WF, runId: RUN, options: { followRuns: false } }]);
  assert.deepEqual(result, { classification: 'completed', workflowId: WF, runId: RUN, outcome: COMPLETED });
  assert.equal(receipts[1].runId, RUN);
});

test('ambiguous start, never-settling start and duplicate are never a fresh submission', async () => {
  const bad = fake({ start: () => Promise.reject(new Error('CANARY boom')) });
  const r1 = await submit(bad.client, UUID, 'hello', opts());
  assert.equal(r1.classification, 'ambiguous-start');
  assert.ok(!JSON.stringify(r1).includes('CANARY'));
  assert.equal(bad.log.starts.length, 1);
  assert.equal(bad.log.handles.length, 0);

  const hung = fake({ start: () => new Promise(() => {}) });
  const r2 = await submit(hung.client, UUID, 'hello', opts({ rpcMs: 30 }));
  assert.equal(r2.classification, 'ambiguous-start');
  assert.equal(hung.log.aborts.length, 1);
  assert.equal(hung.log.starts.length, 1);

  const dup = fake({ start: () => Promise.reject(Object.assign(new Error('x'), { name: 'WorkflowExecutionAlreadyStartedError' })) });
  const r3 = await submit(dup.client, UUID, 'hello', opts());
  assert.deepEqual(r3, { classification: 'duplicate', code: 'already-started', workflowId: WF });
  assert.equal(dup.log.starts.length, 1);
  assert.equal(dup.log.handles.length, 0);
});

test('exact-run verification refuses wrong run, workflow, type, queue, payload and malformed history', async () => {
  const cases = {
    'mismatch-describe': [
      { describe: () => okDescription({ runId: OTHER_RUN }) },
      { describe: () => okDescription({ workflowId: 'agent-core-e1-other' }) },
      { describe: () => okDescription({ type: 'other' }) },
      { describe: () => okDescription({ taskQueue: 'default' }) },
      { describe: () => null },
    ],
    'mismatch-type': [{ history: () => ({ events: [startedEvent({ workflowType: { name: 'other' } })] }) }],
    'mismatch-queue': [{ history: () => ({ events: [startedEvent({ taskQueue: { name: 'default' } })] }) }],
    'mismatch-payload': [
      { history: () => ({ events: [startedEvent({ input: { payloads: [] } })] }) },
      { history: () => ({ events: [startedEvent({ input: { payloads: [defaultPayloadConverter.toPayload(mission()), defaultPayloadConverter.toPayload(1)] } })] }) },
    ],
    'mismatch-profile': [
      { history: () => ({ events: [startedEvent({ input: { payloads: [defaultPayloadConverter.toPayload({ ...mission(), maxSteps: 2 })] } })] }) },
    ],
    'mismatch-identity': [
      { history: () => ({ events: [startedEvent({ input: { payloads: [defaultPayloadConverter.toPayload(mission('hello', '4f2b8c1e-9a4d-4e6f-8b7c-1d2e3f4a5b6c'))] } })] }) },
    ],
    'mismatch-request': [
      { history: () => ({ events: [startedEvent({ input: { payloads: [defaultPayloadConverter.toPayload(mission('different'))] } })] }) },
    ],
    'history-malformed': [{ history: () => ({ events: [] }) }, { history: () => ({}) }, { history: () => ({ events: [{ eventType: 2 }] }) }],
  };
  for (const [code, variants] of Object.entries(cases)) {
    for (const variant of variants) {
      const { client, log } = fake(variant);
      const result = await submit(client, UUID, 'hello', opts());
      assert.equal(result.classification, 'mismatch', code);
      assert.equal(result.code, code);
      assert.equal(result.outcome, undefined);
      assert.equal(log.starts.length, 1);
    }
  }
});

test('reconcile resolves the current Run, verifies the original request and never starts', async () => {
  const { client, log } = fake({ latestRun: OTHER_RUN });
  const result = await reconcile(client, UUID, 'hello', opts());
  assert.equal(log.starts.length, 0);
  assert.deepEqual(log.handles[0], { workflowId: WF, runId: undefined, options: { followRuns: false } });
  assert.deepEqual(log.handles[1], { workflowId: WF, runId: OTHER_RUN, options: { followRuns: false } });
  assert.equal(result.classification, 'completed');
  assert.equal(result.runId, OTHER_RUN);

  const changed = fake();
  const mismatch = await reconcile(changed.client, UUID, 'edited', opts());
  assert.equal(mismatch.code, 'mismatch-request');
  assert.equal(changed.log.starts.length, 0);

  const missing = fake({ describe: () => Promise.reject(Object.assign(new Error('nf'), { name: 'WorkflowNotFoundError' })) });
  assert.deepEqual(await reconcile(missing.client, UUID, 'hello', opts()), { classification: 'unknown', code: 'workflow-not-found', workflowId: WF });
  assert.equal(missing.log.starts.length, 0);

  const read = fake({ describe: () => Promise.reject(new Error('CANARY down')) });
  const uncertain = await reconcile(read.client, UUID, 'hello', opts());
  assert.equal(uncertain.classification, 'transport-uncertain');
  assert.ok(!JSON.stringify(uncertain).includes('CANARY'));
  assert.equal(read.log.starts.length, 0);
});

test('get is an exact Run lookup without a request body and without starting', async () => {
  const { client, log } = fake();
  const result = await get(client, UUID, RUN, opts());
  assert.equal(result.classification, 'completed');
  assert.equal(log.starts.length, 0);
  assert.deepEqual(log.handles, [{ workflowId: WF, runId: RUN, options: { followRuns: false } }]);
  assert.equal((await get(client, UUID, 'not-a-run', opts())).classification, 'refused');
  const wrong = fake({ describe: () => okDescription({ runId: OTHER_RUN }) });
  assert.equal((await get(wrong.client, UUID, RUN, opts())).code, 'mismatch-describe');
  const missing = fake({ history: () => Promise.reject(Object.assign(new Error('nf'), { name: 'WorkflowNotFoundError' })) });
  assert.equal((await get(missing.client, UUID, RUN, opts())).classification, 'unknown');
});

test('late result aborts the wait and is observation-timeout; terminal outcomes and malformed results are distinct', async () => {
  const never = fake({ result: () => new Promise(() => {}) });
  const late = await submit(never.client, UUID, 'hello', opts({ windowMs: 60 }));
  assert.equal(late.classification, 'observation-timeout');
  assert.equal(late.runId, RUN);
  assert.equal(never.log.aborts.length, 1);
  assert.equal(never.log.starts.length, 1);

  const failure = (cause) => Object.assign(new Error('CANARY'), { name: 'WorkflowFailedError', cause: { name: cause } });
  for (const [cause, expected] of [['TimeoutFailure', 'timed-out'], ['CancelledFailure', 'cancelled'], ['TerminatedFailure', 'terminated'], ['ApplicationFailure', 'workflow-failed']]) {
    const f = fake({ result: () => Promise.reject(failure(cause)) });
    const r = await submit(f.client, UUID, 'hello', opts());
    assert.equal(r.classification, expected);
    assert.ok(!JSON.stringify(r).includes('CANARY'));
  }
  const denied = fake({ result: () => Promise.resolve({ status: 'denied', code: 'invalid-mission', steps: 0, toolCalls: 0 }) });
  assert.equal((await submit(denied.client, UUID, 'hello', opts())).classification, 'denied');
  const malformed = fake({ result: () => Promise.resolve({ status: 'completed', text: 'other', steps: 1, toolCalls: 0 }) });
  assert.equal((await submit(malformed.client, UUID, 'hello', opts())).code, 'result-malformed');
});

test('stdin is bounded UTF-8 and never trimmed', async () => {
  async function* chunks(...parts) { for (const p of parts) yield p; }
  assert.equal(await readBoundedText(chunks(Buffer.from(' hi\n'), Buffer.from(' there '))), ' hi\n there ');
  await assert.rejects(readBoundedText(chunks(Buffer.alloc(16385, 97))), (e) => e instanceof Refusal && e.code === 'stdin-too-large');
  await assert.rejects(readBoundedText(chunks(Buffer.from([0xff, 0xfe]))), (e) => e.code === 'stdin-invalid-utf8');
  assert.equal((await readBoundedText(chunks(Buffer.alloc(16384, 97)))).length, 16384);
});

const env = {
  [ENV.profile]: 'synthetic-e1', [ENV.namespace]: 'offscreen-dev-3', [ENV.namespaceId]: NS_ID, [ENV.address]: TEMPORAL_ADDRESS,
  [ENV.queue]: TASK_QUEUE, [ENV.podUid]: '1d2c3b4a-0000-4000-8000-123456789abc', [ENV.podName]: 'agent-worker-abc', [ENV.bundleSha256]: 'a'.repeat(64),
};
async function* text(value) { yield Buffer.from(value); }

function cliHarness(over = {}, clientOver = {}) {
  const out = [];
  const err = [];
  const { client, log } = fake(clientOver);
  client.connection.workflowService = {
    describeNamespace: async () => over.namespace ?? { namespaceInfo: { name: 'offscreen-dev-3', id: NS_ID, state: 1 } },
  };
  const state = { closes: 0, connects: 0 };
  const deps = {
    argv: over.argv ?? ['submit', UUID], env: over.env ?? env, stdin: over.stdin ?? text('hello'),
    stdout: (t) => out.push(t), stderr: (t) => err.push(t),
    connect: async () => {
      state.connects += 1;
      return { client, close: async () => { state.closes += 1; if (over.closeError) throw new Error('CANARY'); } };
    },
    rpcMs: 200, windowMs: 400, graceMs: 20, processDeadlineMs: over.processDeadlineMs,
  };
  return { deps, out, err, log, state };
}

test('CLI submit prints one JSON classification, safe receipts on stderr and closes once', async () => {
  const h = cliHarness();
  assert.equal(await runCli(h.deps), 0);
  assert.equal(h.out.length, 1);
  assert.equal(JSON.parse(h.out[0]).classification, 'completed');
  assert.equal(h.state.closes, 1);
  assert.deepEqual(h.err.map((l) => JSON.parse(l).receipt), ['recorded', 'started']);
});

test('CLI refusals happen before any start: usage, config, input, namespace', async () => {
  for (const argv of [[], ['submit'], ['submit', 'nope'], ['get', UUID], ['get', UUID, 'x'], ['submit', UUID, RUN], ['other', UUID], ['submit', UUID.toUpperCase()]]) {
    const h = cliHarness({ argv });
    assert.equal(await runCli(h.deps), 2);
    assert.equal(JSON.parse(h.out[0]).classification, 'usage');
    assert.equal(h.state.connects, 0);
  }
  const cases = [
    { env: { ...env, OPENAI_API_KEY: 'x' } },
    { stdin: text('x'.repeat(4097)) },
    { stdin: text('   ') },
    { stdin: (async function* () { yield Buffer.from([0xff]); })() },
    { stdin: text('y'.repeat(20000)) },
    { namespace: { namespaceInfo: { name: 'offscreen-dev-4', id: NS_ID, state: 1 } } },
    { namespace: { namespaceInfo: { name: 'offscreen-dev-3', id: NS_ID, state: 2 } } },
  ];
  for (const c of cases) {
    const h = cliHarness(c);
    assert.equal(await runCli(h.deps), 1);
    assert.equal(JSON.parse(h.out[0]).classification, 'refused');
    assert.equal(h.log.starts.length, 0);
  }
});

test('CLI get needs no stdin; reconcile reads it; cleanup failure is nonzero; hard deadline is nonzero', async () => {
  const g = cliHarness({ argv: ['get', UUID, RUN], stdin: (async function* () { throw new Error('stdin read'); })() });
  assert.equal(await runCli(g.deps), 0);
  assert.equal(g.log.starts.length, 0);

  const r = cliHarness({ argv: ['reconcile', UUID], stdin: text('hello') });
  assert.equal(await runCli(r.deps), 0);
  assert.equal(r.log.starts.length, 0);

  const c = cliHarness({ closeError: true });
  assert.equal(await runCli(c.deps), 1);
  assert.ok(!c.out.join('').includes('CANARY') && !c.err.join('').includes('CANARY'));

  const hung = cliHarness({ processDeadlineMs: 40 }, { result: () => new Promise(() => {}) });
  hung.deps.windowMs = 60000;
  hung.deps.rpcMs = 60000;
  assert.equal(await runCli(hung.deps), 1);
  assert.deepEqual(JSON.parse(hung.out[0]), { classification: 'observation-timeout', code: 'process-deadline' });
});

// ---- API-E1-03 T03: shared-primitive behavior locked through the legacy CLI client ----

test('P03 exact negatives per field: wrong type, queue, workflow, run, request, no normalized input', async () => {
  const withMission = (m) => ({ history: () => ({ events: [startedEvent({ input: { payloads: [defaultPayloadConverter.toPayload(m)] } })] }) });
  const cases = [
    ['mismatch-describe', { describe: () => okDescription({ type: 'other' }) }],
    ['mismatch-describe', { describe: () => okDescription({ taskQueue: 'default' }) }],
    ['mismatch-describe', { describe: () => okDescription({ workflowId: 'agent-core-e1-other' }) }],
    ['mismatch-describe', { describe: () => okDescription({ runId: OTHER_RUN }) }],
    ['mismatch-type', { history: () => ({ events: [startedEvent({ workflowType: undefined })] }) }],
    ['history-malformed', { history: () => ({ events: [{ eventType: 1 }] }) }],
    ['history-malformed', { history: () => ({ events: [{ eventType: 2, workflowExecutionStartedEventAttributes: startedEvent().workflowExecutionStartedEventAttributes }] }) }],
    ['mismatch-payload', { history: () => ({ events: [startedEvent({ input: { payloads: [{ metadata: { encoding: Buffer.from('binary/unknown') }, data: Buffer.from('x') }] } })] }) }],
    ['mismatch-payload', { history: () => ({ events: [startedEvent({ input: undefined })] }) }],
    ['mismatch-profile', withMission({ ...mission(), definitionId: 'other' })],
    ['mismatch-identity', withMission(mission('hello', OTHER_RUN))],
    ['mismatch-request', withMission(mission(' hello'))],
    ['mismatch-request', withMission(mission('hello '))],
  ];
  for (const [code, variant] of cases) {
    const { client, log } = fake(variant);
    const r = await submit(client, UUID, 'hello', opts());
    assert.equal(r.classification, 'mismatch', code);
    assert.equal(r.code, code);
    assert.equal(r.outcome, undefined);
    assert.equal(log.starts.length, 1, 'no alternate start');
  }
  // reconcile with an input that differs only by whitespace is not normalized to match
  const rc = fake({ history: () => ({ events: [startedEvent()] }) });
  assert.equal((await reconcile(rc.client, UUID, 'hello ', opts())).code, 'mismatch-request');
  assert.equal(rc.log.starts.length, 0);
});

test('P03 non-canonical Run IDs are refused and never resolved or started', async () => {
  for (const bad of [RUN.toUpperCase(), RUN.slice(0, 35), 'short', '']) {
    const { client, log } = fake();
    const r = await get(client, UUID, bad, opts());
    assert.deepEqual(r, { classification: 'refused', code: 'request-invalid' });
    assert.equal(log.handles.length, 0);
    assert.equal(log.starts.length, 0);
  }
  for (const bad of [RUN.toUpperCase(), 'short', undefined, 5]) {
    const { client, log } = fake({ describe: () => okDescription({ runId: bad }) });
    const r = await reconcile(client, UUID, 'hello', opts());
    assert.deepEqual(r, { classification: 'mismatch', code: 'run-id-invalid', workflowId: WF });
    assert.equal(log.starts.length, 0);
  }
});

test('P03 lost acknowledgement: missing or non-canonical first Run ID is ambiguous-start, never observed or restarted', async () => {
  for (const ack of [undefined, null, '', 'short', RUN.toUpperCase(), 7]) {
    const { client, log } = fake({ start: async () => ({ firstExecutionRunId: ack }) });
    const r = await submit(client, UUID, 'hello', opts());
    assert.deepEqual(r, { classification: 'ambiguous-start', code: 'run-id-missing', workflowId: WF });
    assert.equal(log.starts.length, 1);
    assert.equal(log.handles.length, 0);
  }
});

test('P03 duplicate shape is exact and only the exact error name is a duplicate', async () => {
  const dup = fake({ start: () => Promise.reject(Object.assign(new Error('x'), { name: 'WorkflowExecutionAlreadyStartedError' })) });
  assert.deepEqual(await submit(dup.client, UUID, 'hello', opts()), { classification: 'duplicate', code: 'already-started', workflowId: WF });
  assert.equal(dup.log.starts.length, 1);
  assert.equal(dup.log.handles.length, 0);
  for (const name of ['WorkflowNotFoundError', 'Error', 'WorkflowExecutionAlreadyStarted']) {
    const f = fake({ start: () => Promise.reject(Object.assign(new Error('x'), { name })) });
    assert.deepEqual(await submit(f.client, UUID, 'hello', opts()), { classification: 'ambiguous-start', code: 'start-failed', workflowId: WF });
  }
});

test('P03 startRaw passes a malformed raw argument through unchanged with exact start options', async () => {
  const { startRaw } = await import('../dist/client/execution.js');
  const malformed = { ...mission(), maxSteps: 99, input: 7, extra: true };
  const { client, log } = fake();
  const out = await startRaw(client, WF, malformed, opts());
  assert.deepEqual(out, { ok: true, workflowId: WF, runId: RUN });
  assert.equal(log.starts.length, 1);
  assert.equal(log.starts[0].type, 'storytellerDeveloperMissionV1');
  assert.equal(log.starts[0].options.args.length, 1);
  assert.equal(log.starts[0].options.args[0], malformed);
  assert.deepEqual(log.starts[0].options, {
    workflowId: WF, taskQueue: TASK_QUEUE, args: [malformed], workflowIdReusePolicy: 'REJECT_DUPLICATE',
    workflowIdConflictPolicy: 'FAIL', followRuns: false, workflowExecutionTimeout: '120s', retry: { maximumAttempts: 1 },
  });
  assert.equal(log.handles.length, 0);
});

test('P03 legacy re-exports and Refusal identity are the shared ones', async () => {
  const exec = await import('../dist/client/execution.js');
  const shared = await import('@offscreen/storyteller-developer/client');
  assert.equal(exec.WORKFLOW_TYPE, shared.WORKFLOW_TYPE);
  assert.equal(exec.WORKFLOW_EXECUTION_TIMEOUT, shared.WORKFLOW_EXECUTION_TIMEOUT);
  assert.equal(exec.isRunId, shared.isRunId);
  assert.equal(Refusal, shared.Refusal);
});
