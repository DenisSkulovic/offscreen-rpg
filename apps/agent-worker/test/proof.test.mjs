import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { defaultPayloadConverter } from '@temporalio/common';
import { ENV, TASK_QUEUE, TEMPORAL_ADDRESS } from '../dist/config.js';
import { MALFORMED_CASES, parseProofArgv, parseStrictJson, runProofSession } from '../dist/client/proof.js';
import { runReplay } from '../dist/client/replay.js';

const RUN_ID = '0f1e2d3c-4b5a-4968-8776-655443322110';
const NS_ID = '0b3c1f6a-5d2e-4f7a-9c11-2e8d4b6a7c90';
const UUIDS = [
  '3f2b8c1e-9a4d-4e6f-8b7c-1d2e3f4a5b61',
  '3f2b8c1e-9a4d-4e6f-8b7c-1d2e3f4a5b62',
  '3f2b8c1e-9a4d-4e6f-8b7c-1d2e3f4a5b63',
  '3f2b8c1e-9a4d-4e6f-8b7c-1d2e3f4a5b64',
  '3f2b8c1e-9a4d-4e6f-8b7c-1d2e3f4a5b65',
];
const TRUNS = [1, 2, 3, 4, 5].map((n) => `6a1f0c2d-7b3e-4a5f-9c8d-0e1f2a3b4c5${n}`);
const COMPLETED = { status: 'completed', text: '[synthetic] Hello, traveller.', steps: 1, toolCalls: 0 };
const mission = (id, input = 'hello') => ({
  version: 1, missionId: id, definitionId: 'storyteller-developer', definitionVersion: 1, input, requestedTools: [], maxSteps: 1,
});
const missions = () => UUIDS.map((id, n) => mission(id, `burst ${n}`));
const env = {
  [ENV.profile]: 'synthetic-e1', [ENV.namespace]: 'offscreen-dev-3', [ENV.namespaceId]: NS_ID, [ENV.address]: TEMPORAL_ADDRESS,
  [ENV.queue]: TASK_QUEUE, [ENV.podUid]: '1d2c3b4a-0000-4000-8000-123456789abc', [ENV.podName]: 'agent-worker-abc', [ENV.bundleSha256]: 'a'.repeat(64),
};
const line = (frame) => `${JSON.stringify({ v: 1, runId: RUN_ID, ...frame })}\n`;
const begin = (m = missions()) => line({ kind: 'begin', missions: m });
const confirmFor = (ack, over = {}) =>
  line({ kind: 'confirm', seq: ack.seq, missionId: ack.missionId, temporalRunId: ack.temporalRunId, ...over });

/** Interactive parent: stdin is fed by the test; every child frame goes to onFrame. */
function host(onFrame, initial = [begin()]) {
  const queue = [...initial];
  let ended = false;
  let wake;
  const frames = [];
  const stderr = [];
  const log = [];
  const api = {
    frames, stderr, log,
    push(text) { queue.push(text); wake?.(); },
    end() { ended = true; wake?.(); },
    stdin: {
      [Symbol.asyncIterator]() {
        return {
          async next() {
            for (;;) {
              if (queue.length) return { value: Buffer.from(queue.shift()), done: false };
              if (ended) return { done: true, value: undefined };
              await new Promise((resolve) => { wake = resolve; });
            }
          },
        };
      },
    },
    stdout(text) {
      for (const l of text.split('\n').filter(Boolean)) {
        const frame = JSON.parse(l);
        frames.push(frame);
        log.push(`frame:${frame.kind}${frame.seq ? `:${frame.seq}` : ''}`);
        onFrame?.(frame, api);
      }
    },
    io() { return { stdin: api.stdin, stdout: (t) => api.stdout(t), stderr: (t) => stderr.push(t) }; },
  };
  return api;
}
const autoConfirm = (frame, h) => {
  if (frame.kind === 'ack') {
    h.log.push(`confirm:${frame.seq}`);
    h.push(confirmFor(frame));
  }
};

