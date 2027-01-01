// Specification: every call of a turn is run once and recorded; a replayed call is answered from its
// record, without stored text where none was kept (SP-54, SP-57, SP-69, SP-204, SP-229). The record
// is Agents' over a scripted database; the attempt, the story and the permission are stubs.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { it } from 'vitest';
import {
  bindLocalTool,
  type LocalToolBinding,
} from '@offscreen/agents/composition';
import {
  createToolCallRuns,
  createTurnRecords,
} from '@offscreen/agents/persistence';
import { agentToolCall } from '@offscreen/agents/db';
import { context as telemetry } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import {
  scriptedDatabase,
  storedRow,
  storedRows,
  type Statement,
} from '@offscreen/db/testing';
import { createTextStore } from '@offscreen/text-versioning/store';
import { z } from 'zod';
import type { AttemptCancellation } from '../../../attempts/attempt-cancellation.state.js';
import type { RunningAttempt } from '../../../story/running-attempt.types.js';
import type { FileRead, ToolScope } from '../../../tools/story-tool.types.js';
import { ToolCallService, type ToolCallInput } from './tool-call.service.js';
import { SubmitTool } from '../../publication/submit.tool.js';
import { exporter, onlySpan } from '../../../../test/fixtures/run-spans.js';

telemetry.setGlobalContextManager(
  new AsyncLocalStorageContextManager().enable(),
);

const texts = createTextStore();

const attempt: RunningAttempt = {
  attemptId: 'attempt',
  storyId: 'story',
  stepId: 'step',
  base: 0,
  kind: 'opening',
  mode: 'scripted',
  actorId: 'actor',
  operationId: 'operation',
  executionRef: 'run',
  startedAt: new Date(0),
  capMicrousd: 0,
};

const scope: Omit<ToolScope, 'filesRead'> = {
  attempt,
  signal: new AbortController().signal,
  own: { collectionId: 'library', edition: 0 },
  references: [],
  skillVersionIds: [],
  nextPolicy: { steps: 1, toolCalls: 1, tokens: 1 },
  mode: 'scripted',
};

const row = (state: string, resultTextId: string | null = null) => ({
  scopeId: 'story',
  turnId: 'attempt',
  effectKey: 'attempt:e0',
  tool: 'echo',
  inputDigest: 'digest',
  state,
  resultTextId,
  createdAt: '2026-12-01T00:00:00Z',
  sequence: 1,
});

/** The digest the record keeps of a call. */
const digestCall = (tool: string, input: unknown): string =>
  createHash('sha256').update(JSON.stringify({ tool, input })).digest('hex');

/** A recorded call as the database stores it. */
const stored = (recorded: ReturnType<typeof row>) =>
  storedRow(agentToolCall, {
    scope_id: recorded.scopeId,
    turn_id: recorded.turnId,
    effect_key: recorded.effectKey,
    tool: recorded.tool,
    input_digest: recorded.inputDigest,
    state: recorded.state,
    result_text_id: recorded.resultTextId,
    created_at: recorded.createdAt,
    sequence: recorded.sequence,
  });

/** What one inserted row holds; `resultTextId` is absent where the statement leaves it to default. */
interface InsertedCall {
  readonly effectKey: unknown;
  readonly tool: unknown;
  readonly inputDigest: unknown;
  readonly state: unknown;
  readonly resultTextId: unknown;
}

/**
 * The database of one case: it finds `found` one by one, and notes every row that is inserted and
 * every result that is attached.
 */
function recordOver(
  found: (ReturnType<typeof row> | undefined)[],
  saved: InsertedCall[],
  unrun: unknown[],
  done: string[],
) {
  const inserted = ({ text, values }: Statement) => {
    // A call that never ran leaves its result to the default, so its row is one value shorter.
    const unran = text.includes('on conflict do nothing');
    const width = unran ? 6 : 7;
    for (let at = 0; at < values.length; at += width) {
      const [, , effectKey, tool, inputDigest, state, resultTextId] =
        values.slice(at, at + width);
      if (unran) {
        unrun.push({ effectKey, tool, inputDigest });
      } else {
        done.push('row');
        saved.push({ effectKey, tool, inputDigest, state, resultTextId });
      }
    }
    return [];
  };
  return scriptedDatabase([
    {
      statement: 'from "agent_tool_call"',
      optional: true,
      answer: (statement) => {
        const next = found.shift();
        return storedRows(next === undefined ? [] : [stored(next)])(statement);
      },
    },
    {
      statement: 'insert into "agent_tool_call"',
      optional: true,
      answer: inserted,
    },
    {
      statement: 'update "agent_tool_call"',
      optional: true,
      answer: ({ values }) => {
        done.push(`attach ${String(values[1])}`);
        return [];
      },
    },
  ]).db;
}

