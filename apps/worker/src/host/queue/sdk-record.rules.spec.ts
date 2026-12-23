import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sdkRecord } from './sdk-record.rules.js';

test('WRK-35: an SDK record keeps the identity, attempt, duration and state of its unit or worker', () => {
  const kept = {
    activityId: '7',
    activityType: 'publish',
    attempt: 2,
    durationMs: 5,
    isLocal: false,
    namespace: 'ns',
    runId: 'run-1',
    state: 'RUNNING',
    taskQueue: 'queue',
    workflowId: 'story-1',
    workflowRunId: 'run-2',
    workflowType: 'attemptWorkflow',
  };
  assert.deepEqual(sdkRecord('Activity failed', kept), {
    message: 'Activity failed',
    fields: kept,
  });
});

test('WRK-35: an SDK record drops every other field', () => {
  assert.deepEqual(
    sdkRecord('Activity failed', {
      error: new Error('secret'),
      name: 'secret',
      stack: 'secret',
      cause: 'secret',
      details: 'secret',
      task: 'secret',
      args: ['secret'],
      activityType: 'publish',
    }),
    { message: 'Activity failed', fields: { activityType: 'publish' } },
  );
});

test('WRK-35: the error text after the colon of an SDK message is dropped', () => {
  assert.equal(
    sdkRecord('Error while processing ActivityTask.start: secret: more')
      .message,
    'Error while processing ActivityTask.start',
  );
  assert.equal(sdkRecord(': secret').message, '');
  assert.equal(sdkRecord('').message, '');
});

test('WRK-35: an SDK record without fields has none', () => {
  assert.deepEqual(sdkRecord('Worker created'), {
    message: 'Worker created',
    fields: {},
  });
});
