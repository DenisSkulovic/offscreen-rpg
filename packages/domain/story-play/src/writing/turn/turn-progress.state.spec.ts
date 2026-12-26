// Specification: what one turn gathers from its steps: the first error, why a model call failed,
// that the attempt was withdrawn and the calls that were refused (SP-46, SP-50, SP-64, SP-255).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { TurnProgressState } from './turn-progress.state.js';

it('SP-50 the first error of a step stops the turn and is thrown after it, unchanged', () => {
  const progress = new TurnProgressState();
  progress.rethrowKept();
  assert.equal(progress.isStopped, false);
  const lost = new Error('the database is gone');
  progress.keepError(lost);
  progress.keepError(new Error('later'));
  assert.equal(progress.isStopped, true);
  assert.throws(
    () => {
      progress.rethrowKept();
    },
    (error) => error === lost,
  );
});

it('SP-50 a step that threw no value at all is thrown again as it was', () => {
  // A thrown value that is no error, or nothing at all, is still an unknown outcome.
  const progress = new TurnProgressState();
  progress.keepError(undefined);
  assert.equal(progress.isStopped, true);
  let thrown = false;
  try {
    progress.rethrowKept();
  } catch (error) {
    thrown = error === undefined;
  }
  assert.equal(thrown, true);
});

it('SP-64 SP-46 a withdrawn answer stops the turn, and a failed model call says why', () => {
  const progress = new TurnProgressState();
  progress.note({ withdrawn: false });
  assert.equal(progress.isStopped, false);
  assert.equal(progress.failureReason, undefined);
  progress.note({ failure: 'paused', withdrawn: true });
  progress.note({ withdrawn: false });
  assert.equal(progress.isStopped, true);
  assert.equal(progress.failureReason, 'paused');
});

it('SP-255 refused calls are kept in order, each with its time', () => {
  const progress = new TurnProgressState();
  const first = { ordinal: 1, tool: 'submit', code: 'too-many-calls', atMs: 5 };
  const second = { ordinal: 2, tool: 'unknown', code: 'tool-limit', atMs: 7 };
  progress.addRefused(first);
  progress.addRefused(second);
  assert.deepEqual(progress.refusedCalls, [first, second]);
});