interface Case {
  readonly rows?: (ReturnType<typeof row> | undefined)[];
  readonly stored?: string;
  readonly erased?: boolean;
  readonly lost?: boolean;
  /** The digest the binding reports of the call it ran. */
  readonly intent?: string;
  /** This execution has sealed the attempt. */
  readonly sealed?: boolean;
  /** The permission asked before a call finds the attempt withdrawn. */
  readonly withdrawn?: boolean;
  /** The `submit` of the turn, in place of the one that does nothing. */
  readonly submit?: LocalToolBinding;
  /** What `echo` and `submit` come to instead of running. */
  readonly result?: Awaited<ReturnType<LocalToolBinding['invoke']>>;
  /** `echo` and `submit` come to `result` once only, and run after it. */
  readonly once?: boolean;
  /** The run is stopped from outside before the call, with this reason. */
  readonly stoppedBy?: Error;
}

/** The binding, saying which digest it ran the call under, as a host tool of Agents does. */
function reporting(
  binding: LocalToolBinding,
  intentSha256: string | undefined,
): LocalToolBinding {
  if (intentSha256 === undefined) {
    return binding;
  }
  return {
    ...binding,
    invoke: async (input, context) => ({
      ...(await binding.invoke(input, context)),
      custody: {
        rawInputSha256: 'raw',
        effectiveInput: input,
        toolVersion: '1',
        intentSha256,
      },
    }),
  };
}

function serviceOver(given: Case = {}) {
  const saved: InsertedCall[] = [];
  const unrun: unknown[] = [];
  const done: string[] = [];
  const asked: number[] = [];
  const read: unknown[] = [];
  let ran = 0;
  const seen: string[][] = [];
  const db = recordOver([...(given.rows ?? [])], saved, unrun, done);
  const echo = bindLocalTool(
    {
      name: 'echo',
      description: 'Echoes.',
      kind: given.lost ? 'write' : 'read',
      inputSchema: z.strictObject({ say: z.string() }),
      outputSchema: z.object({ said: z.string() }),
    },
    (input) => {
      ran += 1;
      return given.lost
        ? Promise.reject(new Error('the answer was lost'))
        : Promise.resolve({ said: input.say });
    },
  );
  const submit = bindLocalTool(
    {
      name: 'submit',
      description: 'Submits.',
      kind: 'write',
      inputSchema: z.strictObject({ say: z.string() }),
      outputSchema: z.strictObject({ sealed: z.literal(true) }),
    },
    (_input, _signal, observe) => {
      ran += 1;
      observe({ kind: 'known-applied', receiptRef: 'attempt' });
      return Promise.resolve({ sealed: true as const });
    },
  );
  /** A tool that notes which files its call was given, and reads one more. */
  const reading = (files: Map<string, FileRead>): LocalToolBinding => ({
    ...echo,
    name: 'read_file',
    invoke: async (input, context) => {
      seen.push([...files.keys()]);
      files.set('b.md', fileRead('b.md'));
      return await echo.invoke(input, context);
    },
  });
  const resulting = (binding: LocalToolBinding): LocalToolBinding => {
    const { result } = given;
    return result === undefined
      ? binding
      : {
          ...binding,
          invoke: (input, context) => {
            if (given.once === true && ran > 0) {
              return binding.invoke(input, context);
            }
            ran += 1;
            return Promise.resolve(result);
          },
        };
  };
  const service = new ToolCallService(
    [
      {
        bind: ({ filesRead }) =>
          Promise.resolve([
            resulting(reporting(echo, given.intent)),
            given.submit ?? resulting(submit),
            reading(filesRead),
          ]),
      },
    ],
    createToolCallRuns({
      db,
      texts: {
        prepareText: (content: string) => texts.prepareText(content),
        isScopeErased: () => {
          done.push('erased?');
          return Promise.resolve(given.erased ?? false);
        },
        putText: () => {
          done.push('text');
          return Promise.resolve('result-text');
        },
        readText: () => Promise.resolve(given.stored),
        readTexts: () => Promise.reject(new Error('no turn is listed')),
      },
      scopes: {
        lock: (_tx, storyId) =>
          Promise.resolve(void done.push(`lock ${storyId}`)),
        callRecorded: (storyId) =>
          Promise.resolve(void done.push(`announce ${storyId}`)),
      },
    }),
    createTurnRecords(db),
    {
      readOwned: (execution, mode) => {
        read.push([execution, mode]);
        return Promise.resolve(attempt);
      },
      hasSealed: () => Promise.resolve(given.sealed ?? false),
      stopIfWithdrawn: (_attempt, cancellation: AttemptCancellation) => {
        asked.push(ran);
        done.push('permission?');
        if (given.withdrawn === true) {
          cancellation.stop();
        }
        return Promise.resolve();
      },
    },
  );
  return { service, saved, unrun, done, asked, read, seen, ran: () => ran };
}

