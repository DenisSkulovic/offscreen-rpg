import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  attemptEndLevel,
  isExportedScope,
  roleDiagnosticMessage,
  sdkRecord,
} from './worker-record.rules.js';

test('WRK-36: declared role messages keep their text and others become worker diagnostic', () => {
  for (const message of [
    'database connection error',
    'redis error',
    'redis connection error',
    'agent_tracing_config_invalid',
    'agent_tracing_span_rejected',
    'agent_tracing_shutdown_failed',
    'agent_tracing_start_failed',
  ]) {
    assert.equal(roleDiagnosticMessage(message), message);
  }
  for (const message of [
    'redis error: secret-suffix',
    'Redis error',
    'secret-message',
    '',
  ]) {
    assert.equal(roleDiagnosticMessage(message), 'worker diagnostic');
  }
});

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

test('WRK-64: an attempt-end record is info for published and warn otherwise', () => {
  assert.equal(attemptEndLevel('published'), 'info');
  for (const outcome of ['failed', 'superseded', 'Published', '']) {
    assert.equal(attemptEndLevel(outcome), 'warn');
  }
});

test('WRK-63: the unit, Storyteller attempt and model-call scopes are exported, and no other', () => {
  assert.deepEqual(
    [
      'offscreen.worker',
      'offscreen.story-play',
      'offscreen.model-execution',
      '@opentelemetry/instrumentation-pg',
      'ai',
      'offscreen.worker.extra',
      'offscreen',
      '',
    ].filter((name) => isExportedScope(name)),
    ['offscreen.worker', 'offscreen.story-play', 'offscreen.model-execution'],
  );
});