function fakeClient(h, over = {}) {
  const state = { connects: 0, closes: 0, starts: [], connectionsUsed: new Set() };
  const client = {
    connection: {
      withDeadline: (_d, fn) => fn(),
      withAbortSignal: (_s, fn) => fn(),
      workflowService: { describeNamespace: async () => over.namespace ?? { namespaceInfo: { name: 'offscreen-dev-3', id: NS_ID, state: 1 } } },
    },
    workflow: {
      start: async (type, options) => {
        h.log.push(`start:${state.starts.length + 1}`);
        state.starts.push({ type, options });
        if (over.start) return over.start(state.starts.length, options);
        return { firstExecutionRunId: TRUNS[state.starts.length - 1] };
      },
      getHandle: (workflowId, runId, opts) => {
        assert.equal(opts.followRuns, false);
        assert.ok(runId, 'explicit run id');
        const s = state.starts.find((x) => x.options.workflowId === workflowId);
        return {
          describe: async () => { h.log.push('describe'); return { workflowId, runId, type: 'storytellerDeveloperMissionV1', taskQueue: TASK_QUEUE }; },
          fetchHistory: async () => {
            h.log.push('history');
            if (over.history) return over.history(s);
            return { events: [{ eventType: 1, workflowExecutionStartedEventAttributes: {
              workflowType: { name: 'storytellerDeveloperMissionV1' }, taskQueue: { name: TASK_QUEUE },
              input: { payloads: [defaultPayloadConverter.toPayload(s.options.args[0])] } } }] };
          },
          result: async () => { h.log.push('result'); return over.result ? over.result(s) : COMPLETED; },
        };
      },
    },
  };
  const deps = {
    env: over.env ?? env,
    verifyBundle: async () => ({}),
    connect: async () => { state.connects += 1; return { client, close: async () => { state.closes += 1; if (over.closeError) throw new Error('x'); } }; },
    confirmMs: 200, totalMs: 5000, firstFrameMs: 200, windowMs: 1000, rpcMs: 500, graceMs: 20, closeMs: 100,
    ...(over.deps ?? {}),
  };
  return { state, deps };
}

async function run(onFrame, { initial, over } = {}) {
  const h = host(onFrame, initial);
  const f = fakeClient(h, over);
  const code = await runProofSession(h.io(), f.deps);
  return { h, f, code, err: h.stderr.map((e) => JSON.parse(e)) };
}
const errCode = (r) => r.err[0]?.code;

test('positive five-start sequence: confirm gating, one connection, exact run classification', async () => {
  const r = await run(autoConfirm);
  assert.equal(r.code, 0, JSON.stringify(r.err));
  assert.equal(r.f.state.connects, 1);
  assert.equal(r.f.state.closes, 1);
  assert.equal(r.f.state.starts.length, 5);
  const expectedStart = {
    workflowIdReusePolicy: 'REJECT_DUPLICATE', workflowIdConflictPolicy: 'FAIL', followRuns: false,
    workflowExecutionTimeout: '120s', retry: { maximumAttempts: 1 }, taskQueue: TASK_QUEUE,
  };
  r.f.state.starts.forEach((s, n) => {
    assert.equal(s.type, 'storytellerDeveloperMissionV1');
    assert.deepEqual(s.options.args, [missions()[n]]);
    assert.equal(s.options.workflowId, `agent-core-e1-${UUIDS[n]}`);
    for (const [k, v] of Object.entries(expectedStart)) assert.deepEqual(s.options[k], v);
  });
  // No start N+1 before confirm N; no result/history/describe before all five confirms.
  const log = r.h.log;
  for (let n = 1; n < 5; n += 1) {
    assert.ok(log.indexOf(`confirm:${n}`) < log.indexOf(`start:${n + 1}`), `start ${n + 1} after confirm ${n}`);
    assert.ok(log.indexOf(`start:${n}`) < log.indexOf(`frame:ack:${n}`));
    assert.ok(log.indexOf(`frame:ack:${n}`) < log.indexOf(`confirm:${n}`));
  }
  const firstRead = log.findIndex((e) => ['describe', 'history', 'result'].includes(e));
  assert.ok(firstRead > log.indexOf('confirm:5'));
  const kinds = r.h.frames.map((f) => f.kind);
  assert.deepEqual(kinds, ['ack', 'ack', 'ack', 'ack', 'ack', 'outcome', 'outcome', 'outcome', 'outcome', 'outcome', 'end']);
  r.h.frames.slice(0, 5).forEach((f, n) => assert.deepEqual(f, { v: 1, runId: RUN_ID, kind: 'ack', seq: n + 1, missionId: UUIDS[n], temporalRunId: TRUNS[n] }));
  r.h.frames.slice(5, 10).forEach((f, n) => assert.deepEqual(f, { v: 1, runId: RUN_ID, kind: 'outcome', seq: n + 1, missionId: UUIDS[n], temporalRunId: TRUNS[n], classification: 'completed' }));
  assert.equal(new Set(r.h.frames.slice(0, 5).map((f) => f.temporalRunId)).size, 5);
  assert.deepEqual(r.h.frames[10], { v: 1, runId: RUN_ID, kind: 'end' });
  assert.equal(r.h.stderr.length, 0);
});

