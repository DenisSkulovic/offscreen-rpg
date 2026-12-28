// Specification: what one turn gathers from its steps: why a model call failed, that the attempt
// was withdrawn and the calls that were refused (SP-46, SP-64, SP-255).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { TurnProgressState } from './turn-progress.state.js';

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
