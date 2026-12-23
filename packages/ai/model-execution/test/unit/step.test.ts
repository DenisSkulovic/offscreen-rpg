// Specification: the step adapter of an agent's turn (MEX-21) over the real call path, with the
// database scripted and Usage faked where the code calls it.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { StepRequest } from '@offscreen/agents/turn';
import { generateStep } from '../fixtures/services.js';
import {
  ATTEMPT,
  RESULT_TEXT,
  callRow,
  field,
  refusal,
  scenario,
  sentOutcome,
  unsentOutcome,
} from './harness.js';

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

function source(s: Scenario, onResult?: (kind: string) => void) {
  const { operationId, execution, scope, admit, route, quote, prices } =
    s.input;
  return {
    operationId,
    execution,
    scope,
    admit,
    route,
    quote,
    prices,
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
  it('MEX-21 a step becomes a funded call and its accepted result the observation; onResult sees each result', async () => {
    const s = await scenario({
      world: {
        row: callRow({
          ordinal: 3,
          state: 'reserved',
          usageAttemptId: ATTEMPT,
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

  it('MEX-21 a failed call is a failed observation and a held one an unknown observation', async () => {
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
          resultDigest: 'a'.repeat(64),
        }),
      },
    });
    assert.deepEqual(await generateStep(held.deps, source(held))(request), {
      kind: 'unknown',
      code: 'held',
    });
  });

  it('MEX-21 a call proven unsent is sent again at most three times within one step, then fails as unsent', async () => {
    const s = await scenario({
      world: { row: callRow({ state: 'recorded' }) },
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

  it('MEX-21 a stored result that is not a step observation is a defect, not an observation', async () => {
    const s = await scenario({
      world: {
        row: callRow({
          state: 'accepted',
          usageAttemptId: ATTEMPT,
          resultTextId: RESULT_TEXT,
          resultDigest: 'a'.repeat(64),
        }),
        resultText: { text: JSON.stringify({ kind: 'answer' }) },
      },
    });
    await assert.rejects(
      generateStep(s.deps, source(s))(request),
      /not an observation/,
    );
  });

  it('MEX-21 the request is built from the step: its output cap, offered tools and the turn abort signal', async () => {
    const s = await scenario({
      world: { row: callRow({ state: 'recorded' }) },
      tell: (u) => {
        u.answer('settleAttempt', refusal('not_authorized'));
      },
    });
    const prepared: unknown[] = [];
    const deps = {
      ...s.deps,
      invoker: {
        ...s.deps.invoker,
        prepareWire: (r: Parameters<typeof s.deps.invoker.prepareWire>[0]) => {
          prepared.push(r);
          return s.deps.invoker.prepareWire(r);
        },
      },
    };
    const signal = new AbortController().signal;
    await generateStep(deps, { ...source(s), signal, toolsFor: () => ({}) })(
      request,
    );
    const sent = prepared[0];
    assert.equal(field(sent, 'maxOutputTokens'), 77);
    assert.equal(field(sent, 'toolChoice'), 'auto');
    assert.equal(field(sent, 'abortSignal'), signal);
  });
});
