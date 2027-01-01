// Specification: one funded model call and an agent's step through `ModelCallService`, with the
// database scripted and Usage's fake holding the attempts (MEX-1 to MEX-3, MEX-8 to MEX-17, MEX-21,
// MEX-53). Its repository, its budget and its rules run for real. Provider-free.
import assert from 'node:assert/strict';
import { DrizzleQueryError } from 'drizzle-orm';
import { afterEach, beforeEach, describe, it, vi } from 'vitest';
import { SpanKind, SpanStatusCode } from '@opentelemetry/api';
import type { StepRequest } from '@offscreen/agents/turn';
import { turnWordingDigest } from '@offscreen/agents/turn-wording';
import type { TextStoreService } from '@offscreen/text-versioning/store';
import {
  ATTEMPT,
  CALL_ID,
  LATER,
  NOW,
  OPERATION,
  PRICES,
  RECORDED_INPUTS,
  RESULT_TEXT,
  SCOPE,
  callRow,
  field,
  inputOf,
  issued,
  refusal,
  reported,
  scenario,
  seededAttempt,
  sentOutcome,
  throwingLogger,
  unsentOutcome,
  unstated,
  type Options,
} from '../test/fixtures/call-world.js';
import { callParts } from '../test/fixtures/call-parts.js';
import type { ModelCallDeps } from '../test/fixtures/services.js';
import { exporter, onlySpan } from '../test/fixtures/spans.js';
import { ModelCallService } from './model-call.service.js';
import {
  ModelCallUnacknowledged,
  ScopeMismatch,
} from './record/model-call.errors.js';
import { CallRecordService } from './record/call-record.service.js';
import { CallTraceState } from './record/call-trace.state.js';
import type { ModelCallInput, Row } from './record/model-call.types.js';
import type { StepSource } from './steps/step.types.js';

function callsOf(deps: ModelCallDeps) {
  const { texts, record, budget, log } = callParts(deps);
  return new ModelCallService(record, budget, deps.clock, texts, log);
}

const runModelCall = (deps: ModelCallDeps, input: ModelCallInput) =>
  callsOf(deps).runModelCall(deps.invoker, input);

const generateStep = (deps: ModelCallDeps, source: StepSource) =>
  callsOf(deps).generateStep(deps.invoker, source);

const DIGEST = 'a'.repeat(64);

const REFUSED_LINE = 'model call refused for the supplier account';

const refusedAccount = () =>
  sentOutcome({
    result: {
      kind: 'refused',
      code: 'account_refused',
      reason: 'credit_short',
    },
    evidence: { ...unstated(), status: 402 },
  });

const settlingRow = (over: Partial<Row> = {}) =>
  callRow({ state: 'reserved', usageAttemptId: ATTEMPT, ...over });

beforeEach(() => {
  exporter.reset();
});