test('invalid begin is refused before any connection or start', async () => {
  const bad = [
    begin(missions().slice(0, 4)),
    begin([...missions().slice(0, 4), mission(UUIDS[0])]),
    begin([...missions().slice(0, 4), { ...mission(UUIDS[4]), maxSteps: 2 }]),
    begin([...missions().slice(0, 4), { ...mission(UUIDS[4]), extra: 1 }]),
    begin([...missions().slice(0, 4), { ...mission(UUIDS[4]), requestedTools: ['x'] }]),
    line({ kind: 'begin', missions: missions(), extra: 1 }),
    `{"v":2,"runId":"${RUN_ID}","kind":"begin","missions":[]}\n`,
    `{"v":1,"v":1,"runId":"${RUN_ID}","kind":"begin","missions":[]}\n`,
    `{"v":1,"runId":"${RUN_ID}","kind":"begin","kind":"begin","missions":[]}\n`,
    'not json\n',
    `[1]\n`,
    line({ kind: 'confirm', seq: 1, missionId: UUIDS[0], temporalRunId: TRUNS[0] }),
    line({ kind: 'begin', runId: 'x', missions: missions() }).replace(RUN_ID, 'not-a-uuid'),
  ];
  for (const frame of bad) {
    const r = await run(autoConfirm, { initial: [frame] });
    assert.equal(r.code, 1, frame.slice(0, 60));
    assert.equal(r.f.state.connects, 0);
    assert.equal(r.f.state.starts.length, 0);
    assert.equal(r.h.frames.length, 0);
    assert.equal(r.err.length, 1);
  }
});

test('truncated, oversize and extra-frame-count inputs are refused', async () => {
  let r;
  const h = host(autoConfirm, [begin().slice(0, -1)]);
  h.end();
  const f = fakeClient(h);
  assert.equal(await runProofSession(h.io(), f.deps), 1);
  assert.equal(JSON.parse(h.stderr[0]).code, 'frame-truncated');
  assert.equal(f.state.starts.length, 0);

  r = await run(autoConfirm, { initial: [line({ kind: 'begin', missions: missions(), pad: 'x'.repeat(129 * 1024) })] });
  assert.equal(errCode(r), 'frame-too-large');
  assert.equal(r.f.state.starts.length, 0);
  r = await run(autoConfirm, { initial: ['y'.repeat(129 * 1024)] });
  assert.equal(errCode(r), 'frame-too-large');
});

test('confirm mismatch, out-of-order and duplicate confirms stop starting and reading', async () => {
  const variants = [
    (ack) => confirmFor(ack, { temporalRunId: TRUNS[4] }),
    (ack) => confirmFor(ack, { missionId: UUIDS[4] }),
    (ack) => confirmFor(ack, { seq: ack.seq + 1 }),
    (ack) => confirmFor(ack, { runId: '00000000-0000-4000-8000-000000000000' }),
    (ack) => line({ kind: 'confirm', seq: ack.seq, missionId: ack.missionId, temporalRunId: ack.temporalRunId, extra: 1 }),
    (ack) => line({ kind: 'ack', seq: ack.seq, missionId: ack.missionId, temporalRunId: ack.temporalRunId }),
  ];
  for (const variant of variants) {
    const r = await run((frame, h) => {
      if (frame.kind !== 'ack') return;
      h.push(frame.seq === 2 ? variant(frame) : confirmFor(frame));
    });
    assert.equal(r.code, 1);
    assert.equal(errCode(r), 'confirm-mismatch');
    assert.equal(r.f.state.starts.length, 2, 'no start after the refused confirm');
    assert.ok(!r.h.log.includes('result') && !r.h.log.includes('history') && !r.h.log.includes('describe'));
    assert.equal(r.h.frames.filter((f) => f.kind === 'outcome' || f.kind === 'end').length, 0);
    assert.equal(r.f.state.closes, 1);
  }
  // Duplicate confirm: seq 1 confirmed twice; the second arrives where confirm 2 is awaited.
  const r = await run((frame, h) => {
    if (frame.kind !== 'ack') return;
    h.push(confirmFor(frame));
    if (frame.seq === 1) h.push(confirmFor(frame));
  });
  assert.equal(errCode(r), 'confirm-mismatch');
  assert.ok(r.f.state.starts.length <= 2);
  assert.ok(!r.h.log.includes('result'));
});

