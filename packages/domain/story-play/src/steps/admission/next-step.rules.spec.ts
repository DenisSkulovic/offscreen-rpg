// Specification: what a choice and a retry are, from what is on record (SP-21 to SP-23, SP-40, SP-41).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import {
  choiceRefusal,
  findRepeatedStep,
  decideRetry,
  setupRetryRefusal,
} from './next-step.rules.js';

const made = { option: 1, stepId: 'step-1' };
const current = { number: 3, options: [{ label: 'a' }, { label: 'b' }] };

it('SP-22 the choice already made is answered with its step, and any other option is not a repeat', () => {
  assert.equal(findRepeatedStep({ option: 1 }, made), 'step-1');
  assert.equal(findRepeatedStep({ option: 0 }, made), undefined);
  assert.equal(findRepeatedStep({ option: 1 }, undefined), undefined);
});

it('SP-20 an offered option of the current passage is admitted when none was chosen', () => {
  for (const option of [0, 1]) {
    assert.equal(
      choiceRefusal({ passage: 3, option }, current, undefined),
      undefined,
    );
  }
});

it('SP-23 a passage before or after the current one, or none published yet, is out_of_date', () => {
  for (const passage of [2, 4]) {
    assert.deepEqual(
      choiceRefusal({ passage, option: 0 }, current, undefined),
      { refused: 'out_of_date' },
    );
  }
  assert.deepEqual(
    choiceRefusal({ passage: 1, option: 0 }, undefined, undefined),
    { refused: 'out_of_date' },
  );
});

it('SP-23 an option the passage did not offer is not_offered, also where it offers none', () => {
  for (const [options, option] of [
    [current.options, 2],
    [[], 0],
    [null, 0],
  ] as const) {
    assert.deepEqual(
      choiceRefusal({ passage: 3, option }, { number: 3, options }, undefined),
      { refused: 'not_offered' },
    );
  }
});

it('SP-21 another offered option after the choice was made is already_chosen', () => {
  assert.deepEqual(choiceRefusal({ passage: 3, option: 0 }, current, made), {
    refused: 'already_chosen',
  });
});

it('SP-23 the checks run in order: out_of_date, then not_offered, then already_chosen', () => {
  const refusals = [
    { passage: 2, option: 9 },
    { passage: 3, option: 9 },
    { passage: 3, option: 0 },
  ].map((input) => choiceRefusal(input, current, made)?.refused);
  assert.deepEqual(refusals, ['out_of_date', 'not_offered', 'already_chosen']);
});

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
  for (const state of ['failed', 'fenced', 'published'] as const) {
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

const setupRetry = {
  number: 2,
  latest: 2,
  begun: false,
  written: 'A lamp',
  current: 'A lamp',
};

it('SP-370 the latest setup step of a story that has not begun, with its Story Prompt, may be retried', () => {
  assert.equal(setupRetryRefusal(setupRetry), undefined);
});

it.each([
  ['another setup step is the latest', { latest: 3 }],
  ['the story has begun', { begun: true }],
  ['the Story Prompt is no longer that of the step', { current: 'A door' }],
])('SP-370 a retry is out_of_date once %s', (_name, change) => {
  assert.deepEqual(setupRetryRefusal({ ...setupRetry, ...change }), {
    refused: 'out_of_date',
  });
});
