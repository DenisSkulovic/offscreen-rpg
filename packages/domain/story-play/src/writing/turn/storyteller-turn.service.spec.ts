// Specification: how a turn is conducted: when it stops, what its tool calls count for and how it ends
// (SP-46, SP-60, SP-64, SP-202, SP-226). Agents' real turn runs over a scripted model and tools.
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { z } from 'zod';
import { bindLocalTool } from '@offscreen/agents/composition';
import {
  createTurnService,
  type StepObservation,
  type ToolOutcome,
} from '@offscreen/agents/turn';
import { AttemptCancellation } from '../../attempts/attempt-cancellation.state.js';
import type { AskingTurn } from './model-step/model-step.service.js';
import { StorytellerTurnService } from './storyteller-turn.service.js';
import type { BoundTools } from './tool-calls/tool-call.service.js';

const attempt = {
  attemptId: 'attempt',
  storyId: 'story',
  stepId: 'step',
  kind: 'opening',
  mode: 'scripted',
  actorId: 'actor',
  operationId: 'operation',
  executionRef: 'run-1',
  startedAt: new Date(0),
  capMicrousd: 1,
} as const;

/** One step of the scripted model: the tools it calls, or what the call itself does. */
type Step = readonly string[] | ((turn: AskingTurn) => StepObservation);

const callsOf = (step: number, tools: readonly string[]): StepObservation => {
  const calls = tools.map((toolName, index) => ({
    toolCallId: `call-${String(step)}-${String(index)}`,
    toolName,
    input: {},
  }));
  return {
    kind: 'proposals',
    calls,
    usage: { inputTokens: 10, outputTokens: 10 },
    responseMessages: [
      {
        role: 'assistant',
        content: calls.map((call) => ({ type: 'tool-call', ...call })),
      },
    ],
  };
};

const tool = (name: string) =>
  bindLocalTool(
    {
      name,
      description: name,
      kind: 'write',
      inputSchema: z.strictObject({}),
      outputSchema: z.strictObject({}),
    },
    () => Promise.reject(new Error('the turn calls the prepared port')),
  );

interface Case {
  readonly steps?: readonly Step[];
  readonly answers?: readonly ToolOutcome[];
  readonly maxSteps?: number;
  readonly startedAt?: number;
  readonly now?: number;
  /** The tool call, from 1, that finds the attempt may no longer go on. */
  readonly withdrawnAt?: number;
}

const OK: ToolOutcome = { kind: 'ok', output: {} };

async function takeTurn({
  steps = [['submit']],
  answers = [],
  maxSteps = 4,
  startedAt = 0,
  now = 0,
  withdrawnAt,
}: Case) {
  const done: string[] = [];
  const given: string[][] = [];
  let checks = 0;
  let asked = 0;
  let answered = 0;
  const bindings = ['write_file', 'submit'].map(tool);
  const bound = {
    bindings,
    names: new Set(['write_file', 'submit']),
    invoke: (
      call: { readonly toolName: string },
      { cancellation, filesRead }: Parameters<BoundTools['invoke']>[1],
    ) => {
      checks += 1;
      if (checks === withdrawnAt) {
        cancellation.stop();
      }
      done.push(call.toolName);
      given.push(filesRead.map(({ path }) => path));
      const answer = answers[answered] ?? OK;
      answered += 1;
      const read = {
        path: `${String(answered)}.md`,
        readAt: '',
        modifiedAtRead: '',
      };
      return Promise.resolve({
        outcome: answer,
        filesRead: [...filesRead, read],
      });
    },
  };
  const service = new StorytellerTurnService(
    {
      bind: () => Promise.resolve(bound),
    },
    {
      requireWriter: (mode) => {
        done.push(`writer ${mode}`);
      },
      generate: async (turn) => {
        const step = steps[asked];
        asked += 1;
        assert.ok(step !== undefined, 'the turn asked for one step too many');
        await Promise.resolve();
        return typeof step === 'function' ? step(turn) : callsOf(asked, step);
      },
    },
    (ports) => createTurnService({ ...ports, now: () => now }),
  );
  const cancellation = new AttemptCancellation(new AbortController().signal);
  const finished = await service.takeTurn(
    { ...attempt, startedAt: new Date(startedAt) },
    bound,
    {
      instructions: 'Write.',
      userInput: 'Begin.',
      limits: {
        cap: '1',
        steps: maxSteps,
        toolCalls: 100,
        tokens: 10_000,
        deadlineMs: 1_000_000,
      },
    },
    cancellation,
  );
  return { finished, done, given, service, cancellation };
}