test('extra frame after the last confirm prevents any outcome', async () => {
  const r = await run((frame, h) => {
    if (frame.kind !== 'ack') return;
    h.push(confirmFor(frame));
    if (frame.seq === 5) h.push(line({ kind: 'confirm', seq: 5, missionId: frame.missionId, temporalRunId: frame.temporalRunId }));
  });
  assert.equal(r.code, 1);
  assert.equal(errCode(r), 'frame-extra');
  assert.equal(r.h.frames.filter((f) => f.kind === 'outcome' || f.kind === 'end').length, 0);
  assert.equal(r.f.state.closes, 1);
});

test('EOF mid-protocol, lost confirm and total deadline stop with exactly one close', async () => {
  let r = await run((frame, h) => {
    if (frame.kind !== 'ack') return;
    if (frame.seq === 2) h.end();
    else h.push(confirmFor(frame));
  });
  assert.equal(errCode(r), 'stdin-eof');
  assert.equal(r.f.state.starts.length, 2);
  assert.ok(!r.h.log.includes('result') && !r.h.log.includes('history'));
  assert.equal(r.f.state.closes, 1);

  r = await run((frame, h) => { if (frame.kind === 'ack' && frame.seq < 3) h.push(confirmFor(frame)); });
  assert.equal(errCode(r), 'frame-timeout');
  assert.equal(r.f.state.starts.length, 3);
  assert.ok(!r.h.log.includes('result'));
  assert.equal(r.f.state.closes, 1);

  r = await run(autoConfirm, { over: { start: () => new Promise(() => undefined), deps: { totalMs: 60, rpcMs: 1000 } } });
  assert.equal(r.code, 1);
  assert.equal(errCode(r), 'session-deadline');
  assert.equal(r.f.state.closes, 1);
});

test('native start error, duplicate and missing run id stop further starts', async () => {
  const overs = [
    [(n) => { if (n === 3) throw new Error('boom'); return { firstExecutionRunId: TRUNS[n - 1] }; }, 'start-ambiguous-start'],
    [(n) => { if (n === 3) throw Object.assign(new Error('d'), { name: 'WorkflowExecutionAlreadyStartedError' }); return { firstExecutionRunId: TRUNS[n - 1] }; }, 'start-duplicate'],
    [(n) => ({ firstExecutionRunId: n === 3 ? 'not-a-run' : TRUNS[n - 1] }), 'start-ambiguous-start'],
    [(n) => ({ firstExecutionRunId: n === 3 ? TRUNS[0] : TRUNS[n - 1] }), 'run-id-invalid'],
  ];
  for (const [start, code] of overs) {
    const r = await run(autoConfirm, { over: { start } });
    assert.equal(r.code, 1);
    assert.equal(errCode(r), code);
    assert.ok(r.f.state.starts.length <= 3);
    assert.ok(!r.h.log.includes('result') && !r.h.log.includes('history'));
    assert.equal(r.f.state.closes, 1);
    // Ack frames only for runs that were natively acknowledged.
    assert.ok(r.h.frames.every((f) => f.kind === 'ack') && r.h.frames.length <= 3);
    assert.ok(!JSON.stringify(r.err).includes('boom'));
  }
});

test('admission refusals precede every start', async () => {
  for (const over of [
    { namespace: { namespaceInfo: { name: 'offscreen-dev-4', id: NS_ID, state: 1 } } },
    { namespace: { namespaceInfo: { name: 'offscreen-dev-3', id: NS_ID, state: 2 } } },
    { env: { ...env, [ENV.queue]: 'other' } },
    { env: { ...env, OPENAI_API_KEY: 'x' } },
    { deps: { verifyBundle: async () => { throw Object.assign(new Error('x'), { name: 'Refusal', code: 'bundle-hash-mismatch' }); } } },
  ]) {
    const r = await run(autoConfirm, { over });
    assert.equal(r.code, 1);
    assert.equal(r.f.state.starts.length, 0);
    assert.equal(r.h.frames.length, 0);
    assert.equal(r.f.state.closes, r.f.state.connects);
  }
});

