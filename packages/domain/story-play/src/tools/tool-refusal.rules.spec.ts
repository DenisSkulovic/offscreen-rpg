// Specification: a refused read of a passage tells the Storyteller what to do (SP-285).
// Database-free.
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { refuse } from './tool-refusal.rules.js';

it('SP-285: a passage refusal says what to do', () => {
  assert.throws(() => refuse('not-found'), {
    detail:
      'There is nothing there; take a path, version or passage number that a listing or search gives.',
  });
});
