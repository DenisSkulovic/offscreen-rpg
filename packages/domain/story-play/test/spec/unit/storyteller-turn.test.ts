// Specification: how a turn is conducted: when it stops, what its tool calls count for and how it ends
// (SP-46, SP-60, SP-64, SP-226). Agents' real turn runs over a scripted model and tools.
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { z } from 'zod';
import { bindLocalTool, composeAgent } from '@offscreen/agents/composition';
import type { StepObservation, ToolOutcome } from '@offscreen/agents/turn';
import type { AskingTurn } from '../../../src/writing-a-passage/model-step.service.js';
import { StorytellerTurnService } from '../../../src/writing-a-passage/storyteller-turn.service.js';
import { calculateTurnLimits } from '../../../src/writing-a-passage/turn-limits.rules.js';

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
  /** The check, from 1, at which the attempt may no longer go on. */
  readonly withdrawnAt?: number;
  readonly signal?: AbortSignal;
}

const OK: ToolOutcome = { kind: 'ok', output: {} };

async function takeTurn({
  steps = [['submit']],
  answers = [],
  maxSteps = 4,
  withdrawnAt,
  signal = new AbortController().signal,
}: Case) {
  const composed = composeAgent({
    tools: ['write_file', 'submit'].map((name) => ({
      binding: tool(name),
      version: '1.0.0',
    })),
    terminal: { tool: 'submit' },
    limits: { maxSteps, maxToolCalls: 100 },
  });
  assert.ok(composed.ok);
  const done: string[] = [];
  let checks = 0;
  let asked = 0;
  let answered = 0;
  const service = new StorytellerTurnService(
    {
      prepareTools: () =>
        Promise.resolve({
          invoke: (call) => {
            done.push(call.toolName);
            const answer = answers[answered] ?? OK;
            answered += 1;
            return Promise.resolve(answer);
          },
          names: new Set(['write_file', 'submit']),
          agent: composed.definition,
          toolsFor: (exposure) => composed.bindings.toolsFor(exposure),
          limits: calculateTurnLimits(
            { steps: maxSteps, toolCalls: 100, tokens: 10_000 },
            1_000_000,
          ),
        }),
      prepareBriefing: () => {
        done.push('briefing');
        return Promise.resolve({ instructions: 'Write.', userInput: 'Begin.' });
      },
    },
    {
      stopIfWithdrawn: (_attempt, cancellation) => {
        checks += 1;
        if (checks === withdrawnAt) {
          cancellation.stop();
        }
        return Promise.resolve();
      },
    },
    {
      generate: async (turn) => {
        const step = steps[asked];
        asked += 1;
        assert.ok(step !== undefined, 'the turn asked for one step too many');
        await Promise.resolve();
        return typeof step === 'function' ? step(turn) : callsOf(asked, step);
      },
    },
    () => new Date(0),
  );
  return { finished: await service.takeTurn(attempt, signal), done };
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
  assert.deepEqual(done, ['briefing', 'write_file', 'submit']);
});

it('SP-64 SP-131 an attempt withdrawn before its turn, or cancelled from outside, reads and sends nothing', async () => {
  const cancelled = { kind: 'failed', reason: 'cancelled' };
  for (const given of [{ withdrawnAt: 1 }, { signal: AbortSignal.abort() }]) {
    const { finished, done } = await takeTurn(given);
    assert.deepEqual(finished, cancelled);
    assert.deepEqual(done, []);
  }
});

it('SP-64 an attempt withdrawn during its turn ends it as cancelled', async () => {
  const { finished } = await takeTurn({
    steps: [['write_file'], ['submit']],
    withdrawnAt: 2,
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
  assert.deepEqual(done, ['briefing', 'submit']);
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
