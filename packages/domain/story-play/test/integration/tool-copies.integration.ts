// Specification: a call whose first copy did nothing ends its part with an error, leaves no record
// and runs again (SP-280), and the Worker records a call under the story's lock (SP-176). What the
// record does with copies of a call is Agents' own specification.
import assert from 'node:assert/strict';
import { afterAll, beforeAll, it } from 'vitest';
import { z } from 'zod';
import type { LocalToolBinding } from '@offscreen/agents/composition';
import { ToolCallService } from '../../src/writing/turn/tool-calls/tool-call.service.js';
import { partsOf } from '../fixtures/parts.js';
import { provision, type Harness } from '../fixtures/harness.js';
import { holdStory } from '../fixtures/story-lock.js';

let h: Harness;
beforeAll(async () => {
  h = await provision();
});
afterAll(async () => {
  await h.cleanup();
});

/** A story with an attempt admitted and not run. */
async function admitted() {
  const owner = await h.participant();
  const { storyId } = await h.startedStory(owner, 1);
  const maximum = await h.maximumFor(owner, storyId);
  await h.play.choose(owner, { storyId, passage: 1, option: 0, maximum });
  const attemptId = h.started.at(-1);
  assert.ok(attemptId !== undefined);
  const [step] = await h.rows<{ step_id: string }>(
    'select step_id from story_attempt where id = $1',
    [attemptId],
  );
  assert.ok(step !== undefined);
  return { storyId, attemptId, stepId: step.step_id };
}

type Attempt = Awaited<ReturnType<typeof admitted>>;

/** One copy of the call: a service of its own, as another Worker has, over this run of the tool. */
function copy(
  { storyId, attemptId, stepId }: Attempt,
  kind: LocalToolBinding['kind'],
  invoke: LocalToolBinding['invoke'],
) {
  const { runs, turns } = partsOf(h.internals.config);
  const tool: LocalToolBinding = {
    name: 'write_file',
    kind,
    definition: { description: 'writes', inputSchema: z.object({}) },
    invoke,
  };
  const running = {
    attemptId,
    storyId,
    stepId,
    kind: 'continuation' as const,
    mode: 'scripted' as const,
    actorId: 'actor',
    operationId: 'operation',
    executionRef: `execution-${attemptId}`,
    startedAt: h.clock.now(),
    capMicrousd: 0,
  };
  const service = new ToolCallService(
    [{ bind: () => Promise.resolve([tool]) }],
    runs,
    turns,
    {
      readOwned: () => Promise.resolve(running),
      hasSealed: () => Promise.resolve(false),
      stopIfWithdrawn: () => Promise.resolve(),
    },
  );
  return async () => {
    const { outcome } = await service.answerCall(
      {
        attemptId,
        executionRef: running.executionRef,
        scope: {
          own: { collectionId: storyId, edition: 0 },
          references: [],
          skillVersionIds: [],
          nextPolicy: { steps: 1, toolCalls: 1, tokens: 1 },
          mode: 'scripted',
        },
        call: {
          ordinal: 1,
          toolName: 'write_file',
          toolCallId: 'c1',
          effectKey: 'k',
          input: {},
        },
        filesRead: [],
      },
      new AbortController().signal,
    );
    return outcome;
  };
}

const answering =
  (output: string): LocalToolBinding['invoke'] =>
  () =>
    Promise.resolve({
      outcome: { kind: 'ok', output },
      disposition: { kind: 'known-no-effect' },
    });

const cancelled: LocalToolBinding['invoke'] = () =>
  Promise.resolve({
    outcome: { kind: 'cancelled', effect: 'none' },
    disposition: { kind: 'known-no-effect' },
  });

it('SP-280 a call whose first copy was cancelled from outside runs again, a read and a write alike', async () => {
  for (const kind of ['read', 'write'] as const) {
    const attempt = await admitted();
    await assert.rejects(copy(attempt, kind, cancelled));
    const again = copy(attempt, kind, answering(kind));
    assert.deepEqual(await again(), { kind: 'ok', output: kind });
  }
});

it('SP-280 a call whose first copy failed before its effect leaves no record and runs again', async () => {
  for (const kind of ['read', 'write'] as const) {
    const attempt = await admitted();
    const failing = copy(attempt, kind, () =>
      Promise.resolve({
        outcome: { kind: 'failed', code: 'operation-error', effect: 'none' },
        disposition: { kind: 'known-no-effect' },
      }),
    );
    await assert.rejects(failing, /failed before it had any effect/);
    assert.deepEqual(
      await h.rows('select 1 from agent_tool_call where turn_id = $1', [
        attempt.attemptId,
      ]),
      [],
    );
    const again = copy(attempt, kind, answering(kind));
    assert.deepEqual(await again(), { kind: 'ok', output: kind });
  }
});

it('SP-176 the Worker records a tool call only once it has the story’s lock', async () => {
  const { storyId, attemptId } = await admitted();
  const executionRef = `execution-${attemptId}`;
  await partsOf(h.internals.config).attempts.begin(
    { attemptId, executionRef },
    () => undefined,
  );
  const { toolCalls } = h.internals.workerServices();
  const recorded = () =>
    h.rows('select state from agent_tool_call where turn_id = $1', [attemptId]);

  const held = await holdStory(h, storyId);
  // A tool that was not offered runs nothing: all the call does is make its record.
  const call = toolCalls.answerCall(
    {
      attemptId,
      executionRef,
      scope: {
        own: { collectionId: storyId, edition: 0 },
        references: [],
        skillVersionIds: [],
        nextPolicy: { steps: 1, toolCalls: 1, tokens: 1 },
        mode: 'scripted',
      },
      call: {
        ordinal: 1,
        toolName: 'no_such_tool',
        toolCallId: 'c1',
        effectKey: 'k',
        input: {},
      },
      filesRead: [],
    },
    new AbortController().signal,
  );
  try {
    const first = await Promise.race([
      h.waitUntilBlocked().then(() => 'waits for the lock'),
      call.then(() => 'recorded without the lock'),
    ]);
    assert.equal(first, 'waits for the lock');
    assert.deepEqual(await recorded(), []);
  } finally {
    await held.finish();
  }
  await call;
  assert.deepEqual(await recorded(), [{ state: 'not_invoked' }]);
});
