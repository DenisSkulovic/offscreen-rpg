// Specification: what a retry is, from the attempt it names and that attempt's successor (SP-40 to
// SP-42). Loading those, the locks and the writes are proved in retrying.integration.
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { decideRetry } from '../../../src/commands/retry-decision.js';

const failed = { state: 'failed', number: 2 } as const;
const continuation = { kind: 'continuation' };
const none = { next: undefined };

it('SP-40 a failed or fenced attempt is retried as the next attempt of its own kind of step', () => {
  for (const state of ['failed', 'fenced'] as const) {
    for (const step of ['opening', 'continuation'] as const) {
      const attempt = { ...failed, state };
      assert.deepEqual(
        decideRetry({ attempt, step: { kind: step }, ...none }),
        {
          kind: 'admit',
          number: 3,
          step,
        },
      );
    }
  }
});

it('SP-41 an attempt that has a successor is answered with it, whatever state either is in', () => {
  for (const state of ['failed', 'fenced', 'held', 'published'] as const) {
    assert.deepEqual(
      decideRetry({
        attempt: { ...failed, state },
        step: continuation,
        next: { id: 'attempt-3' },
      }),
      { kind: 'repeated', attemptId: 'attempt-3' },
    );
  }
});

it('SP-42 an attempt held for an unknown outcome is outcome_uncertain', () => {
  assert.deepEqual(
    decideRetry({
      attempt: { ...failed, state: 'held' },
      step: continuation,
      ...none,
    }),
    { kind: 'refused', refusal: { refused: 'outcome_uncertain' } },
  );
});

it('SP-40 an attempt that is not over, or published, is not_retryable', () => {
  for (const state of ['admitted', 'running', 'sealed', 'published'] as const) {
    assert.deepEqual(
      decideRetry({
        attempt: { ...failed, state },
        step: continuation,
        ...none,
      }),
      { kind: 'refused', refusal: { refused: 'not_retryable' } },
    );
  }
});
