// Specification: every call of a turn is run once and recorded; a replayed call is answered from its
// record, without stored text where none was kept (SP-54, SP-57, SP-69, SP-204, SP-229). The
// repository, the attempt, the story and the permission are stubs.
import assert from 'node:assert/strict';
import { it } from 'vitest';
import {
  bindLocalTool,
  type LocalToolBinding,
} from '@offscreen/agents/composition';
import type { Tx } from '@offscreen/db';
import { AttemptCancellation } from '../../../attempts/attempt-cancellation.state.js';
import { scriptedDatabase } from '@offscreen/db/testing';
import { createTextStore } from '@offscreen/text-versioning/store';
import { z } from 'zod';
import type { RunningAttempt } from '../../../story/running-attempt.types.js';
import type { FileRead, ToolScope } from '../../../tools/story-tool.types.js';
import type { CallRecord, ToolCallRepository } from './tool-call.repository.js';
import { digestCall } from './tool-call.rules.js';
import { ToolCallService } from './tool-call.service.js';

const texts = createTextStore();

const attempt: RunningAttempt = {
  attemptId: 'attempt',
  storyId: 'story',
  stepId: 'step',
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
};

const row = (state: string, resultTextId: string | null = null) => ({
  storyId: 'story',
  attemptId: 'attempt',
  effectKey: 'attempt:e0',
  tool: 'echo',
  inputDigest: 'digest',
  state,
  resultTextId,
  createdAt: '2026-12-01T00:00:00Z',
  sequence: 1,
});

