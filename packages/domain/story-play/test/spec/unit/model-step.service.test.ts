// Specification: one paid model step: the route of the attempt's mode (SP-202), the preview (SP-181),
// the calls of an unused answer (SP-69) and the permission it is sent under (SP-207). Attempts,
// Spending and the host are stubs.
import assert from 'node:assert/strict';
import { it } from 'node:test';
import type { StepObservation, StepRequest } from '@offscreen/agents/turn';
import type { StepSource } from '@offscreen/model-execution';
import { AttemptCancellation } from '../../../src/attempts/attempt-cancellation.state.js';
import { writerRoutesSchema } from '../../../src/schemas/writer-routes.schema.js';
import type { FundedStepOptions } from '../../../src/spending/spending.service.js';
import type { RunningAttempt } from '../../../src/story/running-attempt.types.js';
import {
  ModelStepService,
  type AskingTurn,
} from '../../../src/writing/turn/model-step/model-step.service.js';
import { ModelStepsState } from '../../../src/writing/turn/model-step/model-steps.state.js';
import {
  requireWriterModel,
  toWriterModels,
} from '../../../src/writing/turn/model-step/writer-model.rules.js';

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

const attempt: RunningAttempt = {
  attemptId: 'attempt-1',
  storyId: 'story-1',
  stepId: 'step',
  kind: 'opening',
  mode: 'scripted',
  actorId: 'actor',
  operationId: 'operation',
  executionRef: 'run',
  startedAt: new Date(0),
  capMicrousd: 0,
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

type Answer = Parameters<NonNullable<StepSource['onResult']>>[0];

interface Case {
  readonly answer?: Answer;
  readonly fails?: Error;
}

/** A step whose funded call gives the case's answer to the turn. */
function stepOver(given: Case) {
  const offered: [string, string][] = [];
  const unrun: unknown[] = [];
  const funded: FundedStepOptions[] = [];
  let asked = 0;
  const observed: StepObservation = { kind: 'cancelled', code: 'cancelled' };
  const service = new ModelStepService(
    {
      stopIfWithdrawn: () => {
        asked += 1;
        return Promise.resolve();
      },
      mayContinue: () => Promise.resolve(true),
    },
    {
      fundModelSteps: (_attempt, _invoker, options) => {
        funded.push(options);
        return async () => {
          if (given.fails !== undefined) {
            throw given.fails;
          }
          if (given.answer !== undefined) {
            await options.onResult?.(given.answer);
          }
          return observed;
        };
      },
    },
    toWriterModels(routes, { scripted: invoker }),
    {
      offerPreview: (id, text) => {
        offered.push([id, text]);
        return Promise.resolve();
      },
    },
  );
  const steps = new ModelStepsState();
  const turn: AskingTurn = {
    attempt,
    cancellation: new AttemptCancellation(new AbortController().signal),
    steps,
    toolsFor: () => ({}),
    recordNotInvoked: (calls) => {
      unrun.push(...calls);
      return Promise.resolve();
    },
  };
  const request: StepRequest = {
    stepId: 'turn-s3',
    instructions: '',
    messages: [],
    exposure: [],
    finalOnly: false,
    terminal: { tool: 'submit' },
    remaining: { deadlineAt: 0, inputTokens: 0, outputTokens: 0 },
  };
  return {
    service,
    steps,
    offered,
    unrun,
    funded,
    asked: () => asked,
    generate: () => service.generate(turn, request),
  };
}

it('SP-202: a mode this Worker has no route for is refused', () => {
  const { service } = stepOver({});
  service.requireWriter('scripted');
  assert.throws(() => {
    service.requireWriter('live');
  }, /no live route/);
});

it('SP-181 SP-207: the call is funded under the attempt’s permission, and its output is offered to the preview', async () => {
  const made = stepOver({
    answer: {
      kind: 'accepted',
      resultText: 'The door opens.',
      digest: 'digest',
      callId: 'call-1',
    },
  });
  await made.generate();
  assert.equal(made.asked(), 1);
  assert.deepEqual(made.offered, [['attempt-1', 'The door opens.']]);
  assert.equal(made.steps.failureReason, undefined);
  assert.deepEqual(made.funded[0]?.traceAttributes, {
    'offscreen.story.id': 'story-1',
    'offscreen.story.attempt.id': 'attempt-1',
  });
});

it('SP-69 the tool calls of a failed answer are recorded as never run, under the step that proposed them', async () => {
  const made = stepOver({
    answer: {
      kind: 'failed',
      reason: 'cancelled',
      unusedCalls: [
        { toolCallId: 'call-1', toolName: 'write_file', input: { path: 'a' } },
      ],
    },
  });
  await made.generate();
  assert.equal(made.steps.failureReason, 'cancelled');
  assert.deepEqual(made.unrun, [
    { effectKey: 'step-3:call-1', tool: 'write_file', input: { path: 'a' } },
  ]);
});

it('a call that throws is kept and thrown again after the turn', async () => {
  const made = stepOver({ fails: new Error('lost') });
  await assert.rejects(made.generate(), /lost/);
  assert.throws(() => {
    made.steps.rethrowCrash();
  }, /lost/);
});
