// Specification: what a choice is, from the choice on record and the current passage (SP-21 to
// SP-23). Loading those, the locks and the writes are proved in continuing.integration.
import assert from 'node:assert/strict';
import { it } from 'node:test';
import {
  choiceRefusal,
  findRepeatedStep,
} from '../../../src/choosing-an-option/choose-option.rules.js';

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