it('SP-60 a turn whose submission is accepted is sealed, with its calls counted', async () => {
  const { finished, done } = await takeTurn({
    steps: [['write_file'], ['submit']],
  });
  assert.deepEqual(finished, {
    kind: 'sealed',
    turnCode: 'ok',
    tally: { toolCalls: 2, refusedCalls: 0 },
  });
  assert.deepEqual(done, ['write_file', 'submit']);
});

it('SP-54 the files read go into each tool call and come back from it', async () => {
  const { given } = await takeTurn({ steps: [['write_file'], ['submit']] });
  assert.deepEqual(given, [[], ['1.md']]);
});

it('SP-64 an attempt withdrawn during its turn ends it as cancelled', async () => {
  const { finished } = await takeTurn({
    steps: [['write_file'], ['submit']],
    withdrawnAt: 1,
  });
  assert.ok(finished.kind === 'failed');
  assert.equal(finished.reason, 'cancelled');
});

it('SP-46 work that ran out is an invalid proposal only when its last call was a refused submission', async () => {
  const refusal: ToolOutcome = {
    kind: 'recoverable',
    code: 'invalid-proposal',
  };
  const refused = await takeTurn({
    steps: [['submit'], ['submit'], ['submit']],
    answers: [refusal, refusal, refusal],
    maxSteps: 3,
  });
  assert.ok(refused.finished.kind === 'failed');
  assert.equal(refused.finished.reason, 'invalid_proposal');
  assert.deepEqual(refused.finished.tally, { toolCalls: 3, refusedCalls: 3 });

  const worked = await takeTurn({
    steps: [['submit'], ['write_file'], ['write_file']],
    answers: [refusal],
    maxSteps: 4,
  });
  assert.ok(worked.finished.kind === 'failed');
  assert.equal(worked.finished.reason, 'work_limit');
});

it('SP-226 calls Agents refuses before they run are counted as refused, and none of them runs', async () => {
  const { finished, done } = await takeTurn({
    steps: [['submit', 'submit'], ['submit']],
  });
  assert.ok(finished.kind === 'sealed');
  assert.deepEqual(finished.tally, { toolCalls: 3, refusedCalls: 2 });
  assert.deepEqual(done, ['submit']);
});

it('SP-46 a failed model call says why the turn failed', async () => {
  const { finished } = await takeTurn({
    steps: [
      ({ steps }) => {
        steps.recordFailure('paused');
        return { kind: 'failed', code: 'paused' };
      },
    ],
  });
  assert.ok(finished.kind === 'failed');
  assert.equal(finished.reason, 'paused');
});

it('SP-50 what a model call threw is thrown again after the turn, for recovery to decide', async () => {
  const lost = new Error('the database is gone');
  await assert.rejects(
    takeTurn({
      steps: [
        ({ steps }) => {
          steps.recordCrash(lost);
          throw lost;
        },
      ],
    }),
    (error) => error === lost,
  );
});

it('SP-202 SP-54 the turn’s writer and tools are those of the attempt', async () => {
  const { service, done, cancellation } = await takeTurn({});
  service.requireWriter('scripted');
  assert.deepEqual(done.at(-1), 'writer scripted');
  const bound = await service.bindTools(
    attempt,
    {
      own: { collectionId: 'library', edition: 0 },
      references: [],
      skillVersionIds: [],
      nextPolicy: { steps: 1, toolCalls: 1, tokens: 1 },
    },
    cancellation,
  );
  assert.deepEqual([...bound.names], ['write_file', 'submit']);
});

it('SP-197 the turn stops at the deadline counted from the attempt’s start', async () => {
  // Past the policy's duration on the clock, and still within it for this attempt.
  const within = await takeTurn({ startedAt: 5_000_000, now: 5_000_001 });
  assert.equal(within.finished.kind, 'sealed');
  const past = await takeTurn({ startedAt: 5_000_000, now: 6_000_000 });
  assert.ok(past.finished.kind === 'failed');
  assert.equal(past.finished.reason, 'deadline');
});

it.todo(
  'SP-243 an answer taken in time is not refused when the turn goes on later',
);
it.todo(
  'SP-246 a step that ends with an error ends the turn with that error and records no failure',
);
it.todo('SP-247 a cancelled execution ends the turn without recording an end');

it.todo('SP-256 the counts of a turn cover every Worker that ran it');