describe('the call and its record', () => {
  it('MEX-1 MEX-2 MEX-5 MEX-8 MEX-13 MEX-16 MEX-189 a first run records, reserves, authorizes, sends once and accepts', async () => {
    const s = await scenario();
    const result = await runModelCall(s.deps, s.input);
    assert.equal(result.kind, 'accepted');
    assert.deepEqual(
      s.events.filter((e) => e !== 'admit'),
      [
        'scope-lock',
        'insert model_call',
        'usage:financeTransaction',
        'scope-lock',
        'usage:reserveAttempt',
        'usage:financeTransaction',
        'scope-lock',
        'usage:authorizeAttempt',
        'usage:financeTransaction',
        'scope-lock',
        'usage:settleAttempt',
      ],
    );
    // The input is stored under the scope lock before the row that names it.
    const stored = issued(s.statements, 'insert into "stored_text"');
    assert.equal(stored.length, 2);
    assert.ok(
      s.statements.findIndex((x) =>
        x.text.startsWith('insert into "stored_text"'),
      ) <
        s.statements.findIndex((x) =>
          x.text.startsWith('insert into "model_call"'),
        ),
    );
    assert.ok(
      s.statements
        .find((x) => x.text.startsWith('insert into "model_call"'))
        ?.values.includes(LATER.toISOString()),
    );
    assert.deepEqual(s.usage.inputsOf('reserveAttempt'), [
      {
        operationId: s.input.operationId,
        execution: s.input.execution,
        attemptKey: `model-call/${CALL_ID}/1`,
        source: 'llm',
        provider: 'openrouter',
        item: 'model-a',
        host: 'host-a',
        amountMicrousd: 1_000n,
      },
    ]);
    assert.equal(s.seen.invoked, 1);
    assert.deepEqual(s.seen.permits, [true, false]);
    assert.equal(s.seen.deadlineAt, LATER.getTime());
    assert.equal(
      issued(s.statements, 'update "model_call"')
        .at(-1)
        ?.values.includes('accepted'),
      true,
    );
  });

  it('MEX-221 MEX-222 a recorded call holds what its consumer names and what Models says of the request', async () => {
    const s = await scenario();

    await runModelCall(s.deps, s.input);

    const [insert] = issued(s.statements, 'insert into "model_call"');
    assert.ok(insert?.values.includes(JSON.stringify(RECORDED_INPUTS)));
    assert.equal(s.seen.prepared, 1);
  });

  it.each([{ named: {} }, { named: { fixed: '' } }])(
    'MEX-223 a call whose instructions are named $named fails and nothing is stored, reserved or sent',
    async ({ named }) => {
      const s = await scenario({ input: { instructionIds: named } });

      await assert.rejects(runModelCall(s.deps, s.input), {
        name: 'Error',
        message: 'a model call names no identity of its instructions',
      });

      assert.deepEqual(issued(s.statements, 'insert'), []);
      assert.deepEqual(s.usage.calls, []);
      assert.equal(s.seen.invoked, 0);
    },
  );

  it('MEX-60 a call whose input cannot be stored (an erased scope) is cancelled and nothing is reserved or sent', async () => {
    const s = await scenario({ world: { erased: true } });
    assert.deepEqual(await runModelCall(s.deps, s.input), {
      kind: 'failed',
      reason: 'cancelled',
    });
    assert.deepEqual(s.usage.calls, []);
    assert.equal(s.seen.invoked, 0);
  });

  it('MEX-2 MEX-9 a first run already past its deadline records nothing and fails as deadline', async () => {
    const s = await scenario({ clock: () => new Date(LATER.getTime() + 1) });
    assert.deepEqual(await runModelCall(s.deps, s.input), {
      kind: 'failed',
      reason: 'deadline',
    });
    assert.equal(issued(s.statements, 'insert').length, 0);
    assert.equal(s.seen.invoked, 0);
  });

  it('MEX-2 a call erased with its scope right after it was recorded fails as deadline and sends nothing', async () => {
    const s = await scenario({ world: { lostAfterInsert: true } });
    assert.deepEqual(await runModelCall(s.deps, s.input), {
      kind: 'failed',
      reason: 'deadline',
    });
    assert.deepEqual(s.usage.calls, []);
    assert.equal(s.seen.invoked, 0);
  });

  it('MEX-2 MEX-9 a recorded call that reached its stored deadline is not reserved or sent', async () => {
    const s = await scenario({
      world: { row: callRow({ deadline: NOW.toISOString() }) },
    });
    assert.deepEqual(await runModelCall(s.deps, s.input), {
      kind: 'failed',
      reason: 'deadline',
    });
    assert.deepEqual(s.usage.calls, []);
  });

  it('MEX-3 a call naming another scope for its operation throws before any lock, write or send', async () => {
    const s = await scenario({
      world: {
        row: callRow({ scopeId: '00000000-0000-4000-8000-0000000000b2' }),
      },
    });
    await assert.rejects(runModelCall(s.deps, s.input), ScopeMismatch);
    assert.equal(s.statements.length, 1);
    assert.deepEqual(s.events, []);
    assert.equal(s.seen.invoked, 0);
  });

  it('MEX-3 a row bound to another scope after the first check also throws', async () => {
    // The first check finds the caller's scope; the row read finds another run's.
    const s = await scenario({
      world: {
        row: callRow({ scopeId: '00000000-0000-4000-8000-0000000000b2' }),
        bound: '00000000-0000-4000-8000-0000000000b1',
      },
    });
    await assert.rejects(runModelCall(s.deps, s.input), ScopeMismatch);
    assert.deepEqual(s.usage.calls, []);
  });

  it('MEX-60 an input the erased scope takes no more is encoded before the lock and never sent', async () => {
    const s = await scenario();
    const steps: string[] = [];
    const texts: Pick<
      TextStoreService,
      'prepareText' | 'isScopeErased' | 'putText' | 'readText'
    > = {
      prepareText: (text) => {
        steps.push('prepare');
        return Promise.resolve({ text, digest: DIGEST, byteLength: 1 });
      },
      putText: () => {
        steps.push('put');
        return Promise.resolve(undefined);
      },
      isScopeErased: () => Promise.resolve(true),
      readText: () => Promise.resolve(undefined),
    };
    const { rows, budget, log } = callParts(s.deps);
    const calls = new ModelCallService(
      new CallRecordService(s.deps.db, rows, texts, log),
      budget,
      s.deps.clock,
      texts,
      log,
    );

    const result = await calls.runModelCall(s.deps.invoker, s.input);

    assert.deepEqual(result, { kind: 'failed', reason: 'cancelled' });
    assert.deepEqual(steps, ['prepare', 'put']);
    assert.equal(s.seen.invoked, 0);
  });
});
describe('the recorded input', () => {
  const recordedText = JSON.stringify({
    instructions: 'Be brief',
    prompt: 'yo',
  });
  const refused = { kind: 'failed', reason: 'model_failure' };

  for (const [when, over] of [
    ['before its reservation', { state: 'recorded' }],
    ['after its reservation', { state: 'reserved', usageAttemptId: ATTEMPT }],
    ['after its release', { state: 'released', usageAttemptId: ATTEMPT }],
  ] as const) {
    it(`MEX-206 a call taken up ${when} with another input sends nothing and is left as it is; the recorded input goes out`, async () => {
      const s = await scenario({
        world: { row: callRow(over), inputText: { text: recordedText } },
      });
      assert.deepEqual(await runModelCall(s.deps, s.input), refused);
      assert.deepEqual(s.usage.calls, []);
      assert.equal(s.seen.invoked, 0);
      assert.deepEqual(issued(s.statements, 'update "model_call"'), []);
      assert.deepEqual(s.log.error.mock.calls, [
        [
          { operationId: s.input.operationId, ordinal: 1 },
          'model call run with another input than it recorded',
        ],
      ]);

      await runModelCall(s.deps, { ...s.input, inputText: recordedText });
      assert.equal(s.seen.invoked, 1);
    });
  }

  it('MEX-206 a first run that another run recorded first, with another input, sends nothing', async () => {
    const s = await scenario({ world: { inputText: { text: recordedText } } });
    assert.deepEqual(await runModelCall(s.deps, s.input), refused);
    assert.deepEqual(s.usage.calls, []);
    assert.equal(s.seen.invoked, 0);
  });

  const otherInputs = [
    {
      what: 'another wording',
      inputs: { ...RECORDED_INPUTS, instructions: { fixed: 'fixed-2' } },
    },
    {
      what: 'another tool',
      inputs: {
        ...RECORDED_INPUTS,
        tools: [{ name: 'look', digest: 'look-2' }],
      },
    },
    {
      what: 'another setting',
      inputs: { ...RECORDED_INPUTS, settings: { max_tokens: 99 } },
    },
  ];
  const missing = [
    [
      { operationId: OPERATION, ordinal: 1 },
      'model call recorded input is missing or damaged',
    ],
  ];
  const sentWithOther = [
    [
      { operationId: OPERATION, ordinal: 1 },
      'model call run with another wording, tool, model or setting than it recorded',
    ],
  ];

  it.each(otherInputs)(
    'MEX-206 a released call that recorded $what sends nothing and is left as it is',
    async ({ inputs }) => {
      const s = await scenario({
        world: {
          row: callRow({ state: 'released', usageAttemptId: ATTEMPT, inputs }),
        },
      });

      const result = await runModelCall(s.deps, s.input);

      assert.deepEqual(result, refused);
      assert.deepEqual(s.usage.calls, []);
      assert.equal(s.seen.invoked, 0);
      assert.deepEqual(issued(s.statements, 'update "model_call"'), []);
      assert.deepEqual(s.log.error.mock.calls, sentWithOther);
    },
  );

  it('MEX-206 a released call that did not record what it was sent with sends nothing, and its record is called missing', async () => {
    const s = await scenario({
      world: {
        row: callRow({
          state: 'released',
          usageAttemptId: ATTEMPT,
          inputs: null,
        }),
      },
    });

    const result = await runModelCall(s.deps, s.input);

    assert.deepEqual(result, refused);
    assert.deepEqual(s.usage.calls, []);
    assert.deepEqual(s.log.error.mock.calls, missing);
  });

  it('MEX-206 a first run that another run recorded first, with another tool, sends nothing', async () => {
    const s = await scenario({
      world: { raced: callRow({ inputs: otherInputs[1]?.inputs }) },
    });

    const result = await runModelCall(s.deps, s.input);

    assert.deepEqual(result, refused);
    assert.deepEqual(s.usage.calls, []);
    assert.equal(s.seen.invoked, 0);
    assert.deepEqual(s.log.error.mock.calls, sentWithOther);
  });

  it('MEX-17 MEX-74 a call that was sent is answered from its record, whatever it would be sent with now', async () => {
    const s = await scenario({
      world: {
        row: callRow({
          state: 'accepted',
          resultTextId: RESULT_TEXT,
          inputs: null,
        }),
        resultText: { text: '{"kind":"answer"}' },
      },
    });

    const result = await runModelCall(s.deps, s.input);

    assert.deepEqual(result, {
      kind: 'accepted',
      resultText: '{"kind":"answer"}',
    });
    assert.equal(s.seen.prepared, 0);
  });

  it('MEX-206 a call whose recorded input cannot be read, though its scope is not erased, is not sent', async () => {
    const s = await scenario({
      world: { row: callRow(), inputText: undefined },
    });
    assert.deepEqual(await runModelCall(s.deps, s.input), refused);
    assert.equal(s.seen.invoked, 0);
    assert.deepEqual(s.log.error.mock.calls, missing);
  });

  it('MEX-209 a refused input ends the call failed also when its line cannot be written', async () => {
    const s = await scenario({
      logger: throwingLogger(),
      world: { row: callRow(), inputText: { text: recordedText } },
    });
    assert.deepEqual(await runModelCall(s.deps, s.input), refused);
    assert.equal(s.log.error.mock.calls.length, 1);
    assert.equal(s.seen.invoked, 0);
  });

  it('MEX-207 a call whose scope was erased after it was recorded is released and cancelled, never sent', async () => {
    const s = await scenario({
      world: {
        row: callRow({
          state: 'reserved',
          usageAttemptId: ATTEMPT,
          inputs: null,
        }),
        erased: true,
        inputText: { text: recordedText, erased: true },
      },
    });
    assert.deepEqual(await runModelCall(s.deps, s.input), {
      kind: 'failed',
      reason: 'cancelled',
    });
    assert.equal(s.seen.invoked, 0);
    assert.equal(s.usage.inputsOf('releaseAttempt').length, 1);
    assert.deepEqual(s.usage.inputsOf('authorizeAttempt'), []);
  });

  it('MEX-20 a failed write of the record has what db threw for that write as its cause, unchanged', async () => {
    const failure = Object.assign(new Error('database error 55P03'), {
      code: '55P03',
      severity: 'ERROR',
      table: 'stored_text',
    });
    const s = await scenario({
      world: {
        failing: new Map([['insert into "stored_text"', failure]]),
      },
    });
    await assert.rejects(runModelCall(s.deps, s.input), (error) => {
      assert.ok(error instanceof ModelCallUnacknowledged);
      assert.ok(error.cause instanceof DrizzleQueryError);
      assert.match(error.cause.query, /insert into "stored_text"/u);
      assert.strictEqual(error.cause.cause, failure);
      return true;
    });
  });

  it('MEX-20 a busy database at the first record or at the reset of a released call throws ModelCallUnacknowledged', async () => {
    const busy = () => new Error('canceling statement due to lock timeout');
    for (const [statement, row] of [
      ['insert into "model_call"', undefined],
      ['update "model_call" set', callRow({ state: 'released' })],
    ] as const) {
      const s = await scenario({
        world: { row, failing: new Map([[statement, busy()]]) },
      });
      await assert.rejects(
        runModelCall(s.deps, s.input),
        ModelCallUnacknowledged,
      );
      assert.equal(s.seen.invoked, 0);
    }
  });
});

