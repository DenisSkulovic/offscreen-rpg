// Specification: what a story says when an illustration is not opened (SP-36, SP-209, SP-211).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { toStoryRefusal } from './illustration.rules.js';

it('SP-211 a mode without a generator is writing_unavailable', () => {
  assert.deepEqual(toStoryRefusal({ refused: 'no_generator' }), {
    refused: 'writing_unavailable',
  });
});

it('SP-209 another maximum than the quote is maximum_changed with the quote', () => {
  assert.deepEqual(
    toStoryRefusal({ refused: 'maximum_changed', maximum: '40000' }),
    { refused: 'maximum_changed', maximum: '40000' },
  );
});

it('SP-36 an allowance that does not cover it is told as Spending tells it, and any other answer of Usage is no refusal', () => {
  assert.deepEqual(
    toStoryRefusal({ refused: 'not_funded', code: 'account_limit_exceeded' }),
    { refused: 'allowance_used_up' },
  );
  assert.equal(
    toStoryRefusal({ refused: 'not_funded', code: 'invalid_input' }),
    undefined,
  );
});
