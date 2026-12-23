import assert from 'node:assert/strict';
import { test } from 'node:test';
import { StepFailed } from './failures.errors.js';
import { inStep } from './failures.mapper.js';

test('AD-31 what a step throws is named by the step and keeps its cause', async () => {
  const cause = new Error('secret');
  await assert.rejects(inStep('audit', Promise.reject(cause)), (error) => {
    assert.ok(error instanceof StepFailed);
    assert.equal(error.step, 'audit');
    assert.equal(error.cause, cause);
    assert.equal(error.message, 'step failed: audit');
    return true;
  });
  assert.equal(await inStep('audit', Promise.resolve(3)), 3);
});
