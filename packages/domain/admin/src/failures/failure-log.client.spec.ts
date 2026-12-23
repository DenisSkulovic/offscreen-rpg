import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FailureLog } from './failure-log.client.js';
import { StepFailed } from './failures.errors.js';

const recording = () => {
  const reports: [string, unknown][] = [];
  const log = new FailureLog((step, error) => reports.push([step, error]));
  return { log, reports };
};

test('AD-31 a failed step is reported as itself, anything else as the operation', () => {
  const { log, reports } = recording();
  const cause = new Error('driver');
  const plain = new Error('parse');
  log.reportThrown('read-usage', new StepFailed('audit', cause));
  log.reportThrown('read-usage', plain);
  log.report('session-check', undefined);
  assert.deepEqual(reports, [
    ['audit', cause],
    ['read-usage', plain],
    ['session-check', undefined],
  ]);
});

test('AD-31 a reporter that throws changes nothing for its caller', () => {
  let asked = 0;
  const log = new FailureLog(() => {
    asked += 1;
    throw new Error('the log is gone');
  });
  log.report('audit', new Error('x'));
  log.reportThrown('me', new Error('x'));
  assert.equal(asked, 2);
});
