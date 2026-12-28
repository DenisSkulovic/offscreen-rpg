// Specification: what an accepted submission answers, and what the error of a failed call says of what
// was thrown (SP-248, SP-281).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { decideSealedSubmission, describeCause } from './tool-call.rules.js';

it('SP-248 a submission that is not run again is answered as accepted and applied', () => {
  assert.deepEqual(decideSealedSubmission('attempt'), {
    outcome: { kind: 'ok', output: { sealed: true } },
    disposition: { kind: 'known-applied', receiptRef: 'attempt' },
  });
});

it('SP-281 what was thrown is told by names and codes down its causes, never by a message', () => {
  const cause = Object.assign(new TypeError('the secret page'), {
    code: '23505',
  });
  assert.equal(
    describeCause(new Error('the secret page', { cause })),
    'Error, TypeError 23505',
  );
  assert.equal(describeCause('the secret page'), 'no error');
});