test('close failure forces nonzero even after end', async () => {
  const r = await run(autoConfirm, { over: { closeError: true } });
  assert.equal(r.code, 1);
  assert.equal(r.h.frames.at(-1).kind, 'end');
});

test('non-completed classification is reported, never raw error text', async () => {
  const r = await run(autoConfirm, { over: { result: (s) => { if (s.options.workflowId.endsWith('62')) throw Object.assign(new Error('CANARY-SECRET'), { name: 'WorkflowFailedError', cause: { name: 'TimeoutFailure' } }); return COMPLETED; } } });
  assert.equal(r.code, 0);
  const outcomes = r.h.frames.filter((f) => f.kind === 'outcome');
  assert.deepEqual(outcomes.map((o) => o.classification), ['completed', 'timed-out', 'completed', 'completed', 'completed']);
  assert.ok(!JSON.stringify(r.h.frames).includes('CANARY'));
});

test('strict JSON parser refuses duplicates and trailing data', () => {
  assert.deepEqual(parseStrictJson('{"a":[1,{"b":null}],"c":"x"}'), { a: [1, { b: null }], c: 'x' });
  for (const bad of ['{"a":1,"a":2}', '{"a":{"b":1,"b":2}}', '{"a":1} x', '{"a":1', '[1,]', '{"a":01}', '']) {
    assert.throws(() => parseStrictJson(bad), (e) => e.code === 'frame-malformed', bad);
  }
});

// ------------------------------------------------------------ malformed mode

const malformedBegin = (over = {}) => line({ kind: 'malformed-begin', caseId: 'max-steps-2', missionId: UUIDS[0], ...over });
const DENIED = { status: 'denied', code: 'mission-invalid', steps: 0, toolCalls: 0 };

test('malformed-begin submits one allowlisted raw argument and reports typed facts', async () => {
  assert.deepEqual([...MALFORMED_CASES], ['max-steps-2', 'tools-nonempty']);
  for (const [caseId, expected] of [['max-steps-2', { maxSteps: 2, requestedTools: [] }], ['tools-nonempty', { maxSteps: 1, requestedTools: ['echo'] }]]) {
    const r = await run(autoConfirm, {
      initial: [malformedBegin({ caseId })],
      over: { result: () => DENIED, history: (s) => ({ events: [
        { eventType: 1, workflowExecutionStartedEventAttributes: { workflowType: { name: 'storytellerDeveloperMissionV1' }, taskQueue: { name: TASK_QUEUE }, input: { payloads: [defaultPayloadConverter.toPayload(s.options.args[0])] } } },
        { eventType: 'EVENT_TYPE_WORKFLOW_EXECUTION_COMPLETED' },
      ] }) },
    });
    assert.equal(r.code, 0, JSON.stringify(r.err));
    assert.equal(r.f.state.starts.length, 1);
    assert.equal(r.f.state.starts[0].options.workflowId, `agent-core-e1-${UUIDS[0]}`);
    assert.equal(r.f.state.starts[0].options.taskQueue, TASK_QUEUE);
    assert.deepEqual(r.f.state.starts[0].options.args, [{ ...mission(UUIDS[0], 'synthetic malformed proof'), ...expected }]);
    assert.deepEqual(r.h.frames.map((f) => f.kind), ['ack', 'malformed-result', 'end']);
    assert.deepEqual(r.h.frames[1], {
      v: 1, runId: RUN_ID, kind: 'malformed-result', caseId, missionId: UUIDS[0], temporalRunId: TRUNS[0],
      classification: 'denied', code: 'mission-invalid', steps: 0, toolCalls: 0, activitySchedules: 0, historyEvents: 2,
    });
    assert.ok(r.h.log.indexOf('confirm:1') < r.h.log.indexOf('result'));
    assert.equal(r.f.state.closes, 1);
  }
});

