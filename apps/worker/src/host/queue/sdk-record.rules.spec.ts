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
      ?.message,
    'Error while processing ActivityTask.start',
  );
  assert.equal(sdkRecord(': secret')?.message, '');
  assert.equal(sdkRecord('')?.message, '');
});

test('WRK-35: an SDK record without fields has none', () => {
  assert.deepEqual(sdkRecord('Worker created'), {
    message: 'Worker created',
    fields: {},
  });
});

test('WRK-35: a Core record says which part of Core it came from and nothing of its text', () => {
  assert.deepEqual(
    sdkRecord('gRPC call retried because secret', {
      sdkComponent: 'core',
      target: 'temporalio_client::retry',
      spanContexts: ['secret'],
      failure: 'secret',
    }),
    {
      message: 'Temporal Core',
      fields: { target: 'temporalio_client::retry' },
    },
  );
});

test('WRK-35: a failed call keeps only the name of its gRPC status', () => {
  const status = (error: unknown) =>
    sdkRecord('Worker failed', { error })?.fields;
  assert.deepEqual(
    status('Status { code: Unavailable, message: "secret", metadata: {} }'),
    { grpcStatus: 'Unavailable' },
  );
  assert.deepEqual(status(new Error('Status { code: Unauthenticated, … }')), {
    grpcStatus: 'Unauthenticated',
  });
  for (const other of ['code: Secret', new Error('secret'), { code: 14 }]) {
    assert.deepEqual(status(other), {});
  }
});

test('WRK-35: what a handler or a Workflow logs through the SDK is not written', () => {
  for (const sdkComponent of ['activity', 'workflow']) {
    assert.equal(sdkRecord('secret', { sdkComponent }), undefined);
  }
  assert.ok(sdkRecord('Activity failed', { sdkComponent: 'worker' }));
});