const fileRead = (path: string): FileRead => ({
  path,
  readAt: '2026-12-01T00:00:00.000Z',
  modifiedAtRead: '2026-12-01T00:00:00.000Z',
});

const call = (toolName = 'echo') => ({
  effectKey: 'attempt:e0',
  toolName,
  input: { say: 'hi' },
  ordinal: 1,
  toolCallId: 'call',
});

/** A call as plain data, as a turn asks it of its attempt. */
const inputOf = (
  toolName?: string,
  filesRead: readonly FileRead[] = [],
): ToolCallInput => ({
  attemptId: 'attempt',
  executionRef: 'run',
  scope: {
    own: scope.own,
    references: scope.references,
    skillVersionIds: scope.skillVersionIds,
    nextPolicy: scope.nextPolicy,
    mode: 'scripted',
  },
  call: call(toolName),
  filesRead,
});

/** One service and its call, not yet run, stopped from outside or not. */
function callOf(given: Case, toolName?: string) {
  const made = serviceOver(given);
  const outer = new AbortController();
  if (given.stoppedBy !== undefined) {
    outer.abort(given.stoppedBy);
  }
  const run = (filesRead?: readonly FileRead[]) =>
    made.service.answerCall(inputOf(toolName, filesRead), outer.signal);
  return { ...made, run };
}

const invoke = async (
  given: Case,
  toolName?: string,
  filesRead: readonly FileRead[] = [],
) => {
  const made = callOf(given, toolName);
  return { ...made, ...(await made.run(filesRead)) };
};

it('SP-57 a call runs, and its result is kept with its row', async () => {
  const { outcome, saved, service } = await invoke({});
  const [record] = saved;
  assert.ok(record);
  assert.deepEqual(outcome, { kind: 'ok', output: { said: 'hi' } });
  assert.deepEqual(
    (await service.bind(scope)).map((binding) => binding.name),
    ['echo', 'submit', 'read_file'],
  );
  assert.equal(record.state, 'applied');
  assert.equal(record.resultTextId, 'result-text');
});

it('SP-64 whether the attempt may go on is asked before each call runs', async () => {
  const going = await invoke({});
  assert.deepEqual(going.asked, [0]);
  assert.equal(going.withdrawn, false);
  const withdrawn = await invoke({ withdrawn: true });
  assert.equal(withdrawn.withdrawn, true);
});

it('SP-180 SP-92 a call that ran is announced once it is recorded, and one that did not run is not', async () => {
  const ran = await invoke({});
  assert.equal(ran.done.at(-1), 'announce story');
  assert.equal(ran.done.filter((step) => step === 'announce story').length, 1);
  const unknown = await invoke({}, 'no-such-tool');
  assert.ok(!unknown.done.includes('announce story'));
});