test('malformed mode refuses unlisted cases, extra keys and a started model Activity count is reported', async () => {
  for (const frame of [
    malformedBegin({ caseId: 'maxSteps-3' }),
    malformedBegin({ caseId: '__proto__' }),
    malformedBegin({ caseId: 7 }),
    malformedBegin({ missionId: 'not-a-uuid' }),
    malformedBegin({ args: [] }),
    malformedBegin({ extra: 1 }),
  ]) {
    const r = await run(autoConfirm, { initial: [frame] });
    assert.equal(r.code, 1);
    assert.equal(r.f.state.connects, 0);
    assert.equal(r.f.state.starts.length, 0);
  }
  const r = await run(autoConfirm, {
    initial: [malformedBegin()],
    over: { result: () => DENIED, history: (s) => ({ events: [
      { eventType: 1, workflowExecutionStartedEventAttributes: { workflowType: { name: 'storytellerDeveloperMissionV1' }, taskQueue: { name: TASK_QUEUE }, input: { payloads: [defaultPayloadConverter.toPayload(s.options.args[0])] } } },
      { eventType: 10 },
    ] }) },
  });
  assert.equal(r.h.frames[1].activitySchedules, 1);
});

test('malformed mode refuses a history whose input differs from the submitted argument', async () => {
  const r = await run(autoConfirm, {
    initial: [malformedBegin()],
    over: { result: () => DENIED, history: () => ({ events: [
      { eventType: 1, workflowExecutionStartedEventAttributes: { workflowType: { name: 'storytellerDeveloperMissionV1' }, taskQueue: { name: TASK_QUEUE }, input: { payloads: [defaultPayloadConverter.toPayload(mission(UUIDS[0]))] } } },
    ] }) },
  });
  assert.equal(r.code, 1);
  assert.equal(errCode(r), 'mismatch-request');
  assert.ok(!r.h.frames.some((f) => f.kind === 'malformed-result'));
});

// -------------------------------------------------------------------- replay

const BUNDLE = 'export const bundle = 1;\n';
const bundleSha = createHash('sha256').update(BUNDLE).digest('hex');
const receipt = (over = {}) => JSON.stringify({ format: 1, bundleSha256: bundleSha, bundleBytes: Buffer.byteLength(BUNDLE), ...over });
const jsonPayload = (value) => {
  const p = defaultPayloadConverter.toPayload(value);
  return { metadata: Object.fromEntries(Object.entries(p.metadata).map(([k, v]) => [k, Buffer.from(v).toString('base64')])), data: Buffer.from(p.data).toString('base64') };
};
const history = (over = {}) => ({
  events: [{ eventId: '1', eventType: 'EVENT_TYPE_WORKFLOW_EXECUTION_STARTED', workflowExecutionStartedEventAttributes: {
    workflowType: { name: 'storytellerDeveloperMissionV1' }, taskQueue: { name: TASK_QUEUE }, input: { payloads: [jsonPayload(mission(UUIDS[0]))] }, ...over } }],
});
async function* one(value) { yield Buffer.from(JSON.stringify(value)); }
function replayDeps(over = {}) {
  const calls = { replay: [], plugin: 0 };
  return {
    calls,
    deps: {
      stdin: one(history()),
      distDir: '/dist',
      readFile: async (file) => {
        if (file.endsWith('workflow-bundle.js')) return Buffer.from(over.bundle ?? BUNDLE);
        if (file.endsWith('bundle-receipt.json')) return Buffer.from(over.receipt ?? receipt());
        throw new Error('unexpected');
      },
      createPlugin: (observe) => { calls.plugin += 1; calls.observe = observe; return { name: 'fake-plugin' }; },
      replay: async (options, h, workflowId) => { calls.replay.push({ options, h, workflowId }); if (over.replay) await over.replay(calls); },
      ...(over.deps ?? {}),
    },
  };
}

test('replay verifies the bundle, derives the actual workflow id and counts zero invocations', async () => {
  const { deps, calls } = replayDeps();
  const result = await runReplay(deps);
  assert.deepEqual(result, { ok: true, workflowId: `agent-core-e1-${UUIDS[0]}`, bundleSha256: bundleSha, physicalInvocations: 0, historyEvents: 1 });
  assert.equal(calls.replay.length, 1);
  assert.equal(calls.replay[0].workflowId, `agent-core-e1-${UUIDS[0]}`);
  assert.deepEqual(calls.replay[0].options.workflowBundle, { code: BUNDLE });
  assert.equal(calls.plugin, 1);
  assert.deepEqual((await runReplay({ ...replayDeps().deps, expectBundleSha256: bundleSha })).ok, true);
});