describe('dispatch', () => {
  it('MEX-8 a request whose bytes changed after it was priced is not sent, and its reservation is released', async () => {
    const s = await scenario({
      script: { outcome: sentOutcome(), unstable: true },
      world: { row: callRow() },
    });
    assert.deepEqual(await runModelCall(s.deps, s.input), { kind: 'released' });
    assert.deepEqual(s.seen.permits, [false]);
    assert.deepEqual(s.usage.inputsOf('releaseAttempt'), [
      { attemptId: ATTEMPT, execution: s.input.execution, notSent: true },
    ]);
    assert.deepEqual(s.usage.inputsOf('settleAttempt'), []);
    // Serialized once: what was priced is what the permit holds.
    assert.equal(s.seen.prepared, 1);
  });

  it('MEX-9 MEX-106 a call that reaches its deadline after its reservation is released, never authorized or sent', async () => {
    const s = await scenario({
      world: { row: callRow({ state: 'reserved', usageAttemptId: ATTEMPT }) },
      // The deadline is reached between the reservation and the send.
      clock: () => LATER,
    });
    assert.deepEqual(await runModelCall(s.deps, s.input), {
      kind: 'failed',
      reason: 'deadline',
    });
    assert.deepEqual(
      s.usage.calls.map(({ name }) => name),
      [
        'financeTransaction',
        'reserveAttempt',
        'financeTransaction',
        'releaseAttempt',
      ],
    );
    assert.equal(s.seen.invoked, 0);
  });

  it('MEX-106 MEX-107 a cancelled call is released exactly once and never sent; an unacknowledged release leaves it held', async () => {
    const controller = new AbortController();
    controller.abort();
    const request = { ...scopeRequest(), abortSignal: controller.signal };
    const s = await scenario({
      world: { row: callRow() },
      input: { request },
    });
    assert.deepEqual(await runModelCall(s.deps, s.input), {
      kind: 'failed',
      reason: 'cancelled',
    });
    assert.equal(s.usage.inputsOf('releaseAttempt').length, 1);
    assert.equal(s.seen.invoked, 0);
    const held = await scenario({
      world: { row: callRow() },
      input: { request },
      tell: (u) => {
        u.answer('releaseAttempt', { kind: 'not_reserved' });
      },
    });
    assert.deepEqual(await runModelCall(held.deps, held.input), {
      kind: 'held',
    });
  });
});

function scopeRequest() {
  return {
    maxOutputTokens: 100,
    instructions: 'Be brief',
    messages: [{ role: 'user' as const, content: 'hi' }],
  };
}

describe('the send', () => {
  it('MEX-10 MEX-106 a step Models proved unsent releases the authorized attempt as not sent, so a later run may send', async () => {
    const s = await scenario({
      world: { row: callRow() },
      script: { outcome: unsentOutcome(), skipPermit: true },
    });
    assert.deepEqual(await runModelCall(s.deps, s.input), { kind: 'released' });
    assert.deepEqual(s.usage.inputsOf('releaseAttempt'), [
      { attemptId: ATTEMPT, execution: s.input.execution, notSent: true },
    ]);
    assert.deepEqual(s.usage.inputsOf('settleAttempt'), []);
  });

  it('MEX-107 a proven-unsent step whose release Usage does not acknowledge leaves the call held', async () => {
    const s = await scenario({
      world: { row: callRow() },
      script: { outcome: unsentOutcome(), skipPermit: true },
      tell: (u) => {
        u.answer('releaseAttempt', { kind: 'not_reserved' });
      },
    });
    assert.deepEqual(await runModelCall(s.deps, s.input), { kind: 'held' });
  });

  it('MEX-8 the permit is bound to the exact wire: other bytes are refused and the permit is used once', async () => {
    const s = await scenario({
      world: { row: callRow() },
      script: { outcome: sentOutcome(), wrongBytesFirst: true },
    });
    await runModelCall(s.deps, s.input);
    assert.deepEqual(s.seen.permits, [false, false, false]);
  });

  it('MEX-62 a released call runs again under the next reservation key', async () => {
    const s = await scenario({
      world: { row: callRow({ state: 'released', usageAttemptId: ATTEMPT }) },
    });
    await runModelCall(s.deps, s.input);
    const reset = issued(s.statements, 'update "model_call"')[0];
    assert.ok(reset?.values.includes(`model-call/${CALL_ID}/2`));
    assert.ok(reset?.values.includes('recorded'));
  });

  it('MEX-62 MEX-75 a released call another run already reset is read again, and a released one stays released', async () => {
    const s = await scenario({
      world: {
        row: callRow({ state: 'released' }),
        updateMoves: false,
      },
    });
    assert.deepEqual(await runModelCall(s.deps, s.input), { kind: 'released' });
    assert.equal(s.seen.invoked, 0);
  });

  it('MEX-12 MEX-67 each provider effect id is recorded once with Usage, and settlement waits for the records', async () => {
    const order: string[] = [];
    const s = await scenario({
      world: { row: callRow() },
      script: { outcome: sentOutcome(), effectIds: ['gen-1', 'gen-1'] },
      tell: (u) => {
        u.answer('recordEffect', async (_input, proceed) => {
          await new Promise((resolve) => setImmediate(resolve));
          order.push('recorded');
          return proceed();
        });
        u.answer('settleAttempt', (_input, proceed) => {
          order.push('settled');
          return proceed();
        });
      },
    });
    await runModelCall(s.deps, s.input);
    assert.deepEqual(order, ['recorded', 'settled']);
    assert.deepEqual(s.usage.inputsOf('recordEffect'), [
      { attemptId: ATTEMPT, effectId: 'gen-1' },
    ]);
  });
});
describe('replay', () => {
  const stored = JSON.stringify({ kind: 'answer', responseMessages: [] });
  const acceptedRow = () =>
    callRow({
      state: 'accepted',
      usageAttemptId: ATTEMPT,
      resultTextId: RESULT_TEXT,
    });
  it('MEX-17 MEX-74 an accepted call returns its committed result and never sends, reserves or charges again', async () => {
    const s = await scenario({
      world: { row: acceptedRow(), resultText: { text: stored } },
    });
    assert.deepEqual(await runModelCall(s.deps, s.input), {
      kind: 'accepted',
      resultText: stored,
    });
    assert.deepEqual(s.usage.calls, []);
    assert.equal(s.seen.invoked, 0);
    assert.equal(issued(s.statements, 'insert').length, 0);
  });
});
const acceptedRow = (over: Partial<Row> = {}) =>
  callRow({
    state: 'accepted',
    usageAttemptId: ATTEMPT,
    resultTextId: RESULT_TEXT,
    ...over,
  });
const STORED = JSON.stringify({ kind: 'answer', responseMessages: [] });

describe('the preview port', () => {
  const previewer = () => {
    const offered: string[] = [];
    const preview = (text: string) => Promise.resolve(offered.push(text));
    return { offered, preview };
  };

  it('MEX-58 MEX-83 the port goes to Models with the send and changes neither the record, the settlement nor the answer', async () => {
    const plain = await scenario();
    const expected = await runModelCall(plain.deps, plain.input);
    const s = await scenario();
    const { preview } = previewer();
    const input = { ...s.input, preview };
    assert.deepEqual(await runModelCall(s.deps, input), expected);
    assert.equal(s.seen.preview, preview);
    assert.deepEqual(s.events, plain.events);
  });

  it('MEX-58 a step of a turn hands the port of its source to Models', async () => {
    const s = await scenario({ world: { inputText: stepRecorded } });
    const { preview } = previewer();
    const from = { ...source(s), preview };
    await generateStep(s.deps, from)(request);
    assert.equal(s.seen.preview, preview);
  });

  it('MEX-84 a replayed call previews nothing', async () => {
    const s = await scenario({
      world: { row: acceptedRow(), resultText: { text: STORED } },
    });
    const { offered, preview } = previewer();
    const input = { ...s.input, preview };
    assert.equal((await runModelCall(s.deps, input)).kind, 'accepted');
    assert.equal(s.seen.invoked, 0);
    assert.deepEqual(offered, []);
  });
});