it('SP-57: a call with no stored result is answered by its state alone, and never runs again', async () => {
  for (const [state, expected] of [
    ['unknown', { kind: 'unknown', recoveryRef: 'attempt:e0' }],
    ['not_invoked', { kind: 'cancelled', effect: 'none' }],
    ['applied', { kind: 'ok', output: 'done' }],
  ] as const) {
    const { outcome, ran, saved } = await invoke(
      { rows: [row(state)] },
      'submit',
    );
    assert.deepEqual(outcome, expected);
    assert.equal(ran(), 0);
    assert.deepEqual(saved, []);
  }
});

it('SP-282: a stored result is answered as it was, with a refusal’s named problems', async () => {
  const refused = { kind: 'recoverable', code: 'invalid-proposal' };
  const ok = { kind: 'ok', output: 'Wrote.' };
  const synthesized = { kind: 'ok', output: 'done' };
  for (const [stored, state, expected] of [
    [
      { ...refused, detail: 'atHand: none' },
      'not_invoked',
      { ...refused, detail: 'atHand: none' },
    ],
    [refused, 'applied', refused],
    [ok, 'applied', ok],
    [{ other: true }, 'applied', synthesized],
    [undefined, 'applied', synthesized],
  ] as const) {
    const { outcome } = await invoke(
      {
        rows: [row(state, 'text')],
        ...(stored !== undefined && { stored: JSON.stringify(stored) }),
      },
      'submit',
    );
    assert.deepEqual(outcome, expected);
  }
});

it('SP-57 a tool the turn does not have is recorded as not invoked and refused', async () => {
  const { outcome, saved } = await invoke({}, 'made_up');
  const [record] = saved;
  assert.ok(record);
  assert.deepEqual(outcome, { kind: 'recoverable', code: 'unknown-tool' });
  assert.equal(record.state, 'not_invoked');
  assert.equal(record.inputDigest, digestCall('made_up', { say: 'hi' }));
});

it('SP-204 work of an erased story keeps its row without its text, and the agent gets no result', async () => {
  const late = await invoke({ erased: true });
  const [kept] = late.saved;
  assert.ok(kept);
  assert.deepEqual(late.outcome, { kind: 'cancelled', effect: 'applied' });
  assert.equal(kept.resultTextId, null);
  const unknown = await invoke({ erased: true }, 'made_up');
  assert.deepEqual(unknown.outcome, { kind: 'cancelled', effect: 'none' });
});

it('SP-69 SP-250 the calls that never ran are all handed to the record, each with a digest and no input', async () => {
  const { service, unrun } = serviceOver();
  const input = { say: 'a secret' };
  await service.recordNotInvoked(attempt, [
    { effectKey: 'attempt:s1:c0', tool: 'echo', input },
    { effectKey: 'attempt:s1:c1', tool: 'echo', input },
  ]);
  await service.recordNotInvoked(attempt, []);
  const inputDigest = digestCall('echo', input);
  assert.deepEqual(unrun, [
    { effectKey: 'attempt:s1:c0', tool: 'echo', inputDigest },
    { effectKey: 'attempt:s1:c1', tool: 'echo', inputDigest },
  ]);
});

it('SP-57 SP-204 the result is stored with its row under the story’s lock, after erasure is checked', async () => {
  const { done } = await invoke({});
  assert.deepEqual(done, [
    'permission?',
    'lock story',
    'erased?',
    'text',
    'row',
    'announce story',
  ]);
  const erased = await invoke({ erased: true });
  assert.deepEqual(erased.done, [
    'permission?',
    'lock story',
    'erased?',
    'row',
    'announce story',
  ]);
});

it('SP-279 a call whose acknowledgement was lost and that left no row is recorded unknown', async () => {
  const { outcome, saved, ran } = await invoke({ lost: true });
  assert.deepEqual(outcome, { kind: 'unknown', recoveryRef: 'attempt:e0' });
  assert.equal(ran(), 1);
  assert.deepEqual(
    saved.map((r) => [r.state, r.resultTextId]),
    [['unknown', null]],
  );
});

it('SP-57 SP-180 a write that left its row although its acknowledgement was lost answers a success and is announced', async () => {
  const { outcome, saved, done } = await invoke({
    lost: true,
    rows: [undefined, row('applied')],
  });
  assert.deepEqual(outcome, { kind: 'ok', output: 'done' });
  assert.equal(done.at(-1), 'announce story');
  assert.ok(!done.includes('text'));
  assert.deepEqual(saved, []);
});

