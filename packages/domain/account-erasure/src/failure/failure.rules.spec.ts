import assert from 'node:assert/strict';
import { test } from 'vitest';
import { describeFailure } from './failure.rules.js';

test('AE-12 a failure of the database is named by its kind and code, and by nothing else', () => {
  const error = new Error('insert into secret', {
    cause: Object.assign(new Error('ada'), {
      code: '40P01',
      severity: 'ERROR',
    }),
  });
  assert.deepEqual(describeFailure(error), {
    failure: 'deadlock',
    sqlstate: '40P01',
  });
});

test('AE-12 any other error is only said to have failed', () => {
  assert.deepEqual(describeFailure(new Error('ada')), { failure: 'failed' });
  assert.deepEqual(describeFailure('ada'), { failure: 'failed' });
});
