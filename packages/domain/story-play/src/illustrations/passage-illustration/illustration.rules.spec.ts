// Specification: what a job's end makes of an illustration, and what a reader sees of one
// (SP-213, SP-215, SP-216). What the generator is asked is proved in
// illustration-description.rules.spec.
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { toEnded, toProgress } from './illustration.rules.js';

it('SP-215 SP-216 a delivered job is shown, and any other end failed with the job’s reason', () => {
  assert.deepEqual(toEnded({ kind: 'delivered' }), {
    state: 'shown',
    failure: null,
  });
  assert.deepEqual(toEnded({ kind: 'failed', reason: 'gone' }), {
    state: 'failed',
    failure: 'gone',
  });
});

it('SP-213 a reader is shown a pending illustration and a shown one with its size, never a failed or a sizeless one', () => {
  const size = { width: 8, height: 6 };
  assert.deepEqual(toProgress({ state: 'pending', ...size }), {
    state: 'pending',
  });
  assert.deepEqual(toProgress({ state: 'shown', ...size }), {
    state: 'shown',
    ...size,
  });
  for (const row of [
    undefined,
    { state: 'failed', ...size },
    { state: 'shown', width: null, height: 6 },
    { state: 'shown', width: 8, height: null },
  ]) {
    assert.equal(toProgress(row), undefined);
  }
});
