import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  attemptEndLevel,
  STORY_PLAY_MESSAGES,
  STORY_PLAY_TRACE_SCOPES,
} from './story-play-records.rules.js';

test('WRK-36 WRK-89 WRK-112: the declared messages, of which only a return and tracing that is off are news', () => {
  const connections = ['commands', 'previews'];
  const words = ['unreachable', 'rejected', 'silent', 'lost', 'restored'];
  assert.deepEqual(
    [...STORY_PLAY_MESSAGES],
    [
      ['database connection error', 'error'],
      ...connections.flatMap((connection) =>
        words.map((word) => [
          `redis ${connection} connection ${word}`,
          word === 'restored' ? 'info' : 'error',
        ]),
      ),
      ['agent_tracing_off', 'info'],
      ['agent_tracing_config_invalid', 'error'],
      ['agent_tracing_span_rejected', 'error'],
      ['agent_tracing_shutdown_failed', 'error'],
      ['agent_tracing_start_failed', 'error'],
    ],
  );
});

test('WRK-64: an attempt-end record is info for published and warn otherwise', () => {
  assert.equal(attemptEndLevel('published'), 'info');
  for (const outcome of ['failed', 'superseded', 'Published', '']) {
    assert.equal(attemptEndLevel(outcome), 'warn');
  }
});

test('WRK-78: the role declares the Storyteller attempt and model-call scopes', () => {
  assert.deepEqual(STORY_PLAY_TRACE_SCOPES, [
    'offscreen.story-play',
    'offscreen.model-execution',
  ]);
});
