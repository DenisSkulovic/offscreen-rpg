// Specification: one paid model step: the route of the attempt's mode (SP-202), the preview (SP-181),
// the calls of an unused answer (SP-69), the permission it is sent under (SP-207) and the output
// limit it is funded with (SP-241), and what it answers the turn (SP-46, SP-64). Attempts, Spending, the
// host and the tools are stubs.
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { z } from 'zod';
import { bindLocalTool } from '@offscreen/agents/composition';
import type { StepObservation, StepRequest } from '@offscreen/agents/turn';
import { scriptedDatabase } from '@offscreen/db/testing';
import type { StepSource } from '@offscreen/model-execution';
import type { FundedStepOptions } from '../../../spending/spending.service.js';
import type { RunningAttempt } from '../../../story/running-attempt.types.js';
import { ModelStepService, type ModelStepInput } from './model-step.service.js';
import type { Mode } from '../../../story/story-play.types.js';
import {
  invoker,
  models,
  routes,
} from '../../../../test/fixtures/writer-models.js';

const attempt: RunningAttempt = {
  attemptId: 'attempt-1',
  storyId: 'story-1',
  stepId: 'step',
  base: 0,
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
  /** The attempt's mode; scripted by default. */
  readonly mode?: Mode;
  /** The modes this Worker writes in; the scripted one by default. */
  readonly modes?: readonly Mode[];
  /** What the turn is given of the call; a cancellation by default. */
  readonly observed?: StepObservation;
  readonly fails?: Error;
  /** Text the model writes during the call. */
  readonly pieces?: readonly string[];
  /** The name the turn gives the step; its third by default. */
  readonly stepId?: string;
  /** Whether the host takes a preview piece. */
  readonly taken?: boolean;
  /** The permission asked before the call finds the attempt withdrawn. */
  readonly withdrawn?: boolean;
  /** The run is stopped from outside while the model is called, with this reason. */
  readonly stoppedBy?: Error;
  /** The tools the step offers; a final step offers `submit` alone. */
  readonly exposure?: readonly string[];
}

const writeFile = bindLocalTool(
  {
    name: 'write_file',
    description: 'Writes.',
    kind: 'write',
    inputSchema: z.strictObject({}),
    outputSchema: z.strictObject({}),
  },
  () => Promise.reject(new Error('a model step runs no tool')),
);

