// Specification: a funded agent turn with no story (MEX-21, and the demonstration of MEX-04).
// Agents' `runTurn` runs over `generateStep`, a local echo tool, the scripted provider and a scripted
// Usage operation. This file imports no Stories or Story Play package.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { jsonSchema, tool } from 'ai';
import { runTurn, type TurnDefinition } from '@offscreen/agents/turn';
import { generateStep } from '../../src/index.js';
import { deps, newScope, wrapped } from '../fixtures/call.js';
import { funded } from '../fixtures/funded.js';
import { provision, type Fixture } from '../fixtures/postgres.js';
import { scripted } from '../fixtures/scripted.js';

let fx: Fixture;
before(async () => {
  fx = await provision();
});
after(async () => {
  await fx.cleanup();
});

const DEFINITION: TurnDefinition = {
  tools: [
    {
      name: 'echo_text',
      version: '1.0.0',
      kind: 'read',
      digest: 'a'.repeat(64),
      bytes: 100,
    },
  ],
  terminal: 'text',
  limits: { maxSteps: 4, maxToolCalls: 4 },
  instructions: 'Echo the text, then say you are done.',
};

const limits = () => ({
  deadlineAt: Date.now() + 60_000,
  maxSteps: 4,
  maxToolAttempts: 4,
  maxCallsPerStep: 2,
  maxToolInputBytes: 1024,
  maxToolResultBytes: 4096,
  maxCumulativeToolResultBytes: 8192,
  maxCumulativeInputTokens: 32_768,
  maxCumulativeOutputTokens: 1024,
  finalOutputTokens: 128,
  finalTimeReserveMs: 1000,
});

describe('a funded agent turn without a story', () => {
  it('MEX-21 a turn of two funded steps commits its answer with one reservation, authorization and settlement per step, and its replay sends and charges nothing more', async () => {
    const f = await funded(fx);
    const scope = newScope();
    const provider = await scripted([
      { kind: 'tools', calls: [{ name: 'echo_text', input: { text: 'hi' } }] },
      { kind: 'answer', text: 'Echoed: hi' },
    ]);
    const echoed: unknown[] = [];
    const step = generateStep(deps(fx, provider.invoker), {
      operationId: f.operationId,
      execution: f.execution,
      scope,
      admit: () => Promise.resolve(true),
      route: {
        source: 'llm',
        provider: 'openrouter',
        item: 'model-a',
        host: 'host-a',
      },
      quote: () => 1_000n,
      toolsFor: () => ({
        echo_text: tool({
          description: 'Echoes its text.',
          inputSchema: jsonSchema({
            type: 'object',
            properties: { text: { type: 'string' } },
            required: ['text'],
          }),
        }),
      }),
      signal: new AbortController().signal,
    });
    const ports = {
      generateStep: step,
      invokeTool: (call: { input: unknown }) => {
        echoed.push(call.input);
        return Promise.resolve({
          kind: 'ok' as const,
          output: { echoed: true },
        });
      },
      now: () => Date.now(),
      isCancelled: () => false,
    };
    const task = {
      turnId: 'turn-1',
      mission: 'Echo.',
      userInput: 'hi',
      limits: limits(),
    };

    const first = await runTurn(DEFINITION, task, ports);
    assert.equal(first.code, 'ok');
    assert.equal(first.answer, 'Echoed: hi');
    assert.equal(provider.sends(), 2);
    assert.equal(echoed.length, 1);
    const attempts = await fx.sql(
      `select state, authorized_at is not null as authorized from usage_attempt where operation_id = $1`,
      [f.operationId],
    );
    assert.deepEqual(
      attempts.map((a) => [a.state, a.authorized]),
      [
        ['settled', true],
        ['settled', true],
      ],
    );
    const charged = await fx.sql(
      `select count(*)::int as n from usage_settlement s join usage_attempt a on a.id = s.attempt_id
        where a.operation_id = $1 and s.kind = 'charged'`,
      [f.operationId],
    );
    assert.equal(charged[0]?.n, 2);

    const replay = await runTurn(DEFINITION, task, ports);
    assert.equal(replay.code, 'ok');
    assert.equal(replay.answer, 'Echoed: hi');
    assert.equal(provider.sends(), 2);
    const after = await fx.sql(
      `select count(*)::int as n from usage_settlement s join usage_attempt a on a.id = s.attempt_id
        where a.operation_id = $1 and s.kind = 'charged'`,
      [f.operationId],
    );
    assert.equal(after[0]?.n, 2);
  });

  const request = {
    stepId: 'turn-9:s1',
    instructions: 'Say hi.',
    messages: [{ role: 'user' as const, content: 'hi' }],
    exposure: [],
    finalOnly: true,
    terminal: 'text' as const,
    remaining: {
      deadlineAt: Date.now() + 60_000,
      inputTokens: 1000,
      outputTokens: 100,
    },
  };
  const source = (
    f: { operationId: string; execution: string },
    admit = true,
  ) => ({
    operationId: f.operationId,
    execution: f.execution,
    scope: newScope(),
    admit: () => Promise.resolve(admit),
    route: {
      source: 'llm',
      provider: 'openrouter',
      item: 'model-a',
      host: 'host-a',
    },
    quote: () => 1_000n,
    toolsFor: () => ({}),
    signal: new AbortController().signal,
  });

  it('MEX-21 a call proven unsent is retried at most three times within one step, then the step fails as unsent', async () => {
    const f = await funded(fx);
    const provider = await scripted([]);
    const invoker = wrapped(provider.invoker, {
      invoke: (req, ctx) =>
        provider.invoker.invoke(req, { ...ctx, consume: () => false }),
    });
    assert.deepEqual(
      await generateStep(deps(fx, invoker), source(f))(request),
      { kind: 'failed', code: 'unsent' },
    );
    assert.equal(provider.sends(), 0);
    const attempts = await fx.sql(
      'select state from usage_attempt where operation_id = $1',
      [f.operationId],
    );
    assert.deepEqual(
      attempts.map((a) => a.state),
      ['released', 'released', 'released', 'released'],
    );
  });

  it('MEX-21 a failed call is a failed observation and a held call an unknown one', async () => {
    const refused = await funded(fx);
    const provider = await scripted([]);
    assert.deepEqual(
      await generateStep(
        deps(fx, provider.invoker),
        source(refused, false),
      )(request),
      { kind: 'failed', code: 'cancelled' },
    );
    const conflicted = await funded(fx);
    const conflicting = await scripted([{ kind: 'conflicting_ids' }]);
    assert.deepEqual(
      await generateStep(
        deps(fx, conflicting.invoker),
        source(conflicted),
      )(request),
      { kind: 'unknown', code: 'held' },
    );
  });
});
