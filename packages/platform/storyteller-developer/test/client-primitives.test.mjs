import assert from 'node:assert/strict';
import test from 'node:test';
import { defaultPayloadConverter } from '@temporalio/common';
import {
  Refusal, WORKFLOW_TYPE, WORKFLOW_EXECUTION_TIMEOUT, isRunId, startOptions, acknowledgedRunId,
  assertExactDescription, decodeExactStart, isNotFound, isDuplicate,
} from '../dist/client-primitives.js';

const UUID = '3f2b8c1e-9a4d-4e6f-8b7c-1d2e3f4a5b6c';
const RUN = '6a1f0c2d-7b3e-4a5f-9c8d-0e1f2a3b4c5d';
const OTHER_RUN = '7b2f1d3e-8c4f-4b60-8d9e-1f203b4c5d6e';
const WF = `agent-core-e1-${UUID}`;
const QUEUE = 'agent-worker-e1-v1';
const identity = { queue: QUEUE, workflowId: WF, runId: RUN };
const mission = (input = 'hello', id = UUID) => ({
  version: 1, missionId: id, definitionId: 'storyteller-developer', definitionVersion: 1, input, requestedTools: [], maxSteps: 1,
});
const payload = (value) => defaultPayloadConverter.toPayload(value);
const started = (over = {}, eventType = 1) => ({
  eventType,
  workflowExecutionStartedEventAttributes: {
    workflowType: { name: WORKFLOW_TYPE },
    taskQueue: { name: QUEUE },
    input: { payloads: [payload(mission())] },
    ...over,
  },
});
const withPayloads = (...p) => started({ input: { payloads: p } });
const refusal = (code) => (e) => e instanceof Refusal && e.code === code && e.message === code && e.name === 'Refusal';

test('constants and Refusal shape', () => {
  assert.equal(WORKFLOW_TYPE, 'storytellerDeveloperMissionV1');
  assert.equal(WORKFLOW_EXECUTION_TIMEOUT, '120s');
  const r = new Refusal('x-code');
  assert.ok(r instanceof Error);
  assert.deepEqual([r.name, r.code, r.message], ['Refusal', 'x-code', 'x-code']);
});

test('assertExactDescription accepts exact and refuses each mismatched field', () => {
  const ok = { workflowId: WF, runId: RUN, type: WORKFLOW_TYPE, taskQueue: QUEUE };
  assert.equal(assertExactDescription(ok, identity), undefined);
  const bad = [
    { ...ok, type: 'other' }, { ...ok, taskQueue: 'default' }, { ...ok, workflowId: 'agent-core-e1-other' },
    { ...ok, runId: OTHER_RUN }, { ...ok, runId: undefined }, { ...ok, type: undefined }, null, undefined, 'str', 5,
  ];
  for (const raw of bad) assert.throws(() => assertExactDescription(raw, identity), refusal('mismatch-describe'), JSON.stringify(raw));
});

test('decodeExactStart returns the exact mission for numeric and enum-name started events', () => {
  assert.deepEqual(decodeExactStart(started(), identity, null), mission());
  assert.deepEqual(decodeExactStart(started({}, 'EVENT_TYPE_WORKFLOW_EXECUTION_STARTED'), identity, mission()), mission());
});

test('decodeExactStart exact negatives', () => {
  const cases = [
    ['history-malformed', null],
    ['history-malformed', undefined],
    ['history-malformed', 'x'],
    ['history-malformed', {}],
    ['history-malformed', { eventType: 2 }],
    ['history-malformed', started({}, 2)],
    ['history-malformed', started({}, 'EVENT_TYPE_WORKFLOW_TASK_SCHEDULED')],
    ['history-malformed', { eventType: 1 }],
    ['history-malformed', { eventType: 1, workflowExecutionStartedEventAttributes: 'x' }],
    ['mismatch-type', started({ workflowType: { name: 'other' } })],
    ['mismatch-type', started({ workflowType: undefined })],
    ['mismatch-queue', started({ taskQueue: { name: 'default' } })],
    ['mismatch-queue', started({ taskQueue: undefined })],
    ['mismatch-payload', started({ input: undefined })],
    ['mismatch-payload', started({ input: { payloads: undefined } })],
    ['mismatch-payload', started({ input: { payloads: 'x' } })],
    ['mismatch-payload', withPayloads()],
    ['mismatch-payload', withPayloads(payload(mission()), payload(1))],
    // converter failure: unknown encoding
    ['mismatch-payload', withPayloads({ metadata: { encoding: Buffer.from('binary/unknown') }, data: Buffer.from('x') })],
    ['mismatch-payload', withPayloads(null)],
    ['mismatch-profile', withPayloads(payload(null))],
    ['mismatch-profile', withPayloads(payload('hello'))],
    ['mismatch-profile', withPayloads(payload({ ...mission(), maxSteps: 2 }))],
    ['mismatch-profile', withPayloads(payload({ ...mission(), definitionId: 'other' }))],
    ['mismatch-profile', withPayloads(payload({ ...mission(), version: 2 }))],
    ['mismatch-identity', withPayloads(payload(mission('hello', '4f2b8c1e-9a4d-4e6f-8b7c-1d2e3f4a5b6c')))],
  ];
  for (const [code, event] of cases) {
    assert.throws(() => decodeExactStart(event, identity, null), refusal(code), `${code} ${JSON.stringify(event)}`);
  }
  // queue and workflow mismatch come from the expected identity, not the event
  assert.throws(() => decodeExactStart(started(), { ...identity, queue: 'other' }, null), refusal('mismatch-queue'));
  assert.throws(() => decodeExactStart(started(), { ...identity, workflowId: 'agent-core-e1-other' }, null), refusal('mismatch-identity'));
});

