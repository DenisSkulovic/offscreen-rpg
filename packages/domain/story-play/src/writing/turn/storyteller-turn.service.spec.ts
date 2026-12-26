// Specification: how a turn is conducted over the steps it is given: when it stops, what its tool
// calls count for and how it ends (SP-46, SP-50, SP-60, SP-64, SP-226, SP-245, SP-255). Agents' real
// turn runs over a scripted model and tools.
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { z } from 'zod';
import { bindLocalTool, composeAgent } from '@offscreen/agents/composition';
import {
  createTurnService,
  type StepObservation,
  type StepRequest,
  type ToolOutcome,
} from '@offscreen/agents/turn';
import { StorytellerTurnService } from './storyteller-turn.service.js';
import { calculateTurnLimits } from './turn.rules.js';
import type { ModelStepAnswer, PreparedTurn } from './turn.types.js';

/** One step of the scripted model: the tools it calls, or what the step itself answers or throws. */
type Step = readonly string[] | (() => ModelStepAnswer);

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
    () => Promise.reject(new Error('the turn calls the given step')),
  );

function preparedTurn(maxSteps: number, deadlineAt: number): PreparedTurn {
  const composed = composeAgent({
    tools: ['write_file', 'submit'].map((name) => ({
      binding: tool(name),
      version: '1',
    })),
    terminal: { tool: 'submit' },
    limits: { maxSteps, maxToolCalls: 100 },
  });
  assert.ok(composed.ok);
  return {
    definition: { ...composed.definition, instructions: 'Write.' },
    turn: {
      turnId: 'attempt',
      userInput: 'Begin.',
      limits: calculateTurnLimits(
        { steps: maxSteps, toolCalls: 100, tokens: 10_000 },
        deadlineAt,
      ),
    },
  };
}

interface Case {
  readonly steps?: readonly Step[];
  readonly answers?: readonly (ToolOutcome | Error)[];
  readonly maxSteps?: number;
  readonly deadlineAt?: number;
  readonly now?: number;
  /** The tool call, from 1, whose answer says the attempt was withdrawn. */
  readonly withdrawnAt?: number;
  /** Cancelled from outside once this many tools ran. */
  readonly cancelledAfter?: number;
}

const OK: ToolOutcome = { kind: 'ok', output: {} };

function turnOver({
  steps = [['submit']],
  answers = [],
  maxSteps = 4,
  deadlineAt = 1_000_000,
  now = 0,
  withdrawnAt,
  cancelledAfter,
}: Case) {
  const done: string[] = [];
  const given: string[][] = [];
  const requests: StepRequest[] = [];
  let answered = 0;
  const service = new StorytellerTurnService(
    (ports) => createTurnService(ports),
    () => now,
  );
  const conduct = () =>
    service.conduct(preparedTurn(maxSteps, deadlineAt), {
      generate: async (request) => {
        const step = steps[requests.length];
        requests.push(request);
        assert.ok(step !== undefined, 'the turn asked for one step too many');
        await Promise.resolve();
        return typeof step === 'function'
          ? step()
          : {
              observation: callsOf(requests.length, step),
              withdrawn: false,
            };
      },
      invokeTool: async (call, filesRead) => {
        done.push(call.toolName);
        given.push(filesRead.map(({ path }) => path));
        const outcome = answers[answered] ?? OK;
        answered += 1;
        await Promise.resolve();
        if (outcome instanceof Error) {
          throw outcome;
        }
        const read = {
          path: `${String(answered)}.md`,
          readAt: '',
          modifiedAtRead: '',
        };
        return {
          outcome,
          filesRead: [...filesRead, read],
          withdrawn: answered === withdrawnAt,
        };
      },
      isCancelled: () =>
        cancelledAfter !== undefined && answered >= cancelledAfter,
    });
  return { conduct, done, given, requests };
}

const conducted = async (given: Case) => {
  const made = turnOver(given);
  return { ...made, finished: await made.conduct() };
};

it('SP-60 a turn whose submission is accepted is sealed, with its calls counted', async () => {
  const { finished, done } = await conducted({
    steps: [['write_file'], ['submit']],
  });
  assert.deepEqual(finished, {
    kind: 'sealed',
    turnCode: 'ok',
    tally: { toolCalls: 2, refusedCalls: 0 },
    refused: [],
    unrun: [],
  });
  assert.deepEqual(done, ['write_file', 'submit']);
});

it('SP-54 the files read go into each tool call and come back from it', async () => {
  const { given } = await conducted({ steps: [['write_file'], ['submit']] });
  assert.deepEqual(given, [[], ['1.md']]);
});

it('SP-245 every model call is given the instructions and the first message that were prepared', async () => {
  const { requests } = await conducted({
    steps: [['write_file'], ['submit']],
  });
  assert.deepEqual(
    requests.map((r) => [r.instructions, r.messages[0]]),
    [
      ['Write.', { role: 'user', content: 'Begin.' }],
      ['Write.', { role: 'user', content: 'Begin.' }],
    ],
  );
});

it('SP-64 a step that answers that the attempt was withdrawn ends the turn as cancelled', async () => {
  const { finished, requests } = await conducted({
    steps: [['write_file'], ['submit']],
    withdrawnAt: 1,
  });
  assert.ok(finished.kind === 'failed');
  assert.equal(finished.reason, 'cancelled');
  assert.equal(requests.length, 1);
});

