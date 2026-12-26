// Specification: work that finishes after the story was erased, SP-204 (PROPOSAL "Late work after a
// story is erased"; R1 is the first SP-204 case in erasure.integration.ts). Each case holds the story root lock in one connection while the work waits for it
// in another, so the interleaving is exact: the wait is observed in `pg_locks`, never slept.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '@offscreen/db';
import { createStoryServices } from '@offscreen/stories';
import { createTextStore } from '@offscreen/text-versioning/store';
import type { StoryTool } from '../../src/tools/story-tool.types.js';
import { ToolCallService } from '../../src/writing/turn/tool-calls/tool-call.service.js';
import { StoryErased } from '../../src/story/story-play.errors.js';
import { partsOf } from '../fixtures/parts.js';
import {
  provision,
  submitting,
  type Harness,
  type Participant,
} from '../fixtures/harness.js';
import { isRefusal, type Result } from '../fixtures/target.js';
import { tablesContaining } from '../fixtures/stored-data.js';
import { holdStory } from '../fixtures/story-lock.js';

const { stories } = createStoryServices();

let h: Harness;
beforeAll(async () => {
  h = await provision();
});
afterAll(async () => {
  await h.cleanup();
});

function granted<T>(result: Result<T>): T {
  if (isRefusal(result)) {
    assert.fail(`refused: ${result.refused}`);
  }
  return result;
}

async function choosing(owner: Participant, storyId: string) {
  const maximum = await h.maximumFor(owner, storyId);
  granted(
    await h.play.choose(owner, { storyId, passage: 1, option: 0, maximum }),
  );
  const id = h.started.at(-1);
  assert.ok(id !== undefined);
  return id;
}

const storyTexts = createTextStore();
const prepareText = storyTexts.prepareText.bind(storyTexts);

/** One call of an attempt over these tools, as a turn of its continuation asks it. */
async function answerCall(
  tools: readonly StoryTool[],
  attempt: { storyId: string; attemptId: string; stepId: string },
  effectKey: string,
) {
  const { calls, texts, access } = partsOf(h.internals.config);
  const host = { announceSilently: () => Promise.resolve() };
  const executionRef = `execution-${attempt.attemptId}`;
  const running = {
    ...attempt,
    kind: 'continuation' as const,
    mode: 'scripted' as const,
    actorId: 'actor',
    operationId: 'operation',
    executionRef,
    startedAt: h.clock.now(),
    capMicrousd: 0,
  };
  const attempts = {
    readOwned: () => Promise.resolve(running),
    hasSealed: () => Promise.resolve(false),
    stopIfWithdrawn: () => Promise.resolve(),
  };
  const service = new ToolCallService(
    tools,
    calls,
    texts,
    access,
    host,
    attempts,
  );
  return await service.answerCall(
    {
      attemptId: attempt.attemptId,
      executionRef,
      scope: {
        own: { collectionId: attempt.storyId, edition: 0 },
        references: [],
        skillVersionIds: [],
        nextPolicy: { steps: 1, toolCalls: 1, tokens: 1 },
        mode: 'scripted',
      },
      call: {
        ordinal: 1,
        toolName: 'write_file',
        toolCallId: 'c1',
        effectKey,
        input: {},
      },
      filesRead: [],
    },
    new AbortController().signal,
  );
}

/** A story at passage 1 with a continuation attempt admitted (not run). */
async function admitted() {
  const owner = await h.participant();
  const { storyId } = await h.startedStory(owner, 1);
  return { storyId, attemptId: await choosing(owner, storyId) };
}

/** What erasure does under the lock, without the lock: the scope, then a request on each attempt. */
async function eraseInline(tx: Tx, storyId: string, withRequest = true) {
  await storyTexts.eraseScope(tx, storyId);
  if (withRequest) {
    await tx.execute(sql`
      update story_attempt set cancel_requested_at = now()
      where step_id in (select id from story_step where story_id = ${storyId})`);
  }
}

async function liveTexts(storyId: string): Promise<number> {
  const [row] = await h.rows<{ n: string }>(
    'select count(*)::text as n from stored_text where scope_id = $1 and erased_at is null',
    [storyId],
  );
  return Number(row?.n);
}