it('SP-57 a row carries the digest the call was run under, or else that of the call', async () => {
  const reported = await invoke({ intent: 'intent' });
  assert.equal(reported.saved[0]?.inputDigest, 'intent');
  const plain = await invoke({});
  assert.equal(plain.saved[0]?.inputDigest, digestCall('echo', { say: 'hi' }));
});

it('SP-248 a submission already sealed is answered as accepted before the permission is asked', async () => {
  const accepted = { kind: 'ok', output: { sealed: true } };
  // The Worker stopped between the seal and the record.
  const unrecorded = await invoke({ sealed: true, withdrawn: true }, 'submit');
  assert.deepEqual(unrecorded.outcome, accepted);
  assert.equal(unrecorded.ran(), 0);
  assert.ok(!unrecorded.done.includes('permission?'));
  assert.equal(unrecorded.withdrawn, false);
  assert.deepEqual(
    unrecorded.saved.map((r) => [r.tool, r.state, r.resultTextId]),
    [['submit', 'applied', 'result-text']],
  );
  // It stopped after the record, or lost the acknowledgement of the seal.
  for (const state of ['applied', 'unknown']) {
    const recorded = await invoke(
      {
        sealed: true,
        withdrawn: true,
        rows: [row(state, 'text')],
        stored: JSON.stringify(accepted),
      },
      'submit',
    );
    assert.deepEqual(recorded.outcome, accepted, state);
    assert.ok(!recorded.done.includes('permission?'), state);
    assert.deepEqual(recorded.saved, [], state);
  }
});

it('SP-248 SP-64 without this execution’s seal the permission is asked before a call', async () => {
  for (const toolName of ['submit', 'echo']) {
    // Another execution's seal is none of this one's: `hasSealed` is false for it.
    const other = await invoke({ withdrawn: true }, toolName);
    assert.equal(other.done[0], 'permission?');
    assert.equal(other.withdrawn, true);
  }
  // A submission that was refused stays refused, sealed by a later call or not.
  const refused = await invoke(
    { sealed: true, rows: [row('not_invoked')] },
    'submit',
  );
  assert.deepEqual(refused.outcome, { kind: 'cancelled', effect: 'none' });
});

it('AGT-167 a copy that changed nothing attaches nothing to a record already there, and answers from it', async () => {
  // The first look finds no record; the other copy has recorded by the time this one does.
  const rows = [undefined, row('applied', 'text')];
  const stored = JSON.stringify({ kind: 'ok', output: 'the first' });
  for (const toolName of ['echo', 'made_up']) {
    const late = await invoke({ rows: [...rows], stored }, toolName);
    assert.deepEqual(late.outcome, { kind: 'ok', output: 'the first' });
    assert.deepEqual(late.saved, [], toolName);
    assert.ok(!late.done.includes('text'), toolName);
    assert.ok(!late.done.includes('attach result-text'), toolName);
  }
});

it('AGT-167 the copy whose change was committed attaches its result to the record', async () => {
  const { outcome, done, saved } = await invoke(
    { rows: [undefined, row('applied')] },
    'submit',
  );
  assert.deepEqual(outcome, { kind: 'ok', output: { sealed: true } });
  assert.ok(done.includes('attach result-text'));
  assert.deepEqual(saved, []);
});

const cancelled = {
  outcome: { kind: 'cancelled', effect: 'none' },
  disposition: { kind: 'known-no-effect' },
} as const;

const failedBeforeEffect = {
  outcome: { kind: 'failed', code: 'operation-error', effect: 'none' },
  disposition: { kind: 'known-no-effect' },
} as const;

it('SP-280 a write that failed before any effect ends its step with an error, leaves no record, and runs again', async () => {
  const made = callOf({ result: failedBeforeEffect, once: true }, 'submit');
  await assert.rejects(made.run(), /submit failed before it had any effect/);
  assert.equal(made.saved.length, 0);
  assert.ok(!made.done.includes('announce story'));
  const { outcome } = await made.run();
  assert.deepEqual(outcome, { kind: 'ok', output: { sealed: true } });
  assert.deepEqual(
    made.saved.map((r) => r.state),
    ['applied'],
  );
});

