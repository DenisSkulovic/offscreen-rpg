// Specification: the closed codes of a turn's end (AGT-45). They are stored by consumers, so one
// that is renamed or gone fails here.
import assert from 'node:assert/strict';
import { test } from 'vitest';
import { TURN_CODES } from './outcome.rules.js';

test('AGT-45 a turn ends with one of sixteen codes, and none is ever renamed', () => {
  assert.deepEqual(TURN_CODES, [
    'ok',
    'invalid-admission',
    'invalid-proposal',
    'invalid-answer',
    'effect-denied',
    'effect-failed',
    'unknown-effect',
    'step-limit',
    'context-limit',
    'deadline',
    'capacity-limit',
    'generation-limit',
    'cancelled',
    'generation-failed',
    'generation-unresolved',
    'context-incompatible',
  ]);
});
