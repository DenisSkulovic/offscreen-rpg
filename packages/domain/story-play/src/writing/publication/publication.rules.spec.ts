// Specification: the passage length, in words (SP-193).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { passageProblems } from './publication.rules.js';

it('SP-193 a passage is not empty and at most 100,000 UTF-16 code units', () => {
  assert.deepEqual(passageProblems(''), ['passage: the passage is empty']);
  assert.deepEqual(passageProblems('x'), []);
  assert.deepEqual(passageProblems('x'.repeat(100_000)), []);
  // An emoji is two units: 99,999 characters, 100,001 units.
  for (const over of ['x'.repeat(100_001), `${'x'.repeat(99_999)}\u{1F30A}`]) {
    assert.match(passageProblems(over).join(), /at most 100000 characters/);
  }
});
