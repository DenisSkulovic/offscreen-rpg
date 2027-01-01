// Specification of the sentences a turn writes inside a result (AGT-96, AGT-184).
import assert from 'node:assert/strict';
import { test } from 'vitest';
import { WHAT_TO_DO, tooLargeNote } from './result-wording.rules.js';

const sizes = { bytes: 9, allowed: 4 };

test('AGT-184 the note on a write says that the change was made and is not to be repeated', () => {
  assert.deepEqual(tooLargeNote({ ...sizes, changed: true }), {
    code: 'result-too-large',
    detail:
      'The change was made, and only its result is not shown: it is 9 bytes, and at most 4 can be shown. Do not repeat the call.',
  });
  assert.doesNotMatch(
    JSON.stringify(tooLargeNote({ ...sizes, changed: false })),
    /change was made/,
  );
});

test('AGT-96 every correction is a sentence', () => {
  assert.ok(WHAT_TO_DO.size > 0);
  for (const [code, said] of WHAT_TO_DO) {
    assert.match(said, /^[A-Z].+\.$/, code);
  }
});