test('replay refuses bundle, history and invocation discrepancies', async () => {
  const cases = [
    [replayDeps({ bundle: 'tampered' }), 'bundle-hash-mismatch'],
    [replayDeps({ receipt: receipt({ bundleSha256: 'b'.repeat(64) }) }), 'bundle-hash-mismatch'],
    [replayDeps({ receipt: receipt({ bundleBytes: 1 }) }), 'bundle-hash-mismatch'],
    [replayDeps({ receipt: receipt({ format: 2 }) }), 'bundle-receipt-invalid'],
    [replayDeps({ receipt: '{' }), 'bundle-unreadable'],
    [replayDeps({ deps: { expectBundleSha256: 'c'.repeat(64) } }), 'bundle-hash-mismatch'],
    [replayDeps({ deps: { stdin: one(history({ taskQueue: { name: 'other' } })) } }), 'mismatch-queue'],
    [replayDeps({ deps: { stdin: one(history({ workflowType: { name: 'other' } })) } }), 'mismatch-type'],
    [replayDeps({ deps: { stdin: one(history({ input: { payloads: [jsonPayload({ ...mission(UUIDS[0]), maxSteps: 2 })] } })) } }), 'mismatch-profile'],
    [replayDeps({ deps: { stdin: one({ events: [] }) } }), 'history-malformed'],
    [replayDeps({ deps: { stdin: (async function* () { yield Buffer.from('{bad'); })() } }), 'history-malformed'],
    [replayDeps({ deps: { stdin: (async function* () { yield Buffer.alloc(8 * 1024 * 1024 + 1, 32); })() } }), 'history-too-large'],
    [replayDeps({ replay: async (calls) => calls.observe({ phase: 'started' }) }), 'physical-invocation'],
    [replayDeps({ replay: async () => { throw new Error('nondeterminism CANARY'); } }), 'replay-failed'],
    [replayDeps({ replay: () => new Promise(() => undefined), deps: { deadlineMs: 30 } }), 'replay-deadline'],
  ];
  for (const [{ deps, calls }, code] of cases) {
    const result = await runReplay(deps);
    assert.deepEqual(result, { ok: false, code });
    if (code.startsWith('bundle') || code.startsWith('mismatch') || code.startsWith('history')) assert.equal(calls.replay.length, 0);
  }
});

// ---- history-begin: read-only exact-run history seam ------------------------

const historyBegin = (over = {}) => line({ kind: 'history-begin', missionId: UUIDS[0], temporalRunId: TRUNS[0], ...over });
const nativeHistory = () => ({ events: [
  { eventId: 1, eventType: 1, workflowExecutionStartedEventAttributes: { workflowType: { name: 'storytellerDeveloperMissionV1' }, taskQueue: { name: TASK_QUEUE } } },
  { eventId: 2, eventType: 10, activityTaskScheduledEventAttributes: { activityId: '1', activityType: { name: 'invokeModel' } } },
] });

test('history-begin returns exact-run proto-JSON with no start, ack, confirm or result read', async () => {
  const r = await run(undefined, { initial: [historyBegin()], over: { history: nativeHistory } });
  assert.equal(r.code, 0, JSON.stringify(r.err));
  assert.equal(r.f.state.starts.length, 0);
  assert.deepEqual(r.h.frames.map((f) => f.kind), ['history-result', 'end']);
  assert.deepEqual(r.h.log.filter((x) => x === 'result' || x.startsWith('start')), []);
  const frame = r.h.frames[0];
  assert.equal(frame.missionId, UUIDS[0]);
  assert.equal(frame.temporalRunId, TRUNS[0]);
  assert.equal(frame.historyEvents, 2);
  const parsed = JSON.parse(frame.historyJson);
  // Replay-compatible proto-JSON: string event ids and enum names, as Worker.validateHistory expects.
  assert.equal(typeof parsed.events[0].eventId, 'string');
  assert.equal(parsed.events[0].eventType, 'EVENT_TYPE_WORKFLOW_EXECUTION_STARTED');
  assert.equal(parsed.events[1].eventType, 'EVENT_TYPE_ACTIVITY_TASK_SCHEDULED');
  assert.equal(r.f.state.closes, 1);
});

