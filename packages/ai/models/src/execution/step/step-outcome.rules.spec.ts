// Specification tests of the outcome of one step from what happened (MOD-16 to MOD-19, MOD-21, MOD-37).
import assert from 'node:assert/strict';
import test from 'node:test';
import type { ModelMessage } from 'ai';
import { text, type NativeOk } from '../../../test/fixtures/native.js';
import {
  describeUnsent,
  findRefusalBeforeSend,
  toSentOutcome,
  toUnsentOutcome,
  withUsage,
} from './step-outcome.rules.js';
import type { Cause, Sent } from './step-result.types.js';
import type { StepRequest } from './step.types.js';

const request: StepRequest = {
  instructions: 'be brief',
  messages: [{ role: 'user', content: 'x' }],
  toolChoice: 'auto',
  tools: {},
  maxOutputTokens: 1,
  abortSignal: new AbortController().signal,
};
const outcomeOf = (
  sent: NativeOk | 'hung' | 'threw' | 'failed',
  cause?: Cause,
  effectIds: string[] = [],
) => {
  const map = (): Sent<ModelMessage, unknown> | 'hung' => {
    if (sent === 'hung') {
      return 'hung';
    }
    if (sent === 'threw') {
      return { threw: true };
    }
    const failed = {
      kind: 'error',
      transient: false,
      status: 429,
      quantity: { state: 'known', value: 1 },
      cost: { state: 'absent' },
      cleanup: 'confirmed',
    } as const;
    return {
      threw: false,
      native: sent === 'failed' ? failed : { ...sent, responseMessages: [] },
    };
  };
  return toSentOutcome(request, { sent: map(), effectIds, cause });
};
const resultOf = (...args: Parameters<typeof outcomeOf>) =>
  outcomeOf(...args).result;

test('MOD-18: an uncertain exposure is unknown whatever else happened', () => {
  for (const [sent, code] of [
    [text('x', { cleanup: 'unconfirmed' }), 'cleanup-unconfirmed'],
    [text('', { cleanup: 'unconfirmed' }), 'cleanup-unconfirmed'],
    [text('', { quantity: { state: 'unresolved' } }), 'quantity-invalid'],
    ['threw', 'native-threw'],
    ['hung', 'native-hung'],
  ] as const) {
    for (const cause of [undefined, 'caller-abort'] as const) {
      const outcome = outcomeOf(sent, cause);
      if (code === 'quantity-invalid' && cause !== undefined) {
        assert.equal(outcome.result.kind, 'unknown');
        continue;
      }
      assert.deepEqual(outcome.result, { kind: 'unknown', code }, code);
      assert.equal(outcome.possiblySent, true);
    }
  }
});

test('MOD-18: a complete reply is accepted though its token count is unreadable or absent', () => {
  for (const state of ['unresolved', 'absent'] as const) {
    assert.equal(resultOf(text('x', { quantity: { state } })).kind, 'answer');
  }
});

test('MOD-16: a result completed after the abort is cancelled and after the deadline failed, never accepted', () => {
  assert.deepEqual(resultOf(text('x'), 'caller-abort'), {
    kind: 'cancelled',
    code: 'caller-abort',
  });
  assert.deepEqual(resultOf(text('x'), 'deadline-exhausted'), {
    kind: 'failed',
    code: 'deadline-exhausted',
  });
});

test('MOD-14: a failed or rejected result fails or refuses the step with its code', () => {
  assert.deepEqual(resultOf('failed'), {
    kind: 'failed',
    code: 'native-error',
  });
  // Without a usable count a failed send stays unknown (MOD-18).
  assert.deepEqual(resultOf(text('', { quantity: { state: 'absent' } })), {
    kind: 'unknown',
    code: 'quantity-invalid',
  });
  assert.deepEqual(resultOf(text('')), {
    kind: 'failed',
    code: 'empty-answer',
  });
});

test('MOD-19 MOD-37: an accepted observation carries only the counts the provider reported', () => {
  const answer = { kind: 'answer', text: 'x', responseMessages: [] } as const;
  assert.deepEqual(withUsage(answer, { input: 0, output: 3 }), {
    ...answer,
    usage: { inputTokens: 0, outputTokens: 3 },
  });
  assert.deepEqual(withUsage(answer, { input: 4 }), {
    ...answer,
    usage: { inputTokens: 4 },
  });
  assert.deepEqual(withUsage(answer, { output: 3 }), {
    ...answer,
    usage: { outputTokens: 3 },
  });
  assert.equal(withUsage(answer, { cachedInput: 1 }), answer);
  const proposals = {
    kind: 'proposals',
    calls: [],
    responseMessages: [],
  } as const;
  assert.deepEqual(withUsage(proposals, { input: 1 }), {
    ...proposals,
    usage: { inputTokens: 1 },
  });
  const failed = { kind: 'failed', code: 'x' } as const;
  assert.equal(withUsage(failed, { input: 1 }), failed);
});

test('MOD-21 MOD-36 MOD-41: the evidence is the ids, counts, cost and finish reason the reply stated', () => {
  const tokens = { input: 4, output: 3, cachedInput: 2, reasoning: 1 };
  const outcome = outcomeOf(
    text('x', { tokens, cost: { state: 'known', value: '0.000123' } }),
    undefined,
    ['gen-1', 'gen-2'],
  );
  assert.deepEqual(outcome.evidence, {
    effectIds: ['gen-1', 'gen-2'],
    usage: tokens,
    cost: '0.000123',
    finishReason: 'stop',
  });
  assert.equal(outcome.cleanup, 'confirmed');
  assert.deepEqual(outcomeOf('failed').evidence, {
    effectIds: [],
    usage: {},
    status: 429,
  });
  assert.deepEqual(outcomeOf('threw').evidence, { effectIds: [], usage: {} });
});

test('MOD-17: an unsent outcome states so and carries no evidence', () => {
  const result = { kind: 'refused', code: 'x' } as const;
  assert.deepEqual(toUnsentOutcome(result), {
    result,
    possiblySent: false,
    cleanup: 'confirmed',
  });
});

test('MOD-16: an aborted or expired step is refused before the send, the abort first', () => {
  const cancelled = { kind: 'cancelled', code: 'caller-abort' };
  const expired = { kind: 'refused', code: 'deadline-exhausted' };
  assert.deepEqual(findRefusalBeforeSend(true, 10, 5), cancelled);
  assert.deepEqual(findRefusalBeforeSend(true, 1, 5), cancelled);
  assert.deepEqual(findRefusalBeforeSend(false, 5, 5), expired);
  assert.deepEqual(findRefusalBeforeSend(false, 4, 5), expired);
  assert.equal(findRefusalBeforeSend(false, 6, 5), undefined);
});

test('MOD-17: a step proven unsent says why: refused, not sent, or what stopped it', () => {
  assert.deepEqual(describeUnsent(undefined, true), {
    kind: 'refused',
    code: 'permit-refused',
  });
  assert.deepEqual(describeUnsent(undefined, false), {
    kind: 'refused',
    code: 'not-sent',
  });
  assert.deepEqual(describeUnsent('caller-abort', true), {
    kind: 'cancelled',
    code: 'caller-abort',
  });
  assert.deepEqual(describeUnsent('deadline-exhausted', false), {
    kind: 'refused',
    code: 'deadline-exhausted',
  });
});
