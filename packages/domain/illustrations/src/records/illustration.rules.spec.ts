// Specification: what a job's end makes of an illustration (IL-9, IL-10).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { toEnded } from './illustration.rules.js';

it('IL-9 IL-10 a delivered job is shown, and any other end failed with the job’s reason', () => {
  assert.deepEqual(toEnded({ kind: 'delivered' }), {
    state: 'shown',
    failure: null,
  });
  assert.deepEqual(toEnded({ kind: 'failed', reason: 'gone' }), {
    state: 'failed',
    failure: 'gone',
  });
});