/** A step whose funded call gives the case's answer to the turn. */
function stepOver(given: Case) {
  const offered: [string, number, string][] = [];
  const answered: unknown[] = [];
  const unrun: unknown[] = [];
  const funded: FundedStepOptions[] = [];
  const invoked: unknown[] = [];
  let asked = 0;
  const admitted: unknown[] = [];
  const described: unknown[] = [];
  const read: unknown[] = [];
  const observed: StepObservation = given.observed ?? {
    kind: 'cancelled',
    code: 'cancelled',
  };
  const outer = new AbortController();
  const service = new ModelStepService(
    {
      readOwned: (execution, mode) => {
        read.push([execution, mode]);
        return Promise.resolve({ ...attempt, mode });
      },
      stopIfWithdrawn: (_attempt, cancellation) => {
        asked += 1;
        if (given.withdrawn === true) {
          cancellation.stop();
        }
        return Promise.resolve();
      },
      mayContinue: (_tx, running) => {
        admitted.push(running.attemptId);
        return Promise.resolve(false);
      },
    },
    {
      fundModelSteps: (_attempt, steps, options) => {
        invoked.push(steps);
        funded.push(options);
        return async () => {
          if (given.stoppedBy !== undefined) {
            outer.abort(given.stoppedBy);
          }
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
    Object.fromEntries(
      (given.modes ?? ['scripted']).map((mode) => [mode, models[mode]]),
    ),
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
      bind: (toolScope) => {
        described.push([
          toolScope.attempt.attemptId,
          toolScope.skillVersionIds,
        ]);
        return Promise.resolve([writeFile]);
      },
    },
  );
  const execution = {
    attemptId: attempt.attemptId,
    executionRef: attempt.executionRef,
  };
  const scoped = {
    ...execution,
    scope: {
      own: { collectionId: 'library', edition: 0 },
      references: [],
      skillVersionIds: ['skill-1'],
      nextPolicy: { steps: 1, toolCalls: 1, tokens: 1 },
      mode: given.mode ?? 'scripted',
    },
  };
  const request: StepRequest = {
    stepId: given.stepId ?? 'turn-s3',
    instructions: '',
    messages: [],
    exposure: given.exposure ?? ['write_file'],
    finalOnly: false,
    terminal: { tool: 'submit' },
    remaining: { deadlineAt: 0, inputTokens: 0, outputTokens: 0 },
  };
  const input: ModelStepInput = {
    ...scoped,
    instructionIds: { fixed: 'fixed-1' },
    request,
  };
  return {
    service,
    input,
    execution,
    read,
    outer,
    described,
    offered,
    answered,
    unrun,
    funded,
    invoked,
    admitted,
    asked: () => asked,
    generate: () => service.generate(input, outer.signal),
  };
}

it('SP-202: a mode this Worker has no route for is refused', () => {
  const { service } = stepOver({});
  service.requireWriter('scripted');
  assert.throws(() => {
    service.requireWriter('live');
  }, /no live route/);
});

it('SP-332: the turn is given the accepted answer with the tokens the provider reported', async () => {
  const observed: StepObservation = {
    kind: 'answer',
    text: 'The door opens.',
    responseMessages: [],
    usage: { inputTokens: 1200, outputTokens: 34 },
  };
  const { observation } = await stepOver({ observed }).generate();
  assert.deepEqual(observation, observed);
});

it('SP-181 SP-207: the call is funded under the attempt’s permission, and each piece the model writes is offered to the preview as it arrives', async () => {
  const made = stepOver({
    pieces: ['The door ', 'opens.'],
    answer: {
      kind: 'accepted',
      resultText: 'The door opens.',
    },
  });
  const answer = await made.generate();
  assert.equal(made.asked(), 1);
  assert.deepEqual(answer, {
    observation: { kind: 'cancelled', code: 'cancelled' },
    withdrawn: false,
  });
  assert.deepEqual(made.offered, [
    ['attempt-1', 3, 'The door '],
    ['attempt-1', 3, 'opens.'],
  ]);
  assert.deepEqual(made.answered, [true, true]);
  assert.deepEqual(made.funded[0]?.traceAttributes, {
    'offscreen.story.id': 'story-1',
    'offscreen.story.attempt.id': 'attempt-1',
  });
});

it('SP-475 the call is funded with the identities of the instructions that the attempt began with', async () => {
  const made = stepOver({});
  await made.generate();
  assert.deepEqual(made.funded[0]?.instructionIds, { fixed: 'fixed-1' });
});

it('SP-331 MEX-58 a piece the host does not take is answered as refused, which turns the preview off', async () => {
  const made = stepOver({ pieces: ['The door '], taken: false });
  await made.generate();
  assert.deepEqual(made.answered, [false]);
});

it('SP-69 SP-250 the tool calls of a failed answer are recorded as never run, each under its step and place', async () => {
  const made = stepOver({
    answer: {
      kind: 'failed',
      reason: 'cancelled',
      unusedCalls: [
        { toolCallId: 'call-1', toolName: 'write_file', input: { path: 'a' } },
        { toolCallId: 'call-1', toolName: 'made_up', input: {} },
      ],
    },
  });
  const answer = await made.generate();
  assert.equal(answer.failure, 'cancelled');
  assert.deepEqual(made.unrun, [
    { effectKey: 'turn-s3:c0', tool: 'write_file', input: { path: 'a' } },
    { effectKey: 'turn-s3:c1', tool: 'unknown', input: {} },
  ]);
});

it('SP-250 a discarded call of a tool of the turn keeps its name, also from a final step that did not offer it', async () => {
  const made = stepOver({
    exposure: ['submit'],
    answer: {
      kind: 'failed',
      reason: 'cancelled',
      unusedCalls: [
        { toolCallId: 'call-1', toolName: 'write_file', input: {} },
      ],
    },
  });
  await made.generate();
  assert.deepEqual(made.unrun, [
    { effectKey: 'turn-s3:c0', tool: 'write_file', input: {} },
  ]);
});

it('SP-181 SP-69 a step is numbered by all the digits that end its name', async () => {
  const made = stepOver({
    stepId: 'turns-of-s2:s12',
    pieces: ['The door '],
    answer: {
      kind: 'failed',
      reason: 'cancelled',
      unusedCalls: [
        { toolCallId: 'call-1', toolName: 'write_file', input: { path: 'a' } },
      ],
    },
  });
  await made.generate();
  assert.deepEqual(made.offered, [['attempt-1', 12, 'The door ']]);
  assert.deepEqual(made.unrun, [
    {
      effectKey: 'turns-of-s2:s12:c0',
      tool: 'write_file',
      input: { path: 'a' },
    },
  ]);
});

it('SP-202 SP-241 the call is funded with the route, the prices, the output limit and the quote of the model of the attempt’s mode', async () => {
  for (const mode of ['scripted', 'live'] as const) {
    const made = stepOver({ mode, modes: ['scripted', 'live'] });
    await made.generate();
    const [options] = made.funded;
    assert.ok(options);
    const model = models[mode];
    assert.deepEqual(made.invoked, [invoker]);
    assert.deepEqual(options.route, model.route);
    assert.equal(options.route.provider, routes[mode]?.supplier);
    assert.equal(options.route.host, routes[mode]?.providerId);
    assert.deepEqual(options.prices, routes[mode]?.unitPrices);
    assert.equal(options.maxOutputTokens, routes[mode]?.maxOutputTokensPerStep);
    assert.equal(options.quote, model.quote);
  }
});

it('SP-64 a step that finds the attempt withdrawn answers so', async () => {
  const made = stepOver({ withdrawn: true });
  assert.equal((await made.generate()).withdrawn, true);
});

it('SP-64 a step that finds the attempt withdrawn makes no model call', async () => {
  const made = stepOver({ withdrawn: true });
  assert.deepEqual(await made.generate(), {
    observation: { kind: 'cancelled', code: 'cancelled' },
    withdrawn: true,
  });
  assert.equal(made.funded.length, 0);
});

it('SP-301 a step stopped from outside answers nothing and ends with the reason it was stopped with', async () => {
  const reason = new Error('the Worker shuts down');
  const made = stepOver({ stoppedBy: reason });
  await assert.rejects(made.generate(), (error) => error === reason);
});

it('SP-301 a withdrawn attempt is answered as withdrawn, also when its run is stopped from outside', async () => {
  const made = stepOver({ withdrawn: true, stoppedBy: new Error('stopping') });
  assert.equal((await made.generate()).withdrawn, true);
});

it('SP-54 the call offers the tools of the attempt’s scope, those of the step alone, and no other name', async () => {
  const made = stepOver({});
  await made.generate();
  assert.deepEqual(made.described, [['attempt-1', ['skill-1']]]);
  const [options] = made.funded;
  assert.ok(options);
  assert.deepEqual(Object.keys(options.toolsFor(['write_file'])), [
    'write_file',
  ]);
  assert.equal(
    options.toolsFor(['write_file']).write_file,
    writeFile.definition,
  );
  assert.throws(() => options.toolsFor(['made_up']), /made_up/);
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
  made.outer.abort();
  assert.equal(options.signal.aborted, true);
});

it('SP-64 SP-207 each step reads its attempt and asks its permission again, whatever its input carries', async () => {
  const made = stepOver({});
  await made.generate();
  await made.generate();
  const asked = [made.execution, 'scripted'];
  assert.deepEqual(made.read, [asked, asked]);
  assert.equal(made.asked(), 2);
});

/** The value as it arrives over JSON, which must be the value that was sent. */
function overJson<Value>(value: Value): Value {
  const arrived: unknown = JSON.parse(JSON.stringify(value));
  assert.deepEqual(arrived, value);
  return arrived;
}

it('SP-242 a model step and its answer go through JSON and come back equal', async () => {
  const made = stepOver({ answer: { kind: 'failed', reason: 'cancelled' } });
  overJson(made.input);
  overJson(await made.generate());
});