it('SP-280 a read that failed with an operation error leaves no record either', async () => {
  const made = callOf({ result: failedBeforeEffect }, 'echo');
  await assert.rejects(made.run(), /echo failed before it had any effect/);
  assert.deepEqual(made.saved, []);
});

it('SP-281 the error of a failed call says what kind of thing was thrown, and nothing of its message', async () => {
  class QueryError extends Error {
    override name = 'QueryError';
  }
  const thrown = new QueryError('insert failed for the secret page', {
    cause: Object.assign(new TypeError('the secret page'), { code: '23505' }),
  });
  const made = callOf(
    { result: { ...failedBeforeEffect, cause: thrown }, once: true },
    'submit',
  );
  await assert.rejects(made.run(), (error) => {
    assert.ok(error instanceof Error);
    assert.equal(
      error.message,
      'the tool submit failed before it had any effect: QueryError, TypeError 23505',
    );
    assert.equal(error.cause, undefined);
    return true;
  });
});

// The Activity of the step ends it with the stop, whatever the service threw.
it('SP-280 SP-301 a call stopped from outside before any effect ends with an error and leaves no record', async () => {
  const reason = new Error('the Worker shuts down');
  for (const result of [cancelled, failedBeforeEffect]) {
    const made = callOf({ result, stoppedBy: reason }, 'submit');
    await assert.rejects(
      made.run(),
      /^Error: the tool submit failed before it had any effect/,
    );
    assert.deepEqual(made.saved, []);
  }
});

it('SP-282 a refusal, an ended attempt, a failed projection and a withdrawn call stay answers', async () => {
  for (const code of [
    'attempt-ended',
    'projection-failed',
    'operation-refused-after-effect',
  ]) {
    const outcome = { kind: 'failed', code, effect: 'none' } as const;
    const made = await invoke(
      { result: { ...failedBeforeEffect, outcome } },
      'submit',
    );
    assert.deepEqual(made.outcome, outcome);
    assert.equal(made.saved.length, 1, code);
  }
  const refused = await invoke(
    {
      result: {
        ...failedBeforeEffect,
        outcome: { kind: 'recoverable', code: 'file-exists' },
      },
    },
    'submit',
  );
  assert.equal(refused.saved.length, 1);
  const withdrawn = await invoke(
    { result: failedBeforeEffect, withdrawn: true },
    'submit',
  );
  assert.deepEqual(withdrawn.outcome, failedBeforeEffect.outcome);
  assert.equal(withdrawn.saved.length, 1);
});

it('SP-57 SP-204 a failed call of an erased story is still answered', async () => {
  const { outcome, saved } = await invoke(
    { result: failedBeforeEffect, erased: true },
    'submit',
  );
  assert.deepEqual(outcome, { kind: 'cancelled', effect: 'none' });
  assert.deepEqual(saved, []);
});

it('SP-280 a call cancelled from outside before any effect leaves no record; a withdrawn one does', async () => {
  const reason = new Error('the Worker shuts down');
  const outside = callOf({ result: cancelled, stoppedBy: reason }, 'echo');
  await assert.rejects(outside.run(), /the tool echo failed/);
  assert.deepEqual(outside.saved, []);
  assert.ok(!outside.done.includes('announce story'));
  const withdrawn = await invoke(
    { result: cancelled, withdrawn: true },
    'submit',
  );
  assert.deepEqual(
    withdrawn.saved.map((r) => r.state),
    ['not_invoked'],
  );
});

it('AGT-167 a cancelled copy is answered from the record the other copy left', async () => {
  const { outcome, saved } = await invoke({
    result: cancelled,
    rows: [undefined, row('applied', 'text')],
    stored: JSON.stringify({ kind: 'ok', output: 'the first' }),
  });
  assert.deepEqual(outcome, { kind: 'ok', output: 'the first' });
  assert.deepEqual(saved, []);
});

it('AGT-169 a read recorded without a result runs again, and its result is stored', async () => {
  const { outcome, done, ran } = await invoke({
    rows: [row('applied'), row('applied')],
  });
  assert.equal(ran(), 1);
  assert.deepEqual(outcome, { kind: 'ok', output: { said: 'hi' } });
  assert.ok(done.includes('attach result-text'));
});