it('SP-247 a turn cancelled from outside between two steps asks for nothing more', async () => {
  const { finished, requests } = await conducted({
    steps: [['write_file'], ['submit']],
    cancelledAfter: 1,
  });
  assert.ok(finished.kind === 'failed');
  assert.equal(finished.reason, 'cancelled');
  assert.equal(requests.length, 1);
});

it('SP-275 work that ran out is an invalid proposal only when its last call was a refused submission', async () => {
  const refusal: ToolOutcome = {
    kind: 'recoverable',
    code: 'invalid-proposal',
  };
  const refused = await conducted({
    steps: [['submit'], ['submit'], ['submit']],
    answers: [refusal, refusal, refusal],
    maxSteps: 3,
  });
  assert.ok(refused.finished.kind === 'failed');
  assert.equal(refused.finished.reason, 'invalid_proposal');
  assert.deepEqual(refused.finished.tally, { toolCalls: 3, refusedCalls: 3 });

  const worked = await conducted({
    steps: [['submit'], ['write_file'], ['write_file']],
    answers: [refusal],
    maxSteps: 4,
  });
  assert.ok(worked.finished.kind === 'failed');
  assert.equal(worked.finished.reason, 'work_limit');
});

it('SP-226 SP-255 calls Agents refuses are counted and answered with the time of each, and none of them runs', async () => {
  const { finished, done } = await conducted({
    steps: [['submit', 'submit'], ['submit']],
    now: 123,
  });
  assert.ok(finished.kind === 'sealed');
  assert.deepEqual(finished.tally, { toolCalls: 3, refusedCalls: 2 });
  const refusal = { tool: 'submit', code: 'several-submissions', atMs: 123 };
  assert.deepEqual(finished.refused, [
    { ordinal: 0, ...refusal },
    { ordinal: 1, ...refusal },
  ]);
  assert.deepEqual(done, ['submit']);
});

it('SP-226 a refused call of a name that is no tool of the turn is called unknown', async () => {
  // Agents refuses such a batch whole today, so a stand-in turn tells of the refusal.
  const service = new StorytellerTurnService(
    (ports) => ({
      takeTurn: async (definition, turn) => {
        ports.callRefused?.({
          ordinal: 0,
          toolName: 'made_up',
          code: 'tool-limit',
        });
        return await createTurnService(ports).takeTurn(definition, turn);
      },
    }),
    () => 0,
  );
  const finished = await service.conduct(preparedTurn(1, 1_000_000), {
    generate: () =>
      Promise.resolve({
        observation: callsOf(1, ['submit']),
        withdrawn: false,
      }),
    invokeTool: () =>
      Promise.resolve({ outcome: OK, filesRead: [], withdrawn: false }),
    isCancelled: () => false,
  });
  assert.equal(finished.refused[0]?.tool, 'unknown');
});

it('SP-250 every call that never ran is answered with the turn, under its step and place, and a name that is no tool is called unknown', async () => {
  const batch = Array.from({ length: 17 }, () => 'write_file');
  const over = await conducted({ steps: [batch, ['submit']] });
  assert.deepEqual(
    over.finished.unrun,
    batch.map((name, place) => ({
      effectKey: `attempt:s1:c${String(place)}`,
      tool: name,
      input: {},
    })),
  );
  const unoffered = await conducted({ steps: [['made_up']] });
  assert.deepEqual(unoffered.finished.unrun, [
    { effectKey: 'attempt:s1:c0', tool: 'unknown', input: {} },
  ]);
});

it('SP-46 a failed model call says why the turn failed', async () => {
  const { finished } = await conducted({
    steps: [
      () => ({
        observation: { kind: 'failed', code: 'paused' },
        failure: 'paused',
        withdrawn: false,
      }),
    ],
  });
  assert.ok(finished.kind === 'failed');
  assert.equal(finished.reason, 'paused');
});

it('SP-50 what a model step or a tool call threw is thrown again after the turn, which asks for nothing more', async () => {
  const lost = new Error('the database is gone');
  const model = turnOver({
    steps: [
      () => {
        throw lost;
      },
    ],
  });
  await assert.rejects(model.conduct(), (error) => error === lost);
  const tools = turnOver({
    steps: [['write_file', 'write_file'], ['submit']],
    answers: [lost],
  });
  await assert.rejects(tools.conduct(), (error) => error === lost);
  assert.deepEqual(tools.done, ['write_file']);
  assert.equal(tools.requests.length, 1);
});

it('SP-197 the turn stops at the deadline it was prepared with', async () => {
  const within = await conducted({ deadlineAt: 6_000_000, now: 5_000_001 });
  assert.equal(within.finished.kind, 'sealed');
  const past = await conducted({ deadlineAt: 6_000_000, now: 6_000_000 });
  assert.ok(past.finished.kind === 'failed');
  assert.equal(past.finished.reason, 'deadline');
});

// SP-243, SP-246, SP-247 and SP-227 are proved where the turn runs in its Workflow, in
// test/integration/durable/turn-steps.integration.ts.
