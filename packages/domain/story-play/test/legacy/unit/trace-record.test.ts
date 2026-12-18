import assert from 'node:assert/strict';
import { test } from 'node:test';
import { traceRecordOf } from '../../../src/legacy/activities/trace.js';
import { storyTraceVocabulary } from '../../../src/legacy/activities/trace-vocabulary.js';
import type { ActivityTrace } from '../../../src/legacy/activities/types.js';

const ATTEMPT = '550e8400-e29b-41d4-a716-446655440000';
const TIMES = { startedAtMs: 1_000, endedAtMs: 1_250 };

function generate(facts: Partial<ActivityTrace>): ActivityTrace {
  return {
    span: 'story.generate',
    ...TIMES,
    outcome: 'answer',
    failed: false,
    attemptId: ATTEMPT,
    step: 2,
    try: 1,
    modelName: 'route-model',
    transport: 'live',
    inputTokens: 10,
    outputTokens: 20,
    ...facts,
  };
}

const defined = (attributes: Readonly<Record<string, unknown>>) =>
  Object.fromEntries(
    Object.entries(attributes).filter(([, value]) => value !== undefined),
  );

test('an attempt is also the session, so its spans group together', () => {
  const record = traceRecordOf({
    span: 'story.bind',
    ...TIMES,
    outcome: 'bound',
    failed: false,
    attemptId: ATTEMPT,
  });
  assert.equal(record.name, 'story.bind');
  assert.deepEqual(defined(record.attributes), {
    'offscreen.attempt_id': ATTEMPT,
    'session.id': ATTEMPT,
    'offscreen.outcome': 'bound',
  });
});

test('generation facts appear only on story.generate', () => {
  const tool = traceRecordOf({
    span: 'story.tool',
    ...TIMES,
    outcome: 'ok',
    failed: false,
    toolName: 'read_file',
    modelName: 'route-model',
    dispatch: 'sent',
  });
  assert.deepEqual(Object.keys(defined(tool.attributes)).sort(), [
    'offscreen.outcome',
    'tool.name',
  ]);
});

test('a cost appears only with a compatible settlement', () => {
  const settled = traceRecordOf(
    generate({ dispatch: 'sent', settlement: 'compatible', costUsd: '0.01' }),
  );
  const held = traceRecordOf(
    generate({ dispatch: 'sent', settlement: 'held', costUsd: '0.01' }),
  );
  assert.equal(settled.attributes['offscreen.cost_usd'], '0.01');
  assert.equal(held.attributes['offscreen.cost_usd'], undefined);
});

test('coverage is partial when the send or its settlement is not known', () => {
  const coverage = (facts: Partial<ActivityTrace>) =>
    traceRecordOf(generate(facts)).attributes['offscreen.coverage'];
  assert.equal(coverage({ dispatch: 'unknown' }), 'partial');
  assert.equal(coverage({ dispatch: 'sent' }), 'partial');
  assert.equal(
    coverage({ dispatch: 'sent', settlement: 'unacknowledged' }),
    'partial',
  );
  assert.equal(
    coverage({ dispatch: 'sent', settlement: 'compatible' }),
    'observed',
  );
  assert.equal(coverage({ dispatch: 'not_sent' }), 'observed');
});

test('every attribute a record can carry is declared for its span in the vocabulary', () => {
  const vocabulary = storyTraceVocabulary(['route-model']);
  const records = [
    traceRecordOf(
      generate({ dispatch: 'sent', settlement: 'compatible', costUsd: '0.01' }),
    ),
    traceRecordOf({
      span: 'story.close',
      ...TIMES,
      outcome: 'held',
      failed: false,
      attemptId: ATTEMPT,
      holdReason: 'open_incident',
    }),
    traceRecordOf({
      span: 'story.seal',
      ...TIMES,
      outcome: 'ok',
      failed: false,
      attemptId: ATTEMPT,
      step: 1,
      try: 1,
      toolName: 'submit_proposal',
    }),
  ];
  for (const record of records) {
    const declared = vocabulary[record.name].attributes;
    for (const key of Object.keys(defined(record.attributes))) {
      assert.ok(
        Object.hasOwn(declared, key),
        `${record.name} does not declare ${key}`,
      );
    }
  }
});