it('AGT-168 while the committed copy’s answer is not stored, the other copy is answered with a plain success', async () => {
  const { outcome, done } = await invoke(
    {
      rows: [undefined, row('applied')],
      result: {
        outcome: { kind: 'recoverable', code: 'file-exists' },
        disposition: { kind: 'known-no-effect' },
      },
    },
    'submit',
  );
  assert.deepEqual(outcome, { kind: 'ok', output: 'done' });
  assert.ok(!done.includes('text'));
});

it('AGT-167 a committed copy without a result to keep still replaces the refusal on the record', async () => {
  const { done } = await invoke(
    {
      rows: [undefined, row('not_invoked', 'text')],
      result: {
        outcome: { kind: 'cancelled', effect: 'applied' },
        disposition: { kind: 'known-applied', receiptRef: 'attempt' },
      },
    },
    'submit',
  );
  assert.ok(done.includes('attach null'));
});

it('SP-54 a call is given the files read and returns them, and keeps none itself', async () => {
  const made = serviceOver();
  const ask = async (effectKey: string, filesRead: readonly FileRead[]) => {
    const input = inputOf('read_file', filesRead);
    return await made.service.answerCall(
      { ...input, call: { ...input.call, effectKey } },
      new AbortController().signal,
    );
  };
  const first = await ask('attempt:e0', [fileRead('a.md')]);
  assert.deepEqual(first.filesRead, [fileRead('a.md'), fileRead('b.md')]);
  await ask('attempt:e1', []);
  assert.deepEqual(made.seen, [['a.md'], []]);
});

it('SP-54 a call answered from its record returns the files it was given', async () => {
  const { filesRead } = await invoke({ rows: [row('applied')] }, 'submit', [
    fileRead('a.md'),
  ]);
  assert.deepEqual(filesRead, [fileRead('a.md')]);
});

it('SP-64 SP-207 each call reads its attempt and asks its permission again, whatever its input carries', async () => {
  const made = callOf({});
  await made.run();
  await made.run();
  const execution = { attemptId: 'attempt', executionRef: 'run' };
  assert.deepEqual(made.read, [
    [execution, 'scripted'],
    [execution, 'scripted'],
  ]);
  assert.equal(made.asked.length, 2);
});

/** The value as it arrives over JSON, which must be the value that was sent. */
function overJson<Value>(value: Value): Value {
  const arrived: unknown = JSON.parse(JSON.stringify(value));
  assert.deepEqual(arrived, value);
  return arrived;
}

it('SP-242 a call and its answer go through JSON and come back equal', async () => {
  const answer = overJson(
    await serviceOver().service.answerCall(
      overJson(inputOf('read_file', [fileRead('a.md')])),
      new AbortController().signal,
    ),
  );
  assert.deepEqual(answer.filesRead, [fileRead('a.md'), fileRead('b.md')]);
});

/** `submit` as built, over a check that replaced three values, called in a turn. */
async function sealingSubmit(kind: 'opening' | 'setup', sealed: boolean) {
  const tool = new SubmitTool(
    {
      check: () =>
        Promise.resolve({
          ok: true as const,
          proposal: { publish: [], atHand: [] },
          ...(kind === 'opening' && { replaced: 3 }),
        }),
    },
    { seal: () => Promise.resolve(sealed) },
  );
  const [binding] = await tool.bind({
    ...scope,
    attempt: { ...attempt, kind },
    filesRead: new Map(),
  });
  assert.ok(binding);
  const made = serviceOver({ submit: binding });
  exporter.reset();
  const input = { publish: [], atHand: [] };
  await made.service.answerCall(
    {
      ...inputOf('submit'),
      call: {
        ...call('submit'),
        input:
          kind === 'setup'
            ? input
            : { ...input, passage: { text: 'x' }, options: [], remove: [] },
      },
    },
    new AbortController().signal,
  );
  return onlySpan().attributes;
}

it('SP-398 the span of the submit that seals says how many values were replaced, and none of them', async () => {
  const sealing = await sealingSubmit('opening', true);
  assert.equal(sealing['offscreen.story.look.replaced'], 3);
  for (const [kind, sealed] of [
    ['opening', false],
    ['setup', true],
  ] as const) {
    const other = await sealingSubmit(kind, sealed);
    assert.ok(!('offscreen.story.look.replaced' in other), kind);
  }
});