test('decodeExactStart request mismatch: no normalization of input, other fields exact', () => {
  const event = started();
  assert.deepEqual(decodeExactStart(event, identity, mission('hello')), mission());
  const expectedBad = [
    mission('different'), mission(' hello'), mission('hello '), mission('hello\n'), mission('HELLO'),
    { ...mission(), maxSteps: 2 }, { ...mission(), requestedTools: ['x'] }, { ...mission(), definitionVersion: 2 },
    { ...mission(), version: 2 }, { ...mission(), definitionId: 'other' }, { ...mission(), missionId: OTHER_RUN },
  ];
  for (const expected of expectedBad) {
    assert.throws(() => decodeExactStart(event, identity, expected), refusal('mismatch-request'), JSON.stringify(expected));
  }
  // untrimmed recorded input is compared as-is against a trimmed expectation
  const padded = withPayloads(payload(mission(' hello ')));
  assert.throws(() => decodeExactStart(padded, identity, mission('hello')), refusal('mismatch-request'));
  assert.deepEqual(decodeExactStart(padded, identity, mission(' hello ')), mission(' hello '));
});

test('isRunId accepts only canonical lowercase UUID shape', () => {
  assert.equal(isRunId(RUN), true);
  for (const v of [RUN.toUpperCase(), RUN.slice(0, 35), RUN.slice(0, 8), '', 'not-a-run', ` ${RUN}`, `${RUN} `, `${RUN}\n`, RUN.replaceAll('-', ''), RUN.replace('6a1f', 'zz1f')]) {
    assert.equal(isRunId(v), false, v);
  }
});

test('startOptions has exact fields and passes any raw argument through unchanged', () => {
  const expected = (arg) => ({
    workflowId: WF, taskQueue: QUEUE, args: [arg], workflowIdReusePolicy: 'REJECT_DUPLICATE',
    workflowIdConflictPolicy: 'FAIL', followRuns: false, workflowExecutionTimeout: '120s', retry: { maximumAttempts: 1 },
  });
  const m = mission();
  assert.deepEqual(startOptions(WF, QUEUE, m), expected(m));
  assert.equal(startOptions(WF, QUEUE, m).args[0], m);
  const malformed = { ...mission(), maxSteps: 99, extra: 'raw', input: 7 };
  const out = startOptions(WF, QUEUE, malformed);
  assert.equal(out.args[0], malformed);
  assert.deepEqual(out, expected(malformed));
  for (const arg of [null, undefined, 'raw', 42]) {
    const o = startOptions(WF, QUEUE, arg);
    assert.equal(o.args.length, 1);
    assert.equal(o.args[0], arg);
  }
  assert.deepEqual(Object.keys(out).sort(), Object.keys(expected(m)).sort());
});

test('acknowledgedRunId returns canonical Run ID, else null', () => {
  assert.equal(acknowledgedRunId({ firstExecutionRunId: RUN }), RUN);
  for (const v of [undefined, null, '', 'short', RUN.toUpperCase(), RUN.slice(0, 35), 5, {}, ` ${RUN}`]) {
    assert.equal(acknowledgedRunId({ firstExecutionRunId: v }), null, String(v));
  }
  assert.equal(acknowledgedRunId({}), null);
});

test('isDuplicate and isNotFound match exact shapes only', () => {
  const named = (name) => Object.assign(new Error('x'), { name });
  assert.equal(isDuplicate(named('WorkflowExecutionAlreadyStartedError')), true);
  assert.equal(isDuplicate({ name: 'WorkflowExecutionAlreadyStartedError' }), true);
  for (const v of [named('WorkflowNotFoundError'), new Error('x'), null, undefined, 'WorkflowExecutionAlreadyStartedError', { code: 6 }, { code: 5 }]) {
    assert.equal(isDuplicate(v), false);
  }
  assert.equal(isNotFound(named('WorkflowNotFoundError')), true);
  assert.equal(isNotFound({ code: 5 }), true);
  for (const v of [named('WorkflowExecutionAlreadyStartedError'), new Error('x'), null, undefined, 'WorkflowNotFoundError', { code: '5' }, { code: 6 }]) {
    assert.equal(isNotFound(v), false);
  }
});
