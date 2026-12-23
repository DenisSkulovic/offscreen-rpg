// Specification: settlement of a sent call from the supplier's evidence (MEX-7, MEX-13 to MEX-16, MEX-27),
// through the real call path with the database scripted and Usage faked where the code calls it.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { runModelCall } from '../fixtures/services.js';
import { ModelCallUnacknowledged } from '../../src/calls/record/model-call.errors.js';
import {
  ATTEMPT,
  callRow,
  captureLog,
  field,
  issued,
  PRICES,
  reported,
  refusal,
  scenario,
  seededAttempt,
  sentOutcome,
  unstated,
} from './harness.js';

const settlingRow = () =>
  callRow({ state: 'reserved', usageAttemptId: ATTEMPT });

describe('what the evidence reports to Usage', () => {
  const priceList = {
    inputMicrousdPerMillionTokens: Number(PRICES.inputMicrousdPerMillionTokens),
    cachedInputMicrousdPerMillionTokens: Number(
      PRICES.cachedInputMicrousdPerMillionTokens,
    ),
    outputMicrousdPerMillionTokens: Number(
      PRICES.outputMicrousdPerMillionTokens,
    ),
  };

  it('MEX-13 a stated cost is settled as reported with its token measurements and prices', async () => {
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

  it('MEX-13 MEX-14 MEX-27 a reply that states nothing, or names two ids, is settled at the reservation and used', async () => {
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

  it('MEX-13 the cached input the reply states is measured with the other counts', async () => {
    const s = await scenario({
      world: { row: settlingRow() },
      script: {
        outcome: sentOutcome({
          evidence: {
            effectIds: ['gen-1'],
            usage: { input: 4, cachedInput: 2, output: 3 },
          },
        }),
      },
    });
    await runModelCall(s.deps, s.input);
    const [input] = s.usage.inputsOf('settleAttempt');
    assert.deepEqual(field(field(input, 'outcome'), 'measurements'), {
      input_tokens: 4,
      cached_input_tokens: 2,
      output_tokens: 3,
    });
  });

  it('MEX-13 what Usage warns of is logged with the attempt’s id, and the result is used all the same', async (t) => {
    const log = captureLog('warn');
    t.after(log.restore);
    const s = await scenario({
      world: {
        row: settlingRow(),
        attempts: [
          seededAttempt({ state: 'reserved' }),
          // Another call already holds the id this one will name.
          seededAttempt({
            attemptId: '00000000-0000-4000-8000-0000000000d2',
            attemptKey: 'other',
            state: 'settled',
          }),
        ],
      },
    });
    assert.equal((await runModelCall(s.deps, s.input)).kind, 'accepted');
    const [line, ...more] = log.lines();
    assert.deepEqual(more, []);
    for (const part of ['effect_claimed', ATTEMPT, 'gen-1', '0.000123']) {
      assert.ok(line?.includes(part), line);
    }
  });
});

describe('which results are kept', () => {
  it('MEX-15 MEX-16 an answer with confirmed cleanup is stored and returned with its settlement', async () => {
    const s = await scenario({ world: { row: settlingRow() } });
    const result = await runModelCall(s.deps, s.input);
    assert.equal(result.kind, 'accepted');
    assert.equal(result.resultText, JSON.stringify(sentOutcome().result));
    assert.match(result.digest, /^[0-9a-f]{64}$/);
    const update = issued(s.statements, 'update "model_call"').at(-1);
    assert.ok(update?.values.includes('accepted'));
    assert.ok(update?.values.includes(result.digest));
    assert.equal(issued(s.statements, 'insert into "stored_text"').length, 1);
  });

  it('MEX-16 MEX-27 a settlement Usage refuses keeps no result, and the call stays open', async () => {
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

  it('MEX-15 a sent call whose result is not usable is still settled, and fails as model_failure', async () => {
    const unusable = [
      sentOutcome({ cleanup: 'unconfirmed' }),
      sentOutcome({ result: { kind: 'failed', code: 'bad' } }),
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

  it('MEX-15 a cancellation during the send settles the call and hands the proposals back unused', async () => {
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
          toolChoice: 'none',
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

  it('MEX-7 MEX-15 admit is read again in the settlement transaction: false settles the call as cancelled and keeps no result', async () => {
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

  it('MEX-15 MEX-25 a scope erased by settlement still settles the call and keeps no result', async () => {
    const s = await scenario({
      world: { row: settlingRow(), erased: true },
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

  it('MEX-15 a step cut off by its deadline fails with that reason', async () => {
    const s = await scenario({
      world: { row: settlingRow() },
      script: {
        outcome: sentOutcome({
          result: { kind: 'failed', code: 'deadline-exhausted' },
        }),
      },
    });
    assert.deepEqual(await runModelCall(s.deps, s.input), {
      kind: 'failed',
      reason: 'deadline',
    });
  });
});

describe('a settlement that meets a busy Usage', () => {
  /** Makes Usage's lock time out `times` times once the call has been sent. */
  async function busyAfterSend(times: number) {
    const script = { outcome: sentOutcome(), during: (): void => undefined };
    const s = await scenario({ world: { row: settlingRow() }, script });
    script.during = () => {
      s.usage.answer('financeTransaction', refusal('busy'), times);
    };
    return s;
  }

  it('MEX-13 a busy settlement is tried again: the reply is accepted after one send', async () => {
    const s = await busyAfterSend(1);
    assert.equal((await runModelCall(s.deps, s.input)).kind, 'accepted');
    assert.equal(s.seen.invoked, 1);
    assert.equal(s.usage.inputsOf('settleAttempt').length, 1);
  });

  it('MEX-13 MEX-20 a settlement busy every time is given up after five tries', async () => {
    const s = await busyAfterSend(5);
    await assert.rejects(
      runModelCall(s.deps, s.input),
      ModelCallUnacknowledged,
    );
    assert.equal(s.seen.invoked, 1);
    assert.deepEqual(s.usage.inputsOf('settleAttempt'), []);
  });
});
