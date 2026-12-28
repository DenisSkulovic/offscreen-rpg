import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  attemptEndLevel,
  isExportedScope,
  roleDiagnosticMessage,
} from './worker-record.rules.js';

test('WRK-36 WRK-89: declared role messages keep their text and others become worker diagnostic', () => {
  for (const message of [
    'database connection error',
    'redis commands connection unreachable',
    'redis commands connection rejected',
    'redis commands connection silent',
    'redis commands connection lost',
    'redis commands connection restored',
    'redis previews connection unreachable',
    'redis previews connection rejected',
    'redis previews connection silent',
    'redis previews connection lost',
    'redis previews connection restored',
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

test('WRK-64: an attempt-end record is info for published and warn otherwise', () => {
  assert.equal(attemptEndLevel('published'), 'info');
  for (const outcome of ['failed', 'superseded', 'Published', '']) {
    assert.equal(attemptEndLevel(outcome), 'warn');
  }
});

test('WRK-63 WRK-78: the unit, Storyteller attempt and model-call scopes are exported, and no other', () => {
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
