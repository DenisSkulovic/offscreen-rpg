// Specification: the model that writes is derived from its mode's writer route (SP-202), and what is
// done with its answer: the preview (SP-181) and the calls of an unused one (SP-69).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import { writerRoutesSchema } from '../../../src/schemas/writer-routes.js';
import { ModelAnswerService } from '../../../src/writing-a-passage/model-answer.service.js';
import { ModelStepsState } from '../../../src/writing-a-passage/model-steps.state.js';
import {
  requireWriterModel,
  toWriterModels,
} from '../../../src/writing-a-passage/writer-model.rules.js';

const unitPrices = {
  inputMicrousdPerMillionTokens: '150000',
  outputMicrousdPerMillionTokens: '600000',
  cachedInputMicrousdPerMillionTokens: '75000',
};
const route = {
  providerId: 'openai',
  modelId: 'openai/gpt-4o-mini',
  endpoint: 'https://scripted.invalid/api/v1',
  supplier: 'openrouter',
  unitPrices,
  maxOutputTokensPerStep: 1000,
  capMicrousd: { opening: '1000', continuation: '500' },
};
const routes = writerRoutesSchema.parse({
  scripted: route,
  live: { ...route, maxInputTokensPerStep: 4000 },
});

const invoker = {
  prepareWire: () => Promise.reject(new Error('no model is called here')),
  invoke: () => Promise.reject(new Error('no model is called here')),
};

it('SP-202: an attempt reserves under the route of its mode and rates with that route’s prices, the cached one included', () => {
  const models = toWriterModels(routes, { scripted: invoker, live: invoker });
  for (const mode of ['scripted', 'live'] as const) {
    const model = requireWriterModel(models, mode);
    assert.deepEqual(model.route, {
      source: 'llm',
      provider: 'openrouter',
      item: 'openai/gpt-4o-mini',
      host: 'openai',
    });
    assert.deepEqual(model.prices, unitPrices);
    assert.equal(model.invoker, invoker);
  }
});

it('SP-202: a mode this Worker has no route for is refused', () => {
  const none = toWriterModels(routes, {});
  assert.throws(
    () => requireWriterModel(none, 'scripted'),
    /no scripted route/,
  );
});

const attempt = { attemptId: 'attempt-1', storyId: 'story-1' };
const accepted = {
  kind: 'accepted',
  resultText: 'The door opens.',
  digest: 'digest',
  callId: 'call-1',
} as const;

it('SP-181: the output of an attempt is offered to the sink under that attempt, and no sink changes nothing', async () => {
  const offered: [string, string][] = [];
  const { db } = scriptedDatabase();
  const steps = new ModelStepsState();
  const answers = new ModelAnswerService(db, (attemptId, text) => {
    offered.push([attemptId, text]);
  });
  await answers.receive(attempt, accepted, steps);
  assert.deepEqual(offered, [['attempt-1', 'The door opens.']]);
  await new ModelAnswerService(db, undefined).receive(attempt, accepted, steps);
  assert.equal(offered.length, 1);
  assert.equal(steps.failureReason, undefined);
});

it('SP-181: a failing sink changes nothing', async () => {
  let called = 0;
  const answers = new ModelAnswerService(scriptedDatabase().db, () => {
    called += 1;
    throw new Error('sink down');
  });
  await answers.receive(attempt, accepted, new ModelStepsState());
  assert.equal(called, 1);
});

it('SP-69 the tool calls of a failed answer are recorded as never run, under the step that proposed them', async () => {
  const { db, statements } = scriptedDatabase([
    {
      statement: 'from "story_tool_call"',
      values: ['attempt-1', 'step-3:call-1'],
    },
    {
      statement: 'insert into "story_tool_call"',
      values: [
        'story-1',
        'attempt-1',
        'step-3:call-1',
        'write_file',
        'not_invoked',
      ],
    },
  ]);
  const steps = new ModelStepsState();
  steps.startStep('turn-s3');
  await new ModelAnswerService(db, undefined).receive(
    attempt,
    {
      kind: 'failed',
      reason: 'cancelled',
      unusedCalls: [
        { toolCallId: 'call-1', toolName: 'write_file', input: { path: 'a' } },
      ],
    },
    steps,
  );
  assert.equal(steps.failureReason, 'cancelled');
  assert.equal(statements.length, 2);
});
