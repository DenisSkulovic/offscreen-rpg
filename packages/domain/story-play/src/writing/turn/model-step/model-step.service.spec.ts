// Specification: one paid model step: the route of the attempt's mode (SP-202), the preview (SP-181),
// the calls of an unused answer (SP-69), the permission it is sent under (SP-207) and the output
// limit it is funded with (SP-241). Attempts, Spending and the host are stubs.
import assert from 'node:assert/strict';
import { it } from 'vitest';
import type { StepObservation, StepRequest } from '@offscreen/agents/turn';
import { scriptedDatabase } from '@offscreen/db/testing';
import type { StepSource } from '@offscreen/model-execution';
import { quoteMicrousd } from '@offscreen/models/execution';
import { AttemptCancellation } from '../../../attempts/attempt-cancellation.state.js';
import type { FundedStepOptions } from '../../../spending/spending.service.js';
import type { RunningAttempt } from '../../../story/running-attempt.types.js';
import { ModelStepService, type AskingTurn } from './model-step.service.js';
import { ModelStepsState } from './model-steps.state.js';
import { toWriterModels } from './writer-model.rules.js';
import {
  route,
  routes,
  invoker,
  unitPrices,
} from '../../../../test/fixtures/writer-models.js';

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

type Answer = Parameters<NonNullable<StepSource['onResult']>>[0];

interface Case {
  readonly answer?: Answer;
  readonly fails?: Error;
  /** Text the model writes during the call. */
  readonly pieces?: readonly string[];
  /** Whether the host takes a preview piece. */
  readonly taken?: boolean;
}

/** A step whose funded call gives the case's answer to the turn. */
function stepOver(given: Case) {
  const offered: [string, number, string][] = [];
  const answered: unknown[] = [];
  const unrun: unknown[] = [];
  const funded: FundedStepOptions[] = [];
  let asked = 0;
  const admitted: unknown[] = [];
  const observed: StepObservation = { kind: 'cancelled', code: 'cancelled' };
  const service = new ModelStepService(
    {
      stopIfWithdrawn: () => {
        asked += 1;
        return Promise.resolve();
      },
      mayContinue: (_tx, running) => {
        admitted.push(running.attemptId);
        return Promise.resolve(false);
      },
    },
    {
      fundModelSteps: (_attempt, _invoker, options) => {
        funded.push(options);
        return async () => {
          if (given.fails !== undefined) {
            throw given.fails;
          }
          const port: object & {
            readonly preview?: ((text: string) => Promise<unknown>) | undefined;
          } = options;
          for (const piece of given.pieces ?? []) {
            answered.push(await port.preview?.(piece));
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
      openPreview: (id: string, step: number) => (text: string) => {
        offered.push([id, step, text]);
        return Promise.resolve(given.taken ?? true);
      },
    },
    {
      recordNotInvoked: (_attempt, calls) => {
        unrun.push(...calls);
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
    answered,
    unrun,
    funded,
    admitted,
    turn,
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

it('SP-181 SP-207: the call is funded under the attempt’s permission, and each piece the model writes is offered to the preview as it arrives', async () => {
  const made = stepOver({
    pieces: ['The door ', 'opens.'],
    answer: {
      kind: 'accepted',
      resultText: 'The door opens.',
      digest: 'digest',
      callId: 'call-1',
    },
  });
  await made.generate();
  assert.equal(made.asked(), 1);
  assert.deepEqual(made.offered, [
    ['attempt-1', 3, 'The door '],
    ['attempt-1', 3, 'opens.'],
  ]);
  assert.deepEqual(made.answered, [true, true]);
  assert.equal(made.steps.failureReason, undefined);
  assert.deepEqual(made.funded[0]?.traceAttributes, {
    'offscreen.story.id': 'story-1',
    'offscreen.story.attempt.id': 'attempt-1',
  });
});

it('SP-181 MEX-58 a piece the host does not take is answered as refused, which turns the preview off', async () => {
  const made = stepOver({ pieces: ['The door '], taken: false });
  await made.generate();
  assert.deepEqual(made.answered, [false]);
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

it('SP-241: the call is funded with the route’s output limit, the one its quote is priced at', async () => {
  const made = stepOver({});
  await made.generate();
  const [options] = made.funded;
  assert.ok(options);
  const { maxOutputTokensPerStep } = route;
  assert.equal(options.maxOutputTokens, maxOutputTokensPerStep);
  const priced = quoteMicrousd(unitPrices, {
    maxOutputTokens: maxOutputTokensPerStep,
  });
  const wire = { bytes: new Uint8Array(100), sha256: '', size: 100 };
  assert.equal(options.quote(wire), priced(wire));
});

it('a call that throws is kept and thrown again after the turn', async () => {
  const made = stepOver({ fails: new Error('lost') });
  await assert.rejects(made.generate(), /lost/);
  assert.throws(() => {
    made.steps.rethrowCrash();
  }, /lost/);
});

it('SP-64 SP-207 the call is sent only while the attempt may go on, and stops with its cancellation', async () => {
  const made = stepOver({});
  await made.generate();
  const [options] = made.funded;
  assert.ok(options);
  const { db } = scriptedDatabase();
  assert.equal(await db.transaction((tx) => options.admit(tx)), false);
  assert.deepEqual(made.admitted, ['attempt-1']);
  assert.equal(options.signal.aborted, false);
  made.turn.cancellation.stop();
  assert.equal(options.signal.aborted, true);
});
