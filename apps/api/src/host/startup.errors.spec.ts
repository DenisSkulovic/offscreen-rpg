import assert from 'node:assert/strict';
import { test } from 'vitest';
import { CannotOpenError } from './startup.errors.js';

test('API-95 the error names what could not be opened, and its text repeats nothing of the cause', () => {
  const cause = new Error('SECRET-CANARY');

  const error = new CannotOpenError('port', cause);

  assert.equal(error.failed, 'port');
  assert.equal(error.cause, cause);
  assert.equal(error.message, 'cannot open: port');
});