test('history-begin refuses extra keys, bad ids, an oversized history and an empty history', async () => {
  for (const [name, initial] of [
    ['extra key', historyBegin({ extra: 1 })],
    ['bad mission', historyBegin({ missionId: 'nope' })],
    ['bad run', historyBegin({ temporalRunId: 'nope' })],
  ]) {
    const r = await run(undefined, { initial: [initial], over: { history: nativeHistory } });
    assert.equal(r.code, 1, name);
    assert.equal(r.f.state.connects, 0, `${name}: no connection`);
    assert.equal(r.h.frames.length, 0);
  }
  const big = () => ({ events: [{ eventId: 1, eventType: 1, workflowExecutionStartedEventAttributes: { workflowType: { name: 'x'.repeat(200_000) } } }] });
  const oversized = await run(undefined, { initial: [historyBegin()], over: { history: big } });
  assert.equal(oversized.code, 1);
  assert.equal(errCode(oversized), 'frame-too-large');
  assert.equal(oversized.h.frames.length, 0, 'an oversized history is refused, never truncated');
  const empty = await run(undefined, { initial: [historyBegin()], over: { history: () => ({ events: [] }) } });
  assert.equal(empty.code, 1);
  assert.equal(errCode(empty), 'history-malformed');
});

// ---- historyOnly: child-enforced exact history invocation -------------------

const only = (over = {}) => ({ missionId: UUIDS[0], temporalRunId: TRUNS[0], ...over });
const runOnly = (initial, identity = only()) =>
  run(undefined, { initial, over: { history: nativeHistory, deps: { historyOnly: identity, verifyBundle: async () => { throw new Error('verify must not run'); } } } });

test('historyOnly refuses mutation and mismatched first frames with zero config, connect and start', async () => {
  for (const [name, initial, code] of [
    ['begin', [begin()], 'history-only-refused'],
    ['malformed-begin', [line({ kind: 'malformed-begin', caseId: 'max-steps-2', missionId: UUIDS[0] })], 'history-only-refused'],
    ['other mission', [historyBegin({ missionId: UUIDS[1] })], 'history-only-mismatch'],
    ['other run', [historyBegin({ temporalRunId: TRUNS[1] })], 'history-only-mismatch'],
    ['malformed history-begin', [historyBegin({ extra: 1 })], 'begin-invalid'],
  ]) {
    const r = await runOnly(initial);
    assert.equal(r.code, 1, name);
    assert.equal(errCode(r), code, name);
    assert.equal(r.f.state.connects, 0, `${name}: no connect`);
    assert.equal(r.f.state.starts.length, 0, `${name}: no start`);
    assert.equal(r.h.frames.length, 0, name);
    assert.deepEqual(r.h.log, [], name);
  }
});

test('historyOnly with the exact matching history-begin returns the exact history and never starts', async () => {
  const r = await run(undefined, { initial: [historyBegin()], over: { history: nativeHistory, deps: { historyOnly: only() } } });
  assert.equal(r.code, 0, JSON.stringify(r.err));
  assert.equal(r.f.state.connects, 1);
  assert.equal(r.f.state.starts.length, 0);
  assert.deepEqual(r.h.frames.map((f) => f.kind), ['history-result', 'end']);
  assert.equal(r.h.frames[0].temporalRunId, TRUNS[0]);
});

test('parseProofArgv accepts only the fixed history-only grammar', () => {
  assert.equal(parseProofArgv([]), undefined);
  assert.deepEqual(parseProofArgv(['--history-only', UUIDS[0], TRUNS[0]]), only());
  for (const args of [
    ['--history-only'], ['--history-only', UUIDS[0]], ['--history-only', UUIDS[0], TRUNS[0], 'x'],
    ['--other', UUIDS[0], TRUNS[0]], ['--history-only', 'nope', TRUNS[0]], ['--history-only', UUIDS[0], 'nope'],
    ['--history-only', UUIDS[0].toUpperCase(), TRUNS[0]], ['--history-only', UUIDS[0].replace('-4e6f-', '-1e6f-'), TRUNS[0]], ['x'],
  ]) assert.throws(() => parseProofArgv(args), { code: 'usage' }, args.join(' '));
});
