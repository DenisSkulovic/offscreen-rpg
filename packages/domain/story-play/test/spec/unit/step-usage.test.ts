// Specification: a stored model result keeps the step's reported token counts (SP-201).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { observationOf } from '../../../src/attempt/step-result.js';

it('SP-201: a stored answer replays with the usage it was stored with', () => {
  const usage = { inputTokens: 4, outputTokens: 3 };
  const stored = JSON.stringify({
    kind: 'answer',
    text: 'hello',
    responseMessages: [],
    usage,
  });
  const observation = observationOf(stored);
  assert.equal(observation.kind, 'answer');
  assert.deepEqual(observation.usage, usage);
  assert.equal(JSON.stringify(observationOf(stored)), stored);
});