describe('late work after erasure', () => {
  it('SP-204 erasure commits while settlement waits for the story lock: settlement sees it after the lock', async () => {
    const { storyId, attemptId } = await admitted();
    const late = `late${randomUUID().replaceAll('-', '')}`;
    let held: Awaited<ReturnType<typeof holdStory>> | undefined;
    const run = h.runAttempt(
      attemptId,
      h.storyteller(submitting({ text: late })),
      {
        at: 'after_answer',
        call: 1,
        run: async () => {
          held = await holdStory(h, storyId);
        },
      },
    );
    await h.waitUntilBlocked();
    assert.ok(held !== undefined);
    await held.finish((tx) => eraseInline(tx, storyId));

    assert.deepEqual(await run, { state: 'failed', reason: 'cancelled' });
    assert.deepEqual(await tablesContaining(h, late), []);
    const [row] = await h.rows<{
      state: string;
      result_text_id: string | null;
    }>(
      'select state, result_text_id from model_call where operation_id = (select operation_id from story_attempt where id = $1)',
      [attemptId],
    );
    assert.deepEqual(row, { state: 'settled', result_text_id: null });
  });

  it('SP-204 SP-80 erasure after the result was stored: the text reads erased and publication is cancelled', async () => {
    const { storyId, attemptId } = await admitted();
    const sealed = h.storyteller(submitting({ text: 'sealed text' }));
    assert.equal(
      (await h.runAttempt(attemptId, sealed, { at: 'after_seal' })).state,
      'interrupted',
    );
    // Publication reads the sealed texts, then waits for the lock; the scope is erased meanwhile
    // (a request is not recorded on the attempt).
    const held = await holdStory(h, storyId);
    const run = h.runAttempt(attemptId, sealed);
    await h.waitUntilBlocked();
    await held.finish((tx) => eraseInline(tx, storyId, false));
    const end = await run;
    assert.deepEqual(end, { state: 'interrupted' });
    assert.equal(await liveTexts(storyId), 0);
    const passages = await h.rows<{ n: string }>(
      'select count(*)::text as n from story_passage where story_id = $1 and number = 2',
      [storyId],
    );
    assert.equal(passages[0]?.n, '0');
  });

  it('SP-204 SP-80 a sealed attempt whose texts were erased before publication reads them is cancelled, not an error', async () => {
    const { storyId, attemptId } = await admitted();
    const sealed = h.storyteller(submitting({ text: 'sealed text' }));
    assert.equal(
      (await h.runAttempt(attemptId, sealed, { at: 'after_seal' })).state,
      'interrupted',
    );
    await h.db.transaction(async (tx) => {
      await stories.lockRoot(tx, storyId);
      await eraseInline(tx, storyId, false);
    });
    assert.deepEqual(
      await partsOf(h.internals.config).publication.publish(
        attemptId,
        `execution-${attemptId}`,
      ),
      { state: 'cancelled' },
    );
  });

  it('SP-204 SP-72 a workspace revision races an erasure: no live text, the revision is not committed', async () => {
    const { storyId, attemptId } = await admitted();
    const [step] = await h.rows<{ step_id: string }>(
      'select step_id from story_attempt where id = $1',
      [attemptId],
    );
    assert.ok(step !== undefined);
    const held = await holdStory(h, storyId);
    const commit = partsOf(h.internals.config).workspace.commit(
      {
        storyId,
        stepId: step.step_id,
        attemptId,
        effectKey: 'k',
        tool: 'write_file',
        inputDigest: 'd',
      },
      [{ path: 'a.md', text: await prepareText('late revision') }],
    );
    const refused = assert.rejects(commit, StoryErased);
    await h.waitUntilBlocked();
    await held.finish((tx) => eraseInline(tx, storyId));
    await refused;
    const [revisions] = await h.rows<{ n: string }>(
      'select count(*)::text as n from story_workspace_revision where step_id = $1',
      [step.step_id],
    );
    assert.equal(revisions?.n, '0');
    assert.equal(await liveTexts(storyId), 0);
  });

  it('SP-204 SP-57 a tool whose effect already happened races an erasure: the row has no result text and the agent receives cancelled', async () => {
    const { storyId, attemptId } = await admitted();
    const tool: StoryTool = {
      bind: () =>
        Promise.resolve([
          {
            name: 'write_file',
            kind: 'write',
            definition: {
              description: 'writes a file',
              inputSchema: z.object({}),
            },
            invoke: async () => {
              await h.play.eraseStory(storyId);
              return {
                outcome: { kind: 'ok', output: 'late result' },
                disposition: { kind: 'known-applied', receiptRef: 'r' },
              };
            },
          },
        ]),
    };
    const { outcome } = await answerCall(
      [tool],
      { storyId, attemptId, stepId: 'step' },
      'k3b',
    );
    assert.deepEqual(outcome, { kind: 'cancelled', effect: 'applied' });
    const [row] = await h.rows<{ result_text_id: string | null }>(
      'select result_text_id from story_tool_call where attempt_id = $1 and effect_key = $2',
      [attemptId, 'k3b'],
    );
    assert.equal(row?.result_text_id, null);
  });

  it('SP-204 SP-59 a model input write races an erasure: no live input text and the model is never called', async () => {
    const { storyId, attemptId } = await admitted();
    const storyteller = h.storyteller(submitting({ text: 'never asked' }));
    const held = await holdStory(h, storyId);
    const run = h.runAttempt(attemptId, storyteller);
    await h.waitUntilBlocked();
    await held.finish((tx) => eraseInline(tx, storyId, false));
    const end = await run;
    assert.deepEqual(end, { state: 'failed', reason: 'cancelled' });
    assert.equal(storyteller.requests.length, 0);
    assert.equal(await liveTexts(storyId), 0);
    const [row] = await h.rows<{ n: string }>(
      'select count(*)::text as n from model_call where operation_id = (select operation_id from story_attempt where id = $1)',
      [attemptId],
    );
    assert.equal(row?.n, '0');
  });
});
