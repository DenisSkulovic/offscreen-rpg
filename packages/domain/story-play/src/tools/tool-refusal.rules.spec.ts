// Specification: a refused read of the Library tells the Storyteller what to do (SP-57).
// Database-free.
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { refuse } from './tool-refusal.rules.js';

it('SP-57: a Library refusal says what to do', () => {
  for (const code of [
    'not-found',
    'unknown-library',
    'invalid-query',
    'invalid-cursor',
  ]) {
    assert.throws(
      () => refuse(code),
      (error) => {
        const detail: unknown =
          typeof error === 'object' && error !== null
            ? Reflect.get(error, 'detail')
            : undefined;
        return typeof detail === 'string' && detail.length > 20;
      },
      code,
    );
  }
});