interface Case {
  readonly rows?: (ReturnType<typeof row> | undefined)[];
  readonly stored?: string;
  readonly erased?: boolean;
  readonly known?: string[];
  readonly lost?: boolean;
  /** The digest the binding reports of the call it ran. */
  readonly intent?: string;
  /** This execution has sealed the attempt. */
  readonly sealed?: boolean;
  /** The permission asked before a call finds the attempt withdrawn. */
  readonly withdrawn?: boolean;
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
  const saved: CallRecord[] = [];
  const unrun: unknown[] = [];
  const done: string[] = [];
  const asked: number[] = [];
  let ran = 0;
  const seen: string[][] = [];
  const found = [...(given.rows ?? [])];
  const records: Pick<ToolCallRepository, keyof ToolCallRepository> = {
    find: () => Promise.resolve(found.shift()),
    listKnownKeys: () => Promise.resolve(new Set(given.known)),
    saveNotInvoked: (_scope, calls) =>
      Promise.resolve(void unrun.push(...calls)),
    save: (_tx, record) => {
      done.push('row');
      saved.push(record);
      return Promise.resolve();
    },
    attachResult: (_tx, _identity, id: string | null) =>
      Promise.resolve(void done.push(`attach ${String(id)}`)),
  };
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
  const { db } = scriptedDatabase();
  const service = new ToolCallService(
    [
      {
        bind: ({ filesRead }) =>
          Promise.resolve([
            resulting(reporting(echo, given.intent)),
            resulting(submit),
            reading(filesRead),
          ]),
      },
    ],
    records,
    {
      prepareText: (content: string) => texts.prepareText(content),
      isScopeErased: () => {
        done.push('erased?');
        return Promise.resolve(given.erased ?? false);
      },
      putTexts: () => {
        done.push('text');
        return Promise.resolve({ erased: false, ids: ['result-text'] });
      },
      readTexts: (_tx: unknown, _storyId: string, ids: readonly string[]) =>
        Promise.resolve(
          ids.map((id) =>
            given.stored === undefined
              ? { id, state: 'missing' }
              : { id, state: 'present', text: given.stored },
          ),
        ),
    },
    {
      inTransaction: <T>(work: (tx: Tx) => Promise<T>) => db.transaction(work),
      lockStory: (_tx, storyId) => {
        done.push(`lock ${storyId}`);
        return Promise.resolve(undefined);
      },
    },
    {
      announceSilently: (storyId: string) =>
        Promise.resolve(void done.push(`announce ${storyId}`)),
    },
    {
      hasSealed: () => Promise.resolve(given.sealed ?? false),
      stopIfWithdrawn: (_attempt, cancellation) => {
        asked.push(ran);
        done.push('permission?');
        if (given.withdrawn === true) {
          cancellation.stop();
        }
        return Promise.resolve();
      },
    },
  );
  return { service, saved, unrun, done, asked, seen, ran: () => ran };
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

const invoke = async (
  given: Case,
  toolName?: string,
  filesRead: readonly FileRead[] = [],
) => {
  const made = serviceOver(given);
  const bound = await made.service.bind(scope);
  const outer = new AbortController();
  if (given.stoppedBy !== undefined) {
    outer.abort(given.stoppedBy);
  }
  const cancellation = new AttemptCancellation(outer.signal);
  const answered = await bound.invoke(call(toolName), {
    cancellation,
    filesRead,
  });
  return { ...made, bound, cancellation, ...answered };
};

it('SP-57 a call runs, and its result is kept with its row', async () => {
  const { outcome, saved, bound } = await invoke({});
  const [record] = saved;
  assert.ok(record);
  assert.deepEqual(outcome, { kind: 'ok', output: { said: 'hi' } });
  assert.deepEqual(
    bound.bindings.map((binding) => binding.name),
    ['echo', 'submit', 'read_file'],
  );
  assert.equal(record.state, 'applied');
  assert.equal(record.resultTextId, 'result-text');
});

it('SP-64 whether the attempt may go on is asked before each call runs', async () => {
  const going = await invoke({});
  assert.deepEqual(going.asked, [0]);
  assert.equal(going.cancellation.isCancelled, false);
  const withdrawn = await invoke({ withdrawn: true });
  assert.equal(withdrawn.cancellation.isCancelled, true);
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

it('SP-57: a stored result is answered as it was, with a refusal’s named problems', async () => {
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

it('SP-69 the calls of an unused answer are recorded as never run, but not twice', async () => {
  const { service, unrun } = serviceOver({ known: ['step-1:a'] });
  await service.recordNotInvoked(attempt, [
    { effectKey: 'step-1:a', tool: 'echo', input: {} },
    { effectKey: 'step-1:b', tool: 'echo', input: {} },
  ]);
  await service.recordNotInvoked(attempt, []);
  assert.deepEqual(unrun, [
    {
      effectKey: 'step-1:b',
      tool: 'echo',
      inputDigest: digestCall('echo', {}),
    },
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

it('SP-57 a call whose acknowledgement was lost and that left no row is recorded unknown', async () => {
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
  assert.equal(unrecorded.cancellation.isCancelled, false);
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
    assert.equal(other.cancellation.isCancelled, true);
  }
  // A submission that was refused stays refused, sealed by a later call or not.
  const refused = await invoke(
    { sealed: true, rows: [row('not_invoked')] },
    'submit',
  );
  assert.deepEqual(refused.outcome, { kind: 'cancelled', effect: 'none' });
});

it('SP-249 a copy that changed nothing attaches nothing to a record already there, and answers from it', async () => {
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

it('SP-249 the copy whose change was committed attaches its result to the record', async () => {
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

/** One service and one call of it, stopped from outside or not. */
async function callOf(given: Case, toolName: string) {
  const made = serviceOver(given);
  const bound = await made.service.bind(scope);
  const outer = new AbortController();
  if (given.stoppedBy !== undefined) {
    outer.abort(given.stoppedBy);
  }
  const cancellation = new AttemptCancellation(outer.signal);
  const run = () =>
    bound.invoke(call(toolName), { cancellation, filesRead: [] });
  return { ...made, run };
}

it('SP-57 a write that failed before any effect ends its step with an error, leaves no record, and runs again', async () => {
  const made = await callOf(
    { result: failedBeforeEffect, once: true },
    'submit',
  );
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

it('SP-57 a read that failed with an operation error leaves no record either', async () => {
  const made = await callOf({ result: failedBeforeEffect }, 'echo');
  await assert.rejects(made.run(), /echo failed before it had any effect/);
  assert.deepEqual(made.saved, []);
});

it('SP-64 a call stopped from outside before any effect ends with the reason it was stopped with', async () => {
  const reason = new Error('the Worker shuts down');
  for (const result of [cancelled, failedBeforeEffect]) {
    const made = await callOf({ result, stoppedBy: reason }, 'submit');
    await assert.rejects(made.run(), (error) => error === reason);
    assert.deepEqual(made.saved, []);
  }
});

it('SP-57 a refusal, an ended attempt, a failed projection and a withdrawn call stay answers', async () => {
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

it('SP-57 a call cancelled from outside before any effect leaves no record; a withdrawn one does', async () => {
  const outside = await callOf({ result: cancelled }, 'echo');
  await assert.rejects(outside.run());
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

it('SP-249 a cancelled copy is answered from the record the other copy left', async () => {
  const { outcome, saved } = await invoke({
    result: cancelled,
    rows: [undefined, row('applied', 'text')],
    stored: JSON.stringify({ kind: 'ok', output: 'the first' }),
  });
  assert.deepEqual(outcome, { kind: 'ok', output: 'the first' });
  assert.deepEqual(saved, []);
});

it('SP-57 a read recorded without a result runs again, and its result is stored', async () => {
  const { outcome, done, ran } = await invoke({
    rows: [row('applied'), row('applied')],
  });
  assert.equal(ran(), 1);
  assert.deepEqual(outcome, { kind: 'ok', output: { said: 'hi' } });
  assert.ok(done.includes('attach result-text'));
});

it('SP-266 while the committed copy’s answer is not stored, the other copy is answered with a plain success', async () => {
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

it('SP-249 a committed copy without a result to keep still replaces the refusal on the record', async () => {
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
  const bound = await made.service.bind(scope);
  const cancellation = new AttemptCancellation(new AbortController().signal);
  const ask = async (effectKey: string, filesRead: readonly FileRead[]) =>
    await bound.invoke(
      { ...call('read_file'), effectKey },
      { cancellation, filesRead },
    );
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
