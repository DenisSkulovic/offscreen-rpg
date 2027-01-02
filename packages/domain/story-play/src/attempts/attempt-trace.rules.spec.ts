// Specification: what a trace of an attempt may hold (SP-483), and the label that stands for one
// that its list does not know (SP-485).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { routes } from '../../test/fixtures/illustration-config.js';
import { createAttemptVocabulary, toLabel } from './attempt-trace.rules.js';

const vocabulary = createAttemptVocabulary(routes);

it('SP-483 every span is for a story and an attempt by their ids, and no attribute takes free text', () => {
  assert.deepEqual(
    Object.entries(vocabulary).map(([name, { kind }]) => [name, kind]),
    [
      ['storyteller attempt', 'AGENT'],
      ['model call', 'LLM'],
    ],
  );
  for (const { attributes } of Object.values(vocabulary)) {
    assert.deepEqual(attributes['session.id'], { type: 'uuid' });
    assert.deepEqual(attributes['offscreen.story.attempt.id'], {
      type: 'uuid',
    });
    for (const [name, rule] of Object.entries(attributes)) {
      assert.ok(['enum', 'integer', 'uuid'].includes(rule.type), name);
      assert.doesNotMatch(name, /user|title|text|path|input\.value|message/);
    }
  }
});

it('SP-485 the models and suppliers are those of the writer routes, and other', () => {
  const { attributes } = vocabulary['model call'] ?? {};
  assert.deepEqual(attributes?.['llm.model_name'], {
    type: 'enum',
    values: ['scripted/model', 'other'],
  });
  assert.deepEqual(attributes['llm.provider'], {
    type: 'enum',
    values: ['scripted', 'other'],
  });
});

it('SP-485 a label that is known stays, another is its stand-in, and none stays none', () => {
  assert.equal(toLabel(['stop'], 'stop', 'other'), 'stop');
  assert.equal(toLabel(['stop'], 'bored', 'other'), 'other');
  assert.equal(toLabel(['stop'], undefined, 'other'), undefined);
});