describe('the answer from the record', () => {
  const recover = (s: Awaited<ReturnType<typeof scenario>>) =>
    callsOf(s.deps).recover(s.input, new CallTraceState(s.input));

  it('MEX-17 MEX-74 an accepted call answers its committed result and reserves and charges nothing', async () => {
    const s = await scenario({
      world: { row: acceptedRow(), resultText: { text: STORED } },
    });
    assert.deepEqual(await recover(s), {
      kind: 'accepted',
      resultText: STORED,
    });
    assert.deepEqual(s.usage.calls, []);
  });

  it('MEX-74 an accepted result is read from the text store, in the scope of the call', async () => {
    const s = await scenario({ world: { row: acceptedRow() } });
    const asked: unknown[] = [];
    const texts: Pick<
      TextStoreService,
      'prepareText' | 'isScopeErased' | 'putText' | 'readText'
    > = {
      prepareText: () => assert.fail('a replay stores nothing'),
      isScopeErased: () => assert.fail('a replay stores nothing'),
      putText: () => assert.fail('a replay stores nothing'),
      readText: (_executor, scopeId, id) => {
        asked.push([scopeId, id]);
        return Promise.resolve('kept');
      },
    };
    const { rows, budget, log } = callParts(s.deps);
    const calls = new ModelCallService(
      new CallRecordService(s.deps.db, rows, texts, log),
      budget,
      s.deps.clock,
      texts,
      log,
    );

    const result = await calls.recover(s.input, new CallTraceState(s.input));

    assert.equal(result.kind === 'accepted' && result.resultText, 'kept');
    assert.deepEqual(asked, [[SCOPE, RESULT_TEXT]]);
  });

  it('MEX-77 an accepted call whose result is erased or missing is held', async () => {
    const cases = [
      { row: acceptedRow(), resultText: { text: STORED, erased: true } },
      { row: acceptedRow(), resultText: undefined },
      { row: acceptedRow({ resultTextId: null }), resultText: undefined },
    ];
    for (const world of cases) {
      const s = await scenario({ world });
      assert.deepEqual(await recover(s), { kind: 'held' });
    }
  });

  it('MEX-27 MEX-76 a call that may have been sent is settled at its reservation and fails; a released one is released', async () => {
    for (const [state, expected, settled] of [
      [
        'authorized',
        { kind: 'failed', reason: 'model_failure' },
        [{ costUsd: '0.001000000000', basis: 'estimated', effectId: null }],
      ],
      ['released', { kind: 'released' }, []],
    ] as const) {
      const s = await scenario({
        world: {
          row: callRow({ state: 'authorized', usageAttemptId: ATTEMPT }),
          attempts: [seededAttempt({ state })],
        },
      });
      assert.deepEqual(await recover(s), expected);
      assert.deepEqual(
        s.usage.inputsOf('settleAttempt').map(({ outcome }) => outcome),
        settled,
      );
    }
  });

  it('MEX-20 MEX-76 a settlement of an open call that is not acknowledged throws ModelCallUnacknowledged', async () => {
    const s = await scenario({
      world: {
        row: callRow({ state: 'authorized', usageAttemptId: ATTEMPT }),
        failing: new Map([['commit', new Error('lost')]]),
      },
    });
    await assert.rejects(recover(s), ModelCallUnacknowledged);
  });

  it('MEX-75 a settled call answers failed and a released one released', async () => {
    const cases = [
      ['settled', { kind: 'failed', reason: 'model_failure' }],
      ['released', { kind: 'released' }],
    ] as const;
    for (const [state, expected] of cases) {
      const s = await scenario({
        world: {
          row: callRow({ state, usageAttemptId: ATTEMPT }),
          updateMoves: false,
        },
      });
      assert.deepEqual(await recover(s), expected);
      assert.deepEqual(s.usage.inputsOf('reserveAttempt'), []);
    }
  });

  it('MEX-17 a call with no record, or one not yet sent, is held', async () => {
    for (const row of [
      undefined,
      callRow(),
      callRow({ state: 'reserved', usageAttemptId: ATTEMPT }),
    ]) {
      const s = await scenario({ world: { row } });
      assert.deepEqual(await recover(s), { kind: 'held' });
      assert.deepEqual(s.usage.calls, []);
    }
  });
});

describe('what the reply costs', () => {
  const priceList = {
    inputMicrousdPerMillionTokens: Number(PRICES.inputMicrousdPerMillionTokens),
    cachedInputMicrousdPerMillionTokens: Number(
      PRICES.cachedInputMicrousdPerMillionTokens,
    ),
    outputMicrousdPerMillionTokens: Number(
      PRICES.outputMicrousdPerMillionTokens,
    ),
  };

  it('MEX-13 MEX-64 MEX-65 MEX-66 a stated cost is settled as reported with its token measurements and prices', async () => {
    const s = await scenario({ world: { row: settlingRow() } });
    await runModelCall(s.deps, s.input);
    assert.deepEqual(s.usage.inputsOf('settleAttempt'), [
      {
        attemptId: ATTEMPT,
        outcome: {
          costUsd: '0.000123',
          basis: 'reported',
          effectId: 'gen-1',
          measurements: { input_tokens: 4, output_tokens: 3 },
          priceList,
        },
      },
    ]);
  });

  it('MEX-13 MEX-14 MEX-27 MEX-69 a reply that states nothing, or names two ids, is settled at the reservation and used', async () => {
    const cases = [
      { evidence: unstated(['gen-1']), effectId: 'gen-1' },
      { evidence: unstated(), effectId: null },
      { evidence: reported(['gen-1', 'gen-2']), effectId: null },
    ];
    for (const { evidence, effectId } of cases) {
      const s = await scenario({
        world: { row: settlingRow() },
        script: { outcome: sentOutcome({ evidence }) },
      });
      assert.equal((await runModelCall(s.deps, s.input)).kind, 'accepted');
      const [outcome] = s.usage
        .inputsOf('settleAttempt')
        .map((input) => field(input, 'outcome'));
      assert.equal(field(outcome, 'costUsd'), '0.001000000000');
      assert.equal(field(outcome, 'basis'), 'estimated');
      assert.equal(field(outcome, 'effectId'), effectId);
      assert.equal(
        field(outcome, 'contradictoryEffect'),
        evidence.effectIds.length > 1 || undefined,
      );
    }
  });
});
describe('which results are kept', () => {
  it('MEX-16 MEX-70 an answer with confirmed cleanup is stored and returned with its settlement', async () => {
    const s = await scenario({ world: { row: settlingRow() } });
    const result = await runModelCall(s.deps, s.input);
    assert.equal(result.kind, 'accepted');
    assert.equal(result.resultText, JSON.stringify(sentOutcome().result));
    const update = issued(s.statements, 'update "model_call"').at(-1);
    assert.ok(update?.values.includes('accepted'));
    assert.deepEqual(Object.keys(result), ['kind', 'resultText']);
    assert.ok(!update?.text.includes('result_digest'));
    assert.equal(issued(s.statements, 'insert into "stored_text"').length, 1);
  });

  it('MEX-27 MEX-73 a settlement Usage refuses keeps no result, and the call stays open', async () => {
    const s = await scenario({
      world: { row: settlingRow() },
      tell: (u) => {
        u.answer('settleAttempt', refusal('not_authorized'));
      },
    });
    assert.deepEqual(await runModelCall(s.deps, s.input), { kind: 'held' });
    assert.equal(issued(s.statements, 'insert into "stored_text"').length, 0);
    assert.equal(s.world.row?.state, 'authorized');
  });

  it('MEX-15 MEX-71 a sent call whose result is not usable is still settled, and fails as model_failure', async () => {
    const unusable = [
      sentOutcome({ cleanup: 'unconfirmed' }),
      sentOutcome({ result: { kind: 'failed', code: 'empty_answer' } }),
    ];
    for (const outcome of unusable) {
      const s = await scenario({
        world: { row: settlingRow() },
        script: { outcome },
      });
      assert.deepEqual(await runModelCall(s.deps, s.input), {
        kind: 'failed',
        reason: 'model_failure',
      });
      assert.equal(s.usage.inputsOf('settleAttempt').length, 1);
      assert.ok(
        issued(s.statements, 'update "model_call"')
          .at(-1)
          ?.values.includes('settled'),
      );
      assert.equal(issued(s.statements, 'insert into "stored_text"').length, 0);
    }
  });

  it('MEX-15 MEX-71 MEX-72 a cancellation during the send settles the call and hands the proposals back unused', async () => {
    const controller = new AbortController();
    const proposals = {
      kind: 'proposals' as const,
      calls: [{ toolCallId: 'c1', toolName: 'look', input: { a: 1 } }],
      responseMessages: [],
    };
    const s = await scenario({
      world: { row: settlingRow() },
      script: {
        outcome: sentOutcome({ result: proposals }),
        during: () => {
          controller.abort();
        },
      },
      input: {
        request: {
          maxOutputTokens: 100,
          instructions: 'x',
          messages: [],
          abortSignal: controller.signal,
        },
      },
    });
    assert.deepEqual(await runModelCall(s.deps, s.input), {
      kind: 'failed',
      reason: 'cancelled',
      unusedCalls: [{ toolCallId: 'c1', toolName: 'look', input: { a: 1 } }],
    });
    assert.equal(s.usage.inputsOf('settleAttempt').length, 1);
    assert.equal(issued(s.statements, 'insert into "stored_text"').length, 0);
  });

  it('MEX-15 MEX-70 admit is read again in the settlement transaction: false settles the call as cancelled and keeps no result', async () => {
    let asked = 0;
    const s = await scenario({
      world: { row: settlingRow() },
      input: { admit: () => Promise.resolve(++asked === 1) },
    });
    assert.deepEqual(await runModelCall(s.deps, s.input), {
      kind: 'failed',
      reason: 'cancelled',
    });
    assert.equal(asked, 2);
    assert.equal(s.usage.inputsOf('settleAttempt').length, 1);
    assert.equal(issued(s.statements, 'insert into "stored_text"').length, 0);
  });

  it('MEX-15 MEX-25 MEX-70 a scope erased by settlement still settles the call and keeps no result', async () => {
    const s = await scenario({ world: { row: settlingRow() } });
    // Erased after the authorization: the call is sent, and its settlement finds the scope erased.
    s.usage.answer('authorizeAttempt', (_input, proceed) => {
      s.world.erased = true;
      return proceed();
    });
    assert.deepEqual(await runModelCall(s.deps, s.input), {
      kind: 'failed',
      reason: 'cancelled',
    });
    assert.equal(s.usage.inputsOf('settleAttempt').length, 1);
  });

  it('MEX-16 a row another run already moved is read back instead of being overwritten', async () => {
    const s = await scenario({
      world: { row: settlingRow(), updateMoves: false },
    });
    assert.deepEqual(await runModelCall(s.deps, s.input), { kind: 'held' });
    assert.equal(s.usage.inputsOf('settleAttempt').length, 1);
  });

  it('MEX-71 a step cut off by its deadline fails with that reason', async () => {
    const s = await scenario({
      world: { row: settlingRow() },
      script: {
        outcome: sentOutcome({
          result: { kind: 'failed', code: 'deadline_exhausted' },
        }),
      },
    });
    assert.deepEqual(await runModelCall(s.deps, s.input), {
      kind: 'failed',
      reason: 'deadline',
    });
  });
});
describe('a settlement that meets a short disturbance', () => {
  beforeEach(() => {
    vi.useFakeTimers({
      now: NOW,
      toFake: ['setTimeout', 'clearTimeout', 'Date'],
    });
    vi.spyOn(Math, 'random').mockReturnValue(0);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  /** Moves the controlled clock only from one wait to the next, until the call has ended. */
  async function ended<T>(running: Promise<T>): Promise<T> {
    const state = { over: false };
    const done = running.finally(() => {
      state.over = true;
    });
    done.catch(() => undefined);
    const isOver = () => state.over;
    while (!isOver()) {
      await new Promise(setImmediate);
      if (vi.getTimerCount() > 0) {
        await vi.advanceTimersToNextTimerAsync();
      }
    }
    return done;
  }

  const fromServer = (code: string) =>
    Object.assign(new Error('refused'), {
      code,
      severity: code.startsWith('57P') ? 'FATAL' : 'ERROR',
    });
  const noConnection = () =>
    Object.assign(new Error('no connection'), { code: 'NO_CONNECTION' });

  interface Disturbed {
    /** Runs once the call has been sent. */
    readonly after?: (s: Awaited<ReturnType<typeof scenario>>) => void;
    /** Thrown inside the settlement's transaction, the first `times` times. */
    readonly error?: () => Error;
    readonly times?: number;
    readonly options?: Options;
    readonly signal?: AbortSignal;
    /** `admit` refuses every settlement. */
    readonly revoked?: boolean;
  }

  /** A sent call whose settlement is disturbed, with the time of each of its transactions. */
  async function disturbed({
    after,
    error,
    times = 1,
    options = {},
    signal = new AbortController().signal,
    revoked = false,
  }: Disturbed = {}) {
    const script = { outcome: sentOutcome(), during: (): void => undefined };
    const tries: number[] = [];
    let left = 0;
    const s = await scenario({
      world: { row: settlingRow() },
      script,
      clock: () => new Date(),
      input: {
        request: { ...inputOf([]).request, abortSignal: signal },
        admit: () => {
          if (s.seen.invoked === 0) {
            return Promise.resolve(true);
          }
          tries.push(Date.now() - NOW.getTime());
          if (error !== undefined && left > 0) {
            left -= 1;
            return Promise.reject(error());
          }
          return Promise.resolve(!revoked);
        },
      },
      ...options,
    });
    script.during = () => {
      left = times;
      after?.(s);
    };
    return { s, tries, run: () => ended(runModelCall(s.deps, s.input)) };
  }

  const transactions = (s: Awaited<ReturnType<typeof scenario>>) =>
    s.usage.calls.filter(({ name }) => name === 'financeTransaction').length;

  for (const [what, error] of [
    ['no connection', noConnection],
    [
      'no answer',
      () => Object.assign(new Error('silence'), { code: 'NO_ANSWER' }),
    ],
    ['a lock timeout', () => fromServer('55P03')],
    ['a serialization failure', () => fromServer('40001')],
    ['a cancelled statement', () => fromServer('57014')],
    ['a server that ends', () => fromServer('57P01')],
  ] as const) {
    it(`MEX-109 a settlement that meets ${what} is tried again: the reply is accepted after one send`, async () => {
      const { s, tries, run } = await disturbed({ error, times: 2 });
      assert.equal((await run()).kind, 'accepted');
      assert.equal(s.seen.invoked, 1);
      assert.equal(tries.length, 3);
      assert.equal(s.usage.inputsOf('settleAttempt').length, 1);
    });
  }

  it('MEX-109 a settlement refused as busy more than five times is still accepted', async () => {
    const { s, run } = await disturbed({
      after: ({ usage }) => {
        usage.answer('financeTransaction', refusal('busy'), 8);
      },
    });
    assert.equal((await run()).kind, 'accepted');
    assert.equal(s.seen.invoked, 1);
    assert.equal(s.usage.inputsOf('settleAttempt').length, 1);
  });

  it('MEX-210 a settlement the server refuses for another cause is not tried again', async () => {
    const { tries, run } = await disturbed({
      error: () => fromServer('23505'),
    });
    await assert.rejects(run(), ModelCallUnacknowledged);
    assert.equal(tries.length, 1);
  });

  it('MEX-210 a defect inside the settlement is thrown on at once', async () => {
    const { tries, run } = await disturbed({
      error: () => new Error('a defect'),
    });
    await assert.rejects(run(), /a defect/);
    assert.equal(tries.length, 1);
  });

  it('MEX-20 MEX-211 MEX-212 the tries end after 60 s, with what the last of them threw as the cause', async () => {
    const { s, tries, run } = await disturbed({
      error: noConnection,
      times: Infinity,
      options: {
        world: {
          row: settlingRow({
            deadline: new Date(NOW.getTime() + 600_000).toISOString(),
          }),
        },
      },
    });
    await assert.rejects(run(), ModelCallUnacknowledged);
    assert.equal(s.seen.invoked, 1);
    assert.deepEqual(
      tries,
      [
        0, 500, 1_500, 3_500, 7_500, 12_500, 17_500, 22_500, 27_500, 32_500,
        37_500, 42_500, 47_500, 52_500, 57_500, 60_000,
      ],
    );
  });

  it('MEX-211 they end at the deadline of the call where that is sooner', async () => {
    const { tries, run } = await disturbed({
      error: noConnection,
      times: Infinity,
      options: {
        world: {
          row: settlingRow({
            deadline: new Date(NOW.getTime() + 10_000).toISOString(),
          }),
        },
      },
    });
    await assert.rejects(run(), (error: unknown) => {
      assert.ok(error instanceof ModelCallUnacknowledged);
      assert.match(String(error.cause), /no connection/);
      return true;
    });
    assert.equal(tries.at(-1), 10_000);
  });

  it('MEX-20 MEX-211 a settlement busy to the end fails the run, with nothing settled', async () => {
    const { s, run } = await disturbed({
      after: ({ usage }) => {
        usage.answer('financeTransaction', refusal('busy'));
      },
    });
    await assert.rejects(run(), ModelCallUnacknowledged);
    assert.equal(s.seen.invoked, 1);
    assert.ok(transactions(s) > 5);
    assert.deepEqual(s.usage.inputsOf('settleAttempt'), []);
  });

  it('MEX-213 the transaction of a try has ended before the wait for the next begins', async () => {
    const waits: string[] = [];
    const { s, run } = await disturbed({
      error: () => fromServer('55P03'),
      times: 1,
    });
    const timer = globalThis.setTimeout;
    vi.spyOn(globalThis, 'setTimeout').mockImplementation((...args) => {
      // The first wait of the settlement; the scripted world sets timers of its own.
      if (args[1] === 500) {
        waits.push(s.statements.at(-1)?.text ?? '');
      }
      return timer(...args);
    });
    await run();
    assert.deepEqual(waits, ['rollback']);
  });

  it('MEX-214 with the call aborted, five tries follow one another without a wait', async () => {
    const abort = new AbortController();
    const { tries, run } = await disturbed({
      signal: abort.signal,
      error: () => {
        abort.abort();
        return noConnection();
      },
      times: Infinity,
    });
    await assert.rejects(run(), ModelCallUnacknowledged);
    assert.deepEqual(tries, [0, 0, 0, 0, 0]);
  });

  it('MEX-110 a result this settlement already stored is answered and not stored again', async () => {
    const { s, run } = await disturbed({
      after: ({ world }) => {
        world.row = {
          ...settlingRow(),
          state: 'accepted',
          resultTextId: RESULT_TEXT,
        };
      },
    });
    assert.equal((await run()).kind, 'accepted');
    assert.equal(issued(s.statements, 'insert into "stored_text"').length, 0);
  });

  const acceptedRow = (): Row => ({
    ...settlingRow(),
    state: 'accepted',
    resultTextId: RESULT_TEXT,
  });

  it('MEX-110 a stored result is answered as accepted, though admit now refuses', async () => {
    const { run } = await disturbed({
      revoked: true,
      after: ({ world }) => {
        world.row = acceptedRow();
      },
    });
    assert.equal((await run()).kind, 'accepted');
  });

  it('MEX-16 a call another run closed first gets no text stored', async () => {
    const { s, run } = await disturbed({
      after: ({ world }) => {
        world.row = { ...settlingRow(), state: 'settled' };
      },
    });
    assert.equal((await run()).kind, 'failed');
    assert.equal(issued(s.statements, 'insert into "stored_text"').length, 0);
  });

  it('MEX-215 a settlement stored only after a repeat writes one warning', async () => {
    const { s, run } = await disturbed({ error: () => fromServer('55P03') });
    await run();
    assert.deepEqual(s.log.warn.mock.calls, [
      [
        { usageAttemptId: ATTEMPT, tries: 2, failure: 'lock_timeout' },
        'model call settlement closed after repeats',
      ],
    ]);
  });

  it('MEX-215 a settlement given up writes one warning', async () => {
    const { s, run } = await disturbed({ error: () => fromServer('23505') });
    await assert.rejects(run(), ModelCallUnacknowledged);
    assert.deepEqual(s.log.warn.mock.calls, [
      [
        { usageAttemptId: ATTEMPT, tries: 1, failure: 'refused' },
        'model call settlement given up',
      ],
    ]);
  });

  it('MEX-169 a try that is rolled back does not repeat the warning of its settlement', async () => {
    const { s, run } = await disturbed({
      options: {
        world: {
          row: settlingRow(),
          attempts: [
            seededAttempt({ state: 'reserved' }),
            seededAttempt({
              attemptId: '00000000-0000-4000-8000-0000000000d2',
              attemptKey: 'other',
              state: 'settled',
            }),
          ],
        },
      },
      // The first move of the row after the send fails, once Usage has warned.
      after: ({ world }) => {
        world.moveError = fromServer('40001');
      },
    });
    assert.equal((await run()).kind, 'accepted');
    assert.equal(s.usage.inputsOf('settleAttempt').length, 2);
    const warned = s.log.warn.mock.calls.filter(
      ([, message]) => message === 'usage warned of a model call settlement',
    );
    assert.equal(warned.length, 1);
  });
});

const request: StepRequest = {
  stepId: 'turn-1:s3',
  instructions: 'Be brief',
  messages: [{ role: 'user', content: 'hi' }],
  exposure: ['look'],
  finalOnly: false,
  terminal: { tool: 'finish' },
  remaining: {
    deadlineAt: Date.parse('2026-12-20T10:01:00.000Z'),
    inputTokens: 1000,
    outputTokens: 77,
  },
};

type Scenario = Awaited<ReturnType<typeof scenario>>;

/** The input a call of `request` records. */
const stepRecorded = {
  text: JSON.stringify({
    instructions: request.instructions,
    messages: request.messages,
    exposure: request.exposure,
  }),
};

/** What that call is recorded with. */
const stepInputs = {
  ...RECORDED_INPUTS,
  instructions: { ...RECORDED_INPUTS.instructions, turn: turnWordingDigest() },
};

function source(s: Scenario, onResult?: (kind: string) => void) {
  const {
    operationId,
    execution,
    scope,
    admit,
    route,
    quote,
    prices,
    instructionIds,
  } = s.input;
  return {
    operationId,
    execution,
    scope,
    admit,
    route,
    quote,
    maxOutputTokens: 100,
    prices,
    instructionIds,
    toolsFor: () => ({}),
    signal: new AbortController().signal,
    ...(onResult === undefined
      ? {}
      : {
          onResult: (r: { kind: string }) => {
            onResult(r.kind);
          },
        }),
  };
}

describe('the step adapter', () => {
  it('MEX-21 MEX-79 a step becomes a funded call and its accepted result the observation; onResult sees each result', async () => {
    const s = await scenario({
      world: {
        inputText: stepRecorded,
        row: callRow({
          ordinal: 3,
          state: 'reserved',
          usageAttemptId: ATTEMPT,
          inputs: stepInputs,
        }),
      },
    });
    const seen: string[] = [];
    const observation = await generateStep(
      s.deps,
      source(s, (k) => seen.push(k)),
    )(request);
    assert.deepEqual(observation, sentOutcome().result);
    assert.deepEqual(seen, ['accepted']);
    // The step number is the call's ordinal.
    assert.ok(
      s.statements.some(
        ({ text, values }) =>
          text.includes('"model_call"."ordinal" = $2') && values.includes(3),
      ),
    );
  });

  it('MEX-80 a failed call is a failed observation and a held one an unknown observation', async () => {
    const failed = await scenario({
      world: { row: callRow({ state: 'settled', usageAttemptId: ATTEMPT }) },
    });
    assert.deepEqual(await generateStep(failed.deps, source(failed))(request), {
      kind: 'failed',
      code: 'model_failure',
    });
    const held = await scenario({
      // Its result is gone from the store.
      world: {
        row: callRow({
          state: 'accepted',
          usageAttemptId: ATTEMPT,
          resultTextId: RESULT_TEXT,
        }),
      },
    });
    assert.deepEqual(await generateStep(held.deps, source(held))(request), {
      kind: 'unknown',
      code: 'held',
    });
  });

  it('MEX-80 MEX-81 a call proven unsent is sent again at most three times within one step, then fails as unsent', async () => {
    const s = await scenario({
      world: {
        row: callRow({ state: 'recorded', inputs: stepInputs }),
        inputText: stepRecorded,
      },
      script: { outcome: unsentOutcome(), skipPermit: true },
    });
    const seen: string[] = [];
    const observation = await generateStep(
      s.deps,
      source(s, (k) => seen.push(k)),
    )(request);
    assert.deepEqual(observation, { kind: 'failed', code: 'unsent' });
    assert.equal(s.seen.invoked, 4);
    assert.deepEqual(seen, [
      'released',
      'released',
      'released',
      'released',
      'failed',
    ]);
  });
});
const BASE = {
  'gen_ai.operation.name': 'chat',
  'gen_ai.provider.name': 'openrouter',
  'gen_ai.request.model': 'model-a',
  'offscreen.model_call.step': 1,
};

describe('the span the run reports', () => {
  it('MEX-53 MEX-85 MEX-86 MEX-87 MEX-89 MEX-90 MEX-91 MEX-92 MEX-95 a sent, settled and accepted call reports its tokens and cost, and no content', async () => {
    const s = await scenario();
    await runModelCall(s.deps, s.input);

    const span = onlySpan();
    assert.equal(span.name, 'chat model-a');
    assert.equal(span.kind, SpanKind.CLIENT);
    assert.equal(span.instrumentationScope.name, 'offscreen.model-execution');
    assert.deepEqual(span.attributes, {
      ...BASE,
      'offscreen.model_call.try': 1,
      'offscreen.model_call.dispatch': 'sent',
      'offscreen.model_call.result': 'answer',
      'offscreen.model_call.settlement': 'settled',
      'offscreen.model_call.outcome': 'accepted',
      'gen_ai.response.id': 'gen-1',
      'gen_ai.usage.input_tokens': 4,
      'gen_ai.usage.output_tokens': 3,
      'offscreen.usage.cost_known': true,
      'offscreen.usage.cost_usd': 0.000123,
    });
    assert.notEqual(span.status.code, SpanStatusCode.ERROR);
    assert.deepEqual(span.events, []);
    assert.doesNotMatch(JSON.stringify(span.attributes), /Be brief|Done\.|hi/);
  });

  it('MEX-86 MEX-87 MEX-88 a call proven unsent says it was not sent', async () => {
    const s = await scenario({
      script: { outcome: unsentOutcome(), skipPermit: true },
    });
    await runModelCall(s.deps, s.input);

    assert.deepEqual(onlySpan().attributes, {
      ...BASE,
      'offscreen.model_call.try': 1,
      'offscreen.model_call.dispatch': 'not_sent',
      'offscreen.model_call.outcome': 'released',
      'offscreen.model_call.result_code': 'caller_abort',
    });
  });

  it('MEX-86 MEX-87 MEX-90 a replay says so and repeats no count or cost', async () => {
    const s = await scenario({
      world: { row: callRow({ state: 'settled', usageAttemptId: ATTEMPT }) },
    });
    await runModelCall(s.deps, s.input);

    assert.deepEqual(onlySpan().attributes, {
      ...BASE,
      'offscreen.model_call.dispatch': 'replayed',
      'offscreen.model_call.outcome': 'failed',
      'error.type': 'model_failure',
    });
  });

  it('MEX-86 MEX-94 MEX-95 a run that throws is an error span without the error message', async () => {
    const s = await scenario({
      world: {
        failing: new Map([['model_call', new Error('secret-database-text')]]),
      },
    });
    await assert.rejects(runModelCall(s.deps, s.input));

    const span = onlySpan();
    assert.equal(span.attributes['offscreen.model_call.outcome'], 'error');
    assert.equal(span.status.code, SpanStatusCode.ERROR);
    assert.doesNotMatch(
      JSON.stringify([span.attributes, span.events, span.status]),
      /secret/,
    );
  });

  it('MEX-92 MEX-93 MEX-94 a charge Usage refuses says so and claims no known cost', async () => {
    const s = await scenario({
      tell: (u) => {
        u.answer('settleAttempt', refusal('not_authorized'));
      },
    });
    await runModelCall(s.deps, s.input);

    const { attributes } = onlySpan();
    assert.equal(
      attributes['offscreen.model_call.settlement_reason'],
      'usage-refused',
    );
    assert.equal(attributes['error.type'], 'usage-refused');
    assert.equal(attributes['offscreen.usage.cost_known'], false);
  });

  it('MEX-87 MEX-88 a call Usage refuses carries the refusal', async () => {
    const s = await scenario({
      tell: (u) => {
        u.answer('reserveAttempt', refusal('account_limit_exceeded'));
      },
    });
    await runModelCall(s.deps, s.input);

    const { attributes } = onlySpan();
    assert.equal(
      attributes['offscreen.model_call.refusal'],
      'account_limit_exceeded',
    );
    assert.equal(attributes['offscreen.model_call.dispatch'], 'not_sent');
  });

  it('MEX-91 MEX-92 MEX-94 MEX-95 a settlement that throws after the send is unresolved, with its error class', async () => {
    const s = await scenario({
      tell: (u) => {
        u.answer('settleAttempt', new Error('secret-settle-text'));
      },
    });
    await assert.rejects(runModelCall(s.deps, s.input));

    const { attributes } = onlySpan();
    assert.equal(attributes['offscreen.model_call.dispatch'], 'sent');
    assert.equal(attributes['offscreen.model_call.settlement'], 'unresolved');
    assert.equal(attributes['offscreen.usage.cost_known'], false);
    assert.equal(attributes['error.type'], 'exception');
    assert.doesNotMatch(JSON.stringify(attributes), /secret/);
  });
});

describe('what stops a call before its send', () => {
  const reserved = () =>
    callRow({ state: 'reserved', usageAttemptId: ATTEMPT });

  it('MEX-5 MEX-107 whatever the reservation answers instead of a reservation is the call’s answer, and nothing is authorized or sent', async () => {
    for (const [answer, expected] of [
      [refusal('route_mismatch'), { kind: 'failed', reason: 'model_failure' }],
      [refusal('reservation_mismatch'), { kind: 'held' }],
      [{ kind: 'conflict' } as const, { kind: 'held' }],
      [refusal('envelope_exceeded'), { kind: 'failed', reason: 'work_limit' }],
    ] as const) {
      const s = await scenario({
        world: { row: callRow() },
        tell: (u) => {
          u.answer('reserveAttempt', answer);
        },
      });
      assert.deepEqual(await runModelCall(s.deps, s.input), expected);
      assert.deepEqual(s.usage.inputsOf('authorizeAttempt'), []);
      assert.equal(s.seen.invoked, 0);
    }
  });

  it('MEX-6 MEX-26 MEX-106 MEX-107 a revoked, refused, unreleased or already given authorization ends the call unsent', async () => {
    const released = { kind: 'not_reserved' } as const;
    const cases: {
      tell?: NonNullable<Parameters<typeof scenario>[0]>['tell'];
      admit?: () => Promise<boolean>;
      expected: object;
    }[] = [
      {
        admit: () => Promise.resolve(false),
        expected: { kind: 'failed', reason: 'cancelled' },
      },
      {
        admit: () => Promise.resolve(false),
        tell: (u) => {
          u.answer('releaseAttempt', released);
        },
        expected: { kind: 'held' },
      },
      {
        tell: (u) => {
          u.answer('authorizeAttempt', refusal('envelope_exceeded'));
        },
        expected: { kind: 'failed', reason: 'work_limit' },
      },
      {
        tell: (u) => {
          u.answer('authorizeAttempt', refusal('operation_closed'));
        },
        expected: { kind: 'released' },
      },
      {
        tell: (u) => {
          u.answer('authorizeAttempt', released);
        },
        expected: { kind: 'held' },
      },
      {
        tell: (u) => {
          u.answer('authorizeAttempt', refusal('operation_closed'));
          u.answer('releaseAttempt', released);
        },
        expected: { kind: 'held' },
      },
    ];
    for (const { tell, admit, expected } of cases) {
      const s = await scenario({
        world: { row: reserved() },
        ...(tell && { tell }),
        ...(admit && { input: { admit } }),
      });
      assert.deepEqual(await runModelCall(s.deps, s.input), expected);
      assert.equal(s.seen.invoked, 0);
    }
  });

  it('MEX-8 MEX-20 a reservation not acknowledged, or an authorization refused its lock, throws and sends nothing', async () => {
    const lost = await scenario({
      world: {
        row: callRow(),
        failing: new Map([['commit', new Error('lost')]]),
      },
    });
    await assert.rejects(
      runModelCall(lost.deps, lost.input),
      ModelCallUnacknowledged,
    );
    assert.equal(lost.seen.invoked, 0);
    let locks = 0;
    const s = await scenario({
      world: { row: callRow() },
      input: {
        scope: {
          id: SCOPE,
          // The reservation takes the lock; the authorization is refused it.
          lock: () =>
            ++locks === 1
              ? Promise.resolve()
              : Promise.reject(
                  Object.assign(new Error('lock timeout'), {
                    code: '55P03',
                    severity: 'ERROR',
                  }),
                ),
        },
      },
    });
    await assert.rejects(
      runModelCall(s.deps, s.input),
      ModelCallUnacknowledged,
    );
    assert.equal(s.seen.invoked, 0);
  });

  it('MEX-17 MEX-63 a replay of a call that may have been sent or has ended reserves nothing and sends nothing', async () => {
    for (const state of [
      'authorized',
      'accepted',
      'settled',
      'released',
    ] as const) {
      const s = await scenario({
        world: {
          row: callRow({ state, usageAttemptId: ATTEMPT }),
          updateMoves: false,
        },
      });
      await runModelCall(s.deps, s.input);
      assert.deepEqual(s.usage.inputsOf('reserveAttempt'), [], state);
      assert.equal(s.seen.invoked, 0, state);
    }
  });

  it('MEX-2 MEX-9 a first run one millisecond before its deadline runs, and one at it records nothing', async () => {
    const before = await scenario({
      clock: () => new Date(LATER.getTime() - 1),
    });
    assert.equal(
      (await runModelCall(before.deps, before.input)).kind,
      'accepted',
    );
    const at = await scenario({ clock: () => LATER });
    assert.deepEqual(await runModelCall(at.deps, at.input), {
      kind: 'failed',
      reason: 'deadline',
    });
    assert.equal(issued(at.statements, 'insert').length, 0);
  });

  it('MEX-61 a replay keeps the stored deadline, whatever the caller now gives', async () => {
    const s = await scenario({
      world: { row: reserved() },
      input: { deadline: new Date(LATER.getTime() + 3_600_000) },
    });
    await runModelCall(s.deps, s.input);
    assert.equal(s.seen.deadlineAt, LATER.getTime());
  });
});

describe('the one send and its money', () => {
  it('MEX-6 MEX-8 MEX-12 MEX-13 the call reserves, authorizes, sends, records the provider id and then settles', async () => {
    const s = await scenario({ world: { row: callRow() } });
    const invoker: typeof s.deps.invoker = {
      prepareWire: (request) => s.deps.invoker.prepareWire(request),
      invoke: (request, context) => {
        s.events.push('invoke');
        Promise.resolve(context.onEffectId?.('gen-1')).catch(() => undefined);
        assert.equal(request, s.input.request);
        return s.deps.invoker.invoke(request, context);
      },
    };
    await runModelCall({ ...s.deps, invoker }, s.input);
    const order = s.events.filter(
      (event) =>
        event === 'invoke' || /usage:\w+(Attempt|Effect)$/u.test(event),
    );
    assert.deepEqual(order, [
      'usage:reserveAttempt',
      'usage:authorizeAttempt',
      'invoke',
      'usage:recordEffect',
      'usage:settleAttempt',
    ]);
  });

  it('MEX-13 MEX-27 a refused, failed or unknown reply that may have been sent is charged by its evidence', async () => {
    for (const [result, evidence, costUsd, basis] of [
      [
        { kind: 'refused', code: 'final_only_proposal' },
        reported(),
        '0.000123',
        'reported',
      ],
      [
        { kind: 'failed', code: 'empty_answer' },
        reported(),
        '0.000123',
        'reported',
      ],
      [
        { kind: 'unknown', code: 'native_threw' },
        unstated(),
        '0.001000000000',
        'estimated',
      ],
    ] as const) {
      const s = await scenario({
        world: { row: settlingRow() },
        script: {
          outcome: sentOutcome({ result, evidence }),
        },
      });
      assert.deepEqual(await runModelCall(s.deps, s.input), {
        kind: 'failed',
        reason: 'model_failure',
      });
      const [settlement] = s.usage.inputsOf('settleAttempt');
      const outcome = field(settlement, 'outcome');
      assert.equal(field(outcome, 'costUsd'), costUsd);
      assert.equal(field(outcome, 'basis'), basis);
      assert.equal(s.world.row?.state, 'settled');
    }
  });

  it('MEX-62 a call proven unsent is sent by the next run under the next key, and only then charged', async () => {
    const script = { outcome: unsentOutcome(), skipPermit: true };
    const s = await scenario({ world: { row: callRow() }, script });
    assert.deepEqual(await runModelCall(s.deps, s.input), { kind: 'released' });
    Object.assign(script, { outcome: sentOutcome(), skipPermit: false });
    assert.equal((await runModelCall(s.deps, s.input)).kind, 'accepted');
    assert.deepEqual(
      s.usage
        .inputsOf('reserveAttempt')
        .map((input) => field(input, 'attemptKey')),
      [`model-call/${CALL_ID}/1`, `model-call/${CALL_ID}/2`],
    );
    assert.equal(s.usage.inputsOf('settleAttempt').length, 1);
  });

  it('MEX-13 MEX-18 MEX-63 MEX-76 a run again after a settlement never acknowledged settles at the reservation and never sends again', async () => {
    const script = { outcome: sentOutcome(), during: (): void => undefined };
    const s = await scenario({ world: { row: settlingRow() }, script });
    script.during = () => {
      // Refused in a way no further try cures (MEX-210).
      s.usage.answer('financeTransaction', refusal('invalid_input'), 1);
    };
    await assert.rejects(
      runModelCall(s.deps, s.input),
      ModelCallUnacknowledged,
    );
    assert.deepEqual(await runModelCall(s.deps, s.input), {
      kind: 'failed',
      reason: 'model_failure',
    });
    assert.equal(s.seen.invoked, 1);
    assert.deepEqual(
      s.usage
        .inputsOf('settleAttempt')
        .map((input) => field(field(input, 'outcome'), 'costUsd')),
      ['0.001000000000'],
    );
  });

  it('MEX-169 the warnings Usage returns are logged and the result is used all the same', async () => {
    const s = await scenario({
      world: {
        row: settlingRow(),
        attempts: [
          seededAttempt({ state: 'reserved' }),
          seededAttempt({
            attemptId: '00000000-0000-4000-8000-0000000000d2',
            attemptKey: 'other',
            state: 'settled',
          }),
        ],
      },
    });
    assert.equal((await runModelCall(s.deps, s.input)).kind, 'accepted');
    assert.equal(s.log.warn.mock.calls.length, 1);
  });

  it('MEX-95 MEX-108 MEX-191 MEX-208 each line is a fixed message with its ids, holds no input, output or error text, and none goes to the console', async () => {
    const consoles = [vi.spyOn(console, 'warn'), vi.spyOn(console, 'error')];
    const s = await scenario({
      world: { row: settlingRow() },
      script: {
        outcome: sentOutcome({ evidence: reported(['gen-1', 'gen-2']) }),
        effectIds: ['gen-1'],
      },
      tell: (u) => {
        u.answer('recordEffect', new Error('Be brief, Done.'));
      },
    });
    await runModelCall(s.deps, s.input);
    assert.deepEqual(s.log.warn.mock.calls, [
      [
        {
          operationId: s.input.operationId,
          ordinal: 1,
          usageAttemptId: ATTEMPT,
          effectIds: ['gen-1', 'gen-2'],
        },
        'model call reply named several provider ids',
      ],
    ]);
    assert.deepEqual(s.log.error.mock.calls, [
      [
        { usageAttemptId: ATTEMPT },
        'model call early provider id not recorded',
      ],
    ]);
    for (const spy of consoles) {
      assert.equal(spy.mock.calls.length, 0);
      spy.mockRestore();
    }
  });

  it('MEX-209 a sent call is settled and its reply accepted when no line can be written', async () => {
    const s = await scenario({
      logger: throwingLogger(),
      world: { row: settlingRow() },
      script: {
        outcome: sentOutcome({ evidence: reported(['gen-1', 'gen-2']) }),
        effectIds: ['gen-1'],
      },
      tell: (u) => {
        u.answer('recordEffect', new Error('boom'));
      },
    });
    assert.equal((await runModelCall(s.deps, s.input)).kind, 'accepted');
    assert.equal(s.usage.inputsOf('settleAttempt').length, 1);
    assert.equal(s.log.warn.mock.calls.length, 1);
    assert.equal(s.log.error.mock.calls.length, 1);
  });
});

it('MEX-108 a refused or throwing early record changes nothing else: the reply is accepted', async () => {
  for (const answer of [refusal('attempt_missing'), new Error('boom')]) {
    const s = await scenario({
      world: { row: callRow() },
      script: { outcome: sentOutcome(), effectIds: ['gen-1'] },
      tell: (u) => {
        u.answer('recordEffect', answer);
      },
    });
    assert.equal((await runModelCall(s.deps, s.input)).kind, 'accepted');
  }
});

describe('a refused account', () => {
  it('MEX-216 MEX-63 a call the supplier refused for the account writes one line with the reason alone, and ends and costs as a failed call', async () => {
    const s = await scenario({ script: { outcome: refusedAccount() } });

    assert.deepEqual(await runModelCall(s.deps, s.input), {
      kind: 'failed',
      reason: 'model_failure',
    });

    assert.deepEqual(s.log.error.mock.calls, [
      [{ reason: 'credit_short' }, REFUSED_LINE],
    ]);
    assert.equal(s.seen.invoked, 1);
    assert.equal(
      field(field(s.usage.inputsOf('settleAttempt')[0], 'outcome'), 'costUsd'),
      '0',
    );
  });

  it('MEX-216 a call that was answered writes no such line', async () => {
    const s = await scenario();

    await runModelCall(s.deps, s.input);

    assert.deepEqual(s.log.error.mock.calls, []);
  });
});
